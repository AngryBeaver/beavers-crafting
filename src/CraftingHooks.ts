import { Settings } from "./Settings.js";
import { CraftingHooksConfig } from "./apps/CraftingHooksConfig.js";

/** a macro that runs on a crafting hook, configured in the settings "Crafting hooks" */
export interface CraftingHookRow {
  /** the id of the row */
  name: string;
  /** a key of CRAFTING_HOOKS */
  hook: string;
  active: boolean;
  /** body of an async function, its arguments are the hook's params */
  code: string;
  description: string;
  /** rows shipped with the module: a newer version replaces the stored row */
  version?: number;
}

/** the hooks a row can run on, with the names its macro gets the hook's arguments as */
export const CRAFTING_HOOKS: Record<string, { params: string[] }> = {
  start: { params: ["recipe", "actor"] },
  checkResult: { params: ["context"] },
  processed: { params: ["data"] },
  preLearn: { params: ["actor", "item"] },
  forget: { params: ["actor", "item"] },
};

const SETTING = "craftingHooks";
const MENU = "craftingHooksMenu";
const builtins: CraftingHookRow[] = [];
const AsyncFunction = (async function () {}).constructor as any;

/** a row shipped with the module, e.g. Lucky for dnd5e; active unless the GM disabled it */
export function addBuiltinHook(row: CraftingHookRow) {
  builtins.push(row);
}

export function isBuiltin(name: string): boolean {
  return builtins.some((b) => b.name === name);
}

/** the rows as they run: the stored rows, with the built-in rows the module ships merged in */
export function getHookRows(): CraftingHookRow[] {
  const stored = storedRows();
  const rows = stored.map((row) => {
    const builtin = builtins.find((b) => b.name === row.name);
    return builtin && (row.version ?? 0) < (builtin.version ?? 0) ? { ...builtin, active: row.active } : row;
  });
  for (const builtin of builtins) {
    if (!stored.some((row) => row.name === builtin.name)) rows.push({ ...builtin });
  }
  return rows;
}

/** stores the row, replacing the row named oldName (or row.name) */
export async function saveHookRow(row: CraftingHookRow, oldName = row.name) {
  const builtin = builtins.find((b) => b.name === row.name);
  const saved = builtin ? { ...row, version: builtin.version } : row;
  const rows = storedRows().filter((r) => r.name !== oldName && r.name !== row.name);
  await game["settings"].set(Settings.NAMESPACE, SETTING, [...rows, saved]);
}

/** deletes the row; a built-in row goes back to the module's version */
export async function deleteHookRow(name: string) {
  await game["settings"].set(Settings.NAMESPACE, SETTING, storedRows().filter((r) => r.name !== name));
}

/** true when a built-in row differs from what the module ships */
export function isChanged(row: CraftingHookRow): boolean {
  const builtin = builtins.find((b) => b.name === row.name);
  return !!builtin && ["hook", "active", "code", "description"].some((key) => builtin[key] !== row[key]);
}

function storedRows(): CraftingHookRow[] {
  const rows = game["settings"].get(Settings.NAMESPACE, SETTING);
  return Array.isArray(rows) ? rows : [];
}

export function initCraftingHooks() {
  game["settings"].register(Settings.NAMESPACE, SETTING, {
    scope: "world",
    config: false,
    default: [],
    type: Array,
  });
  game["settings"].registerMenu(Settings.NAMESPACE, MENU, {
    name: game["i18n"].localize("beaversCrafting.craftingHooks.menu.name"),
    label: game["i18n"].localize("beaversCrafting.craftingHooks.menu.label"),
    hint: game["i18n"].localize("beaversCrafting.craftingHooks.menu.hint"),
    icon: "fas fa-link",
    restricted: true,
    type: CraftingHooksConfig,
  });
  for (const key of Object.keys(CRAFTING_HOOKS)) {
    Hooks.on(`${Settings.NAMESPACE}.${key}`, (...args) => runHookRows(key, args));
  }
}

/**
 * Runs the active rows of the hook. Foundry does not wait for them;
 * on checkResult the crafting does, through context.waitFor.
 */
function runHookRows(key: string, args: unknown[]) {
  for (const row of getHookRows()) {
    if (!row.active || row.hook !== key) continue;
    const run = runRow(row, args);
    if (key === "checkResult") (args[0] as any).waitFor(run);
  }
}

async function runRow(row: CraftingHookRow, args: unknown[]) {
  try {
    await new AsyncFunction(...CRAFTING_HOOKS[row.hook].params, row.code)(...args);
  } catch (e) {
    console.error(`Beavers Crafting | crafting hook "${row.name}":`, e);
    ui.notifications?.error(game["i18n"].format("beaversCrafting.craftingHooks.failed", { name: row.name, error: e.message }));
  }
}
