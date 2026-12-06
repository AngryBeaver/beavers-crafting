/**
 * The Relay port in Foundry (FEATURES #10, design 6): what a crafting changes on an actor the user does not own (an
 * item stolen from a dead wolf, a coin given to a merchant) is carried out by the client of the active Gamemaster,
 * over the module socket. The Gamemaster carries out only items and money (no Script or Macro runs as GM), only for a
 * user who owns the crafting actor, and only while the world setting "Gamemaster carries out changes" is on.
 */
import type { Crafting, Entry } from "../core/model.js";
import type { Relay } from "../core/ports.js";
import { getKind } from "../core/kinds.js";
import { Settings } from "../Settings.js";

const SOCKET = `module.${Settings.NAMESPACE}`;
const TIMEOUT = 30_000;
/** what the GM carries out for a player */
const RELAYED_KINDS = ["item", "money"];

interface Request {
  type: "relay";
  id: string;
  /** the user who should get the answer */
  to?: string;
  from?: string;
  mode: "apply" | "revert";
  entries: Entry[];
  crafting: Crafting;
}

interface Answer {
  type: "relayed";
  id: string;
  to: string;
  undos?: any[];
  error?: string;
}

const waiting = new Map<string, { resolve: (undos: any) => void; reject: (e: Error) => void; timer: any }>();
let portsOf: () => any = () => undefined;

function doc(uuid: string): any {
  try {
    return (globalThis as any).fromUuidSync(uuid);
  } catch {
    return undefined;
  }
}

/** carries the entries out here (the GM's client, or a user who owns the actor) */
async function carryOut(mode: "apply" | "revert", entries: Entry[], crafting: Crafting) {
  const kind = getKind(entries[0].kind);
  const ports = portsOf();
  if (mode === "apply") return kind.apply!(entries, ports, crafting);
  await kind.revert?.(entries, ports, crafting);
  return undefined;
}

/** why the GM refuses a request; undefined: it is carried out */
function refusal(request: Request, userId: string): string | undefined {
  if (!Settings.get(Settings.RELAY_CHANGES)) return "the setting 'Gamemaster carries out changes' is off";
  const user = game["users"].get(userId);
  const crafter = doc(request.crafting?.crafter);
  if (!user || !crafter) return "unknown user or crafter";
  if (!crafter.testUserPermission(user, "OWNER")) return `${user.name} does not own ${crafter.name}`;
  if (!request.entries?.length || request.entries.some((e) => !RELAYED_KINDS.includes(e.kind))) return "only items and money are carried out";
  const actor = request.entries[0].actor;
  if (request.entries.some((e) => e.actor !== actor) || !doc(actor)) return "unknown actor";
  return undefined;
}

async function onMessage(message: Request | Answer, userId: string) {
  if (message?.type === "relayed") {
    if (message.to !== game["user"].id) return;
    const wait = waiting.get(message.id);
    if (!wait) return;
    waiting.delete(message.id);
    clearTimeout(wait.timer);
    if (message.error) wait.reject(new Error(message.error));
    else wait.resolve(message.undos);
    return;
  }
  if (message?.type !== "relay" || !game["users"].activeGM?.isSelf) return;
  const sender = message.from ?? userId;
  const answer: Answer = { type: "relayed", id: message.id, to: sender };
  const refused = refusal(message, sender);
  if (refused) {
    console.warn(`Beavers Crafting | relay refused: ${refused}`);
    answer.error = refused;
  } else {
    try {
      const actor = doc(message.entries[0].actor);
      console.info(`Beavers Crafting | relay for ${game["users"].get(sender)?.name}: ${message.mode} ${message.entries.map((e) => `${e.op} ${e.qty} ${e.name}`).join(", ")} on ${actor?.name}`);
      answer.undos = await carryOut(message.mode, message.entries, message.crafting);
    } catch (e) {
      answer.error = (e as Error)?.message ?? String(e);
    }
  }
  game["socket"].emit(SOCKET, answer);
}

export const foundryRelay: Relay = {
  owns(actor: string) {
    const d = doc(actor);
    // unknown: tried here, Foundry refuses what is not allowed
    return !d || !!d.isOwner;
  },
  available() {
    return !!game["users"].activeGM && !!Settings.get(Settings.RELAY_CHANGES);
  },
  async run(mode, entries, crafting) {
    if (game["users"].activeGM?.isSelf) return carryOut(mode, entries, crafting);
    if (!this.available()) throw new Error(game["i18n"].localize("beaversCrafting.v5.needsGM"));
    const id = foundry.utils.randomID();
    const request: Request = { type: "relay", id, from: game["user"].id, mode, entries, crafting };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(game["i18n"].localize("beaversCrafting.v5.relayTimeout")));
      }, TIMEOUT);
      waiting.set(id, { resolve, reject, timer });
      game["socket"].emit(SOCKET, request);
    });
  },
};

/** listens on the socket; ports: the ports the GM carries the entries out with */
export function initRelay(ports: () => any) {
  portsOf = ports;
  game["socket"].on(SOCKET, (message, userId) => void onMessage(message, userId));
}
