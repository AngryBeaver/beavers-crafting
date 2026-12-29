import { FilterType, RecipeCompendium } from "./RecipeCompendium.js";
import { getCurrencyComponent } from "../helpers/Currency.js";
import { getDataFrom } from "../helpers/Utility.js";
import { Settings } from "../Settings.js";
import { AnyOf } from "../AnyOf.js";
import { Recipe, RECIPE_KIND_ICONS } from "../Recipe.js";
import { sortByFolder } from "../helpers/Folder.js";
import { createDragDrop, renderTemplate } from "../helpers/Compat.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";
import { LearnRequests } from "../LearnRequests.js";
import { copy, type Ingredient, type Recipe as RecipeV5, type Section } from "../core/model.js";
import { candidatesOf, choiceKey, type Plan } from "../core/plan.js";
import { freeBodies, getKind, hasKind } from "../core/kinds.js";
import type { Evaluation, EvaluationLine } from "../core/evaluate.js";
import { foundryPorts } from "../foundry/ports.js";
import { previewOf, recipeOfLegacy, SECTION_TYPE, statusOf, TYPE_SECTION } from "../foundry/catalog.js";
import { craftChosen } from "../foundry/api.js";
import { choicesForToken } from "../TokenChoices.js";
import { sharedLabel } from "../foundry/shared.js";

type SlotStatus = "success" | "error" | "unknown" | undefined;

/** a result that waits for a choice shows this instead of its own picture (5.3.0, FEATURES #45 E) */
const PLACEHOLDER_IMG = "icons/magic/symbols/question-stone-yellow.webp";

interface SlotView {
    type: DataType,
    group: string,
    key: string,
    uuid: string,
    name: string,
    img: string,
    need: number,
    have?: number,
    hasHave: boolean,
    status: SlotStatus,
    missing: boolean,
    isAnyOf: boolean,
    /** an open choice of any kind (an AnyOf, an imbuing): its candidates are listed inline (5.3.0) */
    choosable?: boolean,
    /** the kind draws its candidates itself (KindDefinition.view): its HTML */
    customView?: string,
    /** a line already chosen, drawn by its kind (KindDefinition.view with context.chosen): its HTML */
    chosenView?: string,
    /** a Script requirement: no quantity, the reason when it is not met */
    isScript?: boolean,
    /** a Script needed more than once: show its quantity */
    scriptQty?: boolean,
    /** an actor next to me: show the distance instead of a quantity */
    isActor?: boolean,
    /** a body in Cost (5.6.0): used up once per body; its shared name and per crafter, for the tooltip */
    once?: { text: string, perCrafter: boolean, tooltip: string },
    /** the shared inventory (5.7.0): a cost paid from it (how many), a result that goes into it */
    shared?: { text: string, tooltip: string },
    reason?: string,
    clickable: boolean,
    crafted: boolean,
    /** the group was a choice or an AnyOf in the recipe and can be chosen again */
    changeable?: boolean,
    /** an open choice whose candidates are listed inline */
    expanded?: boolean,
    candidates?: CandidateView[],
}

interface CandidateView {
    index: number,
    name: string,
    img: string,
    have?: number,
    hasHave: boolean,
    missing: boolean,
}

interface GroupView {
    group: string,
    isChoice: boolean,
    options: SlotView[],
}

interface RecipeListView {
    uuid: string,
    name: string,
    img: string,
    craftable?: boolean,
    selected: boolean,
    /** the kind icon, yellow when craftable now */
    kindIcon: string,
    /** a blueprint the actor has not learned */
    locked: boolean,
}

interface FolderView {
    name: string,
    path: string,
    collapsed: boolean,
    count: number,
    folders: FolderView[],
    recipes: RecipeListView[],
}

/**
 * The crafting window. 5.0 (FEATURES #38, step 3b): what it shows is the plan of the engine in preview
 * (plan + evaluate, see foundry/catalog.ts); the choices made here (one of, AnyOf, the token) are the choices of that
 * plan, and crafting runs the plan with them.
 */
export class CraftingApp extends Application {
    _sheetRenderId = 0;
    data: {
        actor,
        filter,
        search: string,
        recipes: Recipe[],
        craftable: Map<string, boolean>,
        collapsed: Set<string>,
        instructionOpen: boolean,
        filterItems: {},
        selected?,
        /** the selected recipe as listed (name, kind, knowledge) */
        recipe?: Recipe,
        /** the selected recipe as the engine crafts it */
        v5?: RecipeV5,
        /** the choices made in the window: Plan.choices */
        choices: Record<string, number>,
        /** the last preview */
        plan?: Plan,
        evaluation?: Evaluation,
        /** the candidates per open choice (an AnyOf or any kind that resolves to candidates), keyed "type|slot"; index = the index of the choice */
        anyOfCandidates: Map<string, Ingredient[]>,
        /** the HTML of a kind that draws its candidates itself (KindDefinition.view), keyed like anyOfCandidates */
        anyOfViews: Map<string, string>,
        /** the HTML of lines already chosen that their kind draws (KindDefinition.view, context.chosen), keyed like anyOfCandidates */
        chosenViews: Map<string, string>,
        /** key of the open choice whose candidates are shown inline */
        anyOfOpen?: string,
        /** recipes crafted instantly: the check picked per step, the first one when not picked */
        checkPicks: Map<string, string>,
        /** the recipe the picked checks belong to */
        checkPicksRecipe?: string,
        /** how many check steps the window shows (the checks code "chosen" set) */
        checkStepCount?: number,
        /** started from a token (token context): this recipe, with the token filled into these AnyOf lines */
        preset?: { recipe: string, token, anyOfs: { slot: string, index: number, section?: "requires" | "costs" }[], applied?: boolean },
    };

