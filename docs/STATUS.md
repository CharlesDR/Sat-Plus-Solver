# Status

What is built today, compared with the Design in [`ARCHITECTURE.md`](ARCHITECTURE.md). This is a snapshot: each delivery overwrites it, in the same PR as the code.

- **Version:** `main` at `b94bcf7` (PR #91, 2026-12-28), deployed to https://charlesdr.github.io/BagelPlan/ by that commit's CI run. `World.v` is 18. Mod versions 2026.3.489, 2026.4.651, 2026.4.842 and 2026.4.858; new worlds start on 2026.4.858.
- **Last checked:** 2026-12-28, from the code, the test suite, and CI on PR #91 and `main`. Claude's container can't open the live site, so the deploy is checked through the CI run's deploy job. Anything not checked one of these ways is marked "not verified".

## Product sections

| Section                                  | State | Evidence and notes                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §P1 Purpose, principles and scope        | Built | The principles are checked through §T8 and §T10                                                                                                                                                                                                                     |
| §P2 Game data and mod versions           | Built | Data build, goldens, every-part test on every version. Data still open: Carbon Mesh is left out on 2026.4.842 (MV-5); §P2.5's Fuel-Powered Generator unlock is undecided (MV-7); pie and muffin outputs on 2026.4.651 are unconfirmed in game (MV-6)                |
| §P3 Mining and extraction                | Built | Miner-model tests and the route cross-check. Known defect BF-5                                                                                                                                                                                                      |
| §P4 Factory plans                        | Built | Solver property tests and goldens                                                                                                                                                                                                                                   |
| §P5 Objectives and plan clean-up         | Built | Solver property tests, objective tests, goldens at the app's defaults. Tolerance 0.01%–90%, default 0.01% (`packages/world/src/document.ts`)                                                                                                                        |
| §P6 Diagnostics                          | Built | Solver tests                                                                                                                                                                                                                                                        |
| §P7 World: factories, groups and links   | Built | World property tests and scenarios; e2e `world`, `nested`                                                                                                                                                                                                           |
| §P8 Nodes, power and world panels        | Built | World scenarios; e2e. Link transport is hidden behind `SHOW_TRANSPORT` (`apps/web/src/flags.ts`), as §P8.2 says                                                                                                                                                     |
| §P9 Manual factories and build marks     | Built | World tests; e2e `manual`, `build`                                                                                                                                                                                                                                  |
| §P10 Saves, sharing and versions         | Built | Persistence tests; e2e `saves`                                                                                                                                                                                                                                      |
| §P11 Satisfactory Modeler files          | Built | e2e `modeler`. Modeler's own handling of our files is inferred (A56, A58)                                                                                                                                                                                           |
| §P12 Screens                             | Built | e2e and `visibility.spec`                                                                                                                                                                                                                                           |
| §P13 Flowchart and world canvas          | Built | Graph tests, layout score, e2e `flowchart`, `areas`                                                                                                                                                                                                                 |
| §P14 BagelSolve: purpose and scope       | Built | In Charles's Modeler copy since 2026-12-22; code in `apps/modeler-addon` since PR #93. Automated tests for the batch and the leftovers only (§T11)                                                                                                                  |
| §P15 Optimal Solve                       | Built | Checked 2026-12-24 on the 104 outposts of Charles's save: 95 of 96 written plans matched Modeler exactly. Known limit: see below                                                                                                                                    |
| §P16 Add batch of parts, Clean up layout | Built | Built 2026-12-28 (MA-1, MA-2); group tree 2026-12-29; leftovers gathered on the right 2026-12-30 (MA-5). Clean-up checked in Modeler on every outpost of two of Charles's saves (all kept every number); batch tree checked in Modeler. Not verified by Charles yet |

## Known defects

- **BagelSolve, Priority Splitters.** The planner treats a Priority Splitter as one junction, but Modeler keeps a row per output belt. A plan that relies on a free connector on one output fails the read-back, and Apply undoes it. The one known case is the Brass outpost (526) in Charles's save.
- **BF-5.** A Smelter Module route with a fluid uses the Fluid-Crusher's power, 5 MW too high by the mod files, and its build cost (§P3.2, A11).

No live trials. No place found where the code differs from the Technical part; that was spot-checked, not checked in full.

## Checks

A pass stands until something it covers changes, including a dependency.

| Check                                                                | Latest result | When and where                                                                                       |
| -------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------- |
| Lint, typecheck, unit, property, golden, layout-score and data tests | Pass          | CI on PR #91 (`62771c1`, the tree now on `main`), 2026-12-28                                         |
| E2E (Playwright)                                                     | Pass          | CI on PR #91, 2026-12-28                                                                             |
| Data build and deploy                                                | Pass          | CI on `main` at `b94bcf7`, 2026-12-28                                                                |
| In-game checks (`in-game-checks.json`)                               | Pass          | 9 checks on 2026.4.651, read in game 2026-11-05. None on 2026.3.489, 2026.4.842 or 2026.4.858        |
| UI visibility sweep (§P12.5)                                         | Not run       | Last pass 2026-12-23, after PR #87. Since then PR #89 and PR #91 updated React Flow and Vite         |
| Assumptions in §T9.3                                                 | Not verified  | None of A114, A3, A4, A6, R1, A11, A12, A2, A10, A100, R2, A34/A73, A56/A58, A107 has been confirmed |
| Performance budgets (§T10)                                           | Pass          | `tooling/solve.test.ts` and `tooling/world.test.ts`, in CI on PR #91                                 |
