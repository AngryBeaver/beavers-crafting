/**
 * Bodies in Cost (5.6.0): paying a body uses its token up. The mark is a flag on the token document (not its actor:
 * on an unlinked token an actor flag would go into its delta):
 *
 *   flags.beavers-crafting.used = { [key]: { by: [crafter actor uuids], at: world time, name?: recipe name } }
 *
 * key: the shared name of the cost line, else the line's id ("only this recipe", then name is the recipe's name, 5.8.0).
 * Used up: the key is there; per crafter: the crafter is in by.
 *
 * Players can not update tokens they do not own (a dead wolf of the GM), so the mark is then written by the active
 * Gamemaster over the module socket. Without a Gamemaster online such a body can not pay: the crafting does not start.
 * Cheating is not guarded against (Foundry threat model): the socket only writes this flag, never runs code.
 */
import type { Bodies } from "../core/ports.js";
import { Settings } from "../Settings.js";
import { markDeleted } from "../helpers/Compat.js";

const NS = Settings.NAMESPACE;
const FLAG = "used";
const SOCKET = `module.${NS}`;
const TIMEOUT = 10000;

export interface UsedMark {
  by: string[];
  at: number;
  /** the recipe's name when the key is the line's id (5.8.0) */
  name?: string;
}

const i18n = (key: string, data?: object) => game["i18n"].format(`beaversCrafting.body.${key}`, data);

/** a key as flag key: no dots (Foundry would nest them) and no leading "-=" / "==" */
function flagKey(key: string): string {
  return String(key).trim().replace(/\./g, "_").replace(/^[-=]+/, "_") || "_";
}

function tokenDoc(uuid: string): any {
  try {
    const doc = (globalThis as any).fromUuidSync(uuid);
    return doc?.documentName === "Token" ? doc : undefined;
  } catch {
    return undefined;
  }
}

/** the marks of a token document */
export function usedMarks(doc: any): Record<string, UsedMark> {
  return foundry.utils.deepClone(doc?.flags?.[NS]?.[FLAG] ?? {});
}

function isUsed(mark: UsedMark | undefined, crafter: string, perCrafter: boolean): boolean {
  return !!mark && (!perCrafter || (mark.by ?? []).includes(crafter));
}

function canWrite(doc: any): boolean {
  return !!doc?.canUserModify?.(game["user"], "update");
}

/* ---------- writing: here, or by the Gamemaster ---------- */

async function writeUse(doc: any, key: string, crafter: string, perCrafter: boolean, name?: string) {
  const k = flagKey(key);
  const mark = usedMarks(doc)[k];
  if (isUsed(mark, crafter, perCrafter)) throw new Error(i18n("used", { name: doc.name }));
  const by = [...new Set([...(mark?.by ?? []), crafter])];
  const label = name ?? mark?.name;
  await doc.update({ [`flags.${NS}.${FLAG}.${k}`]: { by, at: game["time"].worldTime, ...(label ? { name: label } : {}) } });
}

async function writeUnuse(doc: any, key: string, crafter: string) {
  const k = flagKey(key);
  const mark = usedMarks(doc)[k];
  if (!mark) return;
  const by = (mark.by ?? []).filter((b) => b !== crafter);
  await doc.update(by.length ? { [`flags.${NS}.${FLAG}.${k}.by`]: by } : markDeleted({}, `flags.${NS}.${FLAG}.${k}`));
}

async function writeReset(doc: any, key?: string) {
  if (key === undefined) await doc.update(markDeleted({}, `flags.${NS}.${FLAG}`));
  else await doc.update(markDeleted({}, `flags.${NS}.${FLAG}.${flagKey(key)}`));
}

type Request =
  | { op: "use"; token: string; key: string; crafter: string; perCrafter: boolean; name?: string }
  | { op: "unuse"; token: string; key: string; crafter: string };

const pending = new Map<string, { resolve: () => void; reject: (e: Error) => void; timer: any }>();

function isActiveGM(): boolean {
  return !!game["users"]?.activeGM?.isSelf;
}

async function carryOut(request: Request) {
  const doc = tokenDoc(request.token);
  if (!doc) throw new Error(i18n("gone"));
  if (request.op === "use") await writeUse(doc, request.key, request.crafter, !!request.perCrafter,
    typeof request.name === "string" && request.name ? request.name : undefined);
  else await writeUnuse(doc, request.key, request.crafter);
}

/** here when the user may update the token, else by the active Gamemaster */
async function send(request: Request): Promise<void> {
  if (canWrite(tokenDoc(request.token))) return carryOut(request);
  if (!game["users"]?.activeGM) throw new Error(i18n("needsGM"));
  const id = foundry.utils.randomID();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(i18n("needsGM")));
    }, TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    game["socket"].emit(SOCKET, { type: "body", id, user: game["user"].id, request });
  });
}

/** the socket: the active Gamemaster writes the marks of players, the asking client gets the answer */
export function initBodies() {
  game["socket"]?.on(SOCKET, async (message: any) => {
    if (message?.type === "bodyDone") {
      if (message.user !== game["user"].id) return;
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error) waiting.reject(new Error(message.error));
      else waiting.resolve();
      return;
    }
    if (message?.type !== "body" || !isActiveGM()) return;
    const request = message.request;
    let error: string | undefined;
    try {
      if (!request || typeof request.token !== "string" || typeof request.key !== "string" || typeof request.crafter !== "string"
        || !["use", "unuse"].includes(request.op)) throw new Error("invalid request");
      await carryOut(request);
    } catch (e) {
      error = (e as any)?.message ?? String(e);
    }
    game["socket"].emit(SOCKET, { type: "bodyDone", id: message.id, user: message.user, error });
  });
}

/** the port of the core */
export const foundryBodies: Bodies = {
  check(token, key, crafter, perCrafter) {
    const doc = tokenDoc(token);
    if (!doc) return { ok: false, reason: i18n("gone") };
    if (isUsed(usedMarks(doc)[flagKey(key)], crafter, perCrafter)) return { ok: false, reason: i18n("used", { name: doc.name }) };
    if (!canWrite(doc) && !game["users"]?.activeGM) return { ok: false, reason: i18n("needsGM") };
    return { ok: true };
  },
  use: (token, key, crafter, perCrafter, name) => send({ op: "use", token, key, crafter, perCrafter, name }),
  unuse: (token, key, crafter) => send({ op: "unuse", token, key, crafter }),
};

/* ---------- API and the Gamemaster's reset ---------- */

/** the marks of a token (uuid of the token document): key → who used it and when */
export function usedOf(tokenUuid: string): Record<string, UsedMark> {
  return usedMarks(tokenDoc(tokenUuid));
}

/**
 * takes the marks of a token away (key: only that one), so it can pay again; a Gamemaster or the token's owner.
 * Afterwards the hook "beavers-crafting.resetUsed" (token document, key) runs on this client (5.8.0): a module resets
 * what it keeps with the body.
 */
export async function resetUsed(tokenUuid: string, key?: string): Promise<void> {
  const doc = tokenDoc(tokenUuid);
  if (!doc) throw new Error(i18n("gone"));
  if (!canWrite(doc)) throw new Error(i18n("noReset"));
  await writeReset(doc, key);
  Hooks.callAll(`${NS}.resetUsed`, doc, key);
}

/** whether a token document has marks */
export function hasUsed(doc: any): boolean {
  return Object.keys(doc?.flags?.[NS]?.[FLAG] ?? {}).length > 0;
}
