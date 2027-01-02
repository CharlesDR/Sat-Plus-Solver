# BagelPlan and BagelSolve — Design

What BagelPlan and BagelSolve are, as finished products. **Part P (Product)** says what it does and why, by feature: a user would notice if any of it changed. **Part T (Technical)** says how it is built, by component, and names the P sections each part supports. Both are written in the present tense as the intended end state. What is built today is in [`STATUS.md`](STATUS.md), and what comes next is in the Plan; [`README.md`](README.md) is the index. A point still to be settled is marked "Undecided: …, see <id>", and its question is in the Plan.

---

# Part P — Product

§P1 is about the whole product. §P2 to §P6 are the planning rules that every plan follows. §P7 to §P13 are the web app, BagelPlan, and §P14 to §P16 are BagelSolve, the Satisfactory Modeler add-on.

## P1 Purpose, principles and scope

### P1.1 Purpose

BagelPlan plans production for a whole Satisfactory Plus (SF+) save, for a player who builds separate factories and ships parts between them. It runs in the browser as a static site, with nothing to install and no account. BagelSolve, an add-on for Satisfactory Modeler, uses the same planning rules inside Satisfactory Modeler.

It has two layers:

1. **World.** Factories and groups of factories, the links that carry parts between them, and save-wide totals: supply and demand, overproduction, flow of parts, power and node use. It plays the role of satisfactory-factories.app or the Outposts in Satisfactory Modeler.
2. **Factory.** Each factory's plan is an optimal solve with satisfactory-tools parity: alternates, an objective stack, a flowchart and plan tables.

It succeeds when every factory's plan is right for the world's mod version (it balances, stays within nodes and limits, and matches what the game does), and the world shows what each factory needs from the others and what is left over.

### P1.2 Principles

In order, for when two pull apart:

1. **Correct numbers.** Every solved plan is checked before it is shown (§T8). A plan that isn't solved says so.
2. **The same input gives the same result**, including ties and the drawing.
3. **Each factory keeps its own objectives.** Links between factories are boundary conditions, so an edit re-solves only the factory and what depends on it. Why: it matches how players build, as separate sites with parts shipped between them.
4. **Plans assume the best extraction the factory's Max tier allows**: the best drill and full boosters.
5. **Game data comes from the mod.** A correction is made only with a reason.
6. **No server.** The whole save is one document, kept in the browser and moved by link or file. The app works without storage.

### P1.3 Out of scope

- A server, accounts or cloud saves.
- One "progress" setting for the whole world (milestone tier, boosters, research). Each factory keeps its own, so old factories never need rebuilding.
- A joint solve of all factories as the way plans are made. Factories are solved one at a time (§P7.4), and node use over the map's count is flagged, not prevented (§P8.1).

Anything on the Plan's Ideas list is not part of this design until it is approved.

### P1.4 Glossary and units

- **Units.** Items per minute, fluids in m³ per minute, power in MW with consumption positive and generation negative.
- **BagelPlan**: the web app (§P7 to §P13). **BagelSolve**: the Satisfactory Modeler add-on (§P14 to §P16). The repository and the site's address are named BagelPlan too.
- **World**: one game save's plan, and the save and share format. **Group**: a folder of factories, with no effect on solving. **Factory**: one site, solved on its own. **Sub-factory**: a factory nested inside another.
- **Link**: a part shipped from one factory to another, either **fixed** (a set rate) or **pull** (whatever the consumer needs).
- **Target**: a part a factory makes, with a **For links** rate and a **Kept** rate. **Import**: a part a factory takes in, from a link or as an **unassigned import**. **Surplus**: what a factory makes beyond what is asked. **Spare**: For links output, or surplus, that no link takes. **Shortfall**: what a held build can't deliver.
- **Node class**: a resource at one purity. **NNE** (normal-node equivalent): impure ½, normal 1, pure 2. **Node pool**: the map's node count per class. **Resource limit**: a factory's cap on one raw resource. **Route**: one generated way to mine an ore. **Node share**: a miner's output as a part of the best drill's.
- **Objective stack**: the objectives a plan is optimized for, in order, each held within the **tolerance** before the next. **Tweak**: a ban, swap or import made from the flowchart.
- **Manual factory**: one whose plan is edited by hand, not solved. **Build mark**: a snapshot of a plan as built in game. **Hold** and **Grow**: whether a marked build stays as built or adapts.
- **Area**: a framed group of boxes in a flowchart. **Mod version**: one SF+ release's game data. **Max tier**: the highest milestone tier a factory may use. **dataHash**: a hash of a version's built model.

## P2 Game data and mod versions

### P2.1 Units, items and recipes

Rates are per minute, with fluids in m³ per minute. Every recipe's inputs and outputs are positive rates. Power is in MW: positive is consumption, negative is generation. A generator recipe outputs the `MW` pseudo-item, so a power plant is a factory with an MW target. A machine's own draw is never an `MW` input, so a factory never has to power itself.

A Space Elevator phase becomes a target item. It is made at the rate of the phase's largest input (the first on a tie), so a phase at R/min makes R/min of its top part and the rest in the phase's ratio.

Heater and boiler machines (Solid Biomass, Solid Fuel, Solution and Nuclear Heaters, Mk.1 and Mk.2) run in two parts. The heater side (fuel and its byproducts, such as Flue Gas, Sour Gas or nuclear waste) always runs at 100% per whole machine. The boiler side (Water to Steam, or Spent to Energized Slug Slime) runs only as hard as needed.

### P2.2 What is left out

Excluded by default (each with its reason in `overrides.json`, all listed in the build report): `Handgun` (building crafting), `Ficsmas`, FICSMAS Gift Tree, Doggo House (random loot), recipes using the `Placeholder` part, Well Water (its extractor draws 0 MW, so water would be free), and pure sinks such as the Steam/Flue Gas Stacks (surplus is free disposal anyway). Geyser is ignored (no recipes). Space Elevator phases become virtual target items. The Alien Power Augmenter is modeled at its `BasePower` only. `IgnoreInputMultiplier` and `SpaceElevatorMultiplier` are ignored.

### P2.3 Tiers and alternate unlocks

A recipe's tier is the dataset's `"<major>-<minor>"`, ordered major first (`1-0` is above `0-6`), and never before its building can be placed: a recipe whose building comes in a later major tier takes the building's tier (Simple Power Shard waits for the Chemical Reactor at 5-0, Reinforced Iron Plate for the Assembler at T1). A building unlocks at its dataset tier, or, when MAM research unlocks it, when that research can be done. Research can be done once the MAM is built (1-2), every part it costs can be made, followed down the chain, and the research before it in its tree is done. A recipe that research unlocks before its own tier comes earlier, once its research is done, its building is placed and every input can be made: SAM Fluctuator at 4-0 (its research by 2-0, the Manufacturer in T4), Poled Kerr Crystal at 5-0 (Kerr Crystal must be mined). A raw counts once it can be mined, with its miner, module and any fluid the miner takes, not when picked up by hand; something no recipe makes (a plant, remains) is there from the start (Charles, 2026-12-31). A Ficsit Farming Platform needs the platform's research and each module and plot in its name, so crops come at 2-0. A crop paid into research can be grown on a plain plot and picked by hand, so it counts from the plot's research and its seed. BagelSolve's batch list follows the same rule (§P16), and both read it from the built model. `0-0` (generated miner routes without a tier, MAM and starting recipes in a T0 building) means no milestone, so the max-tier filter never removes it. `overrides.json` `recipeTiers` sets the tier of 63 recipes where the SF+ wiki's milestone schematics disagree with the dataset, as Charles chose per recipe, and of 25 more where the mod files' milestones unlock a recipe earlier (Copper Sheet at Hub Upgrade 6, packing and unpacking at 5-3; Distilled Silica stays at 7-5 by his choice); an entry that names no recipe, or repeats the dataset's tier, fails the build. From 2026.4.651 on, a version's tiers are also checked against its mod files and corrected where the whole tier is wrong (§T2.3).

`data/alternate-unlocks.json` lists how each alternate is unlocked: MAM research, or a hard-drive schematic. The unlock tier is the milestone a hard drive waits on, or the highest major tier among a research's costs. The model carries it as `Recipe.unlock`, shown as a badge ("alternate · T5 MAM"). It is a label only: the max tier filters by the recipe's own tier. An unknown recipe or part, a duplicate, or an entry with both or neither of `tier` and `costs` fails the build.

### P2.4 Build costs

Each placed machine carries its build cost as exact amounts per item, `Machine.buildCost`. A zero amount is a section label and is skipped, a part listed twice (base and module) is added up, and a negative amount (21 machines) is read as a sign slip and counted as positive, with a report entry. Belts, pipes and foundations have no costs in the data and are left out.

### P2.5 Mod versions

Each world plans on one SF+ mod version, and new worlds start on the newest. Switching versions is in §P10. Where a version's dataset is wrong, its corrections apply (§T2.3). A renamed part, and the recipe named after it, show the version's new name. Ids, areas, unlocks and Modeler files keep the dataset's name.

Undecided: whether the Fuel-Powered Generator unlocks at 8-3, as the dataset says, or only by a hard drive at tier 6, as the mod files say. See MV-7.

## P3 Mining and extraction

### P3.1 Modular Miner rates

A Modular Miner's output per node follows this formula:

```
effective   = max(0.5, purity + (fluidBonus + boosterBonus) × processingMalus)
baseRate    = A_mk × 60 × effective                        (split evenly over 2 belt outputs)
output_k    = baseRate × perBase_k                         (per unit of base extraction, from the dataset's
                                                            Crusher/Smelter rows: e.g. Sand 4/3; Crushed X 1
                                                            + Crushed Gangue 1/3; Ingot 1 + Tailings Slurry 1/3)
fluidIn     = fluidBasePerMin × purity                     (not affected by boosters)
```

| Parameter         | Value used                                                                                                                                      | Source                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `purity`          | impure ½, normal 1, pure 2                                                                                                                      | MultiMachine `Capacities`                             |
| `A_mk`            | Mk.1 = 1, Mk.2 = 2, **Mk.3 = 4**; the best drill the factory's Max tier unlocks                                                                 | MultiMachine `PartsRatio` 60/120/240                  |
| `fluidBonus`      | Per (ore, fluid), from the dataset. Water 0.5, Muriatic 1.0, Slug Slime 2.5 (Kerr Crystal: 0.5), Energized Slime 2.5, Sulfuric 0.5, Nitric 1.0. | All 400+ fluid-module rows fit the formula            |
| `fluidBasePerMin` | 30 (Water, Sulfuric), 15 (Muriatic, Nitric, Energized Slime), Slug Slime 15 or 30 depending on ore                                              | Dataset                                               |
| `boosterBonus`    | **+3.0** (three booster slots, each full at +100%)                                                                                              | k-mods planner changelog v2.3                         |
| `processingMalus` | none 1.0, **Crusher 0.5**, **Smelter 0.5**                                                                                                      | Crusher derived from the dataset's Fluid-Crusher rows |
| `perBase_k`       | From the dataset's Crusher/Smelter rows (e.g. Sand `1 1/3`); Sulfur Powder derived from the Fluid-Crusher rows                                  | Dataset                                               |
| Miner clock       | 100%. Boosters take the place of overclocking.                                                                                                  | Planner changelog v2.3                                |

Check: pure Montanion, Mk.3, Slug Slime → 4 × 60 × (2 + 2.5 + 3.0) = **1800/min = 900 on each belt** ✔ (unit test).

### P3.2 Routes and drill levels

For each ore there is one route per purity × processing (none, or a Crusher or Smelter product from the dataset) × fluid (none, or a fluid the dataset lists). The no-fluid route is left out where the dataset has no plain route (Uranium, Kerr Crystal, Sulfur). Processing combined with a fluid is offered for every ore. Each route uses one node. A Crusher or Smelter combined with a fluid uses the Fluid-Crusher machine's power. Impure Sulfur Powder gangue keeps the dataset's amount, 20, not the formula's 15.

Each route also comes at every lower drill a factory can have: Drill Mk.1 from 0-5, Mk.2 from 4-3, Mk.3 from 8-2; the Smelter Module from 2-3, the Crusher Module from 3-0, the Fluid Module from 5-0. Montanion Ore needs at least the Mk.2, and Uranium the Mk.3. A route's tier is the latest of its dataset tier, its drill's and its modules'. A factory sees one version of each route: the best drill its Max tier allows, or the best drill when it has no Max tier. A toggle or tweak on a route covers every drill. Boosters stay full at every drill.

