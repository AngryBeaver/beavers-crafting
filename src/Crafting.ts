import { Recipe } from "./Recipe.js";
import { Settings } from "./Settings.js";
import { RecipeCompendium } from "./apps/RecipeCompendium.js";
import { RecipeKnowledge } from "./RecipeKnowledge.js";
import { ComponentResult, ComponentResults, Result } from "./Result.js";
import { TestHandler } from "./TestHandler.js";
import { Container } from "./Container.js";
import { Script } from "./Script.js";
import { dnd5eCopyContent, getActorContentPool } from "./ContainerHandler.js";
import { bringToFront, enrichHTML, markReplaced, renderTemplate } from "./helpers/Compat.js";
import { chatCardView } from "./apps/ChatCard.js";
import { trustDerivedCode, trustStoredCode, UntrustedCodeError } from "./helpers/UserCode.js";

export class Crafting implements CraftingData {
  uuid: string;
  name: string;
  img: string;
  startAt: number;
  lastAt: number;
  endAt: number;
  isFinished?: boolean;
  result: Result;
  recipe: Recipe;
  actor;
  restore: any[];
  /** see CraftingData.recipeUuid */
  recipeUuid?: string;
  /** false for a blueprint the actor has not learned; a crafting restored from the actor was allowed when it started */
  mayCraft = true;

  constructor(craftingData: CraftingData, actor) {
    this.uuid = craftingData.uuid || actor.uuid + ".Crafting." + foundry.utils.randomID();
    this.startAt = craftingData.startAt;
    this.endAt = craftingData.endAt;
    this.lastAt = craftingData.lastAt || craftingData.startAt;
    this.isFinished = craftingData.isFinished;
    this.name = craftingData.name;
    this.img = craftingData.img;
    this.recipe = new Recipe("invalid", "invalid", craftingData.name, craftingData.img, craftingData.recipe);
    this.recipeUuid = craftingData.recipeUuid;
    // craftings from before 4.21.3 do not know their recipe: the one of that name, on the actor or in the world
    this.recipe.codeSource = craftingData.recipeUuid ?? Crafting._recipeByName(actor, craftingData.name);
    // a stored crafting may carry a macro its recipe macro wrote (see trustStoredCode)
    if (craftingData.uuid) trustStoredCode(this.recipe.codeSource, this.recipe.macro, actor);
    this.result = new Result(craftingData.result, actor);
    this.restore = craftingData.restore || [];
    this.actor = actor;
  }

  static _recipeByName(actor, name: string): string | undefined {
    const own = actor?.items?.find?.((i) => Recipe.isRecipe(i) && i.name === name);
    return (own ?? game["items"]?.find((i) => Recipe.isRecipe(i) && i.name === name))?.uuid;
  }

  serialize(): CraftingData {
    return {
      uuid: this.uuid,
      name: this.name,
      img: this.img,
      startAt: this.startAt,
      lastAt: this.lastAt,
      endAt: this.endAt,
      result: this.result.serialize(),
      recipe: this.recipe.serialize(),
      isFinished: this.isFinished,
      restore: this.restore,
      recipeUuid: this.recipeUuid,
    };
  }

  static fromActorRecipe(actor, recipe: Recipe) {
    const craftingData = {
      name: recipe.name,
      img: recipe.img,
      startAt: game["time"].worldTime,
      lastAt: game["time"].worldTime,
      endAt: 0,
      result: Result.from(recipe, actor),
      recipe: recipe,
      restore: [],
      recipeUuid: recipe.codeSource,
    };
    const crafting = new Crafting(craftingData, actor);
    // decided here: the crafting keeps a copy of the recipe data, not the recipe document it came from
    crafting.mayCraft = RecipeKnowledge.mayCraft(actor, recipe);
    return crafting;
  }

  /** actor: the actor document, its uuid (needed for an unlinked token) or the id of a world actor */
  static async fromRecipe(actor, recipe: Recipe) {
    return Crafting.fromActorRecipe(await Crafting._resolveActor(actor), recipe);
  }

  static async _resolveActor(actor) {
    if (typeof actor !== "string") return actor;
    return fromUuid(actor.includes(".") ? actor : "Actor." + actor);
  }

