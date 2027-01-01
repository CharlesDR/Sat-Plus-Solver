"""Run a BagelSolve build's driver on every outpost of a real Modeler save, and compare with an earlier run.

usage (from the repo root, after the add-on is built):
  python3 -I apps/modeler-addon/tools/regress.py --out DIR [--against EARLIER_DIR] [--save FILE --live FILE]
                                                 [--driver apps/modeler-addon/dist/app/optimal-solve] [--version V]

For each outpost it solves as the add-on does (priority "provided first", machines may scale), answers any port
shortfall with "new input port" and solves again (up to four rounds), then writes the first plan. Results go in
DIR/out/, times in DIR/times.tsv. With --against, it compares the plans, the written saves and the times with that
run's and writes DIR/compare.md: an unchanged driver gives the same plans, so any difference is the change's doing.
The save and live state are Charles's (personal, never in the repo); by default they are read from
/mnt/project-files/modeler-addon/regression/ (save.sfmd, live-state.json), made with Modeler's -Doptimalsolve.dump.
Each run copies the driver to DIR/driver-<job>/, so no saved cache is reused from another run.
"""
import argparse, concurrent.futures as cf, json, os, shutil, statistics, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = '/mnt/project-files/modeler-addon/regression'
a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
a.add_argument('--out', required=True)
a.add_argument('--against')
a.add_argument('--save', default=f'{DATA}/save.sfmd')
a.add_argument('--live', default=f'{DATA}/live-state.json')
a.add_argument('--driver', default=os.path.join(HERE, '..', 'dist', 'app', 'optimal-solve'))
a.add_argument('--version', default='2026.4.842')  # DataVersions.DEFAULT
a.add_argument('--jobs', type=int, default=os.cpu_count() or 2)
A = a.parse_args()
D = os.path.abspath(A.out); O = f'{D}/out'
os.makedirs(O, exist_ok=True)
# One driver copy per job: each keeps its own cache, as one Modeler does, and no two write to one folder.
import queue, threading
drivers = queue.Queue()
for j in range(A.jobs):
    d = f'{D}/driver-{j}'
    if not os.path.exists(d): shutil.copytree(A.driver, d, ignore=shutil.ignore_patterns('cache', 'node.exe'))
    drivers.put(d)
local = threading.local()
live = {'nodes': json.load(open(A.live))['nodes']}
save = json.load(open(A.save))['Data']
outposts = [i for i, n in enumerate(save) if n['Name'] == 'Outpost']


def node(req, answer):
    drv = local.drv
    path = f'{O}/{answer}.req.json'
    json.dump(req, open(path, 'w'))
    p = subprocess.run(['node', f'{drv}/driver.mjs', path, f'{O}/{answer}.json'], capture_output=True, text=True)
    os.remove(path)
    try: return json.load(open(f'{O}/{answer}.json'))
    except (OSError, ValueError): return {'ok': False, 'error': (p.stderr or p.stdout)[-500:]}


def one(o):
    if not hasattr(local, 'drv'): local.drv = drivers.get()
    drv = local.drv
    base = {'version': A.version, 'model': f'{drv}/models/{A.version}/model.json', 'save': os.path.abspath(A.save), 'live': live,
            'outpost': o, 'params': {'priority': 'provided', 'machines': 'scale', 'shortfall': {}},
            'window': {'width': 3034, 'height': 1408}}
    t = time.time(); rounds = 0
    for rounds in range(1, 5):
        r = node({**base, 'mode': 'solve'}, f'{o}.solve')
        if not r.get('shortfalls'): break
        for s in r['shortfalls']: base['params']['shortfall'][s['item']] = 'new'
    solve = time.time() - t; write = 0.0
    if r.get('ready') and r.get('plans'):
        t = time.time()
        node({**base, 'mode': 'write', 'plan': r['plans'][0]['name'], 'out': f'{O}/{o}.write.sfmd'}, f'{o}.write')
        write = time.time() - t
    return o, rounds, solve, write


t0 = time.time()
with cf.ThreadPoolExecutor(A.jobs) as pool, open(f'{D}/times.tsv', 'w') as log:
    for o, rounds, solve, write in pool.map(one, outposts):
        log.write(f'{o}\t{rounds}\t{solve:.2f}\t{write:.2f}\n')
print(f'{len(outposts)} outposts in {time.time() - t0:.0f} s with {A.jobs} jobs; results in {O}')
if not A.against: sys.exit(0)

# --- compare with the earlier run ---
E = os.path.abspath(A.against)
times = lambda d: {l.split('\t')[0]: [float(x) for x in l.split('\t')[1:]] for l in open(f'{d}/times.tsv')}
tn, te = times(D), times(E)
load = lambda p: json.load(open(p)) if os.path.exists(p) else None
PLAN = ['ready', 'lines', 'columns', 'plans', 'shortfalls']
WRITE = ['ok', 'expect', 'keep', 'portImports', 'nodes']
same, rows = 0, []
for o in sorted(tn, key=int):
    if o not in te: rows.append((o, 'only in this run', '')); continue
    a_, b_ = load(f'{E}/out/{o}.solve.json') or {}, load(f'{O}/{o}.solve.json') or {}
    plans = all(a_.get(k) == b_.get(k) for k in PLAN)
    wa, wb = load(f'{E}/out/{o}.write.json'), load(f'{O}/{o}.write.json')
    wrote = (wa is None and wb is None) or (wa and wb and all(wa.get(k) == wb.get(k) for k in WRITE))
    if wrote and os.path.exists(f'{E}/out/{o}.write.sfmd'):
        wrote = os.path.exists(f'{O}/{o}.write.sfmd') and open(f'{E}/out/{o}.write.sfmd').read() == open(f'{O}/{o}.write.sfmd').read()
    if plans and wrote: same += 1; continue
    names = lambda r: [p['name'] for p in r.get('plans') or []]
    what = [] if plans else ['plans differ' + ('' if names(a_) == names(b_) else f" ({', '.join(names(a_))} → {', '.join(names(b_))})")]
    if not wrote: what.append('written save differs')
    rows.append((o, '; '.join(what), (b_.get('error') or '')[:120]))
s = lambda t, i: [v[i] for v in t.values()]
L = [f'# BagelSolve regression: {os.path.basename(D)} against {os.path.basename(E)}', '',
     f'{len(tn)} outposts: {same} the same, {len(rows)} different.', '',
     '| | Earlier | This run |', '|---|---|---|',
     f'| Solve, total | {sum(s(te, 1)):.0f} s | {sum(s(tn, 1)):.0f} s |',
     f'| Solve, median | {statistics.median(s(te, 1)):.1f} s | {statistics.median(s(tn, 1)):.1f} s |',
     f'| Solve, slowest | {max(s(te, 1)):.1f} s | {max(s(tn, 1)):.1f} s |',
     f'| Write, total | {sum(s(te, 2)):.0f} s | {sum(s(tn, 2)):.0f} s |', '']
if rows: L += ['| Outpost (node) | What differs | Error |', '|---|---|---|'] + [f'| {o} | {w} | {e} |' for o, w, e in rows]
open(f'{D}/compare.md', 'w').write('\n'.join(L) + '\n')
print('\n'.join(L[:3]) + f'\nsee {D}/compare.md')
sys.exit(1 if rows else 0)
