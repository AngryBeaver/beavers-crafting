/**
 * game["beavers-crafting"].Crafting in 5.0 (FEATURES #38, step 3): the 4.x calls keep working on the 5.0 engine
 * until 6.0.
 *   new Crafting(storedData, actor)        → getChatData(), continueCrafting(), status, isFinished
 *   (await Crafting.from(actor, uuid)).craft()          → a result with hasError()
 *   (await Crafting.fromRecipe(actor, recipe)).craft()  → the same for a 4.x Recipe (e.g. changed by code)
 * Stored data of 4.x and of 5.0 are both read (CraftingModel).
 */
import type { Crafting } from "../core/model.js";
import { craftingOfData } from "./models.js";
import { chatDataOf } from "./view.js";
import { Settings } from "../Settings.js";
import { craftRecipe } from "./api.js";

const api = () => game[Settings.NAMESPACE].v5;

async function actorOf(actor: any) {
  if (typeof actor !== "string") return actor;
  return game["actors"].get(actor) ?? (await fromUuid(actor.includes(".") ? actor : `Actor.${actor}`));
}

/** what 4.x craft() returned, enough for the callers we know: hasError() */
function resultOf(res: { crafting?: Crafting; refused?: unknown }) {
  const failed = !res.crafting || res.crafting.status === "failed";
  return {
    hasError: () => failed,
    _hasException: !res.crafting || res.crafting.failure?.reason === "code",
    crafting: res.crafting,
  };
}

/** a crafting about to start: craft() plans and runs it */
class PendingCrafting {
  constructor(private actor: any, private recipeUuid?: string, private recipe?: any) {}
  status?: string;
  crafting?: Crafting;
  async craft() {
    const res = this.recipe
      ? await craftRecipe(this.actor.uuid, this.recipe)
      : await api().craft(this.actor.uuid, this.recipeUuid!);
    this.crafting = res.crafting;
    this.status = res.crafting?.status ?? "refused";
    return resultOf(res);
  }
}

export class CraftingFacade {
  v5: Crafting;
  actor: any;

  /** a crafting stored on the actor (flag crafting.<key>), 4.x or 5.0 */
  constructor(data: any, actor: any) {
    this.actor = actor;
    const key = data?.version === 5 ? data.id : String(data?.uuid ?? "").replace(/\./g, "-") || undefined;
    this.v5 = craftingOfData(data, actor.uuid, key);
  }

  get name() {
    return this.v5.recipe.name;
  }
  get img() {
    return this.v5.recipe.img;
  }
  get status() {
    return this.v5.status;
  }
  get isFinished() {
    return this.v5.status !== "running";
  }
  getChatData() {
    return chatDataOf(this.v5);
  }
  /** the next check (or the end) */
  async continueCrafting() {
    const { crafting } = await api().rollCheck(this.actor.uuid, this.v5.id);
    this.v5 = crafting;
    return crafting;
  }

  static async from(actor: any, uuid: string) {
    return new PendingCrafting(await actorOf(actor), uuid);
  }
  static async fromRecipe(actor: any, recipe: any) {
    return new PendingCrafting(await actorOf(actor), undefined, recipe);
  }
}