    constructor(actor, options: any = {}) {
        super(options);
        this.data = {
            actor: actor,
            filter: FilterType.available,
            search: "",
            recipes: [],
            craftable: new Map(),
            collapsed: new Set(),
            instructionOpen: false,
            filterItems: {},
            choices: {},
            anyOfCandidates: new Map(),
            anyOfViews: new Map(),
            chosenViews: new Map(),
            checkPicks: new Map(),
        };
        if (this.element.length > 0) {
            this.bringToTop();
        }
    }

    async close(options?: Application.CloseOptions) {
        Settings.set(Settings.CRAFTING_APP_WIDTH, this.position.width);
        Settings.set(Settings.CRAFTING_APP_HEIGHT, this.position.height);
        return super.close(options);
    }

    static get defaultOptions() {
        const classes = ["sheet", "beavers-crafting", "crafting-app"];
        // Foundry forces .theme-light on ApplicationV1 unless theme-dark is set explicitly,
        // so follow the user's application color scheme ourselves.
        if (document.body.classList.contains("theme-dark")) {
            classes.push("themed", "theme-dark");
        }
        return foundry.utils.mergeObject(super.defaultOptions, {
            // @ts-ignore
            title: game.i18n.localize(`beaversCrafting.crafting-app.title`),
            width: Settings.get(Settings.CRAFTING_APP_WIDTH),
            height: Settings.get(Settings.CRAFTING_APP_HEIGHT),
            template: "modules/beavers-crafting/templates/crafting-app.hbs",
            closeOnSubmit: true,
            submitOnClose: true,
            submitOnChange: true,
            resizable: true,
            classes: classes,
            popOut: true,
            id: 'beavers-crafting'
        });
    }

    async getData(options = {}) {
        const data: any = foundry.utils.mergeObject(await super.getData(options), {
            filter: this.data.filter,
            search: this.data.search,
        });
        const craftable = new Map<string, boolean>();
        let recipes = await RecipeCompendium.filterForActor(this.data.actor, this.data.filter, craftable);
        if (Object.values(this.data.filterItems).length != 0) {
            recipes = await RecipeCompendium.filterForItems(recipes, Object.values(this.data.filterItems));
        }
        if (this.data.search) {
            const search = this.data.search.toLowerCase();
            recipes = recipes.filter(r => r.name.toLowerCase().includes(search));
        }
        // only recipes started here; one started from a token is shown even when another filter hides it
        const preset = this.data.preset;
        recipes = recipes.filter(r => r.isActivatedBy("craftingWindow") || r.uuid === preset?.recipe);
        if (preset && !recipes.some(r => r.uuid === preset.recipe)) {
            const recipe = RecipeCompendium.getAll(this.data.actor).find(r => r.uuid === preset.recipe);
            if (recipe) {
                craftable.set(recipe.uuid, (await statusOf(this.data.actor, recipe)).usable);
                recipes.push(recipe);
            }
        }
        this.data.recipes = recipes;
        this.data.craftable = craftable;
        if (!this.data.selected || !recipes.find(r => r.uuid === this.data.selected)) {
            this.data.selected = recipes[0]?.uuid;
        }
        this.selectRecipe(this.data.selected);

        data.tree = this._buildTree(sortByFolder([...recipes]));
        const craftableCount = recipes.filter(r => craftable.get(r.uuid)).length;
        // @ts-ignore
        data.craftableText = game.i18n.format("beaversCrafting.crafting-app.craftableCount", {
            count: craftableCount,
            total: recipes.length
        });
        return data;
    }

    _buildTree(node, parentPath = ""): { recipes: RecipeListView[], folders: FolderView[], count: number } {
        const recipes: RecipeListView[] = (node[""] || []).map((r: Recipe) => ({
            uuid: r.uuid,
            name: r.name,
            img: r.img,
            craftable: this.data.craftable.get(r.uuid),
            selected: r.uuid === this.data.selected,
            kindIcon: RECIPE_KIND_ICONS[r.kind],
            locked: !RecipeKnowledge.mayCraft(this.data.actor, r),
        }));
        const folders: FolderView[] = Object.keys(node)
            .filter(name => name !== "")
            .map(name => {
                const path = parentPath ? parentPath + "." + name : name;
                const sub = this._buildTree(node[name].folders, path);
                return {name, path, collapsed: this.data.collapsed.has(path), ...sub};
            });
        const count = recipes.length + folders.reduce((sum, f) => sum + f.count, 0);
        return {recipes, folders, count};
    }

    _allFolderPaths(): string[] {
        const paths = new Set<string>();
        for (const recipe of this.data.recipes) {
            if (!recipe.folder) continue;
            const parts = recipe.folder.split(".");
            for (let i = 1; i <= parts.length; i++) {
                paths.add(parts.slice(0, i).join("."));
            }
        }
        return [...paths];
    }

    selectRecipe(uuid: string) {
        // the choices and picked checks stay while the same recipe is shown again (the window re-renders, e.g. a token moved)
        if (uuid !== this.data.checkPicksRecipe) {
            this.data.checkPicks = new Map();
            this.data.choices = {};
            this.data.checkPicksRecipe = uuid;
        }
        this.data.selected = uuid;
        this.data.recipe = undefined;
        this.data.v5 = undefined;
        this.data.anyOfCandidates = new Map();
        this.data.anyOfViews = new Map();
        this.data.anyOfOpen = undefined;
        const recipe = this.data.recipes.find(r => r.uuid === uuid);
        if (recipe) {
            this.data.recipe = recipe;
            this.data.v5 = recipeOfLegacy(recipe);
        }
    }

