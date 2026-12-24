# Sat-Plus-Solver — Architecture

Scope: a client-side, two-layer planner driven by the Satisfactory Plus (SF+) datasets in `mod-versions/<version>/game_data.json`, one per mod version (§2.6):

1. **World layer.** Factories and groups of factories, the links that carry items between them, and save-wide analytics: supply and demand, overproduction, flow of parts, power, and node usage. It plays the same role as satisfactory-factories.app or the Outposts in Satisfactory Modeler.
2. **Factory layer.** Each base-level factory is one solver run with satisfactory-tools parity: LP/MILP, alternates, objectives, a flowchart and a summary table.

This file says how the planner works today, by subject. Tags such as **[A17]** name a decision; [`DECISIONS.md`](DECISIONS.md) has one line for each, with its date and reason. What is still open is in §10.

---

## Current state (read this first)

Read this page, then only the sections your task touches (table below). The app is live at https://charlesdr.github.io/Sat-Plus-Solver/ and redeploys on every merge to `main`.

**What each package does today**

- `packages/data`: the build pipeline (`pnpm build:data`). For each SF+ mod version in `mod-versions/` (A111) it reads that version's `game_data.json` (read-only) with its corrections (A114), plus the shared fixes in `data/overrides.json`, `data/miner-model.json` and `data/nodes.csv`, parses every amount as an exact rational, and writes `data/generated/<version>/model.json` (items, machines with build costs, recipes, nodes, belts) and `report.md`. Validation errors fail the build. Any model change but an area moves that version's `dataHash`, so saved worlds on it warn once.
- `packages/solver`: one factory's LP/MILP (§3), reached through `LpBackend` (HiGHS). `createSolver(model, backend)` holds the per-model indexes and the import-cost cache (A110). It runs the objective stack lexicographically, prunes slivers, checks every result (balance, signs, node budget) and turns each HiGHS status into a diagnostic (§3.5). `summarizePlan` builds the plan tables and the bill of buildings and materials, shared by the web app and `pnpm solve`.
- `packages/world`: the `World` document and its solve (§4). Each world names its mod version (A111). Fixed and pull links, consumers first, the shared node pool, ledgers, groups, nested and manual factories, build marks and Modeler import.
- `packages/graph`: the factory flowchart (hexagon nodes, areas) and the world graph, laid out with ELK. Layout quality is pinned by `fixtures/layout/scores.json`.
- `apps/web`: React and Zustand. The store holds the `World`, which is also the save and share format (share links are deflate-raw, A108; copies of one world are recognised by `meta.worldId`, A109); solving runs in a Web Worker, one per mod version, that loads only that version's model (A111). The world canvas is home; a factory opens to its flowchart and plan tables (Recipes, Items, Machines); the stats scope sums any set of factories. E2E tests are in `apps/web/e2e/`.
- `tooling`: the CLIs (`pnpm solve`, `pnpm world`, `pnpm layout-score`) and the golden, all-parts and lint-boundary tests.

**Rules that bite most often**

- Never weaken a test. Golden fixtures (`fixtures/golden/`) and the layout-score baseline change only with Charles's explicit OK, in their own commit that says why.
- A change to the `World` shape bumps `World.v` and adds a migration and its test. A change that moves `dataHash` is called out in the PR.
- Golden fixtures, the layout-score baseline and the data tests run on SF+ 2026.3.489 (`PINNED_VERSION`, A111); the every-part checks run on every version.
- Units and signs: per minute, m³ per minute for fluids, MW with consumption positive. Recipe rates are positive; raw signs never leave `packages/data`.
- Only `solver` builds LP rows; `solver`, `world` and `graph` stay pure (no DOM, storage or network); results are deterministic. ESLint enforces the dependency direction.
- A design change goes into the section it changes first, and gets one line with the next free A# in `docs/DECISIONS.md`. A test checks that every id used in the repo has its line.
- Run `pnpm build` before Playwright: the e2e server serves the built `dist`, so a stale build tests old code. Timing-sensitive tests (flowchart timings, the A89 areas test) can fail in a slow container; CI is the reference.

**Where to read for a task**

| Task                                         | Read                                                             |
| -------------------------------------------- | ---------------------------------------------------------------- |
| Game data, recipes, miners, nodes            | §2, §6; §2.6 for mod versions                                    |
| Solver: constraints, objectives, diagnostics | §3, §5                                                           |
| Links, world solve, node pool, build marks   | §4                                                               |
| Package boundaries, where code lives         | §7                                                               |
| Screens, tables, settings, saves             | §11                                                              |
| Flowchart and world canvas drawing           | §12                                                              |
| Tests                                        | §9                                                               |
| Why something is the way it is               | `DECISIONS.md` by A#; `archive/DECISIONS-full.md` for the detail |

---

## 1. Decisions at a glance

| Area              | Decision                                                                                                                                                                                             | Why (short)                                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layering          | **World → Groups (nestable) → Factories → Solver.** Links connect factories. Groups are organizational and aggregate their members.                                                                  | Matches how players build: separate sites, shipped between                                                                                                                              |
| World solve       | **Each factory is solved independently, with links as boundary conditions.** Links are either fixed-rate or _pull_, where the rate is whatever the consumer needs. Resolution runs consumers first.  | Every factory keeps its own objective stack. It's easy to understand and only changed factories re-solve. A joint optimization across all factories was considered and deferred (§4.6). |
| Formulation       | LP over recipe rates plus node-usage variables, per factory. It becomes a MILP only when an objective needs integers.                                                                                | Handles cycles, byproducts and several producers per item directly                                                                                                                      |
| Solver            | HiGHS compiled to WASM (`highs` npm), run in a Web Worker                                                                                                                                            | Fast, robust, has MILP, MIT license                                                                                                                                                     |
| Scarce resource   | **Nodes per (resource, purity)** from `data/nodes.csv`. **One map-wide pool shared by all factories.**                                                                                               | Fluid modules and boosters make output per node non-linear in purity                                                                                                                    |
| Extraction        | Modular Miner routes are **generated** from a rate model, one route per drill a factory can have (DF-1, A98). Dataset rows are used to calibrate and cross-check it.                                 | Plans for maximum output (Mk.3, full boosters)                                                                                                                                          |
| Power             | Per-factory consumption **and generation**. Generator recipes produce a `MW` pseudo-item, so a power plant can be a factory with a MW target. The world totals everything on a single grid **[A8]**. | Lets you plan power across the whole save                                                                                                                                               |
| Data pipeline     | Build-time TS: raw JSON → parse → normalize → validate → `model.json`                                                                                                                                | One unit system; bad data fails the build                                                                                                                                               |
| Units             | items/min, fluids m³/min, power MW (positive = consumption, negative = generation)                                                                                                                   |                                                                                                                                                                                         |
| Stack             | TypeScript, pnpm workspaces, Vite, React, Zustand, React Flow + ELK.js, TanStack Table, Vitest + fast-check                                                                                          | Details in §8                                                                                                                                                                           |
| Hosting / sharing | Static GitHub Pages. The whole save is a JSON document: autosaved locally, exportable and importable, and shared by URL when small enough.                                                           | No backend                                                                                                                                                                              |

---

## 2. Source data

### 2.1 Inputs

| File                                                               | Role                                                                                                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mod-versions/<version>/game_data.json` (+ `data.schema.json`)     | One full, read-only dataset per SF+ mod version (A111). 2026.3.489: 428 parts (51 fluids), 1146 recipes (128 alternates), 111 machines, 16 MultiMachines. 2026.4.651 and 2026.4.842: 1147 recipes |
| `mod-versions/<version>/corrections.json`, `in-game-checks.json`   | What that dataset gets wrong for its version, each with a reason, and the rates read in the game on it (A114). Both optional                                                                      |
| `Nodecount Sat Plus.xlsx` → converted once to **`data/nodes.csv`** | Node counts by resource: fracking sites, impure, normal, pure. Gains an optional `site_rate_m3_min` override column. This is the **map-wide node pool** for the world layer.                      |
| `data/miner-model.json`                                            | Parameters for the miner rate model (§2.3)                                                                                                                                                        |
| `data/overrides.json`                                              | Exclusions, ore↔node mapping, per-recipe fixes, overclock policy                                                                                                                                  |
| `data/areas.json`                                                  | The flowchart's areas and the parts in each (§2.7)                                                                                                                                                |
| `data/alternate-unlocks.json`                                      | How each alternate recipe is unlocked (§2.4)                                                                                                                                                      |
| `data/scarcity-usage.json`                                         | Likely-usage factor per node resource for O2, each with its reason (A85)                                                                                                                          |

### 2.2 Raw conventions → canonical form

| Raw                                                                                                                                              | Canonical                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Amount` is a string: `"3"`, `"7.5"`, `"1/3"`, or `"1 1/3"` (a mixed number)                                                                     | Exact rational, converted to a float once, at the end                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `Amount < 0` is an input, `> 0` is an output                                                                                                     | `inputs[]` and `outputs[]`, both with positive rates                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `BatchTime` is in seconds and is also a string (`"1/2"` to `"600"`)                                                                              | `ratePerMin = amount × 60 / batchTime`                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Fluids are already in m³ (Water Extractor gives 180/min)                                                                                         | No ×1000 conversion. Validation fails above 10⁴/min.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Machine `AveragePower`: negative is draw, positive is generation                                                                                 | `powerMW`: positive is draw, negative is generation. A generator recipe also **outputs `MW` = machine generation** (the pseudo-item, §3.1).                                                                                                                                                                                                                                                                                                                                        |
| Recipe-level `MinPower`/`AveragePower` (67 variable-power recipes)                                                                               | `AveragePower` is the draw. Swapped pairs are logged **[A1]**.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Recipe `Machine` may name a MultiMachine group                                                                                                   | Resolved through MultiMachine defaults or the generated miner routes                                                                                                                                                                                                                                                                                                                                                                                                               |
| Two duplicate recipe names                                                                                                                       | IDs are `slug(name)`, plus `~` and a short content hash when names collide. IDs stay stable.                                                                                                                                                                                                                                                                                                                                                                                       |
| Water, Crude Oil and Molten Tin are not flagged `Fluid`                                                                                          | `overrides.markAsFluid` marks them as fluids **[A13]**                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A Space Elevator phase recipe only consumes                                                                                                      | It outputs a virtual target item at the rate of its **largest input** (the first on a tie), so a phase at R/min makes R/min of its top part and the rest in the phase's ratio **[A84]**                                                                                                                                                                                                                                                                                            |
| Heater/boiler machines (Solid Biomass, Solid Fuel, Solution, Nuclear Heater; Mk.1 and Mk.2) list fuel, exhaust and the boiler pair as one recipe | Each recipe splits into a **heater side** (fuel and heater byproducts such as Flue Gas, Sour Gas or nuclear waste; marked `heater` on the flow), which always runs at 100% per whole machine, and a **boiler side** (Water→Steam or Spent→Energized Slug Slime, one `overrides.boilerPairs` entry at its ratio), which varies. Machines are classified in `overrides.heaterMachines`; an unlisted "Heater" machine, a missing pair or an off-ratio pair fails the build **[A17]**. |

