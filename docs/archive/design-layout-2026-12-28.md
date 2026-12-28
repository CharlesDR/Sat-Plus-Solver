# Design layout change, 2026-12-28

On 2026-12-28 (A116) `ARCHITECTURE.md` moved from sections numbered by subject (§1 to §12) to a Product part (§P1 to §P13) and a Technical part (§T1 to §T10), following the design-doc-control skill. This file maps the old numbers to the new ones and keeps the text the new layout dropped. Nothing here is needed for today's work.

## Old sections and where they went

A section that split goes to two places. Code comments were pointed at the technical one, and decision lines at the product one, except where a line is plainly about mechanism.

| Old section                                            | In code comments                                  | In decision lines |
| ------------------------------------------------------ | ------------------------------------------------- | ----------------- |
| §2.1 Inputs                                            | §T2.1                                             | §T2.1             |
| §2.2 Raw conventions → canonical form                  | §T2.2                                             | §T2.2             |
| §2.3 Extraction model                                  | §T3                                               | §P3               |
| §2.4 Tiers and alternate unlocks                       | §P2.3                                             | §P2.3             |
| §2.5 Build costs                                       | §P2.4                                             | §P2.4             |
| §2.6 Mod versions, corrections and in-game checks      | §T2.3                                             | §P2.5             |
| §2.7 Areas                                             | §P13.3                                            | §P13.3            |
| §3.1 Sets and variables                                | §T4.1                                             | §T4.1             |
| §3.2 Constraints                                       | §T4.2                                             | §T4.2             |
| §3.3 Objectives                                        | §T4.3                                             | §P5               |
| §3.4 Integer machine counts                            | §T4.4                                             | §P4.4             |
| §3.5 Failure modes                                     | §T4.5                                             | §P6               |
| §3.6 Which recipes a plan may use                      | §P4.1                                             | §P4.1             |
| §4.1 Domain model                                      | §T5.1                                             | §T5.1             |
| §4.2 Link semantics                                    | §P7.2                                             | §P7.2             |
| §4.3 World resolution algorithm                        | §T5.2                                             | §P7.4             |
| §4.4 Shared node pool                                  | §P8.1                                             | §P8.1             |
| §4.5 World analytics                                   | §P8.2                                             | §P8.2             |
| §4.6 Considered and deferred: joint world optimization | §P1.3                                             | §P1.3             |
| §4.7 Manual factories                                  | §P9.1                                             | §P9.1             |
| §4.8 Build marks ("Matches in-game build")             | §P9.2                                             | §P9.2             |
| §4.9 Nested factories                                  | §P7.3                                             | §P7.3             |
| §4.10 Modeler files                                    | §P11                                              | §P11              |
| §11.1 Screens and navigation                           | §P12.1                                            | §P12.1            |
| §11.2 Factory view                                     | §P12.2                                            | §P12.2            |
| §11.3 World view                                       | §P12.3                                            | §P12.3            |
| §11.4 Saves, sharing and versions                      | §P10                                              | §P10              |
| §11.5 Numbers, icons and release                       | §P12.4                                            | §P12.4            |
| §11.6 Workers and caches                               | §T6                                               | §T6               |
| §11.7 What must be visible                             | §P12.5                                            | §P12.5            |
| §12.1 From a plan to a graph                           | §P13.1                                            | §P13.1            |
| §12.2 Nodes and lines                                  | §P13.2                                            | §P13.2            |
| §12.3 Layout                                           | §T7                                               | §T7               |
| §12.4 Areas                                            | §P13.3                                            | §P13.3            |
| §12.5 World canvas                                     | §P13.4                                            | §P13.4            |
| Current state (read this first)                        | §T1, the index (`docs/README.md`) and `CLAUDE.md` |                   |

Ids in the old text (**[A17]** and the like) were dropped from the design, except the assumption ids in §T9.3. `DECISIONS.md` still has every line.

## Text the new layout dropped

### Old introduction

This file says how the planner works today, by subject. Tags such as **[A17]** name a decision; [`DECISIONS.md`](DECISIONS.md) has one line for each, with its date and reason. What is still open is in §10.

### §1 Decisions at a glance

The table summarised rules that each have one owning section now, with a short Why where someone might otherwise undo them.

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

### §4.6 Considered and deferred: joint world optimization

The alternative is one block LP over all factories, coupled by link-flow variables and a shared node-pool constraint. It would enforce map limits exactly and could choose where production happens. It is deferred because:

- per-factory objective stacks don't combine cleanly;
- it changes every factory whenever one edit is made;
- the model grows with the number of factories, and MILP objectives get much slower.

It stays in PLAN's backlog as an opt-in "optimize world" action that reuses the same model builder in block form.

The opt-in "optimize world" action is an Idea on the Plan.

### §5 Solver choice: the options weighed

| Option                           | Pros                                                                                          | Cons                                                       | Verdict       |
| -------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------- |
| **HiGHS via WASM** (`highs` npm) | Top-tier open-source LP/MILP, presolve, reliable status codes, MIT license, about 2.6 MB WASM | Large first download (lazy-loaded in a worker)             | **Chosen**    |
| javascript-lp-solver             | Tiny                                                                                          | Naive simplex, fragile numerics, weak MILP and diagnostics | Rejected      |
| glpk.js                          | Mature                                                                                        | GPL license, slower MILP                                   | Fallback only |
| Backend service                  | Any solver                                                                                    | Hosting, latency, and it breaks offline and static sharing | Not needed    |

### Measurements and examples

- From §3.3 Flow prune: the prune pass must keep a sliver that an earlier stage's optimum leans on, so plans could still show tiny flows (a miner at 0.00007 machines fed 0.0005/min of acid).
- From §3.3 Simplicity: the sample Frame Factory (Modular Frame 5/min, scarcity) ran 34 recipes, 15 of them below 1% of a machine, for 0.4% less scarcity than a 21-recipe plan.
- From §4.4: "In v1 an over-allocation is a visible warning, not a constraint."

### §10 preamble

What is still unverified or can still go wrong. A row leaves this table when it is settled; its line in `DECISIONS.md` stays.