    /** started from a token: it fills the AnyOf lines it fits (an actor next to you is checked by itself) */
    async _applyPreset() {
        const preset = this.data.preset;
        const recipe = this.data.v5;
        if (!preset || preset.applied || !recipe || preset.recipe !== this.data.recipe?.uuid) return;
        preset.applied = true;
        Object.assign(this.data.choices, await choicesForToken(recipe, this.data.actor.uuid, preset.token, preset.anyOfs));
    }

    /** token context: the crafting window of the actor, with the recipe selected and the token filled in */
    static openFor(actor, recipeUuid: string, token, anyOfs: { slot: string, index: number, section?: "requires" | "costs" }[] = []) {
        const open = Object.values(ui.windows).find(app => app instanceof CraftingApp && app.data.actor?.uuid === actor.uuid) as CraftingApp | undefined;
        const app = open || new CraftingApp(actor);
        app.data.preset = {recipe: recipeUuid, token, anyOfs};
        app.data.selected = recipeUuid;
        // a fresh start on this recipe: the token decides, not what was chosen before
        app.data.checkPicksRecipe = undefined;
        app.render(true);
        if (open) open.bringToTop();
    }

    async renderRecipeSheet() {
        const main = this.element?.find(".bc-main");
        if (!main || main.length === 0) {
            return;
        }
        if (this.data.recipe === undefined || this.data.v5 === undefined) {
            main.empty();
            return;
        }
        const renderId = ++this._sheetRenderId;
        await this._applyPreset();
        // code "chosen" may change costs: it runs on the plan, the recipe stays as it is
        const {plan, evaluation} = await previewOf(this.data.actor.uuid, this.data.v5, {
            recipeUuid: this.data.recipe.uuid,
            choices: this.data.choices,
        });
        // a newer render was started while we were waiting
        if (renderId !== this._sheetRenderId) {
            return;
        }
        this.data.plan = plan;
        this.data.evaluation = evaluation;
        await this._drawChosen(plan);
        if (renderId !== this._sheetRenderId) {
            return;
        }
        const content = await renderTemplate('modules/beavers-crafting/templates/crafting-app-main.hbs',
            this._recipeView(this.data.v5, plan, evaluation));
        if (renderId !== this._sheetRenderId) {
            return;
        }
        main.empty();
        main.append(content);
        this.activateRecipeSheetListener(main);
    }

    /**
     * lines chosen in the window whose kind draws itself (KindDefinition.view): drawn with the chosen candidate, so a
     * click on another one switches (e.g. another socket of the item)
     */
    async _drawChosen(plan: Plan) {
        this.data.chosenViews = new Map();
        const recipe = this.data.v5;
        if (!recipe) return;
        const ports = foundryPorts();
        for (const section of ["requires", "costs", "results"] as Section[]) {
            for (const s of recipe[section]) {
                const key = choiceKey(section, s.id);
                const index = this.data.choices[key + "/"];
                const option = s.options[this.data.choices[key] ?? 0];
                if (index === undefined || !option || option.kind === "anyOf") continue;
                const kind = hasKind(option.kind) ? getKind(option.kind) : undefined;
                if (!kind?.view || !plan[section].some(i => i.data?.slot === s.id)) continue;
                try {
                    const {candidates, actor} = await candidatesOf(plan, section, option, ports, s.id);
                    if (!candidates[index]) continue;
                    const html = await kind.view(candidates, {section, actor: actor ?? this.data.actor.uuid, chosen: index});
                    if (typeof html !== "string" || !html) continue;
                    const anyOfKey = CraftingApp._anyOfKey(SECTION_TYPE[section], s.id);
                    this.data.anyOfCandidates.set(anyOfKey, candidates);
                    this.data.chosenViews.set(anyOfKey, html);
                } catch (e) {
                    console.warn(`Beavers Crafting | the view of the ingredient kind "${option.kind}" failed`, e);
                }
            }
        }
    }

