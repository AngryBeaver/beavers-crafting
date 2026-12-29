/**
 * The shared inventory (5.7.0): costs split between the crafter and a party stash / party actor, results sent there.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Ingredient, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { evaluate } from "../../src/core/evaluate.js";
import { Machine } from "../../src/core/machine.js";
import { itemSplit, moneySplit, payAtMost } from "../../src/core/shared.js";
import { World, ing } from "./fakes.js";

const slot = (id: string, ...options: Ingredient[]) => ({ id, options });
const recipe = (build: (r: Recipe) => void) => {
  const r = emptyRecipe("Rope");
  build(r);
  return r;
};

let world: World;
beforeEach(() => {
  world = new World();
  world.actor("A");
  world.actor("S");
  world.shared = { actor: "S", item: "last", money: "last" };
});

async function craft(r: Recipe) {
  const p = await plan(r, "A", world.ports());
  return new Machine(world.ports()).craft(p);
}

describe("split rules", () => {
  it("items: stash first takes what the stash has, stash last only what the crafter lacks", () => {
    expect(itemSplit(5, 3, 4, "first")).toBe(4);
    expect(itemSplit(5, 3, 4, "last")).toBe(2);
    expect(itemSplit(5, 9, 4, "last")).toBe(0);
    expect(itemSplit(5, 0, 9, "never")).toBe(0);
  });
  it("money: the stash pays with its own coins, the biggest first, never more", () => {
    const rates = { gp: 100, sp: 10, cp: 1 };
    expect(payAtMost({ gp: 1, sp: 9 }, rates, 150)).toEqual({ gp: 1, sp: 5 });
    expect(payAtMost({ gp: 1 }, rates, 50)).toEqual({});
  });
  it("money: stash first, the crafter pays the rest", () => {
    const rates = { gp: 100, sp: 10, cp: 1 };
    expect(moneySplit({ gp: 3 }, { gp: 10 }, { gp: 1, sp: 5 }, rates, "first")).toEqual({ crafter: { gp: 1, sp: 5 }, shared: { gp: 1, sp: 5 } });
  });
  it("money: stash last pays only the shortfall; coins it can not change pay as much of the whole as they can", () => {
    const rates = { gp: 100, sp: 10, cp: 1 };
    expect(moneySplit({ gp: 3 }, { gp: 2 }, { gp: 5 }, rates, "last")).toEqual({ crafter: { gp: 2 }, shared: { gp: 1 } });
    expect(moneySplit({ gp: 3 }, { gp: 5 }, { gp: 5 }, rates, "last")).toEqual({ crafter: { gp: 3 }, shared: {} });
    // 5 sp short, the stash has one gold coin: it pays 1 gp of the 3 gp
    expect(moneySplit({ gp: 3 }, { gp: 2, sp: 5 }, { gp: 1 }, rates, "last")).toEqual({ crafter: { gp: 2 }, shared: { gp: 1 } });
  });
  it("money: a currency without a rate is not split", () => {
    expect(moneySplit({ zz: 3 }, {}, { zz: 5 }, { gp: 1 }, "first")).toEqual({ crafter: { zz: 3 }, shared: {} });
  });
});

describe("costs from the shared inventory", () => {
  it("stash last: the crafter's own first, the stash the rest; the stash's log names the crafter", async () => {
    world.actors.A.items = { Hemp: 2 };
    world.actors.S.items = { Hemp: 5 };
    const r = recipe((r) => {
      r.costs.push(slot("c1", ing("Hemp", 3)));
      r.results.push(slot("o1", ing("Rope")));
    });
    const res = await craft(r);
    expect(res.crafting?.status).toBe("succeeded");
    expect(world.actors.A.items).toEqual({ Rope: 1 });
    expect(world.actors.S.items).toEqual({ Hemp: 4 });
    expect(res.crafting?.shared).toBe("S");
  });
  it("stash first", async () => {
    world.shared!.item = "first";
    world.actors.A.items = { Hemp: 2 };
    world.actors.S.items = { Hemp: 2 };
    await craft(recipe((r) => r.costs.push(slot("c1", ing("Hemp", 3)))));
    expect(world.actors.A.items).toEqual({ Hemp: 1 });
    expect(world.actors.S.items).toEqual({});
  });
  it("never: only the crafter, the stash is not counted", async () => {
    world.shared!.item = "never";
    world.actors.A.items = { Hemp: 2 };
    world.actors.S.items = { Hemp: 5 };
    const res = await craft(recipe((r) => r.costs.push(slot("c1", ing("Hemp", 3)))));
    expect(res.refused).toBeDefined();
    expect(world.actors.S.items).toEqual({ Hemp: 5 });
  });
  it("requirements look only at the crafter", async () => {
    world.actors.S.items = { Hammer: 1 };
    const res = await craft(recipe((r) => r.requires.push(slot("q1", ing("Hammer")))));
    expect(res.refused).toBeDefined();
  });
  it("the window shows how many come from the stash", async () => {
    world.actors.A.items = { Hemp: 1 };
    world.actors.S.items = { Hemp: 5 };
    const p = await plan(recipe((r) => r.costs.push(slot("c1", ing("Hemp", 3)))), "A", world.ports(), { preview: true });
    const e = await evaluate(p, world.ports());
    expect(e.ok).toBe(true);
    expect(e.lines[0]).toMatchObject({ have: 6, fromShared: 2 });
  });
  it("a failed crafting gives each part back to where it came from", async () => {
    world.actors.A.items = { Hemp: 1 };
    world.actors.S.items = { Hemp: 5 };
    world.actors.A.gp = 1;
    world.actors.S.gp = 4;
    world.outcomes = ["fail"];
    const r = recipe((r) => {
      r.costs.push(slot("c1", ing("Hemp", 3)), slot("c2", ing("gp", 3, "money")));
      r.checks = { steps: [{ hits: 1, options: [{ type: "x", data: {} }] }], fails: 1 };
    });
    const res = await craft(r);
    expect(res.crafting?.status).toBe("failed");
    expect(world.actors.A).toMatchObject({ items: { Hemp: 1 }, gp: 1 });
    expect(world.actors.S).toMatchObject({ items: { Hemp: 5 }, gp: 4 });
  });
  it("money: stash last pays what the crafter lacks", async () => {
    world.actors.A.gp = 1;
    world.actors.S.gp = 10;
    const res = await craft(recipe((r) => r.costs.push(slot("c1", ing("gp", 3, "money")))));
    expect(res.crafting?.status).toBe("succeeded");
    expect(world.actors.A.gp).toBe(0);
    expect(world.actors.S.gp).toBe(8);
  });
  it("money: stash first pays what the stash has, the crafter the rest", async () => {
    world.shared!.money = "first";
    world.actors.A.gp = 5;
    world.actors.S.gp = 2;
    const res = await craft(recipe((r) => r.costs.push(slot("c1", ing("gp", 3, "money")))));
    expect(res.crafting?.status).toBe("succeeded");
    expect(world.actors.S.gp).toBe(0);
    expect(world.actors.A.gp).toBe(4);
  });
  it("costs of the target are never paid by the stash", async () => {
    world.actors.S.items = { Hemp: 5 };
    world.actor("T", { items: {} });
    const p = await plan(recipe((r) => r.costs.push(slot("c1", ing("Hemp", 1, "item", { actor: "T" })))), "A", world.ports(), { preview: true });
    expect((await evaluate(p, world.ports())).ok).toBe(false);
  });
});

describe("results to the shared inventory", () => {
  it("a recipe sends its results to the shared inventory", async () => {
    const res = await craft(recipe((r) => {
      r.results.push(slot("o1", ing("Rope")), slot("o2", ing("gp", 2, "money")));
      r.resultsTo = "shared";
    }));
    expect(res.crafting?.status).toBe("succeeded");
    expect(world.actors.S).toMatchObject({ items: { Rope: 1 }, gp: 2 });
    expect(world.actors.A).toMatchObject({ items: {}, gp: 0 });
  });
  it("without a shared inventory they go to the crafter", async () => {
    world.shared = undefined;
    await craft(recipe((r) => {
      r.results.push(slot("o1", ing("Rope")));
      r.resultsTo = "shared";
    }));
    expect(world.actors.A.items).toEqual({ Rope: 1 });
  });
  it("code sends them: ctx.results.to(ctx.shared), before and after the start", async () => {
    world.code.chosen = (ctx) => ctx.results.to(ctx.shared);
    await craft(recipe((r) => r.results.push(slot("o1", ing("Rope")))));
    expect(world.actors.S.items).toEqual({ Rope: 1 });
    world.code.chosen = undefined;
    world.code.finish = (ctx) => {
      ctx.results.to(ctx.shared);
      ctx.results.add({ name: "Knot" });
    };
    await craft(recipe((r) => r.results.push(slot("o1", ing("Rope")))));
    expect(world.actors.S.items).toEqual({ Rope: 2, Knot: 1 });
  });
});
