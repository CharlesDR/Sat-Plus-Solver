# BagelPlan

BagelPlan is a client-side production planner for the Satisfactory Plus (SF+) mod. It has two layers: a world of linked factories, and an LP/MILP solver inside each factory.

**Use it:** <https://charlesdr.github.io/BagelPlan/>. Everything runs in your browser; nothing is uploaded. For one factory on its own, try [simple mode](https://charlesdr.github.io/BagelPlan/simple/), which keeps its own saves.

## Using the planner

1. **World view (home).** Add factories, draw links between them on the canvas (drag from one factory's right handle to another's left handle), and group them. The panels below the canvas show the item ledger, factories, links, power, the node pool and groups. "Trace item" highlights everything that touches one item.
2. **Factory view.** Open a factory to set its targets, recipes (alternates are off until you turn them on), unassigned imports, resource limits and objectives. The plan shows as a flowchart of recipe groups and as a table.
3. **Diagnostics.** When a plan can't be made, the factory view says why and offers one-click fixes: turn on the recipe that makes a missing item, import what is short, or raise a node cap. The world view lists failed factories, short links and over-allocated nodes, each with a button that takes you to the fix.
4. **Saving and sharing.** The world autosaves in your browser after every edit. The **File** menu in the top bar keeps up to 10 named slots, exports and imports `.json` files, and makes share links for worlds that fit in a URL.
5. **Getting around.** Press **Ctrl+K** (Cmd+K on a Mac) to jump to a factory or add a target by name. The top bar also switches between light, dark and your system theme, and the factory settings sidebar can be hidden to give the flowchart the whole width.

### Sample world

[`examples/world.json`](examples/world.json) is a small save: an Iron Works that feeds a Frame Factory over a pulled Iron Plate link and a fixed Iron Rod link (both in the "Starter Base" group), a Steel Mill, and a Coal Power plant sized so world power nets to 0 MW.

