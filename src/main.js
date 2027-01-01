import { api, v5 } from './foundry/api.js';
import { initShared } from "./foundry/shared.js";
import { CraftingFacade } from './foundry/facade.js';
import {CraftingApp} from './apps/CraftingApp.js';
import {registerRecipeItemSheet} from "./apps/RecipeItemSheet.js";
import { rerenderItemDirectory, Settings} from './Settings.js';
import {RecipeCompendium} from "./apps/RecipeCompendium.js";
import {Recipe} from "./Recipe.js";
import {ActorSheetTab} from "./apps/ActorSheetTab.js";
import {Container} from "./Container.js";
import {ActorSheetCraftedInventory} from "./apps/ActorSheetCraftedInventory.js";
import {ActorSheetContainer} from "./apps/ActorSheetContainer.js";
import {CraftedItemSheet} from "./apps/CraftedItemSheet.js";
import "./compatibility/tidy5e.js";
import {initDnd5e, dnd5eCreateItemDialog} from "./compatibility/dnd5e.js";
import { hookChatLog } from "./apps/ChatLog.js";
import { copyContents, runCleanup } from "./ContainerHandler.js";
import { getTemplate, markDeleted } from "./helpers/Compat.js";
import { RecipeKnowledge } from "./RecipeKnowledge.js";
import { LearnRequests } from "./LearnRequests.js";
import { initCraftingHooks } from "./CraftingHooks.js";
import { deprecatedProperty } from "./foundry/deprecate.js";
import { initNearbyActor } from "./NearbyActor.js";
import { initBodies } from "./foundry/bodies.js";
import { initTokenActions } from "./TokenActions.js";
import { initBodySheet } from "./BodySheet.js";
import { LegacyReportApp } from "./foundry/report.js";
import { clearTrustCache } from "./helpers/UserCode.js";
import { RECIPE_INDEX_FIELD, loadPackRecipes, reloadPackRecipes } from "./apps/RecipeCompendium.js";
import { initOutdatedRecipes } from "./OutdatedRecipes.js";

// old copies of compendium recipes in the world: the Gamemaster is asked after an update (5.1.4)
initOutdatedRecipes();

//recipes open our own sheet, whatever item type the system uses for them
Hooks.once("init", registerRecipeItemSheet);
// recipes in compendiums are found by their flag in the index, loaded with the other index fields at startup
Hooks.once("init", () => CONFIG.Item.compendiumIndexFields = [...new Set([...(CONFIG.Item.compendiumIndexFields ?? []), RECIPE_INDEX_FIELD])]);

Hooks.on("beavers-system-interface.init", async function(){
    beaversSystemInterface.addModule(Settings.NAMESPACE);
});
Hooks.on("ready", async function(){
    if(window.beaversSystemInterface === undefined){
        ui.notifications.error("Beavers Crafting | missing module Beavers System Interface", {permanent:true});
    }
})

function debug(){
    const originalCall = Hooks.call;
    const originalCallAll = Hooks.callAll;

// Override Hooks.call
    Hooks.call = function (hookName, ...args) {
        console.log(`Hook executed: ${hookName}`, { args });
        return originalCall.call(this, hookName, ...args);
    };

// Override Hooks.callAll
    Hooks.callAll = function (hookName, ...args) {
        console.log(`Hook executed (callAll): ${hookName}`, { args });
        return originalCallAll.call(this, hookName, ...args);
    };
}

