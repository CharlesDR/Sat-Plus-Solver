"""Check what a dataset still copies from the older one against the mod files (A115).

build.py and final.py replace recipes. Building power and costs, unlock tiers, alternates and miner
rows stay as the base dataset has them. This compares them with the mod files and says how many differ,
before and after the version's corrections.json.

usage: fields.py raw mods strtables.json <dataset> out <version> <repository>
writes out/fields-<version>.md and out/fields-<version>.json (the corrections still missing)
"""
import sys
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
from common import *  # noqa: F403 (the shared lookups)


class Check:
    """One kind of field: what was compared, what differs from the dataset, what still differs once corrected."""
    def __init__(self, title): self.title = title; self.n = 0; self.diff = []; self.left = []; self.unread = []
    def compare(self, name, dataset, files, corrected):
        self.n += 1
        if dataset != files: self.diff.append((name, dataset, files))
        if corrected != files: self.left.append((name, corrected, files))

# --- power ---
power = Check('Building power (MW)')
def draw(c):
    b = BUILDINGS.get(c)
    if not b: return None
    cls = b[1] if isinstance(b, tuple) else None
    props = {}
    if cls: props = asset(f'Build_{cls}') or {}
    else:
        for x in (recipe_of(c) or {}).get('mProduct') or []:
            built = final(x['ItemClass']).get('mBuildableClass') if isinstance(x, dict) and x.get('ItemClass') else None
            if built: props = final(built)
        props = props or asset(f'Build_{b}') or {}
    if isinstance(b, tuple) and len(b) > 2: props = {**props, **{p: v for p, v in CLASSWIDE.get(b[2], [])}}
    if 'mPowerProduction' in props: return -Fraction(str(props['mPowerProduction']))
    own = (props.get('mPowerOptions') or {}).get('mNormalPowerConsume', props.get('mPowerConsumption'))
    return None if own is None else Fraction(str(round(own, 4)))
fixes = {'machinePower': {}, 'buildCosts': {}, 'recipeTiers': defaultdict(list)}
for n, m in MACHINES.items():
    if 'AveragePower' not in m: continue
    drawn = [draw(c) for c in SECTIONS[n]]
    if not drawn or None in drawn: power.unread.append(n); continue
    had = -(1 if not m['AveragePower'].startswith('-') else -1) * num(m['AveragePower'])
    c = CORR.get('machinePower', {}).get(n)
    power.compare(n, had, sum(drawn), Fraction(str(c['powerMW'])) if c else had)
for n, _, files in power.left: fixes['machinePower'][n] = {'powerMW': float(files)}

# --- build costs, per component ---
cost = Check('Build costs')
components = {}
for s in SECTIONS.values(): components.update(s)
for c, had in components.items():
    r = recipe_of(c) if c in BUILDINGS else None
    ing = [(part(i['ItemClass']) or leaf(i['ItemClass']), i.get('Amount', 1)) for i in (r or {}).get('mIngredients') or [] if i.get('ItemClass')]
    if not ing: cost.unread.append(c); continue
    fmt = lambda d: ', '.join(f'{p} {show(a)}' for p, a in sorted(d.items()))
    now = CORR.get('buildCosts', {}).get('costs', {}).get(c)
    cost.compare(c, fmt(had), fmt(dict(ing)), fmt(now or had))
    if cost.left and cost.left[-1][0] == c: fixes['buildCosts'][c] = dict(ing)

# --- recipe tiers: a recipe is there once its own milestone and its building's are ---
tiers = Check('Recipe tiers (major)'); minor = 0
tier = lambda s: tuple(int(x) for x in s.split('-'))
CLASS = {i: leaf(cls) for cls, _, _, i in PAIRS}
TIER_FIX = {r: g['tier'] for g in CORR.get('recipeTiers', []) for r in g['recipes']}
def building_tier(n):
    ts = [MILESTONE.get('Recipe_' + first(BUILDINGS[c]) + '_C') for c in SECTIONS.get(n, {}) if c in BUILDINGS]
    return max((t for t in ts if t), default=None)
