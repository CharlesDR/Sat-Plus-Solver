# Adding an SF+ mod version

The planner keeps one read-only `game_data.json` per SF+ mod version in `mod-versions/<version>/` (ARCHITECTURE A111). These tools read a new version's recipes straight from the mod files and write its dataset. They need .NET and the mod files, so they are not run in CI.

## One command

In a Claude container, with the mods zip staged there:

```sh
pnpm mod-update <mods zip | its split parts in order | the unzipped update folder>
```

`update.py` runs every step below, then builds BagelSolve with its batch picks and supply-cost tables, and writes `report-<version>.md` (to `/mnt/project-files/mod-versions/<version>-extract/` with the other extracts). The report opens with what a person has to decide or check: new recipes no rule covers, lost or new parts, failing checks. Then commit the changes it made on a branch and open the PR. A step that finished is skipped when the command runs again (`--work`, default `/tmp/mod-update`, keeps them); `--quick` skips the every-part solve, `--no-addon` the add-on build, `--base` reads against another version. Its `--help` lists the rest.

It installs `dotnet-sdk-10.0` if missing. Device staging caps files at 400 MB. The script never reads `KModelLib` (3D models, 1.2 GB), so on the PC make a zip of the update's `*.utoc *.ucas *.pak *.yml *.uplugin` without it (about 320 MB for 2026.4.858), or split the whole zip into byte-exact parts. `make-update-zip.cmd` does the first on Windows: drop the mods zip or the unzipped update folder on it, and it writes `sfplus-<version>-update.zip` beside it, split into 380 MB `.partNN` files if it is still too big (PowerShell 5.1 or later).

## The steps

Used by hand for 2026.4.651 (2026-11-05) and 2026.4.842 (2026-12-17). Mod paks are cooked with tagged properties, so no .usmap is needed. Run the Python scripts with `python3 -I` from outside the work folders.

1. Get the mods zip into the container. Device staging caps files at 400 MB, so split it on the PC first (byte-exact 380 MB parts) and `cat` them back; check the SHA-256.
2. Unzip `*.utoc *.ucas *.pak *.yml *.uplugin` into `mods/`. The scripts find the folder holding `GameFeatures/` themselves (2026.4.842's zip has it under `Windows/`). A zip may leave mods out: `changes-<new version>.md` names the ones it held, and recipes of the others are copied from the base. The version is `VersionName` in `SatisfactoryPlus.uplugin`.
3. `apt-get install dotnet-sdk-10.0`; build `RecipeDump.csproj` (CUE4Parse from NuGet). It only lists files and saves raw package bytes; it cannot parse IoStore packages without the game's global.utoc, which is why the Python reader exists.
   `dotnet RecipeDump.dll mods raw '/(Recipe_|Desc_|Build_|Res_|SlugDesc_|ST_|StringTable|Schematic)[^/]*\.uasset$|/Content/CDO/|/AssetDatas/' raw`
4. `strtables.py raw strtables.json`, then `reach.py raw mods out/reach.json`.
5. The base dataset `<base>` is the newest `mod-versions/<version>/game_data.json`. Loop three times: `build.py raw mods strtables.json <base> out`, then `align.py out/extracted-recipes.json <base> out/learned-names.json`; run `build.py` once more.
6. `final.py out/extracted-recipes.json <base> out <new version>` writes `game_data-<new version>.json` (the base with the changed recipes replaced by the mod-file values), `changes-<new version>.md` and `not-in-dataset-<new version>.json` (mod recipes the dataset lacks). Then `added.py raw mods strtables.json out/game_data-<new version>.json out <new version> <repository>` adds the new recipes that need no decision (its docstring has the rules; `mod-versions/recipe-decisions.json` the standing calls) and writes `dataset-<new version>.json` and `added-<new version>.md`.
7. Make the folder `mod-versions/<new version>/`: `dataset-<new version>.json` as `game_data.json` and the change lists as `changes.md`. Copy `corrections.json` from the version before it, since what `final.py` doesn't replace is copied from the base again. Then `fields.py raw mods strtables.json mod-versions/<new version>/game_data.json out <new version> <repository>` checks those copied fields (building power and costs, unlocks, miner rows, Filtrator and turbine rates; A115). It writes the corrections still missing to `out/fields-<new version>.json`: add them, each with its reason, and run it again until nothing differs. Append `out/fields-<new version>.md` to `changes.md`. A difference in miner rows goes in `data/miner-model.json`. Add what only the patch notes say, too. Packaging recipes keep the dataset values: SF+ rewrites them while the game loads.
8. Dump the schematics (unlock costs, MAM trees, Alternate Shop offers): `schematics.py raw mods strtables.json <dataset> out <new version> <repository> raw2 schematics-<new version>.json`, where `raw2/` is a second RecipeDump run with `update.py`'s `RAW2` filter. Then run `research.py <dump> <repository>`. It writes the research that unlocks each recipe, each research's costs and the research before it into `data/building-unlocks.json`, so recipes come at the tier their research can be done (MA-12). Check the moves in `data/generated/<version>/report.md`.
9. Run `pnpm build:data`. It builds every version and fails on any error, a correction the new dataset no longer needs included. If the new version changes something a shared file in `data/` describes (node counts, scarcity weights, areas, alternate unlocks, overrides), that file may have to become per-version first (A111). Then `pnpm parts-list <new version>` writes the version's parts list in `fixtures/parts/`, which `pnpm test` asks for.
10. Check surprising changes in game, and put what was read in `in-game-checks.json`.

`common.py` holds what `fields.py`, `added.py` and `schematics.py` share. Readers: `zen.py`/`uasset.py` parse UE 5.5-format zen packages (package version UE5 1017) and tagged properties; `assets.py` loads every recipe, item and building with the YAML patches applied; `cityhash.py` resolves imports to the right class in packages that hold several (checked against every export hash).