Hooks.once("beavers-system-interface.ready", async function(){
    Settings.init();
    initShared();
    initCraftingHooks();
    game.settings.registerMenu(Settings.NAMESPACE, "legacyReport", {
        name: game.i18n.localize("beaversCrafting.legacyReport.menuName"),
        label: game.i18n.localize("beaversCrafting.legacyReport.menuLabel"),
        hint: game.i18n.localize("beaversCrafting.legacyReport.menuHint"),
        icon: "fas fa-clipboard-list",
        restricted: true,
        type: LegacyReportApp,
    });
    initNearbyActor(() => CraftingApp.refreshAll());
    initTokenActions();
    initBodies();
    if (game.system.id === "dnd5e") {
        initDnd5e();
        initBodySheet();
    }
    if(!game[Settings.NAMESPACE])game[Settings.NAMESPACE]={};
    // the API (macros.md "Code and API")
    Object.assign(game[Settings.NAMESPACE], api);
    // 5.0's name for the API: warns, removed in 6.0
    deprecatedProperty(game[Settings.NAMESPACE], "v5", 'game["beavers-crafting"].v5', "6.0",
      'Use game["beavers-crafting"] directly: the same functions, e.g. game["beavers-crafting"].craft.', v5);
    // the 4.x objects: the 4.x calls on the 5.0 engine, removed in 6.0
    const old = (key, value, instead) =>
      deprecatedProperty(game[Settings.NAMESPACE], key, `game["beavers-crafting"].${key}`, "6.0", instead, value);
    old("Crafting", CraftingFacade, 'Use game["beavers-crafting"].craft(actorUuid, recipeUuid) and .rollCheck.');
    old("RecipeCompendium", RecipeCompendium, "It is removed without a replacement.");
    old("Recipe", Recipe, 'Use game["beavers-crafting"].recipeOf(recipeUuid) for the recipe of an item.');
    old("Settings", Settings, 'Use game.settings.get("beavers-crafting", key).');
    old("RecipeKnowledge", RecipeKnowledge, "It is removed without a replacement.");
    hookChatLog();
    beaversSystemInterface.addExtension(Settings.NAMESPACE,{componentAddFlags:["crafted","isCrafted","noStack","fastCrafted","anyOfTarget"]})

    // other modules add their crafting hooks here: game["beavers-crafting"].addBuiltinHook({...})
    Hooks.callAll(Settings.NAMESPACE + ".ready", game[Settings.NAMESPACE]);

    const lastCleanup = Settings.get(Settings.LAST_CLEANUP_TIMESTAMP);
    const now = Date.now();
    if (now - lastCleanup > 24 * 60 * 60 * 1000) {
        runCleanup();
    }

    function hideDirectory(html){
      html.find(".directory-item, .entry").each((index, element) => {
        const id = element.dataset.documentId || element.dataset.entryId;
        const item = game.items.get(id);
        if (item?.getFlag("beavers-crafting", "containerId")) {
          $(element).addClass("beavers-hidden-item");
        }
      });
    }

    function addItemDirectoryButton(html){
      if (!game.user.can("ITEM_CREATE")) return;
      if ((game.version || game.data.version).split(".")[0] >= 12 && Settings.get(Settings.ITEM_DIRECTORY_BUTTON)) {
        const header = html.find(".header-actions");
        const existing = html.find(".beavers-crafting-create-item");
        if (existing.length === 0) {
          const button = $(`<button style="flex:0 0 32px" type="button" title="${game.i18n.localize(
            "beaversCrafting.create-item-dialog.title",
          )}" class="beavers-crafting-create-item">
                    <img width="20" src="modules/beavers-crafting/icons/tools.svg" />
                </button>`);
          button.on("click", () => {
            import("./apps/CreateItemDialog.js").then((module) => {
              module.showCreateItemDialog();
            });
          });
          header.append(button);
        }
      }
    }

    Hooks.on("renderItemDirectory", (app, html, data) => {
      if (!html.find) html = $(html);
      hideDirectory(html);
      addItemDirectoryButton(html);
    });
    rerenderItemDirectory();

    // one function only: a second componentIsSame of this module would replace the first
    const separateCrafted = Settings.get(Settings.SEPARATE_CRAFTED_ITEMS);
    beaversSystemInterface.addExtension(Settings.NAMESPACE,{componentIsSame:(a,b,previousResult)=>{
        if (!previousResult) return false;
        // "no stack": always a separate item, never merged and never used as an ingredient or required item
        if (foundry.utils.getProperty(a,`flags.${Settings.NAMESPACE}.noStack`)
            || foundry.utils.getProperty(b,`flags.${Settings.NAMESPACE}.noStack`)) return false;
        const aHasFlag = foundry.utils.getProperty(a,`flags.${Settings.NAMESPACE}.isCrafted`);
        const bHasFlag = foundry.utils.getProperty(b,`flags.${Settings.NAMESPACE}.isCrafted`);
        if (separateCrafted === "full") return aHasFlag === bHasFlag;
        if (separateCrafted === "partial") return !aHasFlag || aHasFlag === bHasFlag;
        return true;
    }});

  Hooks.on("renderActorSheet", (app, html, data) => {
    if (app instanceof Application) {
      if (!Settings.isDisabledActor(app.actor)) {
        new ActorSheetTab(app, html, data);
      }
      new ActorSheetCraftedInventory(app, html, data);
      new ActorSheetContainer(app, html, data);
    }
  });

  //SubTypeSheet
  Hooks.on(`renderItemSheet`, async (app, html, data) => {
    if (app instanceof Application) {
      CraftedItemSheet.bind(app, html, data);
    }
  });

  Hooks.on(`renderApplicationV2`, async (app, html, data, options) => {
    CraftedItemSheet.bind(app, html, data);
    // only actor sheets: the sheet of an owned item or a token config has an actor too
    if (app.actor && app.document instanceof Actor) {
      if (!Settings.isDisabledActor(app.actor)) {
        new ActorSheetTab(app, html, data);
      }
      new ActorSheetCraftedInventory(app, html, data);
      new ActorSheetContainer(app, html, data);
    }
  });

  //add Subtype to create Item
  Hooks.on("preCreateItem", (doc, createData, options, user) => {

    if (foundry.utils.getProperty(createData, `flags.${Settings.NAMESPACE}.subtype`) === "recipe") {
      doc.updateSource({
        "flags.beavers-crafting.subtype": Settings.RECIPE_SUBTYPE,
        "img": "icons/sundries/scrolls/scroll-worn-tan.webp",
      });
    }
    if (foundry.utils.getProperty(createData, `flags.${Settings.NAMESPACE}.subtype`) === "anyOf") {
      doc.updateSource({
        "flags.beavers-crafting.subtype": Settings.ANYOF_SUBTYPE,
        "img": "modules/beavers-crafting/icons/anyOf.png",
      });
    }
    if (foundry.utils.getProperty(createData, `flags.${Settings.NAMESPACE}.subtype`) === "script") {
      doc.updateSource({
        "flags.beavers-crafting.subtype": Settings.SCRIPT_SUBTYPE,
        "img": "icons/magic/symbols/cog-glowing-green.webp",
      });
    }
    if (foundry.utils.getProperty(createData, `flags.${Settings.NAMESPACE}.subtype`) === "container") {
      const srcUuid = createData?.uuid || createData?._stats?.compendiumSource;
      // the source of a dropped or imported container, to copy its contents once created (createItem below);
      // a crafted one (contentsFrom) gets them from the crafting
      const crafted = foundry.utils.getProperty(createData, `flags.${Settings.NAMESPACE}.contentsFrom`);
      if (srcUuid && !crafted) {
        doc.updateSource({ ["flags.beavers-crafting._sourceUuid"]: srcUuid });
      }
      if (!foundry.utils.getProperty(doc, `flags.${Settings.NAMESPACE}.container`)) {
        doc.updateSource({
          "flags.beavers-crafting.subtype": "container",
          "flags.beavers-crafting.container": { mode: "recipes" },
          "img": "icons/sundries/books/book-worn-brown.webp",
        });
      }
    }
  });

  // recipes, containers … are items of the system's loot type marked by flags.beavers-crafting.subtype:
  // an item type of their own does not work in every supported system.

  // a container dropped onto an actor (or imported): the contents of the one it was made from are copied in,
  // by the client that created it
  Hooks.on("createItem", async (doc, options, userId) => {
    if (userId !== game.user.id || !Container.isContainer(doc)) return;
    const srcUuid = doc.getFlag(Settings.NAMESPACE, "_sourceUuid");
    if (!srcUuid) return;
    try {
      const source = await fromUuid(srcUuid).catch(() => undefined);
      if (source && source.uuid !== doc.uuid) await copyContents(doc, source);
      await doc.update(markDeleted({}, `flags.${Settings.NAMESPACE}._sourceUuid`));
    } catch (e) {
      console.warn("Beavers Crafting | could not copy the contents of a container:", e);
    }
  });

  // the picture follows the mode of a container (book / bag) unless it was changed
  Hooks.on("preUpdateItem", (item, change) => Container.preUpdateItem(item, change));

  Hooks.on("getDialogHeaderButtons", (dialog, buttons) => {
    hookForCatchingDialogTitle(dialog, buttons); //v1
  });
  Hooks.on("getHeaderControlsApplicationV2", (dialog, buttons) => {
    hookForCatchingDialogTitle(dialog, buttons);
  });

  Hooks.on("preDeleteItem", (item, options, userId) => {
    return Container.preDeleteItem(item, options, userId);
  });

  // whether user code may run depends on who changed it last
  for (const hook of ["createItem", "updateItem", "deleteItem", "updateUser"]) Hooks.on(hook, () => clearTrustCache());

  // recipes in compendiums: loaded once per login, again when a compendium item or the compendium ownership changes
  loadPackRecipes().then(() => CraftingApp.refreshAll());
  const reloadPacks = () => reloadPackRecipes().then(() => CraftingApp.refreshAll());
  for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item) => { if (item.pack) reloadPacks(); });
  Hooks.on("updateSetting", (setting) => { if (setting.key === "core.compendiumConfiguration") reloadPacks(); });

  // learning = a recipe item lands on an actor, forgetting = it is removed
  Hooks.on("preCreateItem", (item) => RecipeKnowledge.guardLearning(item));
  Hooks.on("deleteItem", (item, options, userId) => {
    if (userId === game.user.id) RecipeKnowledge.announceForgotten(item);
  });
  // an open crafting window follows what its actor learns and forgets, whatever the way
  const refreshOnRecipeChange = (item) => {
    if (item.parent instanceof Actor && Recipe.isRecipe(item)) CraftingApp.refreshFor(item.parent);
  };
  Hooks.on("createItem", refreshOnRecipeChange);
  Hooks.on("deleteItem", refreshOnRecipeChange);

  // players asking the Gamemaster to learn a blueprint: the requests live on the actor
  Hooks.on("updateActor", (actor, changes) => {
    if (!LearnRequests.isAffectedBy(changes)) return;
    void LearnRequests.process(actor);
    CraftingApp.refreshFor(actor);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => LearnRequests.bindCard(message, html));
  void LearnRequests.processAll();

  function hookForCatchingDialogTitle(dialog, buttons) {
    if (Settings.get(Settings.CAPTURE_CREATE_ITEM_TITLE)) {
      var title = dialog.data?.title || dialog.options.window.title;
      var captureItemWindow = (e) => {
        ui.notifications.info("Capture and set title of window for beavers-crafting module to " + title);
        Settings.set(Settings.CREATE_ITEM_TITLE, title);
        Settings.set(Settings.CAPTURE_CREATE_ITEM_TITLE, false);
        dialog.close();
      };
      buttons.unshift({
        action: "captureItemWindow",
        icon: "fas fa-bullseye",
        label: "capture item creation window",
        onClick: captureItemWindow,
        onclick: captureItemWindow,
      });
    }
  }

  function hookForCatchingCreateItemDialog(app, html, version) {
    if (version === 1 || app instanceof foundry.applications?.api?.ApplicationV2) {
      const title = game.settings.get(Settings.NAMESPACE, Settings.CREATE_ITEM_TITLE) || "Create New Item";
      if (!html.jquery) html = $(html);
      if (html[0]?.localName !== "div" && html[0]?.localName !== "dialog") {
        html = $(html[0].parentElement.parentElement);
      }
      let windowTitle = app.data?.title; //V1
      if (!windowTitle) windowTitle = app.options.window.title; //V2
      if (windowTitle === title || windowTitle === "Create Item" || windowTitle === "Create New Item") {
        if (!dnd5eCreateItemDialog(app, html)) {
          legacy(html);
        }
      }
    }
  }

  Hooks.on("renderDialog", (app, html, content) => {
    hookForCatchingCreateItemDialog(app, html, 1);
  });

  Hooks.on("renderDialogV2", (app, html, content) => {
    hookForCatchingCreateItemDialog(app, html, 2);
  });
  //dnd5e v5.2.x
  Hooks.on("renderCreateDocumentDialog", (app, html, content) => {
    hookForCatchingCreateItemDialog(app, html, 2);
  });

  //pathfinder1
  Hooks.on("renderItemCreateDialog", (app, html, content) => {
    if (!html.jquery) html = $(html);
    legacy(html);
  });

  function legacy(html) {
    const itemType = beaversSystemInterface.configLootItemType;

    html.find("select[name='type']").append("<option value='" + itemType + "'>📜Recipe📜</option>");
    html.find("select[name='type']").append("<option value='" + itemType + "'>❔AnyOf❔</option>");
    html.find("select[name='type']").append("<option value='" + itemType + "'>⚙️Script⚙️</option>");
    html.find("select[name='type']").append("<option value='" + itemType + "'>📦Container📦</option>");
    if (html.find("input.subtype").length === 0) {
      var form = html.find("form");
      if (form.length === 0 && html.prop("tagName") === "FORM") {
        form = html;
      }
      form.append('<input class="subtype" name="flags.beavers-crafting.subtype" style="display:none" value="">');
    }

    html.find("select[name='type']").on("change", function (event) {
      const name = $(this).find("option:selected").text();
      let value = "";
      if (name === "📜Recipe📜") {
        event.stopPropagation();
        html.find("select[name='system.subType']").parent().parent().remove();
        value = "recipe";
      }
      if (name === "❔AnyOf❔") {
        event.stopPropagation();
        html.find("select[name='system.subType']").parent().parent().remove();
        value = "anyOf";
      }
      if (name === "⚙️Script⚙️") {
        event.stopPropagation();
        html.find("select[name='system.subType']").parent().parent().remove();
        value = "script";
      }
      if (name === "📦Container📦") {
        event.stopPropagation();
        html.find("select[name='system.subType']").parent().parent().remove();
        value = "container";
      }
      html.find("input.subtype").val(value);
    });
  }

  getTemplate("modules/beavers-crafting/templates/beavers-folders.hbs").then((t) => {
    Handlebars.registerPartial("beavers-folders", t);
  });
  getTemplate("modules/beavers-crafting/templates/crafting-app-folders.hbs").then((t) => {
    Handlebars.registerPartial("beavers-crafting-app-folders", t);
  });
  getTemplate("modules/beavers-crafting/templates/beavers-recipe-folder-item.hbs").then((t) => {
    Handlebars.registerPartial("beavers-recipe-folder-item", t);
  });
  getTemplate("modules/beavers-crafting/templates/actor-sheet-tab-folders.hbs").then((t) => {
    Handlebars.registerPartial("beavers-actor-tab-folders", t);
  });
  getTemplate("modules/beavers-crafting/templates/beavers-recipe-component.hbs").then((t) => {
    Handlebars.registerPartial("beavers-recipe-component", t);
  });
  getTemplate("modules/beavers-crafting/templates/beavers-recipe.hbs").then((t) => {
    Handlebars.registerPartial("beavers-recipe", t);
  });
});

//fucking stupid handlebars !!!
Handlebars.registerHelper('beavers-isEmpty', function (value, options) {
    return value === undefined ||
    (value instanceof Object && Object.keys(value).length === 0) ||
    (value instanceof Array && value.length === 0)
});

Handlebars.registerHelper("beavers-objectLen", function(json) {
    return Object.keys(json).length;
});
Handlebars.registerHelper('beavers-split', function (input, delimiter) {
    if (typeof input === 'string') {
        return input.split(delimiter); // Split the string by the specified delimiter
    }
    return []; // Return an empty array if input is not a string
});