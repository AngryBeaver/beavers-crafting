/** craftings stored by 4.x go on with the 5.0 engine (step 2: the Crafting DataModel's migrateData) */
import { beforeEach, describe, expect, it } from "vitest";
import { craftingFromLegacy, isLegacyCrafting } from "../../src/core/legacyCrafting.js";
import { Machine } from "../../src/core/machine.js";
import type { Ports } from "../../src/core/ports.js";
import { World } from "./fakes.js";

const comp = (name: string, quantity: number, type = "Item") => ({ id: name, uuid: `Item.${name}`, type, name, img: "", quantity });
const cr = (component: any, isProcessed: boolean, userInteraction: string, originalQuantity = Math.abs(component.quantity)) =>
  ({ component, isProcessed, userInteraction, originalQuantity });

/** a 4.x crafting "by interaction" after its start: 2 Ore and 5 gp paid, the Sword not given yet, one check to roll */
function running(consume = false) {
  const recipe = {
    input: { 1: { a: comp("Ore", 2) } },
    required: { 2: { b: comp("Hammer", 1) } },
    output: { 3: { c: comp("Sword", 1) } },
    currency: { name: "gp", value: 5 },
    beaversTests: { fails: 1, consume, ands: { 1: { hits: 1, ors: { 1: { type: "SkillTest", data: { skill: "ath", dc: 10 } } } } } },
    macro: "",
  };
  return {
    uuid: "Actor.Smith.Crafting.abc123",
    name: "Sword",
    img: "sword.png",
    startAt: 10,
    lastAt: 10,
    endAt: 0,
    recipeUuid: "Item.SwordRecipe",
    recipe,
    restore: [{ name: "Ore", quantity: 2, flags: { exact: true } }],
    result: {
      _actorUpdate: {},
      _hasException: false,
      _components: {
        required: { _data: [cr(comp("Hammer", -1), true, "never")] },
        consumed: { _data: [cr(comp("Ore", -2), true, consume ? "always" : "onSuccess")] },
        produced: { _data: [cr(comp("Sword", 1), false, "onSuccess", 0)] },
      },
      _tests: { hits: 0, fails: 0, maxHits: 1, maxFails: 1 },
      _currencyResult: { name: "gp", value: -5, hasError: false, isConsumed: true },
      _chatAddition: {},
      _recipe: recipe,
    },
  };
}

let world: World;
let ports: Ports;
beforeEach(() => {
  world = new World();
  world.actor("Smith", { items: { Hammer: 1 }, gp: 0 });
  ports = world.ports();
});

describe("craftingFromLegacy", () => {
  it("tells 4.x data apart", () => {
    expect(isLegacyCrafting(running())).toBe(true);
    expect(isLegacyCrafting({ version: 5, result: {} })).toBe(false);
  });

  it("a running crafting: what was paid is done, the result is open", () => {
    const c = craftingFromLegacy(running(), { crafter: "Smith", isSame: (a, b) => a.name === b.name });
    expect(c).toMatchObject({ version: 5, id: "Actor-Smith-Crafting-abc123", status: "running", recipeUuid: "Item.SwordRecipe", crafter: "Smith", startedAt: 10 });
    expect(c.ledger.map((e) => [e.op, e.kind, e.name, e.qty, e.when, e.refundOnFail, e.state])).toEqual([
      ["take", "item", "Ore", 2, "start", true, "done"],
      ["take", "money", "gp", 5, "start", true, "done"],
      ["give", "item", "Sword", 1, "success", false, "open"],
    ]);
    expect(c.ledger[0].undo).toEqual({ restore: { name: "Ore", quantity: 2, flags: { exact: true } } });
    expect(c.requires.map((i) => i.name)).toEqual(["Hammer"]);
    expect(c.recipe.checks!.steps[0].hits).toBe(1);
  });

  it("goes on with the 5.0 engine: a success gives the Sword", async () => {
    world.outcomes = ["success"];
    const c = craftingFromLegacy(running(), { crafter: "Smith" });
    await new Machine(ports).rollCheck(c);
    expect(c.status).toBe("succeeded");
    expect(world.actors.Smith.items).toEqual({ Hammer: 1, Sword: 1 });
  });

  it("a failure gives back what 4.x took (Ore and gp)", async () => {
    world.outcomes = ["fail"];
    const c = craftingFromLegacy(running(), { crafter: "Smith" });
    await new Machine(ports).rollCheck(c);
    expect(c.status).toBe("failed");
    expect(world.actors.Smith.items).toEqual({ Hammer: 1, Ore: 2 });
    expect(world.actors.Smith.gp).toBe(5);
  });

  it("consume on fail: a failure keeps what was taken", async () => {
    world.outcomes = ["fail"];
    const c = craftingFromLegacy(running(true), { crafter: "Smith" });
    expect(c.ledger.filter((e) => e.op === "take").every((e) => !e.refundOnFail)).toBe(true);
    await new Machine(ports).rollCheck(c);
    expect(world.actors.Smith.items).toEqual({ Hammer: 1 });
    expect(world.actors.Smith.gp).toBe(0);
  });

  it("finished craftings: succeeded, failed by the checks, failed by the macro", () => {
    const done = running();
    Object.assign(done, { isFinished: true, endAt: 20 });
    done.result._components.produced._data[0].isProcessed = true;
    const ok = craftingFromLegacy(done, { crafter: "Smith" });
    expect(ok).toMatchObject({ status: "succeeded", endedAt: 20 });
    expect(ok.ledger[2].state).toBe("done");

    const failed = running();
    Object.assign(failed, { isFinished: true, endAt: 20 });
    failed.result._tests.fails = 1;
    expect(craftingFromLegacy(failed, { crafter: "Smith" })).toMatchObject({ status: "failed", failure: { reason: "check" } });

    const macro = running();
    Object.assign(macro, { isFinished: true, endAt: 20 });
    macro.result._hasException = true;
    expect(craftingFromLegacy(macro, { crafter: "Smith" })).toMatchObject({ status: "failed", failure: { reason: "code" } });
  });
});
