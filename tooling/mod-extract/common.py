"""What fields.py, added.py and schematics.py share: the mod files, the dataset and the schematics.

Each of them is run as: <script> raw mods strtables.json <dataset> out <version> <repository> [...].
"""
import sys, os, json, re, glob, csv
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
from collections import Counter, defaultdict
from fractions import Fraction
from assets import CDO, CLASSWIDE, GDJ, MODS, OUT, PATCHED, RAW, dname, final, text
from uasset import Pkg, R
VERSION, REPO = sys.argv[6:8]
DATA = REPO + '/data/'
read = lambda f: json.load(open(f)) if os.path.exists(f) else {}
CORR = read(f'{REPO}/mod-versions/{VERSION}/corrections.json')
OVERRIDES = read(DATA + 'overrides.json'); MINER = read(DATA + 'miner-model.json')['modularMiner']
PAIRS = json.load(open(OUT + '/pairs.json')); PARTNAMES = json.load(open(OUT + '/part-names.json'))
PARTS = {p['Name'] for p in GDJ['Parts']}
leaf = lambda op: op.rsplit('.', 1)[-1]
BY_LEAF = defaultdict(list)
for op in sorted(set(CDO) | set(PATCHED)):
    if '/KPatchwork' not in op and '/MkPlus' not in op: BY_LEAF[leaf(op)].append(op)

# Building or component name in the dataset: its building recipe, and its building where the recipe doesn't
# name one (base game and Refined Power).
BUILDINGS = {
    'Smelter': 'SmelterBasicMk1', 'Sorter': 'Sorter', 'Reformer': 'SoldifierAndCooler', 'Wet Washer': 'OreWascher',
    'Filtrator': ('Cleaner_2', 'Cleaner2'), 'A.I. Fluid Packer': 'AB_FluidPacker', 'Chemical Reactor': 'ChemReactor',
    'Flexible Blast Furnace': 'FlexibleBlastFurnaceSmelter', 'Algal Mass Extractor Mk.1': 'BioWaterExtractor_SF+',
    'Air Collector': 'AirCollector', 'Mini Water Extractor': ('AB_MiniExtractor', 'AB_MiniEx'),
    'Constructor': 'ConstructorMk1', 'Space Elevator': 'SpaceElevator', 'Biomass Burner': 'GeneratorBiomass_Automated',
    'Assembler': 'AssemblerMk1', 'Water Extractor': ('WaterPump', 'WaterPump', '/Script/FactoryGame.FGBuildableWaterPump'),
    'Foundry': 'SmelterMk1', 'Refinery': 'OilRefinery', 'Oil Extractor': ('OilPump', 'OilPump'), 'Manufacturer': 'ManufacturerMk1',
    'Crusher': 'Crusher', 'Blender': 'Blender', 'Resource Well Extractor': 'FrackingExtractor',
    'Resource Well Pressurizer': ('FrackingSmasher', 'FrackingSmasher'), 'Seed Extractor': 'SF+_SeedExtractor',
    'Cooking Hub': 'FF_CookingHub', 'Composter': 'FSF+Composter', 'Doggo House': 'FF_DoggoHouse',
    'Slug Terrarium': 'SlugTerrarium', 'Coal-Powered Generator': ('GeneratorCoal', 'GeneratorCoal'),
    'Fuel-Powered Generator': ('GeneratorFuel', 'GeneratorFuel'), 'Nuclear Power Plant': ('GeneratorNuclear', 'GeneratorNuclear'),
    'Particle Accelerator': 'HadronCollider', 'Converter': 'Converter', 'Quantum Encoder': 'QuantumEncoder',
    'Alien Power Augmenter': 'AlienPowerBuilding',
    'Modular Miner (only)': 'ModularMiner', 'Modular Miner Standard Mining Head': 'Module_Drill_T1',
    'Modular Miner Hardened Mining Head': 'Module_Drill_T2', 'Modular Miner Diamond Mining Head': 'Module_Drill_T3',
    'Modular Miner Smelter Module': 'Module_Smelter', 'Modular Miner Crusher Module': 'Module_Crusher',
    'Modular Miner Fluid Module': 'Module_Fluid',
    'Modular Power Cooling Platform': 'RP_MP_CoolingPlatform', 'Modular Power Flue Gas Stack': 'RP_MP_Co2Cooler',
    'Modular Power Steam Stack': 'RP_MP_SteamCooler', 'Modular Power Boiler Platform': 'RP_MP_BoilerPlatform',
    'Modular Power Solid Biomass Heater': 'RP_MP_BiomassHeater', 'Modular Power Solid Fuel Heater': 'RP_MP_CoalHeater',
    'Modular Power Solution Heater': 'RP_MP_SolutionHeater', 'Modular Power Nuclear Heater': 'RP_MP_NuclearHeater',
    'Modular Power Boiler Mk.1': 'RP_MP_BoilerMk1', 'Modular Power Boiler Mk.2': 'RP_MP_BoilerMk2',
    'Modular Power Turbine Mk.1': 'RP_MP_TurbineMk1', 'Modular Power Turbine Mk.2': 'RP_MP_TurbineMk2',
    'Modular Power MV Generator': 'SF+_MP_MVGenerator', 'Modular Power HV Generator': 'SF+_MP_HVGenerator',
    'Modular Power Converter Platform': 'RP_MP_ConverterPlatform', 'Modular Power Super HV Turbine': 'RP_MP_SuperTurbine',
    'Modular Power Super HV Generator': 'RP_MP_SuperGenerator', 'Modular Power Super Conductor Platform': 'RP_MP_SuperPlatform',
    'Ficsit Farming Platform Mk.1': 'FF_FarmingPlatformMk2', 'Ficsit Farming Crop Plot': 'FF_CropPlot',
    'Ficsit Farming Tree Plot': 'FF_TreePlot', 'Ficsit Farming Mycelia Plot': 'FF_MyceliaPlot',
    'Ficsit Farming Harvester Module': 'FF_PlotMod_Harvester', 'Ficsit Farming Greenhouse Module': 'FF_PlotMod_Greenhouse',
    'Ficsit Farming Irrigation Module': 'FF_PlotMod_Irrigation',
}

