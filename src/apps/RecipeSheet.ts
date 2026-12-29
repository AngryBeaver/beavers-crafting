import { ACTIVATION_ICONS, RECIPE_KIND_ICONS, TIME_TO_CRAFT_ICONS, missingModules } from "../Recipe.js";
import { Settings } from "../Settings.js";
import { getDataFrom } from "../helpers/Utility.js";
import { AnyOf } from "../AnyOf.js";
import { Script } from "../Script.js";
import { actorComponent } from "../NearbyActor.js";
import { createDragDrop, markReplaced, renderTemplate } from "../helpers/Compat.js";
import { MAX_PIPS } from "../helpers/Progress.js";
import { CraftingApp } from "./CraftingApp.js";
import { mayEditCode, needsTrust, trustCode } from "../helpers/UserCode.js";
import { copy, newId, type CheckDef, type Ingredient, type Recipe, type Section } from "../core/model.js";
import { recipeOfData, recipeOfItem } from "../foundry/models.js";

const NS = Settings.NAMESPACE;
const COINS = "icons/commodities/currency/coins-assorted-mix-copper-silver-gold.webp";
/** icons of the known test types, others get a d20 */
const TEST_ICONS = {
  IncrementStep: "fa-shoe-prints",
  GmRequest: "fa-user-shield",
  AbilityTest: "fa-dumbbell",
  SkillTest: "fa-person-running",
  ToolTest: "fa-screwdriver-wrench",
};
const ACTIVATIONS = Object.keys(ACTIVATION_ICONS) as ActivationType[];
/** the activations that can start a recipe without the crafting window (5.5.0) */
const AT_ONCE_ACTIVATIONS: ActivationType[] = ["tokenContext"];

/** the kind select of the sheet's header: a recipe can be crafted by all who see it, a blueprint must be learned */
function kindView(kind: RecipeKind) {
  const label = (k: string) => game["i18n"].localize(`beaversCrafting.knowledge.kind.${k}`);
  const hint = (k: string) => game["i18n"].localize(`beaversCrafting.knowledge.kindHint.${k}`);
  return {
    kind,
    kindCurrent: {label: label(kind), icon: RECIPE_KIND_ICONS[kind]},
    kindChoices: Object.entries(RECIPE_KIND_ICONS).map(([value, icon]) => ({
      value, icon, label: label(value), hint: hint(value), on: value === kind,
    })),
  };
}

/** where the results go (5.7.0): the crafter, or the shared inventory (the party stash / party actor) when there is one */
function resultsToView(resultsTo: string | undefined) {
  const t = (key: string) => game["i18n"].localize(`beaversCrafting.resultsTo.${key}`);
  const choices = [
    {value: "", icon: "fa-user", label: t("crafter.label"), hint: t("crafter.hint")},
    {value: "shared", icon: "fa-people-group", label: t("shared.label"), hint: t("shared.hint")},
  ].map(c => ({...c, on: c.value === (resultsTo ?? "")}));
  return {
    value: resultsTo ?? "",
    choices,
    current: choices.find(c => c.on)!,
    summary: resultsTo ? t("shared.label") : "",
  };
}

/** the time to craft select of the section Activation: the world setting (default), instantly or by interaction */
function timeToCraftView(time: string | undefined) {
  const t = (key: string) => game["i18n"].localize(`beaversCrafting.timeToCraft.${key}`);
  const world = Settings.get(Settings.TIME_TO_CRAFT) === "instantly" ? "instantly" : "interaction";
  const choices = [
    {value: "", icon: "fa-globe", label: t("world.label"),
      hint: game["i18n"].format("beaversCrafting.timeToCraft.world.hint", {setting: t(`${world}.label`)})},
    ...(Object.entries(TIME_TO_CRAFT_ICONS) as [TimeToCraft, string][]).map(([value, icon]) => ({
      value, icon, label: t(`${value}.label`), hint: t(`${value}.hint`)})),
  ].map(c => ({...c, on: c.value === (time ?? "")}));
  const current = choices.find(c => c.on)!;
  return {
    value: time ?? "",
    choices,
    // the world setting shows what it means now
    current: time ? current : {...current, label: `${current.label}: ${t(`${world}.label`)}`},
    summary: time ? t(`${time}.label`) : "",
  };
}

/** folded sections per recipe item, survives re-rendering */
const foldedSections = new Map<string, Set<string>>();
/** a text of a test class; a missing translation comes back as its key ("module.tests.x.info.note"), it is left out */
function translated(text?: string): string {
  return text && !/^[\w-]+(\.[\w-]+){2,}$/.test(text) ? text : "";
}

