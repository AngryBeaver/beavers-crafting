import {Recipe} from "../Recipe.js";
import {Settings} from "../Settings.js";
import {AnyOf} from "../AnyOf.js";
import { RecipeKnowledge, isSameRecipe } from "../RecipeKnowledge.js";
import { statusOf } from "../foundry/catalog.js";
import { foundryPorts } from "../foundry/ports.js";

function isAllowedToSee(item:Item):boolean{
  // @ts-ignore
  return item.testUserPermission(game.user, foundry.CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED);
}

/* ---------- recipes in compendiums (FEATURES #39) ---------- */

/** the flag that marks a recipe, also in the index of a compendium (main.js adds it to the index fields) */
export const RECIPE_INDEX_FIELD = `flags.${Settings.NAMESPACE}.subtype`;

let packItems: any[] | undefined;
let loading: Promise<any[]> | undefined;

/**
 * The recipe documents of the Item compendiums this user may see: the compendium's ownership decides, as in the
 * sidebar. Loaded once per login and kept in memory; loaded again when an item of a compendium or the compendium
 * configuration changes.
 */
export function loadPackRecipes(): Promise<any[]> {
    loading ??= (async () => {
        // @ts-ignore
        const packs = [...(game.packs ?? [])].filter(pack => pack.documentName === "Item" && pack.visible);
        const found = await Promise.all(packs.map(async (pack) => {
            try {
                // After the login a compendium has only the index of the server (name, type, img …): Foundry indexes
                // it with the index fields (main.js adds the recipe flag at init) when it is first used. getIndex
                // does that once and returns at once when it is done already. The system's own compendiums hold no
                // recipes and can be very large (pf2e's equipment, 5600 items, 30 s): only when already indexed.
                if (!pack.indexed) {
                    if (pack.metadata?.packageType === "system") return [];
                    await pack.getIndex();
                }
                const ids = pack.index.filter(entry => Recipe.isRecipe(entry)).map(entry => entry._id);
                return ids.length ? await pack.getDocuments({_id__in: ids}) : [];
            } catch (e) {
                console.warn(`Beavers Crafting | the recipes of the compendium ${pack.collection}:`, e);
                return [];
            }
        }));
        const items = found.flat();
        packItems = items;
        return items;
    })();
    return loading;
}

/** a compendium changed: load its recipes again */
export function reloadPackRecipes() {
    loading = undefined;
    return loadPackRecipes();
}

export class RecipeCompendium {

    static getForActor(actor): Recipe[] {
        // @ts-ignore
        return actor.items
            .filter(item => Recipe.isRecipe(item))
            .map(item => Recipe.fromItem(item))
            .filter(recipe => recipe.missingModules.length === 0);
    }

    static getAllItems(): Recipe[] {
        // @ts-ignore
        return game.items
            .filter(item => {
                return isAllowedToSee(item) && Recipe.isRecipe(item)
            })
            .map(item => Recipe.fromItem(item));
    }

    /** world recipes the user may see and the actor has not learned: a learned one is listed as the actor's own copy */
    static getWorldFor(actor): Recipe[] {
        // @ts-ignore
        return game.items
            .filter(item => isAllowedToSee(item) && Recipe.isRecipe(item) && !RecipeKnowledge.findLearned(actor, item))
            .map(item => Recipe.fromItem(item));
    }

    /**
     * the recipes of the compendiums (as far as loaded) the actor has not learned; a world recipe of the same name or
     * imported from it replaces the compendium's: importing stays the way to change or hide a single recipe
     */
    static getPacksFor(actor): Recipe[] {
        if (!packItems) return [];
        // @ts-ignore
        const world = game.items.filter(item => Recipe.isRecipe(item));
        return packItems
            .filter(item => !world.some(w => w.name === item.name || isSameRecipe(w, item)))
            .filter(item => !RecipeKnowledge.findLearned(actor, item))
            .map(item => Recipe.fromItem(item));
    }

    /** every recipe the actor can be offered; recipes that need a module that is not active are left out */
    static getAll(actor): Recipe[] {
        return [...RecipeCompendium.getWorldFor(actor), ...RecipeCompendium.getPacksFor(actor), ...RecipeCompendium.getForActor(actor)]
            .filter(recipe => recipe.missingModules.length === 0);
    }

    static _filterData(data: { [key: string]: { [key: string]: Component } }, filter: (component: Component) => boolean): Component[] {
        return Object.values(data || {}).flatMap(group => Object.values(group)).filter(filter);
    }

    /** the recipes that use all of the dropped items (the filter of the crafting window) */
    static async filterForItems(recipes: Recipe[], items) {
        const returnList: Recipe[] = [];
        for (const recipe of recipes) {
            const listOfAnyOfIngredients = this._filterData(recipe.input, component => component.type === Settings.ANYOF_SUBTYPE);
            const listOfIngredientsWithoutAnyOf = this._filterData(recipe.input, component => component.type !== Settings.ANYOF_SUBTYPE);
            let countItems = 0;
            itemLoop: for (const item of items) {
                const itemComponent = beaversSystemInterface.componentFromEntity(item);
                for (const component of listOfIngredientsWithoutAnyOf) {
                    if (component.isSame(itemComponent)) {
                        countItems++;
                        continue itemLoop;
                    }
                }
                for (const component of listOfAnyOfIngredients) {
                    const entity = await component.getEntity();
                    const anyOf = new AnyOf(entity);
                    const isOf = await anyOf.executeMacro(item);
                    if (isOf.value) {
                        countItems++
                        continue itemLoop;
                    }
                }
                break itemLoop;
            }
            if (countItems === items.length) {
                returnList.push(recipe);
            }
        }
        return returnList;
    }

    /**
     * the recipes of the filter; 5.0: decided by the engine (foundry/catalog.ts statusOf: plan + evaluate, no code)
     * @param craftable optional map that gets filled with uuid -> "can be crafted right now" (incl. currency).
     */
    static async filterForActor(actor, filter, craftable?: Map<string, boolean>) {
        const own = RecipeCompendium.getForActor(actor);
        if (filter != FilterType.own) await loadPackRecipes();
        const list = (filter == FilterType.own) ? own : RecipeCompendium.getAll(actor);
        const returnList: Recipe[] = [];
        const ports = foundryPorts();
        for (const recipe of list) {
            const needsEvaluation = craftable !== undefined || (filter != FilterType.all && filter != FilterType.own);
            const status = needsEvaluation ? await statusOf(actor, recipe, ports) : undefined;
            if (craftable !== undefined && status !== undefined) {
                craftable.set(recipe.uuid, status.usable);
            }
            if (filter == FilterType.all || filter == FilterType.own
                || (filter == FilterType.usable && status?.usable)
                || (filter == FilterType.available && status?.available)) {
                returnList.push(recipe);
            }
        }
        return returnList;
    }

    /** whether the actor can craft it now (usable) or has some of the costs (available) */
    static async evaluateForActor(actor, recipe: Recipe, pool?): Promise<{ available: boolean, usable: boolean }> {
        return statusOf(actor, recipe);
    }
}

export enum FilterType {
    usable,
    available,
    all,
    own
}