import {Settings} from "./Settings.js";
import {sanitizeUuid} from "./helpers/Utility.js";
import { beaversTestsOf, toolComponent } from "./core/legacy.js";
import { recipeToLegacy } from "./core/compat.js";
import { markReplaced } from "./helpers/Compat.js";

/** the icon of each kind: the recipe sheet's kind select and the crafting window */
export const RECIPE_KIND_ICONS: { [kind in RecipeKind]: string } = {
    recipe: "fa-scroll",
    blueprint: "fa-compass-drafting",
};

/** the module ids of the list that are not installed and active in this world */
export function missingModules(modules: string[] | undefined): string[] {
    // @ts-ignore
    return (modules ?? []).filter(id => !game.modules?.get(id)?.active);
}

/** where a recipe can be started, with its icon; none set: the crafting window */
export const ACTIVATION_ICONS: { [type in ActivationType]: string } = {
    craftingWindow: "fa-hammer",
    tokenContext: "fa-street-view",
};

/** time to craft of a recipe, with its icon; none set: the world setting */
export const TIME_TO_CRAFT_ICONS: { [time in TimeToCraft]: string } = {
    instantly: "fa-bolt",
    interaction: "fa-hourglass-half",
};

export class Recipe implements RecipeData {
    uuid: string;
    id: string;
    name: string;
    img: string;
    input: {
        [key: string]: {
            [key: string]: Component
        }
    }
    output: {
        [key: string]: {
            [key: string]: Component
        }
    }
    required: {
        [key: string]: {
            [key: string]: Component
        }
    }
    beaversTests?: BeaversCraftingTests;
    tests?: Tests;
    currency?: Currency;
    tool?: string;

    macro: string
    /** see codeSource; not part of the recipe data */
    _codeSource?: string;
    /** the recipe as 5.0 stored it (the recipe sheet saves this shape); undefined for 4.x data */
    source5?: any;
    folder?: string;
    instruction?: string;
    kind: RecipeKind;
    /** where it can be started; empty: the crafting window, as before */
    activation: ActivationType[];
    /** per activation, how it starts (5.5.0): tokenContext.atOnce starts without the crafting window */
    activationOptions?: { [type in ActivationType]?: { atOnce?: boolean } };
    /** ids of modules that must be active: otherwise it is not listed and can not be crafted */
    modules: string[];
    /** instantly or by interaction; undefined: the world setting */
    timeToCraft?: TimeToCraft;

    /** our flag marks a recipe, whatever item type the system uses for it */
    static isRecipe(item) {
        if (foundry.utils.getProperty(item, `flags.${Settings.NAMESPACE}.subtype`) === Settings.RECIPE_SUBTYPE) {
            return true;
        }
        // very old recipes were marked in system.source of the loot type
        // @ts-ignore
        return item?.system?.source === Settings.RECIPE_SUBTYPE && item?.type === beaversSystemInterface.configLootItemType;
    }

    static fromItem(item): Recipe {
        const flags = foundry.utils.getProperty(item,`flags.${Settings.NAMESPACE}.recipe`) || {};
        // 5.0 stores the recipe in its own shape (the recipe sheet): read in the 4.x shape, the 5.0 data is kept
        const source = flags.version === 5 ? recipeToLegacy(flags) : flags;
        const data = foundry.utils.mergeObject({input: {}, output: {}, required: {}}, source, {inplace: false});
        const recipe = new Recipe(item.uuid, item.id, item.name, item.img, data);
        if (flags.version === 5) recipe.source5 = foundry.utils.deepClone(flags);
        return recipe;
    }

    static clone(recipe: Recipe): Recipe {
        const data = recipe.serialize();
        const clone = new Recipe(recipe.uuid, recipe.id, recipe.name, recipe.img, data);
        clone._codeSource = recipe._codeSource;
        clone.source5 = recipe.source5;
        return clone;
    }

    /** the recipe item its macro comes from, to decide whether the macro may run (see helpers/UserCode.ts) */
    get codeSource(): string | undefined {
        return this._codeSource ?? (this.uuid && this.uuid !== "invalid" ? this.uuid : undefined);
    }

    set codeSource(uuid: string | undefined) {
        this._codeSource = uuid;
    }

