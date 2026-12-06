# Code

Since 5.0 recipe code, crafting hooks and Foundry hooks use one API: `ctx`, the crafting. Code written for 4.x
(`result`, `recipeData`, `requiredChosen` / `inputChosen` / `resultChosen`, a plain macro body) keeps working until
6.0, see [4.x API](#4x-api-works-until-60) below. The setting **Code on the 4.x API** lists what still uses it.

Types for your editor: `modules/beavers-crafting/types/beavers-crafting.d.ts`.

## Recipe code
One object with a function per moment, each is optional. The code sees `ctx` and `actor` (who crafts).
```js
{
  chosen(ingredient, section, preview) {}, // each requirement, cost and result once it is chosen (also in the crafting window: preview)
  start() {},                              // before anything is taken
  check(info) {},                          // a check was rolled, before it counts
  finish(success) {},                      // at the end, before the results are given / the costs are refunded
}
```
An error or `ctx.fail(reason)` stops the crafting; it counts as failed, what was taken is given back.

## ctx
| | |
|---|---|
| `ctx.actor`, `ctx.crafter` | the crafting actor (document, uuid) |
| `ctx.target`, `ctx.targetActor` | the first actor matched in **Required** (e.g. the dead wolf), can be set |
| `ctx.recipe` | the recipe of this crafting (5.0 shape: `requires`, `costs`, `results`, `checks`, …) |
| `ctx.preview` | the crafting window shows what would happen: nothing is rolled, asked or changed |
| `ctx.status`, `ctx.crafting` | after the start: `running`, `succeeded`, `failed`, and the stored crafting |
| `ctx.requires`, `ctx.costs`, `ctx.results` | lists: `list()`, `find(nameOrTest)`, `add({name, ref, qty, kind})`, `remove(…)`, `money(currency, qty)` |
| `ctx.costs.keepOnFail(…)` | this cost is used up even when the crafting fails |
| `ctx.results.giveOnFail(…)` | this result is given even when the crafting fails |
| `ctx.checks` | the checks (`steps[].options[]` with `type` and `data`), change them before the start |
| `ctx.data` | stored with the crafting: what your code decided (the code itself always comes from the recipe item) |
| `ctx.note(text)` | a line for the chat card |
| `ctx.fail(reason)` | the crafting fails with this reason, no error is logged |
| `ctx.waitFor(promise)` | the crafting waits for it; for Foundry hook listeners (call it before an `await`) |

An ingredient: `{kind, ref, qty, name, img, keepOnFail?, giveOnFail?, data?}`; `kind` is `item`, `money`, `script`,
`actor`, `anyOf`, `table` or `macro`, `ref` the uuid (the currency id for money). `data.actor` takes a cost from
another actor, `data.from` takes a result from another actor when it is given. Crafting changes actors on the client
of the user who crafts: Foundry refuses changes on an actor that user does not own. Crafting runs nothing on the
Gamemaster's behalf; a recipe that needs the Gamemaster brings its own socket and checks what it is asked.

## Examples
### Dynamic DCs
Iron makes the first check easy.
```js
{
  chosen(ingredient, section) {
    if (section === "costs" && ingredient.name === "Iron") ctx.checks.steps[0].options[0].data.dc = 1;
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
A **Script** item is the easier way (see "Script requirements" below): it is checked before crafting, so the recipe
list already shows it as not craftable. In code:
```js
{
  start() {
    if ((actor.system?.details?.level ?? 1) < 8) ctx.fail("Level 8 is needed");
  }
}
```

### Reward XP
```js
{
  async finish(success) {
    if (!success) return;
    const xp = 200;
    await actor.update({"system.details.xp.value": (actor.system?.details?.xp?.value ?? 0) + xp});
    ctx.note(`${xp} XP`);
  }
}
```

### Simple spell slot consumption (dnd5e)
```js
{
  async start() {
    const slots = actor.system?.spells?.spell1?.value ?? 0;
    if (slots < 1) ctx.fail("No spell slot of level 1 left");
    await actor.update({"system.spells.spell1.value": slots - 1});
  },
  async finish(success) {
    // the slot comes back when the crafting fails
    if (!success) await actor.update({"system.spells.spell1.value": (actor.system?.spells?.spell1?.value ?? 0) + 1});
  }
}
```

### Half the price of the chosen result as cost (dnd5e)
```js
{
  async chosen(ingredient, section) {
    if (section !== "results") return;
    const price = (await fromUuid(ingredient.ref))?.system.price;
    if (!price?.value) return;
    const perGold = CONFIG.DND5E.currencies[price.denomination]?.conversion || 1;
    ctx.costs.money("cp", Math.ceil(price.value * 100 / perGold / 2));
  }
}
```

### A crafting hook or Foundry hook
```js
// every crafting of a weapon needs one success less
Hooks.on("beavers-crafting.chosen", (ctx, ingredient, section, preview) => {
  if (section !== "results") return;
  ctx.waitFor(fromUuid(ingredient.ref).then((item) => {
    const step = ctx.checks?.steps[0];
    if (item?.type === "weapon" && step) step.hits = Math.max(1, step.hits - 1);
  }));
});
```

## Output macros
Macro documents added as results run at the end of a successful crafting, with `ctx` and `actor` (and the 4.x
`recipeData` and `result` until 6.0).

## Script requirements
A **Script** is an item (like AnyOf) with a small script. Create it with the item type "Script" and drop it into "Required" or "Cost" of a recipe.
In "Required" it needs a `check`, in "Cost" a `pay` (see "Script costs" below); it can never be a result.

```javascript
{
  check() {
    if (actor.items.some(i => i.name === "Forge")) return true;
    return "needs a Forge";
  }
}
```
- available: `actor` (who crafts) and `recipe` (the recipe)
- `true`: the requirement is met
- `false`: not met, the name of the script is shown as the reason
- a text: not met, the text is shown as the reason; an error counts as not met as well
- it runs whenever the recipe is evaluated (recipe list, crafting window, start), so it must only check, never change anything
- like required items it is only checked when the setting "Recipes use required Items" is on
- drop an actor on the script's sheet to test it

## Script costs
A Script in "Cost" is paid like the other costs: `pay()` runs when the items and the money are used up,
`refund()` when a failed crafting gives the costs back ("Consume on fail" off). `check()` is optional here:
it says whether the cost can be paid, so the recipe list and the crafting window already show "not craftable".

```javascript
// costs XP (dnd5e): the quantity in the recipe is the amount, e.g. "XP ×100"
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
- `quantity`: the amount in the recipe; the same script several times in a section is checked and paid once with the sum
- `pay()` and `refund()` may change the actor or its items; an error stops the crafting
- without `refund()` a paid cost is not given back
- uses of a feature: see the example in the README ("Script")

# 4.x API (works until 6.0)

When writing a macro for 4.x your code has access to 3 properties.
- actor, 
- recipeData,
- result
### actor
the actual actor that is crafting your result, details what you can do with that you have to look up in the system documentation.
You can get a glimpse when logging this property
```
console.log(actor);
```
### recipeData (!! try not to use !!)
- recipe will be subject to changes (the module will evolve) -> depending too much on this property will lead to breaking changes.

The Recipe extending RecipeData from your actual recipe 

see [RecipeData](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)
```
console.log(recipeData);
```
### result
The current crafting Result ! Interacting with it will change the craft result.
When interacting with this you should not access any "_" underscore prefixed methods or properties
Non underscored objects are considered stable and you will get a breaking change notification if the module will evolve in a way that requires changing them.

see [ResultApi](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)
````javascript
interface ResultApi {
    hasError: ()=>boolean,
    updateActorProperty:(key:string,value:any)=>void,
    addChatComponent: (componentChatData:ComponentChatData)=>void,
    updateComponent: (type: ComponentType, componentData: ComponentData, fn: (componentResult:ComponentResultData,quantity: number)=>void)=>void,
    deleteComponent: (type: ComponentType, componentData: ComponentData)=>void,
    payCurrency: (currency:Currency)=>void
}
````
#### hasError,
will calculate if the current crafting has any Errors;
#### updateActorProperty (!! carefull !!)
is used to update anything on the actorDocument! be carefull when using this you might break your actor data !!!

parameter:
- key: a dot seperated string of the property you want to change in the actorDocument. e.g. "system.currency"
- value: the value that will replace the existing value in the actorDocument.
#### addChatComponent,
Is only used for the Chat display. Will add additional componentChatResults to the chat.
E.g. this is usefully when updating ActorProperties as those are normally not visualized.

parameter:
- componentChatData [ComponentChatData](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)
```javascript
interface ComponentChatData {
  component: ComponentData,
  type: ComponentType,
  status: ComponentStatus
}
```
- 
  - component: [ComponentData](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) used to display a Component
  - type: [ComponentType](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) used to mark components by type e.g. consumed in this crafting.
  - status: [ComponentStatus](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) used to mark a component status in this crafting e.g. "error" if failed.
#### payCurrency
is used to pay the actor currency correctly e.g. exchanging money.
it will return true when actor is able to pay.
multiple calls will !not! stack the last call will win.

parameter:
- currency: [Currency](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)

````javascript
interface Currency {
  name: string; //Dnd5e "pp"|"gp"|"ep"|"sp"|"cp"
  value: number;
}
````

#### updateComponent
possibly adds a componentResult to the actor.
Depending on type the behaviour will change slightly.
examples: 
- Usually you will add an item in quantity amount when using "produced" 
- usually you will remove an item in quantity amount when using "consumed"
- advanced you can also undo consumed, required or produced components in quantity amount.
- advanced you can also overwrite component behaviour to also get consumed or produced when failed.

multiple calls to the same component will accumulate changes. 

parameter:
- type: [ComponentType](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) is used to define default behaviour
- componentData: [ComponentData](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)
````
{
  //needed to hand this item to the actor when its an output item
  uuid: string,
  //for display and compareing to actor items
  name: string,
  //should be "Item" or "RollTable"
  "type": string,
  //for displaying an image
  img: string,
  //quantity of that component
  quantity: number,
  //used for compareing to actor items e.g. "weapon,loot,tool etc"
  "itemType": string
}
````
- fn: optional for advanced usage
  - componentResult: [ComponentResult](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) the original reference you can manipulate
  - quantity: the type adjusted quantity e.g. for "consumed" components it is negative.

The default implementation of fn will add the adjusted quantity to the result. If you write your own method your can manipulate componentResult
````
{
  //a duplicate of the orginal component holding the accumulated adjusted quantity e.g. consumed are negative
  component: ComponentData,
  //the quantity of that component found on user before crafting
  originalQuantity: number,
  //defines how this component will interact with the actor "never", "onSuccess", "always". e.g. attendatns are "never"
  userInteraction: UserInteraction
}
````
the default ComponentResult hasError() implementation is as followed. You can use this to fake requirements see [Examples](#Examples)
````typescript
hasError():boolean {
  return ( this.originalQuantity + this.component.quantity ) < 0;
}
````


#### deleteComponent
Similar to update this will delete all appearance of that component in the crafting process.
- type: [ComponentType](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts) is used to identify component
- componentData: [ComponentData](https://github.com/AngryBeaver/beavers-crafting/blob/main/src/types.ts)

## 4.x examples
### Dynamic DCs
with this code your crafting will change the crafting dc based on ingredients used here if Iron is used the dc drops to 1
````javascript
//first non null element of first input group.
const firstGroup = Object.values(recipeData.input)[0];
const metalObject = Object.values(firstGroup).find(i=>i!==null);
if(metalObject.name === "Iron"){
  //first and + or test
  const test = Object.values(Object.values(recipeData.beaversTests.ands)[0].ors)[0];
  test.check = 1;
}
````

### Selectively keep ingredients on failed crafting
with this code your crafting will not consume the first ingredient component when crafting fails. 
````javascript
const firstGroup = Object.values(recipeData.input)[0];
const ingredient1 = Object.values(firstGroup)[0];
result.updateComponent("consumed",ingredient1,
  (componentResult, quantity) => {
    componentResult.userInteraction = "onSuccess"
});
````
or the other way it will explicitly consume the first ingredient component also on failed crafting checks.
````javascript
const firstGroup = Object.values(recipeData.input)[0];
const ingredient1 = Object.values(firstGroup)[0];
result.updateComponent("consumed",ingredient1,
  (componentResult, quantity) => {
    componentResult.userInteraction = "always"
});
````
### Additional Recipe Requirements
Since 4.11.0 a **Script** item is the easier way (see "Script requirements" below):
it is checked before crafting, so the recipe list already shows it as not craftable.

with this code you can have additional requirements not covered by items, here we check for required level 8
````javascript
const requiredLevel = 8;
const actualLevel = actor.system?.details?.level | 1;
result.updateComponent("required",
        {
          id: "invalid",
          uuid: "invalid",
          type: "level",
          name: "Level "+requiredLevel,
          img: "icons/magic/life/crosses-trio-red.webp",
          quantity: requiredLevel
        },
        (componentResult,quantity) => {
          componentResult.originalQuantity = actualLevel
          componentResult.component.quantity = quantity;
        });
````
### Reward XP
with this code a recipe also grants xp on a successfull craft.
```javascript
if(!result.hasError()){
  const xp = 200;
  const nextXp = (actor.system?.details?.xp?.value|0)+xp;
  result.updateActorProperty("system.details.xp.value",nextXp );
  result.addChatComponent({
    component: {
      id: "invalid",
      uuid: "invalid",
      type: "XP",
      name: "XP",
      img: 'icons/commodities/gems/pearl-water.webp',
      quantity: xp
    },
    status: "success",
    type: "produced"
  });
}
```
### Simple Spell consumption
with this code a recipe requires a spell present on actor and a given spellslot available.
it will then consume the spellslot.
this is simple spell consumption you can not upcast the spell, check for preparation or use it from a wand.

```javascript
const currentSpellSlot = actor.system?.spells?.spell1?.value | 0;
const nextSpellSlot = currentSpellSlot-1;
const fakeSpellComponent = {
  id: "invalid",
  uuid: "invalid",
  type: "Item",
  name: "Cure Wounds",
  img: "icons/magic/life/heart-cross-green.webp",
  quantity: 1,
  itemType: "spell"
};
const updateComponentResult = (componentResult,quantity) =>{
  if(nextSpellSlot < 0){
    componentResult.originalQuantity = 0
  }
  componentResult.component.quantity = quantity;
}
result.updateComponent("required",fakeSpellComponent,updateComponentResult);
if(!result.hasError()){
  result.updateActorProperty("system.spells.spell1.value",nextSpellSlot);
}
```
you can transform a real Item into a Component by using:
````javascript
const entity // real item e.g. fromUuid(uuid) 
const component = game["beavers-system-interface"].system.createComponent(entity);
````

## Output Macros
Macros that are added as results to a recipe are executed at the end of a successful crafting process.
They receive the same parameters: `actor`, `recipeData`, and `result`.

### Example: Add first cost item as result
This macro will take the first item from the recipe's cost (input) and add it as a result of the crafting process.
This is useful if you want to "return" an item that was consumed or used as a template.

```javascript
// Get the first cost item (from input)
const inputKey = Object.keys(recipeData.input)[0];
if (inputKey) {
    const firstInput = Object.values(recipeData.input[inputKey])[0];
    if (firstInput) {
        // Add it to the produced components
        result.updateComponent("produced", firstInput);
    }
}
```


