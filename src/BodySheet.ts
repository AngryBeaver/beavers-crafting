/**
 * The Crafting section of a body's sheet (dnd5e, 5.8.0): the Gamemaster sees what crafting used up on this body (the
 * marks of a body in Cost, src/foundry/bodies.ts) and resets them all. In the sheet's sidebar, like the Loot section
 * of Beaver's Looting; only when the body has marks. Other systems reset in the token menu (src/TokenActions.ts).
 */
import { Settings } from "./Settings.js";
import { resetUsed, usedMarks, type UsedMark } from "./foundry/bodies.js";

const NS = Settings.NAMESPACE;
const SECTION = "bc-body-section";

const i18n = (key: string, data?: object) => game["i18n"].format(`beaversCrafting.body.${key}`, data);

function escape(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/** the token of the body a sheet shows: its own token, or the token of a linked actor on the scene */
function bodyToken(actor: any): any {
  if (actor?.isToken) return actor.token;
  if (!actor?.prototypeToken?.actorLink) return undefined;
  return actor.getActiveTokens?.(true, true)?.[0];
}

/** how long ago in world time: "just now", "5 min ago", "3 h ago", "2 days ago" */
function ago(at: number): string {
  const seconds = Math.max(0, Number(game["time"]?.worldTime ?? 0) - Number(at ?? 0));
  if (seconds < 60) return i18n("ago.now");
  if (seconds < 3600) return i18n("ago.minutes", { n: Math.floor(seconds / 60) });
  if (seconds < 86400) return i18n("ago.hours", { n: Math.floor(seconds / 3600) });
  return i18n("ago.days", { n: Math.floor(seconds / 86400) });
}

function crafterName(uuid: string): string {
  try {
    return (globalThis as any).fromUuidSync(uuid)?.name ?? "?";
  } catch {
    return "?";
  }
}

/** one entry per key: "Harvest: Hunter, Second Hunter" (the recipe's name for a key that is a line's id) */
function lineOf(key: string, mark: UsedMark): string {
  const names = (mark.by ?? []).map(crafterName).join(", ");
  return `<span data-tooltip="${escape(i18n("usedAt", { time: ago(mark.at) }))}">${escape(`${mark.name || key}: ${names}`)}</span>`;
}

function sectionHtml(marks: Record<string, UsedMark>): string {
  const showWho = !!game["settings"].get(NS, Settings.SHOW_WHO);
  const who = showWho ? Object.entries(marks).map(([key, mark]) => lineOf(key, mark)).join(" · ") : "";
  return `<div class="pills-group ${SECTION}">
    <h3 class="icon"><i class="fas fa-scroll"></i><span class="roboto-upper">${escape(i18n("section"))}</span></h3>
    <div class="bc-body-done">${who ? `<div class="bc-body-who">${who}</div>` : ""}<button type="button" data-tooltip="${escape(i18n("resetHint"))}"><i class="fa-solid fa-rotate-left" inert></i> ${escape(i18n("reset"))}</button></div>
  </div>`;
}

/** the sheets of the actor of a token document that are open */
function openSheets(doc: any): any[] {
  return [doc?.actor?.sheet, doc?.baseActor?.sheet].filter((s) => s?.rendered);
}

export function initBodySheet() {
  const render = (app: any, element: HTMLElement | any) => {
    if (!game["user"]?.isGM) return;
    const root: HTMLElement | undefined = element instanceof HTMLElement ? element : element?.[0] ?? app.element;
    const actor = app.document ?? app.actor;
    if (actor?.documentName !== "Actor" || !root) return;
    const sidebar = root.querySelector?.(".sidebar");
    if (!sidebar) return;
    sidebar.querySelector(`.${SECTION}`)?.remove();
    const token = bodyToken(actor);
    const marks = token ? usedMarks(token) : {};
    if (!Object.keys(marks).length) return;
    const holder = document.createElement("div");
    holder.innerHTML = sectionHtml(marks);
    const section = holder.firstElementChild as HTMLElement;
    sidebar.append(section);
    section.querySelector("button")?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      resetUsed(token.uuid).then(
        () => {
          ui.notifications?.info(game["i18n"].format("beaversCrafting.body.resetDone", { name: token.name }));
          app.render();
        },
        (err) => ui.notifications?.error(`Beavers Crafting | ${err?.message ?? err}`));
    });
  };
  Hooks.on("renderActorSheetV2", render);
  Hooks.on("renderActorSheet", render);
  // crafting marks a body while its sheet is open: the section follows
  Hooks.on("updateToken", (doc: any, change: any) => {
    if (!game["user"]?.isGM || !foundry.utils.hasProperty(change ?? {}, `flags.${NS}`)) return;
    for (const sheet of openSheets(doc)) sheet.render();
  });
}
