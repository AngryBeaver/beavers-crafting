import { Settings } from "../Settings.js";

/**
 * Code written by users: the recipe macro (old and new form), the code of AnyOf and of Script items.
 * Every piece of it is compiled here, and here is decided whether it may run.
 *
 * Behaviour (setting "Player editing of recipes", Settings.RECIPE_EDITING): what the sheets let players change.
 * - locked (default): players only read recipes, AnyOf and Scripts
 * - data: players may change their recipes (costs, results, checks), not code
 * - unlocked: players may change everything, code too
 * It is a standard for honest players, not a protection: a player can always change their items from the console.
 *
 * Protection (isTrustedCode): code a player could have written never runs on a Gamemaster's client, whatever the
 * setting. A Gamemaster's client runs only code from a compendium, code last changed by a Gamemaster (judged by
 * `_stats.lastModifiedBy`, which the server sets) or a copy of such code. On a player's client everything runs: what a
 * player could do there they can do from the console anyway.
 */

export type RecipeEditing = "locked" | "data" | "unlocked";
export type CodeKind = "recipe" | "anyOf" | "script";

const NS = Settings.NAMESPACE;
const AsyncFunction = (async function () {}).constructor as any;

/** where each kind keeps its code on the item */
export const CODE_PATH: { [kind in CodeKind]: string } = {
    recipe: `flags.${NS}.recipe.macro`,
    anyOf: `flags.${NS}.anyOf.macro`,
    script: `flags.${NS}.script.macro`,
};

export class UntrustedCodeError extends Error {
    constructor(name: string) {
        super(game["i18n"].format("beaversCrafting.userCode.untrusted", {name}));
        this.name = "UntrustedCodeError";
    }
}

export function recipeEditing(): RecipeEditing {
    const value = Settings.get(Settings.RECIPE_EDITING);
    return value === "data" || value === "unlocked" ? value : "locked";
}

/** the user may change recipes, AnyOf and Scripts other than their code */
export function mayEditRecipes(user = game["user"]): boolean {
    return !!user?.isGM || recipeEditing() !== "locked";
}

/** the user may change code: the recipe macro, AnyOf and Scripts */
export function mayEditCode(user = game["user"]): boolean {
    return !!user?.isGM || recipeEditing() === "unlocked";
}

/** a function body: (params) => body */
export function compileFunction(params: string[], body: string): (...args) => Promise<any> {
    return new AsyncFunction(...params, body);
}

/** code that is one object, e.g. { check(){}, pay(){} }: the function returns that object */
export function compileObject(params: string[], code: string): (...args) => Promise<any> {
    return new AsyncFunction(...params, `return (\n${code}\n);`);
}

/* ---------- trust ---------- */

const trustCache = new Map<string, boolean>();
const warned = new Set<string>();

/** a document changed: what was trusted may not be any more */
export function clearTrustCache() {
    trustCache.clear();
}

/**
 * throws UntrustedCodeError (and warns once per item) unless the code may run on this client.
 * uuid: the item the code comes from (recipe, AnyOf, Script); name: for the message
 */
export function assertTrustedCode(kind: CodeKind, uuid: string | undefined, code: string, name: string) {
    if (!code || isTrustedCode(kind, uuid, code)) return;
    const key = `${uuid}`;
    if (!warned.has(key)) {
        warned.add(key);
        ui.notifications?.warn(game["i18n"].format("beaversCrafting.userCode.untrusted", {name}));
    }
    throw new UntrustedCodeError(name);
}

/**
 * The code may run on this client when this is not a Gamemaster's client, or the item it comes from has exactly this
 * code and
 * - was last changed by a Gamemaster, or
 * - is in a compendium, or
 * - is a copy (a learned recipe) whose source item has this same code and is trusted itself.
 */
export function isTrustedCode(kind: CodeKind, uuid: string | undefined, code: string): boolean {
    if (!code || !game["user"]?.isGM) return true;
    if (!uuid) return false;
    if (kind === "recipe" && derived.has(`${uuid}\n${code}`)) return true;
    const key = `${kind}\n${uuid}\n${code}`;
    let trusted = trustCache.get(key);
    if (trusted === undefined) {
        trusted = _isTrusted(kind, uuid, code, 0);
        trustCache.set(key, trusted);
    }
    return trusted;
}

