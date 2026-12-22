import sys, os, json, re, struct
sys.path.insert(0, sys.argv[0].rsplit('/',1)[0])
from assets import CDO, MODS, OUT, PATCHED, dname, final, is_fluid, skipped_queries, text
from mods import installed

from fractions import Fraction
def f32str(x):
    t = struct.unpack('<f', struct.pack('<f', x))[0]
    for nd in range(0, 10):
        s = f'{x:.{nd}f}'
        if struct.unpack('<f', struct.pack('<f', float(s)))[0] == t: break
    return s
def amt(n, fluid):
    q = Fraction(n, 1000) if fluid else Fraction(n)
    if q.denominator == 1: return str(q.numerator)
    s = str(float(q))
    return s if Fraction(s) == q else f'{q.numerator}/{q.denominator}'

NONMACHINE = re.compile(r'BuildGun|WorkBench|Workshop|AutomatedWorkBench|BP_.*Component', re.I)
recipes = []; names_missing = set()
all_targets = set(k for k in CDO if '/Recipe_' in k) | set(k for k in PATCHED if '/Recipe_' in k)
for op in sorted(all_targets):
    p = final(op)
    prod_in = [m for m in (p.get('mProducedIn') or []) if m and not NONMACHINE.search(m)]
    if not prod_in: continue
    def parts(lst, sign):
        out = []
        for ia in lst or []:
            ic = ia.get('ItemClass'); n = ia.get('Amount', 1)
            if not ic: continue
            nm = dname(ic) if ic else None
            if nm is None: names_missing.add(ic); nm = '?' + (ic or 'None').rsplit('.',1)[-1]
            out.append({'Part': nm, 'Amount': ('-' if sign < 0 else '') + amt(n, is_fluid(ic)), '_class': ic, '_fluid': is_fluid(ic)})
        return out
    ins = parts(p.get('mIngredients'), -1); outs = parts(p.get('mProduct'), 1)
    name = text(p.get('mDisplayName')) if p.get('mDisplayNameOverride') else None
    if not name and outs: name = outs[0]['Part']
    machines = []
    for m in prod_in:
        mn = dname(m)
        if mn is None: names_missing.add(m); mn = '?' + m.rsplit('.',1)[-1]
        machines.append(mn)
    r = {'Name': name, 'Machine': machines[0], 'BatchTime': f32str(p.get('mManufactoringDuration', 1.0)), 'Parts': ins + outs,
         '_class': op, '_machines': machines, '_machineClasses': prod_in, '_source': 'patch-only' if op not in CDO else 'pak', '_tags': p.get('mGameplayTags') or [], '_patched_by': sorted(set(s for s,_,_ in PATCHED.get(op, [])))}
    if 'mVariablePowerConsumptionConstant' in p or 'mVariablePowerConsumptionFactor' in p:
        c = p.get('mVariablePowerConsumptionConstant', 0.0); fct = p.get('mVariablePowerConsumptionFactor', 1.0)
        r['_varPower'] = {'constant': f32str(c), 'factor': f32str(fct)}
    recipes.append(r)
os.makedirs(OUT, exist_ok=True)
json.dump(recipes, open(OUT + '/extracted-recipes.json', 'w'), indent=1, ensure_ascii=False)
json.dump({'mods': installed(MODS), 'queryPatches': len(skipped_queries)}, open(OUT + '/source.json', 'w'), indent=1)
print('production recipes', len(recipes), 'missing names', len(names_missing))
print(sorted(names_missing)[:60])
print('query patches skipped', len(skipped_queries))
