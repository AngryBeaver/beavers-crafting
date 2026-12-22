import { AnyOf } from "./AnyOf.js";
import { Settings } from "./Settings.js";

/**
 * An actor dropped into "Required": a token of it must be next to a token of the crafting actor, on the scene the
 * user looks at, with nothing blocking the sight between them. The number of the slot is the distance in grid spaces
 * (1: adjacent). A token counts when it is of the dropped actor (also unlinked tokens made from it) or has its name.
 */
export const ACTOR_TYPE = "Actor";

export function isActorComponent(component?: ComponentData): boolean {
  return component?.type === ACTOR_TYPE;
}

/** the component of a dropped actor; quantity is the distance in grid spaces */
export function actorComponent(actor): Component {
  return beaversSystemInterface.componentCreate({
    type: ACTOR_TYPE,
    uuid: actor.uuid,
    id: actor.id,
    name: actor.name,
    img: actor.img || actor.prototypeToken?.texture?.src,
    quantity: 1,
  });
}

export function distanceOf(component: ComponentData): number {
  return Math.max(1, Math.floor(Math.abs(Number(component.quantity)) || 1));
}

const i18n = (key: string, data?: object) => game["i18n"].format(`beaversCrafting.nearby.${key}`, data);

/** is token (a placeable or a token document) one of the required actor: the same actor, a token made from it, or the same name */
function isOf(token, component: ComponentData): boolean {
  const document = token.document ?? token;
  const id = component.uuid?.startsWith("Actor.") ? component.uuid.slice(6) : undefined;
  return (id !== undefined && (document.actorId === id || token.actor?.id === id))
    || token.actor?.uuid === component.uuid
    || token.name === component.name
    || token.actor?.name === component.name;
}

/** where a token stands: its document, not the placeable, which is still moving while it is animated */
function rect(token) {
  const size = canvas?.grid?.size || 100;
  const d = token.document;
  const width = (d.width || 1) * size, height = (d.height || 1) * size;
  return { x: d.x, y: d.y, width, height, center: { x: d.x + width / 2, y: d.y + height / 2 } };
}

/** free grid spaces between two tokens: 0 when they touch */
function gapInSpaces(a, b): number {
  const size = canvas?.grid?.size || 100;
  const ra = rect(a), rb = rect(b);
  const dx = Math.max(0, rb.x - (ra.x + ra.width), ra.x - (rb.x + rb.width));
  const dy = Math.max(0, rb.y - (ra.y + ra.height), ra.y - (rb.y + rb.height));
  // a little tolerance for tokens that touch
  return Math.ceil(Math.max(dx, dy) / size - 0.01);
}

/** a wall that blocks sight lies between the two tokens */
function isBlocked(a, b): boolean {
  try {
    const backend = (CONFIG.Canvas as any)?.polygonBackends?.sight;
    return !!backend?.testCollision(rect(a).center, rect(b).center, { type: "sight", mode: "any" });
  } catch (e) {
    console.warn("Beavers Crafting | line of sight:", e);
    return false;
  }
}

/** the tokens of the required actor in reach of a token of the crafting actor; blocked: in reach but behind a wall */
export function nearbyTokensOf(component: ComponentData, actor): { found: any[], blocked: any[] } {
  return tokensInReach(actor, distanceOf(component), (token) => isOf(token, component));
}

/** the tokens (not the crafter's own) within distance of a token of the crafting actor; blocked: behind a wall */
function tokensInReach(actor, distance: number, accept: (token) => boolean): { found: any[], blocked: any[] } {
  const own = actor?.getActiveTokens?.(true) || [];
  const found: any[] = [], blocked: any[] = [];
  for (const token of canvas?.tokens?.placeables || []) {
    if (own.includes(token) || !accept(token)) continue;
    const inReach = own.filter(o => gapInSpaces(o, token) < distance);
    if (inReach.some(o => !isBlocked(o, token))) {
      found.push(token);
    } else if (inReach.length > 0) {
      blocked.push(token);
    }
  }
  return { found, blocked };
}