    _recipeView(recipe: RecipeV5, plan: Plan, evaluation: Evaluation) {
        const displayIngredients = !!Settings.get(Settings.DISPLAY_INGREDIENTS);
        const displayResults = !!Settings.get(Settings.DISPLAY_RESULTS);
        const hasCraftedFlag = Settings.get(Settings.SEPARATE_CRAFTED_ITEMS) !== "none";
        // the shared inventory (5.7.0): what it pays, what goes into it
        const f = (key: string, data: Record<string, any>) => game["i18n"].format(`beaversCrafting.shared.${key}`, data);
        const sharedName = sharedLabel(plan.shared);
        const coinsText = (money: Record<string, number>) => Object.entries(money)
            .map(([c, q]) => `${q} ${beaversSystemInterface.configCurrencies.find(x => x.id === c)?.label ?? c}`).join(", ");
        const sharedOf = (section: Section, line: EvaluationLine | undefined) => {
            if (section === "costs" && line?.fromShared) return {text: String(line.fromShared), tooltip: f("fromItems", {qty: line.fromShared, name: sharedName})};
            if (section === "costs" && line?.fromSharedMoney) return {text: "", tooltip: f("fromMoney", {money: coinsText(line.fromSharedMoney), name: sharedName})};
            if (section === "results" && plan.resultsTo) return {text: "", tooltip: f("into", {name: sharedLabel(plan.resultsTo)})};
            return undefined;
        };
        const sameIng = (a: Ingredient, b: Ingredient) =>
            a.kind === b.kind && a.ref === b.ref && (a.data?.actor ?? "") === (b.data?.actor ?? "");
        /** the line of a planned ingredient (summed with the same ones), or of an option of an open choice */
        const lineOf = (section: Section, ing: Ingredient, openSlot?: string): EvaluationLine | undefined =>
            evaluation.lines.find(l => l.section === section && (openSlot ? l.slot === openSlot : !l.slot) && sameIng(l.ing, ing));

        const slot = (ing: Ingredient, section: Section, group: string, key: string, line: EvaluationLine | undefined, clickable: boolean, choosable = false): SlotView => {
            const type = SECTION_TYPE[section];
            const component = ing.data?.component ?? {type: ing.kind === "anyOf" ? Settings.ANYOF_SUBTYPE : "Item", uuid: ing.ref};
            const isAnyOf = ing.kind === "anyOf";
            const isMoney = ing.kind === "money";
            // an actor next to me (dropped, or an AnyOf of actors) is met or not like a Script, with the reason
            const isActorAnyOf = isAnyOf && AnyOf.isActorAnyOfSync(component);
            const isActor = ing.kind === "actor" || isActorAnyOf;
            const isScript = ing.kind === "script" || isActor;
            const anyOfKey = CraftingApp._anyOfKey(type, group);
            const candidates = choosable ? this.data.anyOfCandidates.get(anyOfKey) : undefined;
            let status: SlotStatus = undefined;
            let have: number | undefined = undefined;
            let reason: string | undefined = undefined;
            if (section !== "results") {
                status = !line ? "unknown" : line.ok === true ? "success" : line.ok === "soft" ? "unknown" : "error";
                if (isScript) reason = line?.reason;
                else if (!isMoney && !isActorAnyOf) have = line?.have;
            }
            const expanded = choosable && this.data.anyOfOpen === anyOfKey;
            // money a recipe's code added (ctx.costs.money) comes without a picture: the coins of its currency
            const money = isMoney ? getCurrencyComponent(ing.ref, ing.qty) : undefined;
            const need = isActor ? Number(component.quantity ?? ing.qty) : ing.qty;
            const once = ing.data?.once;
            return {
                type, group, key,
                uuid: isMoney ? "" : ing.ref,
                name: money && (!ing.name || ing.name === ing.ref) ? money.name ?? ing.name : ing.name,
                img: money && !ing.img ? money.img : ing.img,
                need,
                have,
                hasHave: have !== undefined,
                status,
                missing: status === "error",
                isAnyOf,
                choosable,
                customView: expanded ? this.data.anyOfViews.get(anyOfKey) : undefined,
                isScript,
                isActor,
                once: once ? {
                    // the shared name is on the line itself: "once · harvest"
                    text: [game["i18n"].localize("beaversCrafting.body.once"), once.shared?.trim()].filter(s => s).join(" · "),
                    perCrafter: !!once.perCrafter,
                    tooltip: onceTooltip(once),
                } : undefined,
                shared: sharedOf(section, line),
                scriptQty: isScript && !isActor && ing.qty > 1,
                reason,
                clickable: clickable && !choosable && !isAnyOf && !isScript && !isMoney,
                crafted: hasCraftedFlag && !!component.flags?.[Settings.NAMESPACE]?.isCrafted,
                expanded,
                candidates: expanded ? (candidates || [])
                    .map((c, index) => ({c, index}))
                    // the most first; results are world items without a meaningful quantity
                    .sort((a, b) => (section === "results" ? 0 : b.c.qty - a.c.qty) || a.c.name.localeCompare(b.c.name))
                    .map(({c, index}) => ({
                        index,
                        name: c.name,
                        img: c.img,
                        // world items (results) and tokens next to me have no meaningful quantity
                        // an AnyOf's candidate counts what there is; another kind may say it in data.have
                        have: section === "results" || isActorAnyOf ? undefined : (c.data?.have ?? c.qty),
                        hasHave: section !== "results" && !isActorAnyOf,
                        missing: section !== "results" && !isActorAnyOf && (c.data?.have ?? c.qty) < ing.qty,
                    })) : undefined,
            };
        };

        const groups = (section: Section, clickable: boolean): GroupView[] => {
            const out: GroupView[] = [];
            for (const s of recipe[section]) {
                if (s.options.length === 0 || s.options[0].data?.recipeCurrency) continue;
                const open = plan.open.find(o => o.section === section && o.slot.id === s.id);
                const key = choiceKey(section, s.id);
                // chosen in the window (one of, a candidate of an AnyOf): can be chosen again
                const changeable = this.data.choices[key] !== undefined || this.data.choices[key + "/"] !== undefined;
                if (open && !open.option) {
                    // one of: every option, nothing is chosen yet
                    const options = s.options.map((ing, i) => slot(ing, section, s.id, String(i), lineOf(section, ing, s.id), clickable));
                    out.push({group: s.id, isChoice: options.length > 1, options});
                    continue;
                }
                if (open?.option) {
                    // a candidate still to choose: of an AnyOf, or of any kind that resolves to candidates (5.3.0)
                    const view = slot(open.option, section, s.id, "", lineOf(section, open.option, s.id), clickable, true);
                    view.changeable = changeable;
                    // a result that waits for the choice: a question mark until it is chosen
                    if (section === "results") view.img = PLACEHOLDER_IMG;
                    out.push({group: s.id, isChoice: false, options: [view]});
                    continue;
                }
                const planned = plan[section].filter(i => i.data?.slot === s.id);
                if (planned.length === 0) continue;
                const options = planned.map(ing => {
                    const view = slot(ing, section, s.id, "", lineOf(section, ing), clickable);
                    view.changeable = changeable;
                    return view;
                });
                // chosen in the window and drawn by its kind: the line shows that drawing (e.g. the item and its sockets)
                options[0].chosenView = this.data.chosenViews.get(CraftingApp._anyOfKey(SECTION_TYPE[section], s.id));
                out.push({group: s.id, isChoice: false, options});
            }
            // added by code "chosen"
            const ids = new Set(recipe[section].map(s => s.id));
            plan[section].filter(i => !ids.has(String(i.data?.slot ?? ""))).forEach((ing, n) =>
                out.push({group: `code${n}`, isChoice: false, options: [slot(ing, section, `code${n}`, "", lineOf(section, ing), false)]}));
            return out;
        };

        const required = groups("requires", displayIngredients);
        const input = groups("costs", displayIngredients);
        const output = groups("results", displayResults);

        let currency: SlotView | undefined = undefined;
        const money = plan.costs.find(i => i.data?.recipeCurrency);
        if (money) {
            const component = getCurrencyComponent(money.ref, money.qty);
            const line = lineOf("costs", money);
            const status: SlotStatus = !line ? "unknown" : line.ok === true ? "success" : "error";
            currency = {
                type: "input", group: "", key: "",
                uuid: component.uuid,
                name: component.name,
                img: component.img,
                need: money.qty,
                hasHave: false,
                status,
                missing: status === "error",
                isAnyOf: false,
                clickable: false,
                crafted: false,
            };
        }

        const missing = [...evaluation.missing, ...evaluation.problems];

        // decisions the user still has to make before crafting
        const pending: string[] = [];
        for (const group of [...required, ...input, ...output]) {
            if (group.isChoice) {
                pending.push(group.options.map(o => o.name).join(" / "));
            } else {
                group.options.filter(o => o.choosable).forEach(o => pending.push(o.name));
            }
        }

        // the checks the crafting rolls: code "chosen" may have changed them (FEATURES #44)
        const checks = plan.recipe.checks;
        const maxHits = (checks?.steps ?? []).reduce((sum, step) => sum + (Number(step.hits) || 0), 0);
        // crafted instantly: the checks are rolled at once, so an alternative is picked here, not in a dialog
        const pickChecks = this.data.recipe?.effectiveTimeToCraft === "instantly";
        const checkSteps = (checks?.steps ?? []).map((step, s) => {
            const ors = step.options.map((_, i) => String(i));
            const picked = this._checkPick(String(s), ors);
            // not "and" / "or": handlebars has helpers of these names
            return {
                stepKey: String(s),
                hits: step.hits,
                pickable: pickChecks && ors.length > 1,
                alts: step.options.map((test, i) => ({checkKey: String(i), test, picked: String(i) === picked})),
            };
        });
        this.data.checkStepCount = checkSteps.length;
        const tests = checks?.steps.length ? {fails: checks.fails, failsInARow: checks.failsInARow} : undefined;

        // header: kind + "Folder › Sub", then summary tags
        const plural = (key: string, count: number) =>
            // @ts-ignore
            game.i18n.format(`beaversCrafting.crafting-app.summary.${key}${count === 1 ? "One" : "Many"}`, {count});
        const produced = output.reduce((sum, g) => sum + (Number(g.options[0]?.need) || 0), 0);
        const folder = recipe.folder ? recipe.folder.split(".").join(" › ") : "";
        const tags: { icon: string, text: string }[] = [];
        if (maxHits > 0) {
            tags.push({icon: "fa-dice-d20", text: plural("check", maxHits)});
        }
        if (required.length > 0) {
            tags.push({icon: "fa-screwdriver-wrench", text: plural("tool", required.length)});
        }
        const cost = [
            currency ? `${currency.need} ${currency.name}` : "",
            input.length > 0 ? plural("ingredient", input.length) : "",
        ].filter(s => s).join(" + ");
        if (cost) {
            tags.push({icon: "fa-coins", text: cost});
        }
        if (produced > 0) {
            tags.push({icon: "fa-flask", text: plural("item", produced)});
        }

        return {
            recipe: {
                uuid: this.data.recipe?.uuid,
                name: recipe.name,
                img: recipe.img,
            },
            folder,
            tags,
            required,
            hasRequired: required.length > 0,
            currency,
            input,
            hasCost: !!currency || input.length > 0,
            output,
            hasOutput: output.length > 0,
            tests,
            checkSteps,
            maxHits,
            showFails: !!tests && tests.fails > 1,
            instruction: recipe.instruction,
            instructionPreview: CraftingApp._plainText(recipe.instruction),
            instructionOpen: this.data.instructionOpen,
            missing: missing.join(", "),
            hasMissing: missing.length > 0,
            pending: pending.join(", "),
            hasPending: pending.length > 0,
            ready: missing.length === 0 && pending.length === 0,
            ...this._knowledgeView(this.data.recipe!),
        };
    }

