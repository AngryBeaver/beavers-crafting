/**
 * The ports of the 5.0 core in Foundry (design 6): items and money through Beaver's System Interface, Script and
 * AnyOf items, actors next to me, roll tables, checks with the hook beavers-crafting.checkResult, the actor flag as store.
 */
import type { CheckDef, Crafting, Entry, Ingredient, Section } from "../core/model.js";
import type { ChoiceOption, Code, Ports } from "../core/ports.js";
import { Settings } from "../Settings.js";
import { Script } from "../Script.js";
import { AnyOf } from "../AnyOf.js";
import { Container } from "../Container.js";
import { dnd5eCopyContent, getActorContentPool } from "../ContainerHandler.js";
import { anyOfActorCandidates, checkNearbyActor, tokenCandidate } from "../NearbyActor.js";
import { callCheckResultHook } from "../CheckResultHook.js";
import { markReplaced } from "../helpers/Compat.js";
import { legacyHooks, legacyRecipe, recipeCode, withDocs } from "./code.js";
import { contextFor } from "../core/ctx.js";

const NS = Settings.NAMESPACE;

/** the actor document of a uuid (world actor or the actor of an unlinked token) */
export function actorOf(uuid: string): any {
  const doc = (globalThis as any).fromUuidSync(uuid);
  if (!doc) throw new Error(`Beavers Crafting | actor ${uuid} not found`);
  return doc;
}

/** the BSA component of an ingredient: the stored one (old recipes) or one made from ref, name and img */
export function componentOf(ing: Pick<Ingredient, "kind" | "ref" | "qty" | "name" | "img" | "data">, quantity = ing.qty): Component {
  const stored = ing.data?.component;
  const component = beaversSystemInterface.componentCreate(
    stored ? { ...stored, quantity } : { type: "Item", uuid: ing.ref, id: ing.ref.split(".").pop(), name: ing.name, img: ing.img, quantity },
  );
  // a result with flags of its own (ctx.results.add({ …, data: { flags } })): the created item gets them (5.3.2)
  if (ing.data?.flags) (component as any).flags = foundry.utils.mergeObject((component as any).flags ?? {}, ing.data.flags, { inplace: false });
  return component;
}

/** a BSA component as ingredient (candidates, table results) */
export function ingredientOf(component: Component, kind = "item"): Ingredient {
  return {
    kind,
    ref: component.uuid ?? component.id,
    qty: Number(component.quantity) || 1,
    name: component.name,
    img: component.img,
    data: { component: { ...component } },
  };
}

/** a result is marked as crafted, by whom (separate crafted items, see main.js) */
function crafted(component: Component, actor: any) {
  foundry.utils.setProperty(component, `flags.${NS}.isCrafted`, true);
  foundry.utils.setProperty(component, `flags.${NS}.crafted`, { byId: actor.id, byName: actor.name });
}

/** containers do not stack: a fresh name makes BSA create a new one */
async function noContainerStacking(components: Component[]) {
  for (const component of components) {
    const item = await component.getEntity().catch(() => undefined);
    if (item && Container.isContainer(item)) component.name = "container" + foundry.utils.randomID();
  }
}

