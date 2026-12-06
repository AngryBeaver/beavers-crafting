/**
 * The compatibility view (step 4): code written for 4.x (recipeData, result, the hooks start / processed) works on
 * the 5.0 engine. The four behaviour scenarios that use the old macro API, looting's prepare and artificer's hook.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Ingredient, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { Machine } from "../../src/core/machine.js";
import { openLegacyView } from "../../src/core/compat.js";
import type { Ctx } from "../../src/core/ctx.js";
import type { Ports } from "../../src/core/ports.js";
import { World, ing } from "./fakes.js";

const slot = (id: string, ...options: Ingredient[]) => ({ id, options });
const comp = (name: string, quantity = 1, type = "Item") => ({ id: name, uuid: `Item.${name}`, type, name, img: "", quantity });

function full(build?: (r: Recipe) => void): Recipe {
  const r = emptyRecipe("Sword");
  r.requires.push(slot("q1", ing("Hammer")));
  r.costs.push(slot("c1", ing("Ore", 2)), slot("c2", ing("Coal")), slot("c3", ing("gp", 3, "money")));
  r.costs.push(slot("currency", ing("gp", 5, "money", { recipeCurrency: true })));
  r.results.push(slot("o1", ing("Sword")));
  r.checks = { steps: [{ hits: 1, options: [{ type: "IncrementStep", data: {} }] }], fails: 1 };
  build?.(r);
  return r;
}
const simple = () => {
  const r = emptyRecipe("Simple");
  r.costs.push(slot("c1", ing("Ore")));
  r.results.push(slot("o1", ing("Sword")));
  return r;
};

/** old code: runs with the views, as foundry/code.ts runs it */
const old = (fn: (v: ReturnType<typeof openLegacyView>, ctx: Ctx, ...args: any[]) => any, success?: boolean) =>
  async (ctx: Ctx, ...args: any[]) => {
    const v = openLegacyView(ctx, { success: typeof args[0] === "boolean" ? args[0] : success });
    try {
      await fn(v, ctx, ...args);
    } finally {
      v.done();
    }
  };

let world: World;
let ports: Ports;
beforeEach(() => {
  world = new World();
  ports = world.ports();
});

async function craft(r: Recipe, items: Record<string, number>, gp = 0) {
  world.actor("A", { items: { ...items }, gp });
  const result = await new Machine(ports).craft(await plan(r, "A", ports));
  return { items: world.actors.A.items, gp: world.actors.A.gp, status: result.crafting?.status, crafting: result.crafting };
}

describe("the four behaviour scenarios of the old macro API", () => {
  it("macro: extra result (result.updateComponent produced)", async () => {
    world.code.start = old((v) => v.result.updateComponent("produced", comp("Bonus")));
    expect(await craft(simple(), { Ore: 1 })).toMatchObject({ items: { Sword: 1, Bonus: 1 }, status: "succeeded" });
  });
  it("macro: cost kept on fail (userInteraction always)", async () => {
    world.outcomes = ["fail"];
    world.code.start = old((v) => {
      const ore = Object.values(Object.values(v.recipeData.input)[0] as any)[0];
      v.result.updateComponent("consumed", ore, (cr: any) => (cr.userInteraction = "always"));
    });
    const out = await craft(full(), { Hammer: 1, Ore: 5, Coal: 2 }, 20);
    // Ore stays used, Coal and the money come back
    expect(out).toMatchObject({ items: { Hammer: 1, Ore: 3, Coal: 2 }, gp: 20, status: "failed" });
  });
  it("macro: price from resultChosen (recipeData.currency)", async () => {
    const r = simple();
    r.costs.push(slot("currency", ing("gp", 1, "money", { recipeCurrency: true })));
    world.code.chosen = old((v, ctx, ing, section) => {
      if (section === "results") v.recipeData.currency = { name: "gp", value: 7 };
    });
    expect(await craft(r, { Ore: 1 }, 20)).toMatchObject({ items: { Sword: 1 }, gp: 13, status: "succeeded" });
  });
  it("macro: finish removes the result (result.deleteComponent)", async () => {
    world.code.finish = old((v) => v.result.deleteComponent("produced", Object.values(Object.values(v.recipeData.output)[0] as any)[0]));
    expect(await craft(simple(), { Ore: 1 })).toMatchObject({ items: {}, status: "succeeded" });
  });
});

