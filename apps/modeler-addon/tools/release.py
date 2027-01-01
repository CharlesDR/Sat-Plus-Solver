"""Make a BagelSolve build ready to hand over: the build folder, the laptop zip and the list for the PC.

usage (from the repo root, in a Claude container):
  python3 -I apps/modeler-addon/tools/release.py --notes NOTES.txt [--build N] [--no-build] [--config FILE]

It builds the add-on (`pnpm build:java`, `pnpm bundle` and `pnpm game-data` for every version after
2026.3.489) unless --no-build, then compares dist/ with the Modeler copy in the laptop zip:
- build-<N>/ gets the files that are new or changed, and `BagelSolve add-on.txt`: this build's notes, an
  Install line naming what to copy, and the earlier builds' notes below.
- The laptop zip gets the same files (and loses models of versions no longer shipped); the zip before is
  kept as `<zip>.previous` to go back to.
- build-<N>/deliver.json lists each file with its path in Charles's Modeler copy on the PC, ready for one
  device_commit_files call. node.exe and everything else of Modeler's stay as they are.
NOTES.txt holds this build's lines in Charles's style: "- what changed", a few lines, no heading.

The config (default /mnt/project-files/modeler-addon/release.json, not in the repo) names the laptop zip, the
Modeler folder at its root, the folder the builds go in and the Modeler folder on the PC:
  {"zip": "...zip", "root": "Satisfactory Modeler Plus 1.4b", "builds": "/mnt/project-files/modeler-addon",
   "device": "C:\\\\...\\\\Satisfactory Modeler Plus 1.4b"}
"""
import argparse, datetime, hashlib, io, json, os, re, shutil, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ADDON))
DIST = os.path.join(ADDON, 'dist')
NOTES_FILE = 'BagelSolve add-on.txt'
SHIPPED = ('app/optimal-solver.jar', 'app/optimal-solve/', 'game_data/versions/')  # what the add-on owns
BUILT = ('app/optimal-solve/cache/',)  # made at run time, never shipped

a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
a.add_argument('--notes', required=True)
a.add_argument('--build', type=int)
a.add_argument('--no-build', action='store_true')
a.add_argument('--config', default='/mnt/project-files/modeler-addon/release.json')
A = a.parse_args()
C = json.load(open(A.config))
notes = open(A.notes, encoding='utf-8').read().strip()
n = A.build or 1 + max((int(m[1]) for d in os.listdir(C['builds']) if (m := re.fullmatch(r'build-(\d+)', d))), default=0)
OUT = os.path.join(C['builds'], f'build-{n}')
if os.path.exists(OUT): sys.exit(f'{OUT} exists')


def key(v): return tuple(int(x) for x in v.split('.'))


if not A.no_build:
    vs = sorted((d for d in os.listdir(REPO + '/mod-versions') if os.path.isdir(f'{REPO}/mod-versions/{d}') and key(d) > key('2026.3.489')), key=key, reverse=True)
    for cmd in (['build:java'], ['bundle', *vs], ['game-data', *vs]):
        print('pnpm', *cmd, flush=True)
        subprocess.run(['pnpm', '-s', *cmd], cwd=ADDON, check=True)

# What dist/ ships, by its path in the Modeler folder.
files = {}
for top in ('app', 'game_data'):
    for d, _, fs in os.walk(os.path.join(DIST, top)):
        for f in fs:
            rel = os.path.relpath(os.path.join(d, f), DIST).replace(os.sep, '/')
            if rel.startswith(SHIPPED) and not rel.startswith(BUILT): files[rel] = os.path.join(d, f)
if 'app/optimal-solve/driver.mjs' not in files: sys.exit('dist/ has no driver: build the add-on first')


def sha(b, name):
    """A file's content hash; a jar's by its entries, so a rebuild's new timestamps don't count as a change."""
    if name.endswith('.jar'):
        with zipfile.ZipFile(io.BytesIO(b)) as j:
            b = json.dumps(sorted((i.filename, hashlib.sha256(j.read(i)).hexdigest()) for i in j.infolist())).encode()
    return hashlib.sha256(b).hexdigest()


root = C['root'].rstrip('/') + '/'
with zipfile.ZipFile(C['zip']) as z:
    have = {i.filename[len(root):]: i for i in z.infolist() if i.filename.startswith(root) and not i.is_dir()}
    old = {p: sha(z.read(i), p) for p, i in have.items() if p.startswith(SHIPPED)}
    earlier = z.read(root + NOTES_FILE).decode('utf-8').replace('\r\n', '\n') if NOTES_FILE in have else ''
changed = sorted(p for p, f in files.items() if old.get(p) != sha(open(f, 'rb').read(), p))
gone = sorted(p for p in old if p not in files and re.match(r'(app/optimal-solve/models|game_data/versions)/', p))
if not changed and not gone: sys.exit('nothing differs from the laptop zip: no build to make')

# The Install line, in the words of the earlier builds.
win = lambda p: p.replace('/', '\\')
groups = []
for p in changed:
    m = re.match(r'(app/optimal-solve/models|game_data/versions)/', p)
    g = m[1] + '/' if m else p
    if g not in groups: groups.append(g)
what = [win(g) + (' folder' if g.endswith('/') else '') for g in groups]
install = 'Install: copy ' + (', '.join(what[:-1]) + ' and ' + what[-1] if len(what) > 1 else what[0]) + " from this build over the Modeler folder"
if gone: install += '; delete ' + ', '.join(win(p) for p in gone)
install += '. Restart Modeler.'
text = f'Build {n} ({datetime.date.today()})\n{notes}\n\n{install}\n\n' + earlier.lstrip('\ufeff')

os.makedirs(OUT)
for p in changed:
    os.makedirs(os.path.dirname(os.path.join(OUT, p)), exist_ok=True)
    shutil.copy(files[p], os.path.join(OUT, p))
open(os.path.join(OUT, NOTES_FILE), 'w', encoding='utf-8', newline='\r\n').write(text)

# The laptop zip: the same files swapped in, the old zip kept.
prev = C['zip'] + '.previous'
tmp = C['zip'] + '.new'
with zipfile.ZipFile(C['zip']) as z, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
    skip = {root + p for p in changed + gone} | {root + NOTES_FILE}
    for i in z.infolist():
        if i.filename not in skip: out.writestr(i, z.read(i))
    for p in changed: out.write(files[p], root + p)
    out.writestr(root + NOTES_FILE, text.replace('\n', '\r\n'))
shutil.move(C['zip'], prev)
shutil.move(tmp, C['zip'])

big = [p for p in changed if os.path.getsize(files[p]) > 25 << 20]  # device_commit_files reads at most 25 MB a file
deliver = [{'stagedPath': os.path.join(OUT, p), 'devicePath': C['device'].rstrip('\\') + '\\' + win(p)} for p in changed + [NOTES_FILE] if p not in big]
json.dump({'build': n, 'files': deliver, 'delete': [C['device'].rstrip('\\') + '\\' + win(p) for p in gone], 'tooBig': big},
          open(os.path.join(OUT, 'deliver.json'), 'w'), indent=1)
print(f'build {n}: {len(changed)} files changed' + (f', {len(gone)} gone' if gone else '') + f'\n{install}\nlaptop zip updated (the one before: {prev})\nPC: {OUT}/deliver.json')
if big: print('too big for device_commit_files, copy another way:', ', '.join(big))
