"""Make the public BagelSolve release zip from dist/ (build the add-on first, as README "Build" says).

usage (from apps/modeler-addon): python3 -I tools/package.py <version, e.g. beta-0.2> <folder with node.exe and LICENSE>

Writes dist/BagelSolve-<version>.zip: install.cmd, README.txt and LICENSE.txt at the top, and under files\\
what goes into the Modeler folder. It holds no Modeler file: each SF+ version's game_data.json is built at
install from the user's own (src/install.ts), so dist/game_data/ is left out. node.exe is a Windows build
from nodejs.org; give the LICENSE from the same version's tag.
"""
import os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ADDON))
DIST = os.path.join(ADDON, 'dist')
version, node = sys.argv[1], sys.argv[2]
top = f'BagelSolve-{version}/'
solve = os.path.join(DIST, 'app', 'optimal-solve')
for need in ('driver.mjs', 'install.mjs', 'HIGHS-LICENSE.txt', 'game-data'):
    if not os.path.exists(os.path.join(solve, need)): sys.exit(f'dist has no {need}: build the add-on first')
modeler = open(os.path.join(REPO, 'mod-versions', '2026.3.489', 'game_data.json'), 'rb').read()

out = os.path.join(DIST, f'BagelSolve-{version}.zip')
crlf = lambda p: open(p, encoding='utf-8').read().replace('\r\n', '\n').replace('\n', '\r\n')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr(top + 'install.cmd', crlf(os.path.join(ADDON, 'release', 'install.cmd')))
    z.writestr(top + 'README.txt', crlf(os.path.join(ADDON, 'release', 'README.txt')).replace('__VERSION__', version.replace('-', ' ')))
    z.writestr(top + 'LICENSE.txt', crlf(os.path.join(REPO, 'LICENSE')))
    z.write(os.path.join(DIST, 'app', 'optimal-solver.jar'), top + 'files/app/optimal-solver.jar')
    for d, dirs, fs in os.walk(solve):
        dirs[:] = [x for x in dirs if x != 'cache']  # made at run time
        for f in sorted(fs):
            p = os.path.join(d, f)
            data = open(p, 'rb').read()
            if data == modeler: sys.exit(f'{p} is Modeler\'s own game_data.json')
            z.write(p, top + 'files/app/' + os.path.relpath(p, os.path.join(DIST, 'app')).replace(os.sep, '/'))
    z.write(os.path.join(node, 'node.exe'), top + 'files/app/optimal-solve/node.exe')
    z.writestr(top + 'files/app/optimal-solve/NODE-LICENSE.txt', open(os.path.join(node, 'LICENSE'), 'rb').read())
print(out, os.path.getsize(out) >> 20, 'MB')