  static fromOwned(item): Crafting {
    return Crafting.fromActorRecipe(item.parent, Recipe.fromItem(item));
  }

  /** actor: see fromRecipe */
  static async from(actor, uuid: string): Promise<Crafting> {
    const item = await fromUuid(uuid);
    return Crafting.fromRecipe(actor, Recipe.fromItem(item));
  }

  get nextTest(): string {
    if (this.recipe.beaversTests) {
      const testHandler = new TestHandler(this.recipe.beaversTests, this.result, this.actor);
      return testHandler.nextTest();
    }
    return "progress";
  }

  /**
   * recipe macros ("…Chosen", hook "start"), then what the actor has is checked; nothing is paid yet.
   * The choices (one of, AnyOf) must be made before, see evaluatePossibilities.
   */
  async prepareCrafting() {
    await this.executeChosenMacros();
    // listeners that change the recipe asynchronously (load an item, ask a dialog) pass their promise to waitFor
    const waiting: Promise<unknown>[] = [];
    const waitFor = (promise: unknown) => {
      waiting.push(Promise.resolve(promise).catch((e) => console.error("Beavers Crafting | start hook:", e)));
    };
    const before = this.recipe.macro;
    Hooks.call(Settings.NAMESPACE + ".start", this.recipe, this.actor, waitFor);
    while (waiting.length) await Promise.all(waiting.splice(0));
    // start hooks are module code: a macro they set is trusted
    trustDerivedCode(this.recipe.codeSource, before, this.recipe.macro);
    await this.validate();
  }

  /**
   * checks the requirements and the costs (items, money, Scripts) against the actor; nothing is paid.
   * isCheckedInput: the costs to check, e.g. the preview leaves out AnyOf that are not chosen yet
   */
  async validate(isCheckedInput: (component: Component) => boolean = () => true) {
    await this.result.checkCurrency();
    RecipeCompendium.validateRecipeToItemList(RecipeCompendium._filterData(this.recipe.input, isCheckedInput), this.result);
    await RecipeCompendium.validateScriptCosts(this.recipe, this.result);
    await RecipeCompendium.validateRequired(this.recipe, this.result);
  }

  /**
   * pays the costs and records the crafting on the actor, see prepareCrafting.
   * The recipe macro runs before anything is paid: when it fails, nothing is taken.
   */
  async startCrafting() {
    await this.addOutput();
    await this.executeMacro();
    await this.payCurrency();
    await this.processInput();
    await this._addToActor();
    return this.result;
  }

  async continueCrafting() {
    const moreChecks = await this.checkTests();
    if (moreChecks === false) {
      await this.endCrafting();
    }
  }

  async endCrafting() {
    // macro "finish": before the results are given, so it can still change them
    this._macroError(await this.recipe.runMacro("finish", this.result, this.actor, !this.result.hasError()));
    if (!this.result.hasError()) {
      await this.executeOutputMacros();
    }
    await this.processAll();
    this.end();
    await this._sendToChat();
    await this._addToActor();
    return this.result;
  }

  async craft() {
    const names = { actor: this.actor.name, recipe: this.recipe.name };
    if (!this.mayCraft) {
      return this._refuse(game["i18n"].format("beaversCrafting.knowledge.notKnown", names));
    }
    if (!await this.evaluatePossibilities()) {
      return this._refuse(); // evaluatePossibilities has told why
    }
    await this.prepareCrafting();
    const missing = this.result.missingNames();
    if (missing.length > 0) {
      return this._refuse(game["i18n"].format("beaversCrafting.crafting-app.notEnough", { ...names, items: missing.join(", ") }));
    }
    await this.startCrafting();
    if (this.result._hasException) {
      // the recipe macro failed: nothing was paid, no check is rolled, the crafting ends as failed
      await this.endCrafting();
      return this.result;
    }
    const timeToCraft = this.recipe.effectiveTimeToCraft;
    if (timeToCraft === "instantly") {
      let moreChecks = await this.checkTests();
      while (moreChecks === true) {
        moreChecks = await this.checkTests();
      }
      if (moreChecks === "waiting") {
        // a choice was closed: the crafting waits in the Crafting tab like one by interaction
        await this._showCraftingTab();
      } else {
        await this.endCrafting();
      }
    }
    if (timeToCraft === "interaction") {
      if (this.result.hasError()) {
        await this.endCrafting();
      }
      await this._showCraftingTab();
    }
    return this.result;
  }