KEPT = {r[4] for r in csv.reader(open(REPO + '/docs/data-review/tier-mismatches.csv')) if r[8] == 'game_data'}  # Charles's choice (A83)
has_recipe = {GDJ['Recipes'][i]['Machine'] for i in CLASS}; by_drive = {}
lowest = {}
for r in GDJ['Recipes']: lowest[r['Machine']] = min(lowest.get(r['Machine'], (99, 0)), tier(r['Tier']))
for i, r in enumerate(GDJ['Recipes']):
    name, cls = r['Name'], CLASS.get(i)
    if r.get('Alternate') or name in KEPT or 'Miner' in r['Machine'] or r['Machine'] in ('Handgun', 'Space Elevator'): continue
    own = MILESTONE.get(cls); built = building_tier(r['Machine'])
    if cls and (cls in RESEARCH or not own): continue  # research has no milestone; the planner gives it none
    if not cls:
        # Generators, heaters and extractors have no recipe in the files: the building decides. A later tier
        # than the building's other recipes is the fuel's, and stays.
        if r['Machine'] in has_recipe: continue
        if not built:
            for c in SECTIONS.get(r['Machine'], {}):
                drive = c in BUILDINGS and HARD_DRIVE.get('Recipe_' + first(BUILDINGS[c]) + '_C')
                if drive: by_drive[r['Machine']] = drive
        if not built or (tier(r['Tier']) > max(lowest[r['Machine']], built)): continue
    files = max(t for t in (own, built) if t)
    had = tier(OVERRIDES['recipeTiers'].get(name, r)['tier' if name in OVERRIDES['recipeTiers'] else 'Tier'])
    now = tier(TIER_FIX[name]) if name in TIER_FIX else had
    if had[0] == files[0] and had != files: minor += 1
    tiers.compare(name, f'T{had[0]}', f'T{files[0]}', f'T{now[0]}')
    fix = fixes['recipeTiers']['%d-%d' % files]
    if now[0] != files[0] and name not in fix: fix.append(name)

# --- alternates ---
alts = Check('Alternate unlocks')
RESEARCH_BY_NAME = {clean(text(SCHEMATICS[op].get('mDisplayName'))): SCHEMATICS[op] for ops in RESEARCH.values() for op in ops}
PART_TIER = {p['Name']: tier(p['Tier'])[0] for p in GDJ['Parts']}
dearest = lambda names: f"research T{max((PART_TIER.get(n, 0) for n in names), default=0)}"  # the label's rule (A82)
for a in read(DATA + 'alternate-unlocks.json')['alternates']:
    n = clean(a['schematic'])
    if a['unlock'] == 'hard-drive': had, files = 'hard drive', n in HARD_DRIVE.values() and 'hard drive'  # the files name no milestone for it
    else:
        s = RESEARCH_BY_NAME.get(n)
        had, files = dearest(a['costs']) if 'costs' in a else f"research T{a['tier']}", s and dearest(part(c['ItemClass']) for c in s.get('mCost') or [])
    if files: alts.compare(a['recipe'], had, files, had)
    else: alts.unread.append(a['recipe'])

# --- miners: fluids, drills and modules ---
miner = Check('Miner rows')
for c, had in (('Drill_T2', MINER['unlocks']['drills']['2']), ('Drill_T3', MINER['unlocks']['drills']['3']), ('Smelter', MINER['unlocks']['modules']['smelter'])):
    miner.compare('unlock ' + c, had, '%d-%d' % MILESTONE[f'Recipe_Module_{c}_C'], had)
FLUID_ROW = re.compile(r'^(.*) / (.*) - normal Mk\.(\d) \(MM Fluid Module\)$')
rows = defaultdict(dict)
for r in GDJ['Recipes']:
    m = FLUID_ROW.match(r['Name'])
    if m:
        ore = next(p for p in r['Parts'] if not p['Amount'].startswith('-')); fluid = next(p for p in r['Parts'] if p['Amount'].startswith('-'))
        rows[ore['Part']][fluid['Part'], int(m[3])] = (num(ore['Amount']), num(fluid['Amount']))
HEAD = {1: 60, 2: 120, 3: 240}  # ore a minute on a normal node; the build checks them against every dataset row
for f in sorted(glob.glob(RAW + '/**/AssetDatas/Miner/PDA_Extract_*.uasset', recursive=True)):
    p = next(iter(props_of(f).values())); ore = part(p.get('mResourceClass') or '')
    if not ore or ore not in rows: miner.unread.append(ore or os.path.basename(f)[12:-7]); continue
    need = p.get('mDrillTier', 1); had = MINER['unlocks']['minDrill'].get(ore, 1)
    miner.compare(f'{ore} drill', f'Mk.{had}', f'Mk.{need}', f'Mk.{had}')
    fluids = {part(k): (1 + Fraction(str(v['ProductionTimeMulti'])), Fraction(v['mNormalFluidCountPerSecond'], 1000) * 60) for k, v in p.get('mFluidInfo') or []}
    miner.compare(f'{ore} fluids', ', '.join(sorted({k[0] for k in rows[ore]})), ', '.join(sorted(fluids)), ', '.join(sorted({k[0] for k in rows[ore]})))
    for (fluid, mk), had in rows[ore].items():
        if fluid not in fluids: continue
        files = (HEAD[mk] * fluids[fluid][0], fluids[fluid][1]); say = lambda t: f'{show(t[0])} ore, {show(t[1])} fluid'
        miner.compare(f'{ore} with {fluid}, Mk.{mk}', say(had), say(files), say(had))