Excluded by default (each with its reason in `overrides.json`, all listed in the build report): `Handgun` (building crafting), `Ficsmas`, FICSMAS Gift Tree, Doggo House (random loot), recipes using the `Placeholder` part, Well Water (its extractor draws 0 MW, so water would be free) **[A14]**, and pure sinks such as the Steam/Flue Gas Stacks (surplus is free disposal anyway). Geyser is ignored (no recipes). Space Elevator phases become virtual target items. The Alien Power Augmenter is modeled at its `BasePower` only **[A12]**. `IgnoreInputMultiplier` and `SpaceElevatorMultiplier` are ignored **[A2]**.

### 2.3 Extraction model

**Modular Miner.** The formula comes from the SF+-aware PioneerProductionPlanner (`SFPMinerRates`) and was calibrated against every fluid-module row in the dataset:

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
| `A_mk`            | Mk.1 = 1, Mk.2 = 2, **Mk.3 = 4**; the best drill the factory's Max tier unlocks (A98)                                                           | MultiMachine `PartsRatio` 60/120/240                  |
| `fluidBonus`      | Per (ore, fluid), from the dataset. Water 0.5, Muriatic 1.0, Slug Slime 2.5 (Kerr Crystal: 0.5), Energized Slime 2.5, Sulfuric 0.5, Nitric 1.0. | All 400+ fluid-module rows fit the formula            |
| `fluidBasePerMin` | 30 (Water, Sulfuric), 15 (Muriatic, Nitric, Energized Slime), Slug Slime 15 or 30 depending on ore                                              | Dataset                                               |
| `boosterBonus`    | **+3.0** (three booster slots, each full at +100%)                                                                                              | k-mods planner changelog v2.3                         |
| `processingMalus` | none 1.0, **Crusher 0.5**, **Smelter 0.5 [A3]**                                                                                                 | Crusher derived from the dataset's Fluid-Crusher rows |
| `perBase_k`       | From the dataset's Crusher/Smelter rows (e.g. Sand `1 1/3`); Sulfur Powder derived from the Fluid-Crusher rows                                  | Dataset                                               |
| Miner clock       | 100%. Boosters take the place of overclocking.                                                                                                  | Planner changelog v2.3                                |

Check: pure Montanion, Mk.3, Slug Slime → 4 × 60 × (2 + 2.5 + 3.0) = **1800/min = 900 on each belt** ✔ (unit test).

**Route generation.** For each ore, the generator produces routes over purity × processing (none, or a Crusher/Smelter product from the dataset) × fluid (none, or a dataset-listed fluid). The no-fluid option is dropped where the dataset has no plain route (Uranium, Kerr Crystal, Sulfur). Processing combined with fluid is allowed for every ore **[A4]**. Each route uses one node. That is 350 routes at the best drill (only node classes with a count), replacing the ~420 dataset miner rows, plus their lower-drill versions (A98). The build cross-checks the model at 0 boosters against every one of the 379 dataset miner rows, exactly (rational arithmetic); a mismatch fails the build unless whitelisted. One known deviation is handled by an amount override: impure Sulfur Powder gangue **[A5]**. A Crusher/Smelter combined with a fluid uses the Fluid-Crusher machine's power **[A11]**.

