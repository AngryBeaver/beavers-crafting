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

/** is token one of the required actor: the same actor, a token made from it, or the same name */
function isOf(token, component: ComponentData): boolean {
  const document = token.document;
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
  const own = actor?.getActiveTokens?.(true) || [];
  const distance = distanceOf(component);
  const found: any[] = [], blocked: any[] = [];
  for (const token of canvas?.tokens?.placeables || []) {
    if (own.includes(token) || !isOf(token, component)) continue;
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