    constructor(uuid, id, name, img, data: RecipeData) {
        function deserializeComponents(map: { [key: string]: { [key: string]: ComponentData } }): { [key: string]: { [key: string]: Component } } {
            const result = {};
            for (const key in map) {
                const map2 = map[key];
                for (const key2 in map2) {
                    if (!result[key]) {
                        result[key] = {};
                    }
                    const component = map2[key2];
                    result[key][key2] = beaversSystemInterface.componentCreate(component);
                }
            }
            return result;
        }

        function migrate(map: { [key: string]: ComponentData }): false | { [key: string]: { [key: string]: Component } } {
            let hasResult = false;
            const result = {};
            let group = 0;
            for (const key in map) {
                group++;
                hasResult = true;
                result[group] = {key: beaversSystemInterface.componentCreate(map[key])};
            }
            if (hasResult) {
                return result;
            }
            return false;
        }

        this.uuid = uuid;
        this.id = id;
        this.name = name;
        this.img = img;
        this.required = migrate(data.attendants || {}) || deserializeComponents(data.required || {});
        this.input = migrate(data.ingredients || {}) || deserializeComponents(data.input || {});
        this.output = migrate(data.results || {}) || deserializeComponents(data.output || {});
        // older data (tests, skill: data version 2 and 3) is read as beaversTests, see core/legacy.ts
        this.beaversTests = beaversTestsOf(data);
        //own copy: a crafting may change it (macros) without touching the recipe it came from
        this.currency = data.currency ? {...data.currency} : undefined;
        // data version 2: the tool is a requirement
        if (typeof data.tool === "string" && data.tool) {
            this.required[`tool${Object.keys(this.required).length + 1}`] = {[data.tool]: beaversSystemInterface.componentCreate(toolComponent(data.tool))};
        }
        this.macro = data.macro || "";
        this.folder = data.folder;
        this.instruction = data.instruction;
        this.kind = data.kind === "blueprint" ? "blueprint" : "recipe";
        this.activation = (Array.isArray(data.activation) ? data.activation : Object.values(data.activation || {}))
            .filter((a: any): a is ActivationType => a in ACTIVATION_ICONS);
        this.activationOptions = data.activationOptions && typeof data.activationOptions === "object"
            ? foundry.utils.deepClone(data.activationOptions) : undefined;
        this.timeToCraft = data.timeToCraft && data.timeToCraft in TIME_TO_CRAFT_ICONS ? data.timeToCraft : undefined;
        this.modules = Array.isArray(data.modules) ? data.modules.filter(m => typeof m === "string" && m) : [];
    }

    /** the modules it needs that are not active */
    get missingModules(): string[] {
        return missingModules(this.modules);
    }

    /** the ways it is started: what is set, the crafting window when nothing is */
    get activations(): ActivationType[] {
        return this.activation.length ? this.activation : ["craftingWindow"];
    }

    isActivatedBy(type: ActivationType): boolean {
        return this.activations.includes(type);
    }

    /** adds to what is in effect: added to "nothing set", the crafting window stays */
    addActivation(type: ActivationType) {
        if (!this.activation.includes(type)) this.activation = [...this.activations.filter(a => a !== type), type];
    }

    removeActivation(type: ActivationType) {
        this.activation = this.activation.filter(a => a !== type);
        if (this.activationOptions) delete this.activationOptions[type];
    }

    /** started by this activation without the crafting window (5.5.0) */
    startsAtOnce(type: ActivationType): boolean {
        return this.isActivatedBy(type) && !!this.activationOptions?.[type]?.atOnce;
    }

    /** what is in effect: the recipe's own, otherwise the world setting */
    get effectiveTimeToCraft(): TimeToCraft {
        return this.timeToCraft ?? (Settings.get(Settings.TIME_TO_CRAFT) === "instantly" ? "instantly" : "interaction");
    }

    /** a blueprint can only be crafted by an actor that has learned it */
    get mustBeLearned(): boolean {
        return this.kind === "blueprint";
    }

    serialize(): RecipeData {
        //only holds what exists: the recipe is always stored as a whole, see updateData
        const serialized: any = {
            required: this.serializeData("required"),
            input: this.serializeData("input"),
            output: this.serializeData("output"),
        }
        if (this.tool) {
            serialized.tool = this.tool;
        }
        if (this.beaversTests) {
            serialized.beaversTests = this.serializeTests();
        }
        if (this.currency) {
            serialized.currency = this.currency;
        }
        if (this.macro) {
            serialized.macro = this.macro;
        }
        if (this.folder) {
            serialized.folder = this.folder;
        }
        if (this.tests) {
            serialized.tests = this.tests;
        }
        if (this.instruction !== undefined) {
            serialized.instruction = this.instruction;
        }
        if (this.mustBeLearned) {
            serialized.kind = this.kind;
        }
        if (this.activation.length) {
            serialized.activation = [...this.activation];
        }
        if (this.activationOptions && Object.keys(this.activationOptions).length) {
            serialized.activationOptions = foundry.utils.deepClone(this.activationOptions);
        }
        if (this.timeToCraft) {
            serialized.timeToCraft = this.timeToCraft;
        }
        if (this.modules.length) {
            serialized.modules = [...this.modules];
        }
        return serialized;
    }