describe("our modules", () => {
  it("looting: requiredChosen replaces the results, sets the check and rewrites the macro", async () => {
    world.tables["Gems"] = ["Ruby"];
    const r = emptyRecipe("Search");
    r.requires.push(slot("q1", ing("Body")));
    r.code = "{ requiredChosen() {} }";
    let changed: any;
    world.code.chosen = async (ctx, i, section) => {
      if (section !== "requires") return;
      const v = openLegacyView(ctx);
      v.recipeData.output = { 1: { a: comp("Coin", 3) }, 2: { b: comp("Gems", 1, "RollTable") } };
      v.recipeData.beaversTests = { fails: 1, consume: true, ands: { 1: { hits: 1, ors: { 1: { type: "SkillTest", data: { skill: "inv", dc: 12 } } } } } };
      v.recipeData.macro = "{ finish() {} }";
      changed = v.done();
    };
    const p = await plan(r, "A", ports);
    expect(p.results.map((x) => [x.kind, x.name, x.qty])).toEqual([["item", "Coin", 3], ["table", "Gems", 1]]);
    expect(p.recipe.checks!.steps[0].options[0].data.skill).toBe("inv");
    expect(p.recipe.consumeOnFail).toBe(true);
    expect(p.recipe.code).toBe("{ finish() {} }");
    expect(changed.macro).toEqual({ before: "{ requiredChosen() {} }", after: "{ finish() {} }" });
    world.actor("A", { items: { Body: 1 } });
    const { crafting } = await new Machine(ports).craft(p);
    // the table added by code is rolled before the start
    expect(crafting!.status).toBe("succeeded");
    expect(world.actors.A.items).toEqual({ Body: 1, Coin: 3, Ruby: 1 });
  });

  it("artificer: the hook start halves the steps of the checks", async () => {
    ports.hooks = {
      async start(ctx) {
        const v = openLegacyView(ctx);
        for (const step of Object.values(v.recipeData.beaversTests.ands) as any[]) step.hits = Math.max(1, Math.ceil(step.hits / 2));
        v.done();
      },
    };
    const r = full((r) => (r.checks!.steps[0].hits = 4));
    world.outcomes = ["success", "success", "success", "success"];
    const out = await craft(r, { Hammer: 1, Ore: 5, Coal: 2 }, 20);
    expect(out.status).toBe("succeeded");
    expect(out.crafting!.checks.hits).toBe(2);
  });

  it("artificer: resultChosen points the result at the item of the book (uuid, img)", async () => {
    world.code.chosen = async (ctx, i, section) => {
      if (section !== "results") return;
      const v = openLegacyView(ctx);
      const component = v.component(i);
      component.uuid = "Item.Book Sword";
      component.name = "Book Sword";
      component.img = "book.png";
      v.done();
    };
    const p = await plan(simple(), "A", ports);
    expect(p.results[0]).toMatchObject({ ref: "Item.Book Sword", name: "Book Sword", img: "book.png" });
    world.actor("A", { items: { Ore: 1 } });
    await new Machine(ports).craft(p);
    expect(world.actors.A.items).toEqual({ "Book Sword": 1 });
  });
  it("potions: wrapped components (BSA), result.updateComponent stacks the essence", async () => {
    const r = simple();
    r.results[0].options[0] = ing("Essence");
    const wrapped: any[] = [];
    world.code.start = async (ctx) => {
      const v = openLegacyView(ctx, { wrap: (c) => (wrapped.push(c), Object.assign(Object.create({ getEntity: () => c.name }), c)) });
      const potion = Object.values(v.recipeData.input.c1)[0] as any;
      expect(potion.getEntity()).toBe("Ore");
      v.result.updateComponent("produced", { ...comp("Essence"), quantity: 3 });
      v.done();
    };
    expect(await craft(r, { Ore: 1 })).toMatchObject({ items: { Essence: 4 }, status: "succeeded" });
  });
  it("the hook processed gets the ended crafting", async () => {
    const seen: string[] = [];
    ports.hooks = { processed: async (c) => void seen.push(c.status) };
    await craft(simple(), { Ore: 1 });
    expect(seen).toEqual(["succeeded"]);
  });
});

describe("the view itself", () => {
  it("shows the plan in the old shape; an unchanged view changes nothing", async () => {
    world.actor("A", { items: {} });
    const p = await plan(full(), "A", ports);
    let data: any;
    world.code.start = async (ctx) => {
      const v = openLegacyView(ctx);
      data = v.recipeData;
      expect(v.done()).toEqual({});
    };
    const before = JSON.stringify([p.costs, p.results, p.recipe.checks]);
    await ports.code.run("start", (await import("../../src/core/ctx.js")).contextForPlan(p));
    expect(JSON.stringify([p.costs, p.results, p.recipe.checks])).toBe(before);
    expect(Object.keys(data.input)).toEqual(["c1", "c2", "c3"]);
    expect(data.currency).toEqual({ name: "gp", value: 5 });
    expect(data.beaversTests.ands[1].hits).toBe(1);
  });
  it("a quantity changed in recipeData is carried back", async () => {
    world.code.start = old((v) => {
      (Object.values(v.recipeData.input.c1)[0] as any).quantity = 4;
    });
    expect(await craft(simple(), { Ore: 5 })).toMatchObject({ items: { Ore: 1, Sword: 1 } });
  });
});
