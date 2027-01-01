"""Add a new SF+ mod version to BagelPlan and BagelSolve in one run: from the mods zip to a built add-on.

usage (from anywhere; run in a Claude container, it needs .NET, JDK 21, Node and pnpm):
  python3 -I tooling/mod-extract/update.py <source>... [--work DIR] [--base VERSION] [--share DIR]
                                           [--replace] [--quick] [--no-addon]
<source>: the mods zip, its split parts in order, or the unzipped update folder.
--work     scratch folder (default /tmp/mod-update). A step that finished is not run again; delete the
           folder, or a step's marker in DIR/.done/, to run it again.
--base     the version the new one is read against (default: the newest in mod-versions/).
--share    where the run's reports and extracts go (default /mnt/project-files/mod-versions/<version>-extract/).
--replace  overwrite mod-versions/<version>/ if it exists.
--quick    skip the every-part solve of the new version (pnpm test:all-parts).
--no-addon skip building BagelSolve.

It runs every step of README.md: unzip, read the paks, match and replace changed recipes (final.py), add new
recipes (added.py), make mod-versions/<version>/, correct copied fields until the mod files agree (fields.py),
dump the schematics and place MAM research (schematics.py, research.py), build the data, write the parts list,
point the version tests and docs at the new version, run the data checks, and build BagelSolve with its batch
picks and supply-cost tables. It ends with report-<version>.md, which says what changed and what a person has
to decide or check. It doesn't commit, and it never changes a golden fixture or an existing parts list.
"""
import argparse, datetime, glob, hashlib, json, os, re, shutil, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
ADDON = os.path.join(REPO, 'apps', 'modeler-addon')
KEEP = ('.utoc', '.ucas', '.pak', '.yml', '.uplugin')  # README step 2
RAW = r'/(Recipe_|Desc_|Build_|Res_|SlugDesc_|ST_|StringTable|Schematic)[^/]*\.uasset$|/Content/CDO/|/AssetDatas/'
# What schematics.py needs beyond RAW: MAM trees, Delivery tasks and their categories, tutorial schematics.
RAW2 = r'/(ResearchTree_|DT_|SFP_Research_|Schem)[^/]*\.uasset$|/Categories/[^/]*\.uasset$|/Milestones/Tutorial/'

a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
a.add_argument('source', nargs='+')
a.add_argument('--work', default='/tmp/mod-update')
a.add_argument('--base')
a.add_argument('--share')
a.add_argument('--replace', action='store_true')
a.add_argument('--quick', action='store_true')
a.add_argument('--no-addon', action='store_true')
A = a.parse_args()
W = os.path.abspath(A.work)
for d in ('', '.done', 'log', 'out'): os.makedirs(os.path.join(W, d), exist_ok=True)
MODS, OUT = os.path.join(W, 'mods'), os.path.join(W, 'out')
NOTES_FILE = os.path.join(W, 'notes.json')  # the report's "Needs a person" list, kept across resumed runs
NOTES = json.load(open(NOTES_FILE)) if os.path.exists(NOTES_FILE) else []


def note(line):
    if line not in NOTES: NOTES.append(line); json.dump(NOTES, open(NOTES_FILE, 'w'), indent=1)


def log(msg): print(f'[{datetime.datetime.now():%H:%M:%S}] {msg}', flush=True)


def run(name, cmd, cwd=REPO, ok=(0,)):
    """Runs a command with its output in log/<name>.log; returns (exit code, output)."""
    with open(os.path.join(W, 'log', name + '.log'), 'w') as f:
        p = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        f.write(p.stdout)
    if p.returncode not in ok:
        sys.exit(f'{name} failed (exit {p.returncode}); see {W}/log/{name}.log\n' + p.stdout[-3000:])
    return p.returncode, p.stdout


def py(name, script, *args, **kw): return run(name, [sys.executable, '-I', os.path.join(HERE, script), *args], **kw)


