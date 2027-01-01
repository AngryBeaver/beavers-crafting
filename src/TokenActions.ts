import { Recipe } from "./Recipe.js";
import { RecipeCompendium } from "./apps/RecipeCompendium.js";
import { RecipeKnowledge } from "./RecipeKnowledge.js";
import { tokenFitsRecipe } from "./NearbyActor.js";
import { CraftingApp } from "./apps/CraftingApp.js";
import { effectiveRecipe, previewOf, recipeOfLegacy } from "./foundry/catalog.js";
import { craftChosen } from "./foundry/api.js";
import { choicesForToken } from "./TokenChoices.js";
import { hasUsed, resetUsed } from "./foundry/bodies.js";

/**
 * Token context: right-click a token on the scene and the recipes that can be started on it are listed next to it.
 * A recipe is listed when it has the activation "token context" and the token fits an actor in its Required (a dropped
 * actor, or an AnyOf of actors) in reach of the crafter, with no wall in between. Each entry shows the recipe's name and
 * below it the check it rolls. A click opens the crafting window with the recipe selected and the token filled in, or,
 * with the activation option "at once" (5.5.0), starts it right away when nothing is left to choose or missing.
 *
 * Foundry gives right-clicks only to tokens the user owns (the token HUD), so the click is read from the board itself:
 * this also works for players on tokens of the GM, e.g. a dead wolf.
 */

const MENU_ID = "beavers-token-actions";
/** a right-drag pans the board: more than this many pixels is not a click */
const CLICK_TOLERANCE = 5;

/** the crafter: a selected token of the user (not the clicked one), else the user's character */
function crafterFor(token, controlled: any[]) {
  const selected = controlled.find(t => t !== token && t.actor?.isOwner && !t.destroyed);
  if (selected) return selected.actor;
  // @ts-ignore
  const character = game.user?.character;
  return character && character !== token.actor ? character : undefined;
}

/** the topmost token under a point of the board that the user can see */
function tokenAt(point: { x: number, y: number }) {
  const size = canvas?.grid?.size || 100;
  const tokens = [...(canvas?.tokens?.placeables || [])].reverse();
  return tokens.find(t => {
    const d: any = t.document;
    if (!t.visible || !d) return false;
    return point.x >= d.x && point.x <= d.x + (d.width || 1) * size
      && point.y >= d.y && point.y <= d.y + (d.height || 1) * size;
  });
}

/** the token on the screen: its left, top and right edge */
function screenRect(token): { left: number, top: number, right: number } {
  const size = canvas?.grid?.size || 100;
  const d = token.document;
  // @ts-ignore
  const topLeft = canvas.stage.worldTransform.apply({ x: d.x, y: d.y });
  // @ts-ignore
  const right = canvas.stage.worldTransform.apply({ x: d.x + (d.width || 1) * size, y: d.y }).x;
  return { left: topLeft.x, top: topLeft.y, right };
}

/** room for the right column of the token HUD, which the GM (an owner) sees on a right-click */
const HUD_GAP = 52;
const GAP = 8;

export interface TokenAction {
  recipe: Recipe,
  /** the AnyOf options the token fills: slot of Required, index of the option */
  anyOfs: { slot: string, index: number, section?: "requires" | "costs" }[],
  /** the choices the token makes (choiceKey → index), as the crafting window makes them */
  choices: Record<string, number>,
  /** the checks of the preview (code "chosen" may set them, e.g. the DC by the creature), as html: "Survival:dc 13";
   *  steps joined by ", ", alternatives of a step by " / "; empty: no check */
  check: string,
  /** started without the crafting window (activation option "at once", 5.5.0) */
  atOnce: boolean,
  /** nothing to choose, nothing missing: it can start without the window */
  ready: boolean,
  /**
   * the check steps with alternatives that must be picked before it starts (5.5.1; crafted instantly the checks roll at
   * once): step index and its options (index, the check as html). Picked: craft(…, { checkPicks: { [step]: index } })
   */
  picks: CheckPick[],
  /** ready once every step of picks is picked (5.5.1): nothing else to choose or missing */
  readyWithPicks: boolean,
}

/** a check step whose alternatives must be picked (5.5.1) */
export interface CheckPick {
  step: number,
  options: { index: number, check: string }[],
}