    /** the kind (grey while not learned), and who may learn or forget it here */
    _knowledgeView(recipe: Recipe) {
        const actor = this.data.actor;
        const known = RecipeKnowledge.isLearnedBlueprint(actor, recipe);
        const locked = !RecipeKnowledge.mayCraft(actor, recipe);
        const waiting = locked && LearnRequests.isPending(actor, recipe.uuid);
        const state = known ? "known" : locked ? "notKnownTag" : "";
        return {
            kind: {
                icon: RECIPE_KIND_ICONS[recipe.kind],
                // @ts-ignore
                label: game.i18n.localize(`beaversCrafting.knowledge.kind.${recipe.kind}`),
                // @ts-ignore
                tooltip: state ? game.i18n.localize(`beaversCrafting.knowledge.${state}`) : "",
            },
            locked,
            waiting,
            canLearn: locked && !waiting && actor.isOwner,
            canForget: known && actor.isOwner,
        };
    }

    /**
     * Plain text of an html snippet for previews. DOMParser does not execute scripts or load resources,
     * the result is escaped again by handlebars.
     */
    static _plainText(html: string | undefined, maxLength = 160): string {
        if (!html) {
            return "";
        }
        const body = new DOMParser().parseFromString(html, "text/html").body;
        body.querySelectorAll("script, style, template").forEach(e => e.remove());
        // keep words of separate lines/blocks apart
        body.querySelectorAll("br, p, div, li, h1, h2, h3, h4, h5, h6, tr, td, th, blockquote, section")
            .forEach(e => e.after(" "));
        const text = (body.textContent || "")
            .replace(/\s+/g, " ")
            .trim();
        return text.length > maxLength ? text.slice(0, maxLength).trimEnd() + "…" : text;
    }

