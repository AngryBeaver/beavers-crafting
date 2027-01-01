/**
 * The ports in memory: actors with items (by name), money (gp), a Script counter; queued choices and check outcomes.
 */
import type { CheckDef, Crafting, Entry, Ingredient } from "../../src/core/model.js";
import type { CodeMoment, Ports, SharedOrder } from "../../src/core/ports.js";
import type { Ctx } from "../../src/core/ctx.js";

export interface FakeActor {
  items: Record<string, number>;
  gp: number;
  script: number;
  /** actors next to it (uuids), for actor requirements and AnyOf of actors */
  near?: string[];
  type?: string;
}

export type CodeHandlers = Partial<Record<CodeMoment, (ctx: Ctx, ...args: any[]) => any>>;

export class World {
  actors: Record<string, FakeActor> = {};
  /** world AnyOf: name → names of items (or actor uuids) it matches */
  anyOf: Record<string, (name: string, actor: FakeActor | undefined) => boolean> = {};
  /** roll tables: name → names of what one roll gives */
  tables: Record<string, string[]> = {};
  picks: (number | undefined)[] = [];
  outcomes: ("success" | "fail" | undefined)[] = [];
  code: CodeHandlers = {};
  saves: Crafting[] = [];
  warnings: string[] = [];
  /** make the n-th call of take / give / addMoney / untake throw (counting from 1) */
  failOn?: { op: "take" | "give" | "money" | "untake"; call: number };
  calls = { take: 0, give: 0, money: 0, untake: 0 };
  log: string[] = [];
  /** bodies in Cost (5.6.0): token → key → the crafters that used it */
  used: Record<string, Record<string, string[]>> = {};
  /** the name kept with a mark (5.8.0): "token key" → name */
  usedNames: Record<string, string | undefined> = {};
  /** tokens of an actor (uuid → token uuids); without: one token "Token.<uuid>" */
  tokensOf: Record<string, string[]> = {};
  /** no Gamemaster online and the crafter does not own the tokens */
  noGM = false;
  /** the shared inventory (5.7.0): its actor and the orders; money is gp only (rate 1) */
  shared?: { actor: string; item: SharedOrder; money: SharedOrder };

  actor(uuid: string, data: Partial<FakeActor> = {}): FakeActor {
    this.actors[uuid] = { items: {}, gp: 0, script: 0, ...data };
    return this.actors[uuid];
  }

  tokens(actor: string): string[] {
    return this.tokensOf[actor] ?? [`Token.${actor}`];
  }

  private maybeFail(op: "take" | "give" | "money" | "untake") {
    this.calls[op]++;
    if (this.failOn?.op === op && this.failOn.call === this.calls[op]) throw new Error(`fake ${op} failed`);
  }

