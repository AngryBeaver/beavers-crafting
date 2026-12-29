/**
 * The shared inventory (5.7.0, FEATURES #11): a party stash or a party actor that pays costs together with the crafter.
 * Requirements only look at the crafter; costs are split between the two by the order of the world settings
 * (stash first, stash last, never). Pure functions, no Foundry.
 */
import type { Ingredient } from "./model.js";
import type { Ports, SharedOrder } from "./ports.js";

export type Money = Record<string, number>;

/** the shared inventory the crafter pays this kind of cost from; undefined: none, or the order is "never" */
export function sharedFor(ports: Ports, crafter: string, kind: "item" | "money"): string | undefined {
  const shared = ports.shared;
  if (!shared) return undefined;
  const uuid = shared.of(crafter);
  if (!uuid || uuid === crafter || shared.order(kind) === "never") return undefined;
  return uuid;
}

/** how many of qty the shared inventory gives, the crafter having own and the shared inventory there */
export function itemSplit(qty: number, own: number, there: number, order: SharedOrder): number {
  if (order === "never") return 0;
  if (order === "first") return Math.max(0, Math.min(qty, there));
  return Math.max(0, Math.min(there, qty - own));
}

/** what money is worth in the lowest currency; NaN when a currency has no rate */
export function worth(money: Money, rates: Record<string, number>): number {
  let sum = 0;
  for (const [currency, qty] of Object.entries(money)) {
    if (!qty) continue;
    const rate = rates[currency];
    if (!(rate > 0)) return NaN;
    sum += qty * rate;
  }
  return sum;
}

/** the coins of a holder that pay at most value: the biggest coin first, nothing changed, never more than value */
export function payAtMost(holdings: Money, rates: Record<string, number>, value: number): Money {
  const out: Money = {};
  let left = value;
  const currencies = Object.keys(holdings)
    .filter((c) => rates[c] > 0 && holdings[c] > 0)
    .sort((a, b) => rates[b] - rates[a]);
  for (const c of currencies) {
    const n = Math.min(Math.floor(holdings[c]), Math.floor(left / rates[c] + 1e-9));
    if (n > 0) {
      out[c] = n;
      left -= n * rates[c];
    }
  }
  return out;
}

/** a value in coins, the biggest first (what the crafter pays, with exchange as the world allows) */
export function coinsOfValue(value: number, rates: Record<string, number>): Money {
  const out: Money = {};
  let left = value;
  for (const c of Object.keys(rates).filter((c) => rates[c] > 0).sort((a, b) => rates[b] - rates[a])) {
    const n = Math.floor(left / rates[c] + 1e-9);
    if (n > 0) {
      out[c] = n;
      left -= n * rates[c];
    }
  }
  return out;
}

/**
 * a money cost split between the crafter and the shared inventory. The shared inventory pays with the coins it has,
 * the biggest first, never more than its part (its coins are never exchanged); the crafter pays the rest. Stash last:
 * the shared inventory pays what the crafter's money does not cover (if its coins can not pay that exactly, as much
 * of the whole as they can). Nothing from it: the cost stays as it is.
 */
export function moneySplit(cost: Money, own: Money, there: Money, rates: Record<string, number>, order: SharedOrder): { crafter: Money; shared: Money } {
  const unchanged = { crafter: { ...cost }, shared: {} };
  const total = worth(cost, rates);
  if (order === "never" || !(total > 0)) return unchanged;
  let shared: Money = {};
  if (order === "first") {
    shared = payAtMost(there, rates, total);
  } else {
    const ownWorth = worth(own, rates);
    const short = total - (Number.isNaN(ownWorth) ? 0 : ownWorth);
    if (short > 0) {
      shared = payAtMost(there, rates, short);
      if (worth(shared, rates) < short) shared = payAtMost(there, rates, total);
    }
  }
  const paid = worth(shared, rates);
  if (!(paid > 0)) return unchanged;
  const rest = total - paid;
  return { crafter: rest > 0 ? coinsOfValue(rest, rates) : {}, shared };
}

/** a money ingredient of a currency */
export function moneyIngredient(currency: string, qty: number, base?: Partial<Ingredient>): Ingredient {
  return { ...base, kind: "money", ref: currency, qty, name: currency, img: "" };
}
