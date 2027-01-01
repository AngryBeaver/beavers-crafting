import {ModuleConfig} from "./apps/ModuleConfig.js";

export class Settings {

    static NAMESPACE = "beavers-crafting";
    static CREATE_ITEM_TITLE = "createItemTitle";
    static DISPLAY_RESULTS = "displayResults";
    static DISPLAY_INGREDIENTS = "displayIngredients";
    static TIME_TO_CRAFT = "timeToCraft";
    static USE_ATTENDANTS = "useAttendants";
    static MODULE_CONFIG_BUTTON = "moduleConfigButton";
    static RECIPE_SUBTYPE = "Recipe";
    static ANYOF_SUBTYPE = "AnyOf";
    static SCRIPT_SUBTYPE = "Script";
    static MAJOR_VERSION = "majorVersion";
    static CRAFTING_APP_WIDTH = "craftingAppWidth";
    static CRAFTING_APP_HEIGHT = "craftingAppHeight";
    static ACTOR_TAB_ID = "beavers-crafting";
    static CURRENCY_EXCHANGE = "currencyExchange"
    static SHARED_SOURCE = "sharedInventory";
    static SHARED_PARTY_ACTOR = "sharedPartyActor";
    static SHARED_ITEMS = "sharedItems";
    static SHARED_MONEY = "sharedMoney";
    static SHOW_WHO = "showWho";
    static DISABLED_ACTOR = "disabledActor";
    static SEPARATE_CRAFTED_ITEMS = "separateCraftedItems";
    static TAB_NAME = "tabName";
    static TAB_ICON = "tabIcon";
    static CAPTURE_CREATE_ITEM_TITLE = "captureCreateItemTitle";
    static DRAGGABLE_CHAT_RESULT = "draggableChatResult";
    static ITEM_DIRECTORY_BUTTON = "itemDirectoryButton";
    static CONTAINER_CONTENT_HANDLING = "containerContentHandling";
    static LAST_CLEANUP_TIMESTAMP = "lastCleanupTimestamp";
    static LEARN_MODE = "learnMode";
    static RECIPE_EDITING = "recipeEditing";
    static init() {
        game.settings.register(this.NAMESPACE, this.CREATE_ITEM_TITLE, {
            name: game.i18n.localize('beaversCrafting.settings.createItemTitle.name'),
            hint: game.i18n.localize('beaversCrafting.settings.createItemTitle.hint'),
            scope: "world",
            config: false,
            default: "Create New Item",
            requiresReload: false,
            type: String,
        });
        game.settings.register(this.NAMESPACE,this.CAPTURE_CREATE_ITEM_TITLE,{
            name: game.i18n.localize('beaversCrafting.settings.captureCreateItemTitle.name'),
            hint: game.i18n.localize('beaversCrafting.settings.captureCreateItemTitle.hint'),
            scope: "world",
            config: false,
            default: false,
            requiresReload: false,
            type: Boolean,
        });
        game.settings.registerMenu(this.NAMESPACE, this.MODULE_CONFIG_BUTTON, {
            name: game.i18n.localize('beaversCrafting.settings.moduleButton.name'),
            label: game.i18n.localize("beaversCrafting.settings.moduleButton.label"),
            hint: game.i18n.localize('beaversCrafting.settings.moduleButton.hint'),
            scope: "world",
            type: ModuleConfig,
        });

        game.settings.register(this.NAMESPACE, this.TIME_TO_CRAFT, {
            name: game.i18n.localize('beaversCrafting.settings.timeToCraft.name'),
            hint: game.i18n.localize('beaversCrafting.settings.timeToCraft.hint'),
            scope: "world",
            config: true,
            default: "interaction",
            type: String,
            choices: {
                instantly: game.i18n.localize('beaversCrafting.settings.timeToCraft.choices.instantly'),
                interaction: game.i18n.localize('beaversCrafting.settings.timeToCraft.choices.interaction'),
            }
        });
        game.settings.register(this.NAMESPACE, this.USE_ATTENDANTS, {
            name: game.i18n.localize('beaversCrafting.settings.useAttendants.name'),
            hint: game.i18n.localize('beaversCrafting.settings.useAttendants.hint'),
            scope: "world",
            config: true,
            default: true,
            requiresReload: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.DISPLAY_RESULTS, {
            name: game.i18n.localize('beaversCrafting.settings.displayResults.name'),
            hint: game.i18n.localize('beaversCrafting.settings.displayResults.hint'),
            scope: "world",
            config: true,
            default: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.DISPLAY_INGREDIENTS, {
            name: game.i18n.localize('beaversCrafting.settings.displayIngredients.name'),
            hint: game.i18n.localize('beaversCrafting.settings.displayIngredients.hint'),
            scope: "world",
            config: true,
            default: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.DRAGGABLE_CHAT_RESULT, {
            name: game.i18n.localize('beaversCrafting.settings.draggableChatResult.name'),
            hint: game.i18n.localize('beaversCrafting.settings.draggableChatResult.hint'),
            scope: "world",
            config: true,
            default: false,
            requiresReload: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.ITEM_DIRECTORY_BUTTON, {
            name: game.i18n.localize('beaversCrafting.settings.itemDirectoryButton.name'),
            hint: game.i18n.localize('beaversCrafting.settings.itemDirectoryButton.hint'),
            scope: "world",
            config: false,
            default: false,
            requiresReload: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.CURRENCY_EXCHANGE, {
            name: game.i18n.localize('beaversCrafting.settings.currencyExchange.name'),
            hint: game.i18n.localize('beaversCrafting.settings.currencyExchange.hint'),
            scope: "world",
            config: true,
            default: true,
            type: Boolean,
        });
        // the shared inventory (5.7.0): a party stash (Beaver's Party Stash) or a party actor pays costs with the crafter
        const t = (key) => game.i18n.localize(`beaversCrafting.settings.${key}`);
        game.settings.register(this.NAMESPACE, this.SHARED_SOURCE, {
            name: t("sharedInventory.name"),
            hint: t("sharedInventory.hint"),
            scope: "world",
            config: true,
            default: "auto",
            type: String,
            // modules that register an inventory are added (src/foundry/shared.ts)
            choices: {
                auto: t("sharedInventory.choices.auto"),
                none: t("sharedInventory.choices.none"),
                party: t("sharedInventory.choices.party"),
            },
        });
        game.settings.register(this.NAMESPACE, this.SHARED_PARTY_ACTOR, {
            name: t("sharedPartyActor.name"),
            hint: t("sharedPartyActor.hint"),
            scope: "world",
            config: true,
            default: "",
            type: String,
            // the actors of the world are added when it is ready (src/foundry/shared.ts)
            choices: {"": t("sharedPartyActor.choices.system")},
        });
        for (const key of [this.SHARED_ITEMS, this.SHARED_MONEY]) {
            game.settings.register(this.NAMESPACE, key, {
                name: t(`${key}.name`),
                hint: t(`${key}.hint`),
                scope: "world",
                config: true,
                default: "last",
                type: String,
                choices: {
                    first: t("sharedOrder.first"),
                    last: t("sharedOrder.last"),
                    never: t("sharedOrder.never"),
                },
            });
        }
        // the Crafting section of a body's sheet (dnd5e, 5.8.0): who used it up
        if (game.system.id === "dnd5e") game.settings.register(this.NAMESPACE, this.SHOW_WHO, {
            name: t("showWho.name"),
            hint: t("showWho.hint"),
            scope: "world",
            config: true,
            default: true,
            type: Boolean,
        });
        game.settings.register(this.NAMESPACE, this.DISABLED_ACTOR, {
            name: game.i18n.localize('beaversCrafting.settings.disabledActor.name'),
            hint: game.i18n.localize('beaversCrafting.settings.disabledActor.hint'),
            scope: "world",
            config: true,
            default: "npc",
            type: String,
        });
        game.settings.register(this.NAMESPACE, this.TAB_NAME, {
            name: game.i18n.localize('beaversCrafting.settings.tabName.name'),
            hint: game.i18n.localize('beaversCrafting.settings.tabName.hint'),
            scope: "world",
            config: true,
            requiresReload: true,
            default: game["i18n"].localize("beaversCrafting.actorSheet.tab"),
            type: String,
        });
        game.settings.register(this.NAMESPACE, this.TAB_ICON, {
            name: game.i18n.localize('beaversCrafting.settings.tabIcon.name'),
            hint: game.i18n.localize('beaversCrafting.settings.tabIcon.hint'),
            scope: "world",
            config: true,
            requiresReload: true,
            default: "fa-scroll",
            type: String,
        });
        game.settings.register(this.NAMESPACE, this.LEARN_MODE, {
            name: game.i18n.localize('beaversCrafting.settings.learnMode.name'),
            hint: game.i18n.localize('beaversCrafting.settings.learnMode.hint'),
            scope: "world",
            config: true,
            default: "approve",
            type: String,
            choices: {
                approve: game.i18n.localize('beaversCrafting.settings.learnMode.choices.approve'),
                direct: game.i18n.localize('beaversCrafting.settings.learnMode.choices.direct'),
            }
        });
        game.settings.register(this.NAMESPACE, this.RECIPE_EDITING, {
            name: game.i18n.localize('beaversCrafting.settings.recipeEditing.name'),
            hint: game.i18n.localize('beaversCrafting.settings.recipeEditing.hint'),
            scope: "world",
            config: true,
            default: "locked",
            type: String,
            choices: {
                locked: game.i18n.localize('beaversCrafting.settings.recipeEditing.choices.locked'),
                data: game.i18n.localize('beaversCrafting.settings.recipeEditing.choices.data'),
                unlocked: game.i18n.localize('beaversCrafting.settings.recipeEditing.choices.unlocked'),
            },
            // the sheets show read-only or editable fields
            onChange: () => Object.values(ui.windows).forEach((app) => app.render?.()),
        });
        game.settings.register(this.NAMESPACE, this.SEPARATE_CRAFTED_ITEMS, {
            name: game.i18n.localize('beaversCrafting.settings.separateItems.name'),
            hint: game.i18n.localize('beaversCrafting.settings.separateItems.hint'),
            scope: "world",
            config: true,
            default: "none",
            type: String,
            requiresReload: true,
            choices: {
                none: "none",
                partial: "partial ",
                full: "full"
            }
        });
        game.settings.register(this.NAMESPACE, this.CONTAINER_CONTENT_HANDLING, {
            name: game.i18n.localize('beaversCrafting.settings.containerContentHandling.name'),
            hint: game.i18n.localize('beaversCrafting.settings.containerContentHandling.hint'),
            scope: "world",
            config: true,
            default: "ask",
            type: String,
            choices: {
                ask: game.i18n.localize('beaversCrafting.settings.containerContentHandling.choices.ask'),
                remove: game.i18n.localize('beaversCrafting.settings.containerContentHandling.choices.remove'),
                move: game.i18n.localize('beaversCrafting.settings.containerContentHandling.choices.move'),
            }
        });
        game.settings.register(this.NAMESPACE, this.LAST_CLEANUP_TIMESTAMP, {
            scope: "world",
            config: false,
            default: 0,
            type: Number,
        });
        game.settings.register(this.NAMESPACE, this.MAJOR_VERSION, {
            scope: "world",
            config: false,
            default: 400,
            type: Number,
        });
        game.settings.register(this.NAMESPACE, this.CRAFTING_APP_WIDTH, {
            scope: "user",
            config: false,
            default: 900,
            type: Number,
        });
        game.settings.register(this.NAMESPACE, this.CRAFTING_APP_HEIGHT, {
            scope: "user",
            config: false,
            default: 640,
            type: Number,
        });
    }

    static get(key) {
        return game.settings.get(this.NAMESPACE, key);
    };

    static async set(key, value) {
        return game.settings.set(this.NAMESPACE, key, value);
    }

    static isDisabledActor(actor) {
        return Settings.get(Settings.DISABLED_ACTOR).split(",").includes(actor.type);
    }

}

export function rerenderItemDirectory(){
  if (ui.sidebar.tabs?.items?.rendered) {
    ui.sidebar.tabs.items.render(true);
  } else if (ui.items?.rendered) {
    ui.items.render(true);
  }
}
