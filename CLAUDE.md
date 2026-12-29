# CLAUDE.md

BagelPlan is a client-side, two-layer production planner for the Satisfactory Plus (SF+) mod. The outer layer is a world of factories joined by links; inside each factory is an LP/MILP solver with satisfactory-tools parity. The repo also holds BagelSolve, its Satisfactory Modeler add-on, in `apps/modeler-addon`.

**Read first:** [`docs/README.md`](docs/README.md), the docs index. It says where the Design, Status, Plan and Archive are, and which sections to read for each kind of task. Before any code change, read the rules the code never breaks, in `docs/ARCHITECTURE.md` §T8.

## Working rules

- **Docs, design decisions and approvals follow the design-doc-control skill.** Charles approves every Product change, and every Technical change that affects saved data, compatibility, a major dependency, cost or anything that can't be undone. A clear bug, where the build doesn't match the Design, is fixed without waiting. Other Technical changes are decided and reported in one line. Work follows the Plan's order.
- **Never weaken a test to make it pass.** That means no loosening tolerances, deleting cases, skipping or `.only`-ing tests, or editing golden fixtures to match new output. A golden fixture or the layout-score baseline changes only with Charles's explicit approval, in its own commit that says why.
- A change that moves `dataHash` is called out in the PR.
- Before each commit: `pnpm lint && pnpm typecheck && pnpm test` (and `pnpm build:data` when anything under `packages/data` or `data/` changed).
- Run `pnpm build` before Playwright: the e2e server serves the built `dist`, so a stale build tests old code. Timing-sensitive tests (flowchart timings, the areas test) can fail in a slow container; CI is the reference.

## Conventions

- TypeScript strict; no `any` without an explanatory comment. Prefer plain data plus functions over classes in `solver`/`world`.
- Tests sit next to code (`*.test.ts`). Property tests use fast-check with a fixed seed in CI. Golden fixtures live in `fixtures/golden/`.
- Put a decision id in code, a test or a commit only where it explains a rule that isn't obvious.
- Write commit messages in the imperative, one step per commit where practical. Don't put model names in commits, code or docs.
