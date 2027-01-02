# BagelSolve: the Satisfactory Modeler add-on

BagelSolve is an add-on for Satisfactory Modeler 1.8.0 that runs this repo's solver inside Modeler. It adds three
buttons under the output-port column of the open outpost:

- **Optimal Solve** fills what the outpost still needs with an optimal chain. One click applies the
  plan you last applied, with your last settings; the gear beside it opens one window with the settings,
  the plans (Optimal, Balanced, Least power and more) and the picked plan's details. A change to a
  setting solves again; one button applies the plan.
- **Add batch of parts** adds one machine for each part you tick in a tree of Tier, group and
  part, on the recipe whose chain uses the fewest scarcity-weighted raws (all upstream recipes
  limited to the part's Tier). The groups and tiers are in `src/batch-groups.json`.
- **Clean up layout** lays the outpost out again and removes or adds Splurgers where that draws
  fewer lines. Each part left unused goes through a Splurger of its own, and those Splurgers sit
  together on the right, beside the output ports. Machine counts don't change.

Shortcuts: Alt+S (solve), Alt+O (gear), Alt+B (batch), Alt+L (clean up). In the pop-ups, Enter presses the
main button and Esc closes them. In the batch search, Enter ticks the best match and empties the box.

If Modeler's window opens mostly off the screens connected now (its saved position came from a PC with
another monitor layout), the add-on moves it to the middle of the main screen.

After every change, the add-on reads Modeler's own numbers back. It undoes the change if anything
that should have stayed the same has moved.

This folder holds only the add-on's own code. Satisfactory Modeler is marked "All rights
reserved" by its author. None of its files, code or icons are here, and the add-on never modifies them.

## How it hooks in

Modeler's launcher config (`app\satisfactory_modeler.cfg`) is pointed at `app\optimal-solver.jar`
instead of Modeler's own jar. The add-on's `Launcher` installs a listener for Swing components and
then starts Modeler as usual. When Modeler builds its canvas, the add-on adds its buttons.

The add-on reaches Modeler's classes by reflection only, so it compiles without Modeler. The class
names it looks up are in `Bridge.java` and `State.java`.

Solving runs in Node: `driver.mjs` bundles `src/` with `@sps/data`, `@sps/solver`, `@sps/world`,
HiGHS and ELK. The Java side writes a request file, runs the driver on the Node runtime in
`app\optimal-solve\`, and reads the answer file.

| Path                 | What                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------- |
| `java/sfplus/addon/` | The Swing side: buttons, pop-ups, reading Modeler's live numbers, import and undo      |
| `src/`               | The driver: outpost reading, planning, exact Max values, layout, batch picks, clean-up |
| `tools/`             | Build scripts: Java jar, driver bundle, Modeler's per-version `game_data.json`         |

## Build

Needs JDK 21 and, from the repo root, `pnpm install` and `pnpm build:data`. Then, in this folder:

```sh
pnpm build:java                           # dist/app/optimal-solver.jar
pnpm bundle 2026.4.858 2026.4.842 2026.4.651   # dist/app/optimal-solve/ (driver.mjs, highs.wasm, models/)
pnpm game-data 2026.4.858 2026.4.842 2026.4.651 # dist/game_data/versions/<version>/game_data.json
pnpm typecheck
```

`pnpm bundle` also works out the batch pop-up's recipe picks for every Tier
(`models/<version>/batch.json`). That takes about 18 minutes for three versions. The result is
cached by a hash of the recipe data, `src/batch.ts`, `src/batch-groups.json` and the solver's source.
It also works out each plan profile's miner fluid costs at the default settings
(`models/<version>/supply-costs.json`, about a minute), every time. At run time the driver keeps
other supply costs and every plan solve in `optimal-solve\cache\`; a new build clears it, and
deleting the folder is always safe.

## Install into a Modeler folder (by hand, from a build)

Copy `dist/app/` and `dist/game_data/` over the Modeler folder, then make these changes:

- In `app\satisfactory_modeler.cfg`, set `app.mainjar=$APPDIR\optimal-solver.jar`. Keep the original
  file as `.original` so you can switch the add-on off.
- Put a Windows `node.exe` (from nodejs.org) and its licence in `app\optimal-solve\`. It isn't in
  the repo.
- Modeler reads recipes only from a file named exactly `game_data\game_data.json`. The add-on copies
  the chosen version's file there when Modeler starts. 2026.4.842 is the default.

## Release

`pnpm release --notes notes.txt` builds the add-on for every shipped version, then compares `dist/` with
the Modeler copy in the laptop zip. It writes `build-<N>/` (only the files that changed, plus
`BagelSolve add-on.txt`: this build's notes, the Install line and the earlier notes), swaps the same
files into the laptop zip (the one before is kept as `.previous`), and writes `build-<N>/deliver.json`,
the list of files and their paths in the Modeler copy on the PC. `notes.txt` holds this build's
lines, `- what changed`. The paths come from a config outside the repo
(`/mnt/project-files/modeler-addon/release.json`); `--no-build` uses `dist/` as it is.

For the public release, `pnpm package beta-0.2 <folder with node.exe and LICENSE>` zips `dist/` as
`dist/BagelSolve-beta-0.2.zip`, with `release/install.cmd` and `release/README.txt`. It holds no
Modeler file: each version's `game_data.json` ships as a patch (`dist/app/optimal-solve/game-data/`)
that `install.mjs` applies to the user's own `game_data.json`. Take `node.exe` from
`nodejs.org/dist/<version>/win-x64/` (check it against `SHASUMS256.txt`) and its `LICENSE` from the
same tag.

## Checking a change

`pnpm regress --out <dir> [--against <earlier dir>]` runs the driver on every outpost of a real
Modeler save as the add-on does (provided first, machines may scale, a port shortfall answered with a
new input port), writes the first plan, and records the times. With `--against` it compares plans and
written saves with that run and writes `compare.md`; an unchanged driver gives the same plans. The save
and its live state are personal and stay outside the repo (`/mnt/project-files/modeler-addon/regression/`).

Run Modeler with `-Doptimalsolve.dump=<file> -Doptimalsolve.dumpDelay=<ms>` to write its live numbers
(counts, flags and the part and flow of every connector) to a file. Comparing two dumps shows
whether a change moved anything. The driver can be run on its own: `node driver.mjs <request.json>
<answer.json>`, with the request fields in `src/driver.ts`.
