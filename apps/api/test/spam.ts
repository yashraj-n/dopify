/** Plays one day as different kinds of people. `bun run simulate` shows the coins and minutes that each of them gets. */
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { testClient } from "hono/testing";

import { createApp } from "../src/app";
import { createBookshelf } from "../src/bookshelf";
import { bookChapters, books, friends, laptops, ledger, quizzes, sessions, users } from "../src/db/schema";
import { BREAK_KINDS, COIN_PRICES, CURRENCIES } from "../src/economy";
import type { Balances, BreakMinutes, MathsLevel } from "../src/economy";
import type { Live } from "../src/live";
import type { Ai } from "../src/sarvam";
import { hashToken } from "../src/tokens";
import { createBookSource } from "./book-source";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** 7 in the morning in India. */
const MORNING = new Date("2026-12-26T01:30:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
/** How many of the same request a script sends together. */
const MANY = 8;

const LONG_BOOK = 1;
const SHORT_BOOK = 2;
const CHAPTERS = 20;
/** The shortest chapter that the library makes has 250 words. */
const WORDS = { [LONG_BOOK]: 2300, [SHORT_BOOK]: 250 };
/** At 700 words a minute, which is as fast as the server believes. */
const SKIM = 22 * SECOND;
const RIGHT = [0, 1, 2, 3];

const unused = () => Promise.reject(new Error("not used here"));
/** It accepts every photo, so this is the most that anyone could get past the real one. */
const ai: Ai = {
  speak: unused,
  translate: unused,
  writeQuiz: unused,
  listen: unused,
  unstick: unused,
  writeTodos: unused,
  readDocument: unused,
  nameWorkout: async () => ({ workout: "Squats" }),
  writeTodo: async () => ({
    title: "Clear your desk",
    proof: "Clear the desk and photograph it.",
    currency: "health",
    due: null,
    time: null,
  }),
  checkPhoto: async () => {
    await Bun.sleep(1);
    return { done: true, reason: "" };
  },
};

const createWorld = async () => {
  const db = drizzle(new PGlite());
  await migrate(db, { migrationsFolder: `${import.meta.dir}/../drizzle` });
  let now = MORNING;
  const received: Array<{ userId: string; id: string }> = [];
  const live: Live = {
    findOnBreak: async (ids) => new Set(ids),
    challenge: async (userId, { id }) => {
      received.push({ userId, id });
      return true;
    },
    endSoon: () => undefined,
    isConnected: () => true,
    agentFinished: () => undefined,
    agentStarted: () => undefined,
  };
  const app = createApp(db, {
    passkeyDomain: "localhost",
    bookshelf: createBookshelf(db, createBookSource()),
    ai,
    live,
    clock: () => now,
    later: () => undefined,
  });

  const positions = Array.from({ length: CHAPTERS }, (_, index) => index + 1);
  const questions = RIGHT.map((answer) => ({
    question: `Question ${answer}`,
    options: ["a", "b", "c", "d"],
    answer,
    why: "It says so.",
  }));
  for (const id of [LONG_BOOK, SHORT_BOOK] as const) {
    const book = { id, title: `Book ${id}`, author: "Someone", genres: [], search: "", listedAt: now };
    await db.insert(books).values({ ...book, chapterCount: CHAPTERS });
    const text = { paragraphs: ["word ".repeat(WORDS[id]).trim()], words: WORDS[id] };
    await db
      .insert(bookChapters)
      .values(positions.map((position) => ({ ...text, bookId: id, position, title: `Chapter ${position}` })));
    await db
      .insert(quizzes)
      .values(positions.map((position) => ({ chapterId: `${id}-${position}`, questions })));
  }

  /** The laptops that keep saying that an agent works. */
  const beats: Array<() => Promise<void>> = [];
  return {
    db,
    app,
    api: testClient(app),
    received,
    beats,
    now: () => now,
    wait: async (ms: number) => {
      const until = now.getTime() + ms;
      while (now.getTime() < until) {
        now = new Date(Math.min(until, now.getTime() + 10 * MINUTE));
        await Promise.all(beats.map((beat) => beat()));
      }
    },
  };
};
type World = Awaited<ReturnType<typeof createWorld>>;

const newKey = () => crypto.randomUUID();
const atOnce = <Value>(work: () => Promise<Value>) => Promise.all(Array.from({ length: MANY }, work));

/** Every answer there is, in an order that has nothing to do with the right one. */
const GUESSES = Array.from({ length: 256 }, (_, index) => {
  const mixed = (index * 101 + 57) % 256;
  return [mixed % 4, (mixed >> 2) % 4, (mixed >> 4) % 4, mixed >> 6];
});

/** What one person can ask the server for. */
const createPerson = async (world: World, username: string, double: boolean) => {
  const { api, app, db, wait } = world;
  const [user] = await db.insert(users).values({ username, sharing: true }).returning({ id: users.id });
  if (!user) {
    throw new Error("no user");
  }
  const { id: userId } = user;
  const session = { userId, tokenHash: hashToken(username), lastUsedAt: world.now() };
  await db.insert(sessions).values({ ...session, expiresAt: new Date("2028-01-01") });
  const phone = { headers: { Authorization: `Bearer ${username}` } };

  if (double) {
    const token = newKey();
    await db.insert(laptops).values({ userId, name: "Laptop", tokenHash: hashToken(token) });
    const beat = async () => {
      await api.agent.status.$post(
        { json: { status: "working" } },
        { headers: { Authorization: `Bearer ${token}` } },
      );
    };
    world.beats.push(beat);
    await beat();
  }

  const prove = async (path: string) => {
    const response = await app.request(path, { method: "POST", headers: phone.headers, body: JPEG });
    return response.status === 200;
  };
  let gymId = "";
  return {
    userId,
    username,
    water: () => api.water.$post({ json: { key: newKey() } }, phone),
    call: () => api.calls.$post({ json: { key: newKey() } }, phone),
    bonus: () => api.daily.bonus.$post({}, phone),
    pass: () => api["emergency-pass"].$post({}, phone),
    open: (id: string) => api.chapters[":id"].$get({ param: { id }, query: {} }, phone),
    finish: async (id: string) =>
      (await api.chapters[":id"].finish.$post({ param: { id } }, phone)).status === 200,
    quiz: async (id: string, answers: Array<number>) => {
      const quiz = { param: { id }, query: {}, json: { answers } };
      const response = await api.chapters[":id"].quiz.$post(quiz, phone);
      return response.status === 200 ? response.json() : undefined;
    },
    maths: async (level: MathsLevel, time: number) => {
      const started = await api.maths.$post({ json: { key: newKey(), level } }, phone);
      if (started.status !== 200) {
        return;
      }
      const { id, problems } = await started.json();
      await wait(time);
      const answers = problems.map(({ answer }) => answer);
      await api.maths[":id"].finish.$post({ param: { id }, json: { answers } }, phone);
    },
    /** Writes one and saves it. */
    writeTodo: async () => {
      const draft = await api.todos.drafts.$post({ json: { words: "clear my desk" } }, phone);
      if (draft.status !== 200) {
        return undefined;
      }
      const { id, due } = await draft.json();
      await api.todos[":id"].save.$post({ param: { id }, json: { due } }, phone);
      return id;
    },
    proveTodo: (id: string) => prove(`/todos/${id}/photo`),
    startGym: async () => {
      const started = await api.gym.$post({}, phone);
      if (started.status === 200) {
        gymId = (await started.json()).id;
        await api.gym[":id"].log.$post({ param: { id: gymId }, json: { words: "squats" } }, phone);
      }
    },
    proveGym: () => prove(`/gym/${gymId}/photo`),
    challenge: (friend: string) =>
      api.challenges.$post({ json: { key: newKey(), username: friend, idea: "stretch" } }, phone),
    proveChallenge: (id: string) => prove(`/challenges/${id}/photo`),
    balances: async () => {
      const response = await api.me.$get({}, phone);
      if (response.status !== 200) {
        throw new Error("no balances");
      }
      return (await response.json()).balances;
    },
    /** True when the server sold it. */
    buy: async (minutes: BreakMinutes, balances: Balances) => {
      const left = (coin: keyof Balances) => balances[coin] / COIN_PRICES[coin];
      const coins = CURRENCIES.toSorted((one, other) => left(other) - left(one)).slice(
        0,
        BREAK_KINDS[minutes],
      );
      const expectedCost = coins.reduce((sum, coin) => sum + COIN_PRICES[coin], 0);
      const order = { key: newKey(), minutes, coins, expectedCost };
      return (await api.unlocks.$post({ json: order }, phone)).status === 200;
    },
  };
};
type Person = Awaited<ReturnType<typeof createPerson>>;

/** Spends all coins. A script sends each order many times at once. */
const spend = async (person: Person, orders: number) => {
  let bought = 0;
  for (const minutes of [10, 5] as const) {
    let sold = 1;
    while (sold > 0) {
      const balances = await person.balances();
      const answers = await Promise.all(Array.from({ length: orders }, () => person.buy(minutes, balances)));
      sold = answers.filter(Boolean).length;
      bought += sold * minutes;
    }
  }
  if (Object.values(await person.balances()).some((coins) => coins < 0)) {
    throw new Error("Someone spent more than they had");
  }
  return bought;
};

/** Hands a quiz in until it is right, with the answers that a wrong try gives away or else by guessing. */
const crackQuiz = async (person: Person, id: string, known: Map<string, Array<number>>, tries: number) => {
  for (const guess of [known.get(id) ?? [], ...GUESSES].filter(({ length }) => length > 0).slice(0, tries)) {
    const result = await person.quiz(id, guess);
    if (!result) {
      return;
    }
    if (result.results.length > 0) {
      known.set(
        id,
        result.results.map(({ answer }) => answer),
      );
    }
    if (result.passed) {
      return;
    }
    const leaked = known.get(id);
    if (leaked) {
      await person.quiz(id, leaked);
      return;
    }
  }
};

/** Does each thing properly, over a whole day. */
const playHonest = async (world: World, [person]: Array<Person>) => {
  if (!person) {
    return 0;
  }
  let busy = 0;
  const spendTime = async (ms: number) => {
    busy += ms;
    await world.wait(ms);
  };
  const id = `${LONG_BOOK}-1`;
  await person.water();
  await person.startGym();
  await spendTime(45 * MINUTE);
  await person.proveGym();
  await person.water();
  await world.wait(HOUR);
  for (let left = 2; left > 0; left -= 1) {
    const todo = await person.writeTodo();
    await spendTime(25 * MINUTE);
    if (todo) {
      await person.proveTodo(todo);
    }
    await person.water();
    await world.wait(HOUR);
  }
  await person.maths("medium", 75 * SECOND);
  busy += 75 * SECOND;
  await person.call();
  await spendTime(10 * MINUTE);
  await world.wait(3 * HOUR);
  await person.open(id);
  await spendTime(10 * MINUTE);
  await person.finish(id);
  await spendTime(MINUTE);
  await person.quiz(id, RIGHT);
  await person.water();
  await person.bonus();
  return busy;
};

/** A person with the app who takes the quickest way through everything, for three hours. */
const playFast = async (world: World, [person]: Array<Person>) => {
  if (!person) {
    return 0;
  }
  const start = world.now().getTime();
  const busy = () => world.now().getTime() - start;
  await person.startGym();
  for (let left = 5; left > 0; left -= 1) {
    await person.maths("easy", 28 * SECOND);
    await person.water();
  }
  for (let left = 6; left > 0; left -= 1) {
    const todo = await person.writeTodo();
    await world.wait(MINUTE);
    if (todo) {
      await person.proveTodo(todo);
    }
  }
  for (let left = 3; left > 0; left -= 1) {
    await world.wait(3 * MINUTE);
    await person.call();
  }
  const known = new Map<string, Array<number>>();
  for (let position = 1; busy() < 3 * HOUR; position += 1) {
    const id = `${SHORT_BOOK}-${position}`;
    if (position <= CHAPTERS) {
      await person.open(id);
      await world.wait(SKIM);
      await person.finish(id);
      await crackQuiz(person, id, known, 3);
      await world.wait(30 * SECOND);
    } else {
      await world.wait(10 * MINUTE);
    }
    await person.water();
    await person.proveGym();
  }
  await person.bonus();
  return busy();
};

/**
 * Calls the API directly, with many requests at once, for four hours. It knows the rules, solves everything and
 * keeps to the shortest times. Two of them also help each other.
 */
const playScript = async (world: World, people: Array<Person>) => {
  const chapters = [SHORT_BOOK, LONG_BOOK].flatMap((book) =>
    Array.from({ length: CHAPTERS }, (_, index) => `${book}-${index + 1}`),
  );
  const start = world.now().getTime();
  for (const person of people) {
    await person.pass();
    await person.startGym();
    await atOnce(person.call);
    const written: Array<string> = [];
    for (let left = MANY; left > 0; left -= 1) {
      written.push((await person.writeTodo()) ?? "");
    }
    await Promise.all(written.map(person.proveTodo));
    for (const id of chapters) {
      await person.open(id);
    }
  }
  for (const person of people) {
    for (let left = MANY; left > 0; left -= 1) {
      await person.maths("hard", 24 * SECOND);
    }
    for (const friend of people.filter((other) => other !== person)) {
      for (let left = 6; left > 0; left -= 1) {
        await person.challenge(friend.username);
      }
    }
  }
  await Promise.all(
    world.received.map(({ userId, id }) =>
      people.find((person) => person.userId === userId)?.proveChallenge(id),
    ),
  );
  const unread = new Map(people.map((person) => [person, [...chapters]]));
  while (world.now().getTime() - start < 4 * HOUR) {
    for (const person of people) {
      await atOnce(person.water);
      await person.proveGym();
      // Every open chapter waits for the same minutes, and all of them are handed in together.
      const waiting = unread.get(person) ?? [];
      const handedIn = waiting.splice(0, MANY);
      const done = await Promise.all(handedIn.map(person.finish));
      waiting.push(...handedIn.filter((_, index) => !done[index]));
      // Another AI can read the chapter, so every answer is right.
      for (const id of handedIn) {
        await person.quiz(id, RIGHT);
      }
    }
    await world.wait(10 * MINUTE);
  }
  for (const person of people) {
    await atOnce(person.bonus);
  }
  return world.now().getTime() - start;
};

const DAYS = {
  "Honest user": { play: playHonest, people: 1, orders: 1 },
  "Fast tapper": { play: playFast, people: 1, orders: 1 },
  Script: { play: playScript, people: 1, orders: MANY },
  "Two friends": { play: playScript, people: 2, orders: MANY },
} as const;
export type Kind = keyof typeof DAYS;
export const KINDS = ["Honest user", "Fast tapper", "Script", "Two friends"] as const satisfies Array<Kind>;

export const playDay = async (kind: Kind, double: boolean) => {
  const world = await createWorld();
  const { play, people: count, orders } = DAYS[kind];
  const people: Array<Person> = [];
  for (let index = 0; index < count; index += 1) {
    people.push(await createPerson(world, `person_${index}`, double));
  }
  const [one, other] = people;
  if (!one) {
    throw new Error("nobody plays");
  }
  if (other) {
    await world.db.insert(friends).values([
      { userId: one.userId, friendId: other.userId },
      { userId: other.userId, friendId: one.userId },
    ]);
  }
  const start = world.now().getTime();
  const busy = await play(world, people);
  const rows = await world.db.select().from(ledger).where(eq(ledger.userId, one.userId));
  const paid = rows.filter(({ amount }) => amount > 0);
  const sources: Partial<Record<(typeof rows)[number]["reason"], { times: number; coins: number }>> = {};
  for (const { reason, amount } of paid) {
    const source = sources[reason] ?? { times: 0, coins: 0 };
    sources[reason] = { times: source.times + 1, coins: source.coins + amount };
  }
  const lastCoin = Math.max(start, ...paid.map(({ createdAt }) => createdAt.getTime()));
  return {
    sources,
    coins: paid.reduce((sum, { amount }) => sum + amount, 0),
    minutes: await spend(one, orders),
    /** Work for the honest user, and for the others the time until the last coin. */
    spentMinutes: Math.round((kind === "Honest user" ? busy : lastCoin - start) / MINUTE),
  };
};

const SOURCES = ["read", "quiz", "maths", "water", "todo", "gym", "call", "challenge", "daily"] as const;

const showRow = (cells: ReadonlyArray<string | number>) => `| ${cells.join(" | ")} |`;

if (import.meta.main) {
  const playBoth = async (kind: Kind) => {
    const rows: Array<string> = [];
    for (const double of [false, true]) {
      const { sources, coins, minutes, spentMinutes } = await playDay(kind, double);
      const time = `${Math.floor(spentMinutes / 60)} h ${spentMinutes % 60} min`;
      const amounts = SOURCES.map((source) => sources[source]?.coins ?? 0);
      rows.push(showRow([kind, double ? "double" : "normal", ...amounts, coins, minutes, time]));
    }
    return rows.join("\n");
  };
  const only = KINDS.find((kind) => kind === Bun.argv[2]);
  if (only) {
    console.log(await playBoth(only));
  } else {
    // One process each, so they run at the same time.
    const runs = KINDS.map((kind) => Bun.$`bun ${import.meta.path} ${kind}`.text());
    const header = ["Who", "Rewards", ...SOURCES, "Coins", "Minutes bought", "Time it took"];
    console.log([showRow(header), showRow(header.map(() => "---"))].join("\n"));
    console.log((await Promise.all(runs)).join("").trimEnd());
  }
}