/** a check as the crafting window shows it (Beaver's System Interface draws it, per game system) */
function checkHtml(test: any): string {
  const helper = (Handlebars as any).helpers?.["beavers-test"];
  try {
    return helper ? String(helper(test, { disabled: true, minimized: true })) : "";
  } catch {
    return "";
  }
}

/** the plan of the action as the crafting window would show it: its checks and whether it can start at once */
async function previewAction(recipe: Recipe, crafter, choices: Record<string, number>): Promise<{ check: string, ready: boolean, picks: CheckPick[], readyWithPicks: boolean }> {
  try {
    const { plan, evaluation } = await previewOf(crafter.uuid, recipeOfLegacy(recipe), { recipeUuid: recipe.uuid, choices });
    const steps = plan.recipe.checks?.steps ?? [];
    const check = steps.map(step => step.options.map(checkHtml).filter(s => s).join(" / ")).filter(s => s).join(", ");
    // crafted instantly the checks are rolled at once: an alternative ("Arcana or Jeweler's Tools") is picked in the window
    const picks: CheckPick[] = recipe.effectiveTimeToCraft !== "instantly" ? [] : steps
      .map((step, s) => ({ step: s, options: step.options.map((o, index) => ({ index, check: checkHtml(o) })) }))
      .filter(p => p.options.length > 1);
    const readyWithPicks = !plan.error && !plan.cancelled && plan.open.length === 0 && plan.problems.length === 0
      && evaluation.ok && evaluation.missing.length === 0 && evaluation.problems.length === 0;
    return { check, ready: readyWithPicks && picks.length === 0, picks, readyWithPicks };
  } catch (e) {
    console.error("Beavers Crafting | token actions: preview of", recipe.name, e);
    return { check: "", ready: false, picks: [], readyWithPicks: false };
  }
}

/** the recipes the crafter can start on the token */
export async function tokenActions(token, crafter): Promise<TokenAction[]> {
  const actions: TokenAction[] = [];
  for (const recipe of RecipeCompendium.getAll(crafter)) {
    if (!recipe.isActivatedBy("tokenContext") || !RecipeKnowledge.mayCraft(crafter, recipe)) continue;
    const v5 = effectiveRecipe(recipeOfLegacy(recipe));
    const { fits, anyOfs } = await tokenFitsRecipe(v5, token, crafter);
    if (!fits) continue;
    const choices = await choicesForToken(v5, crafter.uuid, token, anyOfs);
    const { check, ready, picks, readyWithPicks } = await previewAction(recipe, crafter, choices);
    actions.push({ recipe, anyOfs, choices, check, ready, picks, readyWithPicks, atOnce: recipe.startsAtOnce("tokenContext") });
  }
  return actions.sort((a, b) => a.recipe.name.localeCompare(b.recipe.name));
}

/**
 * a click on an action: started at once when the recipe says so and nothing is left to choose or missing (5.5.0),
 * otherwise the crafting window opens with the recipe selected and the token filled in
 */
export async function startTokenAction(action: TokenAction, crafter, token) {
  if (!action.atOnce || !action.ready) {
    CraftingApp.openFor(crafter, action.recipe.uuid, token, action.anyOfs);
    return;
  }
  // planned again by the crafting: what changed since the menu opened is refused with its reasons
  await craftChosen(crafter.uuid, recipeOfLegacy(action.recipe), action.recipe.uuid, { ...action.choices }, action.recipe);
}

export function closeTokenActions() {
  document.getElementById(MENU_ID)?.remove();
}

/** closed by the user (click elsewhere, Escape, panning): a menu still on its way is not drawn */
function dismissTokenActions() {
  openSeq++;
  closeTokenActions();
}

/** counts the right-clicks: the previews take a moment, only the last click draws its menu */
let openSeq = 0;

