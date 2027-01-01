"""Add the mod files' new recipes to a version's dataset, where nothing needs a person to decide.

final.py replaces changed recipes and lists the mod recipes the dataset lacks in not-in-dataset-<version>.json.
This adds each of those that:
- mod-versions/recipe-decisions.json doesn't rule on (it holds Charles's standing calls; "in" adds a recipe
  with the tier it gives, "out" leaves it out for good, "ask" lists it for him with the rule's reason),
- is not a packaging recipe (SF+ rewrites those while the game loads; the dataset keeps its own),
- names a machine and parts the dataset has, and a name no dataset recipe has,
- doesn't repeat a dataset recipe's machine and parts (two assets for one recipe),
- is unlocked by a milestone (its tier) or MAM research (tier 0-0; research.py places the research).
Everything else is listed with why it was left out; one that nothing unlocks is listed apart, as unused. Alternates wait for a person: their unlock label (A82)
and Alternate Shop offer are not read yet.

usage: added.py raw mods strtables.json <dataset> out <version> <repository>
The dataset is final.py's game_data-<version>.json. Writes it with the new recipes as out/dataset-<version>.json,
and out/added-<version>.md and .json.
"""
import sys
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
from common import *  # noqa: F403 (the shared lookups)

GD = sys.argv[4]
NEW = json.load(open(f'{OUT}/not-in-dataset-{VERSION}.json'))
REACH = json.load(open(f'{OUT}/reach.json'))
RULES = read(f'{REPO}/mod-versions/recipe-decisions.json').get('rules', [])
MACHINE_NAMES = {m['Name'] for m in GDJ['Machines']} | {m['Name'] for m in GDJ['MultiMachines']}
RECIPE_NAMES = {r['Name'] for r in GDJ['Recipes']}
family = lambda m: re.sub(r'^Farming Platform \((\w+ Plot).*\)$', r'\1', m)
key = lambda r: (family(r['Machine']), frozenset(p['Part'] for p in r['Parts']))
HAVE = {key(r): r['Name'] for r in GDJ['Recipes']}
MARK = f'mod-files_{VERSION}'


def rule_for(r):
    for rule in RULES:
        if all(re.search(rule[f], str(r.get({'name': 'Name', 'machine': 'Machine', 'class': '_class'}[f]) or ''))
               for f in ('name', 'machine', 'class') if f in rule):
            return rule
    return None


def is_pack(r):
    return any(t in ('Recipe.Package', 'Recipe.Unpackage') for t in r['_tags']) or re.match(r'(Packaged|Unpack)', r['Name'] or '')


def unlock(cls):
    """The recipe's tier and how it is unlocked, or None and why not."""
    c = leaf(cls)
    if c in MILESTONE: return '%d-%d' % MILESTONE[c], 'milestone'
    if c in RESEARCH:
        return '0-0', 'MAM research: ' + ', '.join(sorted(clean(text(SCHEMATICS[s].get('mDisplayName'))) or leaf(s) for s in RESEARCH[c]))
    if c in HARD_DRIVE: return None, f'an alternate ("{HARD_DRIVE[c]}"): its unlock label and tier are set by hand'
    if cls in REACH: return None, 'unlocked by ' + ', '.join(REACH[cls]) + ', which gives no tier'
    return None, 'nothing in the mod files unlocks it'


def decide(r):
    rule = rule_for(r)
    if rule and rule['decision'] == 'in': return 'in', rule.get('tier'), rule['why']
    if rule: return rule['decision'], None, rule['why']
    if is_pack(r): return 'out', None, 'packaging: SF+ rewrites these while the game loads, so the dataset keeps its own'
    odd = [x for x in [r['Name'] or '?', r['Machine']] + [p['Part'] for p in r['Parts']] if x.startswith('?')]
    if odd or not r['Name']: return 'ask', None, 'names not readable: ' + ', '.join(odd or ['the recipe'])
    if r['Machine'] not in MACHINE_NAMES: return 'ask', None, f'machine "{r["Machine"]}" is not in the dataset'
    new_parts = sorted({p['Part'] for p in r['Parts']} - PARTS)
    if new_parts: return 'ask', None, 'new parts (their tier and sink points are needed): ' + ', '.join(new_parts)
    if key(r) in HAVE: return 'ask', None, f'same machine and parts as the dataset recipe "{HAVE[key(r)]}"'
    if r['Name'] in RECIPE_NAMES: return 'ask', None, f'a dataset recipe already has the name "{r["Name"]}"'
    tier, how = unlock(r['_class'])
    if tier: return 'in', tier, how
    return ('unused' if how.startswith('nothing') else 'ask'), None, how


rows, added, seen = [], [], set()
for r in NEW:
    decision, tier, why = decide(r)
    if decision == 'in':
        if not tier: decision, why = 'ask', f'recipe-decisions.json adds it without a tier ({why})'
        elif r['Name'] in seen: decision, why = 'ask', 'the mod files have two recipes of this name'
    if decision == 'in':
        seen.add(r['Name'])
        added.append({'Name': r['Name'], 'Machine': r['Machine'], 'BatchTime': r['BatchTime'], 'Tier': tier,
                      'Parts': [{'Part': p['Part'], 'Amount': p['Amount']} for p in r['Parts']], 'Mark': MARK})
    rows.append({'recipe': r['Name'], 'machine': r['Machine'], 'class': leaf(r['_class']), 'decision': decision, 'tier': tier, 'why': why,
                 'parts': ', '.join(f"{p['Part']} {p['Amount']}" for p in r['Parts']), 'batch': r['BatchTime']})
gd = json.load(open(GD))
gd['Recipes'] += added
json.dump(gd, open(f'{OUT}/dataset-{VERSION}.json', 'w'), indent=1, ensure_ascii=False)
json.dump(rows, open(f'{OUT}/added-{VERSION}.json', 'w'), indent=1, ensure_ascii=False)

L = ['## Recipes new in the mod files\n',
     f'`tooling/mod-extract/added.py` sorts the {len(rows)} mod recipes that match no dataset recipe. Rules and standing calls: its docstring and `mod-versions/recipe-decisions.json`.\n']
for decision, title in (('in', 'Added'), ('ask', 'Left out until someone decides'), ('unused', 'Left out: nothing unlocks them'), ('out', 'Left out')):
    these = [x for x in rows if x['decision'] == decision]
    if not these: continue
    L += [f'\n### {title} ({len(these)})\n', '| Recipe | Machine | Per batch | Batch (s) | ' + ('Tier | ' if decision == 'in' else '') + 'Why |',
          '|---|---|---|---|---|' + ('---|' if decision == 'in' else '')]
    for x in sorted(these, key=lambda x: (x['machine'], x['recipe'] or '')):
        L.append(f"| {x['recipe']} | {x['machine']} | {x['parts']} | {x['batch']} | " + (f"{x['tier']} | " if decision == 'in' else '') + f"{x['why']} |")
open(f'{OUT}/added-{VERSION}.md', 'w').write('\n'.join(L) + '\n')
print('new recipes', len(rows), {d: sum(x['decision'] == d for x in rows) for d in ('in', 'ask', 'unused', 'out')})