  private async _showCraftingTab() {
    this.actor.sheet.activeTab = Settings.ACTOR_TAB_ID;
    await this.actor.sheet.render(true);
    bringToFront(this.actor.sheet);
  }

  /** the crafting does not start: nothing is paid, nothing is recorded on the actor */
  private _refuse(warning?: string): Result {
    if (warning) {
      ui.notifications?.warn(warning);
    }
    this.result._hasException = true;
    return this.result;
  }

  /**
   * rolls the next check. true: there are further checks; false: none left;
   * "waiting": the choice of the check was closed, nothing was rolled, the next try asks again.
   */
  async checkTests(): Promise<boolean | "waiting"> {
    if (this.recipe.beaversTests) {
      const testHandler = new TestHandler(this.recipe.beaversTests, this.result, this.actor);
      if (testHandler.hasAdditionalTests()) {
        if (!await testHandler.test(this)) {
          return "waiting";
        }
        this.lastAt = game["time"].worldTime;
        await this._addToActor();
      }
      return testHandler.hasAdditionalTests();
    }
    return false;
  }

  /**
   * makes the open choices: "one of" and AnyOf (from the actor's items; results from the world's items)
   * @returns false when an AnyOf can not be resolved
   */
  async evaluatePossibilities(): Promise<boolean> {
    const pool = getActorContentPool(this.actor);
    return await RecipeCompendium.evaluateOptions("required", this.recipe, pool, this.actor)
      && await RecipeCompendium.evaluateOptions("input", this.recipe, pool)
      && await RecipeCompendium.evaluateOptions("output", this.recipe, game["items"].contents);
  }

  async payCurrency() {
    // a failed recipe macro ends the crafting without processing anything, so nothing may be paid
    if (this.result._hasException) return;
    await this.result.payCurrency();
  }

  async addOutput() {
    const components = await this._getResultComponents(this.result);
    for (const component of components) {
      this.result.updateComponent("produced", component);
    }
  }

  async executeMacro() {
    this._macroError(await this.recipe.executeMacro(this.recipe, this.result, this.actor));
  }

  /** an error in the recipe macro stops the crafting: it counts as failed */
  _macroError(macroResult: MacroResult<Result>) {
    if (macroResult.error !== undefined) {
      // code that is not trusted was announced already, see helpers/UserCode.ts
      if (!(macroResult.error instanceof UntrustedCodeError)) {
        ui.notifications?.error("Beavers Crafting | recipe Error see logs");
        console.error("Beavers Crafting | recipe Error:", macroResult.error);
      }
      this.result._hasException = true;
    }
  }

  /**
   * macro "requiredChosen" / "inputChosen" / "resultChosen": once per requirement, per cost and per result, after the
   * choices are made and before anything is checked or paid, so quantities and prices can still be changed.
   * Requirements come first: what was chosen there (e.g. a spell) can decide the cost.
   */
  async executeChosenMacros() {
    const error = await Crafting.runChosenMacros(this.recipe, this.result, this.actor, false);
    if (error) {
      this._macroError({value: this.result, error});
      return;
    }
    // the cost currency was copied into the result when the crafting was created
    if (this.recipe.currency) {
      this.result.setRecipeCurrency(this.recipe.currency);
    }
  }

  /**
   * preview (crafting window): only entries that are decided are passed, open choices are skipped.
   * @returns the error of the first failing handler
   */
  static async runChosenMacros(recipe: Recipe, result: Result, actor, preview: boolean): Promise<any> {
    for (const [type, phase] of [["required", "requiredChosen"], ["input", "inputChosen"], ["output", "resultChosen"]] as const) {
      for (const group of Object.values(recipe[type] || {})) {
        const components = Object.values(group as { [key: string]: Component });
        if (preview && (components.length !== 1 || components[0].type === Settings.ANYOF_SUBTYPE)) {
          continue;
        }
        for (const component of components) {
          const macroResult = await recipe.runMacro(phase, result, actor, component, preview);
          if (macroResult.error !== undefined) {
            return macroResult.error;
          }
        }
      }
    }
    return undefined;
  }