/** shown in an empty code field and inserted on request; works in every system */
const CODE_EXAMPLE = `// one function per moment, each is optional
// ctx: this crafting (ctx.costs, ctx.results, ctx.data, ctx.note, ctx.fail); actor: who crafts
// an error or ctx.fail(reason) stops the crafting, it counts as failed
{
  // every requirement, cost and result once it is chosen; preview: only shown in the crafting window
  chosen(ingredient, section, preview) {
    // if (section === "costs") ingredient.qty = Math.ceil(ingredient.qty / 2);
  },
  // before anything is taken
  start() {
    ui.notifications.info(\`\${actor.name} starts crafting \${ctx.recipe.name}\`);
  },
  // a check was rolled, before it counts: info.result can be changed
  check(info) {
  },
  // at the end, before the results are given
  finish(success) {
    if (success) ctx.note(\`made by \${actor.name}\`);
  }
}`;

/** the activations in effect: what is set, the crafting window when nothing is */
const activationsOf = (recipe: Recipe): ActivationType[] =>
  recipe.activation.length ? recipe.activation as ActivationType[] : ["craftingWindow"];

/** the component an ingredient keeps for Beaver's System Interface (flags, item type) */
function componentOf(ing: Ingredient): any {
  ing.data ??= {};
  ing.data.component ??= {type: "Item", uuid: ing.ref, id: ing.ref.split(".").pop(), name: ing.name, img: ing.img, quantity: ing.qty};
  return ing.data.component;
}

/**
 * Content of the recipe sheet (RecipeItemSheet), 5.0: it edits the recipe in its 5.0 shape (core/model.ts) and saves
 * that shape; older data is converted when it is read (RecipeModel). One copy: the fields write into it on change.
 */
export class RecipeSheet {
  app;
  item;
  recipe: Recipe;
  recipeElement?;

  constructor(app) {
    this.app = app;
    this.item = app.document;
  }

  get editable(): boolean {
    return !!this.app.isEditable;
  }

  /** re-render the sheet from the recipe as it is in memory */
  async render() {
    await this.app.render({keepRecipe: true});
  }

  async renderHTML(options): Promise<string> {
    if (!options?.keepRecipe || !this.recipe) {
      this.recipe = recipeOfItem(this.item);
    }
    return renderTemplate("modules/beavers-crafting/templates/recipe-sheet.hbs", this._view());
  }

  /** the html is in place: wire it up */
  attach(content: HTMLElement) {
    this.recipeElement = $(content);
    this.recipeElement.find(".brs").toggleClass("dark", this._isDark());
    this.handleEvents();
    if (this.editable) {
      createDragDrop({
        dropSelector: ".brs-target",
        permissions: {drop: () => this.editable},
        callbacks: {drop: this._onDrop.bind(this)},
      }).bind(content);
    }
  }

  /** Foundry puts theme-dark / theme-light on the window; without one it follows the page */
  _isDark(): boolean {
    const classes = this.app.element?.classList;
    if (classes?.contains("theme-dark")) return true;
    if (classes?.contains("theme-light")) return false;
    return document.body.classList.contains("theme-dark");
  }

  get folded(): Set<string> {
    let set = foldedSections.get(this.item.uuid);
    if (!set) {
      //start with empty instruction / code and the activation folded
      set = new Set(["activation"]);
      if (!this.recipe.instruction) set.add("instruction");
      if (!this.recipe.code) set.add("macro");
      foldedSections.set(this.item.uuid, set);
    }
    return set;
  }

