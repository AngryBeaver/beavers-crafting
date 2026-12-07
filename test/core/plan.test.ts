import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { evaluate } from "../../src/core/evaluate.js";
import { applyMoment, buildLedger, revertEntries } from "../../src/core/ledger.js";
import { World, ing } from "./fakes.js";

const recipe = (build: (r: Recipe) => void): Recipe => {
  const r = emptyRecipe("Test");
  build(r);
  return r;
};
const slot = (id: string, ...options) => ({ id, options });

let world: World;
beforeEach(() => {
  world = new World();
  world.actor("A", { items: { Ore: 5, Coal: 2, Hammer: 1, Copper: 2, Gem: 3 }, gp: 20 });
});

describe("plan", () => {
  it("one option: chosen; several: asked", async () => {
    world.picks = [1];
    const p = await plan(recipe((r) => r.costs.push(slot("c1", ing("Ore", 2)), slot("c2", ing("Iron"), ing("Copper")))), "A", world.ports());
    expect(p.costs.map((c) => c.name)).toEqual(["Ore", "Copper"]);
    expect(p.choices).toEqual({ "costs:c1": 0, "costs:c2": 1 });
  });
  it("a closed choice cancels", async () => {
    world.picks = [undefined];
    const p = await plan(recipe((r) => r.costs.push(slot("c2", ing("Iron"), ing("Copper")))), "A", world.ports());
    expect(p.cancelled).toBe(true);
  });
  it("preview: open choices stay open, nothing is asked", async () => {
    const p = await plan(recipe((r) => r.costs.push(slot("c2", ing("Iron"), ing("Copper")))), "A", world.ports(), { preview: true });
    expect(p.open.map((o) => o.slot.id)).toEqual(["c2"]);
    expect(p.costs).toEqual([]);
  });
  it("AnyOf: one candidate is taken, none is a problem", async () => {
    world.anyOf["Any Gem"] = (n) => n === "Gem";
    world.anyOf["Any Ruby"] = (n) => n === "Ruby";
    const p = await plan(recipe((r) => r.costs.push(slot("c1", ing("Any Gem", 2, "anyOf")), slot("c2", ing("Any Ruby", 1, "anyOf")))), "A", world.ports());
    expect(p.costs).toMatchObject([{ kind: "item", name: "Gem", qty: 2 }]);
    expect(p.problems.length).toBe(1);
  });
  it("tables are rolled, not in a preview", async () => {
    world.tables.Loot = ["Gem"];
    const r = recipe((r) => r.results.push(slot("o1", ing("Loot", 2, "table"))));
    expect((await plan(r, "A", world.ports())).results).toMatchObject([{ name: "Gem", qty: 2 }]);
    expect((await plan(r, "A", world.ports(), { preview: true })).results).toMatchObject([{ name: "Loot", kind: "table" }]);
  });
  it("code chosen changes a cost, requirements first", async () => {
    const order: string[] = [];
    world.code.chosen = (ctx, i, section) => {
      order.push(`${section}:${i.name}`);
      if (section === "results") ctx.costs.find((c) => c.kind === "money")!.qty = 7;
    };
    const p = await plan(recipe((r) => {
      r.costs.push(slot("c1", ing("gp", 1, "money")));
      r.requires.push(slot("q1", ing("Hammer")));
      r.results.push(slot("o1", ing("Sword")));
    }), "A", world.ports());
    expect(order).toEqual(["requires:Hammer", "costs:gp", "results:Sword"]);
    expect(p.costs[0].qty).toBe(7);
  });
  it("runCode false (the recipe list): code chosen is not run", async () => {
    let ran = 0;
    world.code.chosen = () => {
      ran++;
    };
    await plan(recipe((r) => r.costs.push(slot("c1", ing("Ore")))), "A", world.ports(), { preview: true, runCode: false });
    expect(ran).toBe(0);
  });
  it("preview with choices made (the crafting window): the one-of and the AnyOf candidate are planned", async () => {
    world.anyOf["Any Gem"] = (n) => n === "Gem" || n === "Ore";
    const r = recipe((r) => r.costs.push(slot("c1", ing("Iron"), ing("Any Gem", 1, "anyOf"))));
    const open = await plan(r, "A", world.ports(), { preview: true, choices: { "costs:c1": 1 } });
    expect(open.open).toMatchObject([{ slot: { id: "c1" }, option: { name: "Any Gem" } }]);
    const p = await plan(r, "A", world.ports(), { preview: true, choices: { "costs:c1": 1, "costs:c1/": 1 } });
    expect(p.open).toEqual([]);
    expect(p.costs).toMatchObject([{ kind: "item", qty: 1, data: { slot: "c1" } }]);
  });
});

