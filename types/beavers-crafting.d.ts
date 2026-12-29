/**
 * Beaver's Crafting 5.0: types for recipe code, crafting hooks and Foundry hooks (FEATURES #33).
 *
 * It ships in the module folder (modules/beavers-crafting/types/). In an editor (VS Code and others) copy it next to
 * a file with your recipe code and put at its top:
 *   /// <reference path="./beavers-crafting.d.ts" />
 * and write the code as one object:
 *   ({ chosen(ing, section, preview) {}, start() {}, check(info) {}, finish(success) {} })
 * The code sees `ctx` (this API) and `actor` (the crafting actor).
 */

declare namespace BeaversCrafting {
  type Section = "requires" | "costs" | "results";
  type Status = "running" | "succeeded" | "failed";

  /** one thing a recipe needs, uses or gives */
  interface Ingredient {
    /** "item" | "money" | "script" | "actor" | "anyOf" | "table" | "macro", or a kind another module registered */
    kind: string;
    /** uuid of the item / actor / table, the currency id for money */
    ref: string;
    qty: number;
    name: string;
    img: string;
    /** a cost that is used up even when the crafting fails */
    keepOnFail?: boolean;
    /** a result that is given even when the crafting fails */
    giveOnFail?: boolean;
    /**
     * what the kind needs besides ref; data.actor: the actor it is taken from / given to (default: the crafter);
     * data.once (5.6.0): a body in Cost, { id, shared?, perCrafter? }; data.token: the uuid of its token document
     */
    data?: Record<string, any>;
  }

  interface CheckDef {
    /** the test class of Beaver's System Interface, e.g. "SkillTest" */
    type: string;
    data: Record<string, any>;
  }

  interface CheckPlan {
    steps: { hits: number; options: CheckDef[] }[];
    fails: number;
    failsInARow?: boolean;
  }

  interface Recipe {
    version: 5;
    name: string;
    img: string;
    kind: "recipe" | "blueprint";
    folder?: string;
    instruction?: string;
    activation: string[];
    /** ids of modules that must be active: otherwise the recipe is not listed and can not be crafted */
    modules?: string[];
    time?: "instantly" | "interaction";
    requires: { id: string; options: Ingredient[] }[];
    costs: { id: string; options: Ingredient[] }[];
    results: { id: string; options: Ingredient[] }[];
    checks?: CheckPlan;
    consumeOnFail: boolean;
    /** 5.7.0: "shared": the results go into the shared inventory (when there is one), else to the crafter */
    resultsTo?: "shared";
    code?: string;
  }

  /** what to find an ingredient by: the object, its name or a test */
  type Match = Ingredient | string | ((ing: Ingredient) => boolean);

  interface IngredientList {
    /** before the start: the planned ingredients (change qty in place); after: the ledger entries */
    list(): Ingredient[];
    find(match: Match): Ingredient | undefined;
    add(ing: Partial<Ingredient> & { name: string }): Ingredient;
    /** removes what is not done yet; false when nothing was removed */
    remove(match: Match): boolean;
    /** money: an ingredient of kind money in this list */
    money(currency: string, qty: number): Ingredient;
  }

  interface CostList extends IngredientList {
    /** used up even when the crafting fails */
    keepOnFail(match: Match): void;
  }

  interface ResultList extends IngredientList {
    /** given even when the crafting fails */
    giveOnFail(match: Match): void;
    /** 5.7.0: the results go to this actor (uuid), e.g. ctx.results.to(ctx.shared); undefined: the crafter */
    to(actor: string | undefined): void;
  }

  /** 5.7.0: what crafting did with a shared inventory */
  interface SharedMove {
    /** take: a cost paid from it; untake: given back (failed); give: a result put in; ungive: taken back */
    op: "take" | "untake" | "give" | "ungive";
    actor: Actor;
    crafter?: Actor;
    recipe?: string;
    entries?: Entry[];
    /** per currency, positive */
    money?: Record<string, number>;
  }

  /**
   * 5.7.0: a shared inventory of another module (Beaver's Party Stash), registered with
   *   Hooks.once("beavers-crafting.ready", api => api.registerInventory({...}))
   */
  interface SharedInventoryDefinition {
    /** the module id */
    id: string;
    /** its name in the setting "Shared inventory" */
    label: string;
    /** its actor; with a crafter: the one this crafter uses (undefined: none for them) */
    actor(crafter?: Actor): Actor | undefined;
    /** the items it offers as costs; default: all items of the actor (containers included) */
    items?(): Item[];
    /** its coins per currency; default: the system's currency of the actor */
    coins?(): Record<string, number>;
    /** adds money (negative pays), never exchanged; default: the system's currency of the actor */
    addMoney?(money: Record<string, number>, move: SharedMove): Promise<void>;
    /** after every change crafting made to it (also after addMoney) */
    moved?(move: SharedMove): void | Promise<void>;
  }

  interface Crafting {
    version: 5;
    id: string;
    recipe: Recipe;
    recipeUuid?: string;
    crafter: string;
    target?: string;
    status: Status;
    failure?: { reason: "check" | "code" | "apply" | "untrusted"; message: string };
    checks: { hits: number; fails: number; log: { type: string; success: number; fail: number; margin?: number }[] };
    notes?: string[];
    data: Record<string, any>;
  }

  /** one line of a crafting's ledger: an ingredient taken from / given to an actor */
  interface Entry {
    id: string;
    kind: string;
    ref: string;
    qty: number;
    name: string;
    img: string;
    data?: Record<string, any>;
    /** uuid of the actor it is taken from / given to */
    actor: string;
    /** take: a cost; give: a result */
    op: "take" | "give";
    state: "open" | "done" | "reverted";
    /** what apply returned for this entry, to undo it */
    undo?: any;
  }