/** whether the requirement is met, with the reason when not */
export function checkNearbyActor(component: ComponentData, actor): { ok: boolean, reason?: string } {
  if (!canvas?.ready || !(actor?.getActiveTokens?.(true) || []).length) {
    return { ok: false, reason: i18n("noToken", { actor: actor?.name, name: component.name }) };
  }
  const { found, blocked } = nearbyTokensOf(component, actor);
  if (found.length > 0) {
    return { ok: true };
  }
  if (blocked.length > 0) {
    return { ok: false, reason: i18n("blocked", { name: component.name }) };
  }
  const distance = distanceOf(component);
  return { ok: false, reason: i18n(distance > 1 ? "notWithin" : "notNext", { name: component.name, distance }) };
}

/* ---------------------------------------------------------------- */
/*  AnyOf with target "actors": any actor next to me that fits         */
/* ---------------------------------------------------------------- */

/** the tokens in reach whose actor matches the AnyOf; blocked: they match, but a wall is between */
export async function nearbyAnyOfTokens(anyOf: AnyOf, component: ComponentData, actor): Promise<{ found: any[], blocked: any[] }> {
  const { found, blocked } = tokensInReach(actor, distanceOf(component), (token) => !!token.actor);
  const matching = async (tokens: any[]) => {
    const result: any[] = [];
    for (const token of tokens) {
      if ((await anyOf.executeActorMacro(token.actor, token.document, actor)).value) result.push(token);
    }
    return result;
  };
  return { found: await matching(found), blocked: await matching(blocked) };
}

/** whether a matching token is in reach, with the reason when not */
export async function checkNearbyAnyOf(anyOf: AnyOf, component: ComponentData, actor): Promise<{ ok: boolean, reason?: string }> {
  if (!canvas?.ready || !(actor?.getActiveTokens?.(true) || []).length) {
    return { ok: false, reason: i18n("noToken", { actor: actor?.name, name: component.name }) };
  }
  const { found, blocked } = await nearbyAnyOfTokens(anyOf, component, actor);
  if (found.length > 0) {
    return { ok: true };
  }
  if (blocked.length > 0) {
    return { ok: false, reason: i18n("blocked", { name: component.name }) };
  }
  const distance = distanceOf(component);
  return { ok: false, reason: i18n(distance > 1 ? "noMatch" : "noMatchNext", { name: component.name, distance }) };
}

/**
 * the candidates of an actor AnyOf: one "actor next to you" component per matching token in reach, with the distance
 * of the AnyOf; chosen, it is checked like a dropped actor. An unlinked token stands for itself (its own actor uuid).
 */
export async function anyOfActorCandidates(anyOf: AnyOf, component: ComponentData, actor): Promise<Component[]> {
  if (!canvas?.ready) return [];
  const { found } = await nearbyAnyOfTokens(anyOf, component, actor);
  const candidates: Component[] = [];
  for (const token of found) {
    const candidate = tokenCandidate(token, component);
    if (!candidates.some((c) => c.uuid === candidate.uuid)) candidates.push(candidate);
  }
  return candidates;
}

/** the token as the choice of an actor AnyOf: an "actor next to you" with the distance of the AnyOf */
export function tokenCandidate(token, component: ComponentData): Component {
  const candidate = actorComponent(token.actor);
  candidate.name = token.name || candidate.name;
  candidate.img = (token.document ?? token)?.texture?.src || candidate.img;
  candidate.quantity = distanceOf(component);
  // which token it is (5.5.0): recipe code finds it without a canvas (a mobile), and of a linked actor the right one
  const uuid = (token.document ?? token)?.uuid;
  if (uuid) foundry.utils.setProperty(candidate, `flags.${Settings.NAMESPACE}.token`, uuid);
  return candidate;
}

