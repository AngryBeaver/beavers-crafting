// Old recipe copies in the world (5.1.4). A world recipe with the name of a compendium recipe replaces it (5.1.0),
// also for players who can't see it. After an update the recipes imported before are old copies: the active
// Gamemaster is asked on every login whether to delete them, until they answer (delete or keep) for that version.
// Checked: the compendiums of Beaver's Crafting and of every active module that declares in its module.json
//   "flags": { "beavers-crafting": { "outdatedCheck": true } }
// One dialog for all of them, grouped by module.

const NS = "beavers-crafting";
const SETTING = "recipesCheckedFor"; // { moduleId: version answered }

const isRecipe = (data) => foundry.utils.getProperty(data, `flags.${NS}.subtype`) === "Recipe";
const recipeOf = (data) => foundry.utils.getProperty(data, `flags.${NS}.recipe`) ?? {};
const sourceOf = (item) => item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "";
/** Compendium.<package>.<pack>.Item.<id> (sourceId of Foundry 11: without "Item") -> <package>.<pack>.<id> */
const sourceKey = (source) => {
  const parts = source.split(".");
  return `${parts[1]}.${parts[2]}.${parts.at(-1)}`;
};

export function initOutdatedRecipes() {
  Hooks.once("init", () => {
    game.settings.register(NS, SETTING, { scope: "world", config: false, type: Object, default: {} });
  });
  Hooks.once("ready", () => {
    if (!game.users.activeGM?.isSelf) return;
    ask().catch((e) => console.error("Beavers Crafting | old recipe copies:", e));
  });
}

/** Beaver's Crafting and the active modules that ask for the check */
function watchedModules() {
  return [game.modules.get(NS), ...game.modules.filter((m) => m.active && m.id !== NS && m.flags?.[NS]?.outdatedCheck)].filter(Boolean);
}

/**
 * the recipes of the module's compendiums (those of this world's system), by name and by source (pack and id).
 * Right after the login the index of a compendium has no flags: indexed here with the recipe flag (small packs, once).
 */
async function packRecipes(module) {
  const byName = new Map();
  const bySource = new Map();
  for (const pack of game.packs) {
    if (pack.metadata.packageName !== module || pack.documentName !== "Item") continue;
    const index = await pack.getIndex({ fields: [`flags.${NS}.subtype`] });
    const ids = index.filter(isRecipe).map((entry) => entry._id);
    if (!ids.length) continue;
    for (const doc of await pack.getDocuments({ _id__in: ids })) {
      byName.set(doc.name, doc);
      bySource.set(`${pack.collection}.${doc.id}`, doc);
    }
  }
  return { byName, bySource };
}

/** the items that are old copies: imported from these compendiums (or of the same name) and not the same recipe */
function oldCopies(items, module, recipes) {
  const out = [];
  for (const item of items) {
    if (!isRecipe(item)) continue;
    const source = sourceOf(item);
    const fromModule = source.startsWith(`Compendium.${module}.`);
    // imported from another compendium (another module): not this module's
    if (!fromModule && source.startsWith("Compendium.")) continue;
    const original = fromModule ? recipes.bySource.get(sourceKey(source)) : recipes.byName.get(item.name);
    if (!original) continue; // no longer in the compendium: not ours to judge
    if (!foundry.utils.objectsEqual(recipeOf(item), recipeOf(original))) out.push(item);
  }
  return out;
}

async function ask() {
  const checked = { ...(game.settings.get(NS, SETTING) ?? {}) };
  const todo = watchedModules().filter((m) => checked[m.id] !== m.version);
  if (!todo.length) return;
  const done = async () => {
    for (const m of todo) checked[m.id] = m.version;
    await game.settings.set(NS, SETTING, checked);
  };

  const actorItems = game.actors.contents.flatMap((a) => [...a.items]);
  const groups = [];
  let onActors = 0;
  for (const module of todo) {
    const recipes = await packRecipes(module.id);
    if (!recipes.byName.size) continue;
    const world = oldCopies(game.items, module.id, recipes);
    if (!world.length) continue;
    groups.push({ module, world });
    onActors += oldCopies(actorItems, module.id, recipes).length;
  }
  if (!groups.length) return done();

  const all = groups.flatMap((g) => g.world);
  const one = all.length === 1;
  const t = (key, data) => game.i18n.format(`beaversCrafting.outdated.${key}`, data ?? {});
  const escape = foundry.utils.escapeHTML;
  const lists = groups
    .map(({ module, world }) => {
      const items = world
        .map((i) => `<li>${escape(i.name)}${i.folder ? ` <span class="hint">(${escape(i.folder.name)})</span>` : ""}</li>`)
        .join("");
      return `<h4 style="margin: 0.5em 0 0.2em;">${escape(module.title)} ${escape(module.version)}</h4><ul style="margin: 0;">${items}</ul>`;
    })
    .join("");
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: t("title") },
    position: { width: 480 },
    content: `<p>${t("intro")}</p><div class="beavers-outdated-list" style="max-height: 40vh; overflow-y: auto;">${lists}</div>`
      + (onActors ? `<p>${t(onActors === 1 ? "actorsOne" : "actors", { count: onActors })}</p>` : ""),
    buttons: [
      { action: "delete", label: t(one ? "deleteOne" : "delete"), icon: "fas fa-trash", default: true },
      { action: "keep", label: t(one ? "keepOne" : "keep"), icon: "fas fa-check" },
    ],
    rejectClose: false,
  });
  // closed without an answer: asked again at the next login
  if (answer === "delete") {
    await Item.deleteDocuments(all.map((i) => i.id));
    ui.notifications.info(t(one ? "deletedOne" : "deleted", { count: all.length }));
  }
  if (answer === "delete" || answer === "keep") await done();
}