**Drill levels (DF-1, A98).** Each route also comes at every lower drill a factory can have, from `unlocks` in `data/miner-model.json`: Drill Mk.1 from 0-5, Mk.2 from 4-3, Mk.3 from 8-2; the Smelter Module from 2-3, the Crusher Module from 3-0, the Fluid Module from 5-0; Montanion Ore needs at least the Mk.2, and Uranium the Mk.3. A route's tier is the latest of its dataset tier, its drill's and its modules'; a lower drill's route carries `supersededAt` (the next drill's tier) and is left out at that Max tier and above, and with no Max tier, so a factory sees one version of each route and the LP keeps its size. The best drill's route keeps the route's id; the others add `:mk<n>` and name it as their `family`, so a toggle or tweak on it covers every drill. Boosters stay full at every drill (P2-13). Each miner's `nodeShare` is its output ÷ the same route's at the best drill (¼ at Mk.1, ½ at Mk.2): the node rows, the node pool, world totals and the resources and scarcity objectives count shares, so ore costs the same at every tier and world metrics compare against the map's best-drill maximum; a factory's own Nodes table and node stat count one node per miner (`occupied`).

**Other node-limited extractors** run at 250% clock, with power scaled by clock^`OverclockPowerExponent`:

| Resource                                          | Per node or site at max               | Basis                                                                                                                                    |
| ------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Crude Oil (Oil Extractor nodes)                   | 90 × purity × 2.5 → 112.5 / 225 / 450 | Dataset 1.5/s                                                                                                                            |
| Algal Mass                                        | 60 × 2.5 = 150                        | Dataset + MultiMachine                                                                                                                   |
| Toxic Air (Air Collector)                         | 90 × 2.5 = 225                        | Dataset 9 per 6 s                                                                                                                        |
| **Fracking site** (Nitrogen, Chlorine, Crude Oil) | **1500 m³/min per site** [A6]         | The N₂ benchmark: 13.33 normal-node-equivalents per cluster on average × 45 m³/min × 2.5. Can be overridden per resource in `nodes.csv`. |

**Unlimited resources** (Water, Air, Excited Photonic Matter) have no node constraint. Their extractor recipes stay in the LP, so their machines and power are counted, at 100% clock.

**Farming** needs no special handling. Seeds come only from Seed Extractors fed by Dirt, Peat or Loam, so crops are limited by soil nodes through ordinary item balance.

### 2.4 Tiers and alternate unlocks

A recipe's tier is the dataset's `"<major>-<minor>"`, ordered major first (`1-0` is above `0-6`) **[A23]**. `0-0` (generated miner routes without a tier, MAM and starting recipes) means no milestone, so the max-tier filter never removes it. `overrides.json` `recipeTiers` sets the tier of 63 recipes where the SF+ wiki's milestone schematics disagree with the dataset, as Charles chose per recipe **[A83]**; an entry that names no recipe, or repeats the dataset's tier, fails the build. From 2026.4.651 on, a version's tiers are also checked against its mod files and corrected where the whole tier is wrong (§2.6).

`data/alternate-unlocks.json` lists how each alternate is unlocked **[A82]**: MAM research, or a hard-drive schematic. The unlock tier is the milestone a hard drive waits on, or the highest major tier among a research's costs. The model carries it as `Recipe.unlock`, shown as a badge ("alternate · T5 MAM"). It is a label only: the max tier filters by the recipe's own tier. An unknown recipe or part, a duplicate, or an entry with both or neither of `tier` and `costs` fails the build.

### 2.5 Build costs

Each placed machine carries its build cost as exact amounts per item, `Machine.buildCost` **[A100]**. A zero amount is a section label and is skipped, a part listed twice (base and module) is added up, and a negative amount (21 machines) is read as a sign slip and counted as positive, with a report entry. Belts, pipes and foundations have no costs in the data and are left out.

### 2.6 Mod versions, corrections and in-game checks

Each SF+ mod version is a folder in `mod-versions/`, and each world names the one it plans on **[A111]**. Versions sort by their numbers and the last is the newest. `tooling/mod-extract/README.md` says how a version is read from the mod files and added; a version is retired by deleting its folder. Everything in `data/` is shared by every version, until an update changes something a shared file describes (node counts, say); that file then moves into the version folders.

- **`game_data.json`** is the version's full dataset, read-only.
- **`corrections.json`** (optional) is what that dataset gets wrong for its version **[A114]**: recipe amounts, sink points, and a name the version shows for a part, each with its reason. Recipes come from the mod files, but miner modules, generators and sink points are copied from the version before, so what only the patch notes say goes here. `data/overrides.json` holds what is true in every version. A correction that names nothing or changes nothing fails the build, so one that a later dataset has caught up with goes. A renamed part and the recipe named after it show the new name; ids, areas, unlocks and Modeler files keep the dataset's (`datasetName`).
- **What the dataset copies from the version before** is checked against the mod files by `tooling/mod-extract/fields.py` **[A115]**: building power, build costs, unlock tiers, alternates, miner rows, and Filtrator and turbine rates. `changes.md` has the counts. A difference is fixed in `corrections.json`: `machinePower` by machine; `buildCosts` by machine or by a part the dataset's cost labels, so a miner module's cost changes on every miner that has it; and `recipeTiers`. A recipe unlocks once its own milestone and its building's are both reached. Only a wrong whole tier is corrected, since Max tier picks whole tiers and the dataset numbers milestones inside a tier its own way. A recipe that research also unlocks keeps its tier, and so do the ones Charles kept in A83. 2026.3.489 has no mod files to check, so it stays as it was.
- **`in-game-checks.json`** (optional) is what was read in the game on that version: a rate, batch or machine, with the date. The build fails when the model disagrees.
- **`changes.md`** is what the mod files changed since the version before.

Recipe ids are name slugs, so they hold across versions, except that a colliding name's `~hash` changes with its content. §11.4 says how a world switches versions.

### 2.7 Areas

`data/areas.json` lists the flowchart's areas in production order (Ore Processing to Final Assembly) and the parts each holds **[A62]**. The build gives every solid and fluid item an area by the first rule that applies:

1. it is listed by name;
2. it is a raw resource or one step from raw: the `raw` area (a miner's direct output counts as one step);
3. its raw resources, Water and Air aside, are exactly an area's `signature` (Steelworks is iron and coal ore);
4. the area whose listed parts need the most of the same raw resources (Jaccard), the first on a tie;
5. the `fallback` area.

An item's raw resources are those of its simplest route: base recipes, fewest raw resources, then fewest steps, then recipe id. The `targets` area (Final Assembly) is applied when a plan is drawn. Unknown or repeated parts and a missing or doubled rule area fail the build, and `report.md` lists each item's area and why. Areas only place things on the drawing, so they are not part of `dataHash`.

---

## 3. Factory layer: problem formulation

One factory means one `SolveRequest`, and one LP/MILP. Everything in this section is per factory.

### 3.1 Sets and variables

| Symbol        | Meaning                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _R_           | Enabled recipes: dataset recipes after this factory's filters, plus generated extraction routes                                                                                                   |
| _I_           | Items, plus the pseudo-item **`MW`**. Generator recipes output `MW`. Machine draw stays in the power accounting and is **not** an `MW` input, so a factory never has to power itself.             |
| _N_           | Node classes (resource, purity) and fracking sites. Capacity `cap_n` is the map's node pool (§4.4).                                                                                               |
| `x_j ≥ 0`     | Machine count for recipe _j_. For a generated miner route, this is also its node usage.                                                                                                           |
| `s_i ≥ 0`     | **Import** of item _i_, `s_i ≤ importCap_i`. It comes from incoming links (§4) or from an unassigned import declared in this factory.                                                             |
| `z_i ≥ 0`     | Surplus of item _i_: byproducts and free disposal. At the world level, surplus is **available supply**.                                                                                           |
| `y_r ∈ {0,1}` | Whether resource type _r_ is used. MILP objectives only.                                                                                                                                          |
| `m_j ∈ ℤ≥0`   | Whole machines. In "whole machines" mode, and **always for heater recipes** (A17): there `x_j` is the boiler throughput in machine-equivalents and `m_j` the heaters built, which burn full fuel. |

### 3.2 Constraints

```
Item balance:     Σ_j a_ij·x_j + Σ_heaters h_ij·m_j + s_i − z_i = demand_i   ∀ i ∈ I
                  (heater-side flows h_ij of a heater recipe scale with m_j, its boiler pair with x_j; A17)
                  demand_i = target_i + Σ outgoing link rates of i   (from the world layer, §4.3)
Node capacity:    Σ_{j uses n} x_j ≤ cap_n                            ∀ n ∈ N
Resource limits:  Σ_{j extracts r} e_j·x_j ≤ limit_r                  ∀ r with a limit (A33; off = 0)
Imports:          0 ≤ s_i ≤ importCap_i                               (Σ incoming link rates + unassigned import)
Unique resources: Σ_{j uses r} x_j ≤ cap_r · y_r                      (MILP objectives only)
Whole machines:   x_j ≤ m_j                                            (optional; always for heaters: boiler ≤ heaters built)
Lexicographic:    f_k(x) ≤ f_k* + tol·max(|f_k*|, ε)                  for each objective already solved
```

**Byproducts.** Byproducts need no special handling. Surplus is free disposal, and every multi-output recipe feeds the balance of each output, so reuse happens automatically whenever it helps the objective. **Cycles** are just linear constraints. Build-time check: `max Σ outputs` with no nodes and no imports must be 0, otherwise there is a "free lunch" loop. Excited Photonic Matter from nothing is whitelisted.

### 3.3 Objectives

| #   | Objective                          | Expression                                                                                                                                                                                                      | Type      |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| O1  | Minimize raw resource use          | Σ_n NNE_n · usage_n, where NNE (normal-node-equivalent) is impure ½, normal 1, pure 2, and a fracking site counts at its NNE (13.33)                                                                            | LP        |
| O2  | Minimize scarcity-weighted use     | Σ_r usageNNE_r × likely usage_r / **mapTotal**NNE_r (map-wide totals, not the factory budget; likely usage from `data/scarcity-usage.json`, default 1, A85). Weights can be overridden.                         | LP        |
| O3  | Minimize machines                  | Σ_j x_j, or Σ m_j in whole-machines mode **and for heaters always** (A17)                                                                                                                                       | LP / MILP |
| O4  | Minimize power                     | Σ_j max(powerMW_j, 0) · x_j: machine draw only, so generation never lowers it. Turbines (steam to water, energized to spent slime) earn credit when O4 isn't first, up to the count the stage before runs (A16) | LP        |
| O5  | Maximize output given fixed inputs | max _t_, with target_i = _t_ · ratio_i. Bounded by imports, nodes and resource limits.                                                                                                                          | LP        |
| O6  | Minimize unique raw resource types | Σ_r y_r                                                                                                                                                                                                         | MILP      |

**Multi-priority.** Objectives are solved in order, each one fixed within a user tolerance before the next: **0.01% default, range 0.01%–90%**, with an absolute floor ε = 1e-6 (A15). The solver rejects a tolerance outside the range; the UI input clamps to it. A 1e-9 Σx regularizer picks a stable plan when there are ties.

**Scaling and pruning (A34).** Each stage's objective is scaled so its largest cost coefficient is 1 before it is solved or locked, because HiGHS's tolerances are absolute and O2's costs are around 1e-5 per machine; stage values and duals stay in natural units. A stage with integers (whole heaters, A17) has its costs scaled up by another 1e4, but not its tie-break; the polish then takes each heater down to the fewest that keep the stage's value (A112). In whole-machines mode every other machine count is what runs, rounded up. After the last stage, a **prune pass** removes slivers: recipes running below the **minimum branch** (default **1% of a machine**, `minBranch`, 0 turns it off) are dropped and the last stage is re-solved on the plan's remaining recipes under the same lexicographic locks, then polished. Dropping them all is tried first (on the plan's own recipes, then on every recipe not yet dropped), then each alone in id order; a drop that makes the plan infeasible is undone, so a small branch the plan needs stays. Integer counts are fixed at the plan's values, so each re-solve is an LP (at most 24 per plan). The result lists the dropped recipes in `stats.pruned`.

**Flow prune (A68).** The prune pass must keep a sliver that an earlier stage's optimum leans on, so plans could still show tiny flows (a miner at 0.00007 machines fed 0.0005/min of acid). After it, every recipe with an input below the **minimum flow** (default **0.001/min**, `minFlow`, 0 turns it off) or with all its outputs below it, and every surplus or import below it, is held at 0 and the **whole stack is solved again** on the plan's own recipes, so each stage takes a fresh optimum without them. A drop is kept only when no stage ends up more than **1%** worse than the plan's (the first stage's LP relaxation turns most costly drops away with one LP), the plan adds no warning, and it has fewer tiny flows (no trading a tiny surplus for a tiny recipe that consumes it). All candidates together are tried first, then each alone in order (recipes by id, then surpluses, then imports); a flow the plan needs, such as a target below the minimum, stays. It repeats on the new plan, at most 6 attempts per plan. Recipes the plan no longer runs join `stats.pruned`.