async function openMenu(clientX: number, clientY: number, controlled: any[]) {
  const seq = ++openSeq;
  closeTokenActions();
  if (!canvas?.ready || !(canvas.tokens as any)?.active) return;
  // @ts-ignore
  const token = tokenAt(canvas.canvasCoordinatesFromClient({ x: clientX, y: clientY }));
  if (!token?.actor) return;
  const crafter = crafterFor(token, controlled);
  // a body used up by crafting (5.6.0): the Gamemaster can reset it here; in dnd5e on its sheet instead (5.8.0)
  // @ts-ignore
  const canReset = !!game.user?.isGM && game.system.id !== "dnd5e" && hasUsed(token.document);
  if (!crafter && !canReset) return;
  const actions = crafter ? await tokenActions(token, crafter) : [];
  // another right-click (or a close) came while the previews ran
  if (seq !== openSeq || (!actions.length && !canReset)) return;
  closeTokenActions();

  const menu = document.createElement("div");
  menu.id = MENU_ID;
  menu.className = "beavers-crafting bc-token-actions";
  if (document.body.classList.contains("theme-dark")) menu.classList.add("dark");
  const head = document.createElement("div");
  head.className = "bc-ta-head";
  head.textContent = crafter?.name ?? token.name;
  menu.append(head);
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    const img = document.createElement("img");
    img.src = action.recipe.img;
    img.alt = "";
    // two lines: the name, and below it the check it rolls
    const text = document.createElement("span");
    text.className = "bc-ta-text";
    const name = document.createElement("span");
    name.className = "bc-ta-name";
    name.textContent = action.recipe.name;
    text.append(name);
    if (action.check) {
      const check = document.createElement("span");
      check.className = "bc-ta-check";
      check.innerHTML = action.check;
      text.append(check);
    }
    button.append(img, text);
    if (action.atOnce && action.ready) {
      const bolt = document.createElement("i");
      bolt.className = "fas fa-bolt bc-ta-atonce";
      button.append(bolt);
      button.title = game["i18n"].localize("beaversCrafting.activation.atOnce.hint");
    }
    button.addEventListener("click", () => {
      closeTokenActions();
      startTokenAction(action, crafter, token).catch(err => {
        console.error("Beavers Crafting | token actions:", err);
        ui.notifications?.error(`Beavers Crafting | ${err?.message ?? err}`);
      });
    });
    menu.append(button);
  }
  if (canReset) menu.append(resetButton(token));
  document.body.append(menu);
  // right of the token, past its HUD when that is open; on the left when there is no room
  const at = screenRect(token);
  const rect = menu.getBoundingClientRect();
  const gap = (canvas.tokens as any)?.hud?.object === token ? HUD_GAP : GAP;
  const left = at.right + gap + rect.width <= window.innerWidth - 4
    ? at.right + gap
    : Math.max(4, at.left - gap - rect.width);
  const top = Math.min(Math.max(4, at.top), window.innerHeight - rect.height - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

/** the Gamemaster's entry: the marks of bodies used up by crafting are taken away, the token can pay again (5.6.0) */
function resetButton(token): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "bc-ta-reset";
  const icon = document.createElement("i");
  icon.className = "fas fa-rotate-left";
  const text = document.createElement("span");
  text.className = "bc-ta-text";
  text.textContent = game["i18n"].localize("beaversCrafting.body.reset");
  button.append(icon, text);
  button.title = game["i18n"].localize("beaversCrafting.body.resetHint");
  button.addEventListener("click", () => {
    closeTokenActions();
    resetUsed(token.document.uuid).then(
      () => ui.notifications?.info(game["i18n"].format("beaversCrafting.body.resetDone", { name: token.name })),
      (err) => ui.notifications?.error(`Beavers Crafting | ${err?.message ?? err}`));
  });
  return button;
}

export function initTokenActions() {
  let down: { x: number, y: number, controlled: any[] } | undefined;
  // the board, or the open token HUD of the GM over the token (not its buttons: a right-click there has its own use)
  const isBoard = (e: Event) => {
    if (!canvas?.ready) return false;
    const target = e.target as HTMLElement;
    if (target === (canvas as any).app?.view) return true;
    return !!target?.closest?.("#token-hud") && !target.closest("button, [data-action], .control-icon, img, input");
  };
  // capture on window: before Foundry handles the click and changes which tokens are selected
  window.addEventListener("pointerdown", (e) => {
    if (!(e.target as HTMLElement)?.closest?.(`#${MENU_ID}`)) dismissTokenActions();
    down = e.button === 2 && isBoard(e)
      ? { x: e.clientX, y: e.clientY, controlled: [...(canvas?.tokens?.controlled || [])] }
      : undefined;
  }, true);
  window.addEventListener("pointerup", (e) => {
    if (e.button !== 2 || !down) return;
    const start = down;
    down = undefined;
    if (!isBoard(e) || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE) return;
    openMenu(e.clientX, e.clientY, start.controlled).catch(err => console.error("Beavers Crafting | token actions:", err));
  }, true);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") dismissTokenActions();
  });
  Hooks.on("canvasPan", dismissTokenActions);
  Hooks.on("canvasTearDown", dismissTokenActions);
}