A miner's node share is its output ÷ the same route's at the best drill (¼ at Mk.1, ½ at Mk.2). The node pool, world totals, and the resource and scarcity objectives count shares, so ore costs the same at every tier and world metrics compare against the map's best-drill maximum. A factory's own Nodes table and node stat count one node per miner.

### P3.3 Other extractors, unlimited resources and farming

**Other node-limited extractors** run at 250% clock, with power scaled by clock^`OverclockPowerExponent`:

| Resource                                          | Per node or site at max               | Basis                                                                                                                                    |
| ------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Crude Oil (Oil Extractor nodes)                   | 90 × purity × 2.5 → 112.5 / 225 / 450 | Dataset 1.5/s                                                                                                                            |
| Algal Mass                                        | 60 × 2.5 = 150                        | Dataset + MultiMachine                                                                                                                   |
| Toxic Air (Air Collector)                         | 90 × 2.5 = 225                        | Dataset 9 per 6 s                                                                                                                        |
| **Fracking site** (Nitrogen, Chlorine, Crude Oil) | **1500 m³/min per site**              | The N₂ benchmark: 13.33 normal-node-equivalents per cluster on average × 45 m³/min × 2.5. Can be overridden per resource in `nodes.csv`. |

**Unlimited resources** (Water, Air, Excited Photonic Matter) have no node constraint. Their extractor recipes stay in the LP, so their machines and power are counted, at 100% clock.

**Farming** needs no special handling. Seeds come only from Seed Extractors fed by Dirt, Peat or Loam, so crops are limited by soil nodes through ordinary item balance.

### P3.4 Miner fluids