/* ---------------------------------------------------------------- */
/*  Vouched tokens (5.5.0): a client without a canvas, e.g. a mobile  */
/* ---------------------------------------------------------------- */
// craft(…, { token }) on a client whose canvas is off (Beaver's Mobile Pawn): the caller vouches that the token is in
// reach (the table screen checked it), so the token counts without the reach and wall check. With a canvas the normal
// check runs. Cheating is not guarded against: a player's own code could do the same in other ways.

/** the candidates of an actor AnyOf among the vouched tokens (token documents) */
export async function vouchedAnyOfCandidates(anyOf: AnyOf, component: ComponentData, crafter, tokens: any[]): Promise<Component[]> {
  const candidates: Component[] = [];
  for (const token of tokens) {
    if (!token?.actor) continue;
    if (!(await anyOf.executeActorMacro(token.actor, token, crafter)).value) continue;
    const candidate = tokenCandidate(token, component);
    if (!candidates.some((c) => c.uuid === candidate.uuid)) candidates.push(candidate);
  }
  return candidates;
}

/** an actor next to you, met by a vouched token (token document) */
export function vouchedActorFits(component: ComponentData, tokens: any[]): boolean {
  return tokens.some((token) => token?.actor && isOf(token, component));
}

/* ---------------------------------------------------------------- */
/*  Token context: is this token what a recipe needs next to me       */
/* ---------------------------------------------------------------- */

/** is the token (not one of the crafter's own) in reach of the crafter, with no wall in between */
function inReach(token, component: ComponentData, crafter): boolean {
  return tokensInReach(crafter, distanceOf(component), (t) => t === token).found.length > 0;
}

/**
 * whether the token fits an actor in Required of the recipe (5.0: a dropped actor, or an AnyOf of actors) and is in
 * reach; anyOfs: the AnyOf options (slot, index of the option) the token fits, to be filled with it
 */
export async function tokenFitsRecipe(recipe: { requires: { id: string, options: { kind: string, ref: string, data?: any }[] }[] }, token, crafter)
  : Promise<{ fits: boolean, anyOfs: { slot: string, index: number }[] }> {
  const anyOfs: { slot: string, index: number }[] = [];
  let fits = false;
  if (!canvas?.ready || !token?.actor || !crafter) return { fits, anyOfs };
  for (const slot of recipe.requires || []) {
    for (const [index, ing] of slot.options.entries()) {
      const component = ing.data?.component ?? { type: ing.kind === "anyOf" ? Settings.ANYOF_SUBTYPE : ACTOR_TYPE, uuid: ing.ref };
      if (ing.kind === "actor") {
        if (isOf(token, component) && inReach(token, component, crafter)) fits = true;
      } else if (ing.kind === "anyOf") {
        const entity = await fromUuid(ing.ref).catch(() => undefined);
        if (!entity || !AnyOf.isAnyOf(entity)) continue;
        const anyOf = new AnyOf(entity);
        if (anyOf.target !== "actors" || !inReach(token, component, crafter)) continue;
        if ((await anyOf.executeActorMacro(token.actor, token.document, crafter)).value) {
          fits = true;
          anyOfs.push({ slot: slot.id, index });
        }
      }
    }
  }
  return { fits, anyOfs };
}

/** every token change can make a requirement met: the crafting window shows it */
export function initNearbyActor(refresh: () => void) {
  const rerender = foundry.utils.debounce(refresh, 300);
  Hooks.on("updateToken", async (doc, change) => {
    if (!("x" in change || "y" in change)) return;
    // the token moves animated, its position is only final at the end
    await doc.object?.movementAnimationPromise?.catch?.(() => undefined);
    rerender();
  });
  Hooks.on("createToken", rerender);
  Hooks.on("deleteToken", rerender);
  Hooks.on("createWall", rerender);
  Hooks.on("deleteWall", rerender);
  Hooks.on("canvasReady", rerender);
}
