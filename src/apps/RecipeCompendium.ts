import {Recipe} from "../Recipe.js";
import {Settings} from "../Settings.js";
import {AnyOf} from "../AnyOf.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";
import { statusOf } from "../foundry/catalog.js";
import { foundryPorts } from "../foundry/ports.js";

function isAllowedToSee(item:Item):boolean{
  // @ts-ignore
  return item.testUserPermission(game.user, foundry.CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED);
}

export class RecipeCompendium {

    static getForActor(actor): Recipe[] {
        // @ts-ignore
        return actor.items
            .filter(item => Recipe.isRecipe(item))
            .map(item => Recipe.fromItem(item));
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

    static getAll(actor): Recipe[] {
        return [...RecipeCompendium.getWorldFor(actor), ...RecipeCompendium.getForActor(actor)];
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
        const list = (filter == FilterType.own) ? own : [...RecipeCompendium.getWorldFor(actor), ...own];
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