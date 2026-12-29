import { expect, test } from "bun:test";

import {
  BREAK_MINUTES_DAILY,
  CALLS_PAID_DAILY,
  CHALLENGES_PAID_DAILY,
  MATHS_ROUNDS_DAILY,
  QUIZZES_PAID_DAILY,
  READS_PAID_DAILY,
  TODOS_PAID_DAILY,
  WATER_DAILY_CAP,
} from "../src/economy";
import { KINDS, playDay } from "./spam";

const LIMITS = {
  read: READS_PAID_DAILY,
  quiz: QUIZZES_PAID_DAILY,
  maths: MATHS_ROUNDS_DAILY,
  water: WATER_DAILY_CAP,
  todo: TODOS_PAID_DAILY,
  gym: 1,
  call: CALLS_PAID_DAILY,
  challenge: CHALLENGES_PAID_DAILY,
  daily: 1,
};

// Double rewards all day long, because that is the most that anyone can get.
test.concurrent.each(KINDS)(
  "%s: nothing pays more often than its limit, and the minutes stay within a day's",
  async (kind) => {
    const { sources, minutes } = await playDay(kind, true);
    for (const [reason, limit] of Object.entries(LIMITS)) {
      const times = Object.entries(sources).find(([source]) => source === reason)?.[1].times ?? 0;
      expect({ reason, tooMany: times > limit }).toEqual({ reason, tooMany: false });
    }
    expect(minutes).toBeLessThanOrEqual(BREAK_MINUTES_DAILY);
  },
  60_000,
);

test("an honest day loses nothing to the limits", async () => {
  const { sources, minutes } = await playDay("Honest user", false);
  expect(sources).toMatchObject({
    read: { times: 1 },
    quiz: { times: 1 },
    maths: { times: 1 },
    todo: { times: 2 },
    gym: { times: 1 },
    call: { times: 1 },
  });
  expect(minutes).toBeGreaterThanOrEqual(30);
}, 60_000);
