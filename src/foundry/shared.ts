/**
 * The shared inventory in Foundry (5.7.0, FEATURES #11): which actor it is (world settings), the inventories other
 * modules register (Beaver's Party Stash) and the core's Shared port.
 *
 * Source (setting "Shared inventory"): automatic = the inventory a module registered (none without one), a party actor
 * (in dnd5e the primary party unless the Gamemaster picks one), or none. A user uses it only when it may change it.
 */
import { Settings } from "../Settings.js";
import type { Shared, SharedOrder } from "../core/ports.js";
import type { Crafting, Entry } from "../core/model.js";
import { getActorContentPool } from "../ContainerHandler.js";

/** what crafting did with the shared inventory: a module logs it (who took what) */
export interface SharedMove {
  /** take: a cost paid from it; untake: the cost given back (a failed crafting); give: a result put in; ungive: taken back */
  op: "take" | "untake" | "give" | "ungive";
  /** the actor of the shared inventory */
  actor: any;
  /** the crafting actor; undefined outside a crafting */
  crafter?: any;
  /** the name of the recipe */
  recipe?: string;
  /** items: the ledger entries (name, img, qty, ref = the item's uuid; undo: what was deleted) */
  entries?: Entry[];
  /** money: per currency, always positive */
  money?: Record<string, number>;
}

/** a shared inventory another module brings (game["beavers-crafting"].registerInventory) */
export interface SharedInventoryDefinition {
  /** the module's id */
  id: string;
  /** its name in the setting "Shared inventory" */
  label: string;
  /** its actor; with a crafter: the one this crafter uses (undefined: this crafter has none, e.g. not in the party) */
  actor(crafter?: any): any | undefined;
  /** the items it offers as costs; default: all items of the actor (containers included) */
  items?(): any[];
  /** its coins per currency; default: the system's currency of the actor */
  coins?(): Record<string, number>;
  /** adds money (negative: pays), never exchanged; default: the system's currency of the actor */
  addMoney?(money: Record<string, number>, move: SharedMove): Promise<void>;
  /** called after crafting changed it (also after addMoney), e.g. for a log */
  moved?(move: SharedMove): void | Promise<void>;
}

const uuidSync = (uuid: string): any => (globalThis as any).fromUuidSync?.(uuid);

const registered = new Map<string, SharedInventoryDefinition>();

/** another module brings a shared inventory; the same id again replaces it */
export function registerInventory(definition: SharedInventoryDefinition) {
  if (!definition || typeof definition.id !== "string" || typeof definition.actor !== "function") {
    throw new Error("Beavers Crafting | registerInventory: needs an id and actor()");
  }
  registered.set(definition.id, definition);
  refreshSourceChoices();
}

/** the choices of the setting "Shared inventory": automatic, none, a party actor and each registered module */
function refreshSourceChoices() {
  const setting: any = game["settings"]?.settings?.get(`${Settings.NAMESPACE}.${Settings.SHARED_SOURCE}`);
  if (!setting?.choices) return;
  for (const def of registered.values()) setting.choices[def.id] = def.label;
}

/** the actors the Gamemaster can pick as party actor; "" = the system's party (dnd5e: the primary party) */
export function refreshPartyChoices() {
  const setting: any = game["settings"]?.settings?.get(`${Settings.NAMESPACE}.${Settings.SHARED_PARTY_ACTOR}`);
  if (!setting?.choices) return;
  for (const key of Object.keys(setting.choices)) if (key) delete setting.choices[key];
  const actors = [...(game["actors"]?.contents ?? [])].sort((a: any, b: any) => a.name.localeCompare(b.name));
  for (const actor of actors) setting.choices[actor.id] = actor.name;
}

/** the party actor choices follow the actors of the world */
export function initShared() {
  refreshPartyChoices();
  for (const hook of ["createActor", "deleteActor", "updateActor"]) Hooks.on(hook, () => refreshPartyChoices());
}

function source(): { def?: SharedInventoryDefinition; party?: boolean } {
  const value = Settings.get(Settings.SHARED_SOURCE);
  if (value === "none") return {};
  if (value === "party") return { party: true };
  if (value === "auto") return { def: registered.values().next().value };
  return { def: registered.get(value) };
}

/** the party actor of the setting; none chosen: the system's party (dnd5e: game.actors.party) */
export function partyActor(): any {
  const id = Settings.get(Settings.SHARED_PARTY_ACTOR);
  if (id) return game["actors"]?.get(id);
  return game["actors"]?.party;
}

