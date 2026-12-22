import type { Recipe } from "./core/model.js";
import type { Ports } from "./core/ports.js";
import { choiceKey } from "./core/plan.js";
import { foundryPorts } from "./foundry/ports.js";

/**
 * started from a token (token context, craft(…, { token })): the choices that fill the AnyOf lines of Required with
 * the token, as the crafting window makes them (an actor next to you is checked by itself).
 * anyOfs: the options the token fits (slot of Required, index of the option); without them every AnyOf of Required is
 * tried, the first option of a slot that has the token wins. ports: with vouched tokens on a client without a canvas.
 */
export async function choicesForToken(recipe: Recipe, crafterUuid: string, token: any,
                                      anyOfs?: { slot: string, index: number }[], ports: Ports = foundryPorts()): Promise<Record<string, number>> {
  const choices: Record<string, number> = {};
  if (!token?.actor || token.destroyed) return choices;
  const tries = anyOfs ?? recipe.requires.flatMap(slot =>
    slot.options.map((ing, index) => ({ slot: slot.id, index, ing })).filter(o => o.ing.kind === "anyOf"));
  for (const { slot: slotId, index } of tries) {
    const slot = recipe.requires.find(s => s.id === slotId);
    const option = slot?.options[index];
    if (!slot || !option) continue;
    const key = choiceKey("requires", slot.id);
    if (choices[key + "/"] !== undefined) continue;
    const candidates = await ports.matcher.candidates(option, crafterUuid, "requires");
    const found = candidates.findIndex(c => c.ref === token.actor.uuid);
    if (found < 0) continue;
    if (slot.options.length > 1) choices[key] = index;
    choices[key + "/"] = found;
  }
  return choices;
}