    activateListeners(html) {
        super.activateListeners(html);
        html.find(".bc-side select.filter").on("change", (e) => {
            this.data.filter = $(e.target).val();
            this.data.selected = null;
            this.render();
        });
        html.find(".bc-side input.search").on("input", (e) => {
            this.data.search = $(e.target).val() as string;
            this.data.selected = null;
            this.render();
        });
        if (this.data.search) {
            const searchInput = html.find(".bc-side input.search");
            searchInput.focus();
            const val = searchInput.val();
            searchInput.val("");
            searchInput.val(val);
        }
        html.find(".bc-list .bc-rec").on("click", (e) => {
            const id = $(e.currentTarget).data("id");
            this.selectRecipe(id);
            html.find(".bc-main").removeClass("bc-attn");
            html.find(".bc-list .bc-rec.selected").removeClass("selected");
            $(e.currentTarget).addClass("selected");
            void this.renderRecipeSheet();
        });
        html.find(".bc-list .bc-fold").on("click", (e) => {
            const folder = $(e.currentTarget).closest(".bc-folder");
            const path = folder.data("path") + "";
            folder.toggleClass("collapsed");
            if (folder.hasClass("collapsed")) {
                this.data.collapsed.add(path);
            } else {
                this.data.collapsed.delete(path);
            }
        });
        html.find(".bc-side .collapse-all").on("click", () => {
            const anyOpen = html.find(".bc-list .bc-folder:not(.collapsed)").length > 0;
            if (anyOpen) {
                this.data.collapsed = new Set(this._allFolderPaths());
                html.find(".bc-list .bc-folder").addClass("collapsed");
            } else {
                this.data.collapsed.clear();
                html.find(".bc-list .bc-folder").removeClass("collapsed");
            }
        });
        void this.renderRecipeSheet();
    }

    activateRecipeSheetListener(html) {
        html.find(".open-sheet").on("click", e => {
            const uuid = $(e.currentTarget).data("id");
            if (uuid) {
                beaversSystemInterface.uuidToDocument(uuid).then(i => i?.sheet?.render(true));
            }
        });
        html.find(".bc-instruction").on("toggle", e => {
            this.data.instructionOpen = (e.currentTarget as HTMLDetailsElement).open;
        });
        html.find(".bc-craft").on("click", () => {
            if (this.data.recipe === undefined || this.data.v5 === undefined) {
                return;
            }
            // open choices are made inline: point at them instead of asking in a popup
            const pending = html.find(".bc-pending");
            if (pending.length > 0) {
                html.removeClass("bc-attn");
                void html[0].offsetWidth; // restart the highlight animation
                html.addClass("bc-attn");
                pending[0].scrollIntoView({block: "nearest", behavior: "smooth"});
                return;
            }
            // the engine plans it again with the choices made here and runs it
            craftChosen(this.data.actor.uuid, this._withPickedChecks(this.data.v5),
                this.data.recipe.uuid, {...this.data.choices}, this.data.recipe, this._checkPicksByIndex())
                .then(() => this.close())
                // an error: shown, the window stays open with what was chosen
                .catch(e => {
                    console.error("Beavers Crafting | crafting failed:", e);
                    ui.notifications?.error(`Beavers Crafting | ${e?.message ?? e}`);
                });
        });

        html.find(".bc-pick").on("click", e => {
            const {and, or} = e.currentTarget.dataset;
            if (and === undefined || or === undefined) return;
            this.data.checkPicks.set(and, or);
            html.find(`.bc-pick[data-and="${and}"]`).removeClass("picked").attr("aria-pressed", "false");
            $(e.currentTarget).addClass("picked").attr("aria-pressed", "true");
        });

        html.find(".bc-learn").on("click", () => void this._learnSelected());
        html.find(".bc-forget").on("click", () => void this._forgetSelected());

        html.find(".choose").on("click", e => {
            const group = $(e.currentTarget).data("group") + "";
            const key = $(e.currentTarget).data("key") + "";
            const type = $(e.currentTarget).data("type");
            this._choose(type, group, Number(key));
            void this.renderRecipeSheet();
        });

        html.find(".chooseAnyOf").on("click", e => {
            const group = $(e.currentTarget).data("group") + "";
            const type = $(e.currentTarget).data("type");
            void this._toggleAnyOf(type, group);
        });

        // a kind that draws its candidates itself: any element with data-candidate="n" chooses candidate n
        html.find(".bc-kind-view [data-candidate]").on("click", e => {
            e.stopPropagation();
            const [type, group] = ($(e.currentTarget).closest(".bc-kind-view").data("anyof") + "").split("|");
            const index = Number(e.currentTarget.dataset.candidate);
            if (!this.data.anyOfCandidates.get(CraftingApp._anyOfKey(type as DataType, group))?.[index]) {
                return;
            }
            this._pickCandidate(type as DataType, group, index);
            void this.renderRecipeSheet();
        });

        html.find(".pickAnyOf").on("click", e => {
            const [type, group] = ($(e.currentTarget).data("anyof") + "").split("|");
            const index = Number($(e.currentTarget).data("index"));
            if (!this.data.anyOfCandidates.get(CraftingApp._anyOfKey(type as DataType, group))?.[index]) {
                return;
            }
            this._pickCandidate(type as DataType, group, index);
            void this.renderRecipeSheet();
        });

        html.find(".bc-undo").on("click", e => {
            e.stopPropagation();
            const group = $(e.currentTarget).data("group") + "";
            const type = $(e.currentTarget).data("type") as DataType;
            this._resetGroup(type, group);
            void this.renderRecipeSheet();
        });

        this.addDragDrop(html);
    }

