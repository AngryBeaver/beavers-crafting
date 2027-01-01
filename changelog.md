# Changelog

## 5.8.0
### What crafting used up on a body (dnd5e)
![bodySheet.png](pictures/bodySheet.png)

- the sheet of a body (an NPC token used up as a [body in Cost](README.md#a-body-in-cost)) gets a **Crafting** section
  for the Gamemaster, in the sidebar: what was used up (the shared name, else the recipe's name) and by whom, the
  world time in the tooltip. **Reset crafting** there takes all its marks away. Only when the body has marks.
- new world setting **Crafting section: who used a body** (default on): off, the section shows only the button.
- in dnd5e the token menu no longer has **Reset crafting** (it is on the sheet); other systems keep it there.
- the mark of a line without a shared name keeps the recipe's name (marks made before show the line's id).
- hook `beavers-crafting.resetUsed` (token document, key) after a reset, on the client that reset it: a module resets
  what it keeps with the body (macros.md, Hooks).

## 5.7.0
### A shared inventory
![sharedSettings.png](pictures/sharedSettings.png)

- the party's stash pays costs together with the crafter (README, Settings, *Shared inventory*). Four world settings:
  - **Shared inventory**: *Automatic* (default: the inventory a module brings, e.g. Beaver's Party Stash; none
    without one), *A party actor* or *None*.
  - **Party actor**: the system's party (dnd5e: the primary party) or any actor.
  - **Item costs from the shared inventory** and **Money costs from the shared inventory**: *Stash last* (default:
    the crafter's own first), *Stash first* or *Never from the stash*.
- **Required** is always the crafter's own. An AnyOf in Cost also offers the items of the shared inventory.
- money from the shared inventory: only the coins it has, the biggest first, never more than its part (not
  exchanged); the crafter pays the rest.
- a failed crafting gives each part back to where it came from. A player uses the shared inventory only when they own
  it.
- the crafting window shows on a cost how much the shared inventory pays (stash icon), the chat card lists it.
- recipe sheet, Activation: **Results go to** *The crafter* (default) or *The shared inventory*: the results go into
  the stash (to the crafter when there is none). The chat card says what went in.

  ![resultsTo.png](pictures/resultsTo.png)
- recipe code: `ctx.shared` / `ctx.sharedActor` and `ctx.results.to(actorUuid)`. API: `registerInventory(definition)`
  for a module that brings a shared inventory, `sharedInventoryOf(actor)` (macros.md).
- recommends [Beaver's Party Stash](https://github.com/AngryBeaver/beavers-party-stash).

## 5.6.1
- Russian translation by [Andersants](https://github.com/Andersants)
## 5.6.0
### A body in Cost
![bodyCost.png](pictures/bodyCost.png)

- an actor or an AnyOf of actors can be dropped into **Cost**: a body that is used up once, e.g. harvest a creature
  only once. A token of it must be next to the crafter (the ruler is the distance, as in Required); paying the cost
  marks that token (a flag on the token document) and it cannot pay this cost again. A result still refuses actors.
- the line has a second line in the recipe sheet: **once per body**, an optional **name** to share it (recipes with
  the same name use a body up together; empty: only this recipe) and the switch **per crafter** (each crafter once).
- several tokens: only the ones that can still pay are offered, one token pays only one line, each token of an
  unlinked actor is a body of its own. A failed crafting gives the body back unless the cost is kept on fail.
- the crafting window marks the line **once**, with the shared name (**once · harvest**) and a person icon for per
  crafter; a used-up body says so. The token menu lists a recipe only while the token can still pay it.
- `ctx.targetActor` is the body when Required has no actor.
- a player's crafting asks the Gamemaster's client to set the mark (the module now uses a socket): a Gamemaster must
  be online, otherwise the crafting does not start.
- the Gamemaster's token menu has **Reset crafting** on a used-up token; API `usedOf(tokenUuid)` and
  `resetUsed(tokenUuid, key?)`.

## 5.5.2
- Needs Beaver's System Interface 2.8.0 or newer: every system adapter is built in now, so the modules bsa-D35E,
  bsa-dnd4e, bsa-fallout and bsa-sfrpg are no longer recommended (they can be uninstalled).
- Tested in 16 systems with Beaver's System Interface 2.8.0 (README, Compatibility).

## 5.5.1
- API `tokenActions`: an action with a check to pick (Take Trophies: Survival or Medicine) lists the options,
  `picks: [{ step, options: [{ index, check }] }]`, and `readyWithPicks` (ready once they are picked). Start it with
  `craft(…, { token, checkPicks: { [step]: index } })`: a mobile (Beaver's Mobile Pawn) offers one button per option
  instead of the crafting window. `checkPicks` of `craft` is documented now (macros.md).

## 5.5.0
### Token context: at once
![atOnce.png](pictures/atOnce.png) ![tokenMenu.png](pictures/tokenMenu.png)

- the activation Token context has a switch **At once** on its row in the recipe sheet: a click on the recipe in the
  token menu starts it right away, without the crafting window. When something is still to choose (an option, an
  alternative check of a recipe crafted instantly) or missing, the crafting window opens as before. The section's
  summary shows it: "Token context (at once)"
- the token menu shows two lines per recipe: its name and, below it, the check it rolls (e.g. "Survival:dc 13"), with
  what the recipe's code sets (a DC by the creature); a recipe that starts at once has a bolt
- for modules and macros: the recipe data has `activationOptions` (`{ tokenContext: { atOnce: true } }`), options per
  activation, kept only for activations that are set

### API: started on a token
- `craft(actorUuid, recipeUuid, { token: tokenUuid })`: the token fills the AnyOf lines of Required it fits, as a
  click in the token menu does. On a client without a canvas (a mobile) the caller vouches the token is in reach: it
  counts without the reach and wall check. With a canvas the normal check runs
- `tokenActions(tokenUuid, actorUuid)`: what the token menu offers on a token: recipe, name, image, check, at once,
  ready. See [Started on a token](macros.md#started-on-a-token)
- an actor next to you chosen for an AnyOf of actors names its token: `flags["beavers-crafting"].token` on the
  component of the chosen ingredient (uuid of the token document). Recipe code finds the token without a canvas, and
  of a linked actor with several tokens the one that was chosen
- the token menu: a second right-click while the first menu is still on its way (the previews take a moment) shows
  only the second menu; a click elsewhere, Escape or panning also stops a menu on its way

## 5.4.0
### The container
Beaver's Crafting's own container (for systems without containers of their own) is no longer experimental.
- its sheet has the look of the recipe sheet, also in the dark theme: mode, the contents (picture, name, quantity with
  − / +, take out, delete) and the drop area; no "experimental" note
- the mode (book / bag) is saved like the other fields of the sheet; the picture follows the mode only while it is the
  picture of a mode, a picture of your own stays
- putting an item in: one next to the container (same actor, both in the world) is moved in, one from another actor or
  a compendium is copied in; before, an item of another actor was not added at all, and one from a compendium was
  changed in the compendium (or failed). An actor's item can not go into a container in the world (a message says so)
- crafted, a container arrives with its contents as one result of the crafting: Beaver's container and the dnd5e
  container. Before, the contents were copied by a separate step afterwards, which could miss them (a container
  made in the world)
- a crafting that fails after the container was given (e.g. a later result can not be given) takes back the container
  with its contents; before, the contents stayed, hidden, until the daily cleanup let them out
- dnd5e: a crafted container no longer stacks onto one the actor has, each comes with its own contents
- a container dropped onto an actor copies its contents once, on the client that dropped it (before, every client that
  was online did)
- the daily cleanup (items whose container is gone) also covers NPCs and all other actors, not only player characters
- README: a section [Container](README.md#container) with a new picture

## 5.3.5
- the crafting tab is added to actor sheets only: before, the sheet of an item an actor owns (and other windows that
  belong to an actor, e.g. a token's configuration) got it as well
- a cost that can not be given back when a crafting fails (e.g. it was deleted meanwhile) no longer leaves the crafting
  running forever: it ends as failed, the other costs are given back
- the crafting window: an error while crafting is shown, the window stays open; before, nothing happened
- README: the download count badge counts all releases; it counted only the newest 100, so it shrank with every release

## 5.3.4
- a recipe crafted through the API (`craft` with its uuid, e.g. Imbued Gear's socket actions) shows the name and image of
  its item too: 5.3.3 fixed the crafting window, here the chat and the notifications kept the ones of the first save (#191)

## 5.3.3
- a recipe shows the name and image of its item: before, the crafting window and the chat kept the ones of the first
  save, e.g. "Loot" of an item made with Foundry's Create Item and renamed later, or the original's name of a
  duplicated recipe (#191)

## 5.3.2
- recommends Beaver's Imbued Gear (sockets and essences for dnd5e); README: a section on it under Ready-made content
- the crafting window: a check picked there is the one rolled also when the recipe code sets the checks (`ctx.checks` in
  `chosen`, e.g. Imbued Gear's "Jeweler's Tools or Arcana"); before, a dialog asked again
- a result added by code can carry flags (`ctx.results.add({ …, data: { flags } })`): the created item gets them
- hook `beavers-crafting.chatCardResult` (result, row, crafting): a module can add to a result's row of the chat card
  (`row.extra`, HTML), e.g. Imbued Gear the sockets of looted gear

## 5.3.1
- the crafting window: money that recipe code adds (`ctx.costs.money`) shows the coins of its currency; before, a broken picture and the bare currency key ("gp")

## 5.3.0
- needs Beaver's System Interface 2.7.0 (was 2.6.0); no longer recommends bsa-a5e, bsa-pf1, bsa-swade and bsa-wfrp4e:
  Beaver's System Interface 2.7.0 has them built in (the old modules can be uninstalled)
- The crafting window shows the checks the crafting rolls: when recipe code or a crafting hook changes the checks
  (`ctx.checks` in `chosen`), the window shows the changed ones, not the recipe's (FEATURES 44)
- Any choice is made in the window: an ingredient of another module's kind that offers candidates (e.g. which item
  and socket to imbue) opens its list under the line like an AnyOf; the pick shows at once what it gives. Before,
  these were asked in a popup at the start
- A result still to choose shows a question mark until it is chosen
### For modules
- `registerKind`: the new optional `view(candidates, { section, actor, chosen })` draws the candidates of a choice
  yourself (HTML; `data-candidate="n"` picks candidate n), and the line once chosen. Without it the plain list
  ([macros.md](macros.md#own-ingredient-kinds))
- `resolve` gets a fifth argument, `context`: what was resolved before this ingredient (`{ requires, costs, results }`),
  so its candidates can depend on an earlier pick. A changed pick asks the later picks of such kinds again
- a candidate's `data.have` is the count the window's list shows

## 5.2.1
- Recipe code and the hook `check` get the margin of a roll as `info.result.margin` (how far above or below what it
  needed; Beaver's System Interface 2.7). It is kept in the crafting's check log and survives the hook `checkResult`.

## 5.2.0
### For modules
- [Code and API](macros.md) is now one page for all code, from a Script to a module, from easy to advanced; the
  README shows what code can do and links there.
- The API is directly on `game["beavers-crafting"]`: `craft`, `rollCheck`, `recipeOf`, `craftingOf`,
  `craftingsOf`, `legacyReport`, `addBuiltinHook` and the new `registerKind`, `hasKind`. What [Code and API](macros.md)
  lists stays; an endpoint is removed only after it warned for a whole major version. The warning names what to use
  instead, or that there is no replacement.
- Deprecated, still working with a warning once per session, removed in 6.0 (the rule holds from 5.2.0 on; 5.x is
  left to move):
  - `game["beavers-crafting"].v5` (5.0's name for the API): the same functions directly on `game["beavers-crafting"]`.
  - `v5.plan`, `v5.evaluate`, `v5.previewOf`, `v5.statusOf`, `v5.craftRecipe`, `v5.craftChosen` (parts of the
    crafting window; use `craft`).
  - the 4.x objects `Crafting`, `Recipe`, `Settings`, `RecipeCompendium`, `RecipeKnowledge` (`Crafting`: use `craft`,
    `Recipe`: `recipeOf`, `Settings`: `game.settings.get`; the others without a replacement).
  - `v5.Machine`, `v5.foundryPorts`, `v5.recipeFromLegacy`, `v5.craftingFromLegacy`, `v5.recipeOfData` (reachable since
    5.0, never announced; parts of crafting itself), without a replacement.
- Modules can add their own ingredient kinds: `game["beavers-crafting"].registerKind({...})` (types:
  `KindDefinition`). They are checked, carried out and undone like the built-in kinds. The built-in kinds can not be
  replaced.
- A recipe can list the modules it needs (`modules: [...]`): without them nobody is offered it (crafting window, token
  context, the actor's own recipes) and it can't be crafted. The recipe sheet shows a badge "Needs N module(s)", red
  "Module missing: not offered" when one is not active; its tooltip names them.
- A recipe with an ingredient kind nobody registered (its module is not active) is refused before anything is taken.
  Before, such an ingredient was skipped: the costs were taken and that result was never given.
- Types for a row of **Crafting hooks** a module ships: `CraftingHookRow`.

## 5.1.5
### Systems
- Needs Beaver's System Interface 2.6.0: it includes the adapters for dnd5e, pf2e and Cyberpunk RED, the modules
  bsa-dnd5e, bsa-pf2e and bsa-cyberpunk-red-core are no longer needed (and no longer recommended). New: Daggerheart.
- Tested in 15 systems (Compatibility in the README).

## 5.1.4
### Old recipe copies in your world
- After an update the Gamemaster is told when the world has old copies of compendium recipes: they are no longer
  needed, crafting works from the compendium directly, and a world recipe with the same name hides the compendium's,
  also for players who can't see it. One dialog lists them by module; "Delete them" removes them. Asked at every login
  until "Delete them" or "Keep them" is chosen, again after the next update of a module.
- Checked: the compendium of Beaver's Crafting (dnd5e tool recipes) and every module that asks for it in its
  module.json: `"flags": { "beavers-crafting": { "outdatedCheck": true } }` (Beaver's Looting, Potions, Artificers
  Crafting). Copies on actors keep working and are only counted.

## 5.1.2
### Fixes
- Recipes in compendiums (5.1.0) were not listed after logging in, only after a compendium had changed: right after the
  login Foundry's index of a compendium does not have the recipe flag yet. Each compendium is now indexed once when the
  recipes are loaded (compendiums of the system only when they are indexed already: they hold no recipes and can be
  very large).

## 5.1.1
### Fixes
- The window of the setting **Code on the 4.x API** opens at once and shows what it reads (world, actors, each
  compendium) with a progress bar. It reads only the recipes of a compendium, not all its items: much faster in
  systems with large compendiums. The result is kept for the session; **Read again** reads anew. Same design as the
  other settings windows.

## 5.1.0
### Crafting
- Recipes in compendiums can be crafted without importing them: the crafting window, the recipe list and the token
  menu list the recipes of every compendium the user may see (its ownership decides, as in the sidebar). A world
  recipe of the same name, or imported from the compendium, replaces it. Loaded once per login, again when a
  compendium changes.

## 5.0.0
A new core: the same crafting, built so that it can not lose items or money halfway and so that code has one API.
Recipes, craftings and code of 4.x keep working; code written for 4.x until 6.0.

### Crafting
- Every crafting has a clear status (running, succeeded, failed) and a ledger of what was taken and given. An error
  halfway (a missing item, a module that fails) gives back exactly what was taken; before, items or money could be
  lost.
- The crafting window, the recipe list, the token menu and crafting itself decide with the same check: what the window
  shows craftable can be crafted. Choices made in the window (one of, AnyOf, the token) stay when it redraws, e.g.
  when a token moves.
- Craftings started with 4.x go on with 5.0.

### Recipes
- The recipe sheet saves the recipe in the shape of 5.0. Older recipes, also from before 4.0, are read as they are:
  the world migrations are gone. A recipe saved by 5.0 can not be read by 4.x.
- The recipe currency is an ordinary money cost (the coin button).

### Code
- One API for recipe code, crafting hooks and Foundry hooks: `ctx` (costs, results, checks, `ctx.data` stored with the
  crafting, `ctx.note`, `ctx.fail`, `ctx.waitFor`). Recipe code is one object `{ chosen, start, check, finish }`; the
  new moment `check` can change what a rolled check counts. See [Code](macros.md).
- New hooks `beavers-crafting.chosen`, `.check`, `.finish` with `ctx`, also as crafting hook rows; `start` gets `ctx`
  as fourth argument, `checkResult` `context.ctx`, `processed` `data.ctx`.
- Types for macro authors: `types/beavers-crafting.d.ts`.
- Code of 4.x (`result`, `recipeData`, `requiredChosen` / `inputChosen` / `resultChosen`, a plain macro body) works
  through a compatibility view until 6.0, with a warning once per recipe. New setting **Code on the 4.x API** lists it.

### Security
- Code a player wrote never runs on a Gamemaster's computer: recipe code, AnyOf, Scripts and now also Macro results.
  That is checked only on the Gamemaster's computer; on a player's computer everything runs (what a player can do there
  they can do from the console anyway).
- "Player editing of recipes" is a standard for players (what the sheets let them change), not a protection: the
  refusal of changes made from the console is gone, and **Unlocked** no longer lets player code run on the Gamemaster's
  computer. A Gamemaster trusts such code on its sheet.

### For module authors
- `game["beavers-crafting"].v5`: `craft`, `plan`, `evaluate`, `previewOf`, `statusOf`, `rollCheck`, `legacyReport`.
- `game["beavers-crafting"].Crafting` stays as a facade over 5.0 until 6.0 (`from(…).craft()`, `fromRecipe`,
  `new Crafting(data, actor)`). Removed: `Result`, `TestHandler`, `RecipeCompendium`'s checks (it still lists recipes),
  `Recipe.runMacro` / `executeMacro`, `game["beavers-crafting"].migrate*`.
- `checkResult`: `context.crafting` is the 5.0 crafting (`recipe`, `checks`, `data`; `name` and `img` as before).

## 4.21.5
### Fixes
- beavers-looting did not work since 4.21.3 unless "Player editing of recipes" was **Unlocked**: every search and
  harvest showed "the code of … was changed by a player and does not run". A recipe macro may rewrite the macro of its
  crafting (looting does this to carry what was decided about the body); the new code was taken for a player's change.
  Now code that trusted code (the recipe macro, a start hook) writes is trusted too. A crafting stored "by interaction"
  keeps it after a reload for the player who started it; on the client of a Gamemaster or of another player it still
  does not run, since a player could have changed it on the actor.

## 4.21.4
### Fixes
- Crafting window: a money cost (added with the coin button) showed a question mark instead of whether the actor can
  pay it. Only the display was wrong: crafting already refused when the money was missing.

## 4.21.3
### Player editing of recipes
A new setting decides what players may change on recipes, AnyOf and Scripts: **Locked** (default, players only read),
**Without code** (costs, results and checks, not the macro) or **Unlocked** (as before). The sheets are read-only
accordingly, and changes a player makes otherwise (e.g. by a macro) are refused.

Code of recipes, AnyOf and Scripts now runs only when a Gamemaster wrote it, or it is the code of the recipe it was
learned from (or the setting is unlocked). Before, a player could change the macro of a learned recipe and it ran on
the Gamemaster's computer when the Gamemaster crafted with that actor or only opened its crafting window. Code a
player changed shows **Trust this code** to the Gamemaster. See [Player editing of recipes](README.md#player-editing-of-recipes).

### Fixes
- Migration of old worlds (data version 2): the step to version 3 was skipped, and every client ran the migrations.
  Now only the Gamemaster migrates, step by step.

## 4.21.2
### Fixes
- A recipe macro (old form) that failed threw a second error: the money was already paid and the crafting was lost.
  Now the macro runs before anything is paid; when it fails, nothing is taken, no check is rolled and the crafting
  ends as failed. The same error is fixed for the macro of an AnyOf.
- **Required** with an AnyOf that matches nothing skipped all other requirements: the recipe showed as craftable while
  tools were missing. Now every requirement is checked, and an AnyOf requirement without a match makes the recipe not
  usable.
- Several AnyOf costs: one match was enough for the filter *usable*. Now each one must match; AnyOf alternatives of one
  "one of" group need only one.
- Crafting for an **unlinked token** crafted for its world actor. The crafting window now crafts for the token's actor.
  `Crafting.from` and `Crafting.fromRecipe` take the actor, its uuid or (as before) the id of a world actor.

## 4.21.1
### Pick the check before an instant crafting
A recipe crafted **instantly** rolls all its checks at once. A step with alternative checks (e.g. *Nature* or
*Poisoner's Kit*) is now picked in the crafting window: click the check you want, the first one is picked. Nothing asks
while the checks are rolled.

### Fix: closing the choice of a check
In the Crafting tab, a step with alternative checks asks which one to roll. Closing that dialog threw an error; now it
means "not now": nothing is rolled or counted, the next click on the progress asks again.

See [Choose a recipe](README.md#choose-a-recipe) and [Progress](README.md#progress).

## 4.21.0
### Time to craft per recipe
A recipe decides itself whether it is crafted instantly or by interaction. The section **Activation** has a new row
**Time to craft**:
- **World setting** (default): as before, the setting *Time to craft* decides.
- **Instantly**: the checks are rolled right away and the results arrive at once.
- **By interaction**: the crafting waits in the Crafting tab of the actor; each click on its progress rolls the next
  check.

A quick action, like searching a body, can be instant while long craftings wait in the Crafting tab, whatever the
world setting says.

![activation.png](pictures/activation.png)

### Beaver's Looting
[Beaver's Looting](https://github.com/AngryBeaver/beavers-looting) is recommended: search and harvest dead creatures
(dnd5e), see [Looting and Harvesting](README.md#looting-and-harvesting-dnd5e).

See [Activation](README.md#activation).

## 4.20.1
### A badge for recipes outside the crafting window
A recipe that is only started another way (e.g. *Token context*) is not listed in the crafting window, which is easy
to miss when you edit it. Its sheet now shows a badge **Not in the crafting window** next to the kind and folder; a
click on it opens the section *Activation* and shows it.

![notInWindow.png](pictures/notInWindow.png)

See [Activation](README.md#activation).

## 4.20.0
### Activation: start a recipe from a token
A recipe has a new section **Activation**: where it is started. Nothing set is the **crafting window**, as before.
The first new way is **Token context**: right-click a token next to you, e.g. a dead wolf, and the recipes you can
start on it are listed next to it with their name and image. A click opens the crafting window with the recipe selected
and the token filled in.

![tokenContext.png](pictures/tokenContext.png)

The section is above Macro and folded; add a way with the buttons below the list, remove it with the bin.

![activation.png](pictures/activation.png)

- a recipe is listed on a token when the token fits an actor in Required (an actor next to you, or an AnyOf of
  actors), is in reach and no wall is in between
- who crafts: your selected token, otherwise your character
- players can right-click tokens they do not own; the GM sees the list next to the token HUD
- a recipe with only Token context is not listed in the crafting window
- more in the README: [Activation](README.md#activation)

## 4.19.0
### AnyOf for actors
An AnyOf can now stand for **any actor next to the crafter** instead of an item: any dead creature to loot, any NPC to
talk to, any horse to ride. Switch **Matches** on the AnyOf sheet to "actors next to the crafter"; the macro gets
`actor`, `token` and `crafter` and returns `true` when the actor fits.

```js
return actor.statuses.has("dead")      // any dead creature
return actor.type === "npc"            // any NPC
```
Drop an actor on the sheet to test it: ✓ it matches, ✗ it does not.

![anyOfActors.png](pictures/anyOfActors.png)

Drop the AnyOf into **Required** of a recipe; the number of the line is the distance in grid spaces. When crafting, the
matching tokens in reach are the choices, and the crafting window says why none is there.

![anyOfActorsCrafting.png](pictures/anyOfActorsCrafting.png)

- only in Required; a token behind a wall does not count, your own token never counts
- the crafting window shows the distance and the reason when it is missing (no token, none matches in reach, a wall)
- AnyOf sheet: the image of the tested item no longer fills the sheet
- more in the README: [Any actor next to you](README.md#any-actor-next-to-you)

## 4.18.3
- the hook `beavers-crafting.start` gets a third argument `waitFor(promise)`, like `checkResult`: the crafting checks the
  recipe only after the promise, so a listener can load items or ask a dialog first. The macros on `start` in Crafting
  hooks are waited for by themselves (before, an async one changed the recipe too late)

  ```js
  Hooks.on("beavers-crafting.start", (recipe, actor, waitFor) => {
    waitFor((async () => {
      const result = Object.values(recipe.output).flatMap((group) => Object.values(group))[0];
      const item = await fromUuid(result.uuid);    // e.g. look at what is crafted
      if (item?.type === "weapon") recipe.beaversTests.ands[1].hits = 1;
    })());
  });
  ```
- README: the Artificer class comes from Eberron: Forge of the Artificer (official Foundry module or your D&D Beyond copy)
- more in the README: [beavers-crafting.start](README.md#beavers-craftingstart)

## 4.18.2
### Crafting hooks from other modules
Another module can now ship its own rows in **Crafting hooks**, like Lucky: the GM sees them in the list, can switch
them off, edit them or reset them, and the cube names the module that ships them. The first one is
"Artificer: halved crafting time" of [Beaver's Artificer's Crafting](https://github.com/AngryBeaver/beavers-artificers-crafting).

```js
Hooks.once("beavers-crafting.ready", (api) => {
  api.addBuiltinHook({
    name: "Artificer: halved crafting time", // the id of the row, keep it stable
    hook: "start",                           // start, checkResult, processed, preLearn, forget
    module: "beavers-artificers-crafting",   // your module id, shown on the cube
    version: 1,                              // raise it to replace the GM's stored copy on update
    active: true,
    description: "An Artificer needs half the time to craft magic items.",
    code: `/* change the recipe for this actor */`,
  });
});
```
- `game["beavers-crafting"].addBuiltinHook({ name, hook, code, description, module, version })`; a module adds its rows
  on the new hook `beavers-crafting.ready`
- more in the README: [Crafting hooks](README.md#crafting-hooks)

## 4.18.1
- crafting window: an actor next to you shows its distance (ruler and grid spaces) where other lines show the quantity

  ![requiredActorMissing.png](pictures/requiredActorMissing.png)

## 4.18.0
### An actor next to you
A recipe can now require **an actor next to you**: the forge, the alchemist's lab, the master smith who teaches you.
Drop the actor into **Required**; a token of it must stand next to a token of the crafting actor, with no wall in
between.

![requiredActor.png](pictures/requiredActor.png)

- the number of the line is the distance in grid spaces: 1 is next to it, 3 leaves two free spaces between
- a token counts if it is of that actor, was made from it (unlinked tokens), or has its name
- the crafting window names what is missing (no token on the scene, not next to it, a wall in between) and updates
  when a token moves
- more in the README: [Required](README.md#required)

## 4.17.1
- the hook **`beavers-crafting.start`** also gets the actor who crafts: `(recipe, actor)`, so a module can change the
  recipe for that actor (e.g. class rules)

## 4.17.0
### Crafting hooks
New setting **Crafting hooks** (GM): run macros when something happens while crafting (a crafting starts, a check is
rolled, a crafting is done, a recipe is learned or forgotten). Switch them on or off, edit them, add your own; hover a
row to see what it does.

![crafting-hooks.png](pictures/crafting-hooks.png)

The edit window shows what the macro gets for the chosen hook. Hooks shipped with the module (with a cube) are updated
with it and can be reset to the shipped version.

![crafting-hook-lucky.png](pictures/crafting-hook-lucky.png)

### Lucky (dnd5e)
The first shipped hook, active: if the actor has the Lucky feat, a failed crafting check can be retried once for a Luck
Point; 15 seconds to choose Retry or Cancel, then the result is kept.

![lucky.png](pictures/lucky.png)

### More
- new hook **`beavers-crafting.checkResult`**: after each check of a crafting is rolled and before it counts. Listeners
  get the actor, the crafting, the check, the progress so far and the result, and can change the result, roll the check
  again (`reroll()`, counted in `rerolls`) or make it not count; `waitFor(promise)` lets the crafting wait for a dialog
- a check that counts more successes than its step still needs does not carry them into the next step
- fix: a recipe could be started without the materials (#63). It then failed at once, and with "Consume cost on fail"
  the materials the actor did have were used up. Now crafting is refused with a message that names what is missing;
  nothing is paid or recorded
- fix: the time of the last check of a crafting could be wrong (`lastAt` was combined with `|` instead of `||`)
- internal: clean up of the crafting and result code (one rule for "process this cost now", one check of what the
  actor has for crafting and the crafting window), stale TODOs replaced by notes
- more in the README: [Crafting hooks](README.md#crafting-hooks), [Lucky](README.md#lucky-dnd5e),
  [beavers-crafting.checkResult](README.md#beavers-craftingcheckresult)

## 4.16.1
- fix: a recipe with an AnyOf (e.g. "Any Potion", "Any Mushroom") did not use the chosen item: "Missing: …" although the
  actor had it (4.15.1, 4.16.0). The AnyOf now gets the actor's items again, not copies without type and quantity.
  - AnyOf macros get the item again (`item.system` …), as documented; this also fixes the "available" / "usable"
    filters of the crafting window for such recipes
- fix: when no item matches an AnyOf, crafting is refused with a message instead of an error in the
  console; cancelling the choice refuses it as well

## 4.16.0
- checks: new switch **Fails in a row** next to "Fails allowed": a success resets the failed checks, the crafting fails
  only after that many fails in a row (shown in the recipe sheet, the crafting window, the chat card and the actor tab)
- recipe macro: new moment `requiredChosen(component, preview)`, once per requirement after the choices are made and
  before `inputChosen`; e.g. the item an AnyOf in Required stands for can set the cost
- D&D 2024 Tool Recipes: new recipe **Scribe Spell Scroll** (proficiency in Arcana or with Calligrapher's Supplies, a
  prepared spell, no spell slot; cost and days of work by the spell's level; the scroll gets the scribe's spell save DC
  and attack bonus), with the Script "Proficient in Arcana or with Calligrapher's Supplies" and the AnyOf "Prepared spell"
  - the price of Material components the spell consumes is a second money line, "Gold (material components)"

## 4.15.1
- cleanup: the example compendium "ingredients" and its 50 mushroom icons are no longer shipped, they made the
  package huge
  - ingredients already imported into a world stay as they are, but lose their icons
- Call of Cthulhu 7th Edition (CoC7): supported through Beaver's System Interface 2.5.0, which has the adapter built in
  (skill, characteristic, luck and sanity checks; no currencies)
- Beaver's System Interface verified 2.5.0; bsa-swnr is no longer recommended, swnr is built in there now

## 4.15.0
### Recipes and blueprints
A recipe can now be a **blueprint**: the actor has to learn it before crafting it. Players learn from the crafting
window, by drag & drop, or by crafting a recipe whose result is a recipe; the GM approves by default.

![showcase-recipe-sheet-kind.png](pictures/showcase-recipe-sheet-kind.png)
![showcase-not-known.png](pictures/showcase-not-known.png)
![showcase-request-card.png](pictures/showcase-request-card.png)

- more in the README: [Recipes and blueprints](README.md#recipes-and-blueprints-1)

### Details
- recipes and blueprints: the recipe sheet has a kind under the name
  - **Recipe** (default, as before): everyone who sees it can craft it
  - **Blueprint**: listed greyed until the actor learned it; crafting it is refused
- learning: a recipe item on the actor is a known recipe
  - **Learn** in the crafting window (top right), drag & drop, a recipe whose result is a recipe, or
    `game["beavers-crafting"].RecipeKnowledge.learn(actor, uuid)`
  - players: new setting "Learning recipes", **Gamemaster approves** (default: "Waiting for approval", a whispered
    chat card with Allow / Reject, the answer as a popup) or **Players learn directly**
  - a recipe is learned once: a second copy (same source, or same name) is refused with a message
  - **Forget** in the crafting window (top right) removes it at once
  - the filter "own" is now called "known"
  - an open crafting window follows what its actor learns and forgets
  - once learned, a world recipe is listed only as the actor's own copy, not twice
- crafting window: each recipe shows its kind icon (scroll = recipe, compass = blueprint), yellow when craftable now,
  grey when not (replaces the green dot); the header shows the kind and folder, then tool, cost and result
- hooks `beavers-crafting.preLearn` (return false to refuse) and `beavers-crafting.forget`

## 4.14.0
- the compendium "D&D 2024 Artificer Recipes" moved to its own module
  [Beaver's Artificer's Crafting](https://github.com/AngryBeaver/beavers-artificers-crafting):
  Tinker's Magic with its uses counted, and the 56 plans of Replicate Magic Item
  - it is listed as a recommended module
  - recipes already imported into a world stay as they are

## 4.13.0
- Script items can now also be a cost: drop a Script with `pay()` into "Cost"
  - `pay()` runs when the other costs are paid, the optional `refund()` when a failed crafting gives the costs back
  - the optional `check()` says whether it can be paid: the recipe list and the crafting window show it before the start
  - e.g. uses of a feature, spell slots or XP; examples in the README ("Script") and macros.md ("Script costs")
- Scripts have a quantity, like items, in "Required" and "Cost": `check(quantity)`, `pay(quantity)`, `refund(quantity)`
  - the same Script several times in a section is checked and paid once with the sum
  - scripts that ignore the quantity work as before
  - a Script with `pay()` can also be a requirement: only `check()` runs, e.g. "at least one use left"
- Script sheet: says when a script has neither `check()` nor `pay()`; the test with an actor also works for costs
- README: new section "Script"

## 4.12.2
- containers have their own sheet too, like recipes, AnyOf and Script: image, name, mode, contents and the drop area

## 4.12.1
- AnyOf and Script items have their own sheet, like recipes: image, name, the code and the test drop area
  - the button "System sheet" opens the sheet of the system for price, weight, description …
  - another sheet can still be chosen per item in Foundry's sheet configuration
- recipe, AnyOf and Script sheets: solid background in the dark theme instead of the transparent one
- fix: AnyOf and Script sheets failed on the new item sheets of the systems: "this.app._dragDrop.filter is not a function"
- fix: the empty tools icon of the recipe list did not load on Linux servers (e.g. the Forge)
- module.json: icon, cover and screenshots for the package browsers (icon "Anvil impact" by Lorc, game-icons.net, CC BY 3.0)

## 4.12.0
- new compendium "D&D 2024 Artificer Recipes"
  - Tinker's Magic: one of 31 items, without cost; requires Tinker's Tools and the Tinker's Magic feature (matched by name)
  - the items do not stack and vanish after the next long rest, like Fast Crafting
  - the uses per long rest (Intelligence modifier) are not tracked
- README: SRD 5.2 attribution (CC-BY-4.0) for the D&D 2024 Tool Recipes

## 4.11.0
- new item type "Script": a small script as an item, like AnyOf (icon: green cog)
  - for now a requirement: `check()` returns true when it is met, otherwise false or a text with the reason
  - can only be dropped into "Required", and only when it has a `check()`
  - checked before anything is chosen: the recipe list, the filters and the crafting window show it as not met, start is blocked
  - the reason is shown in the crafting window; drop an actor on the script's sheet to test it
  - like required items it is only checked when "Recipes use required Items" is on
  - see macros.md "Script requirements"
- D&D 2024 Tool Recipes: requirements as Script items in the folder "Requirements"
  - one "Proficient with <tool>" per tool, with the tool's icon
  - every recipe requires the tool itself and "Proficient with <tool>"; Fast Crafting also the Crafter feat (Player's Handbook feat as required item)
  - a missing proficiency or feat now shows in the recipe list, not only when crafting starts
- dnd5e: the item types of the create dialog moved into the dnd5e file

## 4.10.0
- new: results can be marked "no stack" in the recipe sheet (layer icon next to the result)
  - the produced item is always added as its own item, never merged with items of the same name
  - no stack items are not used as ingredients or required items of other recipes
- D&D 2024 Tool Recipes: Fast Crafting (Crafter feat), folder "Fast Crafting"
  - one recipe per tool of the feat's table, no cost, needs the Crafter feat and proficiency with the tool
  - the item is no stack and falls apart (is removed, with a chat message) when the actor finishes the next long rest
  - only dnd5e's own long rest removes it; one item per long rest is up to the players
- D&D 2024 Tool Recipes: the compendium sorts the recipes into the folders "Tools" and "Fast Crafting"
- dnd5e specific code moved into its own file, loaded only for dnd5e

## 4.9.2
- D&D 2024 Tool Recipes: optional setting "Crafter feat discount on tool recipes" (dnd5e only)
  - with the Crafter feat the raw materials cost 40% of the item's price instead of half
  - the crafting days always follow the full price of the item
  - fix: the raw materials are rounded down (was up), as the rules say
  - the step is named "Day of work" instead of "Craft"
  - recipes imported into the world before keep their old macro, import them again

## 4.9.1
- fix: the check type list of the recipe sheet showed untranslated texts
- README: videos showing how to create a recipe and how to craft it

## 4.9.0
- recipe macro can run at different moments
  - write one object with a function per moment: `start`, `inputChosen(component, preview)`, `resultChosen(component, preview)`, `finish(success)`
  - `inputChosen` / `resultChosen` run for every chosen cost and result before anything is checked or paid, so quantities and money can still be changed (e.g. half the price of the chosen result)
  - the crafting window shows these changes as a preview
  - the old form (plain code) keeps running when the crafting starts
  - the example in the recipe sheet shows the new form
- new compendium "D&D 2024 Tool Recipes" (dnd5e only)
  - one recipe per tool with everything the tool can craft by the 2024 rules, choose the item when crafting
  - the raw materials cost half the price of the chosen item (recipe macro)
  - one "Craft" step per day of work: a day per 10 GP of the item's price, it cannot fail
  - proficiency with the tool is needed
  - uses the items of the Player's Handbook when it is active, otherwise the free dnd5e equipment (SRD 5.2)
- fix: money was paid but not given back when a recipe macro failed

## 4.8.4
- redesign recipe sheet
  - recipes open their own sheet, independent of the system's item sheet
  - recipes are recognized by their flag, whatever item type the system uses
  - "System sheet" button opens the system's sheet for price, weight, description …
  - another sheet can still be chosen per item in Foundry's sheet configuration
  - follows Foundry's dark and light mode
  - header with image, name and folder; the folder is edited in place
  - foldable sections instead of tabs: instruction, required, cost, results, checks, macro
    - empty instruction and macro start folded
  - arrow from cost to results, like in the crafting window
  - "one of" alternatives are shown explicitly, every entry has its own "or" drop zone
  - money can be added in every drop zone and its currency changed in the line
  - "crafted" flag as a hammer next to the item name
  - checks as numbered steps with alternative checks, test type select with icons
  - example for the macro that works in every system
  - read only view for players
- fix: adding steps or alternative checks could pick a wrong id (e.g. after 9 steps)

## 4.8.3
- redesign crafting chat message
  - adapts to dark / light mode and the system's chat style
  - outcome, checks, results, used items and tools at a glance; the reason when it fails
  - "draggable chat result" works on the new message too

## 4.8.2
- crafting compendium: open decisions are made inline instead of in a popup
  - "choose one" and "any of" are highlighted when crafting while still undecided
  - "any of" lists the matching items inline when clicked, with have / need
  - a made choice can be undone
- clearer have / need display
- remove unused pictures
## 4.8.1
- redesign crafting tab in actor sheets
  - adapts to the colors and fonts of each system's sheet
  - progress of checks, next check and roll/finish button per crafting
  - collapsible folders and details
## 4.8.0
- redesign crafting compendium
## 4.7.0
- foundry v14 support
  - replace deprecated deletion keys, globals and hooks
  - minimum foundry version is now 13
- build with esbuild and pnpm instead of gulp, releases via github workflow
## 4.6.2
- currency-component have a dropdown on edit.
## 4.6.1
- fix chatLog feature to drag items from it.
## 4.6.0
- start support for currency as virtual item.
  - currency can now be used optional
  - currency can now be used as a result of the recipe.
## 4.5.2
- fix tab for pf1e
- remove unsupported v14 handlebar modules
## 4.5.1
- readd dnd5e container support
## 4.5.0
- add support for macro output
## 4.4.5
- fix tab toggle in some systems e.g. pf2e
## 4.4.4
- fix beavers container in some systems
  - when adding or removing items to containers those are not hidden or disabled in itemDirectory instantly accordingly.
## 4.4.3
- fix recipe compendium
  - add container !!
## 4.4.2
- fix beavers item button
  - add container
  - enable disable will repaint itemDirectory accordingly.
## 4.4.1
- fix deletion of container
  - handle content of those container gracefully.
  - periodically check for abandoned containers and release its content.
## 4.4.0
- add experimental container
## 4.3.3
- fix createBeaversItem button only appears when user has permission to create items.
- fix creating Items with BeaverIteamDialog now opens the item sheet.
## 4.3.2
- possibility to enable a seperate CreateBeaver`sItem dialog button.
## 4.3.1
- fix recipe compendium
  - header style
  - localisation
## 4.3.0
- feat: add searchbar for recipe compendium: [#146](https://github.com/AngryBeaver/beavers-crafting/issues/146)
## 4.2.1
- fix default value for Tests that has not been stored.
## 4.2.0
- enable anyOf for result it will currently use all items of the world regardless of ownership. It will currently not lookup compendiums.
## 4.1.7
- fix ownership of items. At somepoint ownership has been reworked by foundry now i get all items for game.items not only those the user can see.
## 4.1.6
- fix create item for dnd5e v5.2.x thx to [Corbeaux12](https://github.com/Corbeaux12)
## 4.1.5
- add fr language thx to [Michel](https://github.com/jehan-michel)
## 4.1.4
- fix consume on Error
- add resizeable to item sheets v2
## 4.1.3
- fix tidy 5e actor tab
- fix click to show item preview
## 4.1.2
- fix a bug with drop-area for dnd applicationV1 system
## 4.1.1
- fix a bug with missing hbs file thanks to Matt/WookieeChan to point that out.
## 4.1.0
- re-style
- add color scheme
- fix drop-area for some applicationV1 systems
## 4.0.15
- more fixes for ApplicationV2 tested on wfrp4e
## 4.0.14
- fix for ApplicationV2 tested on dnd5 v5
- fixed problmen with more then 10 items.~~
## 4.0.13
- remove dnd5.preuseItem (is deprecated, system specific and there is no replacement of that sort)
- fix adding bastion features.
## 4.0.12
- fix recipeCompendium for foundry v13.338
## 4.0.11
- fix recipe for some systems using formApplication
## 4.0.10
- fix for systems not using formApplication as itemSheet.
  - fix updating changes for selectBoxes in test section.
  - fix removing test sections
  - fix removing currency,
  - fix updating changes for input boxes just created e.g. currency or tests
  - fix checkbox for consume tests
  - fix recipe item macro button reloading the page
  - fix progress recipes on actor
- ui changes
  - remove submit button for recipe macros
  - use full size for macro textarea
  - fix text-area color to be also white
  - dnd5e fix remove borders for recipe creation
  - a5e fix test hits input not visible
## 4.0.9
- ui-stuff
  - crafting-app dimensions from 700 to 900 width
  - crafting-app sections default to min-width:200px -> 300px.
  - store crafting-app dimensions per client
  - fix ui bug crafting-details on actor.
- v14 compatible changes
## 4.0.8
- v13 ready 
## 4.0.7
- fix consume money on failed check
## 4.0.6
- fix ToolTest migration
## 4.0.5
- migration is now an asynchronous Task that will not break the module.
## 4.0.4
- translated to Brazilian Portuguese by [Andersants](https://github.com/Andersants)
## 4.0.3
- remove potential bug with migrate scripts.
- fix recipeSheet for systems without Formapplication e.g. a5e
## 4.0.1 + 4.0.2
- fix compatibility warnings for v14
## 4.0.0
- rework tests
  - tests are now modular
  - different game systems can have their own tests
  - dev's could register additional tests
⚠️ breaking
  - there is a migration script transform any existing recipe to the new structure once
  - you can start this process again manually.
````javascript
game["beavers-crafting"].migrateRecipeTestsToBeaversTests();
````
## 3.6.0
- add [copy results from Chatlog](https://github.com/AngryBeaver/beavers-crafting/issues/143)
  - configurable via Settings
## 3.5.5
- fix compatibility to pf1
- removed scrollbars when not needed
## 3.5.4
- add setup helper capture target window
- fix recommend ids
## 3.5.3
- v12 ready
- tidy5e compatiblity
## 3.5.2
- fix quick fix for legacy dnd5e < 3.x
## 3.5.1
- quick fix dnd5 create Item
## 3.5.0
- add fallout 2d20 support
- allow AnyOf in required-section
## 3.4.4
- Add Hook beavers-crafting.start
## 3.4.3
- add basic support for a5e in the most evil way (extending svelte with jquery)
## 3.4.2
- fix anyOf (broken macros can hinder rendering of item)
- feature: advanced macros now access the complete recipe 
  - this should allow dynamic dcs by manipulating the recipe.test during runtime.
- prepare recipeSheet and anyOfSheet for systems using sheets with none standard Applications
  - A5E does not have anything usefull within parameter html or data.
- add dnd 3.5 support
## 3.4.1
- configurable TabName/TabIcon
  - Beavers-Crafting is no longer only for Crafting, it is and can be used for various other things like: quest Progress, Tech Trees, Downtime Activities, ...
- remove deprecated crafting header icon.
- rework readme
## 3.4.x v11+
- start v11+ branch
## 3.3.x crafted flag
## 3.3.3
- start v10 branch (eol)
## 3.3.2
- add tidy5e support
- improve compatiblity to other systems 
## 3.3.1 
- replace diamond with tools icon
## 3.3.0
- add support for recipes that are based on crafted items.
- remove beavers-crafting.status flag 
- add beavers-crafting.isCrafted flag
## 3.2.x simple or
## 3.2.4
- fix anyOf: has not used bsa-x implementation was broken on some systems.
## 3.2.3
- some reported module incompatibility fixes
## 3.2.2
- automatically fix broken tools (dnd5e)
- add flag to created or updated items
- fix broken anyOf precast status
- fix recipes returning results that are based on items that do not have quantity
## 3.2.1
- recipe edit quantity
## 3.2.0
- fix consistent name of attendants as required in ui.
- add Settings to disable actor types that should not have a crafting tab.
- add simple or
- simple or ui selection
- anyOf ui selection
## 3.1.x folders
## 3.1.7
- fix anyOf allow dropping for players
## 3.1.6 v11 fixes
- fix chat message
- fix close RecipeCompendium
## 3.1.5
- handle null rolls
- systeminterface return type of rolls maybe null (if aborted)
- fix drag and drop in recipesheet for some systems.
## 3.1.3
- fix always revert currency on failed crafts.
- fix on enter open crafting tab.
- css adaption to overwrite swade incompatibility stlyes.
## 3.1.2
- fix collision to better roll tables
## 3.1.1
- css bug in some browsers
## 3.1.0
- add folder structure
- ui redesign beavers recipe compendium add responsiveness
- add precast currency
- add hit progression text
- fix type selection does not change type-sub selection.
- ui redesign recipe configuration
- add instruction text
- fix rescale create Item
- fix more then two tests
- ui redesign crafting tab on actor
- ui redesign chatMessage

## 3.0.x progress tracking and multiple tests
## 3.0.2 
- fix consume on failed check
- fix restore consumed items

## 3.0.1 v11 support
- enables support for v11

## 3.0.0 progress tracking and multiple tests
- This module now enables tracking of your progress through a series of tests.
- You can now specify a tool roll test in dnd5e.

⚠️breaking changes
- recipe.skill becomes recipe.tests.
````javascript
game["beavers-crafting"].migrateRecipeSkillToTests();
````
- recipe.tools are migrated to recipe.attendants
````javascript
game["beavers-crafting"].migrateDeprecateTools();
````
After installing, it first all your recipes will get migrated automatically.
If you have created compendiums with recipes you need to import them then run the migrationscripts manually and export them again.
- useTool is now removed was deprecated since 0.7.x and is now integrated into tests.

## 2.3.x feature system independent
## 2.3.5 anyOf bugs
fixed: reacitvate Setting for disable actor header link "📜Recipes"
## 2.3.4 anyOf bugs
fixed: dropping anyOf in recipes no longer is detected as anyOf
## 2.3.3 anyOf bugs
fixed: dropping items on an anyOf ingredient does no longer work.

fixed: evaluated anyOf items are incorrectly detected as non matching to the actor.
## 2.3.2 fix tools
fixed: using tools was completely broken.
(jfi: tools are deprecated in favour of attendants dnd5e only)
## 2.3.1 bug pulling items from compendium
fixed: when dropping items from compendium they no longer have an itemType thus they will not be detected correctly as equal to any item on actor.

fixed: when one recipe refers to an item no longer in this world you could not open the compendium browser
## 2.3.0 feature system independent

⚠️This module now depends on other modules to work, you need to enable them ⚠️

This module can now run on multiple systems. 
It is implemented against [Beaver's System Interface](https://github.com/AngryBeaver/beavers-system-interface),
so this module does not have any code to run on your system.

In order to make this module work on your system, all you need is a tiny bsa-x implementation that maps the interface to your system.
You can write your own or use [existing once](https://github.com/AngryBeaver/beavers-system-interface/wiki/BSA-x-links) others have written.
I start of providing one for [dnd5e](https://github.com/AngryBeaver/bsa-dnd5e) and one for [pf2e](https://github.com/AngryBeaver/bsa-pf2e).

Those adaptions are pretty simple and small but needs some insights about the system. 
So my hope is those playing in a system knowing it can write their own adaptions without me who has no idea about that system.
If not you at least now have this module in pf2e as well.

## 2.2.x feature: Time To Craft
### 2.2.2 workaround for ready set roll
This fix should work for the current version of ready set roll 1.3.14.
Might break at any other version ! a request for more robust interface has been made:
### 2.2.1 fix worldtime is zero
Crafting does not become success when the worldtime is zero.
Sadly I could not automatically fix old crafting processes without breaking unfinished crafting processes.
### 2.2.0 feature: Time To Craft
Crafting becomes a process that you start when clicking on the RecipeCompendium.
The crafting process starts by consuming all resources and fireing up the advanced macro but without granting the results.
When you decide the time to craft is ready you can process the crafting by clicking on the status of the process.
Now the skill check if any is executed and the crafting might end in success or fail. You will get your results and locked resources are freed up if the crafting process allows so.

You can configure the timeToCraft behaviour in the settings section.
Interaction is default it will start the process and waits until you finish the process with your action.
Instantly will switch back to previous mode. you can craft with one click instantly.

#### Time To Craft vs world time automation
E.g. you start the recipe and when the worldtime is advanced by an amount given in the recipe, the crafting completes.

In this first draft I decided against this! As crafting is a downtime activity and passing time does not automatically mean you spend the time on crafting, you might sleep or run for you live from monsters, who knows.


## 2.1.x feature: Crafting tab on actor
### 2.1.2 fix: dnd5e dependent money exchange.
add: system independent money exchange, any system may be implement against an interface.
add: dnd5e exchange implementation.

### 2.1.1 fix: referenced ingredients
fixed: when you do not have given ingredient crafting required the ingredient reference to be valid.

### 2.1.0 feature: Crafting tab on actor
Crafting is now a tab on ActorSheet that shows the history of your crafting processes.
Crafting process can now be serialized and deserialized and thus be stored next to the actor initiating the craft process.
This is the core implementation that will allow future features like time to craft and crafting as downtime process with multiple checks.

## 2.0.x breaking change: extract potions module
### 2.0.1 fix: rerender Recipe Compendium
fixed: when the recipes button is pressed while the window is somewhere open the window will does not popup to front and also does render blank content.
### 2.0.0 breaking change: extract potions module
The example components have moved to an extra module. 
#### why
- potions are dnd5e only and needed a legal term from wizzards of the costs.
- potions have a lot of dnd5e module dependencies and beavers-crafting is currently developed in a direction to maybe allow another system at somepoint.
- some people just wanted potions content without crafting or crafting without potions.
#### breaking:
Previous imported recipes won't work anymore as the resource has moved.

-> You need to import the latest recipse from Beaver's Potions. 

Own recipes that produc the example potions referenced from compendium will not work anymore.

-> delete old potion in recipe and reference new compendium.


## 1.0.x macros
### 1.0.0 feature macros
You can now use macros to customize your recipes further see see [RecipeMacro](https://github.com/AngryBeaver/beavers-crafting/blob/main/macros.md)
You also will find a handful examples solving some user feature requests. 
### 1.0.0 refactored stable
As internal Data is now public available via macro this needed to get refactored in an easy to use and possibly on most parts stable interface leading to version 1.0.0.
Plz note that the internal code is massive refactored basically rewritten hopefully i covered everything to work the same as before, but keep an eye out maybe i missed something.

Hopefully the only difference for the users are 
- chat is now displaying negative quantity on consumed components.
- skillCheck is done regardless of failed components -> because macro can lately decide to fix fails or fail success runs.

## 0.7.x attendants
### 0.7.1 update: identity check
!Breaking Change!
This module intended to match items by a dnd5 core flag "source". Two objects are matching if they have the same name and are from the same source.
Sadly this was broken in various ways. e.g. Using attendants with class, feature or similar imported von dnd-beyond did not work on recipes.

Therefor I changed the identity check of this module to match items when they have the same itemType and name.
A migration script is running the first time you install 0.7.1. fixing all recipes not in compendiums. If you still have broken recipes or you just imported broken recipes from compendium you can fix those with:
````javascript
game['beavers-crafting'].itemTypeMigration()
````
### 0.7.1 update: weaken reference
Recipes do not store the complete Item but a reduced view called Component that has all basic information needed for recipes as well as a reference the uuid.
UUIDs are not unique to items but to the instance. So each copy has a new uuid making it hard to create recipes that can be transfered to other worlds as you also need to transfer the referenced items with the exact same uuid.
Only uuids within compendiums are unique across worlds. That is why I recommend using compendiums in the recipe creation process.

! As of 0.7.1 items no longer need to match the source so you may decouple your recipe from your referenced items.

Components do now also store the itemType for comparing Components to Items. Old Components do not have this property.
You can fix your existing recipes (not compendium recipes)
````javascript
game['beavers-crafting'].itemTypeMigration()
````
Meaning you can copy your recipes to another world witch does not have the original sources your recipes needed, but instead any instance with the same name and type.
This does only work for Attendants and Ingredients that are not of type "AnyOf". (may come later)
For results you still need the original item as this is copied over to the actor. (complete items are not stored but components)

Keep in mind that you can not click and show up the item descriptor of Ingredients, Attendants that are not also imported into the new world. You can disable this setting: "display ingredient sheet"
### 0.7.1 feature: own recipes
Your RecipeCompendium now contains also the recipes the user owns e.g. are in his inventar. You can also filter for own recipes only.

### 0.7.0 feature optional attendants
You now are able to create recipes with attendance that are items, features, tools or classes that are required in the craft process but not consumed.

![img.png](pictures/mining.png)

![img.png](pictures/gathering.png)

This enables completly diffrent kinds of recipes like e.g. mining or gathering
that requires certain items like sickle or backgrounds like Farmer etc...

### 0.7.0 feature add abilities as skillCheck

![img.png](pictures/abilities.png)

### 0.7.0 bug: "missing tools check when ingredients are not available" fixed
### 0.7.0 bug: "consume costs on failed check while recipe requirements are not fullfilled" fixed
### 0.7.0 bug: "roll skill with insufficient requirements" fixed

## 0.6.x customized AnyOf
### feature customized AnyOf ingredient
You now are able to customize recipes that uses anyOf Ingredients,
and by doing so define what specific ingredients you want to use for this recipe.

![img.png](pictures/anyOfDrop1.png)
![img.png](pictures/anyOfDrop2.png)

- drag and drop an ingredient (e.g. from your inventar) to "anyOf" ingredient within your recipeCompendium.
- it will automatically check if that new ingredient is available in that quantity.
- it will stack same (identity same!) ingredients.
- when you reselect the recipe it will remove your customization and start over with anyOf Items again.

### bug: "selection of recipe is not shown as selected." fixed
### bug: "click ingredient or result will only work on first recipe" fixed

## 0.5.x feature tool
you now can use tools, if you do not have the tool you dont get a check you simple fail and your ingredients won't vanish.
## 0.4.x feature compendiums,
you now can use items directly from compendium,
module comes with 4 compendiums ingredients,rolltables,potions and recipes
## 0.3.x feature add initial anyOf ingredient
you now can have anyOf ingredients
breaking change 0.2.x -> 0.3.x
## 0.2.x feature add rollTable result
you now can produce a random Potion.
breaking change 0.1.x -> 0.2.x