describe("evaluate", () => {
  it("sums the same item, checks money together", async () => {
    const p = await plan(recipe((r) => r.costs.push(slot("c1", ing("Ore", 3)), slot("c2", ing("Ore", 3)), slot("c3", ing("gp", 15, "money")), slot("c4", ing("gp", 6, "money")))), "A", world.ports());
    const e = await evaluate(p, world.ports());
    expect(e.ok).toBe(false);
    expect(e.missing).toEqual(["1× Ore", "21× gp"]);
  });
  it("open one-of: ok when one option is there", async () => {
    const p = await plan(recipe((r) => r.costs.push(slot("c2", ing("Iron"), ing("Copper")))), "A", world.ports(), { preview: true });
    expect((await evaluate(p, world.ports())).ok).toBe(true);
    const q = await plan(recipe((r) => r.costs.push(slot("c2", ing("Iron"), ing("Tin")))), "A", world.ports(), { preview: true });
    expect((await evaluate(q, world.ports())).missing).toEqual(["Iron / Tin"]);
  });
  it("requirements: item and actor next to me", async () => {
    world.actors.A.near = ["Forge"];
    const p = await plan(recipe((r) => r.requires.push(slot("q1", ing("Hammer")), slot("q2", { ...ing("Forge", 1, "actor"), ref: "Forge" }), slot("q3", { ...ing("Altar", 1, "actor"), ref: "Altar" }))), "A", world.ports());
    expect((await evaluate(p, world.ports())).missing).toEqual(["Altar not next to you"]);
  });
});

describe("ledger", () => {
  const crafting = (r: Recipe, costs, results) => ({
    version: 5 as const, id: "c", recipe: r, crafter: "A", choices: {}, status: "running" as const,
    checks: { hits: 0, fails: 0, log: [] }, requires: [], ledger: buildLedger(costs, results, "A", r), data: {}, startedAt: 0, lastAt: 0,
  });
  it("costs at start, results on success, refund rule from consumeOnFail / keepOnFail", () => {
    const r = recipe((r) => (r.consumeOnFail = false));
    const c = crafting(r, [ing("Ore", 2), { ...ing("Coal"), keepOnFail: true }], [ing("Sword"), { ...ing("Ash"), giveOnFail: true }]);
    expect(c.ledger.map((e) => [e.op, e.name, e.when, e.refundOnFail])).toEqual([
      ["take", "Ore", "start", true], ["take", "Coal", "start", false], ["give", "Sword", "success", false], ["give", "Ash", "finish", false],
    ]);
  });
  it("apply in runs of kind and actor, revert last first", async () => {
    const r = recipe(() => {});
    const c = crafting(r, [ing("Ore", 2), ing("Coal"), ing("gp", 3, "money"), ing("gp", 5, "money")], []);
    await applyMoment(c, "start", world.ports());
    expect(world.log).toEqual(["take A 2 Ore", "take A 1 Coal", "money A -8"]);
    expect(world.actors.A).toMatchObject({ items: { Ore: 3, Coal: 1 }, gp: 12 });
    await revertEntries(c, (e) => e.refundOnFail, world.ports());
    expect(world.log.slice(3)).toEqual(["money A 8", "untake A 1 Coal", "untake A 2 Ore"]);
    expect(world.actors.A).toMatchObject({ items: { Ore: 5, Coal: 2 }, gp: 20 });
    expect(c.ledger.every((e) => e.state === "reverted")).toBe(true);
  });
  it("an error leaves what was done marked done", async () => {
    world.failOn = { op: "money", call: 1 };
    const c = crafting(recipe(() => {}), [ing("Ore", 2), ing("gp", 3, "money")], []);
    await expect(applyMoment(c, "start", world.ports())).rejects.toThrow("fake money failed");
    expect(c.ledger.map((e) => e.state)).toEqual(["done", "open"]);
  });
});

describe("choices per section", () => {
  it("old recipes use the same group id in costs and results: a choice is per section", async () => {
    const world = new World();
    world.actor("A", { items: { Copper: 2 } });
    world.picks = [1];
    const r = emptyRecipe("x");
    r.costs.push({ id: "1", options: [ing("Iron"), ing("Copper")] });
    r.results.push({ id: "1", options: [ing("Sword")] });
    const p = await plan(r, "A", world.ports());
    expect(p.results.map((i) => i.name)).toEqual(["Sword"]);
    expect(p.choices).toEqual({ "costs:1": 1, "results:1": 0 });
  });
});