  async executeOutputMacros() {
    const macroComponents = RecipeCompendium._filterData(this.recipe.output, c => c.type === "Macro");
    for (const component of macroComponents) {
      try {
        // Prefer UUID-based macros
        const doc = component.uuid ? await beaversSystemInterface.uuidToDocument(component.uuid) : undefined;
        // @ts-ignore
        if (doc?.execute instanceof Function) {
          const quantity = Math.max(1, Number(component.quantity) || 1);
          for (let i = 0; i < quantity; i++) {
            await doc.execute({ actor: this.actor, recipeData: this.recipe, result: this.result });
          }
          continue;
        }
      } catch (e) {
        ui.notifications?.error("Beavers Crafting | macro Error see logs");
        console.error("Beavers Crafting | macro Error:", e);
        this.result._hasException = true;
        return;
      }
    }
  }

  async processInput() {
    if (this.result._hasException) return;
    this.actor = await fromUuid(this.actor.uuid); //refresh Actor
    const { required, consumed } = this.result._components;
    const { items, money } = this._changesOf(required, consumed);
    try {
      const itemChange = await this._addComponentsToActor(items);
      this.restore.push(...itemChange.delete);
      await this._processMoney(money);
      await this._processScripts(consumed);
    } catch (e) {
      ui.notifications?.error(e.message);
      this.result._hasException = true;
      return;
    }
    this.actor = await fromUuid(this.actor.uuid);
    const hasError = this.result.hasError();
    for (const componentResult of [...required._data, ...consumed._data]) {
      if (componentResult.shouldBeProcessed(hasError)) {
        componentResult.setProcessed(true);
      }
    }
  }

  /** what processing changes on the actor: items (also returned ones) and money, apart */
  private _changesOf(...componentResults: ComponentResults[]): { items: Component[], money: Component[] } {
    const changes = componentResults.flatMap(crs => this._processComponentResult(crs));
    const isMoney = (c: Component) => c.flags?.[Settings.NAMESPACE]?.subtype === "money";
    return { items: changes.filter(c => !isMoney(c)), money: changes.filter(isMoney) };
  }


  private async _processMoney(moneyList: Component[]) {
    if (moneyList.length > 0) {
      const currencies: Currencies = {};
      moneyList.forEach(c => {
        currencies[c.id] = (currencies[c.id] || 0) + c.quantity;
      });
      // @ts-ignore
      await beaversSystemInterface.actorCurrenciesAdd(this.actor, currencies, Settings.get(Settings.CURRENCY_EXCHANGE));
    }
  }


  /**
   * Scripts in the cost: pay() when the other costs are paid, refund() when a failed crafting returns them.
   * Same rules as the items, but they are run instead of changing items. An error stops the processing.
   */
  private async _processScripts(componentResults: ComponentResults) {
    const hasError = this.result.hasError();
    for (const componentResult of componentResults._data) {
      if (componentResult.component.type !== Settings.SCRIPT_SUBTYPE) continue;
      const shouldBeProcessed = componentResult.shouldBeProcessed(hasError);
      let handler: "pay" | "refund" | undefined;
      if (shouldBeProcessed && !componentResult.isProcessed && !componentResult.hasError()) {
        handler = "pay";
      } else if (!shouldBeProcessed && componentResult.isProcessed && componentResult.userInteraction === "onSuccess" && hasError) {
        handler = "refund";
      }
      if (!handler) continue;
      const entity = await beaversSystemInterface.uuidToDocument(componentResult.component.uuid).catch(() => undefined);
      if (!entity || !Script.isScript(entity)) {
        throw new Error(game["i18n"].format("beaversCrafting.script.missing", {name: componentResult.component.name}));
      }
      await new Script(entity).run(handler, this.actor, this.recipe, Math.abs(componentResult.component.quantity) || 1);
    }
  }