  ports(): Ports {
    const world = this;
    return {
      inventory: {
        count: (actor, ing) => world.actors[actor]?.items[ing.name] ?? 0,
        async take(actor, entries: Entry[]) {
          world.maybeFail("take");
          const a = world.actors[actor];
          for (const e of entries) {
            if ((a.items[e.name] ?? 0) < e.qty) throw new Error(`${actor} has not ${e.qty} ${e.name}`);
          }
          for (const e of entries) {
            a.items[e.name] -= e.qty;
            if (a.items[e.name] === 0) delete a.items[e.name];
            world.log.push(`take ${actor} ${e.qty} ${e.name}`);
          }
          return entries.map((e) => ({ name: e.name, qty: e.qty }));
        },
        async give(actor, entries: Entry[]) {
          world.maybeFail("give");
          const a = world.actors[actor];
          for (const e of entries) {
            a.items[e.name] = (a.items[e.name] ?? 0) + e.qty;
            world.log.push(`give ${actor} ${e.qty} ${e.name}`);
          }
          return entries.map((e) => ({ name: e.name, qty: e.qty }));
        },
        async untake(actor, entries: Entry[]) {
          world.maybeFail("untake");
          const a = world.actors[actor];
          for (const e of entries) {
            // without an undo (a crafting from 4.x): the item of the entry, as the Foundry port does
            const u = e.undo?.name ? e.undo : { name: e.name, qty: e.qty };
            a.items[u.name] = (a.items[u.name] ?? 0) + u.qty;
            world.log.push(`untake ${actor} ${e.qty} ${e.name}`);
          }
        },
        async ungive(actor, entries: Entry[]) {
          const a = world.actors[actor];
          for (const e of entries) {
            a.items[e.undo.name] -= e.undo.qty;
            if (a.items[e.undo.name] === 0) delete a.items[e.undo.name];
            world.log.push(`ungive ${actor} ${e.qty} ${e.name}`);
          }
        },
        canAdd: (actor, money) => world.actors[actor].gp + (money.gp ?? 0) >= 0,
        async addMoney(actor, money) {
          world.maybeFail("money");
          const a = world.actors[actor];
          if (a.gp + (money.gp ?? 0) < 0) throw new Error("not enough money");
          a.gp += money.gp ?? 0;
          world.log.push(`money ${actor} ${money.gp ?? 0}`);
        },
      },
      scripts: {
        check: async () => ({ ok: true }),
        pay: async (ref, actor, qty) => void (world.actors[actor].script += qty),
        refund: async (ref, actor, qty) => void (world.actors[actor].script -= qty),
      },
      matcher: {
        async candidates(anyOf: Ingredient, actor: string) {
          const test = world.anyOf[anyOf.name];
          if (!test) return [];
          const a = world.actors[actor];
          if (anyOf.data?.target === "actors") {
            return (a.near ?? []).filter((uuid) => test(uuid, world.actors[uuid]))
              .flatMap((uuid) => world.tokens(uuid).map((token) => ({ kind: "actor", ref: uuid, qty: 1, name: uuid, img: "", data: { token } })));
          }
          return Object.entries(a.items)
            .filter(([name]) => test(name, a))
            .map(([name, qty]) => ({ kind: "item", ref: `Item.${name}`, qty, name, img: "" }));
        },
      },
      nearby: {
        check: (ing, actor) => ((world.actors[actor].near ?? []).includes(ing.ref) ? { ok: true } : { ok: false, reason: `${ing.name} not next to you` }),
        async candidates(ing, actor) {
          if (!(world.actors[actor].near ?? []).includes(ing.ref)) return [];
          return world.tokens(ing.ref).map((token) => ({ kind: "actor", ref: ing.ref, qty: 1, name: ing.name, img: "", data: { token } }));
        },
      },
      bodies: {
        check(token, key, crafter, perCrafter) {
          const by = world.used[token]?.[key];
          if (by && (!perCrafter || by.includes(crafter))) return { ok: false, reason: `${token} used` };
          if (world.noGM) return { ok: false, reason: "needs GM" };
          return { ok: true };
        },
        async use(token, key, crafter, perCrafter, name) {
          if (this.check(token, key, crafter, perCrafter).ok === false) throw new Error(`${token} used`);
          const marks = (world.used[token] ??= {});
          marks[key] = [...(marks[key] ?? []), crafter];
          world.usedNames[`${token} ${key}`] = name;
          world.log.push(`use ${token} ${key} ${crafter}`);
        },
        async unuse(token, key, crafter) {
          const by = (world.used[token]?.[key] ?? []).filter((b) => b !== crafter);
          if (by.length) world.used[token][key] = by;
          else delete world.used[token]?.[key];
          world.log.push(`unuse ${token} ${key} ${crafter}`);
        },
      },
      tables: {
        async roll(ing) {
          const out: Ingredient[] = [];
          for (let i = 0; i < ing.qty; i++) {
            for (const name of world.tables[ing.name] ?? []) {
              const same = out.find((o) => o.name === name);
              if (same) same.qty++;
              else out.push({ kind: "item", ref: `Item.${name}`, qty: 1, name, img: "" });
            }
          }
          return out;
        },
      },
      checks: {
        label: (check: CheckDef) => check.data?.name ?? check.type,
        async roll() {
          const outcome = world.outcomes.length ? world.outcomes.shift() : "success";
          if (outcome === undefined) return undefined;
          return outcome === "success" ? { success: 1, fail: 0 } : { success: 0, fail: 1 };
        },
      },
      code: {
        async run(moment, ctx, ...args) {
          await world.code[moment]?.(ctx, ...args);
        },
      },
      store: { save: async (c) => void world.saves.push(JSON.parse(JSON.stringify(c))) },
      choose: { pick: async () => world.picks.shift() },
      shared: world.shared ? {
        of: (crafter) => world.shared?.actor,
        order: (kind) => world.shared![kind],
        coins: (actor) => ({ gp: world.actors[actor]?.gp ?? 0 }),
        rates: () => ({ gp: 1 }),
      } : undefined,
      clock: { now: () => 1000 },
      warn: (m) => void world.warnings.push(m),
    };
  }
}

/** an ingredient of the test recipes */
export const ing = (name: string, qty = 1, kind = "item", data?: Record<string, any>): Ingredient => ({
  kind,
  ref: kind === "money" ? name : `Item.${name}`,
  qty,
  name,
  img: "",
  data,
});