def step(name):
    """Runs the decorated step unless an earlier run finished it."""
    def wrap(fn):
        mark = os.path.join(W, '.done', name)
        if os.path.exists(mark): log(f'{name}: done before'); return
        log(name); fn(); open(mark, 'w').write(datetime.datetime.now().isoformat())
    return wrap


def jload(p): return json.load(open(p, encoding='utf-8'))


def jsave(p, v): open(p, 'w', encoding='utf-8').write(json.dumps(v, indent=2, ensure_ascii=False) + '\n')


def key(v): return tuple(int(x) for x in v.split('.'))


# --- 1. the mod files ---
@step('unpack')
def _():
    if len(A.source) == 1 and os.path.isdir(A.source[0]):
        os.symlink(os.path.abspath(A.source[0]), MODS); return
    src = A.source[0]
    if len(A.source) > 1:  # split parts: join them back, byte for byte
        src = os.path.join(W, 'source.zip')
        with open(src, 'wb') as out:
            for part in A.source: shutil.copyfileobj(open(part, 'rb'), out)
    h = hashlib.sha256()
    with open(src, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): h.update(b)
    open(os.path.join(W, 'source.sha256'), 'w').write(h.hexdigest() + '\n')
    with zipfile.ZipFile(src) as z:
        names = [n for n in z.namelist() if n.lower().endswith(KEEP)]
        for n in names:
            dest = os.path.realpath(os.path.join(MODS, n))
            if not dest.startswith(os.path.realpath(MODS) + os.sep): sys.exit(f'unsafe path in the zip: {n}')
            z.extract(n, MODS)
    log(f'  {len(names)} files unzipped, sha256 {h.hexdigest()[:12]}')


plugins = glob.glob(MODS + '/**/SatisfactoryPlus.uplugin', recursive=True)
if len(plugins) != 1: sys.exit(f'expected one SatisfactoryPlus.uplugin in the source, found {len(plugins)}')
VERSION = jload(plugins[0])['VersionName']
versions = sorted((d for d in os.listdir(REPO + '/mod-versions') if os.path.isdir(f'{REPO}/mod-versions/{d}')), key=key)
PREV = max((v for v in versions if key(v) < key(VERSION)), key=key)  # the newest before this one
BASE = A.base or PREV
FOLDER = f'{REPO}/mod-versions/{VERSION}'
BASE_GD = f'{REPO}/mod-versions/{BASE}/game_data.json'
SHARE = A.share or (f'/mnt/project-files/mod-versions/{VERSION}-extract' if os.path.isdir('/mnt/project-files/mod-versions') else os.path.join(W, 'share'))
log(f'SF+ {VERSION}, read against {BASE}')
if os.path.exists(FOLDER) and not A.replace and not os.path.exists(os.path.join(W, '.done', 'folder')):
    sys.exit(f'{FOLDER} exists: pass --replace to make it again')


@step('dotnet')
def _():
    have = shutil.which('dotnet') and '10.' in subprocess.run(['dotnet', '--list-sdks'], capture_output=True, text=True).stdout
    if not have:
        log('  installing dotnet-sdk-10.0')
        run('apt-update', ['apt-get', 'update'])
        run('apt-dotnet', ['apt-get', 'install', '-y', 'dotnet-sdk-10.0'])
    build = os.path.join(W, 'recipedump')
    os.makedirs(build, exist_ok=True)
    for f in ('Program.cs', 'RecipeDump.csproj'): shutil.copy(os.path.join(HERE, f), build)
    run('dotnet-build', ['dotnet', 'build', 'RecipeDump.csproj', '-c', 'Release', '-o', os.path.join(W, 'bin')], cwd=build)


DLL = os.path.join(W, 'bin', 'RecipeDump.dll')


@step('raw')
def _():
    for name, rx in (('raw', RAW), ('raw2', RAW2)):
        shutil.rmtree(os.path.join(W, name), ignore_errors=True)
        run('dump-' + name, ['dotnet', DLL, MODS, 'raw', rx, os.path.join(W, name)])