  /**
   * A row of the setting "Crafting hooks" that a module ships, added with
   *   Hooks.once("beavers-crafting.ready", api => api.addBuiltinHook({...}))
   * The GM can switch it off, edit or reset it. The same name again replaces the row.
   */
  interface CraftingHookRow {
    /** the id of the row, keep it stable */
    name: string;
    /** start, chosen, checkResult, check, finish, processed, preLearn, forget */
    hook: string;
    active: boolean;
    /** body of an async function; it gets the arguments of its hook by name */
    code: string;
    description: string;
    /** raise it to replace the GM's stored copy on update */
    version?: number;
    /** your module id, shown on the cube */
    module?: string;
  }

  /**
   * An ingredient kind of another module (FEATURES #41), registered with
   *   Hooks.once("beavers-crafting.ready", api => api.registerKind({ id: "my-module.imbue", ... }))
   * Ingredients with `kind: id` then work in recipes and in code (ctx.results.add) like the built-in kinds. Every
   * function is optional and runs on the client of the crafter. A recipe with a kind nobody registered (its module is
   * not active) is refused. The built-in kinds (item, money, script, actor, anyOf, table, macro) can not be replaced.
   */
  interface KindDefinition {
    /** letters, digits, - _ . ; prefix it with your module id */
    id: string;
    /**
     * turns the ingredient into concrete ones (a choice among candidates) or names a problem; preview: no dice, no
     * dialogs. context (5.3.0): what the plan resolved before this ingredient (requires, then costs, then results), so
     * the candidates can depend on an earlier pick
     */
    resolve?(ing: Ingredient, actor: string, preview: boolean, section?: Section, context?: { requires: Ingredient[]; costs: Ingredient[]; results: Ingredient[] }): Promise<
      { ingredients: Ingredient[] } | { candidates: Ingredient[] } | { problem: string }
    >;
    /** requirements and costs: is it there? one line per ingredient, in their order; actor: uuid */
    evaluate?(ings: Ingredient[], actor: string, crafting?: Crafting): Promise<{ ok: boolean | "soft"; have?: number; reason?: string }[]>;
    /** carries the entries out (all of this kind, one actor, one op); returns one undo value per entry (stored, keep it plain data) */
    apply?(entries: Entry[], crafting: Crafting): Promise<any[]>;
    /** undoes entries that were carried out, with their entry.undo (the crafting failed later) */
    revert?(entries: Entry[], crafting: Crafting): Promise<void>;
    /**
     * 5.3.0: the crafting window draws the candidates of an open choice of this kind (what resolve returned as
     * candidates) with this HTML instead of the plain list; a click on an element with data-candidate="n" chooses
     * candidate n. context.actor: uuid of the actor whose things are chosen; context.chosen: the candidate chosen before
     */
    view?(candidates: Ingredient[], context: { section: Section; actor: string; chosen?: number }): string | Promise<string>;
  }

  /** the one API of recipe code, crafting hooks and Foundry hooks */
  interface Ctx {
    /** uuid of the crafting actor */
    readonly crafter: string;
    /** the crafting actor */
    readonly actor: Actor;
    /** uuid of the target (the first actor matched in the requirements), can be set */
    target?: string;
    readonly targetActor?: Actor;
    /** 5.7.0: the shared inventory of the crafter (a party stash or a party actor); undefined: none */
    readonly shared?: string;
    readonly sharedActor?: Actor;
    /** the recipe item the code comes from */
    readonly recipeUuid?: string;
    readonly recipe: Recipe;
    /** the crafting window shows what would happen: nothing is rolled, asked or changed */
    readonly preview: boolean;
    /** undefined before the start */
    readonly crafting?: Crafting;
    readonly status?: Status;
    /** the checks; change them before the start */
    checks?: CheckPlan;
    readonly requires: IngredientList;
    readonly costs: CostList;
    readonly results: ResultList;
    /** stored with the crafting: what code decides (the code itself always comes from the recipe item) */
    readonly data: Record<string, any>;
    /** the crafting fails with this reason (no error is logged) */
    fail(reason: string): never;
    /** a line for the chat card */
    note(text: string): void;
    /** the crafting waits for this; for listeners of Foundry hooks (call it in the listener, before an await) */
    waitFor(promise: unknown): void;
  }

  interface CheckInfo {
    check: CheckDef;
    /** change it to change what counts */
    result: { success: number; fail: number; margin?: number };
    /** before this check */
    progress: { hits: number; fails: number };
  }

  /** the recipe code: one object, every moment optional */
  interface RecipeCode {
    /** once per requirement, cost and result after the choices (also in the crafting window: preview) */
    chosen?(ing: Ingredient, section: Section, preview: boolean): void | Promise<void>;
    /** before anything is taken */
    start?(): void | Promise<void>;
    /** after a check was rolled, before it counts */
    check?(info: CheckInfo): void | Promise<void>;
    /** before the results are given (success) or the costs are refunded */
    finish?(success: boolean): void | Promise<void>;
  }
}

/** in recipe code */
declare const ctx: BeaversCrafting.Ctx;
declare const actor: Actor;

/**
 * Foundry hooks with ctx (Hooks.on):
 *   "beavers-crafting.chosen"  (ctx, ingredient, section, preview)
 *   "beavers-crafting.check"   (ctx, info: CheckInfo)
 *   "beavers-crafting.finish"  (ctx, success)
 *   "beavers-crafting.start"   (recipe (4.x shape), actor, waitFor, ctx)
 *   "beavers-crafting.checkResult" (context) with context.ctx
 *   "beavers-crafting.processed"   (data) with data.ctx and data.crafting
 */
