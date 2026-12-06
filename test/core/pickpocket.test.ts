/**
 * The design test of the ledger (design 7): pickpocketing (FEATURES 12) on top of an AnyOf of actors (32),
 * a target (9), and changes on an actor the player does not own through the GM's client (10).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Recipe } from "../../src/core/model.js";
import { plan } from "../../src/core/plan.js";
import { Machine } from "../../src/core/machine.js";
import { getKind, registerKind } from "../../src/core/kinds.js";
import type { Ports } from "../../src/core/ports.js";
import { World, ing } from "./fakes.js";

let world: World;
let ports: Ports;
let relayed: string[];
let gmOnline: boolean;

/** "an item of the target": one item of the target's inventory, taken from it when it is given */
registerKind({
  id: "itemOf",
  async resolve(i, actor) {
    const items = Object.keys(world.actors[actor].items);
    const candidates = items.map((name) => ({ kind: "item", ref: `Item.${name}`, qty: i.qty, name, img: "", data: { from: actor } }));
    if (!candidates.length) return { problem: "nothing to steal" };
    return candidates.length === 1 ? { ingredients: candidates } : { candidates };
  },
});

function pickpocket(): Recipe {
  const r = emptyRecipe("Pickpocket");
  r.requires.push({ id: "q1", options: [ing("Any NPC", 1, "anyOf", { target: "actors" })] });
  r.results.push({ id: "o1", options: [ing("An item of the target", 1, "itemOf", { of: "target" })] });
  r.checks = { steps: [{ hits: 1, options: [{ type: "SkillTest", data: { skill: "slt", dc: 10 } }] }], fails: 1 };
  return r;
}

beforeEach(() => {
  world = new World();
  world.actor("Thief", { near: ["Guard"] });
  world.actor("Guard", { type: "npc", items: { Dagger: 1, Coin: 3 } });
  world.anyOf["Any NPC"] = (uuid, a) => a?.type === "npc";
  relayed = [];
  gmOnline = true;
  ports = world.ports();
  // the player owns the thief, not the guard: the GM's client changes the guard
  ports.relay = {
    owns: (actor) => actor === "Thief",
    available: () => gmOnline,
    async run(mode, entries, crafting) {
      relayed.push(`${mode} ${entries[0].op} ${entries[0].actor} ${entries.map((e) => e.name).join(",")}`);
      const kind = getKind(entries[0].kind);
      if (mode === "apply") return kind.apply!(entries, ports, crafting);
      await kind.revert!(entries, ports, crafting);
    },
  };
  // the DC is the target's passive Perception
  world.code.chosen = (ctx, i, section) => {
    if (section === "requires") ctx.checks!.steps[0].options[0].data.dc = 14;
  };
});

describe("pickpocketing through the ledger", () => {
  it("the target is the chosen actor; the stolen item is taken from it and given to the thief", async () => {
    world.picks = [0]; // the dagger
    const p = await plan(pickpocket(), "Thief", ports);
    expect(p.target).toBe("Guard");
    expect(p.recipe.checks!.steps[0].options[0].data.dc).toBe(14);
    const { crafting } = await new Machine(ports).craft(p);
    expect(crafting!.status).toBe("succeeded");
    expect(crafting!.ledger.map((e) => [e.op, e.actor, e.name, e.when])).toEqual([
      ["take", "Guard", "Dagger", "success"],
      ["give", "Thief", "Dagger", "success"],
    ]);
    expect(world.actors.Guard.items).toEqual({ Coin: 3 });
    expect(world.actors.Thief.items).toEqual({ Dagger: 1 });
    expect(relayed).toEqual(["apply take Guard Dagger"]);
  });
  it("a failed check: nothing moves", async () => {
    world.picks = [1];
    world.outcomes = ["fail"];
    const { crafting } = await new Machine(ports).craft(await plan(pickpocket(), "Thief", ports));
    expect(crafting!.status).toBe("failed");
    expect(world.actors.Guard.items).toEqual({ Dagger: 1, Coin: 3 });
    expect(world.actors.Thief.items).toEqual({});
    expect(relayed).toEqual([]);
  });
  it("no GM online: refused before anything happens", async () => {
    gmOnline = false;
    world.picks = [0];
    const result = await new Machine(ports).craft(await plan(pickpocket(), "Thief", ports));
    expect(result.crafting).toBeUndefined();
    expect(result.refused!.reasons).toEqual(["a Gamemaster must be online"]);
  });
  it("giving fails after the GM took the item: the GM's client gives it back", async () => {
    world.picks = [0];
    world.failOn = { op: "give", call: 1 };
    const { crafting } = await new Machine(ports).craft(await plan(pickpocket(), "Thief", ports));
    expect(crafting!).toMatchObject({ status: "failed", failure: { reason: "apply" } });
    expect(world.actors.Guard.items).toEqual({ Dagger: 1, Coin: 3 });
    expect(relayed).toEqual(["apply take Guard Dagger", "revert take Guard Dagger"]);
  });
  it("no NPC next to the thief: refused", async () => {
    world.actors.Thief.near = [];
    const result = await new Machine(ports).craft(await plan(pickpocket(), "Thief", ports));
    expect(result.crafting).toBeUndefined();
    expect(result.refused!.reasons.length).toBe(2); // no match for the AnyOf, no target for the item
  });
});
