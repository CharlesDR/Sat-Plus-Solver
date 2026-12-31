"""Write the MAM research that unlocks recipes into data/building-unlocks.json.

A recipe that MAM research unlocks can be made once that research can be done: the MAM is built, every part it
costs can be made, and the research before it in its tree is done. The data build takes the research tier from
this file. Research costs that aren't parts in the dataset (things found in the world, coupons) are left out:
they don't wait for any tier. Hand-written research entries (the buildings') keep their costs.

usage: research.py <schematics dump json> <repository>
The dump comes from the schematics step of a mod update (schematics-<version>.json).
"""
import glob, json, sys
from collections import defaultdict

dump, repo = sys.argv[1:3]
SD = [s for s in json.load(open(dump))['schematics']]
FILE = repo + '/data/building-unlocks.json'
cfg = json.load(open(FILE))
by_id = {s['id']: s for s in SD}
mam = [s for s in SD if s['kind'] == 'MAM research']

# A name per research node: its own, or with its tree where two nodes share a name.
count = defaultdict(int)
for s in mam: count[s['name']] += 1
key = {}
for s in mam:
    pos = s['mam'].get('position') or s['id']
    k = s['name'] if count[s['name']] == 1 else f"{s['name']} ({s['mam']['tree']} {'-'.join(map(str, pos)) if isinstance(pos, list) else pos})"
    key[s['id']] = k

# Only recipes some version's dataset has.
known = {r['Name'] for f in glob.glob(repo + '/mod-versions/*/game_data.json') for r in json.load(open(f))['Recipes']}
recipes = defaultdict(list)
for s in mam:
    for r in s['unlocks']['recipes']:
        for n in r['name'] or []:
            if n in known and key[s['id']] not in recipes[n]: recipes[n].append(key[s['id']])

needed, todo = set(), [i for i in key if any(key[i] in v for v in recipes.values())]
named = {key[i]: i for i in key}
for k in cfg['research']: todo += [named[k]] if k in named else []
for needs in cfg['machines'].values():
    for n in needs:
        for k in [n] if isinstance(n, str) else n: todo += [named[k]] if k in named else []
while todo:
    i = todo.pop()
    if i in needed: continue
    needed.add(i); todo += [p for p in by_id[i]['mam'].get('parents') or [] if p in key]

old = {k: (v if isinstance(v, dict) else {'costs': v}) for k, v in cfg['research'].items()}
research = {}
for i in sorted(needed, key=lambda i: key[i]):
    s = by_id[i]; k = key[i]
    costs = old[k]['costs'] if k in old else [c['item'] for c in s.get('cost') or [] if c.get('inDataset', True)]
    e = {'costs': costs}
    after = sorted(key[p] for p in s['mam'].get('parents') or [] if p in key)
    if after: e['after'] = after
    research[k] = e
for k, v in old.items():
    if k not in research: research[k] = v  # hand-written, not in the dump by that name
cfg['research'] = dict(sorted(research.items()))
cfg['recipes'] = {n: (v[0] if len(v) == 1 else v) for n, v in sorted(recipes.items())}
json.dump(cfg, open(FILE, 'w'), indent=2, ensure_ascii=False)
open(FILE, 'a').write('\n')
print(f"{len(cfg['recipes'])} recipes, {len(cfg['research'])} research")