R, STJ = os.path.join(W, 'raw'), os.path.join(W, 'strtables.json')


@step('names')
def _():
    py('strtables', 'strtables.py', R, STJ)
    py('reach', 'reach.py', R, MODS, OUT + '/reach.json')


# --- 2. recipes: changed (final.py) and new (added.py) ---
@step('recipes')
def _():
    if os.path.exists(OUT + '/learned-names.json'): os.remove(OUT + '/learned-names.json')
    for i in range(3):
        py(f'build-{i}', 'build.py', R, MODS, STJ, BASE_GD, OUT)
        py(f'align-{i}', 'align.py', OUT + '/extracted-recipes.json', BASE_GD, OUT + '/learned-names.json')
    py('build-3', 'build.py', R, MODS, STJ, BASE_GD, OUT)
    _, out = py('final', 'final.py', OUT + '/extracted-recipes.json', BASE_GD, OUT, VERSION)
    log('  ' + out.strip().splitlines()[-1][:300])


NEW_GD = f'{OUT}/game_data-{VERSION}.json'


@step('added')
def _():
    _, out = py('added', 'added.py', R, MODS, STJ, NEW_GD, OUT, VERSION, REPO)
    log('  ' + out.strip().splitlines()[-1])


# --- 3. the version's folder, and corrections for what the dataset copies ---
@step('folder')
def _():
    os.makedirs(FOLDER, exist_ok=True)
    shutil.copy(f'{OUT}/dataset-{VERSION}.json', FOLDER + '/game_data.json')
    if os.path.exists(f'{REPO}/mod-versions/{BASE}/corrections.json'):
        shutil.copy(f'{REPO}/mod-versions/{BASE}/corrections.json', FOLDER + '/corrections.json')
    changes = open(f'{OUT}/changes-{VERSION}.md').read().rstrip() + '\n\n' + open(f'{OUT}/added-{VERSION}.md').read()
    open(FOLDER + '/changes.md', 'w').write(changes)


REASON = f'Read from the {VERSION} mod files (tooling/mod-extract/fields.py).'
ADDED_CORRECTIONS = []


def merge_fixes(fixes):
    """Adds fields.py's missing corrections to corrections.json, each with its reason; returns how many."""
    path = FOLDER + '/corrections.json'
    c = jload(path) if os.path.exists(path) else jload(f'{REPO}/mod-versions/{BASE}/corrections.json')
    for k, d in (('recipes', {}), ('parts', {}), ('recipeTiers', []), ('machinePower', {}), ('buildCosts', {})): c.setdefault(k, d)
    n = 0
    for name, v in fixes['machinePower'].items():
        c['machinePower'][name] = {**v, 'reason': REASON}; n += 1; ADDED_CORRECTIONS.append(f'power of {name}: {v["powerMW"]} MW')
    if fixes['buildCosts']:
        c['buildCosts'].setdefault('reason', 'Read from the mod files (tooling/mod-extract/fields.py).')
        c['buildCosts'].setdefault('costs', {}).update(fixes['buildCosts']); n += len(fixes['buildCosts'])
        ADDED_CORRECTIONS += [f'build cost of {b}' for b in fixes['buildCosts']]
    for tier, names in fixes['recipeTiers'].items():
        for e in c['recipeTiers']: e['recipes'] = [r for r in e['recipes'] if r not in names]
        c['recipeTiers'] = [e for e in c['recipeTiers'] if e['recipes']]
        c['recipeTiers'].append({'tier': tier, 'recipes': names, 'reason': f'{REASON} Its milestone, or its building\'s, is in tier {tier.split("-")[0]}.'})
        n += len(names); ADDED_CORRECTIONS += [f'tier {tier}: {r}' for r in names]
    jsave(path, c)
    return n


