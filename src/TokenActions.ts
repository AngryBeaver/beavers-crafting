import { Recipe } from "./Recipe.js";
import { RecipeCompendium } from "./apps/RecipeCompendium.js";
import { RecipeKnowledge } from "./RecipeKnowledge.js";
import { tokenFitsRecipe } from "./NearbyActor.js";
import { CraftingApp } from "./apps/CraftingApp.js";
import { effectiveRecipe, recipeOfLegacy } from "./foundry/catalog.js";

/**
 * Token context: right-click a token on the scene and the recipes that can be started on it are listed next to it.
 * A recipe is listed when it has the activation "token context" and the token fits an actor in its Required (a dropped
 * actor, or an AnyOf of actors) in reach of the crafter, with no wall in between. A click opens the crafting window
 * with the recipe selected and the token filled in.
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
  anyOfs: { slot: string, index: number }[],
}

/** the recipes the crafter can start on the token */
export async function tokenActions(token, crafter): Promise<TokenAction[]> {
  const actions: TokenAction[] = [];
  for (const recipe of RecipeCompendium.getAll(crafter)) {
    if (!recipe.isActivatedBy("tokenContext") || !RecipeKnowledge.mayCraft(crafter, recipe)) continue;
    const { fits, anyOfs } = await tokenFitsRecipe(effectiveRecipe(recipeOfLegacy(recipe)), token, crafter);
    if (fits) actions.push({ recipe, anyOfs });
  }
  return actions.sort((a, b) => a.recipe.name.localeCompare(b.recipe.name));
}

export function closeTokenActions() {
  document.getElementById(MENU_ID)?.remove();
}

async function openMenu(clientX: number, clientY: number, controlled: any[]) {
  closeTokenActions();
  if (!canvas?.ready || !(canvas.tokens as any)?.active) return;
  // @ts-ignore
  const token = tokenAt(canvas.canvasCoordinatesFromClient({ x: clientX, y: clientY }));
  if (!token?.actor) return;
  const crafter = crafterFor(token, controlled);
  if (!crafter) return;
  const actions = await tokenActions(token, crafter);
  if (!actions.length) return;

  const menu = document.createElement("div");
  menu.id = MENU_ID;
  menu.className = "beavers-crafting bc-token-actions";
  if (document.body.classList.contains("theme-dark")) menu.classList.add("dark");
  const head = document.createElement("div");
  head.className = "bc-ta-head";
  head.textContent = crafter.name;
  menu.append(head);
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    const img = document.createElement("img");
    img.src = action.recipe.img;
    img.alt = "";
    const name = document.createElement("span");
    name.textContent = action.recipe.name;
    button.append(img, name);
    button.addEventListener("click", () => {
      closeTokenActions();
      CraftingApp.openFor(crafter, action.recipe.uuid, token, action.anyOfs);
    });
    menu.append(button);
  }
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
    if (!(e.target as HTMLElement)?.closest?.(`#${MENU_ID}`)) closeTokenActions();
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
    if (e.key === "Escape") closeTokenActions();
  });
  Hooks.on("canvasPan", closeTokenActions);
  Hooks.on("canvasTearDown", closeTokenActions);
}