  _view() {
    const recipe = this.recipe;
    const t = (key: string) => game["i18n"].localize("beaversCrafting.recipeSheet." + key);
    const f = (key: string, data: object) => game["i18n"].format("beaversCrafting.recipeSheet." + key, data);
    const hasCraftedFlag = Settings.get(Settings.SEPARATE_CRAFTED_ITEMS) !== "none";
    const currencies = (beaversSystemInterface.configCurrencies || []) as any[];
    const currencyView = (id: string) => {
      const c = currencies.find(c => c.id === id);
      return {label: c?.label || id || "", img: c?.component?.img || COINS};
    };
    const currencyChoices = (id: string) => currencies.map(c => ({
      value: c.id, label: c.label, img: c.component?.img || COINS, on: c.id === id,
    }));

    const entries = (section: Section) => {
      const clickable = Settings.get(section === "results" ? Settings.DISPLAY_RESULTS : Settings.DISPLAY_INGREDIENTS);
      return recipe[section].map((slot, s) => {
        const options = slot.options.map((ing, o) => {
          const path = `recipe.${section}.${s}.options.${o}`;
          const component = ing.data?.component ?? {};
          const isMoney = ing.kind === "money";
          const tag = ing.kind === "anyOf" ? {icon: "fa-filter", text: t("tag.anyOf")}
            : ing.kind === "macro" ? {icon: "fa-terminal", text: t("tag.macro")}
            : ing.kind === "script" ? {icon: "fa-code", text: t("tag.script")}
            : ing.kind === "table" ? {icon: "fa-table-list", text: t("tag.table")}
            : ing.kind === "actor" ? {icon: "fa-street-view", text: t("tag.nearby")}
            : undefined;
          // the number of an actor (dropped, or an AnyOf of actors) is the distance in grid spaces
          const isActorAnyOf = ing.kind === "anyOf" && (component.flags?.[NS]?.anyOfTarget === "actors" || AnyOf.isActorAnyOfSync({...component, type: Settings.ANYOF_SUBTYPE, uuid: ing.ref}));
          const isActor = ing.kind === "actor" || isActorAnyOf;
          return {
            key: String(o),
            name: ing.name,
            img: isMoney ? currencyView(ing.ref).img || ing.img : ing.img,
            uuid: isMoney ? "" : ing.ref,
            quantity: ing.kind === "actor" ? Number(component.quantity ?? 1) : ing.qty,
            // an actor's distance lives in its component (the quantity of an actor is always 1)
            qtyPath: ing.kind === "actor" ? `${path}.data.component.quantity` : `${path}.qty`,
            hasQty: ing.kind !== "macro" && !(section === "results" && ing.kind === "script"),
            isMoney,
            currencyId: ing.ref,
            currencyPath: `${path}.ref`,
            currency: isMoney ? {label: currencyView(ing.ref).label} : undefined,
            currencyChoices: isMoney ? currencyChoices(ing.ref) : undefined,
            tag,
            isActor,
            hasCrafted: hasCraftedFlag && section !== "results" && ing.kind === "item",
            crafted: !!component.flags?.[NS]?.isCrafted,
            hasNoStack: section === "results" && ing.kind === "item",
            // a body in Cost (5.6.0): used up once per body; the shared name and per crafter are optional
            once: section === "costs" && ing.data?.once ? {
              shared: ing.data.once.shared ?? "",
              sharedPath: `${path}.data.once.shared`,
              perCrafter: !!ing.data.once.perCrafter,
              perCrafterPath: `${path}.data.once.perCrafter`,
            } : undefined,
            noStack: !!component.flags?.[NS]?.noStack,
            clickable: clickable && !isMoney && !!ing.ref,
          };
        });
        //macros run as they are, there is nothing to choose between
        return {group: String(s), isOr: options.length > 1, canOr: !slot.options.some(o => o.kind === "macro"), options};
      });
    };
    const itemSummary = (list: ReturnType<typeof entries>) => {
      if (list.length === 1 && list[0].options.length === 1) {
        const o = list[0].options[0];
        return o.hasQty && !o.isActor ? `${o.quantity}×${o.isMoney ? o.currency?.label : o.name}` : o.name;
      }
      return list.length > 0 ? f("summary.items", {count: list.length}) : "";
    };

    const required = Settings.get(Settings.USE_ATTENDANTS) ? entries("requires") : undefined;
    const input = entries("costs");
    const output = entries("results");

    // checks: steps (AND) with alternative checks (OR); the fields come from the test classes of the system
    const testClasses = beaversSystemInterface.testClasses;
    const plan = recipe.checks;
    const steps = (plan?.steps ?? []).map((step, s) => {
      const hits = Number(step.hits) || 0;
      const alts = step.options.map((test, o) => {
        const prefix = `recipe.checks.steps.${s}.options.${o}`;
        const testClass = testClasses[test.type];
        const typeChoices = Object.entries(testClasses).map(([type, clazz]: [string, any]) => ({
          value: type,
          label: clazz.informationField?.label || type,
          hint: translated(clazz.informationField?.note),
          icon: TEST_ICONS[type] || "fa-dice-d20",
          on: type === test.type,
        }));
        const fields = Object.entries(testClass?.customizationFields || {})
          .filter(([, field]: [string, any]) => field.type !== "info" && field.type !== "button")
          .map(([key, field]: [string, any]) => {
            const value = test.data?.[key] ?? field.defaultValue ?? "";
            const view: any = {
              name: `${prefix}.data.${key}`,
              value,
              label: field.label,
              note: field.note,
              placeholder: field.defaultValue ?? field.label ?? "",
            };
            if (field.type === "selection") {
              const choices = Object.entries(field.choices || {}).map(([id, choice]: [string, any]) => ({
                value: id, label: choice.text, img: choice.img, on: id === value,
              }));
              const chosen = choices.find(c => c.on);
              return {...view, kind: "select", choices, filter: choices.length > 8,
                current: {label: chosen?.label || "", img: chosen?.img}};
            }
            return {...view, kind: field.type === "number" ? "number" : field.type === "area" ? "area" : "text"};
          });
        return {
          check: String(o), prefix, type: test.type, typeChoices, fields,
          typeCurrent: {label: testClass?.informationField?.label || test.type || t("chooseCheck"), icon: TEST_ICONS[test.type] || "fa-dice-d20"},
        };
      });
      return {step: String(s), num: s + 1, hits, successes: t(hits === 1 ? "success" : "successes"), alts};
    });
    const maxHits = steps.reduce((sum, s) => sum + s.hits, 0);
    const fails = Number(plan?.fails) || 0;
    const checks = {
      steps,
      fails,
      consume: !!recipe.consumeOnFail,
      failsInARow: !!plan?.failsInARow,
      // preview of what is needed: empty green ones per success, empty red ones per allowed fail
      pips: maxHits + fails <= MAX_PIPS
        ? [...Array(maxHits).fill({cls: ""}), ...(fails ? [{sep: true}] : []), ...Array(fails).fill({cls: "bad"})]
        : [],
      summary: steps.length ? f(plan?.failsInARow ? "summary.checksInARow" : "summary.checks", {steps: steps.length, hits: maxHits, fails}) : t("noChecks"),
    };

    // activation: where the recipe is started; nothing set is the crafting window
    const activationLabel = (type: ActivationType) => game["i18n"].localize(`beaversCrafting.activation.${type}.label`);
    // an actor in Required, or a body in Cost (5.6.0): the token context has a token to start on
    const hasActorRequired = recipe.requires.some(slot => slot.options.some(ing => ing.kind === "actor"
      || (ing.kind === "anyOf" && (ing.data?.component?.flags?.[NS]?.anyOfTarget === "actors" || AnyOf.isActorAnyOfSync({...ing.data?.component, type: Settings.ANYOF_SUBTYPE, uuid: ing.ref})))))
      || recipe.costs.some(slot => slot.options.some(ing => !!ing.data?.once));
    const activations = activationsOf(recipe);
    const timeToCraft = timeToCraftView(recipe.time);
    const resultsTo = resultsToView(recipe.resultsTo);
    const atOnce = (type: ActivationType) => !!recipe.activationOptions?.[type]?.atOnce;
    // the summary: "Token context (at once)"
    const summaryLabel = (type: ActivationType) => atOnce(type)
      ? `${activationLabel(type)} (${game["i18n"].localize("beaversCrafting.activation.atOnce.short")})` : activationLabel(type);
    const activation = {
      rows: activations.map(type => ({
        type,
        icon: ACTIVATION_ICONS[type],
        label: activationLabel(type),
        // the crafting window is the window: only the other activations can start without it
        canStartAtOnce: AT_ONCE_ACTIVATIONS.includes(type),
        atOnce: atOnce(type),
        hint: game["i18n"].localize(`beaversCrafting.activation.${type}.hint`),
        default: recipe.activation.length === 0,
        warning: type === "tokenContext" && !hasActorRequired ? game["i18n"].localize("beaversCrafting.activation.tokenContext.noActor") : "",
      })),
      addable: ACTIVATIONS.filter(type => !activations.includes(type))
        .map(type => ({type, icon: ACTIVATION_ICONS[type], label: activationLabel(type)})),
      summary: [...activations.map(summaryLabel), timeToCraft.summary, resultsTo.summary].filter(s => s).join(" · "),
      timeToCraft,
      resultsTo,
      // easy to miss: the recipe is not listed in the crafting window, a badge next to the name says so
      notInWindow: activations.includes("craftingWindow") ? undefined : {
        icons: activations.map(type => ACTIVATION_ICONS[type]),
        hint: f("notInWindowHint", {activations: activations.map(activationLabel).join(", ")}),
      },
    };

    // the modules it needs (5.2.0): without them nobody is offered the recipe; only who opens the item sees why
    const neededModules = recipe.modules ?? [];
    const missing = missingModules(neededModules);
    const modulesBadge = neededModules.length ? {
      missing: missing.length > 0,
      text: f(missing.length ? "modulesMissing" : "modulesNeeded", {count: neededModules.length}),
      hint: f(missing.length ? "modulesMissingHint" : "modulesNeededHint", {
        modules: neededModules.map(id => game["modules"]?.get(id)?.title ?? id).join(", "),
        missing: missing.join(", "),
      }),
    } : undefined;

    const folded = Object.fromEntries([...this.folded].map(id => [id, true]));
    const codeLines = recipe.code ? recipe.code.split("\n").length : 0;
    return {
      editable: this.editable,
      codeEditable: this.editable && mayEditCode(),
      needsTrust: game["user"]?.isGM && needsTrust("recipe", this.item),
      name: this.item.name,
      img: this.item.img,
      typeLabel: game["i18n"].localize(CONFIG.Item.typeLabels?.[this.item.type] || this.item.type),
      ...kindView(recipe.kind),
      modulesBadge,
      folder: recipe.folder || "",
      folderParts: (recipe.folder || "").split(".").filter(p => p !== ""),
      instruction: recipe.instruction || "",
      instructionSummary: CraftingApp._plainText(recipe.instruction, 80),
      macro: recipe.code || "",
      macroExample: CODE_EXAMPLE,
      macroSummary: codeLines ? f("summary.lines", {count: codeLines}) : "",
      folded,
      required: required ? {entries: required, summary: itemSummary(required)} : undefined,
      cost: {entries: input, summary: itemSummary(input)},
      results: {entries: output, summary: itemSummary(output)},
      checks,
      activation,
    };
  }