@step('fields')
def _():
    for i in range(4):
        py(f'fields-{i}', 'fields.py', R, MODS, STJ, FOLDER + '/game_data.json', OUT, VERSION, REPO)
        n = merge_fixes(jload(f'{OUT}/fields-{VERSION}.json'))
        log(f'  round {i + 1}: {n} corrections added')
        if not n: break
    else:
        note('fields.py still finds copied fields to correct after 4 rounds: see `fields-<version>.md`.')
    open(FOLDER + '/changes.md', 'a').write('\n' + open(f'{OUT}/fields-{VERSION}.md').read())
    jsave(os.path.join(W, 'corrections-added.json'), ADDED_CORRECTIONS)


# --- 4. schematics and MAM research ---
@step('research')
def _():
    dump = f'{OUT}/schematics-{VERSION}.json'
    py('schematics', 'schematics.py', R, MODS, STJ, FOLDER + '/game_data.json', OUT, VERSION, REPO, os.path.join(W, 'raw2'), dump)
    _, out = py('research', 'research.py', dump, REPO)
    log('  ' + out.strip().splitlines()[-1])


# --- 5. the data build, with corrections the mod files made redundant taken out ---
REDUNDANT = re.compile(r'\[correction\.redundant\] corrections\.(recipes|parts|recipeTiers): "([^"]+)"(?: ([^:]+))?')


@step('build-data')
def _():
    for attempt in range(2):
        code, out = run(f'build-data-{attempt}', ['pnpm', 'build:data'], ok=(0, 1))
        if code == 0: return
        errors = [l for l in out.splitlines() if l.startswith(f'{VERSION}: error')]
        gone = [m.groups() for m in map(REDUNDANT.search, errors) if m]
        if attempt or not errors or len(gone) != len(errors):
            sys.exit(f'pnpm build:data failed; see {W}/log/build-data-{attempt}.log\n' + '\n'.join(errors[:40]))
        c = jload(FOLDER + '/corrections.json')
        for kind, name, part in gone:
            if kind == 'recipes':
                c['recipes'][name]['amounts'].pop(part, None)
                if not c['recipes'][name]['amounts']: del c['recipes'][name]
            elif kind == 'parts': c['parts'].pop(name, None)
            else:
                for e in c['recipeTiers']: e['recipes'] = [r for r in e['recipes'] if r != name]
                c['recipeTiers'] = [e for e in c['recipeTiers'] if e['recipes']]
            ADDED_CORRECTIONS.append(f'taken out, the mod files now agree: {kind} {name}{" " + part if part else ""}')
        jsave(FOLDER + '/corrections.json', c)
        jsave(os.path.join(W, 'corrections-added.json'), jload(os.path.join(W, 'corrections-added.json')) + ADDED_CORRECTIONS[-len(gone):])
        log(f'  took out {len(gone)} corrections the new dataset no longer needs')


@step('parts-list')
def _():
    _, out = run('parts-list', ['pnpm', '-s', 'exec', 'tsx', 'tooling/parts-list.ts', VERSION])
    open(os.path.join(W, 'parts-list.json'), 'w').write(out.strip().splitlines()[-1])


# --- 6. tests and docs that name the newest version ---
def edit(path, pattern, repl, count=1):
    p = os.path.join(REPO, path); s = open(p, encoding='utf-8').read()
    t, n = re.subn(pattern, repl, s, count=count)
    if n: open(p, 'w', encoding='utf-8').write(t)
    else: note(f'`{path}` did not have the text to update for {VERSION}: update it by hand.')


