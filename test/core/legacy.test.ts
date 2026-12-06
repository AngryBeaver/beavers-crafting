import { describe, expect, it } from "vitest";
import { kindOf, recipeFromLegacy } from "../../src/core/legacy.js";

const item = (name: string, quantity = 1, type = "Item") => ({ id: name, uuid: `Item.${name}`, type, name, img: "", quantity });

describe("recipeFromLegacy", () => {
  const legacy = {
    input: {
      g1: { k1: item("Ore", 2) },
      g2: { k2: item("Iron"), k3: item("Copper") },
      g3: { k4: { ...item("gp", 3, "item"), id: "gp", flags: { "beavers-crafting": { subtype: "money" } } } },
      g4: { k5: item("Effort", 1, "Script") },
    },
    required: { r1: { k6: item("Hammer") }, r2: { k7: item("Forge", 2, "Actor") }, r3: { k8: item("Any Gem", 1, "AnyOf") } },
    output: { o1: { k9: item("Sword") }, o2: { k10: item("Loot", 2, "RollTable") }, o3: { k11: item("Fanfare", 1, "Macro") } },
    currency: { name: "gp", value: 5 },
    beaversTests: { fails: 2, consume: true, failsInARow: true, ands: { 1: { hits: 2, ors: { 1: { type: "SkillTest", data: { skill: "arc", dc: 10 } }, 2: { type: "IncrementStep", data: {} } } } } },
    macro: "{ start() {} }",
    folder: "Smith",
    kind: "blueprint",
    activation: ["tokenContext"],
    timeToCraft: "interaction",
    somethingElse: 1,
  };
  const recipe = recipeFromLegacy(legacy, "Sword", "sword.png");

  it("maps the sections to slots, one option per component", () => {
    expect(recipe.costs.map((s) => s.options.map((o) => o.name))).toEqual([["Ore"], ["Iron", "Copper"], ["gp"], ["Effort"], ["gp"]]);
    expect(recipe.requires.map((s) => s.options[0].kind)).toEqual(["item", "actor", "anyOf"]);
    expect(recipe.results.map((s) => s.options[0].kind)).toEqual(["item", "table", "macro"]);
  });
  it("money: component and recipe currency", () => {
    expect(recipe.costs[2].options[0]).toMatchObject({ kind: "money", ref: "gp", qty: 3 });
    expect(recipe.costs[4].options[0]).toMatchObject({ kind: "money", ref: "gp", qty: 5, data: { recipeCurrency: true } });
  });
  it("keeps the old component (BSA finds items by it) and its key", () => {
    expect(recipe.costs[0].options[0].data).toMatchObject({ key: "k1", component: { name: "Ore", quantity: 2 } });
    expect(recipe.costs[0].options[0]).toMatchObject({ ref: "Item.Ore", qty: 2 });
  });
  it("checks, consume, the rest", () => {
    expect(recipe.checks).toEqual({ fails: 2, failsInARow: true, steps: [{ hits: 2, options: [{ type: "SkillTest", data: { skill: "arc", dc: 10 } }, { type: "IncrementStep", data: {} }] }] });
    expect(recipe).toMatchObject({ version: 5, name: "Sword", img: "sword.png", kind: "blueprint", folder: "Smith", time: "interaction", consumeOnFail: true, code: "{ start() {} }", activation: ["tokenContext"], legacy: { somethingElse: 1 } });
  });
  it("an empty recipe", () => {
    const empty = recipeFromLegacy({});
    expect(empty).toMatchObject({ requires: [], costs: [], results: [], checks: undefined, consumeOnFail: false, kind: "recipe", time: undefined });
  });
  it("kindOf", () => {
    expect(kindOf({ type: "Currency" })).toBe("money");
    expect(kindOf({ type: "item", flags: { "beavers-crafting": { subtype: "money" } } })).toBe("money");
    expect(kindOf({ type: "Item" })).toBe("item");
    expect(kindOf({ type: "item" })).toBe("item");
  });
});
