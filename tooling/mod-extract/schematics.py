"""Dump every schematic and Delivery task readable from raw/ and raw2/: unlock costs, MAM trees and Alternate Shop offers.

research.py reads the dump to place MAM research (MA-12). raw2/ holds what raw/ doesn't: the MAM research trees,
Delivery tasks and their categories, and the tutorial schematics (update.py's RAW2 filter).

usage: schematics.py raw mods strtables.json <dataset> out <version> <repository> <raw2> <dump.json>
"""
import sys, datetime
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
from common import *  # noqa: F403 (the shared lookups)
import glob as G
from mods import patch_properties
number = lambda op: (lambda m: m and (int(m[1]), int(m[2])))(re.match(r'Schematic_SF\+_T(\d+)_(\d+)_C$', leaf(op)))
RAW2 = sys.argv[8]
def opof(f, root):
    op = re.sub(r'^FactoryGame/Mods/(GameFeatures/)?([^/]+)/Content/', r'/\2/', f[len(root) + 1:-7])
    op = re.sub(r'^FactoryGame/Content/', '/Game/', op)
    return op + '.' + op.rsplit('/', 1)[1] + '_C'
def exports(f):
    p = Pkg(open(f, 'rb').read()); out = {}
    for e in p.exports:
        try: r = R(p, e['pos']); r.u8(); out[e['name']] = r.props()
        except Exception as x: out[e['name']] = {'_err': str(x)}
    return out
# recipe class -> names
DS = defaultdict(list)
for cls, n, m, i in PAIRS: DS[cls].append(GDJ['Recipes'][i]['Name'])
EXTR = {r['_class']: r for r in json.load(open(OUT + '/extracted-recipes.json'))}
unmatched_recipes = set()

split = lambda c: re.sub(r'(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])', ' ', c).replace('_', ' ').strip()
BREV = {}
for mname, b in BUILDINGS.items():
    for x in ([b] if isinstance(b, str) else b):
        if not x.startswith('/'): BREV.setdefault(x, mname)
RNAMES = {r['Name'].lower(): r['Name'] for r in GDJ['Recipes']}
MNAMES = {m['Name'].lower(): m['Name'] for m in GDJ['Machines']}
ITEMALIAS = {'Desc_HardDrive_C': 'Hard Drive', 'Desc_ResourceSinkCoupon_C': 'FICSIT Coupon', 'Desc_KModsCoupon_C': 'KMods Coupon'}
def recipe(op):
    d = {'class': leaf(op)}
    if op in DS: d['name'] = sorted(set(DS[op])); d['match'] = 'dataset'; return d
    if op in EXTR: d['name'] = [EXTR[op]['Name']]; d['match'] = 'excluded by SF+ (KMods.PlannerExclude)' if 'KMods.PlannerExclude' in (EXTR[op].get('_tags') or []) else 'mod files only (not in dataset)'; d['machine'] = EXTR[op]['Machine']; return d
    r = final(op); prod = [x.get('ItemClass') for x in r.get('mProduct') or [] if isinstance(x, dict)]
    if prod:
        n = clean(dname(prod[0]) or '')
        if n: d['name'] = [n]; d['match'] = 'building or equipment' if re.search(r'/(Build|Desc)_|Buildable|Equipment', prod[0]) else 'product name'; return d
    rd = clean(text(r.get('mDisplayName')) or '')
    if rd: d['name'] = [rd]; d['match'] = 'recipe display name'; return d
    mid = re.sub(r'^Recipe_|_C$', '', leaf(op))
    if mid in BREV: d['name'] = [BREV[mid]]; d['match'] = 'building (dataset machine)'; return d
    sp = split(mid)
    if sp.lower() in RNAMES: d['name'] = [RNAMES[sp.lower()]]; d['match'] = 'dataset (by class name; base-game recipe)'; return d
    if sp.lower() in MNAMES: d['name'] = [MNAMES[sp.lower()]]; d['match'] = 'building (dataset machine, by class name)'; return d
    d['name'] = [sp]; d['match'] = 'class name only (base-game recipe or building not in the mod files)'; unmatched_recipes.add(leaf(op)); return d
unmatched_items = set()
def item(op, amt):
    n = part(op) or clean(dname(op) or '') or ITEMALIAS.get(leaf(op)) or None
    if not n: n = split(re.sub(r'^(Desc_|BP_EquipmentDescriptor|BP_ItemDescriptor)|_C$', '', leaf(op))) + ' (from class name)'; unmatched_items.add(leaf(op))
    return {'item': n, 'amount': amt, **({} if part(op) else {'inDataset': False})}
def costs(v): return [item(c['ItemClass'], c.get('Amount', 1)) for c in v or [] if isinstance(c, dict) and c.get('ItemClass')]
NAMES = {}
# --- schematics ---
FILES = {}
for root in (RAW, RAW2):
    for f in G.glob(root + '/**/*Schem*.uasset', recursive=True) + G.glob(root + '/**/SFP_Research_*.uasset', recursive=True):
        b = f.rsplit('/', 1)[1]
        if not b.startswith(('DT_', 'CDO', 'StringTable')): FILES[opof(f, root)] = f
