/**
 * The ports of the 5.0 core in Foundry (design 6): items and money through Beaver's System Interface, Script and
 * AnyOf items, actors next to me, roll tables, checks with the hook beavers-crafting.checkResult, the actor flag as store.
 */
import type { CheckDef, Crafting, Entry, Ingredient, Section } from "../core/model.js";
import type { ChoiceOption, Code, Ports } from "../core/ports.js";
import { Settings } from "../Settings.js";
import { Script } from "../Script.js";
import { AnyOf } from "../AnyOf.js";
import { copyContents, getActorContentPool, isAnyContainer } from "../ContainerHandler.js";
import { anyOfActorCandidates, checkNearbyActor, nearbyActorCandidates, tokenCandidate, vouchedActorCandidates, vouchedActorFits, vouchedAnyOfCandidates } from "../NearbyActor.js";
import { foundryBodies } from "./bodies.js";
import { callCheckResultHook } from "../CheckResultHook.js";
import { markDeleted, markReplaced } from "../helpers/Compat.js";
import { legacyHooks, legacyRecipe, recipeCode, withDocs } from "./code.js";
import { contextFor } from "../core/ctx.js";
import { addSharedMoney, notifyMoved, poolOf, sharedActorOf, sharedPort } from "./shared.js";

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

/** a token as "actor next to you" ingredient: data.token is the uuid of its token document (5.6.0) */
function tokenIngredient(component: Component): Ingredient {
  const ing = { ...ingredientOf(component, "actor"), qty: 1 };
  const token = (component as any).flags?.[NS]?.token;
  if (token) ing.data = { ...ing.data, token };
  return ing;
}

/** a result is marked as crafted, by whom (separate crafted items, see main.js) */
function crafted(component: Component, actor: any) {
  foundry.utils.setProperty(component, `flags.${NS}.isCrafted`, true);
  foundry.utils.setProperty(component, `flags.${NS}.crafted`, { byId: actor.id, byName: actor.name });
}

type ContainerMark = { key: string; source: any } | undefined;

/**
 * A container given by a crafting (5.4.0): it does not stack (a fresh name makes BSA create a new one) and it is
 * marked (flags.beavers-crafting.contentsFrom) so its contents are copied here, as part of the crafting, not by the
 * hook for dropped containers. Per component its source container, undefined when it is no container.
 */
async function markContainers(components: Component[]): Promise<ContainerMark[]> {
  const marks: ContainerMark[] = [];
  for (const component of components) {
    const source = await component.getEntity().catch(() => undefined);
    if (!isAnyContainer(source)) {
      marks.push(undefined);
      continue;
    }
    const key = foundry.utils.randomID();
    component.name = "container" + key;
    foundry.utils.setProperty(component, `flags.${NS}.contentsFrom`, key);
    marks.push({ key, source });
  }
  return marks;
}

/** the containers created: their contents copied in, the mark removed; per component what to take back */
async function fillContainers(marks: ContainerMark[], created: any[]) {
  const result: ({ created: string; contents: string[] } | undefined)[] = [];
  for (const mark of marks) {
    const container = mark && created.find((c) => c.getFlag?.(NS, "contentsFrom") === mark.key);
    if (!container) {
      result.push(undefined);
      continue;
    }
    const contents = await copyContents(container, mark.source);
    await container.update(markDeleted({}, `flags.${NS}.contentsFrom`));
    result.push({ created: container.id, contents });
  }
  return result;
}

/**
 * the ports of Foundry; vouched.tokens (5.5.0): token documents the caller vouches are in reach. Used only on a client
 * without a canvas (a mobile), where nothing can be checked; there they are the tokens next to the crafter.
 */