- **[Open the sample world](https://charlesdr.github.io/BagelPlan/#z=tVlNb-M2EP0rAs9iYLPZJvFxCwTNIcACLdrDIoexNLZZU6SWH0ncwP3tBSnbkeXIHqboJQioN28-NI-mhm-sQQ9s9sae2Wx6W7IaPPwKbsVmjJWsMfUfaJ00ms2YmIifr366ur69Y9uSLaDyxkp0bPb9jcmazZi0RvMXY9eOlUxDg2zGHqzRxZ-7taU1oX2IUOfBerSsZBZ_BHQ-huDBLtFHwqdtyYIG5-RSY_3QtMZ26yVrrTRW-g2bTUqmjY8BsEdYoyv8CotWgd_9u7DQYNHFuSnaoJS7Sg6dCbaKdm_bkvkXhPXO5y6PZNjL4T4R3XdEOWm8MemxYbNYx6DA8sQc0eCRzb5sc_Mkhe88ouKNVOo9hd_iWvHYrZ2PtTOfIzSHQK8n_0-klQHFW_OSKriL9BcDqvi2W3uv9B51oc4vh5in11-uxN1kun2KRpVsUxwMlETd-eQQlg3q-P5mC1AOSzaXpgHn-DxY3VuuwM5NsqrR8hT1EjVa8KYHissjzxayckbL0PBFQMWtqbkOlUKwu1BaBdq_wyMo_TmlkkbLv7Hm5zAK4RkdH8lGyR9B1vHpOY5mU6GSMEayD3-F4NHyZs2nfG6kQstPk_2cFXdKxpa4bNuq4PM9nlrRPQYL2f6GNhe9iU9V9IwV3WNWRc9Y0T1mVHTUZuCtRW-NwtDwyqxxTJsfBH1Om9ZUa_Rn5eeM6ulrREAHUHp41C7dGh05SHscX5mmhcpneBhYkD0tYG5lRQaSebudjQwk8-52OzqSzNxCtYYl1vx42_1H3E2n1d1_IJjj9c2CEsFRO-biyXm-mJ5mz8OInILcpyKzP0W2Ek4syJ6IShB5ShBUJYg8JQiyEkSmEsRoI09vYDqhVGiMALCe39wSCPKUID6lBEFTghhXQnJ2tAn3j59ZYCJ__GEkIY9_UfPQNA8uqEWwxFyPwBR-kVNLkV9LkWpJwdDYcuo9RNM8ZNRbXKp38NLooxeEfrVRqJEvwdGRJObXSnqsebsy8fRW8Qa8P86AbMSdCkuK0-G28TGCwrTa1NYsUdNQFMb-dyEdSWE-3m1zsBR2DT7YeDC_1CE9IIW3d04nAym8Ptg5oRAH2GVOQZaJyJSJ-IxMRo2IMhEXay6IxRYkmYgMmQiyTESmTESGTIZYCjtRJiJPJoIqE5EnE0GTiRiVSVyXsc33H9fchRYtXz1_1IXn0D4OMofAbnd97ht8SNh98X0KN-ZXEP0OceN8tPiGuBO-s9PAk0nLuRFJOtl-OPbYZk6R0zC46xdXgK6LFHaxS8sVRqvN-Zn-026I3LumeB_aH4bjaaH4Ci4O5yujFLQO94f4w7h6MKneD6lP8E9xxqrXPZfdrQQr2cKaZnhT4k3_zmE3yU6IZNZdw2AcXq-lTmxBqXgF4y1oF0vYezZH5SOnjDWfbg-xW1Pn-49juBPvC_mK9fuYfUIM5KlkNS4gKJ_m8Gb-F1Zepk_Y78xVYKv48p9iOAot6ArZbHI1mUymJQPl0epUwkOPrYzCR6hWsQ96M3jnD121H9gdhv_bkjXw-nuKSAelSgbPRtb3Ksj666a1pg5VNPQ2xP1KNq2SKaq0so1tWeM3Y1Tk2v4L)** in the planner, or
- download the file and use **File → Import world file**, or
- print it from the command line with `pnpm world solve examples/world.json`.

- Docs: [`docs/README.md`](docs/README.md), the index to the design, status, plan and decisions
- Contributor rules: [`CLAUDE.md`](CLAUDE.md)
- The repo also holds BagelSolve, an add-on that brings the same planning rules into Satisfactory Modeler, in [`apps/modeler-addon`](apps/modeler-addon).

## Development

Requires Node 22+ and pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev         # web app (needs pnpm build:data first)
pnpm lint        # ESLint (incl. package dependency rule) + Prettier
pnpm typecheck   # tsc for every workspace
pnpm test        # Vitest
pnpm build       # production build of the web app
pnpm e2e         # Playwright end-to-end suite against the build (run pnpm build first)
pnpm build:data  # data/generated/model.json + report.md
pnpm solve --target "Iron Plate:60" [--import "Iron Ingot:30"] [--objective scarcity]
pnpm world solve examples/world.json [--json]
```

`pnpm solve` prints one factory's plan (recipes, machines, imports, byproducts, nodes, power). Run it without arguments for every option. The web app shows the same table: pick a target item and rate, and it solves in a Web Worker. `pnpm world solve` resolves a saved world (factories, links, groups) and prints its factory, link, item-ledger, power and node tables.

In a sandbox with a preinstalled Chromium, point Playwright at it with `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chrome pnpm e2e`.

| Workspace         | Role                                                  |
| ----------------- | ----------------------------------------------------- |
| `packages/data`   | Build-time pipeline: raw SF+ JSON → `model.json`      |
| `packages/solver` | Factory layer: LP/MILP model, objectives, diagnostics |
| `packages/world`  | World layer: factories, groups, links, ledgers        |
| `packages/graph`  | Flowchart / world graph construction and layout       |
| `apps/web`        | React UI                                              |

## Deployment

CI deploys `main` to GitHub Pages: after lint, typecheck, tests, the build and the end-to-end suite pass on a push to `main`, the `deploy` job publishes `apps/web/dist`. The build uses relative asset paths, so it works under the `/BagelPlan/` project path. Pages must be set to deploy from GitHub Actions once (repository Settings → Pages → Source: GitHub Actions).

The end-to-end suite (`apps/web/e2e`) covers the full journey (world → link → drill-down → recipe toggle → back → export → import → reload), the diagnostics fixes, saves and sharing, the flowchart, and an accessibility pass (axe, WCAG 2.1 A/AA, light and dark, plus keyboard use). Every test fails on any console error.

## Icons

The item and machine icons in `apps/web/public/icons` come from Satisfactory Modeler and are game art (Satisfactory, Satisfactory Plus). They are **not** covered by this repository's MIT licence; see [`apps/web/public/icons/NOTICE.md`](apps/web/public/icons/NOTICE.md). `python3 tooling/import-icons.py <modeler>/images/icons` regenerates them after `pnpm build:data`.
