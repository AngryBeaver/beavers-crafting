import { isActorComponent, tokenCandidate } from "../NearbyActor.js";
import { getActorContentPool } from "../ContainerHandler.js";
import {FilterType, RecipeCompendium} from "./RecipeCompendium.js";
import {Crafting, getCurrencyComponent} from "../Crafting.js";
import {getDataFrom, sanitizeUuid} from "../helpers/Utility.js";
import {Settings} from "../Settings.js";
import {AnyOf} from "../AnyOf.js";
import {Recipe, RECIPE_KIND_ICONS} from "../Recipe.js";
import {ComponentResults, Result} from "../Result.js";
import {TestHandler} from "../TestHandler.js";
import { sortByFolder } from "../helpers/Folder.js";
import { createDragDrop, renderTemplate } from "../helpers/Compat.js";
import { isHandlerMacro } from "../helpers/RecipeMacro.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";
import { LearnRequests } from "../LearnRequests.js";

type SlotStatus = "success" | "error" | "unknown" | undefined;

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
    /** a Script requirement: no quantity, the reason when it is not met */
    isScript?: boolean,
    /** a Script needed more than once: show its quantity */
    scriptQty?: boolean,
    /** an actor next to me: show the distance instead of a quantity */
    isActor?: boolean,
    reason?: string,
    clickable: boolean,
    crafted: boolean,
    /** the group was a choice or an AnyOf in the original recipe and can be chosen again */
    changeable?: boolean,
    /** AnyOf whose matching items are listed inline */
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
        recipe?: Recipe,
        result?: Result,
        /** matching items per AnyOf slot, keyed "type|group|key" */
        anyOfCandidates: Map<string, Component[]>,
        /** key of the AnyOf slot whose candidates are shown inline */
        anyOfOpen?: string,
        /** recipes crafted instantly: the check picked per step (and -> or), the first one when not picked */
        checkPicks: Map<string, string>,
        /** the recipe the picked checks belong to */
        checkPicksRecipe?: string,
        /** started from a token (token context): this recipe, with the token filled into these AnyOf lines */
        preset?: { recipe: string, token, anyOfs: { group: string, key: string }[] },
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
            anyOfCandidates: new Map(),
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
                const status = await RecipeCompendium.evaluateForActor(this.data.actor, recipe, getActorContentPool(this.data.actor));
                craftable.set(recipe.uuid, status.usable && await RecipeCompendium._canPay(recipe, this.data.actor));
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
        // the picked checks stay while the same recipe is shown again (the window re-renders, e.g. a token moved)
        if (uuid !== this.data.checkPicksRecipe) {
            this.data.checkPicks = new Map();
            this.data.checkPicksRecipe = uuid;
        }
        this.data.selected = uuid;
        this.data.recipe = undefined;
        this.data.anyOfCandidates = new Map();
        this.data.anyOfOpen = undefined;
        const recipe = this.data.recipes.find(r => r.uuid === uuid);
        if (recipe) {
            this.data.recipe = Recipe.clone(recipe);
            this._applyPreset(this.data.recipe);
        }
    }

    /** started from a token: it fills the AnyOf lines it fits (an actor next to you is checked by itself) */
    _applyPreset(recipe: Recipe) {
        const preset = this.data.preset;
        if (!preset || preset.recipe !== recipe.uuid || !preset.token?.actor || preset.token.destroyed) return;
        for (const {group, key} of preset.anyOfs) {
            const component = recipe.required?.[group]?.[key];
            if (component) {
                RecipeCompendium.resolveAnyOf("required", recipe, group, key, tokenCandidate(preset.token, component));
            }
        }
    }

    /** token context: the crafting window of the actor, with the recipe selected and the token filled in */
    static openFor(actor, recipeUuid: string, token, anyOfs: { group: string, key: string }[] = []) {
        const open = Object.values(ui.windows).find(app => app instanceof CraftingApp && app.data.actor?.uuid === actor.uuid) as CraftingApp | undefined;
        const app = open || new CraftingApp(actor);
        app.data.preset = {recipe: recipeUuid, token, anyOfs};
        app.data.selected = recipeUuid;
        app.render(true);
        if (open) open.bringToTop();
    }

    async renderRecipeSheet() {
        const main = this.element?.find(".bc-main");
        if (!main || main.length === 0) {
            return;
        }
        if (this.data.recipe === undefined) {
            main.empty();
            return;
        }
        const renderId = ++this._sheetRenderId;
        let recipe = this.data.recipe;
        if (isHandlerMacro(recipe.macro)) {
            // macro "requiredChosen" / "inputChosen" / "resultChosen" may change costs: show them on a copy, the recipe itself stays as it is
            recipe = Recipe.clone(recipe);
            const error = await Crafting.runChosenMacros(recipe, Result.from(recipe, this.data.actor), this.data.actor, true);
            if (error) console.warn("Beavers Crafting | recipe macro (preview):", error);
        }
        const crafting = await Crafting.fromRecipe(this.data.actor, recipe);
        // items and money; AnyOf that are not chosen yet are left out (Scripts are checked on their own)
        await crafting.validate((c) => c.type === "Item" || c.flags?.[Settings.NAMESPACE]?.subtype === "money");
        this.data.result = crafting.result;
        const content = await renderTemplate('modules/beavers-crafting/templates/crafting-app-main.hbs',
            this._recipeView(recipe, crafting.result));
        // a newer render was started while we were waiting
        if (renderId !== this._sheetRenderId) {
            return;
        }
        main.empty();
        main.append(content);
        this.activateRecipeSheetListener(main);
    }

    _recipeView(recipe: Recipe, result: Result) {
        const displayIngredients = !!Settings.get(Settings.DISPLAY_INGREDIENTS);
        const displayResults = !!Settings.get(Settings.DISPLAY_RESULTS);
        const hasCraftedFlag = Settings.get(Settings.SEPARATE_CRAFTED_ITEMS) !== "none";

        const slot = (component: Component, type: DataType, group: string, key: string, results: ComponentResults | undefined, clickable: boolean): SlotView => {
            const isAnyOf = component.type === Settings.ANYOF_SUBTYPE;
            const isMoney = component.flags?.[Settings.NAMESPACE]?.subtype === "money";
            // an actor next to me (dropped, or an AnyOf of actors) is met or not like a Script, with the reason
            const isActorAnyOf = isAnyOf && AnyOf.isActorAnyOfSync(component);
            const isActor = isActorComponent(component) || isActorAnyOf;
            const isScript = component.type === Settings.SCRIPT_SUBTYPE || isActor;
            let reason: string | undefined = undefined;
            let status: SlotStatus = undefined;
            let have: number | undefined = undefined;
            const anyOfKey = CraftingApp._anyOfKey(type, group, key);
            const candidates = isAnyOf ? this.data.anyOfCandidates.get(anyOfKey) : undefined;
            if (isAnyOf && !isActorAnyOf && type !== "output" && candidates) {
                // the best matching item the actor owns
                have = candidates.reduce((max, c) => Math.max(max, Number(c.quantity) || 0), 0);
                status = have >= component.quantity ? "success" : "error";
            } else if (results) {
                const componentResult = results.findComponentResult(component);
                if (componentResult && (!isAnyOf || isActorAnyOf)) {
                    status = componentResult.hasError() ? "error" : "success";
                    if (isScript) {
                        reason = componentResult.reason;
                    } else if (!isMoney) {
                        have = componentResult.originalQuantity;
                    }
                } else {
                    status = "unknown";
                }
            }
            return {
                type, group, key,
                uuid: component.uuid,
                name: component.name,
                img: component.img,
                need: component.quantity,
                have,
                hasHave: have !== undefined,
                status,
                missing: status === "error",
                isAnyOf,
                isScript,
                isActor,
                scriptQty: isScript && !isActor && component.quantity > 1,
                reason,
                clickable: clickable && !isAnyOf && !isScript,
                crafted: hasCraftedFlag && !!component.flags?.[Settings.NAMESPACE]?.isCrafted,
                expanded: isAnyOf && this.data.anyOfOpen === anyOfKey,
                candidates: isAnyOf && this.data.anyOfOpen === anyOfKey ? (candidates || []).map((c, index) => ({
                    index,
                    name: c.name,
                    img: c.img,
                    // world items (results) and tokens next to me have no meaningful quantity
                    have: type === "output" || isActorAnyOf ? undefined : c.quantity,
                    hasHave: type !== "output" && !isActorAnyOf,
                    missing: type !== "output" && !isActorAnyOf && (Number(c.quantity) || 0) < component.quantity,
                })) : undefined,
            };
        };
        const original = this.data.recipes.find(r => r.uuid === recipe.uuid);
        const groups = (data, type: DataType, results: ComponentResults | undefined, clickable: boolean): GroupView[] =>
            Object.entries(data || {}).map(([group, components]) => {
                const options = Object.entries(components as { [key: string]: Component })
                    .map(([key, component]) => slot(component, type, group, key, results, clickable));
                const isChoice = options.length > 1;
                const originalGroup = Object.values(original?.[type]?.[group] || {}) as Component[];
                const wasOpen = originalGroup.length > 1 || originalGroup.some(c => c.type === Settings.ANYOF_SUBTYPE);
                if (!isChoice && wasOpen && !options[0]?.isAnyOf) {
                    options.forEach(o => o.changeable = true);
                }
                return {group, isChoice, options};
            });

        const useAttendants = !!Settings.get(Settings.USE_ATTENDANTS);
        const required = useAttendants ? groups(recipe.required, "required", result._components.required, displayIngredients) : [];
        const input = groups(recipe.input, "input", result._components.consumed, displayIngredients);
        const output = groups(recipe.output, "output", undefined, displayResults);

        let currency: SlotView | undefined = undefined;
        if (recipe.currency) {
            const component = getCurrencyComponent(recipe.currency.name, recipe.currency.value);
            const status: SlotStatus = result._currencyResult ? (result._currencyResult.hasError ? "error" : "success") : "unknown";
            currency = {
                type: "input", group: "", key: "",
                uuid: component.uuid,
                name: component.name,
                img: component.img,
                need: recipe.currency.value,
                hasHave: false,
                status,
                missing: status === "error",
                isAnyOf: false,
                clickable: false,
                crafted: false,
            };
        }

        const missing: string[] = [];
        const describe = (s: SlotView) => s.isScript ? (s.reason || s.name)
            : s.hasHave ? `${s.need - (s.have ?? 0)}× ${s.name}` : `${s.need}× ${s.name}`;
        if (currency?.missing) {
            missing.push(describe(currency));
        }
        for (const group of [...required, ...input]) {
            if (group.isChoice) {
                if (group.options.every(o => o.missing)) {
                    missing.push(group.options.map(o => o.name).join(" / "));
                }
            } else {
                group.options.filter(o => o.missing).forEach(o => missing.push(describe(o)));
            }
        }

        // decisions the user still has to make before crafting
        const pending: string[] = [];
        for (const group of [...required, ...input, ...output]) {
            if (group.isChoice) {
                pending.push(group.options.map(o => o.name).join(" / "));
            } else {
                group.options.filter(o => o.isAnyOf).forEach(o => pending.push(o.name));
            }
        }

        const tests = recipe.beaversTests;
        const maxHits = tests ? TestHandler.getMaxHits(tests) : 0;
        // crafted instantly: the checks are rolled at once, so an alternative is picked here, not in a dialog
        const pickChecks = recipe.effectiveTimeToCraft === "instantly";
        const checkSteps = Object.entries(tests?.ands || {}).map(([and, step]) => {
            const ors = Object.entries(step.ors || {});
            const picked = this._checkPick(and, ors.map(([or]) => or));
            // not "and" / "or": handlebars has helpers of these names
            return {
                stepKey: and,
                hits: step.hits,
                pickable: pickChecks && ors.length > 1,
                alts: ors.map(([or, test]) => ({checkKey: or, test, picked: or === picked})),
            };
        });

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
                uuid: recipe.uuid,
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
            ...this._knowledgeView(recipe),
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
            if (this.data.recipe === undefined) {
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
            // 5.0: the engine plans and runs it (FEATURES #38)
            game[Settings.NAMESPACE].v5.craftRecipe(this.data.actor.uuid, this._withPickedChecks(this.data.recipe))
                .then(() => this.close());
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
            this._choose(type, group, key);
            void this.renderRecipeSheet();
        });

        html.find(".chooseAnyOf").on("click", e => {
            const group = $(e.currentTarget).data("group") + "";
            const key = $(e.currentTarget).data("key") + "";
            const type = $(e.currentTarget).data("type");
            void this._toggleAnyOf(type, group, key);
        });

        html.find(".pickAnyOf").on("click", e => {
            const [type, group, key] = ($(e.currentTarget).data("anyof") + "").split("|");
            const candidate = this.data.anyOfCandidates.get(CraftingApp._anyOfKey(type as DataType, group, key))
                ?.[Number($(e.currentTarget).data("index"))];
            if (this.data.recipe === undefined || candidate === undefined || !this.data.recipe[type]?.[group]?.[key]) {
                return;
            }
            RecipeCompendium.resolveAnyOf(type as DataType, this.data.recipe, group, key, candidate);
            this.data.anyOfOpen = undefined;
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

    static _anyOfKey(type: DataType, group: string, key: string): string {
        return type + "|" + group + "|" + key;
    }

    async _toggleAnyOf(type: DataType, group: string, key: string) {
        const anyOfKey = CraftingApp._anyOfKey(type, group, key);
        if (this.data.anyOfOpen === anyOfKey) {
            this.data.anyOfOpen = undefined;
        } else {
            const component = this.data.recipe?.[type]?.[group]?.[key];
            if (!component) {
                return;
            }
            // scan only when the user opens it: results match world items, everything else the actor's items
            const isOutput = type === "output";
            const candidates = await RecipeCompendium.anyOfCandidates(component, isOutput ? game["items"].contents : this.data.actor.items, this.data.actor);
            candidates.sort((a, b) => (isOutput ? 0 : (Number(b.quantity) || 0) - (Number(a.quantity) || 0)) || a.name.localeCompare(b.name));
            this.data.anyOfCandidates.set(anyOfKey, candidates);
            this.data.anyOfOpen = anyOfKey;
        }
        await this.renderRecipeSheet();
    }

    /** the picked alternative of a check step: the one clicked, otherwise the first */
    _checkPick(and: string, ors: string[]): string | undefined {
        const picked = this.data.checkPicks.get(and);
        return picked !== undefined && ors.includes(picked) ? picked : ors[0];
    }

    /** crafted instantly: a copy that keeps only the picked check per step, so no dialog asks while it rolls */
    _withPickedChecks(recipe: Recipe): Recipe {
        if (recipe.effectiveTimeToCraft !== "instantly" || !recipe.beaversTests) return recipe;
        const copy = Recipe.clone(recipe);
        for (const [and, step] of Object.entries(copy.beaversTests?.ands || {})) {
            const ors = Object.keys(step.ors || {});
            const picked = this._checkPick(and, ors);
            if (ors.length > 1 && picked !== undefined) step.ors = {[picked]: step.ors[picked]};
        }
        return copy;
    }

    /** bring back the options of a group as the recipe defines them */
    _resetGroup(type: DataType, group: string) {
        const original = this.data.recipes.find(r => r.uuid === this.data.recipe?.uuid);
        if (this.data.recipe === undefined || original === undefined || !original[type]?.[group]) {
            return;
        }
        this.data.recipe[type][group] = Recipe.clone(original)[type][group];
        this.data.anyOfOpen = undefined;
    }

    _choose(type: DataType, group: string, key: string) {
        if (this.data.recipe) {
            const component = this.data.recipe[type][group][key];
            this.data.recipe[type][group] = {};
            this.data.recipe._addData(type, component, key, group);
        }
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
        const uuid = $(e.currentTarget).data("id");
        if (uuid != undefined) {
            const key = $(e.currentTarget).data("key") + "";
            const group = $(e.currentTarget).data("group") + "";
            beaversSystemInterface.uuidToDocument(uuid).then(
                item => {
                    if (AnyOf.isAnyOf(item)) {
                        return this._onDropAnyOf(new AnyOf(item), group, key, e);
                    }
                    return;
                }
            )
        }
    }

    async _onDropAnyOf(anyOf: AnyOf, group: string, key: string, e: DragEvent) {
        if (this.data.recipe === undefined || e["isHandled"]) {
            return;
        }
        const data = getDataFrom(e);
        if (data) {
            if (data.type !== "Item") return;
            const entity = await fromUuid(data.uuid);
            let result = await anyOf.executeMacro(entity);
            if (result.value) {
                const previousComponent = this.data.recipe.input[group][key];
                const component = beaversSystemInterface.componentFromEntity(entity);
                const id = sanitizeUuid(data.uuid);
                component.quantity = previousComponent.quantity;
                this.data.recipe = Recipe.clone(this.data.recipe);
                //remove existing ingredient with same id and add quantity;
                if (this.data.recipe.input[group][id]) {
                    component.quantity = component.quantity + this.data.recipe.input[group][id].quantity;
                    delete this.data.recipe.input[group][id];
                }
                //copyInPlace;
                const ingredients = Object.fromEntries(
                    Object.entries(this.data.recipe.input[group]).map(([o_key, o_val]) => {
                        if (o_key === key) return [id, component];
                        return [o_key, o_val];
                    })
                );
                this.data.recipe.input[group] = ingredients;
                e["isHandled"] = true;
                void this.renderRecipeSheet();
            }
        }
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
