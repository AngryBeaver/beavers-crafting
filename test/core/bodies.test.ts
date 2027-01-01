/**
 * Bodies in Cost (5.6.0): an actor next to the crafter (dropped, or an AnyOf of actors) as a cost. Paying it uses its
 * token up, once per body; a shared name counts recipes together; per crafter counts each crafter on its own.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Ingredient, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { evaluate } from "../../src/core/evaluate.js";
import { Machine } from "../../src/core/machine.js";
import { World, ing } from "./fakes.js";

const slot = (id: string, ...options: Ingredient[]) => ({ id, options });

/** an AnyOf of dead creatures as body in Cost */
const deadCreature = (once: Record<string, any> = { id: "line1" }, extra: Partial<Ingredient> = {}): Ingredient =>
  ({ ...ing("Dead creature", 1, "anyOf", { target: "actors", once }), ...extra });
/** a dropped actor as body in Cost */
const droppedWolf = (once: Record<string, any> = { id: "line2" }): Ingredient => ({ ...ing("Wolf", 1, "actor", { once }), ref: "Wolf" });

function skin(build?: (r: Recipe) => void, body: Ingredient = deadCreature()): Recipe {
  const r = emptyRecipe("Skin");
  r.costs.push(slot("c1", body));
  r.results.push(slot("o1", ing("Pelt")));
  build?.(r);
  return r;
}

let world: World;
let machine: Machine;
beforeEach(() => {
  world = new World();
  machine = new Machine(world.ports());
  world.anyOf["Dead creature"] = (uuid) => uuid.startsWith("Wolf");
  world.actor("Wolf");
  world.actor("A", { near: ["Wolf"] });
  world.actor("B", { near: ["Wolf"] });
});

async function craft(r: Recipe, crafter = "A") {
  const p = await plan(r, crafter, world.ports());
  return machine.craft(p);
}

describe("a body in Cost", () => {
  it("is used up once: the second crafting is refused", async () => {
    expect((await craft(skin())).crafting?.status).toBe("succeeded");
    expect(world.used["Token.Wolf"]).toEqual({ line1: ["A"] });
    expect(world.actors.A.items).toEqual({ Pelt: 1 });
    const second = await craft(skin());
    expect(second.crafting).toBeUndefined();
    expect(world.actors.A.items).toEqual({ Pelt: 1 });
  });

  it("is used up for everyone, unless per crafter", async () => {
    await craft(skin());
    expect((await craft(skin(), "B")).crafting).toBeUndefined();
    const perCrafter = () => skin(undefined, deadCreature({ id: "line1", perCrafter: true }));
    // A used it already (the mark counts for A), B may once
    expect((await craft(perCrafter(), "A")).crafting).toBeUndefined();
    expect((await craft(perCrafter(), "B")).crafting?.status).toBe("succeeded");
    expect((await craft(perCrafter(), "B")).crafting).toBeUndefined();
    expect(world.used["Token.Wolf"].line1).toEqual(["A", "B"]);
  });

  it("each line counts on its own; a shared name counts recipes together", async () => {
    await craft(skin());
    // another recipe (another line id): the wolf can still pay
    expect((await craft(skin(undefined, deadCreature({ id: "horn" })))).crafting?.status).toBe("succeeded");
    // both shared as "harvest": the first uses it up for the other
    world.used = {};
    expect((await craft(skin(undefined, deadCreature({ id: "x", shared: "harvest" })))).crafting?.status).toBe("succeeded");
    expect((await craft(skin(undefined, deadCreature({ id: "y", shared: " harvest " })))).crafting).toBeUndefined();
    expect(Object.keys(world.used["Token.Wolf"])).toEqual(["harvest"]);
  });

  it("keeps the recipe's name with a line's mark, not with a shared name (5.8.0)", async () => {
    await craft(skin());
    expect(world.usedNames["Token.Wolf line1"]).toBe("Skin");
    await craft(skin(undefined, deadCreature({ id: "x", shared: "harvest" })));
    expect(world.usedNames["Token.Wolf harvest"]).toBeUndefined();
  });

  it("a failed crafting: used up, unless the cost is kept (refunded)", async () => {
    const checked = (body: Ingredient) => skin((r) => {
      r.checks = { steps: [{ hits: 1, options: [{ type: "IncrementStep", data: {} }] }], fails: 1 };
    }, body);
    world.outcomes = ["fail"];
    expect((await craft(checked(deadCreature({ id: "a" }, { keepOnFail: true })))).crafting?.status).toBe("failed");
    expect(world.used["Token.Wolf"]?.a).toBeDefined();
    world.outcomes = ["fail"];
    expect((await craft(checked(deadCreature({ id: "b" })))).crafting?.status).toBe("failed");
    expect(world.used["Token.Wolf"]?.b).toBeUndefined();
  });

  it("only the tokens that can still pay are offered", async () => {
    world.tokensOf.Wolf = ["Token.w1", "Token.w2"];
    world.used["Token.w1"] = { line1: ["B"] };
    // one token left: chosen without asking
    const p = await plan(skin(), "A", world.ports());
    expect(p.costs.map((c) => c.data?.token)).toEqual(["Token.w2"]);
    expect(p.target).toBe("Wolf");
  });

  it("a dropped actor: one of its tokens in reach is the body", async () => {
    world.tokensOf.Wolf = ["Token.w1", "Token.w2"];
    world.picks = [1];
    expect((await craft(skin(undefined, droppedWolf()))).crafting?.status).toBe("succeeded");
    expect(world.used).toEqual({ "Token.w2": { line2: ["A"] } });
    // the other token can still pay, then none
    expect((await craft(skin(undefined, droppedWolf()))).crafting?.status).toBe("succeeded");
    const third = await plan(skin(undefined, droppedWolf()), "A", world.ports());
    expect(third.problems).toEqual(["Token.w1 used"]);
  });

  it("one token pays only one line", async () => {
    const r = skin((r) => r.costs.push(slot("c2", deadCreature({ id: "line9" }))));
    const p = await plan(r, "A", world.ports());
    const evaluation = await evaluate(p, world.ports());
    expect(evaluation.ok).toBe(false);
    expect((await machine.craft(p)).crafting).toBeUndefined();
    expect(world.used).toEqual({});
  });

  it("without a Gamemaster online a body the crafter can not mark does not pay", async () => {
    world.noGM = true;
    const p = await plan(skin(), "A", world.ports(), { preview: true });
    const evaluation = await evaluate(p, world.ports());
    expect(evaluation.ok).toBe(false);
    expect((await craft(skin())).crafting).toBeUndefined();
  });

  it("in Required an actor is not used up", async () => {
    const r = emptyRecipe("Look");
    r.requires.push(slot("q1", { ...ing("Wolf", 1, "actor"), ref: "Wolf" }));
    r.results.push(slot("o1", ing("Note")));
    expect((await craft(r)).crafting?.status).toBe("succeeded");
    expect((await craft(r)).crafting?.status).toBe("succeeded");
    expect(world.used).toEqual({});
  });
});
