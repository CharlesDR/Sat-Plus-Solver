# Docs index

Read this first, then only the sections your task needs. The docs follow the design-doc-control skill: it says what each doc holds, when each changes, and what Charles approves.

## Where each doc is

These are the sources of truth. Any other copy, such as project memory, build-plan notes or PR text, is stale where it disagrees.

| Doc     | Where                                                                                                                                                                                                                              | Holds                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Design  | [`ARCHITECTURE.md`](ARCHITECTURE.md)                                                                                                                                                                                               | What the planner is: Part P (Product, by feature) and Part T (Technical, by component)        |
| Status  | [`STATUS.md`](STATUS.md)                                                                                                                                                                                                           | What is built today, known defects, and the latest result of each check                       |
| Plan    | `todo.md` in the project's shared files (`/mnt/project-files/todo.md`), outside the repo. [`PLAN.md`](PLAN.md) only points there.                                                                                                  | What comes next: Now, Next and Later, then open questions and ideas                           |
| Archive | [`DECISIONS.md`](DECISIONS.md), the decision log; [`archive/`](archive/), with the decisions' full text, the old milestone plan and the 2026-12-28 layout change; and in the project's shared files, `completed.md` and `archive/` | How we got here. Read it only to look up an id, or to settle which of two statements is newer |

[`data-review/`](data-review/) is not a doc: it holds the tier review that `tooling/mod-extract/fields.py` reads.

## What to read for a task

| Task                                               | Read                                               |
| -------------------------------------------------- | -------------------------------------------------- |
| Any code change                                    | §T8 first, then the rows below                     |
| Game data, recipes, tiers, mod versions            | §P2, §T2, §T9.1                                    |
| Mining and miners                                  | §P3, §T3                                           |
| Solver: recipes, objectives, clean-up, diagnostics | §P4 to §P6, §T4                                    |
| World: links, solve order, nodes, power            | §P7, §P8, §T5                                      |
| Manual factories, build marks, Modeler files       | §P9, §P11, §T5                                     |
| Saves, sharing, switching versions                 | §P10, §T5.3                                        |
| Screens, tables, settings                          | §P12, §T6                                          |
| BagelSolve, the Satisfactory Modeler add-on        | §P14 to §P16, §T11, `apps/modeler-addon/README.md` |
| Flowchart and world canvas                         | §P13, §T7                                          |
| Where code lives, package boundaries               | §T1                                                |
| Tests and checks                                   | §T10, and `STATUS.md` for the latest results       |
| A dependency or mod update                         | §T9, and `STATUS.md`                               |
| Why something is the way it is                     | `DECISIONS.md`, by id                              |
