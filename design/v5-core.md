# 5.0 core: design of step 1

FEATURES #38. This file is the design of the engine and the ledger (step 1). The DataModels (step 2) wrap the types
below; the UI (steps 3 and 5) only calls `plan`, `evaluate` and `run`.

The measure: `beavers-testing/behaviour` (18 scenarios recorded with 4.21.4). Step 1 repeats every scenario as a
unit test against the new core, with the same outcome.

## 1. Layout

```
src/core/          no Foundry globals: plain TypeScript, unit-tested with vitest
  model.ts         Recipe, Slot, Ingredient, Crafting, Entry, Status (the types of this file)
  kinds.ts         the registry of ingredient kinds (item, money, script, anyOf, actor, table, macro, …)
  plan.ts          plan(recipe, crafter, choices) → Plan
  evaluate.ts      evaluate(plan) → Evaluation
  ledger.ts        apply / revert entries by moment
  machine.ts       run: start → checks → finish, the only place that changes the status
  ports.ts         Inventory, Checks, Code, Store: what the core needs from outside
src/foundry/       the ports in Foundry: BSA inventory, BSA checks (TestHandler), user code (UserCode.ts), actor flags
test/core/         vitest: fake ports in memory
```

## 2. Recipe (v5)

```ts
interface Recipe {
  version: 5;
  name: string; img: string; kind: "recipe" | "blueprint";
  folder?: string; instruction?: string;
  activation: ActivationType[]; time?: "instantly" | "interaction";
  requires: Slot[];          // met or not, nothing changes (wear later: #21)
  costs: Slot[];             // taken at start
  results: Slot[];           // given on success
  checks?: CheckPlan;        // today's beaversTests: steps (ands) of alternatives (ors), hits, fails, failsInARow
  consumeOnFail: boolean;    // default of the costs (today beaversTests.consume)
  code?: string;             // one form: { chosen, start, check, finish } (plain bodies are migrated into start)
}
interface Slot { id: string; options: Ingredient[]; optional?: boolean }   // several options = "one of"; optional: #8
interface Ingredient {
  kind: string;              // registry key: "item" | "money" | "script" | "anyOf" | "actor" | "table" | "macro" | …
  ref: string;               // uuid, currency id, …
  qty: number;
  name: string; img: string; // for display without loading the document
  keepOnFail?: boolean;      // a cost that is used up even on a failure (overrides consumeOnFail)
  giveOnFail?: boolean;      // a result that is given even on a failure
  data?: Record<string, unknown>; // what the kind needs: distance of an actor, noStack, temporary (#16), …
}
```
Old → new: `input` → `costs`, `required` → `requires`, `output` → `results`, `group → key → Component` → `Slot.options`,
`currency` → a money cost, `type`/`subtype` (`Item`, `item`+money, `AnyOf`, `Script`, `Actor`, `RollTable`, `Macro`)
→ `kind`. Done in `migrateData` (step 2); in step 1 a plain function `fromLegacy(recipeData)`, unit-tested.

## 3. Ingredient kinds: the registry

Every kind is one object; the engine never asks "is this money?".

