/**
 * DataModels of the recipe and the stored crafting (FEATURES #38, step 2). They stay where they are (item flag
 * `recipe`, actor flag `crafting.<id>`, so every system keeps its item types); old shapes are converted when read
 * (migrateData), no world migration. The types are the plain ones of core/model.ts: `.toObject()` gives them.
 *
 * Foundry's migrateDataSafe ignores what migrateData returns, so the conversion replaces the source in place.
 */
import type { Crafting, Recipe } from "../core/model.js";
import { recipeFromLegacy, setLegacyLookup } from "../core/legacy.js";
import { craftingFromLegacy, isLegacyCrafting } from "../core/legacyCrafting.js";
import { Settings } from "../Settings.js";

const NS = Settings.NAMESPACE;

/** the item of an old "tool" (data version 2): its component, found without waiting (world items, compendium index) */
setLegacyLookup((uuid) => {
  try {
    const doc = (globalThis as any).fromUuidSync?.(uuid);
    if (!doc) return undefined;
    try {
      return { ...beaversSystemInterface.componentFromEntity(doc), quantity: 1 };
    } catch {
      return { name: doc.name ?? "", img: doc.img ?? "" };
    }
  } catch {
    return undefined;
  }
});

/** 4.x recipe data: sections input / required / output, no version */
export function isLegacyRecipe(data: any): boolean {
  return !!data && data.version !== 5;
}

function replace(source: any, data: any) {
  for (const key of Object.keys(source)) delete source[key];
  Object.assign(source, data);
}

const f = () => (foundry as any).data.fields;
const text = (initial = "") => new (f().StringField)({ required: false, blank: true, initial });
const optionalText = () => new (f().StringField)({ required: false, blank: true, nullable: true, initial: undefined });
const num = (initial = 0) => new (f().NumberField)({ required: false, nullable: false, initial });
const flag = () => new (f().BooleanField)({ required: false, nullable: true, initial: undefined });
const obj = () => new (f().ObjectField)({ required: false, nullable: true, initial: undefined });
const list = (field) => new (f().ArrayField)(field, { required: false, initial: [] });

function ingredientField() {
  return new (f().SchemaField)({
    kind: text("item"), ref: text(), qty: num(1), name: text(), img: text(),
    keepOnFail: flag(), giveOnFail: flag(), data: obj(),
  });
}

function slotsField() {
  return list(new (f().SchemaField)({ id: text(), options: list(ingredientField()), optional: flag() }));
}

function recipeSchema() {
  return {
    version: num(5),
    name: text(), img: text(),
    kind: new (f().StringField)({ required: false, initial: "recipe", choices: ["recipe", "blueprint"] }),
    folder: optionalText(), instruction: optionalText(),
    activation: list(text()),
    activationOptions: obj(),
    modules: list(text()),
    time: new (f().StringField)({ required: false, nullable: true, initial: undefined, choices: ["instantly", "interaction"] }),
    requires: slotsField(), costs: slotsField(), results: slotsField(),
    checks: obj(),
    consumeOnFail: new (f().BooleanField)({ required: false, initial: false }),
    resultsTo: new (f().StringField)({ required: false, nullable: true, initial: undefined, choices: ["shared"] }),
    code: optionalText(),
    legacy: obj(),
  };
}

let models: { RecipeModel: any; CraftingModel: any } | undefined;

/** created on first use: the classes extend Foundry's DataModel */
function getModels() {
  if (models) return models;
  const DataModel = (foundry as any).abstract.DataModel;

  class RecipeModel extends DataModel {
    static defineSchema() {
      return recipeSchema();
    }
    static migrateData(source: any) {
      if (isLegacyRecipe(source)) replace(source, recipeFromLegacy(source, source.name, source.img));
      return super.migrateData(source);
    }
  }

  class CraftingModel extends DataModel {
    static defineSchema() {
      const fields = f();
      return {
        version: num(5),
        id: text(),
        recipe: new fields.EmbeddedDataField(RecipeModel),
        recipeUuid: optionalText(),
        crafter: text(),
        target: optionalText(),
        choices: new fields.ObjectField({ required: false, initial: {} }),
        status: new fields.StringField({ required: false, initial: "running", choices: ["running", "succeeded", "failed"] }),
        failure: obj(),
        checks: new fields.SchemaField({ hits: num(0), fails: num(0), log: list(obj()) }),
        requires: list(ingredientField()),
        // entries keep what their kind needs to undo them (any shape): plain objects
        ledger: list(new fields.ObjectField()),
        notes: list(text()),
        data: new fields.ObjectField({ required: false, initial: {} }),
        startedAt: num(0), lastAt: num(0),
        endedAt: new fields.NumberField({ required: false, nullable: true, initial: undefined }),
      };
    }
    static migrateData(source: any) {
      if (isLegacyCrafting(source)) {
        // what craftingOf adds: the actor it is stored on, the key of the flag
        const crafter = source._crafter ?? "";
        const id = source._id;
        replace(source, craftingFromLegacy(source, { crafter, id, isSame: sameItem }));
      }
      delete source._crafter;
      delete source._id;
      return super.migrateData(source);
    }
  }

  models = { RecipeModel, CraftingModel };
  return models;
}

/** BSA decides whether a deleted item (4.x restore) is the item of a component */
function sameItem(component: any, deleted: any): boolean {
  try {
    return beaversSystemInterface.componentCreate(component).isSame(deleted);
  } catch {
    return false;
  }
}

/** the 5.0 recipe of a recipe item, whatever shape its flag has */
export function recipeOfItem(item: any): Recipe {
  const flag = foundry.utils.deepClone(foundry.utils.getProperty(item, `flags.${NS}.recipe`) ?? {});
  // the item's name and image win, in every shape: the stored copy keeps the old ones after a rename or a duplicate (#191)
  const source = { ...flag, name: item.name || flag.name, img: item.img || flag.img };
  return getModels().RecipeModel.fromSource(source, { strict: false }).toObject();
}

/** a recipe in any shape (4.x data, 5.0 data) as 5.0 data */
export function recipeOfData(data: any, name?: string, img?: string): Recipe {
  const source = foundry.utils.deepClone(data ?? {});
  // the item's name and image win: the stored copy keeps the old ones after a rename or a duplicate (#191)
  if (name) source.name = name;
  if (img) source.img = img;
  return getModels().RecipeModel.fromSource(source, { strict: false }).toObject();
}

/** a crafting stored on the actor (4.x or 5.0) as 5.0 data; key: the key of the flag */
export function craftingOf(actor: any, key: string): Crafting | undefined {
  const data = foundry.utils.getProperty(actor, `flags.${NS}.crafting.${key}`);
  if (!data) return undefined;
  return craftingOfData(data, actor.uuid, key);
}

export function craftingOfData(data: any, crafter: string, key?: string): Crafting {
  const source = { ...foundry.utils.deepClone(data), _crafter: crafter, _id: key };
  return getModels().CraftingModel.fromSource(source, { strict: false }).toObject();
}

/** every crafting stored on the actor, by key */
export function craftingsOf(actor: any): Record<string, Crafting> {
  const flag = foundry.utils.getProperty(actor, `flags.${NS}.crafting`) ?? {};
  const out: Record<string, Crafting> = {};
  for (const key of Object.keys(flag)) {
    const c = craftingOf(actor, key);
    if (c) out[key] = c;
  }
  return out;
}
