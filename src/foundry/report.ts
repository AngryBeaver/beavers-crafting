/**
 * Which recipes and crafting hooks still use the 4.x API (FEATURES #38, step 4): they work through the compatibility
 * view until 6.0. game["beavers-crafting"].v5.legacyReport() returns the list (and logs it); the GM opens it in the
 * module settings ("Code on the 4.x API").
 */
import { Settings } from "../Settings.js";
import { isHandlerMacro } from "../helpers/RecipeMacro.js";
import { getHookRows } from "../CraftingHooks.js";
import { recipeOfItem } from "./models.js";
import { Recipe } from "../Recipe.js";

export interface LegacyUse {
  /** "recipe" or "hook" (a row of the crafting hooks) */
  type: "recipe" | "hook";
  name: string;
  /** where it is: world, an actor's name, a compendium */
  where: string;
  uuid?: string;
  /** what of 4.x it uses */
  uses: string[];
}

const OLD_HANDLERS = ["requiredChosen", "inputChosen", "resultChosen"];

/** what of the 4.x API this recipe code uses (read from the text, nothing runs) */
export function legacyUsesOf(code: string | undefined): string[] {
  if (!code?.trim()) return [];
  const uses: string[] = [];
  if (!isHandlerMacro(code)) uses.push("macro body");
  for (const name of OLD_HANDLERS) if (new RegExp(`\\b${name}\\s*[(:]`).test(code)) uses.push(name);
  if (/\brecipeData\b/.test(code)) uses.push("recipeData");
  // result.x of 4.x, not info.result.x of the moment check
  if (/(^|[^.\w$])result\s*\.\s*\w+/.test(code)) uses.push("result");
  return uses;
}

/** what of the 4.x arguments a crafting hook row uses */
function hookUsesOf(hook: string, code: string): string[] {
  const uses: string[] = [];
  if (hook === "start" && /\brecipe\b/.test(code)) uses.push("recipe (4.x shape)");
  if (hook === "processed" && /\bdata\s*\.\s*(recipe|result|processed)\b/.test(code)) uses.push("data.recipe / data.result");
  if (hook === "checkResult" && /\bcontext\s*\.\s*crafting\s*\.\s*(result|recipe\s*\.\s*(input|output|required|beaversTests))\b/.test(code)) uses.push("context.crafting (4.x shape)");
  return uses;
}

function isRecipeItem(item: any): boolean {
  return item?.getFlag?.(Settings.NAMESPACE, "subtype") === Settings.RECIPE_SUBTYPE || !!item?.getFlag?.(Settings.NAMESPACE, "recipe");
}

function useOf(item: any, where: string): LegacyUse | undefined {
  try {
    const uses = legacyUsesOf(recipeOfItem(item).code);
    return uses.length ? { type: "recipe", name: item.name, where, uuid: item.uuid, uses } : undefined;
  } catch (e) {
    return { type: "recipe", name: item.name, where, uuid: item.uuid, uses: [`not readable: ${(e as Error).message}`] };
  }
}

/** what is read at the moment: a label and how far the report is */
export type ReportProgress = (label: string, done: number, total: number) => void;

/**
 * world items, the actors' items, the Item compendiums (packs: optional). Of a compendium only its recipes are loaded:
 * the index has the recipe flag (FEATURES #39), loading every document of a system's compendiums took minutes.
 */
