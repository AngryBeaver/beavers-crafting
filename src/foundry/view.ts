/**
 * What the UI shows of a 5.0 crafting (FEATURES #38, step 3): the chat data of 4.x (ChatCard, actor tab) from the
 * crafting's status, checks and ledger, and the chat card at the end. The UI only displays; it never decides.
 */
import type { Crafting, Entry, Ingredient } from "../core/model.js";
import { componentOfIngredient } from "../core/compat.js";
import { getCurrencyComponent } from "../helpers/Currency.js";
import { chatCardView } from "../apps/ChatCard.js";
import { enrichHTML, renderTemplate } from "../helpers/Compat.js";
import { Settings } from "../Settings.js";

const STATUS: Record<Crafting["status"], string> = { running: "active", succeeded: "success", failed: "error" };

function componentOf(ing: Ingredient | Entry, sign = 1): any {
  if (ing.kind === "money") return getCurrencyComponent(ing.ref, sign * ing.qty);
  const component = beaversSystemInterface.componentCreate(componentOfIngredient(ing as Ingredient));
  component.quantity = sign * ing.qty;
  return component;
}

/** the checks: hits of all steps, the fails the crafting fails at */
export function checksOf(c: Crafting) {
  const maxHits = (c.recipe.checks?.steps ?? []).reduce((s, step) => s + step.hits, 0);
  const maxFails = c.recipe.checks ? Math.max(1, c.recipe.checks.fails) : 0;
  const hits = Math.min(c.checks.hits, maxHits);
  const fails = Math.min(c.checks.fails, maxFails);
  return { maxHits, maxFails, hits, fails };
}

/**
 * results: the ones that are (or will be) given to the crafter, or where they were sent (5.7.0: the shared inventory);
 * on a failure only those given on failure
 */
function givesOf(c: Crafting): Entry[] {
  return c.ledger.filter((e) => e.op === "give" && (e.actor === c.crafter || e.actor === c.resultsTo)
    && (c.status !== "failed" || e.when === "finish" || e.when === "fail" || e.state === "done"));
}

/** costs: the crafter's and those the shared inventory paid (5.7.0); not what is taken from another actor (stealing) */
function takesOf(c: Crafting): Entry[] {
  return c.ledger.filter((e) => e.op === "take" && (e.actor === c.crafter || (!!c.shared && e.actor === c.shared)));
}

/** "Hemp ×2, 3 GP" */
function listOf(entries: Entry[]): string {
  const escape = (s: string) => (foundry.utils as any).escapeHTML(s);
  return entries.map((e) => {
    const name = e.kind === "money" ? beaversSystemInterface.configCurrencies.find((c) => c.id === e.ref)?.label ?? e.ref : e.name;
    return e.kind === "money" ? `${e.qty} ${escape(name)}` : `${escape(name)}${e.qty > 1 ? ` ×${e.qty}` : ""}`;
  }).join(", ");
}

/** the lines of the chat card about the shared inventory (5.7.0): what it paid, what went into it */
function sharedNotes(c: Crafting): string[] {
  const name = (uuid: string) => (foundry.utils as any).escapeHTML((globalThis as any).fromUuidSync?.(uuid)?.name ?? "");
  const out: string[] = [];
  const paid = c.shared ? c.ledger.filter((e) => e.op === "take" && e.actor === c.shared && e.state === "done") : [];
  if (paid.length) out.push(game["i18n"].format("beaversCrafting.shared.chatFrom", { items: listOf(paid), name: name(c.shared!) }));
  const into = c.resultsTo ? c.ledger.filter((e) => e.op === "give" && e.actor === c.resultsTo && e.state === "done") : [];
  if (into.length) out.push(game["i18n"].format("beaversCrafting.shared.chatInto", { items: listOf(into), name: name(c.resultsTo!) }));
  return out;
}

/** the chat data of 4.x (types.ts ChatData) for a 5.0 crafting */
export function chatDataOf(c: Crafting): ChatData {
  const ended = c.status !== "running";
  const statusOf = (e: Entry): ComponentStatus =>
    e.state === "done" ? (ended ? "success" : "locked") : "undefined";
  const takes = takesOf(c);
  const gives = givesOf(c);
  const t = checksOf(c);
  const tests = {
    maxHits: c.recipe.checks ? t.maxHits : 1, maxFails: c.recipe.checks ? t.maxFails : 1, hits: t.hits, fails: t.fails,
    hitPer: t.maxHits > 0 ? Math.round(t.hits * 100 / t.maxHits) : 0,
    failPer: t.maxFails > 0 ? Math.round(t.fails * 100 / t.maxFails) : 0,
  };
  if (c.status === "failed") tests.failPer = 100;
  if (c.status === "succeeded") tests.hitPer = 100;
  return {
    name: c.recipe.name,
    img: c.recipe.img,
    status: STATUS[c.status],
    beaversTests: tests,
    components: {
      required: c.requires.map((i) => ({ component: componentOf(i), type: "required", status: ended ? "success" : "locked", isProcessed: true })),
      consumed: takes.map((e) => ({ component: componentOf(e, -1), type: "consumed", status: statusOf(e), isProcessed: e.state === "done" })),
      produced: gives.map((e) => ({ component: componentOf(e), type: "produced", status: statusOf(e), isProcessed: e.state === "done" })),
    },
  } as ChatData;
}

/** the chat card when a crafting has ended, as 4.x posted it */
export async function sendChatCard(c: Crafting) {
  const card = chatCardView(chatDataOf(c), !!c.recipe.checks);
  // a module can add to a result's row (HTML, its own to escape), e.g. the sockets of looted gear:
  // Hooks.on("beavers-crafting.chatCardResult", (result, row, crafting) => { row.extra = "…"; })
  const gives = givesOf(c);
  card.produced.forEach((row, i) => {
    const e = gives[i];
    if (!e) return;
    const extra = { extra: "" };
    try {
      Hooks.callAll(`${Settings.NAMESPACE}.chatCardResult`, { kind: e.kind, ref: e.ref, name: e.name, img: e.img, qty: e.qty, data: e.data }, extra, c);
    } catch (err) {
      console.error("Beavers Crafting | hook chatCardResult", err);
    }
    if (extra.extra) row.extra = extra.extra;
  });
  let content = await renderTemplate(`modules/${Settings.NAMESPACE}/templates/crafting-chat.hbs`, { card });
  for (const note of sharedNotes(c)) content += `<p class="bc-shared-note"><i class="fas fa-people-group"></i> ${note}</p>`;
  for (const note of c.notes ?? []) content += `<p>${(foundry.utils as any).escapeHTML(note)}</p>`;
  if (c.failure?.message && c.failure.reason !== "check") content += `<p class="bc-failure">${(foundry.utils as any).escapeHTML(c.failure.message)}</p>`;
  content = await enrichHTML(content);
  const actor: any = (globalThis as any).fromUuidSync?.(c.crafter);
  await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
}

/** the check(s) that come next, as text: one of the options of the current step */
export function nextCheckOf(c: Crafting): { options: { type: string; data: any }[] } | undefined {
  if (c.status !== "running" || !c.recipe.checks) return undefined;
  let needed = 0;
  for (const step of c.recipe.checks.steps) {
    needed += step.hits;
    if (c.checks.hits < needed && step.options.length) return { options: step.options };
  }
  return undefined;
}
