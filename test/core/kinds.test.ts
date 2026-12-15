/**
 * Kinds of other modules (FEATURES #41: game["beavers-crafting"].v5.registerKind) and recipes that need a module.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Entry, type Recipe } from "../../src/core/model.js";
import { candidatesOf, plan } from "../../src/core/plan.js";
import { Machine } from "../../src/core/machine.js";
import { getKind, registerPublicKind } from "../../src/core/kinds.js";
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

/** 5.3.0 (FEATURES #45): a kind that resolves to candidates is chosen in the window; it may draw them itself */
describe("candidates of a kind of another module", () => {
  registerPublicKind({
    id: "test-socket-choice",
    async resolve(ing) {
      return { candidates: ["Longsword · socket 1", "Longsword · socket 2"].map((name, i) => ({ ...ing, name, data: { ...ing.data, socket: i } })) };
    },
    view(candidates, context) {
      return candidates.map((c, i) => `<span data-candidate="${i}">${c.name} (${context.section}, ${context.actor})</span>`).join("");
    },
    async apply(entries: Entry[]) {
      return entries.map((e) => imbued.push(`socket ${e.data?.socket}`));
    },
  });
  const socketRecipe = () => {
    const r = emptyRecipe("Imbue");
    r.results.push({ id: "o1", options: [ing("An item with a socket", 1, "test-socket-choice")] });
    return r;
  };

  it("preview: stays open; candidatesOf lists them in the plan's order; the choice is stored like an AnyOf's", async () => {
    const p = await plan(socketRecipe(), "Smith", ports, { preview: true });
    expect(p.open).toHaveLength(1);
    const { candidates, actor } = await candidatesOf(p, "results", p.open[0].option!, ports);
    expect(candidates.map((c) => c.name)).toEqual(["Longsword · socket 1", "Longsword · socket 2"]);
    expect(actor).toBe("Smith");
    const chosen = await plan(socketRecipe(), "Smith", ports, { preview: true, choices: { "results:o1/": 1 } });
    expect(chosen.open).toHaveLength(0);
    expect(chosen.results).toMatchObject([{ name: "Longsword · socket 2", data: { socket: 1, slot: "o1" } }]);
  });
  it("its view gets the candidates and the context, and comes through registerKind", async () => {
    const p = await plan(socketRecipe(), "Smith", ports, { preview: true });
    const { candidates } = await candidatesOf(p, "results", p.open[0].option!, ports);
    const html = await getKind("test-socket-choice").view!(candidates, { section: "results", actor: "Smith" });
    expect(html).toBe('<span data-candidate="0">Longsword · socket 1 (results, Smith)</span><span data-candidate="1">Longsword · socket 2 (results, Smith)</span>');
  });
  it("crafted with the choice made in the window: no question asked", async () => {
    world.picks = [];
    const { crafting } = await new Machine(ports).craft(await plan(socketRecipe(), "Smith", ports, { choices: { "results:o1/": 0 } }));
    expect(crafting!.status).toBe("succeeded");
    expect(imbued).toEqual(["socket 0"]);
  });
  it("a kind without candidates: none", async () => {
    const p = await plan(imbue(), "Smith", ports, { preview: true });
    expect((await candidatesOf(p, "results", p.results[0], ports)).candidates).toEqual([]);
  });
});

/** 5.3.0: a cost whose candidates depend on the requirement picked above (resolve gets what was resolved before) */
describe("a choice that depends on an earlier pick", () => {
  registerPublicKind({
    id: "test-pick-socket",
    async resolve(ing) {
      return { candidates: ["faint", "strong"].map((tier, socket) => ({ ...ing, name: `socket ${socket + 1} (${tier})`, data: { ...ing.data, tier, socket } })) };
    },
  });
  const seen: any[] = [];
  registerPublicKind({
    id: "test-pick-essence",
    async resolve(ing, actor, preview, section, context) {
      seen.push({ section, requires: context?.requires.map((r) => r.name), costs: context?.costs.map((c) => c.name) });
      const tier = context?.requires.find((r) => r.kind === "test-pick-socket")?.data?.tier;
      const names = tier === "strong" ? ["Fire I", "Fire II", "Fire III"] : tier === "faint" ? ["Fire I", "Fire II"] : [];
      if (!names.length) return { problem: "pick a socket first" };
      return { candidates: names.map((name) => ({ ...ing, name })) };
    },
  });
  const r = () => {
    const recipe = emptyRecipe("Imbue");
    recipe.requires.push({ id: "q1", options: [ing("An item with a free socket", 1, "test-pick-socket")] });
    recipe.costs.push({ id: "c0", options: [ing("Fire Essence", 1)] }, { id: "c1", options: [ing("An essence that fits", 1, "test-pick-essence")] });
    return recipe;
  };
  it("its resolve sees the picks before it: the requirement and the earlier costs, not the later ones", async () => {
    seen.length = 0;
    const p = await plan(r(), "Smith", ports, { preview: true, choices: { "requires:q1/": 1 } });
    expect(seen[0]).toEqual({ section: "costs", requires: ["socket 2 (strong)"], costs: ["Fire Essence"] });
    expect((await candidatesOf(p, "costs", p.open[0].option!, ports, "c1")).candidates.map((c) => c.name)).toEqual(["Fire I", "Fire II", "Fire III"]);
  });
  it("another socket: other candidates", async () => {
    const p = await plan(r(), "Smith", ports, { preview: true, choices: { "requires:q1/": 0 } });
    expect((await candidatesOf(p, "costs", p.open[0].option!, ports, "c1")).candidates.map((c) => c.name)).toEqual(["Fire I", "Fire II"]);
  });
  it("nothing picked above: the cost stays open in a preview", async () => {
    const p = await plan(r(), "Smith", ports, { preview: true });
    expect(p.open.map((o) => o.slot.id)).toEqual(["q1", "c1"]);
  });
});