def first(b): return b if isinstance(b, str) else b[0]
def num(s): return abs(sum(Fraction(x) for x in s.strip().lstrip('-').split(' ')))
def show(x): return str(x) if isinstance(x, str) else f'{float(x):g}'
def asset(name):
    found = BY_LEAF.get(name + '_C', [])
    return final(found[0]) if found else None
def recipe_of(c):
    return asset('Recipe_' + first(BUILDINGS[c]))
def part(op):
    n = (dname(op) or '').replace('™', '').strip(); n = PARTNAMES.get(n, n)
    return n if n in PARTS else None

# --- the dataset, with this version's corrections applied ---
used = {r['Machine'] for r in GDJ['Recipes']}
for m in GDJ['MultiMachines']:
    if m['Name'] in used: used |= {x['Name'] for x in m.get('Machines', [])}
used.discard('Handgun')  # placeholder for "MM Smelter Module" and the like, which the planner leaves out
MACHINES = {m['Name']: m for m in GDJ['Machines'] if m['Name'] in used or m['Name'] == 'Resource Well Pressurizer'}
def sections(m):
    out = {}; at = m['Name']
    for c in m['Cost']:
        if num(c['Amount']) == 0: at = c['Part']; out.setdefault(at, Counter())
        else: out.setdefault(at, Counter())[c['Part']] += num(c['Amount'])
    return out
SECTIONS = {n: sections(m) for n, m in MACHINES.items()}

# --- schematics ---
def props_of(f):
    p = Pkg(open(f, 'rb').read()); out = {}
    for e in p.exports:
        try: r = R(p, e['pos']); r.u8(); out[e['name']] = r.props()
        except Exception: pass
    return out
def collect(v, key, out):
    if isinstance(v, dict):
        for k, x in v.items():
            if k == key and isinstance(x, list): out += [y for y in x if isinstance(y, str)]
            else: collect(x, key, out)
    elif isinstance(v, list):
        for x in v: collect(x, key, out)
    return out
clean = lambda s: re.sub(r'\s+', ' ', (s or '').replace('™', '')).strip()
SCHEMATICS = {}
for f in glob.glob(RAW + '/**/*Schem*.uasset', recursive=True):
    try: ex = props_of(f)
    except Exception: continue
    op = re.sub(r'^FactoryGame/Mods/(GameFeatures/)?([^/]+)/Content/', r'/\2/', f[len(RAW) + 1:-7]); op += '.' + op.rsplit('/', 1)[1] + '_C'
    p = next((v for k, v in ex.items() if k.startswith('Default__')), {})
    p['mUnlocks'] = [ex.get(u, {}) if isinstance(u, str) else u for u in p.get('mUnlocks') or []]
    SCHEMATICS[op] = p
for op, patches in PATCHED.items():
    if 'Schematic' in op or op in SCHEMATICS:
        for _, path, value in patches:
            if path in ('mType', 'mTechTier', 'mUnlocks', 'mCost', 'mDisplayName'): SCHEMATICS.setdefault(op, {})[path] = value
def unlocks(s, seen=()):
    rs = collect(s.get('mUnlocks'), 'mRecipes', [])
    for x in collect(s.get('mUnlocks'), 'mSchematics', []):
        if x in SCHEMATICS and x not in seen: rs += unlocks(SCHEMATICS[x], seen + (x,))
    return rs
MILESTONE, RESEARCH, HARD_DRIVE = {}, defaultdict(set), {}
number = lambda op: (lambda m: m and (int(m[1]), int(m[2])))(re.match(r'Schematic_SF\+_T(\d+)_(\d+)_C$', leaf(op)))
for op, s in SCHEMATICS.items():
    kind = str(s.get('mType')); at = number(op); name = clean(text(s.get('mDisplayName')))
    for r in set(unlocks(s)):
        r = leaf(r)
        if 'Milestone' in kind and at: MILESTONE[r] = min(MILESTONE.get(r, (99, 0)), at)
        elif 'MAM' in kind: RESEARCH[r].add(op)
        elif name.startswith('Alternate: '): HARD_DRIVE[r] = name
assert MILESTONE, 'no milestones found: are the schematics in raw/?'