export async function legacyReport(options: { packs?: boolean; log?: boolean; progress?: ReportProgress } = {}): Promise<LegacyUse[]> {
  const out: LegacyUse[] = [];
  const add = (use?: LegacyUse) => use && out.push(use);
  const packs = options.packs === false ? [] : [...(game["packs"] ?? [])].filter((pack) => pack.documentName === "Item");
  const total = 2 + packs.length;
  let done = 0;
  const step = (label: string) => options.progress?.(label, done++, total);
  step(game["i18n"].localize("beaversCrafting.legacyReport.world"));
  for (const item of game["items"] ?? []) if (isRecipeItem(item)) add(useOf(item, "world"));
  step(game["i18n"].localize("beaversCrafting.legacyReport.actors"));
  for (const actor of game["actors"] ?? []) {
    for (const item of actor.items ?? []) if (isRecipeItem(item)) add(useOf(item, actor.name));
  }
  for (const pack of packs) {
    step(pack.title ?? pack.collection);
    const ids = pack.index.filter((entry) => Recipe.isRecipe(entry)).map((entry) => entry._id);
    if (!ids.length) continue;
    for (const item of await pack.getDocuments({ _id__in: ids })) if (isRecipeItem(item)) add(useOf(item, pack.title ?? pack.collection));
  }
  options.progress?.("", total, total);
  for (const row of getHookRows()) {
    if (!row.active) continue;
    const uses = hookUsesOf(row.hook, row.code ?? "");
    if (uses.length) out.push({ type: "hook", name: row.name, where: `${game["i18n"].localize("beaversCrafting.craftingHooks.menu.name")}: ${row.hook}${row.module ? ` (${row.module})` : ""}`, uses });
  }
  if (options.log !== false) {
    console.info(`Beavers Crafting | ${out.length} recipes / crafting hooks use the 4.x API (works until 6.0)`);
    if (out.length) console.table(out.map(({ type, name, where, uses }) => ({ type, name, where, uses: uses.join(", ") })));
  }
  return out;
}

/* ---------- the module setting "Code on the 4.x API" ---------- */

const { ApplicationV2, HandlebarsApplicationMixin } = (foundry as any).applications.api;
const Base: any = HandlebarsApplicationMixin(ApplicationV2);

/** the last report of this session: opening the window again shows it at once, "Read again" reads anew */
let kept: { uses: LegacyUse[]; at: Date } | undefined;
let reading: Promise<void> | undefined;
let progress = { label: "", done: 0, total: 1 };

/** the window opens at once and shows what is read; the result is kept for the session */
export class LegacyReportApp extends Base {
  static DEFAULT_OPTIONS = {
    id: "beavers-crafting-legacy-report",
    classes: ["beavers-crafting", "beavers-crafting-legacy-report"],
    window: { title: "beaversCrafting.legacyReport.title", icon: "fas fa-file-code", resizable: true },
    position: { width: 640, height: 520 },
    actions: { reread: LegacyReportApp.reread, open: LegacyReportApp.open },
  };

  static PARTS = { report: { template: "modules/beavers-crafting/templates/legacy-report.hbs", scrollable: [".report-list"] } };

  async _prepareContext() {
    if (!kept) this.read();
    const percent = Math.round((100 * progress.done) / Math.max(1, progress.total));
    return {
      loading: !kept,
      progress: { ...progress, percent },
      uses: (kept?.uses ?? []).map((u) => ({ ...u, uses: u.uses.join(", ") })),
      count: kept?.uses.length ?? 0,
      at: kept ? kept.at.toLocaleTimeString() : "",
    };
  }

  /** reads in the background; the progress is written into the open window without rendering it anew */
  read() {
    reading ??= legacyReport({
      progress: (label, done, total) => {
        progress = { label, done, total };
        this.showProgress();
      },
    }).then((uses) => {
      kept = { uses, at: new Date() };
    }).finally(() => {
      reading = undefined;
      progress = { label: "", done: 0, total: 1 };
      if (this.rendered) this.render();
    });
  }

  showProgress() {
    const el: HTMLElement | null = this.element?.querySelector?.(".report-progress");
    if (!el) return;
    const percent = Math.round((100 * progress.done) / Math.max(1, progress.total));
    el.querySelector<HTMLElement>(".label")!.textContent = progress.label;
    el.querySelector<HTMLElement>(".count")!.textContent = `${progress.done} / ${progress.total}`;
    el.querySelector<HTMLElement>(".bar span")!.style.width = `${percent}%`;
  }

  static reread(this: LegacyReportApp) {
    if (reading) return;
    kept = undefined;
    this.render();
  }

  static async open(_event: Event, target: HTMLElement) {
    const doc: any = await fromUuid(target.dataset.uuid ?? "");
    doc?.sheet?.render(true);
  }
}
