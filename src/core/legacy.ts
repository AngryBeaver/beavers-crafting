/**
 * 4.x recipe data → 5.0 recipe. Used by migrateData (step 2) and by everything that reads old recipes until then.
 * Old: input / required / output as group → key → component; type "Item" / "item" (+ subtype money) / "AnyOf" /
 * "Script" / "Actor" / "RollTable" / "Macro" / "Currency"; currency on the recipe; beaversTests with consume.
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
  const costs = slots(data?.input);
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
    input, output, required, currency, beaversTests, macro, folder, instruction, kind, activation, timeToCraft,
    tests, skill, tool, ...rest
  } = data ?? {};
  return {
    version: 5,
    name,
    img,
    kind: kind === "blueprint" ? "blueprint" : "recipe",
    folder: folder || undefined,
    instruction: instruction || undefined,
    activation: Array.isArray(activation) ? [...activation] : [],
    time: timeToCraft === "instantly" || timeToCraft === "interaction" ? timeToCraft : undefined,
    requires: slots(required),
    costs,
    results: slots(output),
    checks: checkPlanFromLegacy(beaversTests),
    consumeOnFail: !!beaversTests?.consume,
    code: macro || undefined,
    legacy: Object.keys(rest).length ? rest : undefined,
  };
}

/** a fresh id for a slot that has none (new slots in the editor) */
export function newSlot(options: Ingredient[]): Slot {
  return { id: newId(), options };
}