export function foundryPorts(code: Code = recipeCode, vouched: { tokens?: any[] } = {}): Ports {
  const vouchedTokens = (): any[] | undefined => !canvas?.ready && vouched.tokens?.length ? vouched.tokens : undefined;
  return {
    hooks: legacyHooks,
    inventory: {
      count(actor, ing) {
        // the shared inventory (5.7.0): what its module offers (a party stash: not its coin items)
        return beaversSystemInterface.itemListComponentFind(poolOf(actorOf(actor)), componentOf(ing)).quantity;
      },
      async take(actor, entries: Entry[], crafting?: Crafting) {
        const doc = actorOf(actor);
        const change = await beaversSystemInterface.actorComponentListAdd(doc, entries.map((e) => componentOf(e, -e.qty)));
        // the exact item that was deleted, to give it back as it was
        const undos = entries.map((e) => {
          const component = componentOf(e);
          const deleted = (change.delete ?? []).find((d) => component.isSame(d as any));
          return deleted ? { restore: deleted } : {};
        });
        await notifyMoved(doc, "take", crafting, { entries: entries.map((e, i) => ({ ...e, undo: undos[i] })) });
        return undos;
      },
      async give(actor, entries: Entry[], crafting?: Crafting) {
        const doc = actorOf(actor);
        const components = entries.map((e) => {
          const component = componentOf(e);
          crafted(component, doc);
          return component;
        });
        const marks = await markContainers(components);
        const change = await beaversSystemInterface.actorComponentListAdd(doc, components);
        const containers = await fillContainers(marks, (change.create ?? []) as any[]);
        const undos = entries.map((e, i) => ({ component: { ...components[i] }, ...containers[i] }));
        await notifyMoved(doc, "give", crafting, { entries: entries.map((e, i) => ({ ...e, undo: undos[i] })) });
        return undos;
      },
      async untake(actor, entries: Entry[], crafting?: Crafting) {
        const components = entries.map((e) => {
          const component = beaversSystemInterface.componentCreate(e.undo?.restore ?? componentOf(e));
          component.quantity = e.qty;
          return component;
        });
        await beaversSystemInterface.actorComponentListAdd(actorOf(actor), components);
        await notifyMoved(actorOf(actor), "untake", crafting, { entries });
      },
      async ungive(actor, entries: Entry[], crafting?: Crafting) {
        const doc = actorOf(actor);
        // a given container (5.4.0): its contents first (no question about deleting a container with contents), then
        // the container, by id: its name in the undo is the fresh one that kept it from stacking
        const containers = entries.filter((e) => e.undo?.created);
        const present = (ids: string[]) => ids.filter((id) => doc.items.has(id));
        const contents = present(containers.flatMap((e) => e.undo.contents ?? []));
        if (contents.length) await doc.deleteEmbeddedDocuments("Item", contents);
        const created = present(containers.map((e) => e.undo.created));
        if (created.length) await doc.deleteEmbeddedDocuments("Item", created);
        const components = entries.filter((e) => !e.undo?.created).map((e) => {
          const component = beaversSystemInterface.componentCreate(e.undo?.component ?? componentOf(e));
          component.quantity = -e.qty;
          return component;
        });
        await beaversSystemInterface.actorComponentListAdd(actorOf(actor), components);
        await notifyMoved(doc, "ungive", crafting, { entries });
      },
      canAdd(actor, money) {
        return beaversSystemInterface.actorCurrenciesCanAdd(actorOf(actor), money);
      },
      async addMoney(actor, money, crafting?: Crafting, op?) {
        // the shared inventory (5.7.0): its coins are never exchanged, its module adds them
        if (await addSharedMoney(actorOf(actor), money, crafting, op)) return;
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
          const vouchedFor = vouchedTokens();
          // a body in Cost (5.6.0) is a token: two tokens of one linked actor are two bodies
          const perToken = !!ing.data?.once;
          const tokens = vouchedFor
            ? await vouchedAnyOfCandidates(anyOf, component, actorOf(actor), vouchedFor, perToken)
            : await anyOfActorCandidates(anyOf, component, actorOf(actor), perToken);
          return tokens.map((c) => tokenIngredient(c));
        }
        if (section === "results") return (await anyOf.filter(game["items"].contents)).map((c) => ingredientOf(c));
        const found = await anyOf.filter(getActorContentPool(actorOf(actor)));
        // a cost: the items of the shared inventory too (5.7.0), the same item of both is one candidate
        const shared = section === "costs" && Settings.get(Settings.SHARED_ITEMS) !== "never" ? sharedActorOf(actorOf(actor)) : undefined;
        if (shared) {
          for (const c of await anyOf.filter(poolOf(shared))) {
            const same = found.find((f) => f.isSame(c));
            if (same) same.quantity = (Number(same.quantity) || 0) + (Number(c.quantity) || 0);
            else found.push(c);
          }
        }
        return found.map((c) => ingredientOf(c));
      },
    },
    nearby: {
      check(ing, actor) {
        const component = componentOf(ing, ing.data?.component?.quantity ?? 1);
        const vouchedFor = vouchedTokens();
        if (vouchedFor && vouchedActorFits(component, vouchedFor)) return { ok: true };
        return checkNearbyActor(component, actorOf(actor));
      },
      async candidates(ing, actor) {
        const component = componentOf(ing, ing.data?.component?.quantity ?? 1);
        const vouchedFor = vouchedTokens();
        const tokens = vouchedFor ? vouchedActorCandidates(component, vouchedFor) : nearbyActorCandidates(component, actorOf(actor));
        return tokens.map((c) => tokenIngredient(c));
      },
    },
    bodies: foundryBodies,
    shared: sharedPort(),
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