# --- Filtrators and turbines: buildings whose rates are in data assets, not recipes ---
rates = Check('Filtrator and turbine rates')
def flows(r, amounts={}):
    out = Counter()
    for p in r['Parts']: out[p['Part']] += (-1 if p['Amount'].startswith('-') else 1) * num(amounts.get(p['Part'], p['Amount'])) * 60 / num(r['BatchTime'])
    return ', '.join(f'{p} {float(a):+g}' for p, a in sorted(out.items()))
def assets_at(folder): return [next(v for k, v in props_of(f).items() if 'PDA_' in k) for f in sorted(glob.glob(f'{RAW}/**/AssetDatas/{folder}/*PDA_*.uasset', recursive=True))]
found = {}  # (building, fluid used) -> flows a minute
seconds = lambda d, key: Fraction(str(round(d.get(key, 6), 4)))
for p in assets_at('Cleaner'):
    out = Counter(); per = 60 / seconds(p, 'mProductionTime')
    for key, sign in (('mInFluid', -1), ('mOutFluid', 1)):
        if part(p[key]['ItemClass']): out[part(p[key]['ItemClass'])] += sign * Fraction(p[key]['Amount'], 1000) * per
    for x, sign in [(p.get('mCleanerItemInfo') or {}, -1)] + [(b, 1) for b in p['mBypassProducts']]:
        if x.get('mProduceItem'): out[part(x['mProduceItem'])] += sign * x['mProduceAmount'] * 60 / seconds(x, 'mProductionTime')
    found['Filtrator', part(p['mInFluid']['ItemClass'])] = out
for p in assets_at('RRD/RP/Turbine'):
    name = {1: 'Turbine Mk.1', 2: 'Turbine Mk.2', 3: 'Turbine Generator Super HV'}[p.get('mTier', 1)]; per = 60 / seconds(p, 'mDuration')
    found[name, part(p['mItem']['ItemClass'])] = Counter({part(x['ItemClass']): sign * Fraction(x['Amount'], 1000) * per for x, sign in ((p['mItem'], -1), (p['mWasteItem'], 1))})
for r in GDJ['Recipes']:
    at = r['Machine'] if r['Machine'] == 'Filtrator' else r['Machine'].split(' - ')[0].replace(' (MP)', '')
    if at not in {b for b, _ in found}: continue
    out = next((v for (b, fluid), v in found.items() if b == at and any(p['Part'] == fluid and p['Amount'].startswith('-') for p in r['Parts'])), None)
    if not out: rates.unread.append(r['Name']); continue
    fix = CORR.get('recipes', {}).get(r['Name'], {}).get('amounts', {})
    rates.compare(r['Name'], flows(r), ', '.join(f'{p} {float(a):+g}' for p, a in sorted(out.items())), flows(r, fix))

L = ['## Fields copied from the older dataset\n',
     'Building power and costs, unlocks and miner rows are copied from the base dataset, then checked against the mod files by `tooling/mod-extract/fields.py` (A115).\n',
     '| Field | Compared | Differ from the dataset | Corrected | Still differ | Not in the files |', '|---|---|---|---|---|---|']
CHECKS = [power, cost, tiers, alts, miner, rates]
for c in CHECKS: L.append(f'| {c.title} | {c.n} | {len(c.diff)} | {len(c.diff) - len(c.left)} | {len(c.left)} | {len(c.unread)} |')
L.append(f"\nTiers Charles kept (A83) are left out: {', '.join(sorted(KEPT))}.")
for m, d in by_drive.items(): L.append(f'\n{m} has no milestone: only the hard drive "{d}" unlocks it. The planner keeps the dataset\'s tier.')
L.append(f"\nAnother {minor} recipes have the right tier but a different milestone number inside it. Max tier picks whole tiers, so they stay as they are.")
for c in CHECKS:
    if c.left: L += [f'\n### {c.title}: still different\n', '| Name | Planner | Mod files |', '|---|---|---|'] + [f'| {a} | {show(b)} | {show(d)} |' for a, b, d in c.left]
    if c.unread: L.append(f'\n{c.title}, not in the files: {", ".join(sorted(set(c.unread)))}.')
open(f'{OUT}/fields-{VERSION}.md', 'w').write('\n'.join(L) + '\n')
fixes['recipeTiers'] = {t: r for t, r in fixes['recipeTiers'].items() if r}
json.dump(fixes, open(f'{OUT}/fields-{VERSION}.json', 'w'), indent=1, ensure_ascii=False)
for c in CHECKS: print(c.title, 'compared', c.n, 'differ', len(c.diff), 'left', len(c.left), 'unread', len(c.unread))