```ts
interface Kind {
  id: string;
  /** a choice still to make (AnyOf: which item / actor; table: roll) → concrete ingredients */
  resolve?(ing: Ingredient, ctx: PlanContext): Promise<Ingredient[] | Choice>;
  /** how much of it the actor has / whether it is met; reason when not */
  evaluate(ing: Ingredient, actor: ActorRef, ports: Ports): Promise<{ ok: boolean | "soft"; have?: number; reason?: string }>;
  /** carry out one entry; returns what is needed to undo it exactly */
  apply(entry: Entry, ports: Ports): Promise<Undo>;
  revert(entry: Entry, undo: Undo, ports: Ports): Promise<void>;
  /** entries of the same kind and actor in one call (one actor update for all items, money summed per currency) */
  batch?: boolean;
}
```
Built in: `item`, `money`, `script` (check / pay / refund), `anyOf` (resolves to items or an actor), `actor` (a
requirement: next to me), `table` (resolves to items by rolling), `macro` (a result that runs a Macro document).
Later kinds register the same way: `value` (#28), `place` (#19), `hours` (#23).

## 4. Plan and ledger

`plan(recipe, crafter, choices)`:
1. makes the choices ("one of", AnyOf; asks through the `Choose` port when a choice is missing, as today's dialog);
2. runs the code moment `chosen` per ingredient on a copy (it may change quantities, money, results);
3. builds the ledger:

```ts
interface Entry {
  id: string;
  kind: string; ref: string; qty: number;  // after resolving: concrete
  actor: string;                           // uuid of the actor it is taken from / given to (#10: not always the crafter)
  op: "take" | "give";
  when: "start" | "success" | "fail" | "finish";   // finish = success or fail
  refundOnFail: boolean;                   // only for when = "start"
  state: "open" | "done" | "reverted";
  undo?: Undo;                             // stored when done: the exact items removed / created
  from: { slot: string } | { code: string };      // where it came from (display, chat card)
}
```
The rules, for every kind:

| Ingredient | Entry |
|---|---|
| cost | take, `start`, `refundOnFail = !(keepOnFail ?? consumeOnFail)` |
| result | give, `success` (`finish` with `giveOnFail`) |
| requirement | none (evaluate only) |
| code: `ctx.costs.add` / `ctx.results.add` / `ctx.money.add` | the same entries, `from: {code}` |

`apply(moment)` carries out the open entries of that moment, batched per kind and actor, and saves the crafting
(`Store` port) after each batch with the entries marked `done` and their `undo`. On a failure:
`revert` the `done` entries with `refundOnFail` in reverse order (`state = reverted`).

**An error while applying**: what this moment already did is reverted (also entries that would be kept on a
failure: the crafting never got that far); the crafting is `failed` with reason `apply`.

## 5. The state machine

```ts
type Status = "running" | "succeeded" | "failed";     // later: "awaitingApproval" (#18)
interface Crafting {
  version: 5; id: string;
  recipe: Recipe; recipeUuid?: string;               // the copy it runs with; its uuid for the trust check
  crafter: string;                                    // actor uuid
  target?: string;                                    // #9
  choices: Record<string, number>;                    // slot id → option index
  status: Status; failure?: { reason: "check" | "code" | "apply" | "untrusted"; message: string };
  checks: { hits: number; fails: number; log: CheckLog[] };   // log: margin per check (#25)
  ledger: Entry[];
  data: Record<string, unknown>;                      // ctx.data: what code stores with the crafting
  startedAt: number; lastAt: number; endedAt?: number;
}
```

| From | Event | To | What happens |
|---|---|---|---|
| – | `start()`, evaluate not ok | (refused) | nothing stored, the reasons are returned (as today) |
| – | `start()`, code `start` throws | failed (`code`) | stored, nothing taken (baseline "macro throws") |
| – | `start()` | running | `apply("start")`; error → failed (`apply`), all reverted |
| running | `rollCheck()` closed without a choice | running | nothing counted ("not now") |
| running | `rollCheck()`, hits reach the plan | finish(true) | |
| running | `rollCheck()`, fails reach the plan | finish(false) | |
| running | no checks | finish(true) | |
| finish(s) | code `finish(s)` (may still change results) | | throws → failed (`code`) |
| finish(true) | | succeeded | `apply("success")`, `apply("finish")` |
| finish(false) | | failed (`check`) | refunds, `apply("fail")`, `apply("finish")` |

`time = instantly`: `start` then `rollCheck` until it leaves running. `interaction`: the player calls `rollCheck`.
Nothing else writes `status`. Displays read `status`, `failure`, `checks` and the ledger.

## 6. The ports

```ts
interface Inventory {                    // in Foundry: BSA; in tests: a Map per actor
  items(actor: string): ItemRef[];       // the content pool (containers included as today)
  take(actor: string, list: { ref: string; qty: number }[]): Promise<Undo>;
  give(actor: string, list: { ref: string; qty: number; data?: object }[]): Promise<Undo>;
  canPay(actor: string, money: Record<string, number>): boolean;
  pay(actor: string, money: Record<string, number>): Promise<void>;   // negative = receive
  undo(actor: string, undo: Undo): Promise<void>;
}
interface Checks { roll(crafting: Crafting, step: CheckStep): Promise<{ success: number; fail: number; margin?: number } | undefined> }
interface Code   { run(moment: Moment, ctx: Ctx, ...args): Promise<void> }   // trust check, compat view (step 4)
interface Store  { save(crafting: Crafting): Promise<void> }
interface Choose { pick(options: ChoiceOption[]): Promise<number | undefined> }
interface Relay  { owns(actor: string): boolean; available(): boolean; run(mode: "apply" | "revert", entries: Entry[], crafting: Crafting): Promise<Undo[] | void> }  // #10
```

## 7. The design test: pickpocketing (#12) through the ledger

Recipe "Pickpocket": requires an AnyOf of actors "an NPC next to me" (#32); a check Sleight of Hand; no costs; the
result is "an item of the target" (a kind `itemOf` registered later: resolves to one item of the target's inventory).

1. `plan`: the AnyOf of actors resolves to the clicked token's actor → `crafting.target`. `itemOf` resolves to the
   chosen item. Ledger:
   - take `{ kind: item, ref: dagger, actor: target, when: success }`
   - give `{ kind: item, ref: dagger, actor: crafter, when: success }`
2. code `chosen`: `ctx.checks.dc = target passive Perception` (#9).
3. `start`: nothing to apply at start. `rollCheck` → success → `apply("success")`: the take on the target is not owned
   by the player → `Relay.run(target, …)` on the GM's client (#10); the give on the crafter runs locally. Both store
   their `undo`.
4. On a failure nothing was taken; code `finish(false)` may mark the target "noticed".
5. If the relay fails (no GM online), `apply` reverts the give → failed (`apply`). `evaluate` already says "needs a GM
   online" before the start when an entry is on an actor the user does not own.

The ledger needs only `actor` per entry, `when = success` for takes, and the relay port, so the step 1 model holds.
A result with `data.from` becomes a transfer (take from that actor, give to the crafter, both at success);
an ingredient with `data.of = "target"` is resolved against the target. Tested in `test/core/pickpocket.test.ts`.

## 8. Step 1 delivers

- `src/core/*` and `fromLegacy`, nothing wired into Foundry yet (step 3), the old code untouched.
- vitest (`pnpm test`) with fake ports, in the repo (not in the build).
- Unit tests: the 18 baseline scenarios with the same outcome, plus: failure while applying at start / at success
  (everything reverted), refund in reverse order, entries on two actors (pickpocket with a fake relay), "not now"
  for a closed check choice, `fromLegacy` for each old component type.

## 9. Step 2: DataModels

`src/foundry/models.ts`: a `RecipeModel` and a `CraftingModel` (Foundry `DataModel`) over the plain types of
`model.ts`. The data stays where it is (item flag `recipe`, actor flag `crafting.<key>`), so every system keeps its
item types. Old shapes are converted when read (`migrateData`), there is no world migration:

- a recipe without `version: 5` → `recipeFromLegacy` (`core/legacy.ts`)
- a crafting stored by 4.x → `craftingFromLegacy` (`core/legacyCrafting.ts`): `result._components` and
  `_currencyResult` become ledger entries in their state (taken costs `done`, given back on a failure unless the
  recipe consumes; results `open` until success), `restore` becomes the `undo` of the item it belongs to (BSA
  `isSame`), the status comes from `isFinished` / `_hasException` / the checks. The key of the flag stays, so saving
  the crafting replaces the 4.x one. A crafting started by 4.x is finished by the 5.0 engine.

Foundry's `migrateDataSafe` ignores the return value of `migrateData`: the conversion replaces the source in place.

## 10. Code and trust (decided 2026-12-06)

4.21.3 checks code before it runs; 4.21.5 had to add rules because a recipe macro rewrote its own crafting's macro
(beavers-looting). In 5.0 code never travels with a crafting: it is always the code of the recipe item (by
`recipeUuid`), and what code decides goes into `ctx.data`. The check is one question: is the code of that item
trusted? Old recipes that still rewrite `recipeData.macro` (compatibility view, step 4) keep the 4.21.5 rule until 6.0.

## 11. Step 4: the compatibility view (done before step 3)

Step 3 removes the 4.x engine, so the view that keeps old code working comes first. `core/compat.ts`, plain and
unit-tested (`test/core/compat.test.ts`); `foundry/code.ts` uses it. Removed in 6.0.

- `openLegacyView(ctx)` → `recipeData` in the 4.x shape (input / required / output as group → key → component,
  currency, beaversTests, macro), built from ctx: the plan before the start, the ledger after it. `done()` carries
  back changed quantities, replaced or new groups (added through `ctx.*.add`, removed through `ctx.*.remove`), the
  currency (the money cost marked `recipeCurrency`), the checks and `consume`, and the macro.
- `result`: `updateComponent` (with the old callback and `userInteraction = "always"` → keepOnFail / giveOnFail),
  `deleteComponent`, `hasError`, `payCurrency`, `updateActorProperty` (applied on success), `addChatComponent`.
- Old chosen handlers (requiredChosen / inputChosen / resultChosen) get the component that `recipeData` shows; an
  ingredient resolved from an AnyOf shows as the chosen item or actor, as 4.x did after choosing.
- `Ports.hooks`: `start` (Foundry hook `beavers-crafting.start` with `recipeData`, actor, waitFor) after the choices
  and before the code `start`; `processed` when the crafting has ended.
- What code adds that is still to resolve (a roll table, an AnyOf) is resolved before the ledger is built
  (`resolveAdded`), as the recipe's own ingredients are.
- A macro rewritten through `recipeData.macro` is trusted as in 4.21.5 (`trustDerivedCode`; resumed later:
  `trustStoredCode`). One `logCompatibilityWarning` per recipe that still uses the 4.x API.

- Old code gets BSA components (`getEntity`, `isSame`); a changed uuid / img / name of a component is carried back
  (artificer points results at the item of the book). Script handlers get the recipe in the 4.x shape, also before
  the start (evaluate passes the plan's recipe).

Measured (`--engine v5`): behaviour 36/36 (all 18 scenarios as recorded with 4.21.4), looting 4/4, artificer 22/22,
potions 6/6: the release condition of 5.0 for our own modules.

## 12. Step 3a: crafting in the UI runs on 5.0

- The crafting window crafts with `v5.craftRecipe(actor, recipe)`: the recipe as the window holds it (choices made,
  checks picked), the code from its recipe item; a blueprint the actor has not learned is refused as in 4.x.
- The actor tab reads every stored crafting through the CraftingModel (4.x craftings included) and advances it with
  `v5.rollCheck`. `foundry/view.ts` turns a 5.0 crafting into the chat data of 4.x, so the tab and the chat card keep
  their templates; the chat card is posted when a crafting ends (`Ports.hooks.processed`).
- `game["beavers-crafting"].Crafting` is a facade over 5.0 (`foundry/facade.ts`) until 6.0: `Crafting.from(…).craft()`,
  `fromRecipe`, `new Crafting(storedData, actor)` with `getChatData()` and `continueCrafting()`, for 4.x and 5.0 data.
- The choice dialog numbers its choices from 1, as 4.x did with the ids of the "or" checks.
- The 4.x migrations skip craftings stored by 5.0.

Still on the 4.x code (step 3b/3c): the preview of the window, the recipe list and the token menu (RecipeCompendium,
Result), the old Crafting class inside.

Measured on this build: all beavers-testing suites, BSA in 13 systems (cyberpunk: the known launch error).

## 13. Step 3b/3c: one check for the window, the list and the token menu; the 4.x engine removed

- `foundry/catalog.ts`: `previewOf(actor, recipe, { choices })` = plan(preview) + evaluate. The crafting window shows
  the plan: open slots as "one of" / AnyOf to choose, planned ingredients (also those code "chosen" changed or added)
  with their evaluation lines. Its choices are `Plan.choices` (`section:slot` → option, `section:slot/` → candidate of
  an AnyOf, in the order of `ports.matcher.candidates`); a dropped item and the token of the token menu become such a
  candidate choice. Crafting runs `v5.craftChosen(actor, recipe, recipeUuid, choices)`: the same plan, not asked again.
  The choices stay while the window re-renders (a token moved), which 4.x lost.
- The list: `statusOf(actor, recipe)` (`runCode: false`, as 4.x listed without the macro). usable = evaluate ok
  (money included); available = one of the costs is there (a recipe without costs always), with AnyOf costs one of
  them must match.
- The token menu: `tokenFitsRecipe` reads the 5.0 requirements and returns slot and option index.
- Without the setting "Use attendants" the requirements are left out (`effectiveRecipe`), as 4.x ignored them.
- The converter reads the data before 4.0 (attendants / ingredients / results maps, `tests`, `skill`, `tool`; the item
  of a tool is found by `setLegacyLookup` in the Foundry layer). The 4.x `Recipe` class (sheet, list) reads them the
  same way. So the world migrations (`migration.ts`, the `majorVersion` steps and `game["beavers-crafting"].migrate*`)
  are gone.
- Removed: `Crafting`, `Result`, `TestHandler`, the checks of `RecipeCompendium` (it keeps listing recipes:
  getForActor, getAll, filterForActor, filterForItems), `Recipe.runMacro` / `executeMacro`, the 4.x result types.
  The hook `beavers-crafting.checkResult` gets the 5.0 crafting.

## 14. Step 4 (rest): ctx everywhere, the relay, the report

- Code moment `check(info)`: after a check was rolled (and the hook checkResult), before it counts; `info.result`
  can be changed, `ctx.fail` ends the crafting (reason `code`, costs refunded).
- `ctx.waitFor(promise)`: the core waits for it after every moment (`settle`); a rejection fails like a throw.
  In Foundry `ctx.actor` / `ctx.targetActor` are the documents.
- Foundry hooks with ctx: `beavers-crafting.chosen` (ctx, ingredient, section, preview), `.check` (ctx, info),
  `.finish` (ctx, success); `.start` gets ctx as fourth argument, `.checkResult` `context.ctx`, `.processed`
  `data.ctx`. Crafting hook rows for chosen / check / finish (their run is waited for).
- `types/beavers-crafting.d.ts` ships with the module (macro authors, FEATURES #33).
- `v5.legacyReport()` and the GM setting "Code on the 4.x API": recipes (world, actors, packs) and hook rows that
  still use the 4.x API, read from the text.
- Relay (#10) built and removed again before 5.0.0: the GM's client carried out entries a player sent, and it
  cannot verify that they come from a recipe (a player can send any list over the socket). Rule for 5.0: crafting
  changes actors only on the client of the user who crafts (Foundry refuses what that user does not own) and runs
  nothing on the GM's behalf; a module that needs the GM brings its own socket and checks the request. The ledger
  keeps `actor` per entry, so #10 can come back in a safe form (the GM works the entries out from a trusted recipe).

Not done: moments `learn` / `forget` for recipe code (the hooks preLearn / forget stay with actor and item).