  private _processComponentResult(componentResults: ComponentResults): Component[] {
    const componentList: Component[] = [];
    const hasError = this.result.hasError();
    for (const componentResult of componentResults._data) {
      // Scripts change no items: _processScripts
      if (componentResult.component.type === Settings.SCRIPT_SUBTYPE) continue;
      let component = beaversSystemInterface.componentCreate(componentResult.component);
      if (componentResult.shouldBeProcessed(hasError)) {
        if (!componentResult.isProcessed) {
          componentList.push(component);
        }
      } else if (componentResult.isProcessed && componentResult.userInteraction === "onSuccess" && hasError) {
        component.quantity = component.quantity * -1;
        if (component.flags?.[Settings.NAMESPACE]?.subtype !== "money") {
          this.restore.forEach(r => {
            if (component.isSame(r)) {
              component = beaversSystemInterface.componentCreate(r);
              component.quantity = componentResult.component.quantity * -1;
            }
          });
        }
        componentList.push(component);
      }
    }
    return componentList;
  }

  async processAll() {
    if (this.result._hasException) return;
    this.actor = await fromUuid(this.actor.uuid); //refresh Actor
    const { required, consumed, produced } = this.result._components;
    const { items, money } = this._changesOf(required, consumed, produced);
    const hasError = this.result.hasError();
    if (hasError && !this.recipe.beaversTests?.consume) {
      await this.result.revertPayedCurrency();
    }
    try {
      const itemChange = await this._addComponentsToActor(items);
      await this._processMoney(money);
      await this._processScripts(consumed);
      if (!hasError) {
        await this.actor.update(this.result._actorUpdate);
      }
      for (const componentResult of [...required._data, ...consumed._data, ...produced._data]) {
        componentResult.setProcessed(componentResult.shouldBeProcessed(hasError));
      }
      Hooks.call(Settings.NAMESPACE + ".processed", {
        recipe: this.recipe,
        result: this.result,
        processed: itemChange,
      });
    } catch (e) {
      ui.notifications?.error(e.message);
      this.result._hasException = true;
      return;
    }
  }

  async _addComponentsToActor(componentList: Component[]): Promise<ItemChange> {
    //container should not stack
    for (const component of componentList) {
      const item = await component.getEntity();
      if (Container.isContainer(item)) {
        component.name = "container" + foundry.utils.randomID();
      }
    }
    const itemChange = await beaversSystemInterface.actorComponentListAdd(this.actor, componentList);
    await dnd5eCopyContent(componentList, itemChange);
    return itemChange;
  }

  get chatData(): ChatData {
    return this.getChatData();
  }

  getChatData(): ChatData {
    const components: {
      required: ComponentChatData[],
      consumed: ComponentChatData[],
      produced: ComponentChatData[]
    } = {
      required: [],
      consumed: [],
      produced: [],
    };
    const componentStatus = (hasError: boolean, isProcessed: boolean) =>
      hasError ? "error" : !isProcessed ? "undefined" : this.isFinished ? "success" : "locked";
    const chatComponent = (componentResult: ComponentResult, type: ComponentType): ComponentChatData => ({
      component: componentResult.component,
      status: componentStatus(componentResult.hasError(), componentResult.isProcessed),
      type,
      isProcessed: componentResult.isProcessed,
    });
    const { required, consumed, produced } = this.result._components;
    components.required.push(...required._data.map(cr => chatComponent(cr, "required")));
    const currencyResult = this.result._currencyResult;
    if (currencyResult) {
      components.consumed.push({
        component: getCurrencyComponent(currencyResult.name, currencyResult.value * -1),
        status: componentStatus(currencyResult.hasError, currencyResult.isConsumed),
        type: "consumed",
        isProcessed: currencyResult.isConsumed,
      });
    }
    components.consumed.push(...consumed._data.map(cr => chatComponent(cr, "consumed")));
    const hasError = this.result.hasError();
    components.produced.push(...produced._data
      .filter(cr => cr.shouldBeProcessed(hasError))
      .map(cr => chatComponent(cr, "produced")));
    Object.values(this.result._chatAddition)
      .filter(s => s.component.type !== "Currency")//legacy
      .forEach(c => {
        components[c.type].push(c);
      });


    const tests = { maxHits: 1, maxFails: 1, hits: 0, fails: 0, hitPer: 0, failPer: 0 };
    if (this.recipe.beaversTests) {
      TestHandler.initialize(this.result, this.recipe.beaversTests);
      tests.maxHits = this.result._tests.maxHits;
      tests.maxFails = this.result._tests.maxFails;
      tests.hits = this.result._tests.hits;
      tests.fails = this.result._tests.fails;
      if (tests.maxFails > 0) {
        tests.failPer = Math.round(tests.fails * 100 / tests.maxFails);
      }
      if (tests.maxHits > 0) {
        tests.hitPer = Math.round(tests.hits * 100 / tests.maxHits);
      }
    }

    let status = "active";
    if (this.result.hasError()) {
      status = "error";
      tests.failPer = 100;
    } else if (this.endAt > 0 || this.isFinished) {
      status = "success";
      tests.hitPer = 100;
    }
    return {
      name: this.recipe.name,
      img: this.recipe.img,
      status: status,
      beaversTests: tests,
      components: components,
    };

  }