export function foundryPorts(code: Code = recipeCode): Ports {
  return {
    hooks: legacyHooks,
    inventory: {
      count(actor, ing) {
        return beaversSystemInterface.itemListComponentFind(getActorContentPool(actorOf(actor)), componentOf(ing)).quantity;
      },
      async take(actor, entries: Entry[]) {
        const doc = actorOf(actor);
        const change = await beaversSystemInterface.actorComponentListAdd(doc, entries.map((e) => componentOf(e, -e.qty)));
        // the exact item that was deleted, to give it back as it was
        return entries.map((e) => {
          const component = componentOf(e);
          const deleted = (change.delete ?? []).find((d) => component.isSame(d as any));
          return deleted ? { restore: deleted } : {};
        });
      },
      async give(actor, entries: Entry[]) {
        const doc = actorOf(actor);
        const components = entries.map((e) => {
          const component = componentOf(e);
          crafted(component, doc);
          return component;
        });
        await noContainerStacking(components);
        const change = await beaversSystemInterface.actorComponentListAdd(doc, components);
        await dnd5eCopyContent(components, change);
        return entries.map((e, i) => ({ component: { ...components[i] } }));
      },
      async untake(actor, entries: Entry[]) {
        const components = entries.map((e) => {
          const component = beaversSystemInterface.componentCreate(e.undo?.restore ?? componentOf(e));
          component.quantity = e.qty;
          return component;
        });
        await beaversSystemInterface.actorComponentListAdd(actorOf(actor), components);
      },
      async ungive(actor, entries: Entry[]) {
        const components = entries.map((e) => {
          const component = beaversSystemInterface.componentCreate(e.undo?.component ?? componentOf(e));
          component.quantity = -e.qty;
          return component;
        });
        await beaversSystemInterface.actorComponentListAdd(actorOf(actor), components);
      },
      canAdd(actor, money) {
        return beaversSystemInterface.actorCurrenciesCanAdd(actorOf(actor), money);
      },
      async addMoney(actor, money) {
        // @ts-ignore the exchange argument exists since BSA 2.x
        await beaversSystemInterface.actorCurrenciesAdd(actorOf(actor), money, Settings.get(Settings.CURRENCY_EXCHANGE));
      },
    },
    scripts: {
      async check(ref, actor, qty, crafting) {
        const script = await scriptOf(ref);
        if (!script) return { ok: false, reason: ref };
        return script.check(actorOf(actor), legacyRecipe(crafting?.recipe), qty);
      },
      async pay(ref, actor, qty, crafting) {
        const script = await scriptOf(ref);
        if (!script) throw new Error(game["i18n"].format("beaversCrafting.script.missing", { name: ref }));
        await script.run("pay", actorOf(actor), legacyRecipe(crafting?.recipe), qty);
      },
      async refund(ref, actor, qty, crafting) {
        const script = await scriptOf(ref);
        if (!script) throw new Error(game["i18n"].format("beaversCrafting.script.missing", { name: ref }));
        await script.run("refund", actorOf(actor), legacyRecipe(crafting?.recipe), qty);
      },
    },
    matcher: {
      async candidates(ing, actor, section?: Section) {
        const item = await fromUuid(ing.ref).catch(() => undefined);
        if (!item) return [];
        const anyOf = new AnyOf(item);
        const component = componentOf(ing);
        if (anyOf.target === "actors") {
          const tokens = await anyOfActorCandidates(anyOf, component, actorOf(actor));
          return tokens.map((c) => ({ ...ingredientOf(c, "actor"), qty: 1 }));
        }
        const pool = section === "results" ? game["items"].contents : getActorContentPool(actorOf(actor));
        return (await anyOf.filter(pool)).map((c) => ingredientOf(c));
      },
    },
    nearby: {
      check(ing, actor) {
        return checkNearbyActor(componentOf(ing, ing.data?.component?.quantity ?? 1), actorOf(actor));
      },
    },
    tables: {
      async roll(ing) {
        const table: any = await fromUuid(ing.ref);
        if (!table) throw new Error(game["i18n"].localize("beaversCrafting.crafting-app.errors.tableNotFound") + ing.name);
        const out: Ingredient[] = [];
        for (let i = 0; i < ing.qty; i++) {
          const rolled = await table.roll();
          for (const r of rolled.results) {
            const uuid = r.documentUuid ?? (r.documentCollection && r.documentId ? `${r.documentCollection.includes(".") ? "Compendium." : ""}${r.documentCollection}.${r.documentId}` : undefined);
            const item = uuid ? await fromUuid(uuid) : undefined;
            if (!item) throw new Error(game["i18n"].localize("beaversCrafting.crafting-app.errors.tableItemNotFound") + r.name);
            const component = beaversSystemInterface.componentFromEntity(item);
            const same = out.find((o) => componentOf(o).isSame(component));
            if (same) same.qty += component.quantity || 1;
            else out.push(ingredientOf(component));
          }
        }
        return out;
      },
    },
    checks: {
      label(check: CheckDef) {
        return testOf(check).render();
      },
      async roll(crafting: Crafting, check: CheckDef) {
        const actor = actorOf(crafting.crafter);
        const initiator = { userId: game["user"].id, actorId: actor.id || "", sceneId: canvas?.scene?.id || "" };
        const progress = {
          hits: crafting.checks.hits,
          fails: crafting.checks.fails,
          maxHits: (crafting.recipe.checks?.steps ?? []).reduce((s, st) => s + st.hits, 0),
          maxFails: crafting.recipe.checks?.fails ?? 0,
        };
        const result = await callCheckResultHook(
          // name and img as in 4.x (the Lucky row and other listeners show them); recipe, checks and data are the crafting's own
          { actor, crafting: { ...crafting, name: crafting.recipe.name, img: crafting.recipe.img }, check: check as any, progress, ctx: withDocs(contextFor(crafting)) },
          () => testOf(check).action(initiator),
        );
        return result;
      },
    },
    code,
    store: {
      async save(crafting: Crafting) {
        const actor = actorOf(crafting.crafter);
        const key = crafting.id.replace(/\./g, "-");
        await actor.update({ flags: { [NS]: { crafting: markReplaced({}, key, foundry.utils.deepClone(crafting)) } } });
      },
    },
    choose: {
      async pick(options: ChoiceOption[]) {
        // keys from 1, as 4.x had them (the ids of the "or" checks): code that picks by key keeps working
        const choices = Object.fromEntries(options.map((o, i) => [String(i + 1), { text: o.name, img: o.img }]));
        const key = await beaversSystemInterface.uiDialogSelect({ choices });
        if (key === undefined || key === null || key === "") return undefined;
        const index = Number(key) - 1;
        return options[index] ? index : undefined;
      },
    },
    clock: { now: () => game["time"].worldTime },
    warn: (message) => void ui.notifications?.warn(message),
    text: (key, values) => (values ? game["i18n"].format(key, values) : game["i18n"].localize(key)),
  };
}

function testOf(check: CheckDef) {
  return beaversSystemInterface.testClasses[check.type].create(check.data);
}

async function scriptOf(ref: string): Promise<Script | undefined> {
  const item = await beaversSystemInterface.uuidToDocument(ref).catch(() => undefined);
  return item && Script.isScript(item) ? new Script(item) : undefined;
}