    /** learns the selected blueprint at once, or asks the Gamemaster (setting "Learning recipes") */
    async _learnSelected() {
        const recipe = this.data.recipe;
        if (!recipe) {
            return;
        }
        // @ts-ignore
        if (!RecipeKnowledge.learnsDirectly(game.user)) {
            await LearnRequests.request(this.data.actor, recipe);
            return; // the actor update re-renders the window
        }
        const learned = await RecipeKnowledge.learn(this.data.actor, recipe.uuid);
        if (learned) {
            this.data.selected = learned.uuid;
            this.render();
        }
    }

    /** the actor forgets the selected blueprint */
    async _forgetSelected() {
        const item = this.data.actor.items.find(i => i.uuid === this.data.recipe?.uuid);
        if (item) {
            await RecipeKnowledge.forget(item);
            this.data.selected = null;
            this.render();
        }
    }

    /** an open crafting window of the actor shows the current state */
    static refreshFor(actor) {
        Object.values(ui.windows)
            .filter(app => app instanceof CraftingApp && app.data.actor?.uuid === actor.uuid)
            .forEach(app => app.render());
    }

    /** every open crafting window checks its recipes again, e.g. after a token moved */
    static refreshAll() {
        Object.values(ui.windows)
            .filter(app => app instanceof CraftingApp)
            .forEach(app => app.render());
    }

    static _anyOfKey(type: DataType | string, slot: string): string {
        return type + "|" + slot;
    }

    /** the ingredient of a slot that waits for its candidate: an AnyOf or any kind that resolves (last preview) */
    _openAnyOf(type: DataType, slot: string): Ingredient | undefined {
        const section = TYPE_SECTION[type];
        return this.data.plan?.open.find(o => o.section === section && o.slot.id === slot)?.option;
    }

    async _toggleAnyOf(type: DataType, slot: string) {
        const anyOfKey = CraftingApp._anyOfKey(type, slot);
        if (this.data.anyOfOpen === anyOfKey) {
            this.data.anyOfOpen = undefined;
        } else {
            const option = this._openAnyOf(type, slot);
            if (!option) {
                return;
            }
            // scanned only when the user opens it, in the order the engine sees them (the index is the choice)
            const section = TYPE_SECTION[type];
            const plan = this.data.plan!;
            // an AnyOf lists the matching items with how many there are; another kind lists what its resolve offers
            // a body in Cost (5.6.0): only the tokens that can still pay, as the plan sees them
            const ports = foundryPorts();
            const {candidates, actor} = option.kind === "anyOf"
                ? {candidates: freeBodies(await ports.matcher.candidates(option, this.data.actor.uuid, section), option, this.data.actor.uuid, ports).free, actor: this.data.actor.uuid}
                : await candidatesOf(plan, section, option, ports);
            this.data.anyOfCandidates.set(anyOfKey, candidates);
            this.data.anyOfViews.delete(anyOfKey);
            const kind = hasKind(option.kind) ? getKind(option.kind) : undefined;
            if (kind?.view && candidates.length > 0) {
                try {
                    const chosen = this.data.choices[choiceKey(section, slot) + "/"];
                    const html = await kind.view(candidates, {section, actor: actor ?? this.data.actor.uuid, chosen});
                    if (typeof html === "string" && html) this.data.anyOfViews.set(anyOfKey, html);
                } catch (e) {
                    console.warn(`Beavers Crafting | the view of the ingredient kind "${option.kind}" failed, the plain list is shown`, e);
                }
            }
            this.data.anyOfOpen = anyOfKey;
        }
        await this.renderRecipeSheet();
    }

    _pickCandidate(type: DataType, slot: string, index: number) {
        const key = choiceKey(TYPE_SECTION[type], slot) + "/";
        if (this.data.choices[key] !== index) this._clearLater(TYPE_SECTION[type], slot);
        this.data.choices[key] = index;
        this.data.anyOfOpen = undefined;
    }

