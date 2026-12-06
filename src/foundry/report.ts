/**
 * Which recipes and crafting hooks still use the 4.x API (FEATURES #38, step 4): they work through the compatibility
 * view until 6.0. game["beavers-crafting"].v5.legacyReport() returns the list (and logs it); the GM opens it in the
 * module settings ("Code on the 4.x API").
 */
import { Settings } from "../Settings.js";
import { isHandlerMacro } from "../helpers/RecipeMacro.js";
import { getHookRows } from "../CraftingHooks.js";
import { recipeOfItem } from "./models.js";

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

/** world items, the actors' items, the Item compendiums (packs: optional, they are loaded) */
export async function legacyReport(options: { packs?: boolean; log?: boolean } = {}): Promise<LegacyUse[]> {
  const out: LegacyUse[] = [];
  const add = (use?: LegacyUse) => use && out.push(use);
  for (const item of game["items"] ?? []) if (isRecipeItem(item)) add(useOf(item, "world"));
  for (const actor of game["actors"] ?? []) {
    for (const item of actor.items ?? []) if (isRecipeItem(item)) add(useOf(item, actor.name));
  }
  if (options.packs !== false) {
    for (const pack of game["packs"] ?? []) {
      if (pack.documentName !== "Item") continue;
      for (const item of await pack.getDocuments()) if (isRecipeItem(item)) add(useOf(item, pack.title ?? pack.collection));
    }
  }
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

/** the module setting: a window with the report */
export class LegacyReportApp extends FormApplication {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      title: game["i18n"].localize("beaversCrafting.legacyReport.title"),
      template: "modules/beavers-crafting/templates/legacy-report.hbs",
      width: 640,
      height: 520,
      resizable: true,
      classes: ["beavers-crafting", "legacy-report"],
    });
  }

  async getData(): Promise<any> {
    const uses = await legacyReport();
    return { uses: uses.map((u) => ({ ...u, uses: u.uses.join(", ") })), count: uses.length };
  }

  activateListeners(html) {
    super.activateListeners(html);
    html.find("[data-uuid]").on("click", async (e) => {
      const doc: any = await fromUuid($(e.currentTarget).data("uuid"));
      doc?.sheet?.render(true);
    });
  }

  async _updateObject() {}
}