def point_at_version():
    edit('tooling/build-data.test.ts', rf"('{re.escape(PREV)}'),?(\s*)\]\);", rf"\1, '{VERSION}',\2]);")  # prettier lays it out
    edit('apps/web/e2e/versions.spec.ts', re.escape(PREV), VERSION, count=2)
    edit('docs/ARCHITECTURE.md', rf'({re.escape(PREV)})(; tests pin)', rf'\1, {VERSION}\2')
    rows = jload(f'{W}/out/added-{VERSION}.json')
    changed = len(re.findall(r'^\| (?!Recipe \|)(?!---)', open(f'{OUT}/changes-{VERSION}.md').read().split('## Changed recipes')[1].split('\n## ')[0], re.M))
    added = sum(r['decision'] == 'in' for r in rows)
    row = (f'| {VERSION} | Read from the mod files on {datetime.date.today()} with `tooling/mod-extract/update.py`: '
           f'{changed} recipes changed and {added} added. See its `changes.md`. |')
    readme = f'{REPO}/mod-versions/README.md'
    lines = open(readme).read().rstrip('\n').split('\n')
    at = max(i for i, l in enumerate(lines) if l.startswith('| 20'))
    lines.insert(at + 1, row)
    open(readme, 'w').write('\n'.join(lines) + '\n')


@step('point-at-version')
def _():
    if VERSION not in open(f'{REPO}/tooling/build-data.test.ts').read(): point_at_version()
    run('prettier', ['pnpm', '-s', 'exec', 'prettier', '--write', 'mod-versions/README.md', 'docs/ARCHITECTURE.md', f'mod-versions/{VERSION}/corrections.json', 'data/building-unlocks.json', 'fixtures/parts',
                     'tooling/build-data.test.ts', 'apps/web/e2e/versions.spec.ts'])


# --- 7. checks ---
@step('checks')
def _():
    tests = ['tooling/build-data.test.ts', 'tooling/parts-list.test.ts', 'tooling/buildingTiers.test.ts', 'apps/modeler-addon/src/batch.test.ts']
    code, out = run('vitest', ['pnpm', '-s', 'exec', 'vitest', 'run', *tests], ok=(0, 1))
    res = {'data tests': 'pass' if code == 0 else 'FAIL'}
    if code:
        failed = sorted({l.split(' FAIL ', 1)[1].strip() for l in out.splitlines() if ' FAIL ' in l})
        note('Data tests failed (`log/vitest.log`): ' + '; '.join(failed) + '. A batch-list failure means a new part needs a group in'
             ' `batch-groups.json` or a `leftOut` reason, which Charles chooses.')
    if not A.quick:
        code, _ = run('all-parts', ['pnpm', '-s', 'test:all-parts', '--mod-version', VERSION], ok=(0, 1))
        res['every part solves'] = 'pass' if code == 0 else 'FAIL'
        if code: note('Some parts of the new version do not solve: see `log/all-parts.log`.')
    jsave(os.path.join(W, 'checks.json'), res)


# --- 8. BagelSolve: driver, batch picks and supply costs, Modeler's game_data, the jar ---
@step('addon')
def _():
    if A.no_addon: return
    vs = sorted((d for d in os.listdir(REPO + '/mod-versions') if os.path.isdir(f'{REPO}/mod-versions/{d}') and key(d) > key('2026.3.489')), key=key, reverse=True)
    run('addon-bundle', ['pnpm', '-s', 'bundle', *vs], cwd=ADDON)
    run('addon-game-data', ['pnpm', '-s', 'game-data', *vs], cwd=ADDON)
    run('addon-java', ['pnpm', '-s', 'build:java'], cwd=ADDON)
    jsave(os.path.join(W, 'addon.json'), {'versions': vs, 'dist': os.path.join(ADDON, 'dist')})


# --- 9. the report ---
def section(path, title):
    s = open(path).read() if os.path.exists(path) else ''
    return s.split(title, 1)[1].split('\n## ', 1)[0].strip() if title in s else ''


os.makedirs(SHARE, exist_ok=True)
for f in (f'changes-{VERSION}.md', f'added-{VERSION}.md', f'fields-{VERSION}.md', f'schematics-{VERSION}.json',
          'extracted-recipes.json', f'not-in-dataset-{VERSION}.json'):
    if os.path.exists(f'{OUT}/{f}'): shutil.copy(f'{OUT}/{f}', SHARE)