    serializeData(type) {
        const serialized = {};
        Object.keys(this[type]).forEach(key => {
            serialized[key] = {...this[type][key]};
        });
        return serialized
    }

    serializeTests() {
        if (this.beaversTests != undefined) {
            return {
                fails: this.beaversTests.fails,
                consume: this.beaversTests.consume,
                failsInARow: !!this.beaversTests.failsInARow,
                ands: JSON.parse(JSON.stringify(this.beaversTests.ands))
            };
        }
        return undefined;
    }

    _getNextId(obj) {
        const keys = Object.keys(obj);
        if(keys.length == 0){
            return 1;
        }
        const sorted = keys.map(Number).sort((a, b) => a - b);
        // @ts-ignore
        return sorted[sorted.length - 1] - 1 + 2;
    }

    addRequired(component:Component, keyId, group) {
        this._addData("required", component, keyId, group)
    }

    addInput(component:Component, keyId, group) {
        this._addData("input", component, keyId, group)
    }

    addOutput(component:Component, keyId, group) {
        this._addData("output", component, keyId, group)
    }

    removeRequired(group, id) {
        this._removeData("required", group, id);
    }

    removeInput(group, id) {
        this._removeData("input", group, id);
    }

    removeOutput(group, id) {
        this._removeData("output", group, id);
    }

    _addData(dataType:DataType, component:Component, keyId, group) {
        if (!group || !this[dataType][group]) {
            group = this._getNextId(this[dataType]);
            this[dataType][group] = {};
        }
        const id = sanitizeUuid(keyId);
        if (!this[dataType][group][id]) {
            this[dataType][group][id] = component;
        } else {
            this[dataType][group][id].quantity = this[dataType][group][id].quantity + component.quantity;
        }

    }

    _removeData(type:DataType, group:string, id) {
        delete this[type][group][id];
        if(Object.keys(this[type][group]).length==0){
            delete this[type][group]
        }
    }

    addTestAnd() {
        //copies: the defaults must not be changed through the recipe
        if (this.beaversTests == undefined) {
            this.beaversTests = foundry.utils.deepClone(test);
        } else {
            this.beaversTests.ands[nextKey(this.beaversTests.ands)] = foundry.utils.deepClone(testAnd);
        }
    }

    addTestOr(and) {
        if (this.beaversTests?.ands[and] != undefined) {
            const ors = this.beaversTests.ands[and].ors;
            ors[nextKey(ors)] = {type: "IncrementStep", data: {}};
        }
    }

    removeTestOr(and, or) {
        if (this.beaversTests?.ands[and]?.ors[or] != undefined) {
            if (Object.keys(this.beaversTests?.ands[and]?.ors).length <= 1) {
                if (Object.keys(this.beaversTests?.ands).length <= 1) {
                    this.beaversTests = undefined;
                } else {
                    delete this.beaversTests.ands[and];
                }
            } else {
                delete this.beaversTests.ands[and].ors[or];
            }
        }
    }

    addCurrency() {
        this.currency = new DefaultCurrency();
    }

    removeCurrency() {
        delete this.currency;
    }


    removeTool() {
        delete this.tool;
    }

    async update() {
        await this.updateData(this.serialize());
    }

    async updateData(data) {
        const item = await fromUuid(this.uuid);
        if (item?.update !== undefined) {
            //replace instead of merge so removed parts do not survive
            await item.update(markReplaced({}, `flags.${Settings.NAMESPACE}.recipe`, data));
        }
    }
}


class DefaultCurrency implements Currency {
    name = "gp"
    value = 5;
}

/** next free numeric key; keys are strings, so sorting them as text would put "10" before "2" */
function nextKey(map: object): number {
    return Math.max(0, ...Object.keys(map || {}).map(Number).filter(n => !isNaN(n))) + 1;
}

const defaultTest: SerializedTest<any> = {
    type: "",
    data: {},
}
const testAnd:BeaversTestAnd = {
    hits: 1,
    ors: {1:defaultTest},
}

const test:BeaversCraftingTests = {
    fails: 1,
    consume: true,
    ands: {1: testAnd}
}

//legacy Tests can be removed
export class DefaultTest implements Tests {
    fails: number = 1;
    consume: boolean = true;
    ands = {
        1: new DefaultAndTest()
    }
}

class DefaultAndTest implements TestAnd {
    hits: number = 1;
    ors = {
        1: new DefaultOrTest
    };
}

class DefaultOrTest implements TestOr {
    check: number = 8;
    type: TestType = "skill"
    uuid = ""
}