    /**
     * a pick changed: the picks after it of kinds that resolve (not AnyOf) may depend on it (the essences that fit the
     * socket picked above), so they are made again
     */
    _clearLater(section: Section, slotId: string) {
        const recipe = this.data.v5;
        if (!recipe) return;
        const order: Section[] = ["requires", "costs", "results"];
        let after = false;
        for (const sec of order) {
            for (const s of recipe[sec]) {
                if (after && s.options.some(o => o.kind !== "anyOf" && hasKind(o.kind) && !!getKind(o.kind).resolve)) {
                    delete this.data.choices[choiceKey(sec, s.id) + "/"];
                }
                if (sec === section && s.id === slotId) after = true;
            }
        }
    }

    /** the picked alternative of a check step: the one clicked, otherwise the first */
    _checkPick(step: string, ors: string[]): string | undefined {
        const picked = this.data.checkPicks.get(step);
        return picked !== undefined && ors.includes(picked) ? picked : ors[0];
    }

    /** crafted instantly: a copy that keeps only the picked check per step, so no dialog asks while it rolls */
    _withPickedChecks(recipe: RecipeV5): RecipeV5 {
        if (this.data.recipe?.effectiveTimeToCraft !== "instantly" || !recipe.checks) return recipe;
        const out = copy(recipe);
        out.checks!.steps.forEach((step, s) => {
            const picked = Number(this._checkPick(String(s), step.options.map((_, i) => String(i))));
            if (step.options.length > 1 && step.options[picked]) step.options = [step.options[picked]];
        });
        return out;
    }

    /**
     * crafted instantly: the picked check of each step the window shows (the checks code "chosen" set as well, FEATURES
     * #44), so the crafting keeps only those after its code ran; the first one where nothing was clicked
     */
    _checkPicksByIndex(): Record<number, number> | undefined {
        if (this.data.recipe?.effectiveTimeToCraft !== "instantly") return undefined;
        const out: Record<number, number> = {};
        for (let s = 0; s < (this.data.checkStepCount ?? 0); s++) out[s] = Number(this.data.checkPicks.get(String(s)) ?? 0) || 0;
        return out;
    }

    /** bring back the options of a slot as the recipe defines them */
    _resetGroup(type: DataType, slot: string) {
        const key = choiceKey(TYPE_SECTION[type], slot);
        this._clearLater(TYPE_SECTION[type], slot);
        delete this.data.choices[key];
        delete this.data.choices[key + "/"];
        this.data.anyOfOpen = undefined;
    }

    _choose(type: DataType, slot: string, index: number) {
        const key = choiceKey(TYPE_SECTION[type], slot);
        this.data.choices[key] = index;
        delete this.data.choices[key + "/"];
    }

    addDragDrop(html) {
        const dropFilter = createDragDrop({
            dropSelector: '.drop-area, .bc-slot[data-type="input"]',
            permissions: {
                dragstart: this._canDragStart.bind(this),
                drop: this._canDragDrop.bind(this)
            },
            callbacks: {
                dragstart: this._onDragStart.bind(this),
                dragover: this._onDragOver.bind(this),
                drop: this._onDrop.bind(this)
            }
        });
        for (const x in this._dragDrop) {
            if (this._dragDrop[x].dropSelector === dropFilter.dropSelector) {
                this._dragDrop[x].bind(html[0]);
                return;
            }
        }
        this._dragDrop.push(dropFilter);
        dropFilter.bind(html[0]);
    }

    async _onDrop(e) {
        const isFilterDrop = $(e.target).hasClass("drop-area");
        if (isFilterDrop) {
            return this._onDropFilter(e);
        }
        const group = $(e.currentTarget).data("group");
        if (group !== undefined) {
            return this._onDropAnyOf("input", group + "", e);
        }
    }

    /** an item dropped on an AnyOf cost: chosen when it is one of the actor's matching items */
    async _onDropAnyOf(type: DataType, slot: string, e: DragEvent) {
        const option = this._openAnyOf(type, slot);
        if (!option || e["isHandled"]) {
            return;
        }
        const data = getDataFrom(e);
        if (!data || data.type !== "Item") return;
        const entity = await fromUuid(data.uuid);
        if (!entity) return;
        const candidates = await foundryPorts().matcher.candidates(option, this.data.actor.uuid, TYPE_SECTION[type]);
        const dropped = beaversSystemInterface.componentFromEntity(entity);
        let index = candidates.findIndex(c => c.ref === data.uuid);
        if (index < 0) {
            index = candidates.findIndex(c => {
                try {
                    return beaversSystemInterface.componentCreate(c.data?.component ?? {uuid: c.ref}).isSame(dropped);
                } catch {
                    return false;
                }
            });
        }
        if (index < 0) return;
        e["isHandled"] = true;
        this._pickCandidate(type, slot, index);
        void this.renderRecipeSheet();
    }

    async _onDropFilter(e: DragEvent) {
        const data = getDataFrom(e)
        if (data) {
            if (data.type !== "Item") return;
            let entity = await fromUuid(data.uuid);
            this.data.filterItems[data.uuid] = entity;
            this.render();
        }
    }

    protected _canDragDrop(selector: string): boolean {
        return true;
    }
}

/** the tooltip of a body in Cost (5.6.0): used up once per body, its shared name, per crafter */
export function onceTooltip(once: { shared?: string, perCrafter?: boolean }): string {
    const t = (key: string, data?: object) => game["i18n"].format(`beaversCrafting.body.${key}`, data);
    const parts = [t(once.perCrafter ? "oncePerCrafter" : "oncePerBody")];
    if (once.shared?.trim()) parts.push(t("sharedAs", {name: once.shared.trim()}));
    return parts.join(" · ");
}
