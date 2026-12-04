import {Settings} from "./Settings.js";
import {RecipeCompendium} from "./apps/RecipeCompendium.js";

/** what an AnyOf matches: items of the actor (default) or actors whose tokens are next to the crafter */
export type AnyOfTarget = "items" | "actors";

export class AnyOf {
    macro;
    target: AnyOfTarget;
    uuid;
    img;
    name;

    static isAnyOf(item) {
        // @ts-ignore
        return (
            item?.type === beaversSystemInterface.configLootItemType && (
                item?.system?.source === Settings.ANYOF_SUBTYPE ||
                foundry.utils.getProperty(item,`flags.${Settings.NAMESPACE}.subtype`) === Settings.ANYOF_SUBTYPE
            )
        );
    }

    /** an AnyOf component of a recipe that matches actors next to the crafter */
    static async isActorAnyOf(component?: Component): Promise<boolean> {
        if (component?.type !== Settings.ANYOF_SUBTYPE) return false;
        try {
            const entity = await component.getEntity();
            return !!entity && new AnyOf(entity).target === "actors";
        } catch (e) {
            return false;
        }
    }

    /**
     * the same for display (sheets render synchronously): the AnyOf item when it is loaded (world items), otherwise
     * what was stored on the component when it was dropped into the recipe
     */
    static isActorAnyOfSync(component?: ComponentData): boolean {
        if (component?.type !== Settings.ANYOF_SUBTYPE) return false;
        let entity;
        try {
            entity = component.uuid ? (globalThis as any).fromUuidSync(component.uuid) : undefined;
        } catch (e) {
            entity = undefined;
        }
        const target = foundry.utils.getProperty(entity ?? {}, `flags.${Settings.NAMESPACE}.anyOf.target`)
            ?? component.flags?.[Settings.NAMESPACE]?.anyOfTarget;
        return target === "actors";
    }

    constructor(item) {
        const flags = foundry.utils.getProperty(item,`flags.${Settings.NAMESPACE}.anyOf`) || {};
        const data = foundry.utils.mergeObject(this.defaultData(), flags, {inplace: false});
        this.macro = data.macro;
        this.target = data.target === "actors" ? "actors" : "items";
        this.img = item.img;
        this.name = item.name;
        this.uuid = item.uuid;
    }

    defaultData() {
        return {
            macro: "",
            target: "items",
        }
    }

    serialize(): AnyOfStoreData {
        const serialized = {
            macro: this.macro,
            target: this.target,
        }
        return serialized;
    }

    async executeMacro(item): Promise<MacroResult<boolean>> {
        const AsyncFunction = (async function () {}).constructor;
        const result = {
            value:false,
            error: undefined
        }
        try {
            // @ts-ignore
            const fn = new AsyncFunction("item", this.macro);
            result.value = await fn(item);
        } catch (err) {
            console.error("Beavers Crafting | AnyOf " + this.name + ":", err);
            result.error = err;
        }
        return result;
    }

    /** target "actors": the macro gets the actor, its token (document, may be undefined) and the crafting actor */
    async executeActorMacro(actor, token?, crafter?): Promise<MacroResult<boolean>> {
        const AsyncFunction = (async function () {}).constructor;
        const result: MacroResult<boolean> = {value: false, error: undefined};
        try {
            // @ts-ignore
            const fn = new AsyncFunction("actor", "token", "crafter", this.macro);
            result.value = !!await fn(actor, token, crafter);
        } catch (err) {
            console.error("Beavers Crafting | AnyOf " + this.name + ":", err);
            result.error = err;
        }
        return result;
    }

    /** the items (documents, not components) the macro accepts, as components with summed quantities */
    async filter(itemList: Item[]): Promise<Component[]>{
        const resultList:Component[] = [];
        for(const item of itemList){
            const result = await this.executeMacro(item);
            const componentItem = beaversSystemInterface.componentFromEntity(item);
            if(result.value){
                const same = resultList.filter(component => component.isSame(componentItem))
                if(same.length > 0){
                    same[0].quantity = same[0].quantity + componentItem.quantity;
                }else{
                    resultList.push(componentItem);
                }
            }
        }
        return resultList;
    }

    async update() {
        const flags={};
        flags[Settings.NAMESPACE] = {
            anyOf: this.serialize()
        };
        const item = await fromUuid(this.uuid);
        if(item?.update !== undefined) {
            await item.update({
                "flags": flags
            });
        }
    }

}