A factory chooses which optional fluid modules its Modular Miners may use: any (the solver's default), Water only, or none. With none, an ore with no plain route keeps Water if its data allows it, and otherwise its own fluids (Kerr Crystal and Uranium allow no Water). Water only likewise keeps an ore's own fluids only where it has neither a plain nor a Water route.

The miners' fluid is made in the factory (local, the default) or supplied from outside. Supplied from outside, each m³ costs what making 60 m³/min of that fluid on its own costs, like a costed import; a fluid with no such plan is not offered and its routes are dropped. A fluid only a breeding loop makes, such as Slug Slime, is offered only when a wanted item can't be made without it (Kerr Crystal before the Converter), as loops join a plan made in the factory (§P4.1). The plan shows the supply as an import of the fluid. World defaults carry both settings, with overrides per factory, and a new world supplies from outside. "Miner support" in the world view makes the factory that supplies it (§P12.3).

## P4 Factory plans

### P4.1 Which recipes a plan may use

A factory's recipes are the world's toggles, then its own toggles, then its tweaks, then the filters below.

- **Tweaks** are an ordered list made from the flowchart: `ban` (a recipe off), `swap` (one off, another on) and `import` (the item becomes an uncapped unassigned import). Later ones win. They are ordinary request inputs, so a tweaked plan is still a checked solve. Undo drops the last one.
- **Max tier** is a hard limit: a recipe above it stays out even when it is turned on. Alternates are off until turned on.
- **Leftover fluids.** With "Avoid fluid byproducts" on (the app's default; the solver's is off), no fluid may be left over as surplus except Steam, Flue Gas and Energetic Dark Matter (`DUMPABLE_FLUIDS`). Those surplus columns are held at 0. When that leaves no plan, the elastic re-solve names the fluid and how much is left over, with a one-click fix that turns the setting off for that factory.
- **Reachability.** Recipes that can't be fed from raw resources and imports are left out before solving. A loop that needs its own product to start (a Terrarium and Hatchery breeding slugs) counts as reachable when it returns more of the item than it takes. Such loops join a plan only when a wanted item can't be made without them, so an ordinary plan never grows a slug farm to save ore. The plan then lists in `starters` what to bring once ("Needs starter Lime Slugs."). An import capped at 0 is not a source. Four egg and slug recipes that lean on the placeholder Gourmet Meal are excluded in `overrides.json`, to be looked at again when a mod version finishes it.

### P4.2 Imports, surplus and byproducts

A factory's imports are its incoming links plus its unassigned imports, each with a cap. Its exports are its targets plus its surplus, and a link can draw on either (§P7.2). Surplus is free disposal. Every multi-output recipe feeds each of its outputs, so a byproduct is reused whenever that helps the objective, and cycles need no special handling.

### P4.3 Resource limits

Resource limits narrow one factory: one row per raw resource, whatever extracts it, with a checkbox to turn it off and, for node-limited resources, a maximum rate (items/min or m³/min). Unlimited resources (Water, Air, Excited Photonic Matter) only turn on and off. A helper, "allocate remaining", sets each limit to what the pool can extract minus what every other factory currently extracts.

### P4.4 Whole machines

A plan shows each recipe's machine count and that count rounded up, with power on the fractional count. Node use is fractional too. "Whole machines" makes the counts whole for the machines and unique-resources objectives (O3, O6), with a 5 s limit; on timeout it shows the best plan found and its gap. Heaters always run as whole machines, so a plan with a heater is solved with whole numbers under the same limit. A boiler runs only as hard as needed, and a free capped import is never processed into surplus.

## P5 Objectives and plan clean-up

### P5.1 Objectives

| #   | Objective                          | Expression                                                                                                                                                                                                | Type      |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| O1  | Minimize raw resource use          | Σ_n NNE_n · usage_n, where NNE (normal-node-equivalent) is impure ½, normal 1, pure 2, and a fracking site counts at its NNE (13.33)                                                                      | LP        |
| O2  | Minimize scarcity-weighted use     | Σ_r usageNNE_r × likely usage_r / **mapTotal**NNE_r (map-wide totals, not the factory budget; likely usage from `data/scarcity-usage.json`, default 1). Weights can be overridden.                        | LP        |
| O3  | Minimize machines                  | Σ_j x_j, or Σ m_j in whole-machines mode **and for heaters always**                                                                                                                                       | LP / MILP |
| O4  | Minimize power                     | Σ_j max(powerMW_j, 0) · x_j: machine draw only, so generation never lowers it. Turbines (steam to water, energized to spent slime) earn credit when O4 isn't first, up to the count the stage before runs | LP        |
| O5  | Maximize output given fixed inputs | max _t_, with target_i = _t_ · ratio_i. Bounded by imports, nodes and resource limits.                                                                                                                    | LP        |
| O6  | Minimize unique raw resource types | Σ_r y_r                                                                                                                                                                                                   | MILP      |

### P5.2 Priority and tolerance

Objectives are solved in order, each one held within a user tolerance before the next: **0.01% default, range 0.01%–90%**, with an absolute floor ε = 1e-6, so an optimum of 0 still leaves room. A tolerance outside the range is rejected by the solver and clamped by the app.

### P5.3 Likely use

O2 weighs each node resource by a likely-use factor in `data/scarcity-usage.json`, each with its reason: usage = weight × map total, scaled so Kyalite is 1. Water, Air and Excited Photonic Matter are free.

### P5.4 Costing imports

Imports are free by default. With "cost imported inputs" on, each import carries an **embodied cost** under this factory's objective stack:

- **Linked imports** cost the upstream factory's actual marginal cost in its solved plan.
- **Fixed links are free to their consumer**, which pays only for what it takes beyond their rate, since they ship anyway. Pull links and unassigned imports are costed.
- **Unassigned imports** cost what a plan that makes the item on its own costs, at the rate actually imported, per unit. If those costs don't settle within 4 rounds, the best plan seen is returned with a warning.
- For O6, an import brings in its embodied set of resource types.

### P5.5 Clean-up

After the objective stack, a plan is cleaned of slivers: tiny routes that an optimum leans on to save a fraction of a percent. Each step holds what it drops at 0 and solves again, so the plan shown is a fresh solve that passes every check.

- **Minimum branch.** Recipes running below the minimum branch (default 1% of a machine; 0 turns it off) are dropped, and the plan is solved again on its remaining recipes under the same priorities. A drop that leaves no plan is undone, so a small branch the plan needs stays. The plan lists what was dropped.
- **Minimum flow.** A recipe with an input, or all its outputs, below the minimum flow (default 0.001/min; 0 turns it off), and a surplus or import below it, is dropped when no objective ends more than 1% worse, the plan adds no warning, and it has fewer tiny flows. A flow the plan needs, such as a target below the minimum, stays.
- **Simplicity** (on in the app; off in a bare solver request). Slivers, then whole recipe steps, smallest first, are dropped whenever doing without them costs at most 1% on every objective against the first solve's plan. The sliver threshold shrinks when the plan's largest recipe runs under one machine, so small targets keep their small steps. Recipes below 1e-6 of the plan's largest, which come only from rounding, are always dropped.
- **Steam into water.** A conversion generator (a turbine that makes water or spent slime from a byproduct) is never dropped for its size, so steam that would be dumped always becomes water when the plan uses water, and never when the water would only be left over.
- **Byproduct farms.** A recipe whose main output nothing uses or wants, run only for another of its outputs, is a farm. With simplicity on and a farm cap above 0 (10% in the app; 0, off, in a bare solver request), a farm is dropped together with the recipes that only feed it (never miners or conversion generators) when every objective stays within the cap of the first solve's plan. The farm stays if the result has no fewer recipes.

The 1% and 10% caps are judgement calls (§T9.3).

## P6 Diagnostics

| Case                                     | What the user sees                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target unreachable                       | "Nothing can produce X", with the closest disabled recipes that would fix it                                                                                  |
| Infeasible                               | The smallest change that would work: "needs 3.2 more pure Siterite nodes", "needs 30/min more Coal than its limit" or "needs 40/min more imported Steel Beam" |
| Unbounded                                | The direction, and a request for a cap. Rates are capped at 1e7/min.                                                                                          |
| Numerical or lexicographic infeasibility | A retry with 10× the tolerance, and a warning                                                                                                                 |
| MILP timeout                             | The best plan found, and its gap                                                                                                                              |
| A pull cycle that doesn't settle         | The cycle, and the advice to make one of its links fixed                                                                                                      |

**Diagnostics.** Each shows a headline, the solver's own message and one-click fixes: turn on a closest recipe, import what is short, raise a limit (rounded up to 3 significant digits so it closes the gap). Fixes are ordinary edits. World diagnostics open the factory, link or panel concerned, and a running solve shows "Solving <factory> (k of n)".

## P7 World: factories, groups and links

### P7.1 Factories and groups

A world holds factories, groups and links. A group is a folder that can nest; it has no effect on solving and shows as one node in the world view. A group's ledger, power and node use are the sum over its descendants. Links between factories in the same group are internal and are hidden when the group is collapsed.

### P7.2 Links

| Mode               | Effect on the consumer                                                                        | Effect on the producer     |
| ------------------ | --------------------------------------------------------------------------------------------- | -------------------------- |
| `fixed` (rate _q_) | `importCap_i += q`                                                                            | `demand_i += q`            |
| `pull`             | `importCap_i = ∞` from this link. The resolved rate _q_ is the consumer's actual `s_i` share. | `demand_i += q` (resolved) |

**Links add demand.** A link's rate counts as demand on its producer, so a producer's surplus is what nobody asked for. A fixed link ships its rate whatever the consumer uses; what it doesn't use is the consumer's surplus. The one draw on surplus is a parent's on its sub-factories (§P7.3).

**Sharing.** A consumer's import of an item is split over its sources: fixed links first (by id, each up to its rate), then held pull links, then the other pull links in equal shares; unassigned imports supply the rest. A pull link's resolved rate is its share.

**Split targets and held builds.** A target has two rates: **For links** and **Kept**. Links draw only on For links, so a producer makes `max(For links, Σ q) + Kept` of the item; Kept is never exported, and For links that no link takes is **spare** (surplus on the source). A built factory under **Hold** (the default world setting) caps its pull links at its built For links rate, less its fixed links, shared by request; the excess is a short link and a world **shortfall**. Under **Grow** it adapts as any producer does. A consumer with a held link and another pull link for the item draws on the held one first. `WorldResult.shortfalls` lists one row per held factory and item, with its consumers, the factories downstream that feel it and the held ones upstream. "Scale up" lets the factory and its held upstream grow (`built.grow`) until it is marked again; "Add site" adds a factory with a pull link to each consumer.

**Fixed links on a held build.** A held factory's links of a part may take at most its cap: the build's outputs less Kept, or, when the built recipes make more of the part than that, all they leave over. Fixed links come first and share the cap by rate; pull links share what is left. The consumer still plans on the link's full rate, so its build check reports the missing input. In the app, saving a link that takes a held factory past its cap asks first: proceed and scale up in one undo step, or cancel.

### P7.3 Nested factories

A factory can sit inside another: `Factory.parentId` names its parent, to any depth and never in a cycle. Groups stay plain folders beside it. A sub-factory is still solved on its own; nesting only adds wiring, ordering and totals.

- **Wiring.** Nesting a factory adds a pull link from it to its parent for each of its target items, marked `nested`; so does a new target item later. The links are ordinary links: editing one makes it the user's, and un-nesting removes only those still marked. What a sub-factory sends its parent counts toward its own target of that item, so it makes the larger of the two, not their sum.
- **Surplus.** A parent may also draw on its sub-factories' surplus with no link: each sub-factory's leftover items (power aside) are extra import caps for the parent, drawn after fixed links and before pull links. A draw shows as a link result with mode `surplus` and id `surplus:<child>:<item>`. A parent comes after its sub-factories in the solve order, and their pull links put it first, so a family is a cycle the §T5.2 sweep settles.
- **Totals.** A parent's result carries its sub-factories, its totals with everything below it ("with sub-factories"), and the worst build state among the marked factories in its subtree.
- **Views.** The view path holds the chain of parents, so Esc and the breadcrumb step back one level at a time. A parent's flowchart draws each sub-factory as one box, with what it sends and takes as lines to the parent's recipes; double-click opens it. The world canvas draws a parent with sub-factories as a frame around them, or, collapsed, as one node with only the flows crossing its subtree.

### P7.4 Solve order

Factories are solved one at a time, consumers first, so pull demand reaches the producers. A pull cycle is settled by solving its members in turn; one that doesn't settle is reported (§P6). A factory that can't be planned shows its diagnostic and delivers nothing: its outgoing links are short by their full rate, its targets leave the ledger, and its consumers are solved as if the links delivered. After an edit, only that factory and what pulls from it are solved again. §T5.2 has the algorithm.

## P8 Nodes, power and world panels

### P8.1 Shared node pool

- The node pool is the map-wide count of nodes for each (resource, purity), and of fracking sites. It comes from `data/nodes.csv` and can be edited per world.
- Every factory may use up to the whole pool. The world ledger adds up use across factories and **flags over-allocation** for each node class. A flag, rather than a limit, keeps results deterministic and independent of order. Enforcing the map's count across factories would need a joint solve (§P1.3).

### P8.2 World panels

| View                                      | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Item ledger** (save-wide and per group) | For each item: produced, consumed, imported, exported, **surplus or available supply**, **unmet demand** (unassigned imports plus short links), and overproduction (surplus that no link takes)                                                                                                                                                                                                                                                                                                                  |
| **Factory table**                         | Status (ok, infeasible, short), targets met, imports and exports, power draw and generation, nodes used, machine count                                                                                                                                                                                                                                                                                                                                                                                           |
| **Link table**                            | Item, rate requested vs delivered, mode, transport. Belt or pipe count = `ceil(rate / capacity)`, using belt capacities from the dataset (60…1200/min) and 300 or 600 m³/min for pipes. Transport is hidden behind `SHOW_TRANSPORT`; train, truck and drone are labels only.                                                                                                                                                                                                                                     |
| **Power**                                 | Consumption and generation per factory and group, plus the save total. Net balance on the single grid. "Size power plant" sets a power factory's `MW` target to the current deficit.                                                                                                                                                                                                                                                                                                                             |
| **Nodes**                                 | Map pool vs usage per (resource, purity), by factory, with over-allocation highlighted                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Outer graph**                           | Factories and groups as nodes, with badges for status, power and nodes. Edges are links, grouped per factory pair and labeled by item and rate. Each card has one port per part it takes or ships; unmet imports are red input ports; outputs run in bands, parts for links, then byproducts, then Kept-only targets, folding into a "…" port past 8 (§P13.4). **Item trace:** pick an item to highlight every factory and link that touches it. A collapsed group shows only the flows that cross its boundary. |

The whole save is one power grid.

## P9 Manual factories and build marks

### P9.1 Manual factories

A factory in manual mode is not solved. Its plan is a list of recipe groups with fractional machine counts, frozen from the last solved plan and edited by hand (the frozen list plus an ordered edit list, which is also the undo history). World resolution computes it by arithmetic, in the factory's usual place in the solve order:

- Flows are count × per-machine rate. Heaters burn fuel and emit exhaust for ⌈count⌉ heaters; the boiler pair runs at the count.
- An item the plan consumes more of than it makes is imported. What its import caps (unassigned imports and incoming links, a pull link uncapped) do not cover is **missing**: drawn as Missing nodes, counted as unmet demand in the ledger, and reported as a `manual-short` warning.
- An item it makes more of than it consumes goes to its Kept targets first, then its outgoing links in id order, each up to what it asks, then its For links targets; the rest is surplus. A link that gets less than it asks is short, so its consumer is short (§P7.2 as for a failed producer).
- Power, node use and extraction follow the same arithmetic. Node use is fractional.

The result has the shape of a solve result, so ledgers, the flowchart and the tables need nothing new, but it is labelled "manual, not solver-checked": the solver's result checks (§T8) apply to solves only. Linked import costs treat a manual producer as having no marginal cost, so its consumers fall back to standalone costing.

### P9.2 Build marks ("Matches in-game build")

A factory can be marked as built: "Mark as built" stores a snapshot of its current plan in `Factory.built`. The snapshot holds the plan as recipe groups with fractional machine counts (the same entries manual mode freezes), the boundary flows at that moment (what it imported and what it delivered to targets and links), the data hash, the time it was marked, and fingerprints of the factory's own settings, the world defaults and its link boundary. Marking again replaces the snapshot; "Mark every factory as built" marks each factory that has a plan. Marking never changes the factory's mode.

Every world resolution checks each marked factory against its snapshot once the world is resolved, by arithmetic only:

- **Can it still run as built?** The built entries are run through the manual-mode arithmetic (§P9.1) under today's request: today's targets and link demand, today's unassigned import caps, a fixed link capped at what it delivers, and a pull link uncapped unless its producer failed, is manual or is held (then capped at what it delivers). A pull producer that is not held adapts to what it is asked, so its own flags, not its consumers', report whether it can.
- **Does today's plan match the build?** Today's recipe groups are compared with the built ones, as whole buildings when the factory plans whole machines and as fractional counts otherwise, within 1e-6 relative.

Each finding is one flag, worst first:

| Flag                  | Severity | Meaning                                                                                                    |
| --------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `inputs-short`        | error    | Can't get enough inputs: the built plan needs more of these items than its links and imports supply        |
| `needs-expansion`     | error    | The built plan makes less than its targets and links now ask for, per item                                 |
| `over-resource-limit` | error    | The built plan extracts more of a raw resource than the factory's limit now allows                         |
| `recipe-gone`         | error    | A built recipe is no longer in the game data                                                               |
| `plan-changed`        | warning  | Today's plan adds recipe groups or more machines than were built (needs rework), per recipe: built and now |
| `can-reduce`          | info     | Today's plan needs fewer machines, or drops recipe groups, and adds nothing                                |
| `data-changed`        | info     | The game data changed since the mark; recipe rates may have moved                                          |

A factory's build state is the worst severity: **matches** (no flags), **note** (info only), **differs** (a warning) or **can't run** (an error). Causes come from the fingerprints and data hash: the factory's own settings, the world defaults, its links, or the game data. A factory with a differing or broken build gets a `build-drift` world diagnostic. "Restore build" switches the factory to manual mode with the built entries as its frozen plan; "Re-mark as built" takes a new snapshot; "Clear mark" removes it.

## P10 Saves, sharing and versions

- **Saves.** Local storage holds an autosave written on every edit, one backup and up to 10 named slots. Opening anything else (a link, a file, a slot, a new world) keeps the replaced world as the backup, so Undo or "Restore previous world" brings it back.
- **New world** starts from the current settings, an empty world or the sample, after an optional save. `meta.name` shows in the top bar and names saves.
- **Data changes.** A save carries its `dataHash` (§T2.4). When the world's own mod version now builds to another hash, the app says so once and still loads.
- **Share links** are `#z=` plus the compact World JSON through the browser's `deflate-raw`, in base64url, offered under 8 KB; above that the file export is the way. Older `#w=` links (lz-string) still open, here and in the CLIs. The link leaves the address bar once loaded.
- **Sharing one factory** makes a one-factory world with the same defaults and node pool. An incoming fixed link becomes import cap, a pull link an uncapped import, an outgoing link a target.
- **Copies.** There is no server: a world moves by link or file. `meta.worldId` marks copies of one world and `meta.savedAt` each edit. Opening a copy of the open world asks: Replace, Keep both or Cancel, with both times shown. Clocks may be wrong, so the user decides.
- **Mod version.** The SF+ picker switches a world in one undo step and every factory re-solves. What names a recipe the new version lacks (toggles, tweaks, manual groups, area moves) is dropped and listed. A manual factory keeps its counts, with a note naming the recipes that changed; build marks stay and their flags report the change. New worlds start on the newest version. A world naming a version this build lacks opens on the newest, with a note.

## P11 Satisfactory Modeler files

Satisfactory Modeler saves (`.sfmd`) are read and written by `@sps/world`; the solver worker runs both, since an import sizes the save with the LP and an export lays out flowcharts.

- **Sizing.** Most nodes in a real Modeler save have no `Max`: Modeler sizes them from the flow. The import sizes them too, with one LP over the whole save (`sizeNetwork` in `@sps/solver`). Recipe nodes are machines, capped by their `Max`; a Dimensional Depot with a `Max` takes `Max` × its capacity; splitters, mergers and Outpost ports carry items through; resource nodes and unconnected inputs supply freely; sinks take anything. Three passes: capped machines as close to their cap as the wiring allows, then the least overflow on connected outputs (so a capped source's output is carried downstream), then the fewest uncapped machines. A node the passes leave at zero is listed in the report.
- **Import.** One factory per Outpost, nested as the Outposts are; a lone top-level Outpost with no nodes or ports of its own, a wrapper such as the export's "World", is unwrapped, and nodes outside every Outpost get a factory of their own. Each factory is in manual mode with its recipe nodes as the frozen plan (several nodes of one recipe add up), and is marked as built once the imported world resolves. Items made in one factory and used in another, traced through logistics and ports, become pull links. A factory's targets are its net outputs less what the sized flows send to other factories (manual plans serve targets before links); what it takes that no link brings becomes an uncapped unassigned import. Modular Miner rows, disposal stacks, unknown names and Modeler-only settings are listed in the report, and logistics nodes are counted there.
- **Export.** One factory is one Outpost; the world is one "World" Outpost holding an Outpost per factory, nested by parent and wired along the links, through the Outposts' ports when two factories sit in different Outposts. Each recipe group is a node named by its recipe, at its spot in our flowchart layout, with an input for each flowchart line; byproducts leave through output ports. Every recipe node carries our recipe and exact count in an extra `Sps` field, which the import reads back. The file is set to Modeler's Manual calculator, which solves one linear system: at each junction (belts, Splurgers and Outpost ports joining makers and takers of an item) what is made equals what is taken, and each `Max` fixes a count. So a `Max` goes only on the smallest set of nodes that fixes every other count; a junction where several makers feed several takers meets at a Splurger, and a junction our plan leaves unbalanced (a manual plan) gets an Outpost port for the difference. Our own extractors (the miner model's routes) are written as Modeler's miner of the resource, counted in parts per minute; a fluid they take leaves through an output port, and a processed route's products come in through an input port.

## P12 Screens

Everything a person sets about their plans is in the `World`. How the app looks to them (theme, open panels, table or graph, pan and zoom) is a preference of their browser.

### P12.1 Screens and navigation

- **Two screens.** The world canvas is home; a factory opens to its own view. The view is a path of factory ids from the outermost in, so a sub-factory opens inside its parent.
- **Esc** steps back one thing at a time: out of a text field, then the last opened layer (a pop-up, a selection, a drawer), then one level up the path. A menu or dialog that handles Esc itself keeps it.
- **Top bar.** The breadcrumb (its last crumb switches factory), undo and redo, quick search (Ctrl+K), the SF+ version picker, the File menu and the theme switch. It keeps one line above 720 px.
- **Undo** covers every edit of the `World`: up to 100 steps, edits within 600 ms merged (Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z, outside text fields).
- **Shortcuts** work outside text fields and dialogs: F fits the flowchart, M switches Solver and Manual, / goes to the recipe filter. Buttons name their key.
- **Simple mode** is a second page, `simple/index.html`, showing the same `FactoryView` for a world kept to one factory, with saves of its own (`sps:simple:`).

### P12.2 Factory view

Results come first, with the settings in a sidebar beside them. Under 1100 px the sidebar is a drawer over the plan.

**Toolbar and headline.** One row holds the Solver/Manual switch, the Build, Sub-factories and Tweaks buttons, and a Both/Graph/Table switch. Each button's panel starts open only while it is in use (marked, nested, tweaked) and then stays as the user left it. The headline numbers are one line; the objective value is a tooltip on the status.

**Sidebar.** Targets, Recipes, Imports, Resource limits, and "Objectives and options", each a folding card that remembers its state; the last one's header names the objective order. A value from the world's defaults has a "world default" badge, and an override a ↺ reset. An Advanced block holds tolerance, the miner fluid settings, component grouping and whole machines, with a dot when something in it was changed.

- _Targets_ have For links and Kept rates (§P7.2) under one row of headings. The picker lists the items that standard recipes can make from raw resources at the max tier; a line says how many it leaves out, and naming one of those says which tier it needs. Alternates don't count, since they are off by default. An offered item can still fail to plan, and the plan then says why.
- _Max tier_ offers T1 to T10 and No limit; "T6" stores the highest dataset tier of major 6.

**Plan stats and tables.** In order: Targets, Raw resources, Missing inputs, Imports, Surplus and byproducts, Nodes, Power, then the Recipes, Items and Machines tabs. Long or secondary sections start folded, with their row count; picking one of their rows in the flowchart opens them. `pnpm solve` prints the same sections, from the same `summarizePlan`.

- _Recipes_ are in production order (`productionOrder` in graph): a recipe's depth is the longest chain of plan recipes feeding it, and loops break at their weakest line. A chip shows only the alternates.
- _Machines_ lists each building to place with its cost, and folded below it the materials to build. A factory marked as built also gets To expand, per recipe group.
- "Stats for" picks what the stats sum over: the open factory with its sub-factories (the default), it alone, the selected box with or without what is below it, or the whole world. A link with both ends inside nets out. The Recipes and Items tabs and the flowchart stay the open factory's.

**Suggested imports.** For each part one box makes and another uses, the plan's graph gives what only that part needs. A part is suggested when that is at least 20% of the plan's boxes, or 2 raw resources nothing else extracts; the top 3 show. Opening the list re-solves the factory with each imported, for the exact recipes, machines and resources saved.

### P12.3 World view

**Canvas and Add factory.** Add factory is docked above the canvas. A world with no targets or links shows a start card: open the sample, or import a file. One status chip sums up the world, failures and a power deficit first; a factory with no targets, links or machines is `empty`.

**Panels.** The tab row under the canvas holds the ledger, factories, links, Shortfalls, Spare, power, nodes and groups; it starts collapsed. The Factories table is read-only, with Open and a menu (name, group, parent, delete) per row. "Mark every factory as built" is in the ⋯ menu.

- _Shortfalls_ (§P7.2) offers Scale up and Add site, or for a fixed link "Lower link to N/min", each with a preview that re-solves the world.
- _Spare_ lists every part, 0.01/min or more, that no link takes: an untaken For links rate, or a byproduct's surplus. "Link…" opens the link editor on it.

**Link editor.** The part comes from what the source makes, with what is available beside it, or from "Other…" over every part. Dragging from or to a port fills it in. A new link of a part with some to spare starts fixed at that amount, rounded down to 0.01/min; otherwise it starts as pull. A link that would outgrow a held build asks first (§P7.2).

**Miner support.** When factories get miner fluid supplied from outside, one click makes (or reuses, by name) a "Miner support" factory with a pull link to each, per fluid.

### P12.4 Numbers, icons, accessibility and errors

- **Numbers.** Counts and rates round up, away from zero, to 4 decimals with thousands commas; tables add the exact mixed number when 4 decimals can't show it. The plan's stats, headline and flowchart are quieter: 1 to 2 decimals, "<0.01" for dust, the exact value on hover. "Precise numbers" brings 4 decimals back everywhere, and the CLIs always use them.
- **Icons** are Satisfactory Modeler's, under the terms in §T9.2. A part without one shows its initial.
- **Accessibility.** The main views are axe-clean against WCAG 2.1 A/AA in light and dark, with everything reachable by keyboard. Every e2e test fails on a console error.
- **Errors** are caught per area (app, view, canvas, flowchart), with Try again and an export of the world. A crashed solver worker fails its pending solves with a message.
- **Build stamp.** The foot of the File menu shows the commit and build date.

### P12.5 What must be visible

On a laptop window (1366×768) the first screen shows each view's own controls; `visibility.spec` checks these and a weekly sweep looks for more.

- The world canvas ends inside the window with the tab row below it (320 to 560 px tall); a panel opened by a tab, key or diagnostic scrolls into view. While a layout runs, its note holds the canvas's height.
- The flowchart is at least 360 px or half the window, and its zoom, fit and fullscreen buttons show on open. A pop-up stays inside the window. Picking a node marks its table row without scrolling the page; picking a row centres its node.
- The page never scrolls sideways: under 1180 px the world tables scroll inside their panel, and under 720 px the plan tables do. Elsewhere table headings stick below the top bar.
- Anything scrolled into view stops below the top bar. With reduced motion nothing animates.

## P13 Flowchart and world canvas

### P13.1 From a plan to a graph

The solve gives totals per item, not who feeds whom. Each item's makers (recipes in node order, then its import) fill its takers (recipes, then target and byproduct) in turn, so every node conserves and an item has at most makers + takers − 1 lines. It is a drawing choice, not a routing plan. Rates are the plan's own per-recipe flows, so a heater's fuel follows whole heaters. Two things are drawn, not solved: an item's supply goes first to takers in its own or a later area, so byproduct water isn't drawn looping back; and a box that makes a fluid from nothing but power (a water extractor) is drawn once in each area it feeds, with that area's share, the pieces acting as one box.

### P13.2 Nodes and lines

- **Nodes.** Each is a hexagon with vertices left and right, a solid fill in its kind's colour and white text: recipes orange, raw resources slate, imports blue, targets green, byproducts brown, missing inputs red, sub-factories teal, collapsed areas grey-blue. A raw input that feeds several stages carries an "N stages" badge.
- **Ports.** Inputs meet the left side and outputs leave the right, evenly spread, the main product (the recipe's first output) in the middle.
- **Lines** run at right angles and are coloured by form: solid, fluid or gas. The gases are a list in `forms.ts`, since the dataset doesn't mark them. Weight is the rate on a log scale, 1.5 to 5 px. Byproduct lines are lighter and behind. Each has one label, icon and rate, centred on it.
- **Hover and click.** Hovering dims all but a node, its lines and their other ends. A click opens a pop-up with exact values and the tweak actions, until a click elsewhere, Esc or another selection.

### P13.3 Areas

A plan of 15 or more boxes is drawn in framed areas, each with its name, machines, MW and the number of parts crossing its border, unless the factory turns grouping off. Each area is laid out on its own; the root then places them as blocks from left to right in production order, never wrapping, so a chart grows wider and scrolls. Areas come from the plan by default, or from part type (below).

1. **Ore band.** Mined solids, and the boxes they feed while these make `raw` items, up to the step that makes an ingot or billet; and every box that makes or uses a `Molten …` item. Up to 15 boxes it is one area. Bigger, it splits into lanes per metal when under 10% of its flow moves between lanes, else into Extraction and Smelting.
2. **Product lines.** Each other box goes with the product its main output ends up in; one that sends under 75% to a single line goes in Shared Parts, as do lines under 4 boxes. The final assembly is its own area.
3. **Pinch points.** With fewer than two lines, and inside a section over 15 boxes, the plan's post-dominator tree gives groups of 4 to 15 boxes that send out few parts. An area is named after what it sends out.

Targets go with the recipes that make them, imports and missing inputs with their largest taker, byproducts with their largest maker. `Factory.areas` keeps the factory's choices: grouping off, `by` part type, names and moved boxes. A name or move sticks while the plan keeps that area.

**Collapsing.** A collapsed area is one box with what crosses its border, laid out as a block of its own. A plan of more than 40 recipes opens with every area of 10 or more boxes collapsed, except the one with the targets. What is open then stays as the user leaves it until the plan's boxes or grouping change; it isn't saved.

**Areas by part type.** `data/areas.json` lists the areas in production order (Ore Processing to Final Assembly) and the parts each holds. Every solid and fluid item gets an area by the first rule that applies:

1. it is listed by name;
2. it is a raw resource or one step from raw: the `raw` area (a miner's direct output counts as one step);
3. its raw resources, Water and Air aside, are exactly an area's `signature` (Steelworks is iron and coal ore);
4. the area whose listed parts need the most of the same raw resources (Jaccard), the first on a tie;
5. the `fallback` area.

An item's raw resources are those of its simplest route: base recipes, fewest raw resources, then fewest steps, then recipe id. The `targets` area (Final Assembly) is applied when a plan is drawn. Unknown or repeated parts and a missing or doubled rule area fail the build, and `report.md` lists each item's area and why. Areas only place things on the drawing, so they are not part of `dataHash`.

### P13.4 World canvas

- **Groups and nests.** An open group, or a parent with sub-factories, is a frame around its members; collapsed, it is one node with its descendants' links and only what crosses its border.
- **Cards.** A card has one port per part, inputs left and outputs right. An unmet import is a red port. Outputs run in bands: parts for links, then byproducts, then Kept-only targets. Past 8 the rest fold into "…", Kept-only first; a linked port always shows.
- **Lines.** All links between two cards are one trunk with its parts and rates at the middle, fanning out to each port. ELK runs once to find the port order with the fewest crossings, then with the ports fixed.
- **Opening view.** A new layout is fitted to ELK's own bounds, never past 100% and never below 75%, where card text is 9 px; a bigger world opens at its top-left and Fit shows it all.
- A click on a card selects it and shows the raw resources it extracts. Item trace marks every factory, link and group that touches an item.

## P14 BagelSolve: purpose and scope

BagelSolve, the Satisfactory Modeler add-on, brings the planning rules of §P2 to §P6 into Satisfactory Modeler 1.8.0 on Windows. It ships as a GitHub release: a zip with an install script (drop the Modeler folder on it) and a short readme with manual install and basic use. The release holds none of Modeler's files; the installer makes each SF+ version's recipe file from the user's own Modeler copy (A123). It adds three buttons under the output-port column of the open outpost: Optimal Solve (§P15), with a small gear beside it, Add batch of parts and Clean up layout (§P16). Alt+S, Alt+O, Alt+B and Alt+L press the solve button, the gear, Add batch and Clean up; Modeler itself binds no Alt keys. In every add-on pop-up, Enter presses its main button (Apply, Add, Close) unless the cursor is in a text box, and Esc closes it (Charles, 2026-12-30).

- **Only the open outpost changes.** Nested outposts are never edited, though a plan may link to their existing outputs. Chains end at raw resources, left as open inputs: the add-on never adds miners or extractors. Counts are fractional.
- **Every change is one undoable step**, made through Modeler's own import, which also writes a backup. Afterwards the add-on reads Modeler's own numbers back, and it undoes the change if anything that should have stayed the same has moved. A plan from Optimal Solve that passes this check is placed with no message after it; one that fails says what moved (A122).
- **Recipe data.** The add-on gives Modeler the corrected recipes of one SF+ version (§P2.5), 2026.4.842 by default, with 2026.4.651 and 2026.4.858 to pick in the pop-up. Modeler reads recipes when it starts, so a switch needs a restart. Parts keep the dataset's names, so existing saves still load.
- **Window position.** When Modeler's window opens with less than half of it on the screens connected now, which happens when settings.json comes from a PC with another monitor layout, the add-on moves it to the middle of the main screen, shrunk to fit. A window at least half on screen stays put. Modeler then saves the new position as usual (A121).
- **Settings.** Plans use the web app's defaults (§P5). Heaters are left out, because Modeler's heater recipes burn fuel into Energized Slug Slime where ours make Steam.

## P15 Optimal Solve

The gear opens one window (Charles, 2026-12-30). On the left it sums up what the open outpost needs, has spare and can import, then holds the settings. On the right is the table of plans; clicking a row shows that plan's details below it: headline numbers (new machines, your machines changed, inputs filled, Splurgers and Sinks, power) and short lists of name and value. One button applies the picked plan. Any change to a setting, or to a port-shortfall answer, solves again with the window open. The person sets the Max tier, which alternate recipes the solve may use (off by default), whether existing machines **may change** (the default; the outpost's outputs stay the same) or **keep as they are**, and whether **provided inputs** come first (more through the input ports and spare outputs, from the start) or the **optimal chain** does (provided inputs only for parts the plan can't make itself).

- **Plans offered.** Optimal (scarcity), Balanced (scarcity, then power within 5%), Least power, Fewest machines, Fewest raws, Fewest kinds of raw, With all alternates, and an extra plan that mines none of the raws the person picks. The window starts on the plan last applied.
- **Input ports.** A port brings up to what it brings today. A port nothing feeds may take more without asking. When a plan wants more from a fed port, the window shows a Port shortfall box with, per part, where the rest comes from: a **new input port** (the default, used until changed), **made here from raws**, or **through the existing port**. Answers are kept for next time: a changed one at once, the defaults on Apply.
- **Writing a plan.** Each new recipe group is one machine node, and existing machines get their planned counts. Makers are linked to takers directly when one side has one member, and through a Splurger otherwise. What a plan leaves over of a part that is also used goes to an AWESOME Sink. A Max goes only where Modeler's Manual calculator needs one to fix the counts, and a machine that had a Max keeps one at its new count. Counts are exact, so nothing Modeler derives drifts by rounding.
- **Layout.** New machines go in one block beside the existing ones ("Add beside yours"), or the whole outpost is laid out again ("Redo the whole outpost"), as in §P16.
- **One-click solve** (Charles, 2026-12-30). The button solves with the settings last used and applies the plan last applied (by its name, such as Balanced), with no pop-up. It stops only where the window would ask: for a port shortfall, which it asks in a small pop-up and then applies; and when the plan can't be made or there is nothing to change, which it says, with a way to all the settings. A re-plan for ports that can't grow also applies straight away. Before the first Apply, and from the gear, the window opens. The settings and the plan are kept across restarts.

## P16 Add batch of parts and Clean up layout

**Add batch of parts** adds one full machine for each part ticked in its pop-up, then cleans up the layout. It adds no other nodes and no links. The pop-up shows every part in a tree of tier, group and part, with a tick at each level: ticking a tier or group ticks the parts it shows, a dash means some are ticked, and Select all, Clear selections and a search box sit above the tree. Parts from several tiers can go in one batch. The tiers and groups are Charles's list (2026-12-29, `batch-groups.json`). Each part is listed once, in the first tier a recipe that makes it as its main output can really be made in: the latest of that recipe's tier (its research, §P2.3), its machine's unlock and the first tier of every input it can't avoid, followed down the chain, with raws counted once they can be mined. The add-on picks the recipe, so a later recipe for the same part (Flint Glass for Glass) adds no second entry. Every part a recipe makes as its main output is listed, or is in the list's `leftOut` with why (slug eggs, Space Elevator phases, water and gases from unpacking, ores the Converter makes from other ores, Mercer Sphere; Charles, 2026-12-31), and a test fails otherwise. Each part's recipe is the one whose chain uses the fewest scarcity-weighted raws to make 1/min of it, with every recipe upstream limited to its tier, and with Alternate recipes on the alternates unlocked by then. Ties go to the basic recipe, then the earlier tier, then the name. A part whose chain still needs something nothing makes by its tier is scored with what it lacks brought in from outside, or with the fluid left over, and flagged with what it needs. Parts that are a liquid or a gas, intermediates (crushed ores, molten metals, seeds and a few more) and recipes that run in the Packager are hidden unless their Include option is on, and the tree says how many each tier and group hides. A part whose best recipe runs in the Packager then gets its best other recipe. Parts the open outpost already makes are marked "already here" and can still be ticked. The cursor starts in the search box, and Enter there ticks the part that best matches (the same name, else the first that starts with it, else the first shown) and empties the box for the next one; Add still adds them all. The ticks and options are kept for next time.

**Clean up layout** lays the open outpost out again and changes no counts. Machines take inputs on the left and give outputs on the right, with the outpost's ports at the sides. Each line between neighbouring columns gets its own lane, and the same outpost always gets the same layout. A Splurger without a Max that only passes one belt on, or splits one belt, is removed, and one Splurger is added where several machines each feed the same several machines, when that draws fewer lines. Each part that machines with links leave unused on an open output goes through one Splurger of its own, even from a single machine, and those Splurgers sit together in the last column, beside the output ports (Charles, 2026-12-30); machines with no links, such as a new batch, keep their outputs as they are. Priority Splitters, Splurgers with a Max or an open side, and a Splurger between an input port and an output port are never touched.

---

# Part T — Technical

## T1 Components

Supports every P section.

- `packages/data`: the build pipeline (`pnpm build:data`). For each SF+ mod version in `mod-versions/` it reads that version's `game_data.json` (read-only) with its corrections, plus the shared fixes in `data/overrides.json`, `data/miner-model.json` and `data/nodes.csv`, parses every amount as an exact rational, and writes `data/generated/<version>/model.json` (items, machines with build costs, recipes, nodes, belts) and `report.md`. Validation errors fail the build. Any model change but an area moves that version's `dataHash`, so saved worlds on it warn once.
- `packages/solver`: one factory's LP/MILP (§T4), reached through `LpBackend` (HiGHS). `createSolver(model, backend)` holds the per-model indexes and the import-cost cache. It runs the objective stack lexicographically, prunes slivers, checks every result (balance, signs, node budget) and turns each HiGHS status into a diagnostic (§T4.5). `summarizePlan` builds the plan tables and the bill of buildings and materials, shared by the web app and `pnpm solve`.
- `packages/world`: the `World` document and its solve (§T5). Each world names its mod version. Fixed and pull links, consumers first, the shared node pool, ledgers, groups, nested and manual factories, build marks and Modeler import.
- `packages/graph`: the factory flowchart (hexagon nodes, areas) and the world graph, laid out with ELK. Layout quality is pinned by `fixtures/layout/scores.json`.
- `apps/web`: BagelPlan, the web app, in React and Zustand. The store holds the `World`, which is also the save and share format (share links are deflate-raw; copies of one world are recognised by `meta.worldId`); solving runs in a Web Worker, one per mod version, that loads only that version's model. The world canvas is home; a factory opens to its flowchart and plan tables (Recipes, Items, Machines); the stats scope sums any set of factories. E2E tests are in `apps/web/e2e/`.
- `apps/modeler-addon`: BagelSolve, the Satisfactory Modeler add-on (§T11).
- `tooling`: the CLIs (`pnpm solve`, `pnpm world`, `pnpm layout-score`), the maintenance scripts (`pnpm mod-update`, `pnpm batch-sweep`, `pnpm docs-lint`, `pnpm check-live`) and the golden, all-parts and lint-boundary tests.

```
packages/
  data/     `@sps/data`: canonical model types (browser-safe);
            `@sps/data/build`: build pipeline raw → model + report (Node-only)
  solver/   pure TS. Factory layer: model builder, objectives, lexicographic driver,
            diagnostics, post-processing. Depends on model types + LpBackend only.
  world/    pure TS. World layer: domain model, link resolution (SCC, fixed point),
            node-pool accounting, ledgers, group aggregation, caching keys.
            Depends on solver's public API only, through an injected `solveFactory` function.
  graph/    pure TS: factory result → flowchart; world → outer graph; ELK layout wrapper
apps/
  web/      React UI (world view and factory view), Zustand store, persistence, workers
```

| Package  | Public API (sketch)                                                                                                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data`   | `buildModel(inputs) → { model?, issues, details }`, `renderReport(result)` (from `@sps/data/build`)                                                       |
| `solver` | `createSolver(model, backend).solve(request) → SolveResult`, `solve(model, request, backend)` for one-offs                                                |
| `world`  | `resolveWorld(world, model, solveFactory, cache) → WorldResult` (per-factory results, resolved links, ledgers, power, node usage, diagnostics)            |
| `graph`  | `factoryGraph(result, labels)`, `layoutFactoryGraph(graph, engine)`; `worldGraph(worldResult, {collapsed, traceItem})`, `layoutWorldGraph(graph, engine)` |

Dependency rule: `data ← solver ← world ← web`, and `graph` depends on the `solver`/`world` result types only. `solver` and `world` never import from `web`. ESLint enforces this.

**Code layout.** The factory solver is split by stage under `packages/solver/src/factory/`: `rows`, `stages`, `costs`, `prunes`, `checks` and `constants`, with `solve.ts` as the entry. The CLIs (`pnpm world`, `pnpm solve`) read a world file, `-` for stdin or a share link, and `--summary` prints a compact result; `pnpm cli:bundle` builds a standalone `dist-cli/sps.mjs`. §P12 covers the web app.

## T2 Data pipeline

Supports §P2, §P3 and §P13.3.

### T2.1 Inputs

| File                                                               | Role                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mod-versions/<version>/game_data.json` (+ `data.schema.json`)     | One full, read-only dataset per SF+ mod version. 2026.3.489: 428 parts (51 fluids), 1146 recipes (128 alternates), 111 machines, 16 MultiMachines. 2026.4.651, 2026.4.842 and 2026.4.858: 1147 recipes                                                                                                                                                                    |
| `mod-versions/<version>/corrections.json`, `in-game-checks.json`   | What that dataset gets wrong for its version, each with a reason, and the rates read in the game on it. Both optional                                                                                                                                                                                                                                                     |
| `Nodecount Sat Plus.xlsx` → converted once to **`data/nodes.csv`** | Node counts by resource: fracking sites, impure, normal, pure. Gains an optional `site_rate_m3_min` override column. This is the **map-wide node pool** for the world layer.                                                                                                                                                                                              |
| `data/miner-model.json`                                            | Parameters for the miner rate model (§T3)                                                                                                                                                                                                                                                                                                                                 |
| `data/overrides.json`                                              | Exclusions, ore↔node mapping, per-recipe fixes, overclock policy                                                                                                                                                                                                                                                                                                          |
| `data/areas.json`                                                  | The flowchart's areas and the parts in each (§P13.3)                                                                                                                                                                                                                                                                                                                      |
| `data/alternate-unlocks.json`                                      | How each alternate recipe is unlocked (§P2.3)                                                                                                                                                                                                                                                                                                                             |
| `data/building-unlocks.json`                                       | The MAM research that unlocks a building or a recipe, each research's costs and the research before it, the MAM's tier, the slug breeding machines, and a building whose whole dataset tier is wrong (§P2.3). Read from the 2026.4.858 mod files (`tooling/mod-extract/research.py` writes the research and recipes); every version's dataset has the same building tiers |
| `data/scarcity-usage.json`                                         | Likely-usage factor per node resource for O2, each with its reason                                                                                                                                                                                                                                                                                                        |

### T2.2 Raw conventions

| Raw                                                                                                                                              | Canonical                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Amount` is a string: `"3"`, `"7.5"`, `"1/3"`, or `"1 1/3"` (a mixed number)                                                                     | Exact rational, converted to a float once, at the end                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Amount < 0` is an input, `> 0` is an output                                                                                                     | `inputs[]` and `outputs[]`, both with positive rates                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `BatchTime` is in seconds and is also a string (`"1/2"` to `"600"`)                                                                              | `ratePerMin = amount × 60 / batchTime`                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Fluids are already in m³ (Water Extractor gives 180/min)                                                                                         | No ×1000 conversion. Validation fails above 10⁴/min.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Machine `AveragePower`: negative is draw, positive is generation                                                                                 | `powerMW`: positive is draw, negative is generation. A generator recipe also **outputs `MW` = machine generation** (the pseudo-item, §T4.1).                                                                                                                                                                                                                                                                                                                             |
| Recipe-level `MinPower`/`AveragePower` (67 variable-power recipes)                                                                               | `AveragePower` is the draw. Swapped pairs are logged.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Recipe `Machine` may name a MultiMachine group                                                                                                   | Resolved through MultiMachine defaults or the generated miner routes                                                                                                                                                                                                                                                                                                                                                                                                     |
| Two duplicate recipe names                                                                                                                       | IDs are `slug(name)`, plus `~` and a short content hash when names collide. IDs stay stable.                                                                                                                                                                                                                                                                                                                                                                             |
| Water, Crude Oil and Molten Tin are not flagged `Fluid`                                                                                          | `overrides.markAsFluid` marks them as fluids                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A Space Elevator phase recipe only consumes                                                                                                      | It outputs a virtual target item at the rate of its **largest input** (the first on a tie), so a phase at R/min makes R/min of its top part and the rest in the phase's ratio                                                                                                                                                                                                                                                                                            |
| Heater/boiler machines (Solid Biomass, Solid Fuel, Solution, Nuclear Heater; Mk.1 and Mk.2) list fuel, exhaust and the boiler pair as one recipe | Each recipe splits into a **heater side** (fuel and heater byproducts such as Flue Gas, Sour Gas or nuclear waste; marked `heater` on the flow), which always runs at 100% per whole machine, and a **boiler side** (Water→Steam or Spent→Energized Slug Slime, one `overrides.boilerPairs` entry at its ratio), which varies. Machines are classified in `overrides.heaterMachines`; an unlisted "Heater" machine, a missing pair or an off-ratio pair fails the build. |

### T2.3 Mod version folders

Each SF+ mod version is a folder in `mod-versions/`, and each world names the one it plans on. Versions sort by their numbers and the last is the newest. `pnpm mod-update <mods zip>` (`tooling/mod-extract/update.py`) reads a new version from the mod files and adds it, BagelSolve's build and tables included, and writes a report of what a person has to decide or check; `tooling/mod-extract/README.md` lists its steps. A version is retired by deleting its folder. Everything in `data/` is shared by every version, until an update changes something a shared file describes (node counts, say); that file then moves into the version folders.

- **`game_data.json`** is the version's full dataset, read-only.
- **`corrections.json`** (optional) is what that dataset gets wrong for its version: recipe amounts, sink points, and a name the version shows for a part, each with its reason. Recipes come from the mod files, but miner modules, generators and sink points are copied from the version before, so what only the patch notes say goes here. `data/overrides.json` holds what is true in every version. A correction that names nothing or changes nothing fails the build, so one that a later dataset has caught up with goes. A renamed part and the recipe named after it show the new name; ids, areas, unlocks and Modeler files keep the dataset's (`datasetName`).
- **What the dataset copies from the version before** is checked against the mod files by `tooling/mod-extract/fields.py`: building power, build costs, unlock tiers, alternates, miner rows, and Filtrator and turbine rates. `changes.md` has the counts. A difference is fixed in `corrections.json`: `machinePower` by machine; `buildCosts` by machine or by a part the dataset's cost labels, so a miner module's cost changes on every miner that has it; and `recipeTiers`. A recipe unlocks once its own milestone and its building's are both reached. Only a wrong whole tier is corrected, since Max tier picks whole tiers and the dataset numbers milestones inside a tier its own way. A recipe that research also unlocks keeps its tier, and so do the tiers Charles set in `recipeTiers`. 2026.3.489 has no mod files to check, so it stays as it was.
- **Recipes new in the mod files** are added by `tooling/mod-extract/added.py` when nothing needs a person: SF+ doesn't tag them planner-excluded, they aren't packaging (SF+ rewrites those while the game loads), their machine, parts and name fit the dataset without repeating a recipe, and a milestone (their tier) or MAM research (tier `0-0`, placed by `research.py`) unlocks them. Alternates and recipes with new parts wait for a person. `mod-versions/recipe-decisions.json` holds the standing calls (in with a tier, out, or ask), each with its reason, so a later update follows them. `changes.md` lists every such recipe and what became of it.
- **`in-game-checks.json`** (optional) is what was read in the game on that version: a rate, batch or machine, with the date. The build fails when the model disagrees.
- **`changes.md`** is what the mod files changed since the version before.

Recipe ids are name slugs, so they hold across versions, except that a colliding name's `~hash` changes with its content. §P10 says how a world switches versions.

### T2.4 Build and validation

```
game_data.json ─┐   (mod-versions/<version>/, once per version,
                │    with its corrections.json and in-game-checks.json)
nodes.csv ──────┼─► parse (rationals) ─► normalize (per-min, signs, IDs, MultiMachine, MW pseudo-item)
miner-model.json┤        ─► generate extraction routes ─► validate ─► model.json + report.md
overrides.json ─┘                                              └─ build fails on any error
```

| Validation                                                           | Severity                 |
| -------------------------------------------------------------------- | ------------------------ |
| zod schema, parts referenced but undefined, unparseable numbers      | error                    |
| `nodes.csv` resources map to parts; counts are non-negative integers | error                    |
| Machines resolve; batch time > 0; fluid magnitude check              | error                    |
| Free-lunch loop LPs (§T4.2), see below                               | error unless whitelisted |
| Generated routes differ from dataset rows at 0 boosters              | error unless whitelisted |
| A correction that names nothing or changes nothing                   | error                    |
| A rate differs from its version's in-game check                      | error                    |
| Swapped power pair, unused parts, duplicate names                    | warning                  |

Output (`data/generated/<version>/` for each mod version, git-ignored, built by `pnpm build:data` and in CI): `model.json` holds `items[]` (including `MW` and virtual targets), `machines[]` (each with its build cost), `recipes[]` (node-limited extraction recipes carry `node`; generated miner routes carry `route`), `nodes[]` (id, resource, purity, map count, NNE), `beltCapacities[]` and `meta`; `report.md` is the human-readable build report.

**Free-lunch check.** Two LPs over recipes that have inputs and draw on no node, each recipe's activity ≤ 1 and every item's net ≥ 0: (1) maximize net item output with grid power available, (2) maximize net power with machine draw counted. A positive optimum fails the build. The data package cannot depend on the solver (§T1), so the check is `findFreeLunch` in `@sps/solver` and `pnpm build:data` (`tooling/build-data.ts`) runs it after `buildModel`.

The free-lunch check also runs `max Σ outputs` with no nodes and no imports, which must be 0. Excited Photonic Matter from nothing is whitelisted.

## T3 Miner rate model

Supports §P3.

`packages/data` generates the Modular Miner routes from `data/miner-model.json`: one per ore, purity, processing and fluid, 350 at the best drill (only node classes with a count), in place of the dataset's ~420 miner rows. The build cross-checks the model at 0 boosters against every one of the 379 dataset miner rows, exactly (rational arithmetic); a mismatch fails the build unless whitelisted. Impure Sulfur Powder gangue is the one known deviation, handled by an amount override.

Lower drills come from `unlocks` in `data/miner-model.json`. A lower drill's route carries `supersededAt` (the next drill's tier) and is left out at that Max tier and above, and with no Max tier, so the LP keeps its size. The best drill's route keeps the route's id; the others add `:mk<n>` and name it as their `family`. Each miner carries its `nodeShare`.

The fluid bonuses, the Crusher malus and `fluidBasePerMin` were derived from `game_data.json`, and the formula fits all 400+ fluid-module rows. Sources are in §T9.2.

## T4 Solver

Supports §P4, §P5 and §P6.

One factory means one `SolveRequest`, and one LP/MILP. Everything in this section is per factory.

### T4.1 Sets and variables

| Symbol        | Meaning                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _R_           | Enabled recipes: dataset recipes after this factory's filters, plus generated extraction routes                                                                                             |
| _I_           | Items, plus the pseudo-item **`MW`**. Generator recipes output `MW`. Machine draw stays in the power accounting and is **not** an `MW` input, so a factory never has to power itself.       |
| _N_           | Node classes (resource, purity) and fracking sites. Capacity `cap_n` is the map's node pool (§P8.1).                                                                                        |
| `x_j ≥ 0`     | Machine count for recipe _j_. For a generated miner route, this is also its node usage.                                                                                                     |
| `s_i ≥ 0`     | **Import** of item _i_, `s_i ≤ importCap_i`. It comes from incoming links (§T5) or from an unassigned import declared in this factory.                                                      |
| `z_i ≥ 0`     | Surplus of item _i_: byproducts and free disposal. At the world level, surplus is **available supply**.                                                                                     |
| `y_r ∈ {0,1}` | Whether resource type _r_ is used. MILP objectives only.                                                                                                                                    |
| `m_j ∈ ℤ≥0`   | Whole machines. In "whole machines" mode, and **always for heater recipes**: there `x_j` is the boiler throughput in machine-equivalents and `m_j` the heaters built, which burn full fuel. |

### T4.2 Constraints

```
Item balance:     Σ_j a_ij·x_j + Σ_heaters h_ij·m_j + s_i − z_i = demand_i   ∀ i ∈ I
                  (heater-side flows h_ij of a heater recipe scale with m_j, its boiler pair with x_j)
                  demand_i = target_i + Σ outgoing link rates of i   (from the world layer, §T5.2)
Node capacity:    Σ_{j uses n} x_j ≤ cap_n                            ∀ n ∈ N
Resource limits:  Σ_{j extracts r} e_j·x_j ≤ limit_r                  ∀ r with a limit (off = 0)
Imports:          0 ≤ s_i ≤ importCap_i                               (Σ incoming link rates + unassigned import)
Unique resources: Σ_{j uses r} x_j ≤ cap_r · y_r                      (MILP objectives only)
Whole machines:   x_j ≤ m_j                                            (optional; always for heaters: boiler ≤ heaters built)
Lexicographic:    f_k(x) ≤ f_k* + tol·max(|f_k*|, ε)                  for each objective already solved
```

### T4.3 Objective stages and clean-up

- **Ties.** A 1e-9 Σx regularizer picks a stable plan when there are ties.
- **Scaling.** Each stage's objective is scaled so its largest cost coefficient is 1 before it is solved or locked, because HiGHS's tolerances are absolute and O2's costs are around 1e-5 per machine. Stage values and duals stay in natural units. A stage with integers (whole heaters) has its costs scaled up by another 1e4, but not its tie-break; the polish then takes each heater down to the fewest that keep the stage's value. In whole-machines mode every other machine count is what runs, rounded up.
- **Likely use.** `factorySolveRequest` passes the likely-use factors as `scarcityWeights`, in the app and the CLIs. A bare solver request keeps 1 / map total. `pnpm scarcity-sweep` suggests values.
- **Costing imports.** A linked import's marginal cost is the dual of the item's balance row, with the plan's heater counts fixed. A fixed link's `free` rate is a free column `importfree:i` ≤ min(`free`, `s_i`), costed at minus the import's cost and left out of its O6 rows; the world passes each consumer's fixed links' total per item as `free`. An unassigned import's plan is first solved with free imports; each import is then costed at the rate it uses (1/min if none), and the plan is solved again until the costs it was solved with match the costs at its own import rates. If that cycles, or after 4 rounds, the best plan seen is returned, re-costed at its own rates. Standalone plans are cached per rate.
- **Miner fluid supply.** A miner fluid supplied from outside is a supply column of its own, `miner-supply:<fluid>`, used by miners only, and listed in `minerSupply`.
- **Minimum branch.** Dropping every sliver is tried first (on the plan's own recipes, then on every recipe not yet dropped), then each alone in id order. Integer counts are fixed at the plan's values, so each re-solve is an LP (at most 24 per plan). The result lists the dropped recipes in `stats.pruned`.
- **Minimum flow.** The minimum-branch prune must keep a sliver an earlier stage's optimum leans on, so this step solves the whole stack again. The first stage's LP relaxation turns most costly drops away with one LP. All candidates together are tried first, then each alone (recipes by id, then surpluses, then imports). It repeats on the new plan, at most 6 attempts per plan. Recipes the plan no longer runs join `stats.pruned`.
- **Simplicity** runs between the two prunes and shares the minimum flow's 1% cap. Every drop holds the recipe at 0 and solves the whole stack again, so nothing is zeroed afterwards. The tidy step weighs a conversion generator at 0.001 of a machine. The app passes the farm cap as `FARM_CAP`. Farms get at most 4 tries; the slivers and steps then run again, holding their 1% against the farm-free plan.

### T4.4 Integer counts and polish

Every stage's plan is polished: an LP holds the stage objective at its value and minimizes Σx, so the tie-break applies at LP precision. A MILP plan is polished with its integer values fixed and 1e-10 relative room on the stage objective, and a plan whose counts fail at LP precision is solved again with a 1e-10 MIP feasibility tolerance.

### T4.5 Status handling

| Case                                     | Detection                                | Handling                                           |
| ---------------------------------------- | ---------------------------------------- | -------------------------------------------------- |
| Target unreachable                       | Backward reachability before solving     | Names the closest disabled recipes                 |
| Infeasible                               | HiGHS status                             | Elastic re-solve, reporting the minimal relaxation |
| Unbounded                                | HiGHS status (O5 with unlimited sources) | Sanity cap of 1e7/min                              |
| Numerical or lexicographic infeasibility | Status, or a residual > 1e-6             | Retry with 10× tolerance                           |
| MILP timeout                             | Time limit                               | Best solution and its gap                          |

### T4.6 Backend and performance

HiGHS compiled to WASM (`highs` npm) is the solver: an open-source LP/MILP solver with presolve, reliable status codes and an MIT licence. Its 2.6 MB WASM loads lazily in a worker.

**Performance.** One factory model is about 1.3k columns × 450 rows before pruning, and a few hundred after reverse-reachability pruning, which also lets self-sustaining breeding loops run from a starter. A lexicographic stage takes 10–100 ms. A world of 30 factories cold-solves in about 3 s, and a single edit re-solves only the dirty factories. The solver runs in a Web Worker, with a pool of up to 4 more (cores − 1) for factories that don't wait on each other (§T5.2).

The backend passes HiGHS the model as column and row arrays (`toLpArrays`), in a fixed order that a test pins, because tied plans depend on it. `createSolver(model, backend)` keeps the per-model indexes and the embodied import costs between solves. Miner fluid supply costs (§P3) depend only on the settings, not on the targets, so `Solver.supplyCosts(request)` gives them for a set of settings and a request may pass them as `supplyCosts`; a fluid not passed, such as one only a breeding loop makes, is costed as usual.

The `LpBackend` interface (`solve(model, options) → {status, x, duals, objective}`) is injected, so tests run in Node against the same code.

## T5 World document and resolution

Supports §P7 to §P11.

### T5.1 Domain model

| Entity    | Fields                                                                                                                                                                                                                                                                                                                                                                                                                           | Notes                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `World`   | `factories[]`, `groups[]`, `links[]`, `defaults` (recipe toggles, objective stack, tolerance), `nodePool` (from `nodes.csv`, editable), `meta` (`v`, `dataHash`)                                                                                                                                                                                                                                                                 | One per game save. This is the root of all state and of the share payload.             |
| `Group`   | `id`, `name`, `parentId?`, `collapsed`                                                                                                                                                                                                                                                                                                                                                                                           | Nestable folders. No solve semantics. Shown as one aggregated node in the outer graph. |
| `Factory` | `id`, `name`, `groupId?`, `request` (targets, objectives, tolerance, toggles that inherit `defaults` with per-factory overrides; recipe toggles are a per-recipe on/off map over the world's, plus a max-tier filter), `unassignedImports[]`, `resources` (per raw resource: on/off and a max rate), `priority` (unused: always 0, and nothing reads it), `notes`, `tweaks[]`, `manual?`, `built?`, `parentId?` and `collapsed?` | Leaf. Each one is solved by the factory layer.                                         |
| `Link`    | `id`, `from` (factory), `to` (factory), `item`, `mode` (`fixed` with a rate, or `pull`), `transport?` (`belt`, `pipe`, `train`, `truck`, `drone`, `unspecified`, plus a tier), `nested?`                                                                                                                                                                                                                                         | Directed and single-item. Several links between the same pair are allowed.             |

In this model, a factory's **exports** are its targets plus its surplus `z`. A link can draw from either. Its **imports** are the incoming links plus any unassigned imports.

### T5.2 Resolution algorithm

1. Build the factory dependency graph from links, and compute strongly connected components (SCCs) over the `pull` edges.
2. Solve the SCCs in **reverse topological order**, consumers first, so pull demand propagates upstream. `fixed` links impose no ordering.
3. For an SCC with more than one factory (a pull cycle), use fixed-point iteration: solve its members in turn, update the pull rates, and stop when every rate changes by less than 1e-6 relative. The limit is 25 iterations. If it doesn't converge, report the cycle and ask the user to make one of its links `fixed`.
4. Upstream infeasibility does **not** stop the world solve. The factory reports its diagnostic and delivers nothing: its outgoing links are **short** by their full rate and its targets leave the ledger. Its consumers are solved as if the links deliver.
5. **Parallel solves.** Within a pass a factory starts once the factories it waits for (its pull consumers and sub-factories) have finished, with up to `concurrency` solves at once; the web app sends them to a pool of up to 4 workers (cores − 1). Results commit in the fixed solve order and identical requests share one solve, so the output is the same at any concurrency (tested at 1 and 4).
6. **Caching.** Each factory result is memoized by `hash(modelHash, effectiveRequest, resolvedLinkRates)`; the effective request carries the node pool and the resource limits. After an edit, only that factory and its upstream pull dependents re-solve.

A parent's draw on a sub-factory's surplus shows as a link result with mode `surplus` and id `surplus:<child>:<item>`. A parent comes after its sub-factories in the solve order, and their pull links put it first, so a family is a cycle that step 3 settles. Manual factories are computed by the arithmetic in §P9.1, in their usual place in the order.

### T5.3 Save format

The `World` document is the save and share format. `meta` carries `v`, the shape's version, and `dataHash`. Each shape change bumps `World.v` and adds a migration with a test. Share links are in §P10. Local saves are in `localStorage`, always inside try/catch.

## T6 Web app runtime

Supports §P10 and §P12.

React over one Zustand store that holds the `World`. Browser preferences are `sps:pref:*` keys, and simple mode's saves are under `sps:simple:`, all in try/catch.

- One solver worker serves the open world's mod version and loads only that version's model. It resolves the whole world on each edit, with factory solves memoized, so a factory view shows the factory as solved in the world. Its pool is in §T5.2.
- The newest 100 factory solves and 2,000 import costs are kept in IndexedDB per mod version, for the model's data hash, because costing imports is most of a cold solve. The build also stamps them with a hash of the solver package's code and the HiGHS release, so a solver fix that leaves the data alone starts them fresh. Without storage it starts cold.
- Flowchart layout runs in a worker of its own. Finished layouts are cached in memory and IndexedDB by a hash of the graph, the number format and the graph package's code.
- The factory view, quick search and world canvas load lazily. Switches for hidden features are in `apps/web/src/flags.ts`, and hover help in `help.ts`.

`formatRate` and `formatExact` live in the solver; graph's copy of the rule is checked against them.

## T7 Graph layout

Supports §P13.

`packages/graph` turns results into graphs and lays them out with ELK; the web app only draws them.

ELK runs with a fixed seed, on node and label sizes estimated from text length, so a layout is deterministic. The engine is injected. A first, lighter pass without labels finds the port order; the second sweeps crossings in full with the labels in place. Settings depend on size: under 60 nodes a compaction pass pulls layers together; from 60 on it would add crossings, and only the faster placement (Brandes–Köpf) runs, to stay within 2 s. A small grouped chart is laid out with both placements and the cheaper is kept.

**Layout score.** `layoutScore` counts crossings, bends, lines heading back, length, area and the smallest gap between boxes, and `cost = 10·crossings + 4·backEdges + bends + 0.001·length`. `fixtures/layout/scores.json` holds the numbers for fixed plans: small ones, the warp drive benchmark, and the warp drive and Ph2DepotA as the app opens them. No plan may get worse, and no gap may fall under 6 px. An improvement lowers the baseline in the same PR (`pnpm layout-score --update`); raising a number needs Charles's OK.

## T8 Rules the code never breaks

Supports §P1.2. Every change is checked against these before it is committed.

**Data**

- `mod-versions/<version>/game_data.json` (one per SF+ mod version), `data.schema.json` and `Nodecount Sat Plus.xlsx` are read-only. A fix for one mod version goes in its `corrections.json`; fixes for every version go in `data/overrides.json`, `data/miner-model.json` or `data/nodes.csv`, each with a comment or report entry explaining why.
- Every `Amount` and `BatchTime` is parsed as an **exact rational** (`"3"`, `"7.5"`, `"1/3"`, `"1 1/3"`) and converted to a float once, at the end of normalization.
- Validation errors fail the build. An error is never downgraded to a warning to get past it.
- Miner rates come only from the formula in §P3.1, with the parameters in `data/miner-model.json`. No rate numbers are hard-coded.

**Units and signs**

- Items per minute, fluids m³ per minute, power MW with consumption positive and generation negative.
- Recipe `inputs[]` and `outputs[]` hold positive rates. Raw signs never leave `packages/data`.
- Generator recipes output the `MW` pseudo-item. A machine's own draw is never an `MW` input.

**Boundaries**

- Dependency direction: `data ← solver ← world ← web`. `graph` depends only on the result types from `solver` and `world`. ESLint enforces it, and the rule is never disabled.
- `solver`, `world` and `graph` are pure TypeScript: no DOM, React, `window`, storage or network. All randomness and time are injected.
- Only `solver` builds LP rows. HiGHS is reached only through the `LpBackend` interface.
- Solving runs in a Web Worker in the web app. The main thread never runs the LP.
- The Zustand store holds the `World` document, which is also the save and share format. Any shape change bumps `World.v` and adds a migration and a migration test.

**Solver correctness**

- Every solve result is checked before it is returned: item balance within 1e-6, all variables ≥ −1e-9, node use ≤ budget, resources ≤ limit. A failed check is an error, not a warning. A manual factory (§P9.1) is not solved, so this does not apply to it; its plan is labelled "not solver-checked".
- Every HiGHS status (optimal, infeasible, unbounded, time limit, numerical errors) is handled explicitly, with the diagnostics in §P6 and §T4.5.
- The lexicographic tolerance is clamped to 0.01%–90%, default 0.01%.
- Results are deterministic: identical input gives identical output, including tie-breaking and graph layout.

**Ids and persistence**

- Recipe and item ids are stable slugs, with a content-hash suffix on collisions. Array indices are never persisted as ids.
- Saves carry `v` and `dataHash`. A `dataHash` mismatch warns and still loads.
- Every `localStorage` access is wrapped in try/catch. The app works without storage.

**BagelSolve**

- The repo holds none of Satisfactory Modeler's files, code or icons, and the add-on never modifies them. It reaches Modeler's classes only by reflection.
- The add-on's driver depends only on `@sps/data`, `@sps/solver` and `@sps/world`, never on `highs` or `@sps/data/build`. ESLint enforces it.

## T9 Dependencies and assumptions

Supports every P section.

### T9.1 Supported versions

| Dependency                              | Supported                                                                                                                                                                                                                                 | What breaks if it changes, and how it is checked                                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SF+ mod                                 | 2026.3.489, 2026.4.651, 2026.4.842, 2026.4.858; tests pin 2026.3.489 (`PINNED_VERSION`)                                                                                                                                                   | Recipes, rates and tiers. A new version is extracted from the mod files (§T2.3) and checked by the every-part test and the played world on every version |
| Node.js, pnpm                           | Node 22 or later, pnpm 10                                                                                                                                                                                                                 | The CLIs and the build. CI runs on every PR                                                                                                              |
| TypeScript                              | 6.0, held until typescript-eslint supports 7                                                                                                                                                                                              | Lint and typecheck. CI                                                                                                                                   |
| HiGHS (`highs` npm)                     | 1.15, with 1.16 held                                                                                                                                                                                                                      | Tied plans and the golden fixtures, which depend on the solver's order. The goldens and property tests                                                   |
| React, React Flow, ELK.js               | React 19, React Flow (`@xyflow/react`) 12 with 13 held, ELK.js 0.12                                                                                                                                                                       | The flowchart and the layout scores. The layout-score test and e2e                                                                                       |
| Vite, Zustand, TanStack Table, Tailwind | Vite 8, Zustand 5                                                                                                                                                                                                                         | The web app. Build and e2e in CI                                                                                                                         |
| Vitest, fast-check, Playwright          | Vitest 5, fast-check 5; Playwright pinned to CI's container image                                                                                                                                                                         | The test run itself                                                                                                                                      |
| Browsers                                | Current browsers with Web Workers, WASM, IndexedDB and `CompressionStream("deflate-raw")`                                                                                                                                                 | Solving and share links. e2e in Chromium                                                                                                                 |
| GitHub Actions and Pages                | PRs run lint, typecheck, tests, and build and e2e when code changed; `main` builds, bundles the CLI and deploys; stale runs are cancelled. Dependabot opens at most one grouped npm PR and one GitHub Actions PR a month, majors included | Deploys                                                                                                                                                  |
| Satisfactory Modeler                    | 1.8.0, Charles's copy; built with JDK 21, run on a Windows `node.exe` that is not in the repo                                                                                                                                             | The add-on's hook: Modeler's class names are obfuscated, so a new Modeler release can move them (`Bridge.java`, `State.java`). Checked by running it     |

### T9.2 Outside sources and terms

- The Modular Miner formula is from `SFPMinerRates.h` in DerDoesewicht/PioneerProductionPlanner. Booster values are from the k-mods Production Planner changelog (v2.3). Resource-well clusters are from `resourceWells.json` in Satisfactory-KMods/SatisfactoryPlusWiki. Node counts are from `Nodecount Sat Plus.xlsx`.
- Recipe data for each version is read from the SF+ mod files with `tooling/mod-extract/`, since the SF+ wiki export has wrong rates. The KMods GitHub repos are the reference for recipe logic and packaging rewrites.
- Icons are Satisfactory Modeler's, used at Charles's request for personal, non-commercial use and published with a NOTICE that they aren't MIT. `tooling/import-icons.py` brings them in.
- The Modeler file format is read from real Modeler saves. How Modeler sizes open nodes, and whether it keeps the `Sps` field on saving, is inferred from its behaviour (§T9.3).
- The world layer's features follow satisfactory-factories.app (imports and exports between factories, flow, power planning) and the Outposts in Satisfactory Modeler. Vanilla golden cases can be checked in satisfactory-tools.

### T9.3 Assumptions

Facts the planner relies on that are not confirmed. Checking one is a Plan item.

| Id       | Assumption                                                                                                                                                         | Meanwhile                                                            | Checked by              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------- |
| A114     | 2026.4.842 halves the Smelter Module's slurry, as the patch notes say; neither the game nor the mod files confirm it                                               | A value in that version's `corrections.json`                         | In game                 |
| A3       | The Smelter Module's malus is 0.5, like the Crusher's                                                                                                              | One value in `miner-model.json`                                      | In game                 |
| A4       | A Crusher or Smelter Module works with a fluid on every ore                                                                                                        | A flag in `miner-model.json`                                         | In game                 |
| A6       | A fracking site gives 1500 m³/min. Chlorine clusters look nearer 900, and oil site counts differ (3 in the sheet, 2 on the map)                                    | `site_rate_m3_min` per resource in `nodes.csv`                       | In game                 |
| R1       | The booster modules draw no power. The mod files give the Half Booster 7.5 MW and the Full Booster 10 MW, plus up to 10 and 20 MW that vary by a rule not read yet | `boosterPowerMW` is 0                                                | Mod files, then in game |
| A11      | A Smelter with a fluid uses the Fluid-Crusher's power and build cost, since the dataset has no Fluid-Smelter; the mod files give 5 MW less                         | One entry in `miner-model.json`                                      | Mod files               |
| A12      | An Alien Power Augmenter is its 500 MW base; its grid-wide boost isn't linear                                                                                      | Its base in `overrides.json`                                         | —                       |
| A2       | `IgnoreInputMultiplier` and `SpaceElevatorMultiplier` have no effect                                                                                               | Ignored                                                              | Mod files               |
| A10      | Pipes carry 300 and 600 m³/min; the dataset has no pipe capacities                                                                                                 | Constants                                                            | In game                 |
| A100     | Negative build amounts are sign slips                                                                                                                              | Counted as positive; the report lists each machine                   | Mod files               |
| R2       | Node counts match the mod's map, and one node sheet serves every version                                                                                           | `nodes.csv` is editable; a changed count makes it a per-version file | Map check per version   |
| A34, A73 | The clean-up caps (1% of a machine, 1% on an objective, 10% for byproduct farms) are right for play                                                                | Constants in the solver; the app-default goldens move with them      | Charles's play          |
| A56, A58 | Modeler sizes open nodes as the import does, and keeps the `Sps` field on saving                                                                                   | The import notice lists inferred counts                              | In Modeler              |
| A107     | The ore band can tell steps apart by product name (Ingot, Billet, Molten)                                                                                          | Check `band.ts` when a mod version renames them                      | Each mod update         |

## T10 Verification

Supports every P section.

| Layer                                                | Tests                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parsing / normalization                              | Table-driven rationals; Iron Plate snapshot (30 in → 20 out, 4 MW); generator recipe outputs the right `MW`                                                                                                                                                                                                                                                                         |
| Miner model                                          | Pure Montanion + Slime → 900 on each belt; generated routes match dataset rows at 0 boosters (except whitelisted ones)                                                                                                                                                                                                                                                              |
| Solver **properties** (fast-check)                   | Item balance within 1e-6; all variables ≥ −1e-9; nodes ≤ budget; resources ≤ limit; disabled recipes unused; lexicographic stages respect tolerance; scaling linearity                                                                                                                                                                                                              |
| Solver **golden**                                    | `fixtures/golden/*.json`: vanilla-mini cases you can check in satisfactory-tools, SF+ cases checked in game, and cases on a new world's settings (`newWorld`), so a change to a default or a clean-up cap moves one. A case may name its `modVersion`                                                                                                                               |
| World **properties** (random worlds, DAG and cyclic) | **Conservation:** for each item, world surplus = Σ factory surplus − Σ link deliveries drawn from surplus. Each link's delivered rate ≤ requested, and equals it when the producer is feasible. Group aggregates = Σ descendants. Pull resolution reaches a fixed point; a `fixed` link never changes a producer's other targets, and is used up before its item is made or pulled. |
| World **scenarios**                                  | Linear chain A→B→C (pull); diamond; a 2-factory pull cycle that converges; a non-convergent cycle reports the cycle; infeasible upstream marks links short; node over-allocation flagged; power deficit and "size power plant" closing it                                                                                                                                           |
| The played world                                     | Charles's save solves with no error on every mod version                                                                                                                                                                                                                                                                                                                            |
| Parts lists                                          | Each version still makes every part in `fixtures/parts/`                                                                                                                                                                                                                                                                                                                            |
| World caching                                        | Editing one factory re-solves only it and its upstream pull dependents (count the calls to `solveFactory`)                                                                                                                                                                                                                                                                          |
| Graph                                                | Edge rates conserve per node; deterministic layout; collapsed group shows only boundary flows; the layout score (§T7)                                                                                                                                                                                                                                                               |
| Persistence                                          | Round trip World → JSON/URL → World is deep-equal; version migration; dataHash mismatch warns; mod version switch                                                                                                                                                                                                                                                                   |
| E2E (Playwright)                                     | Create 2 factories → link → upstream target updates → ledger shows surplus → drill into factory → toggle alternate → back to world → export → import                                                                                                                                                                                                                                |
| Performance                                          | One SF+ factory with 5 targets and a 3-stage stack solves in < 1 s (Node). A 30-factory world cold-solves in < 5 s.                                                                                                                                                                                                                                                                 |

| Also checked                   | How                                                                                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Data build                     | Validation in §T2.4 fails the build                                                                                                     |
| In-game checks                 | `mod-versions/<version>/in-game-checks.json` holds what Charles read in game, with the date; `pnpm test` fails when the model disagrees |
| Layout quality                 | `fixtures/layout/scores.json` (§T7)                                                                                                     |
| What must be visible (§P12.5)  | `visibility.spec` at 1366×768, plus a weekly sweep for more                                                                             |
| Decision ids and section links | `tooling/decisions.test.ts`: every id used in the repo has its line in `DECISIONS.md`, and every § pointer names a section here         |
| Package boundaries             | ESLint and `tooling/eslint-boundaries.test.ts`                                                                                          |

## T11 BagelSolve (Modeler add-on)

Supports §P14 to §P16. The code is in `apps/modeler-addon` (`@sps/modeler-addon`); its `README.md` has the build, install and checking steps.

- **Java side** (`java/sfplus/addon/`). Modeler's launcher config points `app.mainjar` at `optimal-solver.jar`. Its `Launcher` installs a Swing component listener, then starts Modeler as usual, and adds the buttons when Modeler builds its canvas. It reads Modeler's live numbers (counts, flags, and each connector's part, rate and flow), shows the pop-ups, imports the result as one undoable step and undoes it if the read-back differs. It compiles without Modeler; the class names it looks up by reflection are in `Bridge.java` and `State.java`.
- **Driver** (`src/`). The Java side writes a request file and runs `node driver.mjs <request> <answer>` from `app\optimal-solve\`. Its commands are `analyze`, `solve`, `write`, `picks`, `batch` and `cleanup`. `tools/bundle-solver.mjs` bundles it with the data, solver and world packages, HiGHS, ELK and each version's model.
- **The outpost as a plan** (`network.ts`, `plan.ts`). Every connector is a junction, except that a Splurger or Priority Splitter is one junction for all its connectors, since Modeler's Manual calculator ignores split rules. Each link is a step that moves an item from one junction to the next and never back. Each existing machine is a recipe over those items at Modeler's own rates. What stays as it is (nested outposts, depots, generators, held machines, the outpost's outputs) is one step that runs exactly once. A junction Modeler balances exactly may not be left over, as the solver's rule for fluids. Each plan is a `factorySolveRequest` at the web app's defaults, with the pop-up's choices and one profile on top.
- **Exact counts** (`exact.ts`, `write.ts`). Modeler's Manual calculator works in exact fractions, so the writer solves Modeler's balances exactly. Everything the plan leaves alone is held at today's exact value, and it takes a planned count only where nothing else fixes one.
- **Layout** (`layout.ts`, `cleanup.ts`). ELK's layered layout with a fixed seed, with one bend per line, where Modeler shows its rate.
- **Kept between runs** (`cache.ts`, A119). Each click runs the driver afresh. Miner fluid supply costs come from a second solver on the game's recipes alone (`Prepared.costs`), once per plan profile and settings, and every round of that plan reuses them; a fluid only the outpost can make (a slug fluid) is costed on the outpost's model, per round. `pnpm bundle` works them out for every profile at the defaults, with alternates off and all (`models/<version>/supply-costs.json`); others are saved in `optimal-solve\cache\` per model data, newest 2,000. Each plan solve's result is saved there too, by a hash of the outpost's model and the request, newest 200, so Apply reuses the window's plan. Everything is keyed by a hash of the driver, so a new build starts afresh; without a writable folder the driver runs uncached.
- **Batch picks** (`batch.ts`). The picks depend only on the recipe data, so `pnpm bundle` works them out once per version (`models/<version>/batch.json`), cached by a hash of the data, `batch.ts`, `batch-groups.json` and the solver's source, so a solver fix scores the picks again. The group list was drafted from an analysis of machine unlocks in the mod files and edited by Charles; after a mod update its tiers are checked again by the same rule: `pnpm batch-sweep <version>` lists parts missing from the list (with a proposed group), listed too early, no longer made, or whose first tier moved, for Charles to place.
- **Recipe data** (`tools/game-data.ts`). It writes Modeler's `game_data.json` per version from `mod-versions/` with its corrections, keeping dataset names. At start the add-on copies the chosen version's file to `game_data\game_data.json`, the only name Modeler reads. Each version also goes out as a patch on the `game_data.json` Modeler 1.8.0 ships (byte for byte `mod-versions/2026.3.489`): entries replaced, added and dropped by name (`src/game-data-patch.ts`).
- **Public release** (`tools/package.py`, `release/`). `pnpm package <version> <node folder>` zips `install.cmd`, `README.txt`, the licence, and under `files\` the jar, the driver, the patches, a Windows `node.exe` from nodejs.org and the licences of Node.js, HiGHS and ELK. It leaves out `dist/game_data/` and fails if any file is Modeler's own. `install.cmd` copies `files\` into the Modeler folder, then runs `install.mjs` (`src/install.ts`) on the bundled Node: it keeps `app\satisfactory_modeler.cfg` as `.original`, points `app.mainjar` at the add-on, and builds `game_data\versions\<version>\game_data.json` from `game_data.original.json` if the add-on has run before, else `game_data.json`. A base file that isn't Modeler 1.8.0's is patched anyway, with a warning.
- **Verification.** The only automated tests are `src/batch.test.ts` (the group list against the recipe data, and which parts a batch adds), `src/cleanup.test.ts` (which leftovers the clean-up gathers) `src/cache.test.ts` (saved solves and costs, and that the bundled costs match what a plan on any outpost looks up) and `src/install.test.ts` (each version's patch rebuilds the file from Modeler's byte for byte; the installer's config edit), beyond `pnpm typecheck` and lint. Each change is checked at run time by the read-back. To check a change by hand, run Modeler with `-Doptimalsolve.dump=<file>` and compare the dumps, or run the driver on its own.
