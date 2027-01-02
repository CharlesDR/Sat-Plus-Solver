# SF+ mod versions

One folder per Satisfactory Plus mod version. Each world in the planner names its version, and new worlds start on the newest (ARCHITECTURE A111). `pnpm build:data` builds every folder into `data/generated/<version>/`. A folder holds:

- `game_data.json`: the version's full dataset. Read-only.
- `corrections.json` (optional): what that dataset gets wrong for this version, each with its reason (A114, A115). Fixes that hold for every version go in `data/overrides.json`.
- `in-game-checks.json` (optional): rates read in the game on this version. The build fails when the data disagrees with one.
- `changes.md`: what the mod files changed from the version before, and how many of the fields copied from it were wrong.

| Version    | Source                                                                                                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026.3.489 | The released modpack. The dataset the planner used before mod versions (it matches the SF+ wiki export of 2026-08-30). Golden fixtures and data tests stay on this version.                                                                          |
| 2026.4.651 | The dev beta, read from the mod files on 2026-11-05 with `tooling/mod-extract/`.                                                                                                                                                                     |
| 2026.4.842 | The next dev beta, read from the mod files on 2026-12-17: two recipes changed. Its corrections come from the mod files and the patch notes.                                                                                                          |
| 2026.4.858 | The next dev beta, read from the mod files on 2026-12-28: only Washed Tin changed (Tailings Slurry 15 → 30/min). It also adds the T10 `[???] Somersloop` recipe (Wet Washer). Its corrections are 2026.4.842's; the fields check found nothing more. |

To add a version, follow `tooling/mod-extract/README.md`.