S = {}
for op, f in FILES.items():
    ex = exports(f); p = next((v for k, v in ex.items() if k.startswith('Default__')), {})
    def res(v): return [ex.get(u, {}) if isinstance(u, str) and u in ex else u for u in v or []]
    p = dict(p); p['mUnlocks'] = res(p.get('mUnlocks')); p['mSchematicDependencies'] = res(p.get('mSchematicDependencies'))
    S[op] = p
yaml_only = []; vanilla_trees = []
for op, patches in PATCHED.items():
    if 'Schematic' in op or 'Research' in op or op in S:
        if op not in S and not re.search(r'Schematic|Research', leaf(op)): continue
        if leaf(op).startswith('BPD_ResearchTree'): vanilla_trees.append(leaf(op)); continue
        if op not in S: yaml_only.append(op)
        for _, path, value in patches:
            if path in ('mType', 'mTechTier', 'mUnlocks', 'mCost', 'mDisplayName', 'mSchematicDependencies', 'mTimeToComplete'):
                S.setdefault(op, {})[path] = value
for op, s in S.items(): NAMES[op] = clean(text(s.get('mDisplayName')) or '') or None
LNAME = {leaf(op): n for op, n in NAMES.items()}
nm = lambda x: LNAME.get(leaf(x))
# MAM trees
TREE = {}
for f in G.glob(RAW2 + '/**/ResearchTree_*.uasset', recursive=True):
    ex = exports(f); tname = leaf(opof(f, RAW2))[len('ResearchTree_'):-2]
    d = next((v for k, v in ex.items() if k.startswith('Default__')), {}); tdisp = clean(text(d.get('mDisplayName')) or '') or tname
    nodes = {}
    for k, v in ex.items():
        nd = v.get('mNodeDataStruct') if isinstance(v, dict) else None
        if not nd: continue
        g = lambda key: next((x for kk, x in nd.items() if kk.startswith(key)), None)
        c = g('Coordinates_'); at = ((c or {}).get('X_2_3FF107F84D30EB52DD50898C7D2CAD67', 0), (c or {}).get('Y_4_F18C5B824136D7759146338CAA496F0A', 0))
        par = [((q or {}).get('X_2_3FF107F84D30EB52DD50898C7D2CAD67', 0), (q or {}).get('Y_4_F18C5B824136D7759146338CAA496F0A', 0)) for q in g('Parents_') or []]
        nodes[at] = (g('Schematic_'), par)
    for at, (sop, par) in nodes.items():
        if sop: TREE[leaf(sop)] = {'tree': tdisp, 'treeAsset': tname, 'position': list(at), 'parents': [leaf(nodes[q][0]) for q in par if q in nodes and nodes[q][0]]}
def kind(op, s):
    t = str(s.get('mType'))
    if 'Cheat' in t: return 'cheat'
    if '/Game/FactoryGame/Schematics/Progression/' in op: return 'milestone (base game, patched by SF+)'
    if 'StartingRecipes' in op: return 'starting recipes'
    if '/Milestones/Tutorial/' in op or 'Schem_GameStart' in op: return 'tutorial (HUB tier 0)'
    if '/Milestones/packager/' in op: return 'packager (unlocked by a milestone or alternate)'
    if '/Milestones/KModsCoupons/' in op: return 'KMods coupon purchase'
    if '/Milestones/' in op or 'Milestone' in t: return 'milestone'
    if '/Alternative/' in op and 'KMods_Coupon' in op: return 'KMods coupon reward (former hard-drive alternate spot)'
    if '/Alternative/' in op: return 'alternate (Alternate Shop offer)'
    if '/Faxit/Tiers/' in op or '/Delivery/Support/Faxit/' in op: return 'FaxIT upgrade'
    if '/Delivery/Support/' in op: return 'Delivery upgrade'
    if 'ResourceSink' in t or '/ResourceSink/' in op: return 'AWESOME Shop'
    if '/MAM/' in op or 'MAM' in t or '/Research/' in op: return 'MAM research'
    return 'other'
def deps(v):
    out = []
    for d in v or []:
        if not isinstance(d, dict): continue
        props = dict(patch_properties(d)) if 'properties' in d else d  # a YAML patch's list or map, or an export
        sch = [x for x in props.get('mSchematics') or [] if isinstance(x, str)]
        e = {k: v for k, v in props.items() if k != 'mSchematics' and not isinstance(v, dict)}
        if sch: e['schematics'] = [{'id': leaf(x), 'name': nm(x)} for x in sch]
        if props.get('mItems'): e['items'] = [item(x[0], x[1]) if isinstance(x, list) else x for x in props['mItems']]
        if d.get('class'): e['class'] = leaf(d['class'])
        out.append(e)
    return out