  async _sendToChat() {
    let content = await renderTemplate(`modules/${Settings.NAMESPACE}/templates/crafting-chat.hbs`,
      {
        card: chatCardView(this.getChatData(), !!this.recipe.beaversTests),
      });
    content = await enrichHTML(content);
    await ChatMessage.create({
      content: content,
      speaker: { actor: this.actor.id },
    });
  }

  async _addToActor() {
    const uuid = this.uuid.replace(/\./g, "-");
    //replace instead of merge so removed parts do not survive
    const crafting = markReplaced({}, uuid, this.serialize());
    await this.actor.update({ flags: { [Settings.NAMESPACE]: { crafting: crafting } } });
  }

  async _getResultComponents(result: Result): Promise<ComponentData[]> {
    const resultComponents = RecipeCompendium._filterData(this.recipe.output, c => c.type === "Item" || c.type === "item");
    const tables = RecipeCompendium._filterData(this.recipe.output, c => c.type === "RollTable");
    for (const component of tables) {
      resultComponents.push(...await this._rollTableToComponents(component, result));
    }
    return resultComponents;
  }

  async _rollTableToComponents(component: Component, result: Result) {
    const table = await beaversSystemInterface.uuidToDocument(component.uuid);
    let components: Component[] = [];
    if (!table) {
      ui.notifications?.error(game["i18n"].localize(`beaversCrafting.crafting-app.errors.tableNotFound`) + component.name);
      result._hasException = true;
      return [];
    }
    for (let x = 0; x < component.quantity; x++) {
      const object = await table.roll();
      for (const r of object.results) {
        //v13+ stores the uuid directly, documentCollection and documentId are removed in v15
        let uuid = r.documentUuid;
        if (uuid === undefined) {
          uuid = r.documentCollection + "." + r.documentId;
          if (r.documentCollection !== "Item") {
            const parts = r.documentCollection.split(".");
            if (parts.length < 2) {
              uuid = null;
            } else {
              uuid = "Compendium." + uuid;
            }
          }
        }
        if (!uuid) {
          ui.notifications?.error(game["i18n"].localize(`beaversCrafting.crafting-app.errors.tableNotValid`) + r.name);
          result._hasException = true;
          return [];
        }
        const item = await beaversSystemInterface.uuidToDocument(uuid);
        if (!item) {
          ui.notifications?.error(game["i18n"].localize(`beaversCrafting.crafting-app.errors.tableItemNotFound`) + r.name);
          result._hasException = true;
          return [];
        }
        components.push(beaversSystemInterface.componentFromEntity(item));
      }
    }
    return components;
  }

  end() {
    this.isFinished = true;
    this.restore = [];
    this.endAt = game["time"].worldTime;
  }
}

export function getCurrencyComponent(id: string, quantity: number): Component {
  const configCurrency = beaversSystemInterface.configCurrencies.find(c => c.id === id);
  const component = configCurrency?.component ? configCurrency.component : beaversSystemInterface.componentCreate(
    {
      type: "Currency",
      name: configCurrency?.label,
      img: "icons/commodities/currency/coins-assorted-mix-copper-silver-gold.webp",
    });
  component.quantity = quantity;
  return component;
}