**Simplicity (A73).** A lexicographic optimum can lean on tiny routes that save a fraction of a percent: the sample Frame Factory (Modular Frame 5/min, scarcity) ran 34 recipes, 15 of them below 1% of a machine, for 0.4% less scarcity than a 21-recipe plan. With `simplicity` on (the app's default; the solver's own default is off, so golden fixtures are unchanged), a pass between the prune pass and the flow prune drops **slivers** (recipes below `minBranch` machines, scaled down by the plan's largest recipe when it runs under one machine, so small targets keep their small steps) and then whole **recipe steps**, one at a time, smallest first, whenever doing without them costs at most **1% on every objective** against the first solve's plan. The flow prune shares that 1% cap. Every drop holds the recipe at 0 and re-solves the whole stack, so the returned plan is a fresh solution that passes the §3.5 checks; nothing is zeroed afterwards. Recipes below 1e-6 of the plan's largest, which exist only from rounding error, are dropped the same way whatever the setting, within the stack's own tolerance. **Steam into water (C1):** a conversion generator (a turbine making water or spent slime from a byproduct) is never pruned for its size, and the tidy step weighs it at 0.001 of a machine, so steam that would be dumped always becomes water when the plan uses water, at any rate, and never when the water would only be left over. **Byproduct farms (A86):** a recipe whose main (first) output nobody in the plan consumes and nothing wants, while another of its outputs is used, runs only for that byproduct (a recipe with nothing else used is disposal, not a farm). With simplicity and `farmCap` above 0 (the app passes 10%, `FARM_CAP`; the solver's default is 0, off), after the steps above the pass tries dropping each farm together with the recipes that only feed it (never miners or conversion generators), re-solving the stack on every recipe, and keeps a drop when every objective stays within `farmCap` of the first solve's plan (at most 4 tries). The slivers and steps then run again, holding their 1% against the farm-free plan; if the result has no fewer recipes than the plan with the farm, the farm stays.

**Miner fluids (A69).** `minerFluids` limits which optional fluid modules Modular Miner routes may use: `any` (the solver default), `water`, or `none`. In `none` an ore with no plain route keeps Water if its data allows it, otherwise its own fluids (Kerr Crystal and Uranium allow no Water); `water` likewise keeps an ore's own fluids only where it has neither a plain nor a Water route. With `minerFluidSupply: 'outside'` the fluid miner routes draw comes from a supply column of its own (`miner-supply:<fluid>`), used by miners only, that costs each m³ what making 60 m³/min of it standalone costs (its embodied cost, like a costed import); a fluid with no standalone plan is not offered and its routes are dropped. The plan reports the supply as an import of the fluid and lists it in `minerSupply`. `local` (default) makes it in the factory as before. World defaults carry both settings, with per-factory overrides; a new world supplies from outside.

**Likely use (A85).** `data/scarcity-usage.json` holds a factor per node resource, each with its reason: usage = weight × map total, scaled so Kyalite is 1. `factorySolveRequest` passes them as `scarcityWeights`, in the app and the CLIs; a bare solver request keeps 1 / map total. `pnpm scarcity-sweep` suggests values. Water, Air and Excited Photonic Matter are free.

**Costing imports.** Imports are free by default. With the "cost imported inputs" toggle on, each `s_i` carries an **embodied cost** under this factory's objective stack:

- **Linked imports** use the **actual** per-unit cost of the upstream factory's solved plan: its marginal cost, the dual of the item's balance row with the plan's heater counts fixed (A18, A19).
- **Fixed links are free to their consumer** (DF-5, A99): an import cap may carry a `free` rate, and the import pays only for what it takes beyond it, through a free column `importfree:i` ≤ min(`free`, `s_i`) costed at minus the import's cost (and left out of its O6 rows). The world passes each consumer's fixed links' total per item as `free`; pull links and unassigned imports stay costed.
- **Unassigned imports** use a standalone plan that produces _i_ **at the rate actually imported**, charged per unit as its cost ÷ that rate (A18). The plan is first solved with free imports, each import is costed at the rate it uses (1/min if none), and the plan is re-solved until the costs it was solved with match the costs at its own import rates. If that cycles, or after 4 rounds, the best plan seen is returned, re-costed at its own rates, with a warning. Standalone plans are cached per rate.
- For O6, an import brings in its embodied set of resource types.

### 3.4 Integer machine counts

The LP shows `x_j` and `ceil(x_j)`, with power reported on fractional counts. The "whole machines" toggle adds `m_j` and is only used by O3 and O6, with a 5 s limit. On timeout it returns the best solution found and its gap. Heater recipes always carry an integer `m_j` (A17), so a plan with an eligible heater is a MILP under the same limit. Every stage's plan is polished: an LP holds the stage objective at its value and minimizes Σx, so the tie-break applies at LP precision (a heater's boiler runs only as hard as needed, and a free capped import is not processed into surplus product, A32). A MILP plan is polished with its integer values fixed and 1e-10 relative room on the stage objective, and a plan whose counts fail at LP precision is re-solved with a 1e-10 MIP feasibility tolerance.

### 3.5 Failure modes

| Case                                    | Detection                                | What the user sees                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target unreachable                      | Backward reachability before solving     | "Nothing can produce X", with the closest disabled recipes that would fix it                                                                                                |
| Infeasible                              | HiGHS status                             | Elastic re-solve. Reports the minimal relaxation: "needs 3.2 more pure Siterite nodes", "needs 30/min more Coal than its limit" or "needs 40/min more imported Steel Beam". |
| Unbounded                               | HiGHS status (O5 with unlimited sources) | Name the direction and ask for a cap. Sanity cap of 1e7/min.                                                                                                                |
| Numerical / lexicographic infeasibility | Status or residual > 1e-6                | Automatically retry with 10× tolerance and warn                                                                                                                             |
| MILP timeout                            | Time limit                               | Best solution found, plus its gap                                                                                                                                           |

### 3.6 Which recipes a plan may use

A factory's recipes are the world's toggles, then its own toggles, then its tweaks, then the filters below.

- **Tweaks (A35)** are an ordered list made from the flowchart: `ban` (a recipe off), `swap` (one off, another on) and `import` (the item becomes an uncapped unassigned import). Later ones win. They are ordinary request inputs, so a tweaked plan is still a checked solve. Undo drops the last one.
- **Max tier (A23)** is a hard limit: a recipe above it stays out even when it is turned on. Alternates are off until turned on.
- **Leftover fluids (A39).** With "Avoid fluid byproducts" on (the app's default; the solver's is off), no fluid may be left over as surplus except Steam, Flue Gas and Energetic Dark Matter (`DUMPABLE_FLUIDS`). Those surplus columns are held at 0. When that leaves no plan, the elastic re-solve names the fluid and how much is left over, with a one-click fix that turns the setting off for that factory.
- **Reachability (A74).** Recipes that can't be fed from raw resources and imports are left out before solving. A loop that needs its own product to start (a Terrarium and Hatchery breeding slugs) counts as reachable when it returns more of the item than it takes. Such loops join a plan only when a wanted item can't be made without them, so an ordinary plan never grows a slug farm to save ore. The plan then lists in `starters` what to bring once ("Needs starter Lime Slugs."). An import capped at 0 is not a source. Four egg and slug recipes that lean on the placeholder Gourmet Meal are excluded in `overrides.json`, to be looked at again when a mod version finishes it.

---

## 4. World layer: factories, groups, links

### 4.1 Domain model

| Entity    | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Notes                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `World`   | `factories[]`, `groups[]`, `links[]`, `defaults` (recipe toggles, objective stack, tolerance), `nodePool` (from `nodes.csv`, editable), `meta` (`v`, `dataHash`)                                                                                                                                                                                                                                                                                                   | One per game save. This is the root of all state and of the share payload.             |
| `Group`   | `id`, `name`, `parentId?`, `collapsed`                                                                                                                                                                                                                                                                                                                                                                                                                             | Nestable folders. No solve semantics. Shown as one aggregated node in the outer graph. |
| `Factory` | `id`, `name`, `groupId?`, `request` (targets, objectives, tolerance, toggles that inherit `defaults` with per-factory overrides; recipe toggles are a per-recipe on/off map over the world's, plus a max-tier filter, A23), `unassignedImports[]`, `resources` (per raw resource: on/off and a max rate, A33), `priority` (unused: always 0, and nothing reads it), `notes`, `tweaks[]` (A35), `manual?` (A36), `built?` (A44), `parentId?` and `collapsed?` (A49) | Leaf. Each one is solved by the factory layer.                                         |
| `Link`    | `id`, `from` (factory), `to` (factory), `item`, `mode` (`fixed` with a rate, or `pull`), `transport?` (`belt`, `pipe`, `train`, `truck`, `drone`, `unspecified`, plus a tier), `nested?` (A50)                                                                                                                                                                                                                                                                     | Directed and single-item. Several links between the same pair are allowed.             |

In this model, a factory's **exports** are its targets plus its surplus `z`. A link can draw from either. Its **imports** are the incoming links plus any unassigned imports.

### 4.2 Link semantics

| Mode               | Effect on the consumer                                                                        | Effect on the producer     |
| ------------------ | --------------------------------------------------------------------------------------------- | -------------------------- |
| `fixed` (rate _q_) | `importCap_i += q`                                                                            | `demand_i += q`            |
| `pull`             | `importCap_i = ∞` from this link. The resolved rate _q_ is the consumer's actual `s_i` share. | `demand_i += q` (resolved) |

**Links add demand (A21).** A link's rate counts as demand on its producer, so a producer's surplus is what nobody asked for. A fixed link ships its rate whatever the consumer uses; what it doesn't use is the consumer's surplus. The one draw on surplus is a parent's on its sub-factories (§4.9).

**Sharing (A20).** A consumer's import of an item is split over its sources: fixed links first (by id, each up to its rate), then held pull links, then the other pull links in equal shares; unassigned imports supply the rest. A pull link's resolved rate is its share.

**Split targets and held builds [A92].** A target has two rates: **For links** and **Kept**. Links draw only on For links, so a producer makes `max(For links, Σ q) + Kept` of the item; Kept is never exported, and For links that no link takes is **spare** (surplus on the source, R7). A built factory under **Hold** (the default world setting) caps its pull links at its built For links rate, less its fixed links, shared by request; the excess is a short link and a world **shortfall**. Under **Grow** it adapts as any producer does. A consumer with a held link and another pull link for the item draws on the held one first. `WorldResult.shortfalls` lists one row per held factory and item, with its consumers, the factories downstream that feel it and the held ones upstream. "Scale up" lets the factory and its held upstream grow (`built.grow`) until it is marked again; "Add site" adds a factory with a pull link to each consumer.

**Fixed links on a held build (A104).** A held factory's links of a part may take at most its cap: the build's outputs less Kept, or, when the built recipes make more of the part than that, all they leave over. Fixed links come first and share the cap by rate; pull links share what is left. The consumer still plans on the link's full rate, so its build check reports the missing input. In the app, saving a link that takes a held factory past its cap asks first: proceed and scale up in one undo step, or cancel.

### 4.3 World resolution algorithm

1. Build the factory dependency graph from links, and compute strongly connected components (SCCs) over the `pull` edges.
2. Solve the SCCs in **reverse topological order**, consumers first, so pull demand propagates upstream. `fixed` links impose no ordering.
3. For an SCC with more than one factory (a pull cycle), use fixed-point iteration: solve its members in turn, update the pull rates, and stop when every rate changes by less than 1e-6 relative. The limit is 25 iterations. If it doesn't converge, report the cycle and ask the user to make one of its links `fixed`.
4. Upstream infeasibility does **not** stop the world solve. The factory reports its diagnostic and delivers nothing: its outgoing links are **short** by their full rate and its targets leave the ledger. Its consumers are solved as if the links deliver (A22).
5. **Parallel solves (S2).** Within a pass a factory starts once the factories it waits for (its pull consumers and sub-factories) have finished, with up to `concurrency` solves at once; the web app sends them to a pool of up to 4 workers (cores − 1). Results commit in the fixed solve order and identical requests share one solve, so the output is the same at any concurrency (tested at 1 and 4).
6. **Caching.** Each factory result is memoized by `hash(modelHash, effectiveRequest, resolvedLinkRates)`; the effective request carries the node pool and the resource limits. After an edit, only that factory and its upstream pull dependents re-solve.

### 4.4 Shared node pool

- `nodePool` is the map-wide count of nodes for each (resource, purity) and of fracking sites.
- Every factory may use up to the whole pool. The world ledger adds up usage across factories and **flags over-allocation** for each node class. That makes results deterministic and independent of order.
- **Resource limits** (A33) narrow one factory: one row per raw resource, whatever extracts it, with a checkbox to turn it off and, for node-limited resources, a maximum rate (items/min or m³/min). Unlimited resources (Water, Air, Excited Photonic Matter) only turn on and off. A helper, "allocate remaining", sets each limit to what the pool can extract minus what every other factory currently extracts.
- **[A9]** Strictly enforcing the map limit across factories would need the joint solve (§4.6). In v1 an over-allocation is a visible warning, not a constraint.

### 4.5 World analytics

| View                                      | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Item ledger** (save-wide and per group) | For each item: produced, consumed, imported, exported, **surplus or available supply**, **unmet demand** (unassigned imports plus short links), and overproduction (surplus that no link takes)                                                                                                                                                                                                                                                                                                                 |
| **Factory table**                         | Status (ok, infeasible, short), targets met, imports and exports, power draw and generation, nodes used, machine count                                                                                                                                                                                                                                                                                                                                                                                          |
| **Link table**                            | Item, rate requested vs delivered, mode, transport. Belt or pipe count = `ceil(rate / capacity)`, using belt capacities from the dataset (60…1200/min) and 300 or 600 m³/min for pipes **[A10]**. Transport is hidden behind `SHOW_TRANSPORT`; train, truck and drone are labels only.                                                                                                                                                                                                                          |
| **Power**                                 | Consumption and generation per factory and group, plus the save total. Net balance on the single grid **[A8]**. "Size power plant" sets a power factory's `MW` target to the current deficit.                                                                                                                                                                                                                                                                                                                   |
| **Nodes**                                 | Map pool vs usage per (resource, purity), by factory, with over-allocation highlighted                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Outer graph**                           | Factories and groups as nodes, with badges for status, power and nodes. Edges are links, grouped per factory pair and labeled by item and rate. Each card has one port per part it takes or ships; unmet imports are red input ports; outputs run in bands, parts for links, then byproducts, then Kept-only targets, folding into a "…" port past 8 (§12.5). **Item trace:** pick an item to highlight every factory and link that touches it. A collapsed group shows only the flows that cross its boundary. |

**Group aggregation** is defined recursively: a group's ledger, power and node usage equal the sum over its descendants. Links between factories inside the same group are internal and are hidden when the group is collapsed.

### 4.6 Considered and deferred: joint world optimization

The alternative is one block LP over all factories, coupled by link-flow variables and a shared node-pool constraint. It would enforce map limits exactly and could choose where production happens. It is deferred because:

- per-factory objective stacks don't combine cleanly;
- it changes every factory whenever one edit is made;
- the model grows with the number of factories, and MILP objectives get much slower.

It stays in PLAN's backlog as an opt-in "optimize world" action that reuses the same model builder in block form.

### 4.7 Manual factories

A factory in manual mode (A36) is not solved. Its plan is a list of recipe groups with fractional machine counts, frozen from the last solved plan and edited by hand (the frozen list plus an ordered edit list, which is also the undo history). World resolution computes it by arithmetic, in the factory's usual place in the solve order:

- Flows are count × per-machine rate. Heaters (A17) burn fuel and emit exhaust for ⌈count⌉ heaters; the boiler pair runs at the count.
- An item the plan consumes more of than it makes is imported. What its import caps (unassigned imports and incoming links, a pull link uncapped) do not cover is **missing**: drawn as Missing nodes, counted as unmet demand in the ledger, and reported as a `manual-short` warning.
- An item it makes more of than it consumes goes to its Kept targets first, then its outgoing links in id order, each up to what it asks, then its For links targets (A92); the rest is surplus. A link that gets less than it asks is short, so its consumer is short (§4.2 as for a failed producer).
- Power, node use and extraction follow the same arithmetic. Node use is fractional.

The result has the shape of a solve result, so ledgers, the flowchart and the tables need nothing new, but it is labelled "manual, not solver-checked": the solver's result checks (CLAUDE.md) apply to solves only. Linked import costs (A18) treat a manual producer as having no marginal cost, so its consumers fall back to standalone costing.

### 4.8 Build marks ("Matches in-game build")

A factory can be marked as built (A44): "Mark as built" stores a snapshot of its current plan in `Factory.built`. The snapshot holds the plan as recipe groups with fractional machine counts (the same entries manual mode freezes), the boundary flows at that moment (what it imported and what it delivered to targets and links), the data hash, the time it was marked, and fingerprints of the factory's own settings, the world defaults and its link boundary. Marking again replaces the snapshot; "Mark every factory as built" marks each factory that has a plan. Marking never changes the factory's mode.

Every world resolution checks each marked factory against its snapshot once the world is resolved, by arithmetic only:

- **Can it still run as built?** The built entries are run through the manual-mode arithmetic (§4.7) under today's request: today's targets and link demand, today's unassigned import caps, a fixed link capped at what it delivers, and a pull link uncapped unless its producer failed, is manual or is held (A92; then capped at what it delivers). A pull producer that is not held adapts to what it is asked, so its own flags, not its consumers', report whether it can.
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

### 4.9 Nested factories

A factory can sit inside another (A45, A49): `Factory.parentId` names its parent, to any depth and never in a cycle. Groups stay plain folders beside it. A sub-factory is still solved on its own; nesting only adds wiring, ordering and totals.

- **Wiring (A50).** Nesting a factory adds a pull link from it to its parent for each of its target items, marked `nested`; so does a new target item later. The links are ordinary links: editing one makes it the user's, and un-nesting removes only those still marked. What a sub-factory sends its parent counts toward its own target of that item, so it makes the larger of the two, not their sum.
- **Surplus (A51).** A parent may also draw on its sub-factories' surplus with no link: each sub-factory's leftover items (power aside) are extra import caps for the parent, drawn after fixed links and before pull links. A draw shows as a link result with mode `surplus` and id `surplus:<child>:<item>`. A parent comes after its sub-factories in the solve order, and their pull links put it first, so a family is a cycle the §4.3 sweep settles.
- **Totals (A52).** A parent's result carries its sub-factories, its totals with everything below it ("with sub-factories"), and the worst build state among the marked factories in its subtree.
- **Views (A53).** The view path holds the chain of parents, so Esc and the breadcrumb step back one level at a time. A parent's flowchart draws each sub-factory as one box, with what it sends and takes as lines to the parent's recipes; double-click opens it. The world canvas draws a parent with sub-factories as a frame around them, or, collapsed, as one node with only the flows crossing its subtree.

### 4.10 Modeler files

Satisfactory Modeler saves (`.sfmd`, M14, A37) are read and written by `@sps/world`; the solver worker runs both, since an import sizes the save with the LP and an export lays out flowcharts.

- **Sizing (A56).** Most nodes in a real Modeler save have no `Max`: Modeler sizes them from the flow. The import sizes them too, with one LP over the whole save (`sizeNetwork` in `@sps/solver`). Recipe nodes are machines, capped by their `Max`; a Dimensional Depot with a `Max` takes `Max` × its capacity; splitters, mergers and Outpost ports carry items through; resource nodes and unconnected inputs supply freely; sinks take anything. Three passes: capped machines as close to their cap as the wiring allows, then the least overflow on connected outputs (so a capped source's output is carried downstream), then the fewest uncapped machines. A node the passes leave at zero is listed in the report.
- **Import (A57).** One factory per Outpost, nested as the Outposts are (W2); a lone top-level Outpost with no nodes or ports of its own, a wrapper such as the export's "World", is unwrapped, and nodes outside every Outpost get a factory of their own. Each factory is in manual mode with its recipe nodes as the frozen plan (several nodes of one recipe add up), and is marked as built once the imported world resolves (A44). Items made in one factory and used in another, traced through logistics and ports, become pull links. A factory's targets are its net outputs less what the sized flows send to other factories (manual plans serve targets before links, A36); what it takes that no link brings becomes an uncapped unassigned import. Modular Miner rows, disposal stacks, unknown names and Modeler-only settings are listed in the report, and logistics nodes are counted there.
- **Export (A58, A59).** One factory is one Outpost; the world is one "World" Outpost holding an Outpost per factory, nested by parent and wired along the links, through the Outposts' ports when two factories sit in different Outposts. Each recipe group is a node named by its recipe, at its spot in our flowchart layout, with an input for each flowchart line; byproducts leave through output ports. Every recipe node carries our recipe and exact count in an extra `Sps` field, which the import reads back. The file is set to Modeler's Manual calculator, which solves one linear system: at each junction (belts, Splurgers and Outpost ports joining makers and takers of an item) what is made equals what is taken, and each `Max` fixes a count. So a `Max` goes only on the smallest set of nodes that fixes every other count (A59); a junction where several makers feed several takers meets at a Splurger, and a junction our plan leaves unbalanced (a manual plan) gets an Outpost port for the difference. Our own extractors (the miner model's routes) are written as Modeler's miner of the resource, counted in parts per minute; a fluid they take leaves through an output port, and a processed route's products come in through an input port.

---

## 5. Solver choice

| Option                           | Pros                                                                                          | Cons                                                       | Verdict       |
| -------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------- |
| **HiGHS via WASM** (`highs` npm) | Top-tier open-source LP/MILP, presolve, reliable status codes, MIT license, about 2.6 MB WASM | Large first download (lazy-loaded in a worker)             | **Chosen**    |
| javascript-lp-solver             | Tiny                                                                                          | Naive simplex, fragile numerics, weak MILP and diagnostics | Rejected      |
| glpk.js                          | Mature                                                                                        | GPL license, slower MILP                                   | Fallback only |
| Backend service                  | Any solver                                                                                    | Hosting, latency, and it breaks offline and static sharing | Not needed    |

**Performance.** One factory model is about 1.3k columns × 450 rows before pruning, and a few hundred after reverse-reachability pruning, which also lets self-sustaining breeding loops run from a starter **[A74]**. A lexicographic stage takes 10–100 ms **[A7]**. A world of 30 factories cold-solves in about 3 s, and a single edit re-solves only the dirty factories. The solver runs in a Web Worker, with a pool of up to 4 more (cores − 1) for factories that don't wait on each other (§4.3).

The backend passes HiGHS the model as column and row arrays (`toLpArrays`), in a fixed order that a test pins, because tied plans depend on it **[A94]**. `createSolver(model, backend)` keeps the per-model indexes and the embodied import costs between solves **[A110]**.

The `LpBackend` interface (`solve(model, options) → {status, x, duals, objective}`) is injected, so tests run in Node against the same code.

---

## 6. Data pipeline

```
game_data.json ─┐   (mod-versions/<version>/, once per version, A111;
                │    with its corrections.json and in-game-checks.json, A114)
nodes.csv ──────┼─► parse (rationals) ─► normalize (per-min, signs, IDs, MultiMachine, MW pseudo-item)
miner-model.json┤        ─► generate extraction routes ─► validate ─► model.json + report.md
overrides.json ─┘                                              └─ build fails on any error
```

| Validation                                                           | Severity                 |
| -------------------------------------------------------------------- | ------------------------ |
| zod schema, parts referenced but undefined, unparseable numbers      | error                    |
| `nodes.csv` resources map to parts; counts are non-negative integers | error                    |
| Machines resolve; batch time > 0; fluid magnitude check              | error                    |
| Free-lunch loop LPs (§3.2), see below                                | error unless whitelisted |
| Generated routes differ from dataset rows at 0 boosters              | error unless whitelisted |
| A correction that names nothing or changes nothing (A114)            | error                    |
| A rate differs from its version's in-game check (A114)               | error                    |
| Swapped power pair, unused parts, duplicate names                    | warning                  |

Output (`data/generated/<version>/` for each mod version, git-ignored, built by `pnpm build:data` and in CI): `model.json` holds `items[]` (including `MW` and virtual targets), `machines[]` (each with its build cost, TI-1, A100), `recipes[]` (node-limited extraction recipes carry `node`; generated miner routes carry `route`), `nodes[]` (id, resource, purity, map count, NNE), `beltCapacities[]` and `meta`; `report.md` is the human-readable build report.

**Free-lunch check.** Two LPs over recipes that have inputs and draw on no node, each recipe's activity ≤ 1 and every item's net ≥ 0: (1) maximize net item output with grid power available, (2) maximize net power with machine draw counted. A positive optimum fails the build. The data package cannot depend on the solver (§7), so the check is `findFreeLunch` in `@sps/solver` and `pnpm build:data` (`tooling/build-data.ts`) runs it after `buildModel`.

---

## 7. Module boundaries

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

**Code layout.** The factory solver is split by stage under `packages/solver/src/factory/`: `rows`, `stages`, `costs`, `prunes`, `checks` and `constants`, with `solve.ts` as the entry. The CLIs (`pnpm world`, `pnpm solve`) read a world file, `-` for stdin or a share link, and `--summary` prints a compact result; `pnpm cli:bundle` builds a standalone `dist-cli/sps.mjs`. §11 covers the web app.

---

## 8. Tech stack

| Concern              | Choice                                                                                                                                                                                                                                                                   | Justification                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Language / monorepo  | TypeScript (strict), pnpm workspaces                                                                                                                                                                                                                                     | Shared types end to end                                              |
| Build                | Vite                                                                                                                                                                                                                                                                     | WASM and worker support, fast dev server                             |
| UI                   | React 19                                                                                                                                                                                                                                                                 | Ecosystem for graph and table components                             |
| State                | Zustand. The store **is** the `World` document.                                                                                                                                                                                                                          | The state doubles as the save/share payload                          |
| Graphs (both layers) | React Flow (@xyflow/react) + ELK.js (layered, in a worker)                                                                                                                                                                                                               | Interactive, handles cycles. ELK compound nodes cover nested groups. |
| Tables               | TanStack Table                                                                                                                                                                                                                                                           | Ledgers, factory, link and recipe tables                             |
| Styling              | Tailwind                                                                                                                                                                                                                                                                 |                                                                      |
| Persistence          | Autosave to localStorage (save slots, try/catch), `.json` export/import as the main format, URL hash (deflate-raw, A108) when the compressed payload is under 8 KB, otherwise prompt to export. Payload carries `v` and `dataHash`.                                      | Full saves can be large                                              |
| Tests                | Vitest, fast-check, Playwright                                                                                                                                                                                                                                           |                                                                      |
| CI / deploy          | GitHub Actions → GitHub Pages. PRs run lint, typecheck, tests, and build and e2e when code changed; `main` builds, bundles the CLI and deploys; stale runs are cancelled. Dependabot opens at most one grouped npm PR and one GitHub Actions PR a month, majors included |                                                                      |

---

## 9. Testing strategy

| Layer                                                | Tests                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parsing / normalization                              | Table-driven rationals; Iron Plate snapshot (30 in → 20 out, 4 MW); generator recipe outputs the right `MW`                                                                                                                                                                                                                                                                               |
| Miner model                                          | Pure Montanion + Slime → 900 on each belt; generated routes match dataset rows at 0 boosters (except whitelisted ones)                                                                                                                                                                                                                                                                    |
| Solver **properties** (fast-check)                   | Item balance within 1e-6; all variables ≥ −1e-9; nodes ≤ budget; resources ≤ limit; disabled recipes unused; lexicographic stages respect tolerance; scaling linearity                                                                                                                                                                                                                    |
| Solver **golden**                                    | `fixtures/golden/*.json`: vanilla-mini cases you can check in satisfactory-tools, SF+ cases checked in game, and cases on a new world's settings (`newWorld`), so a change to a default or a clean-up cap moves one (A113). A case may name its `modVersion`                                                                                                                              |
| World **properties** (random worlds, DAG and cyclic) | **Conservation:** for each item, world surplus = Σ factory surplus − Σ link deliveries drawn from surplus. Each link's delivered rate ≤ requested, and equals it when the producer is feasible. Group aggregates = Σ descendants. Pull resolution reaches a fixed point; a `fixed` link never changes a producer's other targets, and is used up before its item is made or pulled (A99). |
| World **scenarios**                                  | Linear chain A→B→C (pull); diamond; a 2-factory pull cycle that converges; a non-convergent cycle reports the cycle; infeasible upstream marks links short; node over-allocation flagged; power deficit and "size power plant" closing it                                                                                                                                                 |
| The played world                                     | Charles's save solves with no error on every mod version (A113)                                                                                                                                                                                                                                                                                                                           |
| Parts lists                                          | Each version still makes every part in `fixtures/parts/` (A113)                                                                                                                                                                                                                                                                                                                           |
| World caching                                        | Editing one factory re-solves only it and its upstream pull dependents (count the calls to `solveFactory`)                                                                                                                                                                                                                                                                                |
| Graph                                                | Edge rates conserve per node; deterministic layout; collapsed group shows only boundary flows; the layout score (§12.3)                                                                                                                                                                                                                                                                   |
| Persistence                                          | Round trip World → JSON/URL → World is deep-equal; version migration; dataHash mismatch warns; mod version switch (A111)                                                                                                                                                                                                                                                                  |
| E2E (Playwright)                                     | Create 2 factories → link → upstream target updates → ledger shows surplus → drill into factory → toggle alternate → back to world → export → import                                                                                                                                                                                                                                      |
| Performance                                          | One SF+ factory with 5 targets and a 3-stage stack solves in < 1 s (Node). A 30-factory world cold-solves in < 5 s.                                                                                                                                                                                                                                                                       |

---

## 10. Open assumptions and risks

What is still unverified or can still go wrong. A row leaves this table when it is settled; its line in `DECISIONS.md` stays.

| Id       | Open point                                                                                                                                                       | Until then                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A114     | 2026.4.842's halved Smelter Module slurry comes from the patch notes, not the game or the mod files                                                              | `corrections.json`; Charles checks them in game                               |
| A3       | The Smelter Module's malus is taken to be 0.5, like the Crusher's                                                                                                | One value in `miner-model.json`                                               |
| A4       | A Crusher or Smelter Module is taken to work with a fluid on every ore                                                                                           | A flag in `miner-model.json`                                                  |
| A6       | A fracking site gives 1500 m³/min. Chlorine clusters look nearer 900, and oil site counts differ (3 in the sheet, 2 on the map)                                  | `site_rate_m3_min` per resource in `nodes.csv`                                |
| R1       | The booster modules' power draw. The mod files give the Half Booster 7.5 MW and the Full Booster 10 MW, plus up to 10 and 20 MW that vary by a rule not read yet | Counted as 0 (`boosterPowerMW`)                                               |
| A11      | No Fluid-Smelter machine in the dataset, so those routes use the Fluid-Crusher's power, 5 MW too much by the mod files, and its build cost                       | One entry in `miner-model.json`                                               |
| A12      | The Alien Power Augmenter's grid-wide boost is left out                                                                                                          | Its 500 MW base in `overrides.json`                                           |
| A2       | `IgnoreInputMultiplier` and `SpaceElevatorMultiplier` have no known meaning                                                                                      | Ignored                                                                       |
| A10      | Pipe capacities aren't in the dataset                                                                                                                            | 300 and 600 m³/min                                                            |
| A100     | Negative build amounts are read as sign slips                                                                                                                    | The report lists every machine it applies to                                  |
| R2       | Node counts may lag the mod's map, and one node sheet serves every version (A111)                                                                                | `nodes.csv` is editable; a changed count makes it a per-version file          |
| A9       | Factories together may use more nodes than the map has                                                                                                           | Flagged in the Nodes panel; a joint solve is in the backlog                   |
| A98      | Below the best drill, a factory may plan more miners than a node class has, since the pool counts shares                                                         | Its Nodes table flags it                                                      |
| A8       | The save is one power grid                                                                                                                                       | Several grids are in the backlog                                              |
| R3       | Node use is fractional unless whole machines is on                                                                                                               | The setting                                                                   |
| R4       | A pull cycle may not settle                                                                                                                                      | An iteration limit, a report naming the cycle, and the advice to fix one link |
| A34, A73 | The clean-up limits (1% of a machine, 1% on an objective, 10% for byproduct farms) are judgement calls                                                           | Constants in the solver; the app-default goldens move with them               |
| A56, A58 | How Modeler sizes open nodes, and whether it keeps our `Sps` field on saving, is inferred from its behaviour                                                     | Inferred counts are listed in the import notice                               |
| A107     | The ore band tells steps apart by product name (Ingot, Billet, Molten)                                                                                           | Check `band.ts` when a mod version renames them                               |

---

## 11. Web app

React over one Zustand store that holds the `World`. Everything a person sets about their plans is in the `World`; how the app looks to them (theme, open panels, table or graph, pan and zoom) is a browser preference (`sps:pref:*`, in try/catch).

### 11.1 Screens and navigation

- **Two screens.** The world canvas is home; a factory opens to its own view. The view is a path of factory ids from the outermost in, so a sub-factory opens inside its parent **[A42]**.
- **Esc** steps back one thing at a time: out of a text field, then the last opened layer (a pop-up, a selection, a drawer), then one level up the path. A menu or dialog that handles Esc itself keeps it.
- **Top bar [A38].** The breadcrumb (its last crumb switches factory), undo and redo, quick search (Ctrl+K), the SF+ version picker, the File menu and the theme switch. It keeps one line above 720 px.
- **Undo** covers every edit of the `World`: up to 100 steps, edits within 600 ms merged (Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z, outside text fields).
- **Shortcuts** work outside text fields and dialogs: F fits the flowchart, M switches Solver and Manual, / goes to the recipe filter. Buttons name their key.
- **Simple mode [A72]** is a second page, `simple/index.html`, showing the same `FactoryView` for a world kept to one factory, with saves of its own (`sps:simple:`).

### 11.2 Factory view

Results come first, with the settings in a sidebar beside them **[A77]**. Under 1100 px the sidebar is a drawer over the plan.

**Toolbar and headline.** One row holds the Solver/Manual switch, the Build, Sub-factories and Tweaks buttons, and a Both/Graph/Table switch. Each button's panel starts open only while it is in use (marked, nested, tweaked) and then stays as the user left it. The headline numbers are one line; the objective value is a tooltip on the status.

**Diagnostics [A30].** Each shows a headline, the solver's own message and one-click fixes: turn on a closest recipe, import what is short, raise a limit (rounded up to 3 significant digits so it closes the gap). Fixes are ordinary edits. World diagnostics open the factory, link or panel concerned, and a running solve shows "Solving <factory> (k of n)".

**Sidebar.** Targets, Recipes, Imports, Resource limits, and "Objectives and options", each a folding card that remembers its state; the last one's header names the objective order **[A106]**. A value from the world's defaults has a "world default" badge, and an override a ↺ reset. An Advanced block holds tolerance, the miner fluid settings, component grouping and whole machines, with a dot when something in it was changed.

- _Targets_ have For links and Kept rates (§4.2) under one row of headings. The picker lists the items that standard recipes can make from raw resources at the max tier **[A95]**; a line says how many it leaves out, and naming one of those says which tier it needs. Alternates don't count, since they are off by default. An offered item can still fail to plan, and the plan then says why.
- _Max tier_ offers T1 to T10 and No limit; "T6" stores the highest dataset tier of major 6.

**Plan stats and tables [A78].** In order: Targets, Raw resources, Missing inputs, Imports, Surplus and byproducts, Nodes, Power, then the Recipes, Items and Machines tabs. Long or secondary sections start folded, with their row count; picking one of their rows in the flowchart opens them. `pnpm solve` prints the same sections, from the same `summarizePlan`.

- _Recipes_ are in production order (`productionOrder` in graph): a recipe's depth is the longest chain of plan recipes feeding it, and loops break at their weakest line. A chip shows only the alternates.
- _Machines_ lists each building to place with its cost, and folded below it the materials to build **[A100]**. A factory marked as built also gets To expand, per recipe group.
- "Stats for" picks what the stats sum over **[A81]**: the open factory with its sub-factories (the default), it alone, the selected box with or without what is below it, or the whole world. A link with both ends inside nets out. The Recipes and Items tabs and the flowchart stay the open factory's.

**Suggested imports [A91].** For each part one box makes and another uses, the plan's graph gives what only that part needs. A part is suggested when that is at least 20% of the plan's boxes, or 2 raw resources nothing else extracts; the top 3 show. Opening the list re-solves the factory with each imported, for the exact recipes, machines and resources saved.

### 11.3 World view

**Canvas and Add factory.** Add factory is docked above the canvas **[A79]**. A world with no targets or links shows a start card: open the sample, or import a file. One status chip sums up the world, failures and a power deficit first **[A75]**; a factory with no targets, links or machines is `empty`.

**Panels.** The tab row under the canvas holds the ledger, factories, links, Shortfalls, Spare, power, nodes and groups; it starts collapsed. The Factories table is read-only, with Open and a menu (name, group, parent, delete) per row. "Mark every factory as built" is in the ⋯ menu.

- _Shortfalls_ (§4.2) offers Scale up and Add site, or for a fixed link "Lower link to N/min", each with a preview that re-solves the world.
- _Spare_ **[A105]** lists every part, 0.01/min or more, that no link takes: an untaken For links rate, or a byproduct's surplus. "Link…" opens the link editor on it.

**Link editor [A102].** The part comes from what the source makes, with what is available beside it, or from "Other…" over every part. Dragging from or to a port fills it in. A new link of a part with some to spare starts fixed at that amount, rounded down to 0.01/min; otherwise it starts as pull. A link that would outgrow a held build asks first (§4.2).

**Miner support [A71].** When factories get miner fluid supplied from outside, one click makes (or reuses, by name) a "Miner support" factory with a pull link to each, per fluid.

### 11.4 Saves, sharing and versions

- **Saves [A28].** Local storage holds an autosave written on every edit, one backup and up to 10 named slots. Opening anything else (a link, a file, a slot, a new world) keeps the replaced world as the backup, so Undo or "Restore previous world" brings it back.
- **New world [A70]** starts from the current settings, an empty world or the sample, after an optional save. `meta.name` shows in the top bar and names saves.
- **Data changes.** A save carries its `dataHash` (§6). When the world's own mod version now builds to another hash, the app says so once and still loads.
- **Share links [A108]** are `#z=` plus the compact World JSON through the browser's `deflate-raw`, in base64url, offered under 8 KB; above that the file export is the way. Older `#w=` links (lz-string) still open, here and in the CLIs. The link leaves the address bar once loaded.
- **Sharing one factory [A29]** makes a one-factory world with the same defaults and node pool. An incoming fixed link becomes import cap, a pull link an uncapped import, an outgoing link a target.
- **Copies [A109].** There is no server: a world moves by link or file. `meta.worldId` marks copies of one world and `meta.savedAt` each edit. Opening a copy of the open world asks: Replace, Keep both or Cancel, with both times shown. Clocks may be wrong, so the user decides.
- **Mod version [A111].** The SF+ picker switches a world in one undo step and every factory re-solves. What names a recipe the new version lacks (toggles, tweaks, manual groups, area moves) is dropped and listed. A manual factory keeps its counts, with a note naming the recipes that changed; build marks stay and their flags report the change. New worlds start on the newest version. A world naming a version this build lacks opens on the newest, with a note.
- **Format.** `World.v` is 18. Each shape change bumps it and adds a migration with a test.

### 11.5 Numbers, icons and release

- **Numbers [A41].** Counts and rates round up, away from zero, to 4 decimals with thousands commas; tables add the exact mixed number when 4 decimals can't show it. The plan's stats, headline and flowchart are quieter: 1 to 2 decimals, "<0.01" for dust, the exact value on hover. "Precise numbers" brings 4 decimals back everywhere, and the CLIs always use them. `formatRate` and `formatExact` live in the solver; graph's copy of the rule is checked against them.
- **Icons [A38]** are Satisfactory Modeler's, used at Charles's request for personal, non-commercial use and published with a NOTICE that they aren't MIT. `tooling/import-icons.py` brings them in. A part without one shows its initial.
- **Accessibility [A31].** The main views are axe-clean against WCAG 2.1 A/AA in light and dark, with everything reachable by keyboard. Every e2e test fails on a console error.
- **Errors** are caught per area (app, view, canvas, flowchart), with Try again and an export of the world. A crashed solver worker fails its pending solves with a message.
- **Build stamp [A97].** The foot of the File menu shows the commit and build date.

### 11.6 Workers and caches

- One solver worker serves the open world's mod version and loads only that version's model. It resolves the whole world on each edit, with factory solves memoized, so a factory view shows the factory as solved in the world **[A27]**. Its pool is in §4.3.
- The newest 100 factory solves and 2,000 import costs are kept in IndexedDB per mod version, for the model's data hash **[A90]**, because costing imports is most of a cold solve. The build also stamps them with a hash of the solver package's code and the HiGHS release, so a solver fix that leaves the data alone starts them fresh. Without storage it starts cold.
- Flowchart layout runs in a worker of its own. Finished layouts are cached in memory and IndexedDB by a hash of the graph, the number format and the graph package's code.
- The factory view, quick search and world canvas load lazily. Switches for hidden features are in `apps/web/src/flags.ts`, and hover help in `help.ts`.

### 11.7 What must be visible

On a laptop window (1366×768) the first screen shows each view's own controls **[A103]**; `visibility.spec` checks these and a weekly sweep looks for more.

- The world canvas ends inside the window with the tab row below it (320 to 560 px tall); a panel opened by a tab, key or diagnostic scrolls into view. While a layout runs, its note holds the canvas's height.
- The flowchart is at least 360 px or half the window, and its zoom, fit and fullscreen buttons show on open. A pop-up stays inside the window. Picking a node marks its table row without scrolling the page; picking a row centres its node.
- The page never scrolls sideways: under 1180 px the world tables scroll inside their panel, and under 720 px the plan tables do. Elsewhere table headings stick below the top bar.
- Anything scrolled into view stops below the top bar. With reduced motion nothing animates.

---

## 12. Flowchart and world canvas

`packages/graph` turns results into graphs and lays them out with ELK; the web app only draws them.

### 12.1 From a plan to a graph

The solve gives totals per item, not who feeds whom. Each item's makers (recipes in node order, then its import) fill its takers (recipes, then target and byproduct) in turn, so every node conserves and an item has at most makers + takers − 1 lines **[A24]**. It is a drawing choice, not a routing plan. Rates are the plan's own per-recipe flows, so a heater's fuel follows whole heaters. Two things are drawn, not solved **[A107]**: an item's supply goes first to takers in its own or a later area, so byproduct water isn't drawn looping back; and a box that makes a fluid from nothing but power (a water extractor) is drawn once in each area it feeds, with that area's share, the pieces acting as one box.

### 12.2 Nodes and lines

- **Nodes [A101].** Each is a hexagon with vertices left and right, a solid fill in its kind's colour and white text: recipes orange, raw resources slate, imports blue, targets green, byproducts brown, missing inputs red, sub-factories teal, collapsed areas grey-blue. A raw input that feeds several stages carries an "N stages" badge **[A47]**.
- **Ports [A93].** Inputs meet the left side and outputs leave the right, evenly spread, the main product (the recipe's first output) in the middle.
- **Lines** run at right angles and are coloured by form: solid, fluid or gas. The gases are a list in `forms.ts`, since the dataset doesn't mark them **[A48]**. Weight is the rate on a log scale, 1.5 to 5 px. Byproduct lines are lighter and behind. Each has one label, icon and rate, centred on it.
- **Hover and click.** Hovering dims all but a node, its lines and their other ends. A click opens a pop-up with exact values and the tweak actions, until a click elsewhere, Esc or another selection.

### 12.3 Layout

ELK runs with a fixed seed, on node and label sizes estimated from text length, so a layout is deterministic **[A25]**. The engine is injected. A first, lighter pass without labels finds the port order; the second sweeps crossings in full with the labels in place. Settings depend on size **[A55]**: under 60 nodes a compaction pass pulls layers together; from 60 on it would add crossings, and only the faster placement (Brandes–Köpf) runs, to stay within 2 s. A small grouped chart is laid out with both placements and the cheaper is kept.

**Layout score [A43].** `layoutScore` counts crossings, bends, lines heading back, length, area and the smallest gap between boxes, and `cost = 10·crossings + 4·backEdges + bends + 0.001·length` **[A88]**. `fixtures/layout/scores.json` holds the numbers for fixed plans: small ones, the warp drive benchmark, and the warp drive and Ph2DepotA as the app opens them **[A113]**. No plan may get worse, and no gap may fall under 6 px. An improvement lowers the baseline in the same PR (`pnpm layout-score --update`); raising a number needs Charles's OK.

### 12.4 Areas

A plan of 15 or more boxes is drawn in framed areas, each with its name, machines, MW and the number of parts crossing its border, unless the factory turns grouping off **[A63]**. Each area is laid out on its own; the root then places them as blocks from left to right in production order, never wrapping, so a chart grows wider and scrolls. Areas come from the plan by default **[A87]**, or from part type (§2.7).

1. **Ore band [A107].** Mined solids, and the boxes they feed while these make `raw` items, up to the step that makes an ingot or billet; and every box that makes or uses a `Molten …` item. Up to 15 boxes it is one area. Bigger, it splits into lanes per metal when under 10% of its flow moves between lanes, else into Extraction and Smelting.
2. **Product lines.** Each other box goes with the product its main output ends up in; one that sends under 75% to a single line goes in Shared Parts, as do lines under 4 boxes. The final assembly is its own area.
3. **Pinch points.** With fewer than two lines, and inside a section over 15 boxes, the plan's post-dominator tree gives groups of 4 to 15 boxes that send out few parts. An area is named after what it sends out.

Targets go with the recipes that make them, imports and missing inputs with their largest taker, byproducts with their largest maker. `Factory.areas` keeps the factory's choices: grouping off, `by` part type, names and moved boxes **[A64]**. A name or move sticks while the plan keeps that area.

**Collapsing.** A collapsed area is one box with what crosses its border, laid out as a block of its own **[A76]**. A plan of more than 40 recipes opens with every area of 10 or more boxes collapsed, except the one with the targets **[A89]**. What is open then stays as the user leaves it until the plan's boxes or grouping change; it isn't saved.

### 12.5 World canvas

- **Groups and nests.** An open group, or a parent with sub-factories, is a frame around its members; collapsed, it is one node with its descendants' links and only what crosses its border **[A26, A53]**.
- **Cards [A80].** A card has one port per part, inputs left and outputs right. An unmet import is a red port. Outputs run in bands: parts for links, then byproducts, then Kept-only targets **[A96]**. Past 8 the rest fold into "…", Kept-only first; a linked port always shows.
- **Lines.** All links between two cards are one trunk with its parts and rates at the middle, fanning out to each port. ELK runs once to find the port order with the fewest crossings, then with the ports fixed.
- **Opening view.** A new layout is fitted to ELK's own bounds, never past 100% and never below 75%, where card text is 9 px; a bigger world opens at its top-left and Fit shows it all.
- A click on a card selects it and shows the raw resources it extracts. Item trace marks every factory, link and group that touches an item.

---

**Sources.** Fluid bonuses, the Crusher malus and `fluidBasePerMin` were derived from `game_data.json`. The miner formula is from `SFPMinerRates.h` (DerDoesewicht/PioneerProductionPlanner). Booster values are from the k-mods Production Planner changelog. Resource-well clusters are from `resourceWells.json` (Satisfactory-KMods/SatisfactoryPlusWiki). The world-layer feature set was modeled on satisfactory-factories.app (imports and exports between factories, flow visualization, power planning) and on the Outposts in Satisfactory Modeler.
