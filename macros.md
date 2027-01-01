# Code and API

Everything Beaver's Crafting does with code, from a small Script to a module of its own. It goes from easy to
advanced: stop where you have what you need.

- [Script items](#script-items): a requirement or cost that is not an item, e.g. a level, uses of a feature, XP
- [Recipe code](#recipe-code): change a crafting while it runs, with `ctx`
- [Examples](#examples)
- [Output macros](#output-macros)
- [Hooks](#hooks): change every crafting, from the setting **Crafting hooks** or a module
- [Calling crafting from a macro](#calling-crafting-from-a-macro): `game["beavers-crafting"]`
- [For modules](#for-modules): how long the API lives, own ingredient kinds, recipes that need a module

Types for your editor: `modules/beavers-crafting/types/beavers-crafting.d.ts`. Code still written for 4.x is listed
by the setting **Code on the 4.x API**; rewrite it with `ctx`.

## Script items
A **Script** is an item (like AnyOf) with a small script. Create it with the item type "Script" and drop it into
**Required** or **Cost** of a recipe; it can never be a result.

| function | returns / does |
|---|---|
| `check(quantity)` | `true` when it is there in this quantity (or can be paid); `false` or a text with the reason when not. Needed in Required, optional in Cost. |
| `pay(quantity)` | pays the cost, at the moment the other costs are paid. Needed in Cost. |
| `refund(quantity)` | optional: gives it back when a failed crafting returns its costs |

- available: `actor` (who crafts) and `recipe`
- `false` shows the name of the script as the reason; an error counts as not met
- `check()` runs whenever the recipe is evaluated (recipe list, crafting window, start), so it must only check, never
  change anything
- `quantity` is the amount in the recipe; the same Script several times in a section counts as one with the sum
- `pay()` and `refund()` may change the actor or its items; an error stops the crafting. Without `refund()` a paid
  cost is not given back
- a Script with `pay()` can also be a requirement: then only `check()` runs, e.g. "at least one use left" without
  using it up
- in Required it is only checked when the setting "Recipes use required Items" is on
- drop an actor on the script's sheet to test it

### A requirement: a Forge
```js
{
  check() {
    if (actor.items.some(i => i.name === "Forge")) return true;
    return "needs a Forge";
  }
}
```

### A cost: uses of a feature (dnd5e)
The feature needs its uses set up, e.g. "Int modifier per long rest".
```js
{
  check(quantity) {
    const feature = actor.items.find(i => i.name === "Tinker's Magic");
    if (!feature?.system.uses?.max) return "needs the feature Tinker's Magic with uses";
    return feature.system.uses.value >= quantity || `needs ${quantity} uses of Tinker's Magic`;
  },
  pay(quantity) {
    const feature = actor.items.find(i => i.name === "Tinker's Magic");
    return feature.update({"system.uses.spent": feature.system.uses.spent + quantity});
  },
  refund(quantity) {
    const feature = actor.items.find(i => i.name === "Tinker's Magic");
    return feature.update({"system.uses.spent": Math.max(0, feature.system.uses.spent - quantity)});
  }
}
```
dnd5e calculates `uses.value` (left) from `uses.max` and `uses.spent` (used): change `spent`. A long rest resets it,
when the feature recovers on a long rest. Other systems keep uses elsewhere: look at the item with
`console.log(actor.items.getName("Tinker's Magic"))`.

### A cost: XP (dnd5e)
The quantity in the recipe is the amount, e.g. "XP ×100".
```js
{
  check(quantity) {
    return (actor.system.details.xp.value ?? 0) >= quantity || `needs ${quantity} XP`;
  },
  pay(quantity) {
    return actor.update({"system.details.xp.value": actor.system.details.xp.value - quantity});
  },
  refund(quantity) {
    return actor.update({"system.details.xp.value": actor.system.details.xp.value + quantity});
  }
}
```

### A cost: a spell slot (dnd5e)
E.g. a Script "Spell slot, level 1" in Cost; given back when a failed crafting refunds its costs.
```js
{
  check(quantity) {
    return (actor.system.spells.spell1.value ?? 0) >= quantity || "no spell slot of level 1 left";
  },
  pay(quantity) {
    return actor.update({"system.spells.spell1.value": actor.system.spells.spell1.value - quantity});
  },
  refund(quantity) {
    return actor.update({"system.spells.spell1.value": actor.system.spells.spell1.value + quantity});
  }
}
```

## Recipe code
The **Macro** tab of a recipe. One object with a function per moment, each is optional. The code sees `ctx` (this
crafting) and `actor` (who crafts).
```js
{
  chosen(ingredient, section, preview) {}, // each requirement, cost and result once it is chosen (also in the crafting window: preview)
  start() {},                              // before anything is taken
  check(info) {},                          // a check was rolled, before it counts
  finish(success) {},                      // at the end, before the results are given / the costs are refunded
}
```
- `chosen` can change quantities, add costs (`ctx.costs.money("gp", 5)`) or results; the crafting window shows these
  changes as a preview (`preview` is `true` there). Requirements are chosen first, so what was chosen for a
  requirement (e.g. a spell) can set the cost, see the Scribe Spell Scroll recipe.
- An error or `ctx.fail(reason)` stops the crafting; it counts as failed, what was taken is given back.
- `check(info)`: `info.check` is the check that was rolled (`type`, `data`), `info.result` what it counts
  (`success`, `fail`; change it to change what counts), `info.progress` the hits and fails before it.
  `info.result.margin`: how far the roll was above (+) or below (−) what it needed, in the system's own measure
  (total − DC in the d20 systems, success levels in CoC7 and wfrp4e; Beaver's System Interface 2.7). Empty where the
  system has none (e.g. IncrementStep): code checks for `undefined`. Only comparable within one system.

### ctx
| | |
|---|---|
| `ctx.actor`, `ctx.crafter` | the crafting actor (document, uuid) |
| `ctx.target`, `ctx.targetActor` | the first actor matched in **Required** (e.g. the dead wolf), can be set |
| `ctx.recipe` | the recipe of this crafting (`requires`, `costs`, `results`, `checks`, …) |
| `ctx.preview` | the crafting window shows what would happen: nothing is rolled, asked or changed |
| `ctx.status`, `ctx.crafting` | after the start: `running`, `succeeded`, `failed`, and the stored crafting |
| `ctx.requires`, `ctx.costs`, `ctx.results` | lists: `list()`, `find(nameOrTest)`, `add({name, ref, qty, kind})`, `remove(…)`, `money(currency, qty)` |
| `ctx.costs.keepOnFail(…)` | this cost is used up even when the crafting fails |
| `ctx.results.giveOnFail(…)` | this result is given even when the crafting fails |
| `ctx.shared`, `ctx.sharedActor` | (5.7.0) the [shared inventory](README.md#shared-inventory-1) of the crafter (uuid, document): a party stash or a party actor; undefined: none |
| `ctx.results.to(actorUuid)` | (5.7.0) the results go to this actor, e.g. `ctx.results.to(ctx.shared)`; `undefined`: the crafter. Works before and after the start (only what is not given yet moves). The recipe sheet's *Results go to* does the same without code |
| `ctx.results.add({ …, data: { flags } })` | a result with flags of its own: the created item gets them (5.3.2), e.g. who made it or a loot level |
| `ctx.checks` | the checks (`steps[].options[]` with `type` and `data`), change them before the start |
| `ctx.data` | stored with the crafting: what your code decided (the code itself always comes from the recipe item) |
| `ctx.note(text)` | a line for the chat card |
| `ctx.fail(reason)` | the crafting fails with this reason, no error is logged |
| `ctx.waitFor(promise)` | the crafting waits for it; for hook listeners (call it before an `await`) |

An ingredient: `{kind, ref, qty, name, img, keepOnFail?, giveOnFail?, data?}`; `kind` is `item`, `money`, `script`,
`actor`, `anyOf`, `table`, `macro` or a kind another module registered ([own ingredient kinds](#own-ingredient-kinds)),
`ref` the uuid (the currency id for money). `data.actor` takes a cost from another actor, `data.from` takes a result
from another actor when it is given. Crafting changes actors on the client of the user who crafts: Foundry refuses
changes on an actor that user does not own. Crafting runs nothing on the Gamemaster's behalf; a recipe that needs the
Gamemaster brings its own socket and checks what it is asked.

## Examples
### Half the price of the chosen result as cost (dnd5e)
```js
{
  async chosen(ingredient, section) {
    if (section !== "results") return;
    const price = (await fromUuid(ingredient.ref))?.system.price;
    if (!price?.value) return;
    // half the price in copper, rounded up
    const perGold = CONFIG.DND5E.currencies[price.denomination]?.conversion || 1;
    ctx.costs.money("cp", Math.ceil(price.value * 100 / perGold / 2));
  }
}
```

### Dynamic DCs
Iron makes the first check easy.
```js
{
  chosen(ingredient, section) {
    const option = ctx.checks?.steps[0]?.options[0];   // a recipe without checks has none
    if (section === "costs" && ingredient.name === "Iron" && option) option.data.dc = 1;
  }
}
```

### The DC by the creature in Required
Required has an AnyOf of creatures next to you (e.g. "a dead beast"): `ctx.targetActor` is the one that was chosen.
```js
{
  chosen(ingredient, section) {
    if (section !== "requires") return;
    const cr = Number(ctx.targetActor?.system?.details?.cr) || 0;   // dnd5e
    for (const option of ctx.checks?.steps[0]?.options ?? []) option.data.dc = 10 + Math.floor(cr);
  }
}
```

### Keep or give back a cost on a failed crafting
```js
{
  start() {
    ctx.costs.keepOnFail("Charcoal");                // used up even when it fails
    const ore = ctx.costs.find("Iron Ore");
    if (ore) ore.keepOnFail = false;                 // given back on a fail, also when the recipe uses up its costs
  }
}
```

### Additional requirements
A [Script](#script-items) is the easier way: it is checked before crafting, so the recipe list already shows it as
not craftable. In code:
```js
{
  start() {
    if ((actor.system?.details?.level ?? 1) < 8) ctx.fail("Level 8 is needed");
  }
}
```
`start()` runs before anything is taken, so failing there costs nothing. Don't **change** the actor in `start()`: the
crafting can still be refused after it (an ingredient is missing), and then nothing gives it back. Things the crafting
uses up (spell slots, uses, XP) are [Script costs](#script-items).

### A result decided by code
```js
{
  async finish(success) {
    if (!success) return;
    const pack = game.packs.get("dnd5e.items");
    const entry = pack?.index.find((e) => e.name === "Potion of Healing");
    if (entry) ctx.results.add({ kind: "item", ref: entry.uuid, name: entry.name, img: entry.img, qty: 1 });
  }
}
```
Results added in `finish(success)` are given with the others. Added in `chosen` they show in the crafting window.

### Remember a decision: `ctx.data`
Rolled once when the crafting starts and kept with it, also while it waits in the Crafting tab.
```js
{
  async chosen(ingredient, section, preview) {
    if (section !== "results" || preview || ctx.data.extra !== undefined) return;
    ctx.data.extra = (await new Roll("1d4 - 1").evaluate()).total;
  },
  finish(success) {
    if (!success || !ctx.data.extra) return;
    const first = ctx.results.list()[0];
    if (first) ctx.results.add({ kind: first.kind, ref: first.ref, name: first.name, img: first.img, qty: ctx.data.extra });
    ctx.note(`${ctx.data.extra} more`);
  }
}
```

### Change what a check counts: `check(info)`
The first failed check of this crafting does not count.
```js
{
  check(info) {
    if (info.result.fail > 0 && !ctx.data.forgiven) {
      ctx.data.forgiven = true;
      info.result.fail = 0;
      ctx.note("The first slip did not count");
    }
  }
}
```

### Reward XP
```js
// finish runs before the results are given
{
  async finish(success) {
    if (!success) return;
    await actor.update({"system.details.xp.value": (actor.system?.details?.xp?.value ?? 0) + 200});
    ctx.note("200 XP");
  }
}
```
If giving a result fails after `finish(true)`, the crafting ends as failed but the XP stays. To reward only a crafting
that really succeeded, use the hook [processed](#beavers-craftingprocessed), which runs when the crafting has ended.

## Output macros
Macro documents added as results run at the end of a successful crafting, with `ctx` and `actor`.

## Hooks
A hook runs for **every** crafting, not only for one recipe: a guild discount, a lucky charm, a class feature. Two
ways to add one:
- **Settings → Crafting hooks** (see the README): a macro per hook, the GM switches it on or off. The macro gets the
  arguments of its hook by name, e.g. `ctx`, `ingredient`, `section`, `preview` for `chosen`.
- `Hooks.on("beavers-crafting.<hook>", …)` in a world script or a module.

Foundry does not wait for async listeners: pass what the crafting has to wait for to `ctx.waitFor(promise)` (or the
`waitFor` argument), in the listener itself, not after an `await`. Macros in the setting are waited for without that.

| Hook | Arguments | When |
|---|---|---|
| `beavers-crafting.chosen` | `ctx, ingredient, section, preview` | each requirement, cost and result once it is chosen |
| `beavers-crafting.start` | `recipe, actor, waitFor, ctx` | all is chosen, before anything is taken |
| `beavers-crafting.check` | `ctx, info` | a check was rolled, before it counts |
| `beavers-crafting.checkResult` | `context` | the same moment, with `reroll()` and `waitFor` |
| `beavers-crafting.finish` | `ctx, success` | at the end, before the results are given |
| `beavers-crafting.processed` | `data` (`data.ctx`, `data.crafting`) | the crafting has ended |
| `beavers-crafting.chatCardResult` | `result, row, crafting` | the chat card is built: each result (`result.data.flags`); set `row.extra` (HTML, escape it yourself) to show more in its row |
| `beavers-crafting.preLearn` | `actor, item` | before an actor learns a recipe; return `false` to refuse |
| `beavers-crafting.forget` | `actor, item` | after a recipe was removed from an actor |
| `beavers-crafting.ready` | `api` (`game["beavers-crafting"]`) | once, when Beaver's Crafting is ready (not in the setting) |
| `beavers-crafting.resetUsed` | `tokenDocument, key` | (5.8.0) the marks of a [body](README.md#a-body-in-cost) were reset (key: undefined = all), on the client that reset them; a module resets what it keeps with the body (not in the setting) |

### beavers-crafting.chosen, .check, .finish
The same moments as [recipe code](#recipe-code), for every recipe.
```js
// a guild member pays 10% less
Hooks.on("beavers-crafting.chosen", (ctx, ingredient, section) => {
  if (section === "costs" && ingredient.kind === "money" && ctx.actor.items.getName("Guild Membership")) {
    ingredient.qty = Math.ceil(ingredient.qty * 0.9);
  }
});
```
```js
// every crafting of a weapon needs one success less
Hooks.on("beavers-crafting.chosen", (ctx, ingredient, section) => {
  if (section !== "results") return;
  ctx.waitFor(fromUuid(ingredient.ref).then((item) => {
    const step = ctx.checks?.steps[0];
    if (item?.type === "weapon" && step) step.hits = Math.max(1, step.hits - 1);
  }));
});
```

### beavers-crafting.start
After all components are chosen and before anything is processed. The recipe can be changed here for this actor,
e.g. halve the crafting time for an Artificer; the recipe is checked after the listener is done (pass its promise to
`waitFor`). The recipe is in the 4.x shape (until 6.0); for new code use `ctx` (the fourth argument) or the hook
`chosen`.
```js
Hooks.on("beavers-crafting.start", (recipe, actor, waitFor, ctx) => {
  waitFor((async () => {
    const result = Object.values(recipe.output).flatMap((group) => Object.values(group))[0];
    const item = await fromUuid(result.uuid);    // e.g. look at what is crafted
    if (item?.type === "weapon") recipe.beaversTests.ands[1].hits = 1;
  })());
});
```

### beavers-crafting.checkResult
After each check is rolled and before it counts. The listener gets one object and may change its `result`: turn a
fail into a success or the other way round, roll again (`reroll()`), or set it to `{success: 0, fail: 0}` so the
check does not count at all and can be rolled again.

| Field | |
|---|---|
| `actor` | the crafting actor |
| `crafting` | the crafting (`name`, `recipe`, `checks`, `data`); its progress does not contain this check yet |
| `ctx` | the crafting as [ctx](#ctx) |
| `check` | the check that was rolled: `type` (e.g. `"SkillTest"`) and `data` (e.g. skill and dc) |
| `progress` | before this check: `hits`, `fails` and the needed `maxHits` / allowed `maxFails` |
| `result` | `{success, fail}` of this check, change it to change what counts |
| `reroll()` | rolls the same check again, the new outcome replaces `result`; the hook is not called again for the new roll |
| `rerolls` | how often `reroll()` was called for this check |
| `waitFor(promise)` | the crafting waits for it (e.g. a dialog) before the result counts |

```js
// a lucky charm: a failed check may be rolled once more
Hooks.on("beavers-crafting.checkResult", (context) => {
  if (context.result.fail === 0 || !context.actor.items.getName("Lucky Charm")) return;
  context.waitFor(foundry.applications.api.DialogV2.confirm({
    window: {title: "Lucky Charm"},
    content: `<p>${context.crafting.name}: the check failed. Roll again?</p>`,
  }).then((again) => again && context.reroll()));
});
```

### beavers-crafting.processed
When the crafting has ended, after the results were given. `data.crafting.status` is `succeeded` or `failed`.
```js
// 200 XP for a Masterwork Sword that was really made
Hooks.on("beavers-crafting.processed", ({ ctx, crafting }) => {
  if (crafting.status !== "succeeded" || crafting.recipe.name !== "Masterwork Sword") return;
  const actor = ctx.actor;
  return actor.update({"system.details.xp.value": (actor.system?.details?.xp?.value ?? 0) + 200});
});
```

### beavers-crafting.preLearn, .forget
`preLearn` fires before an actor learns a recipe, whatever the way (drag & drop, Learn, crafting, API). Return
`false` to refuse it; show your own message why. `forget` fires after a recipe was removed from an actor (by Forget
or any other way), on the client that removed it.
```js
Hooks.on("beavers-crafting.preLearn", (actor, item) => {
  if (actor.items.filter((i) => i.type === item.type).length >= 10) {
    ui.notifications.warn(`${actor.name} can't learn more recipes.`);
    return false;
  }
});
```

## Calling crafting from a macro
`game["beavers-crafting"]`, from a macro, a world script or a module:

| Endpoint | |
|---|---|
| `craft(actorUuid, recipeUuid, options?)` | plans and crafts a recipe item; `options.time`: `"instantly"` (all checks at once) or `"interaction"` (started, waits in the Crafting tab); `options.choices`; `options.checkPicks` (5.5.1 documented): `{ [step]: option }`, the check picked per step that has alternatives; `options.token` (5.5.0): uuid of a token document the crafting is started on, see [below](#started-on-a-token). Returns `{crafting}` or `{refused: {reasons}}` |
| `tokenActions(tokenUuid, actorUuid)` | (5.5.0) the recipes the actor can start on the token, as the token menu lists them: `[{recipeUuid, name, img, check, atOnce, ready, picks, readyWithPicks}]` (picks, readyWithPicks: 5.5.1); needs the canvas of the token's scene |
| `rollCheck(actorUuid, craftingId)` | the next check of a crafting that waits in the Crafting tab |
| `usedOf(tokenUuid)` | (5.6.0) the marks of a token used up as a [body in Cost](README.md#a-body-in-cost): `{ [key]: {by: [actor uuids], at, name?} }`, key = the shared name or the line's id (name: the recipe's name then, 5.8.0) |
| `resetUsed(tokenUuid, key?)` | (5.6.0) takes the marks of a token away (key: only that one), so it can pay again; a Gamemaster or the token's owner; then the hook `beavers-crafting.resetUsed` runs |
| `recipeOf(recipeUuid)` | the recipe of a recipe item |
| `craftingOf(actor, id)`, `craftingsOf(actor)` | the craftings stored on an actor |
| `legacyReport()` | recipes and crafting hooks still on the 4.x API |
| `registerKind(definition)` | adds an ingredient kind ([below](#own-ingredient-kinds)) |
| `hasKind(id)` | whether an ingredient kind is registered |
| `addBuiltinHook(row)` | a module ships a row of **Crafting hooks** ([below](#ship-crafting-hooks)) |
| `registerInventory(definition)` | (5.7.0) a module brings a shared inventory ([below](#a-shared-inventory)) |
| `sharedInventoryOf(actor)` | (5.7.0) the shared inventory (actor document) an actor (document or uuid) crafts with, as the settings say; undefined: none |

```js
// a macro on the hotbar: the selected token crafts "Healing Potion" from its recipes
const actor = canvas.tokens.controlled[0]?.actor;
const recipe = actor?.items.getName("Healing Potion");
if (recipe) await game["beavers-crafting"].craft(actor.uuid, recipe.uuid, { time: "instantly" });
```
A refused crafting shows its reasons as a notification.

### Started on a token
`craft(actorUuid, recipeUuid, { token: tokenUuid })` starts a recipe on a token, like a click in the
[token menu](README.md#activation): the token fills the AnyOf lines of Required it fits (`choices` you give win).
- With a canvas, the token must be in reach with no wall in between, as always.
- On a client **without a canvas** (a mobile with Foundry's "Disable Canvas", e.g. [Beaver's Mobile Pawn](https://github.com/AngryBeaver/beavers-mobile-pawn))
  nothing can be checked: the caller vouches that the token is in reach, and it counts as next to the crafter.
  Let a client with the scene (a table screen) check it first, e.g. with `tokenActions`.

`tokenActions(tokenUuid, actorUuid)` lists what the token menu would offer, for a client that has the canvas:
- `check`: the checks it rolls, as html (`"Survival:dc 13"`); empty: none
- `atOnce`: the recipe starts without the crafting window (activation option *At once*)
- `ready`: nothing to choose, nothing missing; `atOnce && ready`: `craft(…, { token })` starts it as the menu would
- `picks` (5.5.1): the check steps whose alternatives must be picked first, `[{ step, options: [{ index, check }] }]`
  (`check` as html, e.g. Take Trophies: Survival or Medicine). Crafted instantly every check rolls at once, so the
  crafting window asks for them; give them yourself with `craft(…, { token, checkPicks: { [step]: index } })`
- `readyWithPicks` (5.5.1): ready once every step of `picks` is picked; nothing else to choose or missing

```js
// the table screen: what the character can do on the token next to it
const actions = await game["beavers-crafting"].tokenActions(token.document.uuid, actor.uuid);
// the mobile: start one
const action = actions.find(a => a.atOnce && a.ready);
if (action) await game["beavers-crafting"].craft(actor.uuid, action.recipeUuid, { token: token.document.uuid });
// one with a check to pick (Survival or Medicine): the player picks an option, e.g. the first of each step
const picking = actions.find(a => a.atOnce && !a.ready && a.readyWithPicks);
if (picking) {
  const checkPicks = Object.fromEntries(picking.picks.map(p => [p.step, p.options[0].index]));
  await game["beavers-crafting"].craft(actor.uuid, picking.recipeUuid, { token: token.document.uuid, checkPicks });
}
```

## For modules

### How long the API lives
- **What this page lists stays.** Nothing of it changes or goes away without a warning first.
- **An endpoint is removed only after it warned for a whole major version**: deprecated in 6.x, removed in 7.0 at
  the earliest. A deprecated endpoint still works.
- The warning names the endpoint, the version it is removed in and what to use instead, or that it is removed without
  a replacement. It is logged once per session through Foundry's compatibility warnings (Configure Settings → Core:
  how loud they are).
- An endpoint whose arguments have to change gets a new name or a new option; the old one is deprecated. The rest of
  the API stays as it is.
- The hooks follow the same rule: a hook that changes keeps firing the old way, with a warning, for a major version.
- Only what this page lists is the API. Anything else on `game["beavers-crafting"]` and anything reached through it
  is a part of crafting itself and can change in any version.

```js
Hooks.once("beavers-crafting.ready", (api) => {
  // api === game["beavers-crafting"]
  api.registerKind({ ... });
});
```

**Deprecated, still working with a warning until 6.0.** The rule above holds from 5.2.0 on; what 5.2.0 cleaned up
goes with 6.0, the whole of 5.x is left to move.

| | removed in | instead |
|---|---|---|
| `v5` (`v5.craft`, `v5.rollCheck`, …) | 6.0 | the same functions directly on `game["beavers-crafting"]` |
| `v5.plan`, `v5.evaluate`, `v5.craftRecipe`, `v5.craftChosen` | 6.0 | `craft` (they were parts of the crafting window) |
| `v5.previewOf`, `v5.statusOf` | 6.0 | none |
| `Crafting` | 6.0 | `craft`, `rollCheck` |
| `Recipe` | 6.0 | `recipeOf` |
| `Settings` | 6.0 | `game.settings.get("beavers-crafting", key)` |
| `RecipeCompendium`, `RecipeKnowledge` | 6.0 | none |
| `v5.Machine`, `v5.foundryPorts`, `v5.recipeFromLegacy`, `v5.craftingFromLegacy`, `v5.recipeOfData` | 6.0 | none (parts of crafting itself, never announced) |

### Ship crafting hooks
A module ships its own rows in **Settings → Crafting hooks**. The GM sees them in the list, can switch them off, edit
or reset them, and a cube names the module.
```js
Hooks.once("beavers-crafting.ready", (api) => {
  api.addBuiltinHook({
    name: "Artificer: halved crafting time", // the id of the row, keep it stable
    hook: "start",                           // a hook from the table in "Hooks"
    module: "beavers-artificers-crafting",   // your module id, shown on the cube
    version: 1,                              // raise it to replace the GM's stored copy on update
    active: true,
    description: "An Artificer needs half the time to craft magic items.",
    code: `if (!actor.items.some(i => i.name === "Magic Item Tinker")) return;
           /* change the recipe for this actor */`,
  });
});
```
The code gets the arguments of its hook by name. A second row with the same name replaces the first. Types:
`CraftingHookRow`.

### Own ingredient kinds
A module can add an ingredient kind (5.2.0). Ingredients with that `kind` then work in recipes and in recipe code
(`ctx.results.add({kind: "my-module.imbue", …})`) like the built-in kinds: checked before the start, carried out with
the other costs and results, undone when the crafting fails later.

```js
Hooks.once("beavers-crafting.ready", (api) => {
  api.registerKind({
    id: "my-module.imbue",                 // prefix it with your module id
    async evaluate(ings, actorUuid) {      // requirements / costs: is it there? one line per ingredient
      return ings.map(() => ({ ok: true }));
    },
    async apply(entries, crafting) {       // entries of this kind for one actor: op "take" (cost) or "give" (result)
      return entries.map((e) => ({ /* what revert needs, plain data */ }));
    },
    async revert(entries, crafting) {      // undo with entry.undo
    },
  });
});
```
- every function is optional (`resolve` as well: turn the ingredient into concrete ones, like an AnyOf does); they
  run on the client of the crafter. Types: `KindDefinition` in `types/beavers-crafting.d.ts`
- a `resolve` that returns `{ candidates }` is a choice: the crafting window lists the candidates under the line
  (5.3.0), the player picks one and the window shows what that choice gives; a result still to choose shows a
  question mark. Without a pick in the window, the crafting asks when it starts
- `resolve(ing, actorUuid, preview, section, context)`: `context` (5.3.0) holds what the plan resolved before this
  ingredient, `{ requires, costs, results }` (sections in that order, slots in recipe order). So a cost can offer
  only what fits the requirement picked above it; when that pick changes, the window asks for the cost again
- a candidate's `data.have` is the count the plain list shows (have / need); without it its `qty`
- `view(candidates, { section, actor, chosen })` (optional, 5.3.0) draws the candidates yourself: return HTML, every
  element with `data-candidate="n"` chooses candidate `n` when clicked. Without `view` the window shows the plain
  list (picture, name). Once a candidate is chosen in the window, `view` is called again with `chosen` set: what it
  returns is that line (e.g. the item with its sockets, the chosen one marked, the others clickable to switch)

```js
api.registerKind({
  id: "my-module.imbue",
  async resolve(ing, actorUuid) {           // one candidate per free socket
    return { candidates: [{ ...ing, name: "Longsword · socket 2", data: { item: "…", socket: 1 } }] };
  },
  view(candidates) {                        // optional: your own drawing of them
    return candidates.map((c, i) => `<div data-candidate="${i}">${c.name}</div>`).join("");
  },
});
```
- the built-in kinds (`item`, `money`, `script`, `actor`, `anyOf`, `table`, `macro`) can not be replaced
- a recipe with a kind nobody registered (its module is not active) is refused before anything is taken

### A shared inventory
A module brings the [shared inventory](README.md#shared-inventory-1) (Beaver's Party Stash does): it is offered in the
setting *Shared inventory*, *Automatic* takes it. Crafting pays costs from its actor and gives results to it with the
system's functions; the module only says which actor it is and can log what happened.

```js
Hooks.once("beavers-crafting.ready", (api) => {
  api.registerInventory({
    id: "my-module",
    label: "My Stash",
    // the actor; with a crafter: the one this crafter uses (undefined: none for them)
    actor: (crafter) => game.actors.getName("Stash"),
    // optional: the items it offers as costs (default: all items of the actor)
    items: () => game.actors.getName("Stash").items.contents,
    // optional: its coins per currency and how they change (default: the system's currency, never exchanged)
    coins: () => ({ gp: 10 }),
    addMoney: async (money, move) => { /* money: { gp: -3 } pays, positive receives */ },
    // optional: after every change (also after addMoney)
    moved: (move) => console.log(move.op, move.crafter?.name, move.recipe, move.entries ?? move.money),
  });
});
```
- `move.op`: `take` (a cost paid from it), `untake` (given back, the crafting failed), `give` (a result put in),
  `ungive` (taken back). `move.entries`: the ledger entries (`name`, `img`, `qty`, `ref` the item's uuid, `undo`);
  `move.money`: per currency, positive.
- A user uses the shared inventory only when they own its actor.

### Recipes that need a module
`modules: ["my-module"]` in a recipe (e.g. in the recipes of a compendium) lists the modules it needs. When one of
them is not active nobody is offered the recipe (crafting window, token context, the actor's own recipes) and
crafting it is refused. The recipe sheet shows a badge with the modules; red when one is missing.