function _isTrusted(kind: CodeKind, uuid: string, code: string, depth: number): boolean {
    if (depth > 3) return false;
    // only a Gamemaster or an owner of the pack changes a compendium; a module's packs are shipped code
    if (uuid.startsWith("Compendium.")) return true;
    let doc;
    try {
        doc = (globalThis as any).fromUuidSync(uuid);
    } catch (e) {
        return false;
    }
    if (!doc) return false;
    if (doc.pack) return true;
    if (codeOf(kind, doc) !== code) return false;
    if (isTrustedAuthor(doc._stats?.lastModifiedBy)) return true;
    const source = doc._stats?.duplicateSource || doc._stats?.compendiumSource
        || foundry.utils.getProperty(doc, "flags.core.sourceId");
    if (source) return source !== uuid && _isTrusted(kind, source, code, depth + 1);
    // a world recipe dropped on an actor has no recorded source: the world recipe of that name (see isSameRecipe)
    if (kind === "recipe" && doc.parent) {
        return game["items"].some(i => i.name === doc.name && codeOf(kind, i) === code && _isTrusted(kind, i.uuid, code, depth + 1));
    }
    return false;
}

/**
 * A Macro document (a result of kind "macro"): its uuid comes from the recipe or the stored crafting on the actor,
 * which a player can write. On a Gamemaster's client it runs when it is in a compendium or was last changed by a
 * Gamemaster.
 */
export function isTrustedMacro(macro): boolean {
    if (!macro || !game["user"]?.isGM) return true;
    if (macro.pack || String(macro.uuid ?? "").startsWith("Compendium.")) return true;
    return isTrustedAuthor(macro._stats?.lastModifiedBy);
}

/** throws UntrustedCodeError (and warns once per Macro) unless the Macro may run on this client */
export function assertTrustedMacro(macro) {
    if (isTrustedMacro(macro)) return;
    const key = `${macro.uuid}`;
    if (!warned.has(key)) {
        warned.add(key);
        ui.notifications?.warn(game["i18n"].format("beaversCrafting.userCode.untrusted", {name: macro.name}));
    }
    throw new UntrustedCodeError(macro.name);
}

/* ---------- code that trusted code wrote ---------- */

/**
 * A recipe macro may rewrite the macro of its crafting (beavers-looting: requiredChosen sets recipeData.macro to the
 * macro that finishes the search). The new macro was written by trusted code (the old one, or a start hook, which is
 * module code), so it is trusted for the recipe it came from, in this session.
 */
const derived = new Set<string>();

/** before: the macro before the trusted code ran; after: the macro it left */
export function trustDerivedCode(uuid: string | undefined, before: string, after: string) {
    if (!uuid || !after || after === before) return;
    if (before && !isTrustedCode("recipe", uuid, before)) return;
    derived.add(`${uuid}\n${after}`);
}

/** null: a document from before Foundry 12 that was not changed since, it can not tell */
function isTrustedAuthor(userId: string | null | undefined): boolean {
    if (userId == null) return true;
    return !!game["users"]?.get(userId)?.isGM;
}

export function codeOf(kind: CodeKind, doc): string {
    if (kind === "recipe") return recipeCodeOf(foundry.utils.getProperty(doc, `flags.${NS}.recipe`));
    return foundry.utils.getProperty(doc, CODE_PATH[kind]) || "";
}

/** the code of recipe data: 5.0 keeps it in code, 4.x in macro */
export function recipeCodeOf(recipe): string {
    return (recipe?.version === 5 ? recipe.code : recipe?.macro) || "";
}

/** for the sheets of a Gamemaster: the code of this item would not run, "Trust this code" fixes it */
export function needsTrust(kind: CodeKind, doc): boolean {
    const code = codeOf(kind, doc);
    return !!code && !isTrustedCode(kind, doc.uuid, code);
}

/** a Gamemaster trusts the code as it is: a small change makes them the last one who changed it */
export async function trustCode(doc) {
    await doc.update({[`flags.${NS}.codeTrustedAt`]: Date.now()});
    warned.delete(doc.uuid);
}

/** logs an error of user code; code that was not run because it is not trusted was already announced */
export function logCodeError(label: string, err) {
    if (err instanceof UntrustedCodeError) {
        console.warn(`Beavers Crafting | ${label}: ${err.message}`);
        return;
    }
    console.error(`Beavers Crafting | ${label}:`, err);
}
