/**
 * Kinds of other modules (FEATURES #41: game["beavers-crafting"].v5.registerKind) and recipes that need a module.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Entry, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { Machine } from "../../src/core/machine.js";
import { registerPublicKind } from "../../src/core/kinds.js";
import { recipeFromLegacy } from "../../src/core/legacy.js";
import { recipeToLegacy } from "../../src/core/compat.js";
import type { Ports } from "../../src/core/ports.js";
import { World, ing } from "./fakes.js";

let world: World;
let ports: Ports;
/** what the "imbue" kind of the test did: one line per entry it carried out */
let imbued: string[];
/** the "socket" requirement of the test: whether there is a free one */
let freeSocket: boolean;

registerPublicKind({
  id: "test-imbue",
  async apply(entries: Entry[]) {
    return entries.map((e) => {
      imbued.push(`${e.op} ${e.name}`);
      return { line: imbued.length - 1 };
    });
  },
  async revert(entries: Entry[]) {
    for (const e of entries) imbued.splice(e.undo.line, 1);
  },
});

registerPublicKind({
  id: "test-socket",
  async evaluate(ings) {
    return ings.map(() => (freeSocket ? { ok: true } : { ok: false, reason: "no free socket" }));
  },
});

function imbue(): Recipe {
  const r = emptyRecipe("Imbue: Fire Resistance");
  r.requires.push({ id: "q1", options: [ing("A free socket", 1, "test-socket")] });
  r.costs.push({ id: "i1", options: [ing("Fire Essence", 1)] });
  r.results.push({ id: "o1", options: [ing("Fire Resistance", 1, "test-imbue")] });
  return r;
}

beforeEach(() => {
  world = new World();
  world.actor("Smith", { items: { "Fire Essence": 1 } });
  ports = world.ports();
  imbued = [];
  freeSocket = true;
});

describe("a kind of another module", () => {
  it("is carried out like the built-in kinds: the cost is taken, the result applied", async () => {
    const { crafting } = await new Machine(ports).craft(await plan(imbue(), "Smith", ports));
    expect(crafting!.status).toBe("succeeded");
    expect(imbued).toEqual(["give Fire Resistance"]);
    expect(world.actors.Smith.items).toEqual({});
  });
  it("its requirement is checked: not met, refused with its reason, nothing taken", async () => {
    freeSocket = false;
    const result = await new Machine(ports).craft(await plan(imbue(), "Smith", ports));
    expect(result.crafting).toBeUndefined();
    expect(result.refused!.reasons.join()).toContain("no free socket");
    expect(world.actors.Smith.items).toEqual({ "Fire Essence": 1 });
  });
  it("is reverted with its undo when a later step fails", async () => {
    const r = imbue();
    r.results.push({ id: "o2", options: [ing("Ash", 1)] });
    world.failOn = { op: "give", call: 1 };
    const { crafting } = await new Machine(ports).craft(await plan(r, "Smith", ports));
    expect(crafting!).toMatchObject({ status: "failed", failure: { reason: "apply" } });
    expect(imbued).toEqual([]);
    expect(world.actors.Smith.items).toEqual({ "Fire Essence": 1 });
  });
  it("a kind nobody registered (its module is off): refused, the cost is not taken", async () => {
    const r = imbue();
    r.results.push({ id: "o2", options: [ing("Frost Resistance", 1, "not-registered")] });
    const result = await new Machine(ports).craft(await plan(r, "Smith", ports));
    expect(result.crafting).toBeUndefined();
    expect(result.refused!.reasons.join()).toContain("not-registered");
    expect(world.actors.Smith.items).toEqual({ "Fire Essence": 1 });
    expect(imbued).toEqual([]);
  });
  it("a kind added by code that nobody registered: refused as well", async () => {
    world.code.chosen = (ctx, i, section) => {
      if (section === "results") ctx.results.add({ kind: "not-registered", ref: "x", qty: 1, name: "Something", img: "" });
    };
    const result = await new Machine(ports).craft(await plan(imbue(), "Smith", ports));
    expect(result.crafting).toBeUndefined();
    expect(world.actors.Smith.items).toEqual({ "Fire Essence": 1 });
  });
  it("can not replace a built-in kind, and needs an id", () => {
    expect(() => registerPublicKind({ id: "item" })).toThrow(/built in/);
    expect(() => registerPublicKind({ id: "" })).toThrow(/id/);
    expect(() => registerPublicKind({ id: "has space" })).toThrow(/id/);
  });
});

describe("a recipe that needs modules", () => {
  it("keeps the module list through the 4.x shape and back", () => {
    const r = recipeFromLegacy({ name: "Distill", modules: ["beavers-imbuing"] }, "Distill", "");
    expect(r.modules).toEqual(["beavers-imbuing"]);
    expect(r.legacy?.modules).toBeUndefined();
    expect(recipeToLegacy(r).modules).toEqual(["beavers-imbuing"]);
    expect(recipeFromLegacy(recipeToLegacy(r), "Distill", "").modules).toEqual(["beavers-imbuing"]);
  });
  it("no list: none needed", () => {
    expect(recipeFromLegacy({ name: "Sword" }, "Sword", "").modules).toBeUndefined();
    expect(recipeToLegacy(emptyRecipe("Sword")).modules).toBeUndefined();
  });
});
