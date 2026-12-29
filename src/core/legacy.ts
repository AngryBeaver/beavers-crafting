/**
 * 4.x recipe data → 5.0 recipe. Used by migrateData (step 2) and by everything that reads old recipes until then.
 * Old: input / required / output as group → key → component; type "Item" / "item" (+ subtype money) / "AnyOf" /
 * "Script" / "Actor" / "RollTable" / "Macro" / "Currency"; currency on the recipe; beaversTests with consume.
 * Older still (data version 2 and 3, before 4.0 migrated them in the world): attendants / ingredients / results as
 * key → component, tests (skill, ability, hit, tool), skill { name, dc }, tool (an item uuid). They are converted here
 * as well, so no world migration is needed.
 */
import { newId, type CheckPlan, type Ingredient, type Recipe, type Slot } from "./model.js";

const NS = "beavers-crafting";

export function kindOf(component: any): string {
  const subtype = component?.flags?.[NS]?.subtype;
  if (subtype === "money") return "money";
  switch (component?.type) {
    case "AnyOf":
      return "anyOf";
    case "Script":
      return "script";
    case "Actor":
      return "actor";
    case "RollTable":
      return "table";
    case "Macro":
      return "macro";
    case "Currency":
      return "money";
    default:
      return "item";
  }
}

/** one old component → ingredient; the component itself is kept in data.component (BSA needs it to find items) */
export function ingredientFromComponent(component: any): Ingredient {
  const kind = kindOf(component);
  const ing: Ingredient = {
    kind,
    ref: kind === "money" ? component.id : component.uuid ?? component.id ?? "",
    // an actor next to me: the quantity of the old component is the distance (kept in data.component)
    qty: kind === "actor" ? 1 : Number(component.quantity) || (kind === "money" ? 0 : 1),
    name: component.name ?? "",
    img: component.img ?? "",
    data: { component },
  };
  return ing;
}

/** what the Foundry layer finds for a uuid (the item of an old "tool"): its component; the core itself has no documents */
let lookup: (uuid: string) => any = () => undefined;
export function setLegacyLookup(fn: (uuid: string) => any) {
  lookup = fn;
}

/** data version 2: key → component, each its own group (as Recipe 4.x read it) */
function groupsOfMap(map: any): any | undefined {
  const keys = Object.keys(map ?? {});
  if (keys.length === 0) return undefined;
  return Object.fromEntries(keys.map((key, i) => [String(i + 1), { key: map[key] }]));
}

const OLD_TEST: Record<string, (or: any) => { type: string; data: Record<string, any> }> = {
  skill: (or) => ({ type: "SkillTest", data: { dc: or.check, skill: or.uuid } }),
  ability: (or) => ({ type: "AbilityTest", data: { dc: or.check, ability: or.uuid } }),
  hit: (or) => ({ type: "IncrementStep", data: { name: or.uuid } }),
  tool: (or) => ({ type: "ToolTest", data: { dc: or.check, tool: or.uuid } }),
};

/** data version 3 "tests" (and version 2 "skill") as beaversTests */
export function beaversTestsOf(data: any): any {
  if (data?.beaversTests) return data.beaversTests;
  let tests = data?.tests;
  if (!tests && data?.skill?.name) {
    const [name, ability] = String(data.skill.name).split("-");
    const or = name === "ability" ? { type: "ability", uuid: ability, check: data.skill.dc } : { type: "skill", uuid: name, check: data.skill.dc };
    tests = { fails: 1, consume: true, ands: { 1: { hits: 1, ors: { 1: or } } } };
  }
  if (!tests?.ands) return undefined;
  const ands: Record<string, any> = {};
  for (const [key, and] of Object.entries(tests.ands as Record<string, any>)) {
    const ors: Record<string, any> = {};
    for (const [orKey, or] of Object.entries((and?.ors ?? {}) as Record<string, any>)) {
      const convert = OLD_TEST[or?.type];
      ors[orKey] = convert ? convert(or) : or;
    }
    ands[key] = { hits: and?.hits, ors };
  }
  return { ands, consume: tests.consume, fails: tests.fails };
}

/** data version 2 "tool": the item is a requirement */
export function toolComponent(uuid: string): any {
  const found = lookup(uuid);
  return { type: "Item", uuid, id: uuid.split(".").pop(), quantity: 1, name: "", img: "", ...found };
}

function slots(groups: any): Slot[] {
  return Object.entries(groups ?? {}).map(([group, options]) => ({
    id: group,
    options: Object.entries(options as Record<string, any>).map(([key, component]) => {
      const ing = ingredientFromComponent(component);
      ing.data = { ...ing.data, key };
      return ing;
    }),
  }));
}

export function checkPlanFromLegacy(tests: any): CheckPlan | undefined {
  if (!tests?.ands || Object.keys(tests.ands).length === 0) return undefined;
  return {
    steps: Object.values(tests.ands as Record<string, any>).map((and: any) => ({
      hits: Number(and.hits) || 0,
      options: Object.values(and.ors ?? {}).map((or: any) => ({ type: or.type, data: or.data ?? {} })),
    })),
    fails: Number(tests.fails) || 0,
    failsInARow: !!tests.failsInARow,
  };
}

/** the old recipe data (flags.beavers-crafting.recipe, or RecipeData) with name and img of the item */
export function recipeFromLegacy(data: any, name = data?.name ?? "", img = data?.img ?? ""): Recipe {
  const requiredGroups = groupsOfMap(data?.attendants) ?? { ...(data?.required ?? {}) };
  if (typeof data?.tool === "string" && data.tool) {
    requiredGroups[`tool${Object.keys(requiredGroups).length + 1}`] = { [data.tool]: toolComponent(data.tool) };
  }
  const costs = slots(groupsOfMap(data?.ingredients) ?? data?.input);
  if (data?.currency?.name && Number(data.currency.value)) {
    // the recipe currency is an ordinary money cost; marked so the compatibility view finds it again
    costs.push({
      id: "currency",
      options: [
        {
          kind: "money",
          ref: data.currency.name,
          qty: Number(data.currency.value),
          name: data.currency.name,
          img: "",
          data: { recipeCurrency: true },
        },
      ],
    });
  }
  const {
    input, output, required, currency, beaversTests, macro, folder, instruction, kind, activation, activationOptions, timeToCraft, modules, resultsTo,
    tests, skill, tool, attendants, ingredients, results, ...rest
  } = data ?? {};
  const checks = beaversTestsOf(data);
  return {
    version: 5,
    name,
    img,
    kind: kind === "blueprint" ? "blueprint" : "recipe",
    folder: folder || undefined,
    instruction: instruction || undefined,
    activation: Array.isArray(activation) ? [...activation] : [],
    activationOptions: activationOptions && typeof activationOptions === "object" ? JSON.parse(JSON.stringify(activationOptions)) : undefined,
    modules: Array.isArray(modules) && modules.length ? [...modules] : undefined,
    time: timeToCraft === "instantly" || timeToCraft === "interaction" ? timeToCraft : undefined,
    requires: slots(requiredGroups),
    costs,
    results: slots(groupsOfMap(results) ?? output),
    checks: checkPlanFromLegacy(checks),
    consumeOnFail: !!checks?.consume,
    resultsTo: resultsTo === "shared" ? "shared" : undefined,
    code: macro || undefined,
    legacy: Object.keys(rest).length ? rest : undefined,
  };
}

/** a fresh id for a slot that has none (new slots in the editor) */
export function newSlot(options: Ingredient[]): Slot {
  return { id: newId(), options };
}
