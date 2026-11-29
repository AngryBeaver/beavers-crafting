import {Settings} from "../Settings.js";
import {addBuiltinHook} from "../CraftingHooks.js";

/**
 * Everything that only exists for the dnd5e system. Called once when the system is dnd5e.
 */
export function initDnd5e() {
    registerSettings();
    Hooks.on("dnd5e.restCompleted", removeFastCraftedItems);
    addBuiltinHook({
        name: "lucky",
        hook: "checkResult",
        active: true,
        description: game["i18n"].localize("beaversCrafting.lucky.description"),
        code: LUCKY,
        version: 2,
    });
}

function registerSettings() {
    game["settings"].register(Settings.NAMESPACE, "toolConfig;", {
        name: "ToolConfig",
        scope: "world",
        config: false,
        default: [],
        type: Object
    });
    // used by the macros of the "D&D 2024 Tool Recipes" compendium
    game["settings"].register(Settings.NAMESPACE, "dnd5eCrafterDiscount", {
        name: game["i18n"].localize("beaversCrafting.settings.dnd5eCrafterDiscount.name"),
        hint: game["i18n"].localize("beaversCrafting.settings.dnd5eCrafterDiscount.hint"),
        scope: "world",
        config: true,
        default: false,
        type: Boolean,
    });
}

/**
 * dnd5e 3+ shows the item types of the create dialog as cards: adds the beaver's item types.
 * @returns false when it is not dnd5e 3+, then the dialog of the other systems is used
 */
export function dnd5eCreateItemDialog(app, html): boolean {
    if (game["system"].id !== "dnd5e" || Number(game["dnd5e"]?.version?.split(".")[0]) < 3) {
        return false;
    }
    const itemType = beaversSystemInterface.configLootItemType;
    const card = (img: string, name: string, subType: string) => `<li>
            <label>
                <img src="${img}" alt="${name}">
                <span>${name}</span>
                <input type="radio" data-subType="${subType}" name="type" value="${itemType}">
            </label>
        </li>`;
    // no beaver's container: dnd5e has its own containers
    html.find("ol.card").append(
        card("icons/sundries/scrolls/scroll-worn-tan.webp", "Recipe", "recipe")
        + card("modules/beavers-crafting/icons/anyOf.png", "AnyOf", "anyOf")
        + card("icons/magic/symbols/cog-glowing-green.webp", "Script", "script")
        + `<input class="subtype" name="flags.beavers-crafting.subtype" style="display:none" value="">`);
    html.find("input[type=radio]").on("click", function () {
        html.find("input.subtype").val($(this).data("subtype"));
    });
    app.setPosition({height: "auto"});
    return true;
}

/**
 * Items with the flag "fastCrafted" (Crafter feat, Fast Crafting) fall apart
 * when the actor finishes the next long rest.
 */
async function removeFastCraftedItems(actor, result) {
    if (!result?.longRest || !actor?.isOwner) {
        return;
    }
    const items = actor.items.filter(i => i.getFlag(Settings.NAMESPACE, "fastCrafted"));
    if (items.length === 0) {
        return;
    }
    await actor.deleteEmbeddedDocuments("Item", items.map(i => i.id));
    const names = items.map(i => (foundry.utils as any).escapeHTML(i.name)).join(", ");
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({actor}),
        content: `<p>${game["i18n"].format("beaversCrafting.fastCrafting.fellApart", {items: names})}</p>`,
    });
}

/**
 * Lucky feat, the crafting hook "lucky": a failed crafting check can be retried once with a Luck Point
 * (Advantage on a failed check: the second roll decides). Only when the check was not retried yet,
 * the actor has the feat and Luck Points left. No answer within 15 seconds keeps the result.
 * A GM can change it in the settings "Crafting hooks"; a newer version shipped with the module replaces it.
 */
const LUCKY = String.raw`const seconds = 15; // time to decide, then the result is kept
const feat = context.actor.items.find(i => i.type === "feat" && i.system.identifier === "lucky");
const uses = feat?.system.uses;
if (!uses?.value || context.rerolls > 0 || context.result.success > 0 || context.result.fail <= 0) return;

const t = (key, data) => game.i18n.format("beaversCrafting.lucky." + key, data);
const content = '<div class="beavers-lucky">'
    + '<h2>' + t("failed") + '</h2>'
    + '<img src="' + feat.img + '" alt="' + feat.name + '">'
    + '<p>' + t("content", {left: uses.value}) + '</p>'
    + '<div class="lucky-seconds">' + seconds + '</div>'
    + '<div class="lucky-timer"><div class="lucky-bar" style="transition-duration: ' + seconds + 's"></div></div>'
    + '</div>';
let countdown;
const answer = await foundry.applications.api.DialogV2.wait({
    window: {title: feat.name, icon: "fas fa-clover"},
    classes: ["beavers-lucky-dialog"],
    position: {width: 360},
    content,
    buttons: [
        {action: "retry", icon: "fas fa-dice-d20", label: t("retry"), default: true},
        {action: "cancel", icon: "fas fa-xmark", label: t("cancel")},
    ],
    rejectClose: false,
    render: (event, dialog) => {
        const bar = dialog.element.querySelector(".lucky-bar");
        requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add("running")));
        let left = seconds;
        countdown = setInterval(() => {
            left--;
            dialog.element.querySelector(".lucky-seconds").textContent = left;
            if (left <= 0) dialog.close();
        }, 1000);
    },
}).finally(() => clearInterval(countdown));
if (answer !== "retry" || context.rerolls > 0) return;

// dnd5e 4+ counts the spent uses, older versions the uses left
await feat.update("spent" in uses ? {"system.uses.spent": uses.spent + 1} : {"system.uses.value": uses.value - 1});
await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({actor: context.actor}),
    content: "<p>" + t("spent", {actor: context.actor.name, crafting: context.crafting.name}) + "</p>",
});
await context.reroll();`;
