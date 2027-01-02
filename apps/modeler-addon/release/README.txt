BagelSolve __VERSION__: an add-on for Satisfactory Modeler
==========================================================

Adds a solver for Satisfactory Plus to Satisfactory Modeler 1.8.0 (Windows). It fills what the
open outpost still needs with an optimal production chain. Modeler's own files are left as
they are, apart from one line in its launcher config.

Quick install
-------------
1. Close Modeler.
2. Drop your Modeler folder (the one with modeler.jar) on install.cmd.
   Or put this folder inside the Modeler folder and double-click install.cmd.

Manual install
--------------
1. Copy everything in "files" into the Modeler folder, merging the "app" folders.
2. Open Command Prompt in the Modeler folder and run:
     app\optimal-solve\node.exe app\optimal-solve\install.mjs .
   This keeps app\satisfactory_modeler.cfg as satisfactory_modeler.cfg.original, points
   app.mainjar at optimal-solver.jar, and builds each SF+ version's recipe file in
   game_data\versions from your own game_data\game_data.json.

To update, install the new version the same way. To remove it, copy
app\satisfactory_modeler.cfg.original over app\satisfactory_modeler.cfg and
game_data\game_data.original.json over game_data\game_data.json.

Use
---
Three buttons sit under the open outpost's output ports:
- Optimal Solve: fills unmet demand. The gear beside it opens the settings and the plans
  (Optimal, Balanced, Least power and more); Apply places the picked plan. Later clicks
  repeat your last plan and settings.
- Add batch of parts: adds one machine for each part you tick.
- Clean up layout: lays the outpost out again. Machine counts don't change.
Keys: Alt+S solve, Alt+O settings, Alt+B batch, Alt+L clean up.
Recipes: SF+ 2026.4.842 to start. The settings window switches to another version (restart
Modeler after). Every change is checked against Modeler's own numbers and undone if anything
else moved. Modeler's Undo reverses it too.

Licences
--------
BagelSolve: MIT (LICENSE.txt). Bundled: Node.js (NODE-LICENSE.txt), HiGHS (MIT,
HIGHS-LICENSE.txt) and ELK (EPL-2.0, ELK-LICENSE.md), in files\app\optimal-solve.
Satisfactory Modeler is not included and belongs to its author.
Source: https://github.com/CharlesDR/Sat-Plus-Solver (apps/modeler-addon)