/** the actor of the shared inventory without a crafter (to recognise it) */
function sharedActor(): { actor?: any; def?: SharedInventoryDefinition } {
  const { def, party } = source();
  try {
    if (def) return { actor: def.actor(), def };
    if (party) return { actor: partyActor() };
  } catch (e) {
    console.error("Beavers Crafting | shared inventory:", e);
  }
  return {};
}

/** the shared inventory of a crafter (an actor document); undefined: none, or this user may not change it */
export function sharedActorOf(crafter: any): any {
  if (!crafter) return undefined;
  const { def, party } = source();
  let actor: any;
  try {
    actor = def ? def.actor(crafter) : party ? partyActor() : undefined;
  } catch (e) {
    console.error("Beavers Crafting | shared inventory:", e);
  }
  if (!actor || actor.uuid === crafter.uuid || !actor.isOwner) return undefined;
  return actor;
}

/**
 * whether an actor is the shared inventory, and the module that brings it. crafting: only for another crafter (the
 * party actor crafting itself pays as any crafter)
 */
export function sharedInfo(actor: any, crafting?: Crafting): { shared: boolean; def?: SharedInventoryDefinition } {
  const s = sharedActor();
  if (!actor || !s.actor || s.actor.uuid !== actor.uuid || crafting?.crafter === actor.uuid) return { shared: false };
  return { shared: true, def: s.def };
}

/** the name to show: "Party Stash", the party actor's name */
export function sharedLabel(uuid: string | undefined): string {
  if (!uuid) return "";
  const actor: any = uuidSync(uuid);
  return actor?.name ?? "";
}

/** the items an actor offers: the shared inventory what its module says, else the content pool */
export function poolOf(actor: any): any[] {
  const { shared, def } = sharedInfo(actor);
  if (shared && def?.items) return def.items();
  return getActorContentPool(actor);
}

export function coinsOf(actor: any): Record<string, number> {
  const { shared, def } = sharedInfo(actor);
  if (shared && def?.coins) return def.coins();
  return beaversSystemInterface.actorCurrenciesGet(actor) ?? {};
}

function moveOf(op: SharedMove["op"], actor: any, crafting: Crafting | undefined, more: Partial<SharedMove>): SharedMove {
  return { op, actor, crafter: crafting ? uuidSync(crafting.crafter) : undefined, recipe: crafting?.recipe?.name, ...more };
}

/** tells the module of the shared inventory what crafting did with it; a failing log never fails the crafting */
export async function notifyMoved(actor: any, op: SharedMove["op"], crafting: Crafting | undefined, more: Partial<SharedMove>) {
  const { shared, def } = sharedInfo(actor, crafting);
  if (!shared || !def?.moved) return;
  try {
    await def.moved(moveOf(op, actor, crafting, more));
  } catch (e) {
    console.error(`Beavers Crafting | ${def.id}: moved`, e);
  }
}

/**
 * money of the shared inventory: never exchanged, its module adds it (or the system's currency). false: the actor is
 * not the shared inventory (the caller pays as usual)
 */
export async function addSharedMoney(actor: any, money: Record<string, number>, crafting: Crafting | undefined, op?: SharedMove["op"]): Promise<boolean> {
  const { shared, def } = sharedInfo(actor, crafting);
  if (!shared) return false;
  const positive = Object.fromEntries(Object.entries(money).map(([c, q]) => [c, Math.abs(q)]));
  op ??= Object.values(money).some((q) => q < 0) ? "take" : "give";
  const move = moveOf(op, actor, crafting, { money: positive });
  if (def?.addMoney) await def.addMoney(money, move);
  else await beaversSystemInterface.actorCurrenciesAdd(actor, money, false);
  await notifyMoved(actor, op, crafting, { money: positive });
  return true;
}

const ORDERS: SharedOrder[] = ["first", "last", "never"];

/** the core's port */
export function sharedPort(): Shared {
  return {
    of(crafter: string) {
      const doc: any = uuidSync(crafter);
      return sharedActorOf(doc)?.uuid;
    },
    order(kind) {
      const value = Settings.get(kind === "money" ? Settings.SHARED_MONEY : Settings.SHARED_ITEMS);
      return ORDERS.includes(value) ? value : "last";
    },
    coins(actor: string) {
      const doc: any = uuidSync(actor);
      return doc ? coinsOf(doc) : {};
    },
    rates() {
      return Object.fromEntries((beaversSystemInterface.configCurrencies ?? []).map((c: any) => [c.id, Number(c.factor) || 0]));
    },
  };
}
