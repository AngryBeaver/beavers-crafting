import { rerenderItemDirectory, Settings } from "./Settings.js";
import { contentsOf, findSourceChildrenComponents } from "./ContainerHandler.js";
import { markDeleted } from "./helpers/Compat.js";

const NS = Settings.NAMESPACE;
const CONTAINER_ID = `flags.${NS}.containerId`;
/** the picture of each mode: a container still showing one of them gets the other's when the mode changes */
export const MODE_IMG = {
  recipes: "icons/sundries/books/book-worn-brown.webp",
  items: "icons/containers/bags/sack-simple-leather-brown.webp",
};

/**
 * Beaver's Crafting's own container (systems without containers of their own): mode "recipes" (a book) or "items"
 * (a bag). Its contents are items next to it with flags.beavers-crafting.containerId, hidden on the actor sheet and in
 * the item directory.
 */
export class Container {
  item;

  constructor(item) {
    this.item = item;
  }

  static isContainer(item) {
    return foundry.utils.getProperty(item, `flags.${NS}.subtype`) === "container";
  }

  get mode(): "recipes" | "items" {
    return foundry.utils.getProperty(this.item, `flags.${NS}.container.mode`) || "recipes";
  }

  async getContents(): Promise<Component[]> {
    return findSourceChildrenComponents(this.item);
  }

  /**
   * Puts an item into the container: an item next to it (same actor, both in the world) is moved in, any other
   * (another actor, a compendium, the world for a container on an actor) is copied in.
   */
  async addContent(content: any) {
    const container = this.item;
    if (content.id === container.id) {
      ui.notifications?.warn("Beavers Crafting | " + (game as Game).i18n.localize("beaversCrafting.container.notItself"));
      return;
    }
    const sameParent = !content.pack && !container.pack && (content.parent ?? null) === (container.parent ?? null);
    if (sameParent) {
      await content.update({ [CONTAINER_ID]: container.id });
    } else if (!container.parent && content.parent) {
      ui.notifications?.warn("Beavers Crafting | " + (game as Game).i18n.localize("beaversCrafting.container.notFromActor"));
      return;
    } else {
      const data = content.toObject();
      delete data._id;
      foundry.utils.setProperty(data, CONTAINER_ID, container.id);
      if (container.parent) await container.parent.createEmbeddedDocuments("Item", [data]);
      else await (Item as any).createDocuments([data], { pack: container.pack ?? undefined });
    }
    if (!container.parent) rerenderItemDirectory();
  }

  /** takes an item out: it is among the other items again */
  async removeContent(id: string) {
    const content = (await contentsOf(this.item)).find((i) => i.id === id);
    if (content) await content.update(markDeleted({}, CONTAINER_ID));
    if (!this.item.parent) rerenderItemDirectory();
  }

  /** a container still showing the picture of its mode gets the picture of the new mode */
  static preUpdateItem(item, change) {
    if (!Container.isContainer(item)) return;
    const mode = foundry.utils.getProperty(change, `flags.${NS}.container.mode`);
    if (!mode || mode === new Container(item).mode || change.img) return;
    if (Object.values(MODE_IMG).includes(item.img) && MODE_IMG[mode]) change.img = MODE_IMG[mode];
  }

  /** a container with contents is deleted: its contents are moved out or deleted too (setting, or asked) */
  static async preDeleteItem(item, options, userId) {
    if (userId !== (game as Game)?.user?.id) return true;
    if (!Container.isContainer(item)) return true;

    const contents = await contentsOf(item);
    if (contents.length === 0) return true;

    let action = Settings.get(Settings.CONTAINER_CONTENT_HANDLING);
    if (action === "ask") {
      // @ts-ignore
      action = await foundry.applications.api.DialogV2.wait({
        window: { title: (game as Game).i18n.localize("beaversCrafting.container.deleteDialog.title") },
        content: (game as Game).i18n.format("beaversCrafting.container.deleteDialog.content", { name: item.name }),
        buttons: [
          {
            action: "move",
            icon: "fas fa-suitcase",
            label: (game as Game).i18n.localize("beaversCrafting.container.deleteDialog.move"),
            default: true,
          },
          {
            action: "remove",
            icon: "fas fa-trash",
            label: (game as Game).i18n.localize("beaversCrafting.container.deleteDialog.remove"),
          },
        ],
        rejectClose: false,
      });
    }

    const actor = item.parent;
    if (action === "remove") {
      const ids = contents.map((c) => c.id);
      if (actor) await actor.deleteEmbeddedDocuments("Item", ids);
      else await (Item as any).deleteDocuments(ids, { pack: item.pack ?? undefined });
    } else {
      // "move", and a closed dialog: nothing is lost
      const updates = contents.map((c) => markDeleted({ _id: c.id }, CONTAINER_ID));
      if (actor) await actor.updateEmbeddedDocuments("Item", updates);
      else await (Item as any).updateDocuments(updates, { pack: item.pack ?? undefined });
    }
    return true;
  }
}