rows, cheats, unread = [], 0, []
for op, s in sorted(S.items(), key=lambda kv: (kind(*kv), leaf(kv[0]))):
    k = kind(op, s)
    if k == 'cheat': cheats += 1; continue
    un = s.get('mUnlocks') or []
    other = [{kk: vv for kk, vv in u.items()} for u in un if isinstance(u, dict) and u and not set(u) & {'mRecipes', 'mSchematics'}]
    row = {'id': leaf(op), 'path': op, 'kind': k, 'type': s.get('mType') or 'not set in the file (inherited)', 'name': NAMES.get(op),
           'tier': s.get('mTechTier')}
    at = number(op)
    if at: row['milestone'] = '%d-%d' % at
    if leaf(op) in TREE: row['mam'] = TREE[leaf(op)]
    elif k == 'MAM research': row['mam'] = {'tree': (re.search(r'/MAM/Schematics/([^/]+)', op) or re.search(r'/Research/([^/]+)', op) or [None, None])[1], 'note': 'tree from the folder; no tree node found'}
    row['cost'] = costs(s.get('mCost'))
    if not s.get('mCost'): row['costNote'] = 'no cost in the file' + ('; bought as an Alternate Shop offer, see deliveryTasks' if k.startswith('alternate') else '')
    row['unlocks'] = {'recipes': [recipe(r) for r in dict.fromkeys(collect(un, 'mRecipes', []))],
                      'schematics': [{'id': leaf(x), 'name': nm(x)} for x in dict.fromkeys(collect(un, 'mSchematics', []))]}
    if other: row['unlocks']['other'] = other
    if s.get('mSchematicDependencies'): row['dependencies'] = deps(s['mSchematicDependencies'])
    if op in yaml_only: row['source'] = 'YAML patch only (base-game schematic; fields the patch does not set are not readable)'; unread.append(leaf(op))
    rows.append(row)
# --- delivery tasks ---
CAT = {}
for f in G.glob(RAW2 + '/**/Categories/*.uasset', recursive=True):
    ex = exports(f); d = next((v for k, v in ex.items() if k.startswith('Default__')), {})
    CAT[opof(f, RAW2)] = clean(text(d.get('mDisplayName')) or '')
tasks, other_tasks = [], Counter()
for f in sorted(G.glob(RAW2 + '/**/DT_*.uasset', recursive=True)):
    ex = exports(f); main = ex.get(f.rsplit('/', 1)[1][:-7]) or next((v for v in ex.values() if isinstance(v, dict) and 'mCosts' in v), {})
    rew = [ex.get(r, {}) for r in main.get('mRewardObjects') or [] if isinstance(r, str)]
    rs = [x for r in rew for x in r.get('mSchematics') or []]
    cat = CAT.get(main.get('mCategory'), leaf(main.get('mCategory') or '?'))
    shop = 'AlternateShop' in f
    if not rs and not shop: other_tasks[cat] += 1; continue
    t = {'id': f.rsplit('/', 1)[1][:-7], 'folder': f.split('/Delivery/')[1].rsplit('/', 1)[0], 'category': cat, 'name': clean(text(main.get('mName')) or ''),
         'cost': costs(main.get('mCosts')),
         'rewards': [{'id': leaf(x), 'name': nm(x)} for x in rs],
         'otherRewards': [{k: v for k, v in r.items() if k != 'mSchematics'} for r in rew if not r.get('mSchematics')],
         'dependencies': deps([ex.get(d, {}) for d in main.get('mTaskDependencies') or [] if isinstance(d, str)])}
    tasks.append(t)
REWARDED = defaultdict(list)
for t in tasks:
    for r in t['rewards']: REWARDED[r['id']].append(t['id'])
for row in rows:
    if row['id'] in REWARDED: row['boughtOrEarnedBy'] = REWARDED[row['id']]
alts_unsold = [r['id'] for r in rows if r['kind'].startswith('alternate') and r['id'] not in REWARDED]
result = {'version': VERSION, 'read': datetime.date.today().isoformat(),
  'source': f'SF+ {VERSION} mod paks plus the SatisfactoryPlus DataForge progression YAML; display names from the string tables',
  'counts': {'schematics': len(rows), 'byKind': Counter(r['kind'] for r in rows), 'cheatSchematicsLeftOut': cheats, 'deliveryTasksListed': len(tasks), 'deliveryTasksLeftOut (no schematic reward), by category': other_tasks},
  'schematics': rows, 'deliveryTasks': tasks,
  'notRead': {'vanillaResearchTreesPatchedByYaml': vanilla_trees, 'yamlOnlyBaseGameSchematics': unread, 'unmatchedRecipes': sorted(unmatched_recipes), 'itemsWithoutName': sorted(unmatched_items), 'alternatesWithNoShopOffer': alts_unsold}}
json.dump(result, open(sys.argv[9], 'w'), indent=1, ensure_ascii=False, default=str)
print(json.dumps(result['counts'], default=str)); print(json.dumps(result['notRead'])[:3000])
