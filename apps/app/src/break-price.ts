import type { Currency, Me } from "@/me";

/** The lengths of a break that can be bought, in minutes. */
export const BREAKS = [5, 10] as const;
export type BreakMinutes = (typeof BREAKS)[number];
/** How many different coins each of them takes. The API has its own copy in economy.ts. */
export const KINDS: Record<BreakMinutes, number> = { 5: 2, 10: 3 };

const ALL: Array<Currency> = ["mind", "health", "strength", "charisma"];

type Wallet = Pick<Me, "balances" | "prices" | "breakMinutes">;

export const canPayWith = (me: Wallet, coin: Currency) => me.balances[coin] >= me.prices[coin];

/** The coins for a break: first the ones to keep, and then the ones they have most of. Too few when they are short. */
export const pickCoins = (me: Wallet, minutes: BreakMinutes, keep: Array<Currency> = []) => {
  const breaksLeft = (coin: Currency) => me.balances[coin] / me.prices[coin];
  const others = ALL.filter((coin) => !keep.includes(coin)).sort((a, b) => breaksLeft(b) - breaksLeft(a));
  return [...keep, ...others].filter((coin) => canPayWith(me, coin)).slice(0, KINDS[minutes]);
};

/** Whether this break still fits into the minutes that one day allows. */
export const fitsToday = ({ breakMinutes }: Pick<Wallet, "breakMinutes">, minutes: BreakMinutes) =>
  breakMinutes === undefined || breakMinutes.bought + minutes <= breakMinutes.limit;

/** Today's minutes when all of them are bought. Undefined while there are some left. */
export const soldOutAt = (me: Pick<Wallet, "breakMinutes">) =>
  fitsToday(me, BREAKS[0]) ? undefined : me.breakMinutes?.limit;

/** The longest break they can buy now. Undefined when there is none. */
export const longestBreak = (me: Wallet) =>
  BREAKS.findLast((minutes) => fitsToday(me, minutes) && pickCoins(me, minutes).length === KINDS[minutes]);

/** 2 Mind + 1 Charisma. */
export const mixText = (parts: Array<{ amount: number; name: string }>) =>
  parts.map(({ amount, name }) => `${amount} ${name}`).join(" + ");
