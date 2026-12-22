import { describe, expect, it } from "vitest";
import { kindOf, recipeFromLegacy, setLegacyLookup } from "../../src/core/legacy.js";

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
  it("the options of an activation (5.5.0): kept as they are, not in legacy", () => {
    const r = recipeFromLegacy({ activation: ["tokenContext"], activationOptions: { tokenContext: { atOnce: true } } });
    expect(r.activationOptions).toEqual({ tokenContext: { atOnce: true } });
    expect(r.legacy?.activationOptions).toBeUndefined();
    expect(recipeFromLegacy({}).activationOptions).toBeUndefined();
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

describe("recipeFromLegacy: data before 4.0 (versions 2 and 3)", () => {
  it("attendants / ingredients / results: each component its own slot", () => {
    const r = recipeFromLegacy({ attendants: { a: item("Hammer") }, ingredients: { x: item("Ore", 2), y: item("Coal") }, results: { z: item("Sword") } });
    expect(r.requires.map((s) => s.options.map((o) => o.name))).toEqual([["Hammer"]]);
    expect(r.costs.map((s) => [s.id, s.options.map((o) => `${o.qty} ${o.name}`)])).toEqual([["1", ["2 Ore"]], ["2", ["1 Coal"]]]);
    expect(r.results[0].options[0].name).toBe("Sword");
  });
  it("tests: skill, ability, hit, tool as the BSA tests", () => {
    const r = recipeFromLegacy({
      tests: { fails: 2, consume: true, ands: { 1: { hits: 1, ors: {
        1: { type: "skill", uuid: "arc", check: 12 }, 2: { type: "ability", uuid: "str", check: 10 },
        3: { type: "hit", uuid: "Step" }, 4: { type: "tool", uuid: "Item.saw", check: 8 },
      } } } },
    });
    expect(r.checks).toEqual({ fails: 2, failsInARow: false, steps: [{ hits: 1, options: [
      { type: "SkillTest", data: { dc: 12, skill: "arc" } }, { type: "AbilityTest", data: { dc: 10, ability: "str" } },
      { type: "IncrementStep", data: { name: "Step" } }, { type: "ToolTest", data: { dc: 8, tool: "Item.saw" } },
    ] }] });
    expect(r.consumeOnFail).toBe(true);
    expect(r.legacy).toBeUndefined();
  });
  it("skill: one check; ability-xyz an ability check", () => {
    expect(recipeFromLegacy({ skill: { name: "arc-x", dc: 9 } }).checks?.steps[0].options).toEqual([{ type: "SkillTest", data: { dc: 9, skill: "arc" } }]);
    expect(recipeFromLegacy({ skill: { name: "ability-dex", dc: 7 } }).checks?.steps[0].options).toEqual([{ type: "AbilityTest", data: { dc: 7, ability: "dex" } }]);
  });
  it("tool: the item is a requirement (found by the Foundry layer)", () => {
    setLegacyLookup((uuid) => (uuid === "Item.saw" ? { name: "Saw", img: "saw.png" } : undefined));
    const r = recipeFromLegacy({ tool: "Item.saw", required: { g: { h: item("Hammer") } } });
    expect(r.requires.map((s) => s.options[0])).toMatchObject([{ name: "Hammer" }, { kind: "item", ref: "Item.saw", name: "Saw", qty: 1 }]);
    setLegacyLookup(() => undefined);
  });
});
