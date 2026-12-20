import { Container } from "./Container.js";
import { rerenderItemDirectory, Settings } from "./Settings.js";
import { markDeleted } from "./helpers/Compat.js";

/**
 * Containers: Beaver's Crafting's own (a loot item with flags.beavers-crafting.subtype "container") and the system's
 * own of dnd5e. The contents are ordinary items next to the container (on the same actor, in the same compendium or in
 * the world) that point to it: flags.beavers-crafting.containerId, dnd5e system.container.
 */

const CONTAINER_ID = `flags.${Settings.NAMESPACE}.containerId`;

export function isBeaversContainer(item: any): boolean {
  return foundry.utils.getProperty(item, `flags.${Settings.NAMESPACE}.subtype`) === "container";
}

export function isDnd5eContainer(item: any): boolean {
  return (game as Game).system.id === "dnd5e" && item?.type === "container";
}

export function isAnyContainer(item: any): boolean {
  return !!item && (isBeaversContainer(item) || isDnd5eContainer(item));
}

/** where a content item keeps the id of its container */
export function contentProperty(container: any): string {
  return isDnd5eContainer(container) ? "system.container" : CONTAINER_ID;
}

/** the items next to a container (same actor, same compendium or the world) */
async function siblingsOf(container: any): Promise<any[]> {
  if (container.parent?.items) return container.parent.items.contents;
  if (container.pack) {
    const pack = (game as Game).packs?.get(container.pack);
    return pack ? await pack.getDocuments() : [];
  }
  return (game as Game).items?.contents ?? [];
}

/** the items in a container */
export async function contentsOf(container: any): Promise<any[]> {
  if (!isAnyContainer(container)) return [];
  const property = contentProperty(container);
  return (await siblingsOf(container)).filter((i) => i.id !== container.id && foundry.utils.getProperty(i, property) === container.id);
}

/** the items in a container, as components (the sheet, the delete dialog) */
export async function findSourceChildrenComponents(container: any): Promise<Component[]> {
  return (await contentsOf(container)).map((child) => beaversSystemInterface.componentFromEntity(child));
}

/**
 * Copies the contents of the container source into the container target (a new one, made from source: a crafted
 * result or a container dropped onto an actor). Returns the ids of the created items, to take them back together
 * with the container.
 */
export async function copyContents(target: any, source: any): Promise<string[]> {
  const contents = await contentsOf(source);
  if (contents.length === 0) return [];
  const property = contentProperty(target);
  const data = contents.map((c) => {
    const d = c.toObject();
    delete d._id;
    foundry.utils.setProperty(d, property, target.id);
    return d;
  });
  const created = target.parent
    ? await target.parent.createEmbeddedDocuments("Item", data)
    : await (Item as any).createDocuments(data, { pack: target.pack ?? undefined });
  if (!target.parent) rerenderItemDirectory();
  return created.map((c) => c.id);
}

/**
 * The items an actor offers to crafting: containers themselves are left out, their contents stay.
 * Items, not components: AnyOf macros get an item, and components are made from the items where needed.
 */
export function getActorContentPool(actor: Actor): Item[] {
  return actor.items.filter((i: any) => !isAnyContainer(i));
}

/**
 * Daily: an item whose container is gone (deleted without the content handling, e.g. by another module) is put back
 * among the other items. World items and the items of every world actor.
 */
export async function runCleanup() {
  if (!(game as Game)?.user?.isGM) return;
  console.log("Beavers Crafting | Running cleanup...");
  await _cleanupItems((game as Game)?.items?.contents || [], undefined);
  for (const actor of (game as Game)?.actors?.contents || []) {
    await _cleanupItems(actor.items.contents, actor);
  }
  console.log("Beavers Crafting | Cleanup finished.");
  Settings.set(Settings.LAST_CLEANUP_TIMESTAMP, Date.now());
}

async function _cleanupItems(items: any[], actor: Actor | undefined) {
  const containerIds = new Set(items.filter((i) => Container.isContainer(i)).map((i) => i.id));
  const updates = items
    .filter((i) => {
      const containerId = foundry.utils.getProperty(i, CONTAINER_ID);
      return containerId && !containerIds.has(containerId);
    })
    .map((i) => markDeleted({ _id: i.id }, CONTAINER_ID));
  if (updates.length === 0) return;
  if (actor) await actor.updateEmbeddedDocuments("Item", updates);
  else await (Item as any).updateDocuments(updates);
}