shutil.copy(FOLDER + '/game_data.json', f'{SHARE}/game_data-{VERSION}.json')
rows = jload(f'{OUT}/added-{VERSION}.json')
parts = jload(os.path.join(W, 'parts-list.json'))
checks = jload(os.path.join(W, 'checks.json'))
fixed = jload(os.path.join(W, 'corrections-added.json'))
addon = jload(os.path.join(W, 'addon.json')) if os.path.exists(os.path.join(W, 'addon.json')) else None
changed = section(f'{OUT}/changes-{VERSION}.md', '## Changed recipes')
# A recipe left out the same way on the version before was seen then: only the others are news.
sig = lambda cls, parts, batch: (cls.rsplit('.', 1)[-1], parts, batch)
seen = set()
for d in dict.fromkeys([os.path.dirname(SHARE), '/mnt/project-files/mod-versions']):
    f = f'{d}/{BASE}-extract/not-in-dataset-{BASE}.json'
    if os.path.exists(f):
        seen = {sig(r['_class'], ', '.join(f"{p['Part']} {p['Amount']}" for p in r['Parts']), r['BatchTime']) for r in jload(f)}
        break
asks = [r for r in rows if r['decision'] == 'ask']
fresh = [r for r in asks if sig(r['class'], r['parts'], r['batch']) not in seen] if seen else asks
if fresh:
    note(f'{len(fresh)} new recipes wait for a decision' + (f' ({len(asks) - len(fresh)} more were left out on {BASE} already)' if seen else '')
         + ': ' + '; '.join(f"{r['recipe']} ({r['machine']}): {r['why']}" for r in fresh)
         + '. Add a rule to `mod-versions/recipe-decisions.json` for each call, so later updates follow it.')
if parts['lost']: note(f'Parts the new version can no longer make: {", ".join(parts["lost"])}. Find out why before merging (parts-list.test.ts).')
if parts['gained']: note(f'New parts: {", ".join(parts["gained"])}. Each needs a group in BagelSolve\'s `batch-groups.json` or a `leftOut` reason; Charles picks.')
note('In game: rates that look surprising in the changed and added recipes below, and any new recipe tier.')
L = [f'# SF+ {VERSION} update report', '',
     f'Read on {datetime.date.today()} against {BASE} by `tooling/mod-extract/update.py`. Source sha256: '
     + (open(os.path.join(W, 'source.sha256')).read().strip() if os.path.exists(os.path.join(W, 'source.sha256')) else 'an unzipped folder') + '.', '',
     '## Needs a person', ''] + [f'- {n}' for n in NOTES] + ['',
     '## Done', '',
     f'- `mod-versions/{VERSION}/`: dataset, changes.md and corrections.json. {sum(r["decision"] == "in" for r in rows)} new recipes added.',
     f'- Corrections: {len(fixed)} changed' + (': ' + '; '.join(fixed) if fixed else '') + '.',
     f'- `data/building-unlocks.json` research re-read from the {VERSION} schematics (see `data/generated/{VERSION}/report.md` for recipes research brings earlier).',
     f'- Parts list `fixtures/parts/{VERSION}.json`: {parts["parts"]} parts.',
     f'- Tests and docs that name the newest version: build-data.test.ts, e2e versions.spec.ts, mod-versions/README.md, ARCHITECTURE §T9.1.',
     '- Checks: ' + ', '.join(f'{k} {v}' for k, v in checks.items()) + '.',
     (f'- BagelSolve built for {", ".join(addon["versions"])} in `{addon["dist"]}` (batch picks and supply costs recalculated). Its default version is unchanged.' if addon else '- BagelSolve not built (--no-addon).'),
     '', '## Still to do before the PR', '',
     '- `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm build` and the e2e versions test (its plan-change note may name new recipes).',
     '- STATUS.md: the supported versions and check results. The PR says the new version moves `dataHash` for worlds on it.',
     '', '## Changed recipes', '', changed or 'None.', '', open(f'{OUT}/added-{VERSION}.md').read()]
report = os.path.join(SHARE, f'report-{VERSION}.md')
open(report, 'w').write('\n'.join(L) + '\n')
log(f'report: {report}')
