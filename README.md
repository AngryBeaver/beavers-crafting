# Beaver's Crafting Module
![Foundry Core Compatible Version](https://img.shields.io/endpoint?url=https%3A%2F%2Ffoundryshields.com%2Fversion%3Fstyle%3Dflat%26url%3Dhttps%3A%2F%2Fgithub.com%2FAngryBeaver%2Fbeavers-crafting%2Freleases%2Flatest%2Fdownload%2Fmodule.json)
![Foundry System](https://img.shields.io/endpoint?url=https%3A%2F%2Ffoundryshields.com%2Fsystem%3FnameType%3Draw%26showVersion%3D1%26style%3Dflat%26url%3Dhttps%3A%2F%2Fraw.githubusercontent.com%2FAngryBeaver%2Fbeavers-crafting%2Fmain%2Fmodule.json)
![Download Count](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAngryBeaver%2Fbeavers-crafting%2Fbadges%2Fdownloads.json)
[![Tested in 16 systems](https://img.shields.io/badge/tested%20in-16%20systems-brightgreen)](#compatibility)

Recipes for everything your characters can work on over time:
- crafting, brewing, harvesting, mining, fabricating, gathering
- character advancement, tech trees, skill trees, ability trees
- downtime activities, faction or organisation reputation, quest logs, skill training

A recipe can
- require items, features, tools, classes or backgrounds
- consume ingredients and money
- ask for checks (skills, tools, abilities) or simply advance step by step
- grant specific or random items, containers or run macros on success

It works in possibly every system through the [Beaver's System Interface](https://github.com/AngryBeaver/beavers-system-interface) ([list of adaption layers](https://github.com/AngryBeaver/beavers-system-interface/wiki/BSA-x-links)).

Last tested on 2026-12-31 in 16 systems, see [Compatibility](#compatibility).

**Ready-made content:** [50 potions to brew](#potion-recipes-dnd5e-a5e-d35e-pf1-pf2e) (dnd5e, a5e, D35E, pf1, pf2e) as a module of their own,
a [recipe for every tool](#tool-recipes-dnd5e) of the D&D 2024 rules out of the box (dnd5e), and
[Artificer recipes](#artificer-recipes-dnd5e), [looting and harvesting](#looting-and-harvesting-dnd5e) of dead
creatures and [sockets and essences](#sockets-and-essences-dnd5e) as modules of their own (dnd5e). See [Ready-made content](#ready-made-content).

## Features
### Crafting
![potionCrafting.png](pictures/potionCrafting.png)

**Create a recipe**

https://github.com/user-attachments/assets/f5e02b8f-ef72-4c76-a622-9aabf0788f51

**Craft it**

https://github.com/user-attachments/assets/6da63c89-439c-4681-9d1c-798b2250eaf1

### Recipes and blueprints

A recipe is either a **Recipe** everyone can use, or a **Blueprint** an actor must learn first; players can ask the
Gamemaster to learn it. See [Recipes and blueprints](#recipes-and-blueprints-1).

![showcase-not-known.png](pictures/showcase-not-known.png)

### Actions on tokens

Right-click a token next to you and start a recipe on it, e.g. skin a dead wolf or loot a bandit. See
[Activation](#activation).

![tokenMenu.png](pictures/tokenMenu.png)

### Shared inventory

The party's stash pays costs together with the crafter: the hemp for a rope can come from the stash when the crafter
has too little. Use [Beaver's Party Stash](https://github.com/AngryBeaver/beavers-party-stash) or a party actor
(dnd5e: the primary party). Recipes can also put their results into the stash. See
[Shared inventory](#shared-inventory-1).

### Downtime activities
![downtime.png](pictures/downtime.png)
### Containers
![container.png](pictures/container.png)

- Recipes can produce containers, including their contents: a book of recipes, a bag of supplies.
- dnd5e: the system's own container type is used. Other systems: Beaver's Crafting brings its own [Container](#container).

### Your own rules
Not every rule fits into items and checks. A few lines of code do the rest:
- a requirement or cost that is not an item: a level, a Forge, uses of a feature, a spell slot, XP ([Script](#script))
- a recipe that changes itself: the cost is half the price of the chosen item, the DC follows the creature you skin,
  a lucky roll gives extra copies ([Macro](#macro))
- a rule for every crafting: guild members pay less, a lucky charm lets you roll a failed check again
  ([Hooks](#hooks))
- other modules add their own kinds of ingredients and ship their recipes and hooks

Everything about code is in [Code and API](macros.md).

## Contents
<!-- TOC -->
* [Create a recipe](#create-a-recipe)
* [The recipe sheet](#the-recipe-sheet)
* [Crafting](#crafting-1)
* [Recipes and blueprints](#recipes-and-blueprints-1)
* [AnyOf](#anyof)
* [Script](#script)
* [Container](#container)
* [Hooks](#hooks)
* [Code and API](macros.md)
* [Settings](#settings)
* [Ready-made content](#ready-made-content)
* [Good to know](#good-to-know)
* [Troubleshooting](#troubleshooting)
* [Compatibility](#compatibility)
* [Credits](#credits)
<!-- TOC -->

## Create a recipe
![img.png](pictures/newItem.png)

Create a new item and choose "Recipe" (or "AnyOf") as its type.

If the type is missing, enable the [Create Beaver's Item Button](#create-beavers-item-button) or see [Troubleshooting](#troubleshooting).

Recipes are recognized by the module, whatever item type your system uses for them, and always open in the recipe sheet.
The button **System sheet** in its header opens your system's own item sheet, e.g. for price, weight or description.

## The recipe sheet
![configure.png](pictures/configure.png)

The header shows the image, the name, the kind and the folder of the recipe.
- **Kind**: **Recipe** (default) can be crafted by everyone who sees it, a **Blueprint** must be learned first,
  see [Recipes and blueprints](#recipes-and-blueprints-1).
- The folder groups the recipes in the crafting window and on the actor tab; click it to change it, e.g. `Smithing/Weapons`.

The sheet follows Foundry's light and dark mode. Every section can be folded; players without edit rights see a read-only version.
What players may change on their own recipes (a learned recipe is an item on their actor) is up to the setting
[Player editing of recipes](#player-editing-of-recipes): by default they only read.

Since 5.0 the sheet saves the recipe in the shape of 5.0. Recipes of older versions (also from before 4.0) are read as
they are, no migration runs; once saved by 5.0 a recipe can not be read by 4.x any more.

### Instruction
Flavour text or instructions for the players, e.g. how long the work takes.

![description.png](pictures/description.png)

### Required
Items that must be present but are not used up: tools, features, classes, backgrounds …
Anything else can be checked with a [Script](#script), e.g. a level or a proficiency.

**An actor next to you**: drop an actor (a forge, an alchemist's lab, the master smith) into Required. A token of
that actor must stand next to a token of the crafting actor, on the scene you look at, with no wall in between.
- The number of the line (ruler) is the distance in grid spaces: 1 is next to it, 3 leaves two free spaces between.
- A token counts if it is of that actor, was made from it (unlinked tokens), or has its name.
- The crafting window says why it is missing (no token on the scene, not next to it, a wall in between) and updates
  when a token moves.

![requiredActor.png](pictures/requiredActor.png)
![requiredActorMissing.png](pictures/requiredActorMissing.png)

### Cost
Ingredients and money that are used up.
Anything else can be paid with a [Script](#script), e.g. uses of a feature, spell slots or XP.

**A body, used up once**: drop an actor or an [AnyOf of actors](#any-actor-next-to-you) into Cost, e.g. "any dead
creature" for a recipe that skins it. A token of it must be next to the crafter, as in Required, and paying the cost
uses that token up: it cannot pay this cost again. See [A body in Cost](#a-body-in-cost).

### Results
What the crafting gives on success: items, containers, roll tables or macros.
- A roll table with quantity 3 is rolled three times.
- A macro as result runs on success; it gets the same parameters as the recipe macro, see [Output macros](macros.md#output-macros).
- The hammer next to an item marks it as "crafted", see [isCrafted flag](#iscrafted-flag).

For Required, Cost and Results:
- Drag and drop items (from a compendium, see [Good to know](#good-to-know)) into the section.
- Every line is needed (and). Drop an item on the **or** zone below a line to add an alternative: the player then picks **one of** them.
- Click **| coin** at the end of a drop zone to add money; choose the currency in the line.

![img.png](pictures/simpleOr.png)

### Checks
Optional checks the crafting needs, as numbered steps that are done one after another.
- **+ Add step** adds a step; **+ alternative check** adds a check the player can choose instead.
- A step needs a number of successes before the next step starts.
- Check types: skill, ability, tool, or a fixed success without rolling (just progress over time). What is available depends on your system.
- **Fails allowed**: the crafting fails when this many checks fail; 0 means it can never fail.
- **Fails in a row**: a success resets the failed checks, so the crafting only fails after this many fails in a row
  (e.g. "fail three times in a row and the materials are lost").
- **Consume on fail**: whether the cost is lost when the crafting fails.

![img.png](pictures/skillchallenge.png)

This example means:
- 3 successes in Insight DC 8 or Forgery Kit DC 8,
- then 2 successes in History,
- before 3 fails overall.

### Activation
Where the recipe is started. The section is folded; nothing set means the crafting window, as before.

![atOnce.png](pictures/atOnce.png)

- **Crafting window**: the recipe is listed in the crafting window.
- **Token context**: right-click a token on the scene and the recipe is listed next to it, with its name and image.
  It is listed when the token fits an actor in Required ([an actor next to you](#required) or an
  [AnyOf of actors](#any-actor-next-to-you)) or a [body in Cost](#a-body-in-cost) it can still pay, is in reach and no
  wall is in between. Below its name the menu shows the
  check it rolls (e.g. *Survival:dc 13*). A click opens the crafting window with the recipe selected and the token
  filled in: check the costs and start it.
  See it in use: [Beaver's Looting](#looting-and-harvesting-dnd5e) searches and harvests dead creatures this way.

  ![tokenMenu.png](pictures/tokenMenu.png)
- **At once**: a switch on the Token context row (see the picture above). A click in the token menu starts the recipe
  right away, without the crafting window (a bolt marks it). When something is still to choose or missing, the
  crafting window opens as usual. Together with Time to craft *Instantly* a click gives the results at once, e.g.
  searching a body.
- Add as many as you like with the buttons below the list; remove them all and it is the crafting window again.
  A recipe with only Token context is not listed in the crafting window: its sheet shows the badge **Not in the
  crafting window** next to the kind and folder, a click on it opens this section.

  ![notInWindow.png](pictures/notInWindow.png)
- **Time to craft**: below the activations. **World setting** (default) uses the setting *Time to craft*;
  **Instantly** rolls the checks right away and gives the results at once; **By interaction** puts the crafting into
  the Crafting tab of the actor, each click on its progress rolls the next check. A quick action (search a body) can
  be instant while long craftings wait in the Crafting tab, whatever the world setting says.
- **Results go to**: below Time to craft. **The crafter** (default), or **The shared inventory**: the results go into
  the party's [shared inventory](#shared-inventory-1) (a party stash or a party actor), e.g. loot that the party
  shares out later. Without a shared inventory they go to the crafter. The crafting window marks each result with
  the stash icon; the chat card says what went into it.

  ![resultsTo.png](pictures/resultsTo.png)
- Who crafts: your selected token, otherwise your character. Players can right-click tokens they do not own (e.g. the
  GM's dead wolf); the recipe must be visible to them, like any recipe.

### Macro
For advanced users: JavaScript that runs during the crafting. One object with a function per moment, every function
is optional; the code sees `ctx` (this crafting) and `actor` (who crafts):
```js
{
  chosen(ingredient, section, preview) {}, // a requirement, cost or result is chosen, before anything is checked or taken
  start() {},                              // before anything is taken
  check(info) {},                          // a check was rolled, before it counts (info.result can be changed)
  finish(success) {}                       // the crafting ends, before the results are given
}
```
`chosen` can change quantities, add costs or results; the crafting window shows these changes as a preview.
Requirements are chosen first, so what was chosen for a requirement (e.g. a spell) can set the cost, see the
[Scribe Spell Scroll](#scribe-spell-scroll-dnd5e) recipe.

The sheet has an example to insert. `ctx`, more examples (DC by the creature, extra copies, forgive a failed check,
XP) are in [Code and API](macros.md#recipe-code).

Example: the cost is half the price of the chosen result (dnd5e)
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

## Crafting
Players find a new tab on their actor sheet.

![img.png](pictures/craftingTab.png)

### Choose a recipe
Click **Craft…** to open the crafting window.

![img.png](pictures/crafting.png)

- It lists every recipe you may see: in your world, and in the compendiums you may see (the compendium's ownership,
  set by the Gamemaster, decides; no import needed). A world recipe of the same name, or imported from a compendium,
  replaces the compendium's: import a recipe to change it or to give it its own permission.
- Filters:
  - **available**: you have at least one of the ingredients
  - **usable**: you have all ingredients in the needed quantity
  - **known**: the recipe is in your inventory (learned)
  - **by item**: drop items to see only recipes using all of them
- Each recipe shows its kind, a scroll (recipe) or a compass (blueprint): yellow when you can craft it now, grey when not.
  Blueprints you have not learned are greyed, see [Recipes and blueprints](#recipes-and-blueprints-1).
- The recipe shows what you have and what is missing.
- Where a recipe offers a choice ("one of", AnyOf), make it in the window; it can be undone.
- A recipe crafted **instantly** with alternative checks: click the check to roll in each step (the first is picked).
  All checks are rolled at once, so nothing asks while it rolls.
- **Start** begins the crafting.

### Progress
The tab lists everything you are working on, grouped by folder; click a name for details.

If the recipe has checks, the needed resources are locked and you advance by clicking the progress:

![advance.png](pictures/advance.png)

A step with alternative checks asks which one to roll. Closing that dialog means "not now": nothing is rolled or
counted, the next click asks again.

At 100% you get the results. If the crafting fails, you get nothing.

### Result
A chat message shows the result.

![img.png](pictures/result.png)

Items created or updated by a successful crafting are flagged with `flags.beavers-crafting.isCrafted = true`.

## Recipes and blueprints
A recipe item on an actor is a recipe the actor **knows**. The kind (in the recipe sheet, under the name) decides
whether that matters:
- **Recipe** (default): everyone who sees it in the world can craft it, as before.
- **Blueprint**: everyone who sees it finds it in the crafting window, greyed: it must be learned before it can be crafted.

![showcase-recipe-sheet-kind.png](pictures/showcase-recipe-sheet-kind.png)

In the crafting window each recipe shows its kind, a scroll (Recipe) or a compass (Blueprint): yellow when it can be
crafted now, grey when not. A blueprint the actor has not learned is greyed, with **Learn** at the top right.

![showcase-not-known.png](pictures/showcase-not-known.png)

Who sees a world recipe is up to its Foundry permissions, as before.

**Learn**: the recipe lands on the actor, by
- dragging it onto the actor (from the world or a compendium)
- **Learn** in the crafting window (top right), see below
- a recipe whose result is a recipe (e.g. a book that is consumed)
- the API: `game["beavers-crafting"].RecipeKnowledge.learn(actor, uuid)`

A recipe is learned once: when the actor already knows it (same source, or without a recorded source the same name),
it is refused with a message.

**Learn in the crafting window**: select a greyed blueprint and click **Learn** (top right).
- The Gamemaster learns it at once.
- Players: setting **Learning recipes**
  - **Gamemaster approves** (default): the window shows "Waiting for approval", the Gamemasters get a whispered chat
    card with **Allow** / **Reject**. The player gets the answer as a popup, also when they were offline meanwhile.
    The request is kept on the actor until it is answered.
  - **Players learn directly**: like the Gamemaster.

![showcase-request-card.png](pictures/showcase-request-card.png)

**Forget**: **Forget** in the crafting window (top right, at once) or removing the recipe item from the actor.

## AnyOf
An AnyOf is an ingredient that stands for "any item that …", e.g. any weapon or any herb.
Its macro gets an `item` and returns `true` when the item matches.

```js
return item.name.startsWith("Test")   // any item whose name starts with "Test"
return item.type === "weapon"         // any weapon (if your system has this type)
```
The attributes of an item depend on your system. To look at them, use `console.log(item); return false` and open the console (F12).

Test your AnyOf by dropping an item on its drop area and clicking "test item".

**Without code:** with the module [Item Tags](https://foundryvtt.com/packages/item-tags) you can filter by tags:
`return ItemTags.Check(item, ['metal','sword'])` ([API](https://modules.zoty.dev/itemTags/apiReference.html)).

**When crafting**, choose which item is used for the AnyOf:
- click it to pick from your matching items,

  ![selection.png](pictures/selection.png)
- or drag an item from your inventory onto it.

  ![img.png](pictures/anyOfDrop1.png)
  ![img.png](pictures/anyOfDrop2.png)

An AnyOf that is not chosen yet asks before the crafting starts. Selecting the recipe again starts over.

### Any actor next to you
Switch **Matches** on the AnyOf sheet to **actors next to the crafter**: then it stands for "any actor next to me
that …", e.g. any dead creature to loot or any NPC. Its macro gets `actor`, `token` (its token document) and
`crafter` (who crafts) and returns `true` when the actor matches.

```js
return actor.statuses.has("dead")      // any dead creature
return actor.type === "npc"            // any NPC
```
- In **Required**, like [an actor next to you](#required): the number of the line (ruler) is the distance in grid
  spaces, a token behind a wall does not count, your own token never counts.
- In **Cost** it is a body that is used up once: see [A body in Cost](#a-body-in-cost).
- Test it by dropping an actor on the drop area of the AnyOf sheet.
- When crafting, the matching tokens in reach are the choices; the crafting window says why it is missing (no token,
  none matches in reach, a wall in between).

![anyOfActors.png](pictures/anyOfActors.png)
![anyOfActorsCrafting.png](pictures/anyOfActorsCrafting.png)

### A body in Cost
An actor or an AnyOf of actors in **Cost** is a body that is used up once: harvest a creature only once, search a
body only once. A token of it must be next to the crafter (the ruler is the distance, as in Required); paying the cost
marks that token, and the marked token cannot pay this cost again.

The line has a second line in the recipe sheet:
- **once per body**: always on, it is what a body in Cost does. Nothing to fill in.
- **name (optional)**: leave it empty and only this recipe counts: "Skin" uses a wolf up for "Skin" alone.

  ![bodyCostEmpty.png](pictures/bodyCostEmpty.png)

  Give several recipes the same name, e.g. `harvest` on "Skin" and on "Take horn", and they use a body up together:
  whichever runs first, the other no longer finds it.

  ![bodyCost.png](pictures/bodyCost.png)
- **per crafter**: each crafter can use a body once, instead of once for everyone.

In the crafting window the line is marked **once**, with the shared name when there is one (**once · harvest**) and
a person icon for per crafter. A body that is used up says so ("Wolf is used up already").

![bodyWindow.png](pictures/bodyWindow.png)

What happens with several actors:
- Several matching tokens in reach: the crafter chooses one, only that one is marked. Tokens already used up are not
  offered; when one is left it is taken without asking. Started from the [token menu](#actions-on-tokens), the
  clicked token is the body, and a used-up token no longer lists the recipe.
- A dropped actor with several tokens (unlinked tokens of one wolf): each token is a body of its own.
- Two body lines in one Cost: each needs another token; one token pays only one line.
- A crafting that fails: the cost rules decide. Without "keep on fail" the body is given back (the mark is removed),
  with it the body stays used up.
- The target of the recipe's code (`ctx.targetActor`) is the body when Required has no actor.

The mark is a flag on the token, so a new token of the same creature is a fresh body. Players cannot change tokens of
the Gamemaster, so their crafting asks the Gamemaster's client to set the mark: a Gamemaster must be online, otherwise
the crafting does not start ("A Gamemaster must be online to use up this body").

In dnd5e the Gamemaster sees the marks on the body's sheet: the **Crafting** section in the sidebar (only when the body
has marks) lists what was used up (the shared name, else the recipe's name) and by whom; the tooltip says how long ago
in world time. The setting **Crafting section: who used a body** hides the list. **Reset crafting** takes all marks
away, the body can pay again.

![bodySheet.png](pictures/bodySheet.png)

In other systems **Reset crafting** is in the token menu (right-click the token). In a macro:

```js
game["beavers-crafting"].usedOf(token.document.uuid)      // { harvest: { by: [actor uuids], at: world time, name? } }
await game["beavers-crafting"].resetUsed(token.document.uuid)             // all marks
await game["beavers-crafting"].resetUsed(token.document.uuid, "harvest")  // one name (or the line's id)
```
After a reset the hook `beavers-crafting.resetUsed` (token document, key) runs, see [Hooks](macros.md#hooks).

## Script
A Script is an item (like AnyOf) with a small script, for a requirement or cost that is not an item. Create it with
the item type "Script" and drop it into a recipe:
- **Required** (`check()`): e.g. a level, a proficiency, a Forge in the inventory
- **Cost** (`pay()`, optional `refund()` for a failed crafting): e.g. uses of a feature, a spell slot, XP

```js
// Required: the actor needs a Forge
{
  check() {
    return actor.items.some(i => i.name === "Forge") || "needs a Forge";
  }
}
```
Drop an actor on the script's sheet to test it. The functions, and the costs uses of a feature, XP and spell slot as
examples: [Script items](macros.md#script-items).

## Container
A container holds items, e.g. a book of recipes or a bag of supplies, for systems without containers of their own
(dnd5e has them). Create it with the item type "Container" and drop items onto its sheet to put them in.

![container.png](pictures/container.png)

- **Mode**: book or bag, two examples of a container; the picture follows, unless you gave it one of your own.
- Its contents are shown in the container, not on the actor's sheet or in the items directory.
- An item next to the container (on the same actor, or both in the world) is moved in; an item from somewhere else
  (another actor, a compendium) is copied in. **Take out** (arrow) puts it back among the other items.
- **As a result** of a recipe, the container arrives with a copy of its contents; each one crafted is a container of
  its own. A crafting that fails after it was given takes back the container with its contents.
- **Dropped onto an actor** (or imported from a compendium): the contents are copied with it.
- **Deleted**: the setting *Container content handling* decides whether its contents are moved out, deleted with it,
  or you are asked.

## Hooks
A hook changes **every** crafting, not only one recipe: guild members pay 10% less, a lucky charm lets you roll a
failed check again, an Artificer crafts faster. Add one as a macro in [Crafting hooks](#crafting-hooks) (the GM
switches it on or off) or with `Hooks.on` in a world script or module.
```js
// a guild member pays 10% less
Hooks.on("beavers-crafting.chosen", (ctx, ingredient, section) => {
  if (section === "costs" && ingredient.kind === "money" && ctx.actor.items.getName("Guild Membership")) {
    ingredient.qty = Math.ceil(ingredient.qty * 0.9);
  }
});
```
All hooks, their arguments and examples: [Hooks](macros.md#hooks).

## Settings
### Crafting hooks
**Settings → Beaver's Crafting → Crafting hooks** runs macros when something happens while crafting: a crafting starts,
a check is rolled, a crafting is done, a recipe is learned or forgotten. Switch hooks on or off, edit them or add your
own; hover a hook to see what it does.

![crafting-hooks.png](pictures/crafting-hooks.png)

A hook has a name, the hook it runs on, a description and a macro. Below the macro you see what the macro gets for the
chosen hook, e.g. `context` after a check is rolled (see [Hooks](macros.md#hooks)).

![crafting-hook-lucky.png](pictures/crafting-hook-lucky.png)

Hooks with a cube ship with Beaver's Crafting and are updated with it: they can be switched off but not deleted, and
"Reset to the shipped version" undoes your changes. For dnd5e it ships [Lucky](#lucky-dnd5e).

**From another module**: a module ships its own rows the same way; the GM sees them in the list, can switch them
off, edit or reset them, and the cube names the module. See [Ship crafting hooks](macros.md#ship-crafting-hooks).

### Player editing of recipes
A learned recipe is an item on the player's actor, so Foundry lets the player change it. This setting decides what
players may change on recipes, AnyOf and Scripts:
- **Locked** (default): players only read them.
- **Without code**: players change their recipes (costs, results, checks, folder), not the macro; AnyOf and Scripts
  stay read-only, they are code.
- **Unlocked**: players change everything.

The setting is a standard for players, not a protection: the sheets follow it, but a player can always change their
own items from the console.

The protection is for the Gamemaster: code of a recipe, an AnyOf, a Script or a Macro result runs on the computer of
whoever crafts, also on the Gamemaster's, and Gamemaster modules may show secrets. So on a Gamemaster's computer code
runs only when it comes from a compendium, was last changed by a Gamemaster, or is the same code as the recipe it was
learned from, whatever the setting. Code a player changed does not run there: a warning names it, and its sheet shows
**Trust this code** for the Gamemaster. On a player's computer everything runs.

A recipe macro may rewrite the macro of its own crafting (beavers-looting does). What trusted code writes is trusted in
that session; after a reload a Gamemaster's computer does not run it (a player could have changed it on the actor).

### Code on the 4.x API
Lists the recipes (world, actors, compendiums) and crafting hooks whose code still uses the API of 4.x. It works until
6.0; move it to `ctx` before then (see [Code](macros.md)).

### Create Beaver's Item Button
Adds a button to the Item Directory to create Beaver's Crafting items (Recipe, AnyOf) directly (Foundry v12+).
Enable **Add Beaver's Item Button** in the module settings.

![createItemButton.png](pictures/createItemButton.png)

### isCrafted flag
Tells crafted items apart from bought or found ones, e.g. a recipe that only accepts crafted daggers. Disabled by default.
- **Full**: a crafted item never counts as a normal one; recipes need to say explicitly that they accept crafted items.
- **Partial**: recipes can require crafted items, and all other recipes accept crafted items as well. Non-crafted items are used first.

Crafted items are marked with an icon.

![img.png](pictures/craftedIcon.png)

### Draggable chat result
Results in the chat message can be dragged to another character.
- Only one item is copied each time.
- This creates items beyond what the recipe gave.
- Only items can be dragged.
- Copied items are not flagged as crafted.

### Currency exchange
Money is exchanged automatically (e.g. a gold coin is changed to pay 5 silver).
Turn it off to require the exact coins.

### Shared inventory
A shared inventory of the party pays costs together with the crafter, and recipes can put their results into it.

![sharedSettings.png](pictures/sharedSettings.png)

- **Shared inventory**: where it is.
  - **Automatic** (default): the inventory a module brings:
    [Beaver's Party Stash](https://github.com/AngryBeaver/beavers-party-stash) (recommended), one stash for the whole
    party with a balance of who put in and took out what. Without such a module: none.
  - **A party actor**: the inventory of an actor, see *Party actor*.
  - **None**: the crafter pays everything, as before.
- **Party actor**: the actor whose inventory is shared when *Shared inventory* is *A party actor*. Default: the
  system's party (dnd5e: the primary party); or pick any actor.
- **Item costs from the shared inventory**:
  - **Stash last** (default): the crafter uses their own items first, the shared inventory pays what is missing.
  - **Stash first**: the shared inventory pays what it has, the crafter the rest.
  - **Never from the stash**: only the crafter pays.
- **Money costs from the shared inventory**: the same three choices for money. The shared inventory pays only with
  the coins it has, the biggest first and never more than its part (its coins are not exchanged); the crafter pays
  the rest, exchanged as the setting *Currency exchange* allows.

Good to know:
- **Required** is always the crafter's own: a hammer in the stash does not let you craft.
- An [AnyOf](#anyof) in **Cost** also offers the items of the shared inventory.
- The crafting window shows on a cost how much of it comes from the shared inventory (e.g. *2* next to the stash
  icon, the tooltip names it). The chat card lists what the shared inventory paid.
- A failed crafting gives each part back to where it came from.
- A player uses the shared inventory only when they own it (Beaver's Party Stash: every player of the party does).
  The Gamemaster can use it with any crafter.
- Costs of another actor (e.g. a target) are never paid by the stash.

## Ready-made content
Instead of creating everything yourself, use what comes with this module or as a module of its own.

### Potion Recipes (dnd5e, a5e, D35E, pf1, pf2e)
50 magical potions with their recipes are a module of their own:
[Beaver's Potions](https://github.com/AngryBeaver/beavers-potions) for dnd5e, Level Up A5E, D&D 3.5, Pathfinder 1e and Pathfinder 2e.
- 50 potions that work with the game system alone: drinking one applies its effects (written for 5e, translated to the rules of the other systems).
- 22 mushrooms and Magical Essence as ingredients, with "Any Mushroom" / "Any Potion" choices.
- 58 recipes: one for each of the 50 potions, the 4 SRD healing potions, "Gather Essence" (a potion turned into Magical Essence) and 3 random potions by rarity.

### Tool Recipes (dnd5e)
This module includes the compendium **D&D 2024 Tool Recipes**: one recipe for every tool that can craft something by the D&D 2024 rules, e.g. "Smith's Tools Recipes".
Players see them when they may see the compendium (its ownership, set by the Gamemaster). Import them into your
world (they go into the folder "Tools") only to change them or to give single recipes their own permission.

When crafting, the player chooses what to make from everything the tool can craft.
- Proficiency with the tool is needed.
- The raw materials cost half the price of the chosen item.
- The work is a "Day of work" step, advanced once per day of work: one day per 10 GP of the item's price (at least one).
- The items come from the Player's Handbook when that module is active, otherwise from the free dnd5e equipment (SRD 5.2).

### Scribe Spell Scroll (dnd5e)
The compendium **D&D 2024 Tool Recipes** also has the recipe **Scribe Spell Scroll** (folder "Tools"), by the rules of the Player's Handbook 2024.
- Proficiency in Arcana or with Calligrapher's Supplies is needed; no spell slot is used.
- Choose a spell you have prepared ("Prepared spell"; cantrips and spells that are always available count as well).
- The spell's level sets the cost and the days of work, from 15 GP and 1 day (cantrip) up to 50,000 GP and 120 days (level 9).
- On success the scroll is made from the spell, with the scribe's spell save DC and attack bonus.
- Two costs in gold: the scribing (by the level) and, when the spell consumes Material components with a price (e.g. Revivify's diamonds), their price. Other components are not part of the recipe, have them at hand.

It shows how a requirement can drive a recipe: the recipe macro `requiredChosen` sets the cost and the days for the chosen
spell, `finish` creates the scroll.

### Artificer Recipes (dnd5e)
The D&D 2024 Artificer recipes are a module of their own:
[Beaver's Artificer's Crafting](https://github.com/AngryBeaver/beavers-artificers-crafting).
- Tinker's Magic, with its uses per long rest counted.
- Replicate Magic Item: 56 plans by Artificer level, items per long rest and held at once, the oldest item vanishes.
- The Artificer class comes from the book *Eberron: Forge of the Artificer*: the
  [official Foundry module](https://foundryvtt.com/packages/dnd-forge-artificer), or your copy on D&D Beyond imported
  with [Beaver's Beyond Parser](https://github.com/AngryBeaver/beavers-beyond-parser).

### Looting and Harvesting (dnd5e)
Searching and harvesting dead creatures is a module of its own:
[Beaver's Looting](https://github.com/AngryBeaver/beavers-looting). Right-click a dead creature next to your token:
- **Search the Body**: coins by challenge rating, sometimes a gem or a curio.
- **Butcher**, **Skin**, **Take Trophies**, **Extract Venom**, **Draw Essence**: meat, hides, scales, bones, venom,
  motes of the elements and the trophies of 111 special monsters, each with a check and one try.
- Only what fits the creature is offered; each body can be searched once. The recipes use
  [Token context](#activation) and an [AnyOf of actors](#any-actor-next-to-you).

### Sockets and Essences (dnd5e)
Magic items that grow with your character are a module of their own:
[Beaver's Imbued Gear](https://github.com/AngryBeaver/beavers-imbued-gear) (needs Beaver's Looting).
- Weapons, armor and worn gear come with up to 6 sockets: faint, strong or mythic, rolled by the level of the loot.
- 498 essences over 8 levels (+2d6 fire damage, +2 to hit, a fire ward, darkvision, Blur, an extra spell slot …).
- Imbue, Unsocket, Meld, Fuse, Add Socket and Upgrade Socket are recipes: the item and the socket are picked in the
  crafting window like an AnyOf, with a Jeweler's Tools, Alchemist's Supplies or Arcana check.
- With Beaver's Looting, searched bodies drop gear with sockets and essences of what the creature stands out for.

### Party Stash
One shared stash for the party is a module of its own:
[Beaver's Party Stash](https://github.com/AngryBeaver/beavers-party-stash) (many systems).
- Items and coins of the party in one place, opened from a *Party Stash* item every member carries; each carries
  their share of its weight.
- A balance of who put in and took out how much, and a log of every move.
- With Beaver's Crafting it is the [shared inventory](#shared-inventory-1): costs are paid from it, recipes can craft
  into it.

### Lucky (dnd5e)
If the actor has the Lucky feat, a failed crafting check can be retried once for a Luck Point: the player gets 15
seconds to choose Retry or Cancel, then the result is kept. A retry that fails again cannot be retried. It is the
crafting hook "lucky" (active), see [Crafting hooks](#crafting-hooks).

![lucky.png](pictures/lucky.png)

## Good to know
- **Recipes store references, not copies.** If you change an item later, the recipe uses the changed item.
- **Where you take the items from matters:**
  - Never take them from an actor.
  - Items of your world work, but only in that world.
  - Items from a compendium work in every world that has the same compendium, so recipes can be exported and imported.
- **Stacks:** items on the actor that match ingredients or results are merged into stacks while crafting.

## Troubleshooting

### "Recipe" is missing when creating an item
The module adds Recipe and AnyOf to the item creation window. It finds that window by its title, which is "Create New Item" in English.

![img.png](pictures/newItem.png)

**Solutions, from the easiest:**
1. Enable the [Create Beaver's Item Button](#create-beavers-item-button) (Foundry v12+), which does not need the window at all.
2. Enter the title of your item creation window (in your language) in the module settings.

   ![image](https://github.com/AngryBeaver/beavers-crafting/assets/10677192/2161e666-7e5f-4398-bb4c-aa7ecaf62de5)
3. If your system changes the title, enable capturing in the settings:

   ![img.png](pictures/capture-settings.png)

   A bullseye ![img.png](icons/bullseye.png) appears in window headers. Click it in the item creation window; the module remembers that window from then on.

**Why so complicated?** Foundry has no way for a module to add an item type to every system (not even the [module sub-types](https://foundryvtt.com/article/module-sub-types/) since v11), so the module adds the entries to the window when it opens.

## Compatibility
**Tested in** (2026-12-31, beavers-crafting 5.8.0, Beaver's System Interface 2.8.2): create recipes of every check
type, craft them from the crafting window, advance them on the actor sheet, results and chat.

| System | System version | Foundry | Adapter |
|---|---|---|---|
| Level Up: Advanced 5th Edition (a5e) | 1.5.6 | 14.371 | built in |
| Call of Cthulhu 7th Edition (CoC7) | 9.2 | 14.371 | built in |
| Cyberpunk RED (cyberpunk-red-core) | 0.93.2 | 13.351 | built in |
| 3.5e SRD (D35E) | 3.1.0 | 14.371 | built in |
| Daggerheart (daggerheart) | 2.15.0 | 14.371 | built in |
| DnD 4th Edition (dnd4e) | 0.9.3 | 14.371 | built in |
| Dungeons & Dragons Fifth Edition (dnd5e) | 6.1.2 | 14.371 | built in |
| Fallout: The Roleplaying Game (fallout) | 11.17.1 | 14.371 | built in |
| Pathfinder 1e (pf1) | 12.1 | 14.371 | built in |
| Pathfinder Second Edition (pf2e) | 7.12.2 | 13.351 | built in |
| Fabula Ultima (projectfu) | 5.0.1 | 14.371 | built in |
| Starfinder First Edition (sfrpg) | 14.0.2 | 14.371 | built in |
| Starfinder Second Edition (sf2e) | 1.7.2 | 14.371 | built in |
| Savage Worlds Adventure Edition (swade) | 6.0.4 | 14.371 | built in |
| Systems Without Number (swnr) | 2.4.0 | 14.371 | built in |
| Warhammer Fantasy Roleplay 4th / 5th Edition (wfrp4e) | 10.2.1 | 14.371 | built in |

"built in": the adapter is part of Beaver's System Interface, no bsa module needed.
## Credits
- Brazilian Portuguese translation by [Andersants](https://github.com/Andersants)
- French translation by [Michel](https://github.com/jehan-michel)
- Russian translation by [Arkadei113](https://github.com/Arkadei113)
- Module icon "Anvil impact" by [Lorc](https://lorcblog.blogspot.com) from [game-icons.net](https://game-icons.net/1x1/lorc/anvil-impact.html), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)

## License
This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