  handleEvents() {
    this.recipeElement.find(".brs-sec-h").on("click", e => {
      const section = $(e.currentTarget).closest(".brs-sec");
      section.toggleClass("folded");
      if (section.hasClass("folded")) this.folded.add(section.data("sec")); else this.folded.delete(section.data("sec"));
    });
    // the badge "not in the crafting window": unfolds the section Activation and shows it
    this.recipeElement.find(".brs-act-badge").on("click", () => {
      const section = this.recipeElement.find(".brs-sec[data-sec=activation]");
      section.removeClass("folded");
      this.folded.delete("activation");
      // only the sheet scrolls (scrollIntoView would also move Foundry's page)
      const sec = section[0] as HTMLElement | undefined;
      let scroller = sec?.parentElement;
      while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
        scroller = scroller.parentElement;
      }
      if (sec && scroller) {
        const top = sec.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8;
        scroller.scrollTo({top, behavior: "smooth"});
      }
      section.removeClass("brs-flash");
      void section[0]?.offsetWidth; // restarts the animation
      section.addClass("brs-flash");
    });
    this.handleSelects();
    this.handleMainEvents();
  }

  async _onDrop(e) {
    await this._onDropMain(e);
  }

  /** a field changed: its value goes into the recipe (fields named recipe.<path>) or the item (name) */
  _fromField(element: HTMLInputElement | HTMLTextAreaElement | any) {
    const name = element.name as string;
    if (!name) return;
    let value: any;
    if (element.type === "number") value = element.value === "" ? null : parseFloat(element.value);
    else if (element.type === "checkbox") value = element.checked;
    else if (element.localName === "prose-mirror") value = element.value ?? "";
    else value = element.value;
    if (name.startsWith("recipe.")) foundry.utils.setProperty(this, name, value);
    else this._itemChanges[name] = value;
  }
  _itemChanges: Record<string, any> = {};

  /** saves the recipe (5.0 shape, cleaned through the RecipeModel) and the item's own fields */
  async update() {
    const recipe = copy(this.recipe);
    if (!recipe.time) delete recipe.time;
    if (recipe.resultsTo !== "shared") delete recipe.resultsTo;
    if (!recipe.folder) delete recipe.folder;
    if (!recipe.code) delete recipe.code;
    // options only of activations that are set, and only what is on
    if (recipe.activationOptions) {
      const kept = Object.entries(recipe.activationOptions)
        .filter(([type, o]) => recipe.activation.includes(type) && o?.atOnce)
        .map(([type]) => [type, {atOnce: true}]);
      if (kept.length) recipe.activationOptions = Object.fromEntries(kept);
      else delete recipe.activationOptions;
    }
    for (const section of ["requires", "costs", "results"] as Section[]) {
      recipe[section] = recipe[section].filter(slot => slot.options.length > 0);
    }
    if (recipe.checks) {
      recipe.checks.steps = recipe.checks.steps.filter(step => step.options.length > 0);
      if (recipe.checks.steps.length === 0) delete recipe.checks;
    }
    const clean = recipeOfData(recipe, this.item.name, this.item.img);
    const update: any = {...this._itemChanges, flags: {[NS]: markReplaced({}, "recipe", clean)}};
    this._itemChanges = {};
    //the sheet re-renders by itself when the item changed
    await this.item.update(update);
  }

  /** the icon selects: a button with a popup list, the value lives in a hidden input */
  closeSelects = () => {};

  handleSelects() {
    // the open list lives in <body>: inside the sheet it would be cut off by the scrolling area,
    // and the sheet's container query makes "position: fixed" relative to the sheet instead of the screen
    const outside = (e: MouseEvent) => {
      if (!$(e.target as HTMLElement).closest(".brs-sel, .brs-portal").length) closeAll();
    };
    const closeAll = () => {
      $("body > .brs-portal").each((i, portal) => {
        const pop = $(portal).children(".pop");
        const select = pop.data("brsSelect");
        if (select?.length && document.contains(select[0])) select.append(pop);
        select?.removeClass("open");
        $(portal).remove();
      });
      // listens only while a list is open
      document.removeEventListener("mousedown", outside, true);
    };
    this.recipeElement.find(".brs-sel-btn").on("click", e => {
      e.preventDefault();
      const select = $(e.currentTarget).closest(".brs-sel");
      const wasOpen = select.hasClass("open");
      closeAll();
      if (wasOpen || !this.editable) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const dark = this.recipeElement.find(".brs").hasClass("dark") ? " dark" : "";
      const portal = $(`<div class="beavers-crafting brs brs-portal${dark}"></div>`).appendTo(document.body);
      const pop = select.find(".pop").data("brsSelect", select).appendTo(portal);
      const below = window.innerHeight - rect.bottom;
      pop.css({left: rect.left, minWidth: rect.width, top: "", bottom: ""});
      if (below < 260 && rect.top > below) pop.css({bottom: window.innerHeight - rect.top + 3});
      else pop.css({top: rect.bottom + 3});
      select.addClass("open");
      pop.find(".brs-opt").show();
      pop.find(".brs-filter input").val("").trigger("focus");
      document.addEventListener("mousedown", outside, true);
    });
    this.recipeElement.find(".brs-filter input").on("input", e => {
      const text = ($(e.currentTarget).val() as string).toLowerCase();
      $(e.currentTarget).closest(".pop").find(".brs-opt").each((i, opt) => {
        $(opt).toggle($(opt).text().toLowerCase().includes(text));
      });
    });
    this.recipeElement.find(".brs-opt").on("click", async e => {
      e.preventDefault();
      const select = $(e.currentTarget).closest(".pop").data("brsSelect") as JQuery;
      const value = $(e.currentTarget).attr("data-value") as string;
      closeAll();
      if (!select) return;
      const input = select.find("input[type=hidden]");
      if (input.val() === value) return;
      input.val(value);
      const name = input.attr("name") as string;
      if (select.hasClass("test-type")) {
        // another check type: its data starts empty
        const check = foundry.utils.getProperty(this, name.replace(/\.type$/, "")) as CheckDef | undefined;
        if (check) {
          check.type = value;
          check.data = {};
        }
      } else if (select.hasClass("currency")) {
        this._setCurrency(name.replace(/\.ref$/, ""), value);
      } else {
        foundry.utils.setProperty(this, name, value);
      }
      await this.update();
    });
    this.recipeElement.off("scroll.brs").on("scroll.brs", closeAll);
    this.closeSelects = closeAll;
  }

  /** a money ingredient got another currency: name and image follow */
  _setCurrency(path: string, currencyId: string) {
    const currency = (beaversSystemInterface.configCurrencies || []).find(c => c.id === currencyId);
    const ing = foundry.utils.getProperty(this, path) as Ingredient | undefined;
    if (currency && ing) {
      ing.ref = currency.id;
      ing.name = currency.label;
      ing.img = currency.component?.img || ing.img;
    }
  }

  /** the slot and option a button stands for */
  _at(target: HTMLElement): { section: Section, slot: number, option: number } {
    const {type, group, key} = target.dataset;
    return {section: type as Section, slot: Number(group), option: Number(key)};
  }

  _toggleFlag(target: HTMLElement, flag: "isCrafted" | "noStack") {
    const {section, slot, option} = this._at(target);
    const ing = this.recipe[section][slot]?.options[option];
    if (!ing) return;
    const component = componentOf(ing);
    const flags = (component.flags ??= {});
    const ours = (flags[NS] ??= {});
    if (ours[flag]) delete ours[flag];
    else ours[flag] = true;
    void this.update();
  }

  handleMainEvents() {
    this.recipeElement.find(".trust-code").on("click", () => trustCode(this.item));
    this.recipeElement.find(".open-sheet").on("click", e => this._openSheet(e));
    if (!this.editable) return;
    // folder: shown as a path, the text field only while it is edited
    this.recipeElement.find(".brs-folder-show").on("click", e => {
      const folder = $(e.currentTarget).closest(".brs-folder").addClass("editing");
      folder.find(".brs-folder-in").trigger("focus").trigger("select");
    });
    this.recipeElement.find(".brs-folder-in")
      .on("blur", e => { $(e.currentTarget).closest(".brs-folder").removeClass("editing"); })
      .on("keydown", e => {
        if (e.key === "Escape") {
          $(e.currentTarget).val($(e.currentTarget).prop("defaultValue")).trigger("blur");
          e.preventDefault();
          e.stopPropagation();
        }
      });
    this.recipeElement.find(".macro-example").on("click", () => {
      this.recipe.code = CODE_EXAMPLE;
      void this.update();
    });
    this.recipeElement.find(".brs-craft:not(.brs-nostack)").on("click", e => {
      e.stopPropagation();
      this._toggleFlag(e.currentTarget, "isCrafted");
    });
    this.recipeElement.find(".brs-nostack").on("click", e => {
      e.stopPropagation();
      this._toggleFlag(e.currentTarget, "noStack");
    });
    this.recipeElement.find(".item-delete").on("click", e => {
      const {section, slot, option} = this._at(e.currentTarget);
      const s = this.recipe[section][slot];
      if (!s) return;
      s.options.splice(option, 1);
      if (s.options.length === 0) this.recipe[section].splice(slot, 1);
      void this.update();
    });
    this.recipeElement.find(".add-money").on("click", e => {
      const {type, group} = e.currentTarget.dataset;
      this._onAddMoney(type as Section, group ?? "");
    });
    this.recipeElement.find(".activation-add").on("click", e => {
      const type = e.currentTarget.dataset.activation as ActivationType;
      // added to "nothing set", the crafting window stays
      this.recipe.activation = [...activationsOf(this.recipe).filter(a => a !== type), type];
      void this.update();
    });
    this.recipeElement.find(".activation-delete").on("click", e => {
      const type = e.currentTarget.dataset.activation as ActivationType;
      this.recipe.activation = this.recipe.activation.filter(a => a !== type);
      if (this.recipe.activationOptions) delete this.recipe.activationOptions[type];
      void this.update();
    });
    this.recipeElement.find(".test-and").on("click", () => {
      const step = {hits: 1, options: [{type: "IncrementStep", data: {}}]};
      if (this.recipe.checks) this.recipe.checks.steps.push(step);
      else {
        this.recipe.checks = {fails: 1, steps: [step]};
        this.recipe.consumeOnFail = true;
      }
      void this.update();
    });
    this.recipeElement.find(".test-or").on("click", e => {
      this.recipe.checks?.steps[Number(e.currentTarget.dataset.step)]?.options.push({type: "IncrementStep", data: {}});
      void this.update();
    });
    this.recipeElement.find(".test-delete").on("click", e => {
      const steps = this.recipe.checks?.steps;
      const s = Number(e.currentTarget.dataset.step);
      const step = steps?.[s];
      if (!steps || !step) return;
      step.options.splice(Number(e.currentTarget.dataset.check), 1);
      if (step.options.length === 0) steps.splice(s, 1);
      void this.update();
    });
    this.recipeElement.find("input:not([type=hidden]):not(.brs-filter input), textarea, prose-mirror").on("change", e => {
      this._fromField(e.currentTarget);
      void this.update();
    });
    // highlight the drop target under the pointer
    this.recipeElement.find(".brs-target")
      .on("dragover", e => {
        const target = $(e.currentTarget);
        const zone = target.hasClass("brs-ent") ? target.find(".brs-ordrop") : target;
        this.recipeElement.find(".over").not(zone).removeClass("over");
        zone.addClass("over");
        e.stopPropagation();
      })
      .on("dragleave drop", e => {
        if (e.type === "drop" || !e.currentTarget.contains(e.relatedTarget as Node)) {
          $(e.currentTarget).find(".over").addBack(".over").removeClass("over");
        }
      });
  }

  _openSheet(e) {
    const uuid = $(e.currentTarget).data("uuid");
    if (uuid) {
      beaversSystemInterface.uuidToDocument(uuid).then(i => i?.sheet?.render(true));
    }
  }

  /** adds the ingredient to the slot (an alternative, "one of") or as a new slot */
  _add(section: Section, slot: string, ing: Ingredient) {
    const existing = slot === "" ? undefined : this.recipe[section][Number(slot)];
    if (existing) existing.options.push(ing);
    else this.recipe[section].push({id: newId(), options: [ing]});
    void this.update();
  }

  _onAddMoney(section: Section, slot: string) {
    const currencies = beaversSystemInterface.configCurrencies;
    if (!currencies || currencies.length === 0) return;
    // starts with the first currency, it can be changed in the line
    const currency = currencies[0];
    this._add(section, slot, {kind: "money", ref: currency.id, qty: 1, name: currency.label, img: currency.component?.img || COINS});
  }

  async _onDropMain(e) {
    const target = $(e.target).closest(".brs-target");
    if (!target.length) {
      return;
    }
    const section = target.data("type") as Section;
    //dropped on an entry: alternative of that entry, on the end zone: new entry
    const slot = target.data("group") === undefined ? "" : target.data("group") + "";
    const data = getDataFrom(e);
    if (!data) return;

    // Macros can be results
    if (section === "results" && data.type === "Macro" && data.uuid) {
      const macro: any = await fromUuid(data.uuid);
      if (macro) {
        this._add(section, slot, {kind: "macro", ref: data.uuid, qty: 1, name: macro.name || data.name || "Macro",
          img: macro.img || macro.icon || "icons/svg/dice-target.svg"});
      }
      return;
    }

    // an actor: a token of it must be next to me; in Cost a body (5.6.0): paying uses the token up, once
    if (data.type === "Actor") {
      if (section === "results") {
        ui.notifications?.warn(game["i18n"].localize("beaversCrafting.nearby.onlyRequired"));
        return;
      }
      const actor: any = await fromUuid(data.uuid);
      if (actor) {
        const component = {...actorComponent(actor)};
        this._add(section, slot, {kind: "actor", ref: actor.uuid, qty: 1, name: actor.name, img: actor.img,
          data: section === "costs" ? {component, once: {id: newId()}} : {component}});
      }
      return;
    }

    if (data.type === "Item" || (section === "results" && data.type === "RollTable")) {
      const entity: any = await fromUuid(data.uuid);
      if (!entity) return;
      const component: any = {...beaversSystemInterface.componentFromEntity(entity), quantity: 1};
      const base = {ref: data.uuid, qty: 1, name: entity.name, img: entity.img};
      if (Script.isScript(entity)) {
        // a Script is a requirement (needs check) or a cost (needs pay), never a result
        const script = new Script(entity);
        if (section === "results") {
          ui.notifications?.warn(game["i18n"].localize("beaversCrafting.script.notResult"));
        } else if (section === "requires" && !await script.hasCheck()) {
          ui.notifications?.warn(game["i18n"].localize("beaversCrafting.script.noCheckDrop"));
        } else if (section === "costs" && !await script.hasPay()) {
          ui.notifications?.warn(game["i18n"].localize("beaversCrafting.script.noPayDrop"));
        } else {
          this._add(section, slot, {...base, kind: "script", data: {component: {...component, type: Settings.SCRIPT_SUBTYPE}}});
        }
        return;
      }
      if (AnyOf.isAnyOf(entity)) {
        component.type = Settings.ANYOF_SUBTYPE;
        if (new AnyOf(entity).target === "actors") {
          // actors next to me: a requirement, or a body in Cost (5.6.0); its number is the distance
          if (section === "results") {
            ui.notifications?.warn(game["i18n"].localize("beaversCrafting.nearby.anyOfOnlyRequired"));
            return;
          }
          foundry.utils.setProperty(component, `flags.${NS}.anyOfTarget`, "actors");
          if (section === "costs") {
            this._add(section, slot, {...base, kind: "anyOf", data: {component, once: {id: newId()}}});
            return;
          }
        }
        this._add(section, slot, {...base, kind: "anyOf", data: {component}});
        return;
      }
      if (data.type === "RollTable") {
        this._add(section, slot, {...base, kind: "table", data: {component: {...component, type: "RollTable"}}});
        return;
      }
      this._add(section, slot, {...base, kind: "item", data: {component: {...component, type: "Item"}}});
    }
  }
}
