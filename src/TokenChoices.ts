import type { Recipe } from "./core/model.js";
import type { Ports } from "./core/ports.js";
import { choiceKey } from "./core/plan.js";
import { foundryPorts } from "./foundry/ports.js";
import { freeBodies } from "./core/kinds.js";
import type { TokenOption } from "./NearbyActor.js";

/**
 * started from a token (token context, craft(…, { token })): the choices that fill the AnyOf lines of Required with
 * the token, as the crafting window makes them (an actor next to you is checked by itself), and the bodies of Cost
 * (5.6.0: an AnyOf of actors or a dropped actor; the token is the body).
 * anyOfs: the options the token fits (section, slot, index of the option); without them every AnyOf of Required and
 * every body of Cost is tried, the first option of a slot that has the token wins. ports: with vouched tokens on a
 * client without a canvas.
 */
export async function choicesForToken(recipe: Recipe, crafterUuid: string, token: any,
                                      anyOfs?: TokenOption[], ports: Ports = foundryPorts()): Promise<Record<string, number>> {
  const choices: Record<string, number> = {};
  if (!token?.actor || token.destroyed) return choices;
  const tries: TokenOption[] = anyOfs ?? [
    ...recipe.requires.flatMap(slot => slot.options.map((ing, index) => ({ slot: slot.id, index, ing }))
      .filter(o => o.ing.kind === "anyOf").map(({ slot, index }) => ({ slot, index }))),
    ...recipe.costs.flatMap(slot => slot.options.map((ing, index) => ({ slot: slot.id, index, ing }))
      .filter(o => o.ing.data?.once).map(({ slot, index }) => ({ slot, index, section: "costs" as const }))),
  ];
  const tokenUuid = (token.document ?? token).uuid;
  // a token is one body: it pays one line of Cost
  let paysCost = false;
  for (const { slot: slotId, index, section = "requires" } of tries) {
    if (section === "costs" && paysCost) continue;
    const slot = recipe[section].find(s => s.id === slotId);
    const option = slot?.options[index];
    if (!slot || !option) continue;
    const key = choiceKey(section, slot.id);
    if (choices[key + "/"] !== undefined) continue;
    // in the order the plan sees them (the index is the choice): a body of Cost only the tokens that can still pay
    const listed = option.kind === "anyOf" ? await ports.matcher.candidates(option, crafterUuid, section)
      : option.kind === "actor" && option.data?.once && ports.nearby.candidates ? await ports.nearby.candidates(option, crafterUuid) : [];
    const candidates = freeBodies(listed, option, crafterUuid, ports).free;
    let found = candidates.findIndex(c => c.data?.token && c.data.token === tokenUuid);
    if (found < 0) found = candidates.findIndex(c => c.ref === token.actor.uuid);
    if (found < 0) continue;
    if (slot.options.length > 1) choices[key] = index;
    choices[key + "/"] = found;
    if (section === "costs") paysCost = true;
  }
  return choices;
}
