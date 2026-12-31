import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { buildModel, type BuildInputs, type BuildResult } from './build';
import { MW_ITEM_ID, type Model } from './model';
import { renderReport } from './report';

const root = new URL('../../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const inputs: BuildInputs = {
  gameData: read('mod-versions/2026.3.489/game_data.json'),
  nodesCsv: read('data/nodes.csv'),
  minerModel: read('data/miner-model.json'),
  overrides: read('data/overrides.json'),
  areas: read('data/areas.json'),
  alternateUnlocks: read('data/alternate-unlocks.json'),
  buildingUnlocks: read('data/building-unlocks.json'),
  scarcityUsage: read('data/scarcity-usage.json'),
};

const errorsOf = (r: BuildResult) => r.issues.filter((i) => i.severity === 'error');

let result: BuildResult;
let model: Model;
beforeAll(() => {
  result = buildModel(inputs);
  model = result.model!;
});
const recipe = (id: string) => {
  const r = model.recipes.find((x) => x.id === id);
  if (!r) throw new Error(`no recipe ${id}`);
  return r;
};

describe('real dataset', () => {
  test('builds with no errors', () => {
    expect(errorsOf(result)).toEqual([]);
    expect(model).toBeDefined();
  });

  test('a Space Elevator phase outputs at its largest input rate (A84)', () => {
    const phases: [number, string, Record<string, number>][] = [
      [1, 'smart-plating', { 'smart-plating': 75, 'modular-frame': 25 }],
      [
        2,
        'smart-plating',
        { 'smart-plating': 500, 'versatile-framework': 500, 'automated-wiring': 250 },
      ],
      [
        3,
        'versatile-framework',
        {
          'versatile-framework': 750,
          'modular-engine': 150,
          'adaptive-control-unit': 200,
          'power-management-relay': 300,
        },
      ],
      [
        4,
        'magnetic-field-generator',
        {
          'magnetic-field-generator': 750,
          'assembly-director-system': 750,
          'thermal-propulsion-rocket': 250,
          'titan-frame': 125,
        },
      ],
      [
        5,
        'ai-expansion-server',
        {
          'ai-expansion-server': 2048,
          'biochemical-sculptor': 1500,
          'ballistic-warp-drive': 1000,
          'nuclear-pasta': 1000,
        },
      ],
    ];
    for (const [n, top, inputs] of phases) {
      const r = recipe(`space-elevator-phase-${n}`);
      const item = `virtual:space-elevator-phase-${n}`;
      expect(Object.fromEntries(r.inputs.map((f) => [f.item, f.rate]))).toEqual(inputs);
      expect(r.outputs).toEqual([{ item, rate: Math.max(...Object.values(inputs)) }]);
      expect(model.items.find((i) => i.id === item)?.per).toBe(top);
    }
  });

  test('scarcity usage factors are keyed by node resource item id (A85)', () => {
    const resources = new Set(model.nodes.map((n) => n.resource));
    for (const [id, u] of Object.entries(model.scarcityUsage ?? {})) {
      expect(resources.has(id)).toBe(true);
      expect(u).toBeGreaterThan(0);
    }
  });

  test('recipe tier overrides replace the dataset tier (A83)', () => {
    expect(recipe('rotor').tier).toBe('1-3');
    expect(recipe('thermal-propulsion-rocket').tier).toBe('8-2');
    expect(recipe('enriched-uranium').tier).toBe('8-1');
    expect(recipe('distilled-silica').tier).toBe('7-5'); // dataset tier kept (Charles, A83)
  });

  test('generated miner routes match every dataset Modular Miner row at zero boosters', () => {
    const cc = result.details!.extraction.crossCheck;
    expect(cc.checked).toBeGreaterThan(370);
    expect(cc.mismatches.filter((m) => !m.whitelisted)).toEqual([]);
  });

  test('Iron Plate: 30 Iron Ingot in, 20 Iron Plate out, 4 MW', () => {
    const r = recipe('iron-plate');
    expect(r.inputs).toEqual([{ item: 'iron-ingot', rate: 30 }]);
    expect(r.outputs).toEqual([{ item: 'iron-plate', rate: 20 }]);
    expect(r.powerMW).toBe(4);
    expect(r.machine).toBe('constructor');
  });

  test('Coal generator outputs MW equal to its machine generation', () => {
    const r = recipe('coal-coal-generator');
    const machine = model.machines.find((m) => m.id === r.machine)!;
    expect(r.kind).toBe('generator');
    expect(r.outputs).toEqual([{ item: MW_ITEM_ID, rate: 200 }]);
    expect(r.powerMW).toBe(-200);
    expect(machine.powerMW).toBe(-200);
  });

  test('pure Montanion, Mk.3, Slug Slime, full boosters → 1800/min = 900 per belt', () => {
    const r = recipe('mine:montanion-ore:pure:raw:slug-slime');
    const beltOutputs = (JSON.parse(inputs.minerModel) as { modularMiner: { beltOutputs: number } })
      .modularMiner.beltOutputs;
    expect(r.outputs).toEqual([{ item: 'montanion-ore', rate: 1800 }]);
    expect(r.outputs[0]!.rate / beltOutputs).toBe(900);
    expect(r.inputs).toEqual([{ item: 'slug-slime', rate: 30 }]);
    expect(r.node).toBe('node:montanion-ore:pure');
  });

  test('miner routes come at each drill, with their tier range and node share (DF-1)', () => {
    const top = 'mine:siterite-ore:normal:raw:dry';
    expect(recipe(`${top}:mk1`)).toMatchObject({
      machine: 'modular-miner-mk-1',
      tier: '0-5',
      supersededAt: '4-3',
      nodeShare: 0.25,
      family: top,
      outputs: [{ item: 'siterite-ore', rate: 240 }],
      route: { mk: 1 },
    });
    expect(recipe(`${top}:mk2`)).toMatchObject({
      machine: 'modular-miner-mk-2',
      tier: '4-3',
      supersededAt: '8-2',
      nodeShare: 0.5,
      family: top,
      outputs: [{ item: 'siterite-ore', rate: 480 }],
    });
    // The best drill keeps the route's id and its max output, and nothing replaces it.
    const best = recipe(top);
    expect(best).toMatchObject({ machine: 'modular-miner-mk-3', tier: '8-2', route: { mk: 3 } });
    expect(best.outputs).toEqual([{ item: 'siterite-ore', rate: 960 }]);
    expect(best.supersededAt ?? best.nodeShare ?? best.family).toBeUndefined();
    // Modules start at their own tier: Smelter T2-3, Crusher T3, Fluid T5.
    expect(recipe('mine:siterite-ore:normal:iron-ingot:dry:mk1').tier).toBe('2-6');
    expect(recipe('mine:siterite-ore:normal:crushed-siterite:dry:mk1').tier).toBe('3-0');
    expect(recipe('mine:siterite-ore:normal:raw:water:mk2').tier).toBe('5-0');
    const routes = model.recipes.filter((r) => r.route);
    // The Fluid Module unlocks after the Drill Mk.2, so no Mk.1 route takes a fluid.
    expect(routes.filter((r) => r.route!.mk === 1 && r.route!.fluid)).toEqual([]);
    for (const r of routes.filter((x) => x.route!.fluid))
      expect(Number(r.tier.split('-')[0])).toBeGreaterThanOrEqual(5);
    // Montanion Ore needs at least the Drill Mk.2.
    expect(
      routes.filter((r) => r.route!.resource === 'montanion-ore' && r.route!.mk === 1),
    ).toEqual([]);
    // Every lower-drill route names a best-drill route that exists.
    for (const r of routes.filter((x) => x.family)) expect(recipe(r.family!).route!.mk).toBe(3);
  });

  test('fracking sites use the Nitrogen benchmark (40/3 NNE × 45 × 2.5 = 1500 m³/min)', () => {
    for (const id of [
      'extract:nitrogen-gas:site',
      'extract:chlorine-gas:site',
      'extract:crude-oil:site',
    ]) {
      expect(recipe(id).outputs[0]!.rate).toBeCloseTo(1500, 9);
    }
  });

  test('model invariants: unique ids, known references, positive rates', () => {
    const items = new Set(model.items.map((i) => i.id));
    const machines = new Set(model.machines.map((m) => m.id));
    const nodes = new Set(model.nodes.map((n) => n.id));
    expect(new Set(model.recipes.map((r) => r.id)).size).toBe(model.recipes.length);
    for (const r of model.recipes) {
      expect(machines.has(r.machine)).toBe(true);
      expect(r.outputs.length).toBeGreaterThan(0);
      for (const f of [...r.inputs, ...r.outputs]) {
        expect(items.has(f.item)).toBe(true);
        expect(f.rate).toBeGreaterThan(0);
        expect(Number.isFinite(f.rate)).toBe(true);
      }
      if (r.node) expect(nodes.has(r.node)).toBe(true);
      expect(Number.isFinite(r.powerMW)).toBe(true);
    }
    // Every node class can be extracted.
    for (const n of model.nodes) expect(model.recipes.some((r) => r.node === n.id)).toBe(true);
  });

  test('Solid Fuel Heater Mk.1 (Coal): heater side 15 Coal → 15 Flue Gas; boiler 20 Water → 40 Steam (A17)', () => {
    const r = model.recipes.find((x) => x.name === 'Solid Fuel Heater Mk.1 (Coal)')!;
    expect(r.heater).toBe(true);
    expect(r.kind).toBe('production');
    expect(r.inputs).toEqual([
      { item: 'water', rate: 20 },
      { item: 'coal', rate: 15, heater: true },
    ]);
    expect(r.outputs).toEqual([
      { item: 'steam', rate: 40 },
      { item: 'flue-gas', rate: 15, heater: true },
    ]);
  });

  test('Hydrogen heater keeps boiler Water and exhaust Water apart (A17)', () => {
    const r = model.recipes.find((x) => x.name === 'Solution Heater Mk.1 (Hydrogen)')!;
    expect(r.inputs).toEqual([
      { item: 'water', rate: 50 },
      { item: 'hydrogen', rate: 60, heater: true },
    ]);
    expect(r.outputs).toEqual([
      { item: 'steam', rate: 100 },
      { item: 'water', rate: 15, heater: true },
    ]);
  });

  test('every heater recipe has one boiler pair and a fuel; nothing else is marked (A17)', () => {
    const heaters = model.recipes.filter((r) => r.heater);
    expect(heaters).toHaveLength(96);
    for (const r of heaters) {
      expect(r.inputs.filter((f) => !f.heater)).toHaveLength(1);
      expect(r.outputs.filter((f) => !f.heater)).toHaveLength(1);
      expect(r.inputs.filter((f) => f.heater).length).toBeGreaterThan(0);
    }
    for (const r of model.recipes.filter((x) => !x.heater))
      for (const f of [...r.inputs, ...r.outputs]) expect(f.heater).toBeUndefined();
  });

  test('is deterministic', () => {
    expect(buildModel(inputs).model).toEqual(model);
  });

  test('alternates carry their unlock tier (A82)', () => {
    const named = (name: string) => model.recipes.find((r) => r.name === name)!;
    // A hard drive waits on its milestone.
    expect(named('Alclad Busbar').unlock).toEqual({
      via: 'hard-drive',
      tier: 7,
      schematic: 'Alternate: Alclad Busbar',
    });
    // MAM research: the highest tier among its costs (Bar Magnet, Magnetic Core 6-3).
    expect(named('Electric Motor').unlock).toMatchObject({ via: 'mam', tier: 6 });
    // Researchable long before the recipe's own dataset tier (9-2).
    expect(named('SAM Regulator')).toMatchObject({ tier: '9-2', unlock: { tier: 2 } });
    for (const r of model.recipes) if (!r.alternate) expect(r.unlock, r.id).toBeUndefined();
    expect(result.details!.unlocks!.unlisted).toEqual(['Synthetic Power Shard']);
  });
});

describe('build costs (TI-1)', () => {
  const cost = (m: Model, id: string) =>
    Object.fromEntries(
      m.machines.find((x) => x.id === id)!.buildCost!.map((c) => [c.item, c.amount]),
    );

  test('each placed machine carries its build cost by item id', () => {
    expect(cost(model, 'constructor')).toEqual({ cable: 2, 'iron-plate': 10, screws: 10 });
    expect(model.machines.every((m) => m.buildCost && m.buildCost.length > 0)).toBe(true);
  });

  test('labels are skipped, repeats added up, negatives counted as positive', () => {
    // Base, mining head and module each list parts; "… 0" rows are labels.
    expect(cost(model, 'modular-miner-mk-1-smelter-module')).toEqual({
      'bronze-frame': 4,
      cable: 55,
      concrete: 10,
      'iron-plate': 10,
      'iron-rod': 15,
      'portable-miner': 2,
      quickwire: 150,
      'reinforced-iron-plate': 5,
      screws: 45,
      'tin-plate': 10,
    });
    expect(cost(model, 'modular-miner-mk-3')['turbo-motor']).toBe(5);
    const flipped = result.issues.filter((i) => i.code === 'machine.cost.negative');
    expect(flipped.map((i) => i.severity)).toContain('warning');
    expect(flipped.some((i) => i.message.startsWith('Modular Miner Mk.3:'))).toBe(true);
  });

  test('fractional amounts parse exactly', () => {
    const data = JSON.parse(inputs.gameData) as {
      Machines: { Name: string; Cost: { Part: string; Amount: string }[] }[];
    };
    const c = data.Machines.find((m) => m.Name === 'Constructor')!;
    c.Cost[0]!.Amount = '1 1/3';
    c.Cost[1]!.Amount = '7.5';
    const r = buildModel({ ...inputs, gameData: JSON.stringify(data) });
    expect(errorsOf(r)).toEqual([]);
    const got = cost(r.model!, 'constructor');
    expect(got['iron-plate']).toBeCloseTo(4 / 3, 12);
    expect(got.cable).toBe(7.5);
  });
});

describe('invalid inputs fail the build with a clear message', () => {
  const expectError = (mutated: Partial<BuildInputs>, code: string, text: RegExp) => {
    const r = buildModel({ ...inputs, ...mutated });
    expect(r.model).toBeUndefined();
    const errors = errorsOf(r);
    expect(errors.map((e) => e.code)).toContain(code);
    expect(errors.find((e) => e.code === code)!.message).toMatch(text);
  };

  test('unparseable amount', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Amount: string }[] }[];
    };
    data.Recipes.find((r) => r.Name === 'Iron Plate')!.Parts[1]!.Amount = 'two';
    expectError({ gameData: JSON.stringify(data) }, 'number', /Iron Plate.*cannot parse "two"/);
  });

  test('unparseable or unknown build cost (TI-1)', () => {
    const data = JSON.parse(inputs.gameData) as {
      Machines: { Name: string; Cost: { Part: string; Amount: string }[] }[];
    };
    const c = data.Machines.find((m) => m.Name === 'Constructor')!;
    c.Cost[0]!.Amount = 'ten';
    expectError({ gameData: JSON.stringify(data) }, 'number', /Constructor cost Iron Plate.*"ten"/);
    c.Cost[0] = { Part: 'Unobtainium Ingot', Amount: '1' };
    expectError(
      { gameData: JSON.stringify(data) },
      'machine.cost',
      /Constructor cost names unknown part "Unobtainium Ingot"/,
    );
  });

  test('alternate unlock for an unknown recipe or part', () => {
    const unlocks = JSON.parse(inputs.alternateUnlocks) as {
      alternates: { recipe: string; costs?: string[] }[];
    };
    unlocks.alternates[0]!.recipe = 'Iron Plate';
    unlocks.alternates[1]!.costs = ['Unobtainium Ingot'];
    const text = JSON.stringify(unlocks);
    expectError(
      { alternateUnlocks: text },
      'unlocks.unknownRecipe',
      /"Iron Plate" is not an alternate/,
    );
    expectError(
      { alternateUnlocks: text },
      'unlocks.unknownPart',
      /unknown part "Unobtainium Ingot"/,
    );
  });

  test('building unlocks that name nothing or change nothing (MV-9)', () => {
    const base = () =>
      JSON.parse(inputs.buildingUnlocks) as {
        tiers: Record<string, { tier: string; reason: string }>;
        research: Record<string, { costs: string[]; after?: string[] }>;
        machines: Record<string, (string | string[])[]>;
        recipes: Record<string, string | string[]>;
      };
    let b = base();
    b.tiers['Assembler'] = { tier: '1-6', reason: 'test' };
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.redundant',
      /"Assembler" is already tier 1/,
    );
    b = base();
    b.machines['Unobtainium Press'] = ['Basic Farming'];
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.unknownMachine',
      /"Unobtainium Press"/,
    );
    b = base();
    b.research['Basic Farming'] = { costs: ['Unobtainium Ingot'] };
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.unknownPart',
      /"Unobtainium Ingot"/,
    );
    b = base();
    b.research['Spare Research'] = { costs: ['Screws'] };
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.unusedResearch',
      /"Spare Research"/,
    );
    b = base();
    b.recipes['Unobtainium Plate'] = 'Basic Farming';
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.unknownRecipe',
      /"Unobtainium Plate"/,
    );
    b = base();
    b.research['Basic Farming'] = { costs: ['Screws'], after: ['Lost Research'] };
    expectError(
      { buildingUnlocks: JSON.stringify(b) },
      'buildings.unknownResearch',
      /"Lost Research"/,
    );
  });

  test('scarcity usage for a non-resource or a non-positive value (A85)', () => {
    const usage = (u: Record<string, unknown>) => JSON.stringify({ usage: u });
    expectError(
      { scarcityUsage: usage({ 'Iron Plate': { usage: 0.5, reason: 'test' } }) },
      'scarcityUsage.unknown',
      /"Iron Plate" is not a node resource/,
    );
    expectError(
      { scarcityUsage: usage({ 'Iron Ore': { usage: 0, reason: 'test' } }) },
      'schema',
      /scarcity-usage\.json/,
    );
    expectError(
      { scarcityUsage: usage({ 'Iron Ore': { usage: 1 } }) },
      'schema',
      /scarcity-usage\.json/,
    );
  });

  test('unknown part', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Part: string }[] }[];
    };
    data.Recipes.find((r) => r.Name === 'Iron Plate')!.Parts[0]!.Part = 'Unobtainium Ingot';
    expectError(
      { gameData: JSON.stringify(data) },
      'recipe.unknownPart',
      /unknown part "Unobtainium Ingot"/,
    );
  });

  test('node resource that is not a part', () => {
    expectError(
      { nodesCsv: `${inputs.nodesCsv}Unobtainium,0,1,0,0,\n` },
      'nodes.unknownResource',
      /"Unobtainium"/,
    );
  });

  test('node resource with no extraction route', () => {
    // Iron Ingot is a part but nothing extracts it from a node.
    expectError(
      { nodesCsv: `${inputs.nodesCsv}Iron Ingot,0,1,0,0,\n` },
      'nodes.uncovered',
      /Iron Ingot/,
    );
  });

  test('Modular Miner row with an unmapped ore prefix', () => {
    const overrides = JSON.parse(inputs.overrides) as { minerOres: Record<string, string> };
    delete overrides.minerOres.Siterite;
    expectError({ overrides: JSON.stringify(overrides) }, 'miner.ore', /prefix "Siterite"/);
  });

  test('recipe tier override naming no recipe, or the tier it already has (A83)', () => {
    type O = { recipeTiers: Record<string, { tier: string; reason: string }> };
    const unknown = JSON.parse(inputs.overrides) as O;
    unknown.recipeTiers['No Such Recipe'] = { tier: '1-0', reason: 'test' };
    expectError({ overrides: JSON.stringify(unknown) }, 'override.unknownRecipe', /No Such Recipe/);
    const same = JSON.parse(inputs.overrides) as O;
    same.recipeTiers['AI Limiter'] = { tier: '2-6', reason: 'test' };
    expectError({ overrides: JSON.stringify(same) }, 'override.redundant', /AI Limiter/);
  });

  test('dataset row that disagrees with the miner rate model', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Part: string; Amount: string }[] }[];
    };
    const row = data.Recipes.find(
      (r) => r.Name === 'Sulfur Powder / Water - pure Mk.2 (MM Fluid/Crusher Module)',
    )!;
    row.Parts.find((p) => p.Part === 'Crushed Gangue')!.Amount = '91';
    expectError(
      { gameData: JSON.stringify(data) },
      'miner.crossCheck',
      /Sulfur Powder \/ Water - pure Mk\.2/,
    );
  });

  test('fluid rates that look like litres', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Amount: string }[] }[];
    };
    data.Recipes.find((r) => r.Name === 'Water')!.Parts[0]!.Amount = '180000';
    expectError({ gameData: JSON.stringify(data) }, 'units.fluid', /litres/);
  });

  test('heater machine missing from overrides.heaterMachines (A17)', () => {
    const overrides = JSON.parse(inputs.overrides) as { heaterMachines: Record<string, string> };
    delete overrides.heaterMachines['Solid Fuel Heater Mk.1 (MP)'];
    expectError(
      { overrides: JSON.stringify(overrides) },
      'heater.unclassified',
      /Solid Fuel Heater Mk\.1 \(MP\)/,
    );
  });

  test('heater recipe whose boiler pair is off ratio (A17)', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Part: string; Amount: string }[] }[];
    };
    const row = data.Recipes.find((r) => r.Name === 'Solid Fuel Heater Mk.1 (Coal)')!;
    row.Parts.find((p) => p.Part === 'Steam')!.Amount = '30';
    expectError({ gameData: JSON.stringify(data) }, 'heater.ratio', /Coal.*expected 2/);
  });

  test('heater recipe with no boiler pair (A17)', () => {
    const data = JSON.parse(inputs.gameData) as {
      Recipes: { Name: string; Parts: { Part: string; Amount: string }[] }[];
    };
    const row = data.Recipes.find((r) => r.Name === 'Solid Fuel Heater Mk.1 (Coal)')!;
    row.Parts = row.Parts.filter((p) => p.Part !== 'Steam');
    expectError({ gameData: JSON.stringify(data) }, 'heater.boilerPair', /found 0/);
  });

  test('invalid JSON and schema violations', () => {
    expectError({ overrides: '{ nope' }, 'json', /data\/overrides\.json/);
    expectError({ gameData: '{"Machines": []}' }, 'schema', /game_data\.json/);
  });
});

describe('dataHash (AR-10)', () => {
  const hash = (change: Partial<BuildInputs>) =>
    buildModel({ ...inputs, ...change }).model?.meta.dataHash;
  const edit = <T>(text: string, change: (value: T) => void) => {
    const value = JSON.parse(text) as T;
    change(value);
    return JSON.stringify(value);
  };

  test('an area, a comment, a reason or the file layout leaves it unchanged', () => {
    const areas = edit<{ areas: { name: string; items: string[] }[] }>(inputs.areas, (a) => {
      a.areas[0]!.name = 'Somewhere else';
      const from = a.areas.find((x) => x.items.length > 1)!;
      a.areas.find((x) => x !== from && x.items.length > 0)!.items.push(from.items.pop()!);
    });
    const overrides = edit<{ $comment: string; markAsFluid: Record<string, string> }>(
      inputs.overrides,
      (o) => {
        o.$comment = 'Another comment';
        o.markAsFluid.Water = 'Another reason';
      },
    );
    const before = model.meta.dataHash;
    expect(buildModel({ ...inputs, areas }).model!.items).not.toEqual(model.items);
    expect(hash({ areas })).toBe(before);
    expect(hash({ overrides })).toBe(before);
    expect(hash({ gameData: JSON.stringify(JSON.parse(inputs.gameData)) })).toBe(before);
  });

  test('a rate, a node count or a miner setting changes it', () => {
    const gameData = edit<{ Recipes: { Name: string; BatchTime: string }[] }>(
      inputs.gameData,
      (d) => {
        d.Recipes.find((r) => r.Name === 'Iron Plate')!.BatchTime = '7';
      },
    );
    const hashes = [
      model.meta.dataHash,
      hash({ gameData }),
      hash({ nodesCsv: inputs.nodesCsv.replace('Aurovite Ore,0,0,9,8', 'Aurovite Ore,0,0,9,9') }),
      hash({ minerModel: inputs.minerModel.replace(/("boosterBonus": )"[^"]+"/, '$1"2"') }),
    ];
    expect(hashes).not.toContain(undefined);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});

describe('corrections for one mod version (A114, A115)', () => {
  const build = (corrections: object) =>
    buildModel({ ...inputs, corrections: JSON.stringify(corrections) });
  const codes = (r: BuildResult) => errorsOf(r).map((i) => i.code);

  test('change amounts, sink points and shown names, and are reported', () => {
    const r = build({
      recipes: { 'Iron Plate': { amounts: { 'Iron Ingot': '-6' }, reason: 'less iron' } },
      parts: {
        'Iron Rod': { sinkPoints: 99, reason: 'worth more' },
        'Zinc Plates': { shownAs: 'Zinc Coil', reason: 'renamed' },
      },
    });
    expect(errorsOf(r)).toEqual([]);
    const m = r.model!;
    expect(m.recipes.find((x) => x.id === 'iron-plate')!.inputs[0]!.rate).toBe(60);
    expect(m.items.find((i) => i.id === 'iron-rod')!.sinkPoints).toBe(99);
    // Ids, areas and Modeler files go by the dataset's name.
    const zinc = model.items.find((i) => i.id === 'zinc-plates')!;
    expect(m.items.find((i) => i.id === 'zinc-plates')).toEqual({
      ...zinc,
      name: 'Zinc Coil',
      datasetName: 'Zinc Plates',
    });
    expect(m.recipes.find((x) => x.id === 'zinc-plates')).toMatchObject({
      name: 'Zinc Coil',
      datasetName: 'Zinc Plates',
    });
    expect(renderReport(r)).toContain('Iron Plate: Iron Ingot -6 per batch');
  });

  test('change tiers, building power and what a machine part costs', () => {
    const r = build({
      recipeTiers: [
        { tier: '4-4', recipes: ['Coal - Coal Generator'], reason: 'sooner' },
        // Two rows of the dataset share this name: one makes steam, one energizes slug slime.
        {
          tier: '3-3',
          recipes: ['Solid Biomass Heater Mk.1 (Packaged Liquid Biofuel)'],
          reason: 'with the heater',
        },
      ],
      machinePower: {
        Smelter: { powerMW: 5, reason: 'more' },
        'Coal-Powered Generator': { powerMW: -250, reason: 'more' },
      },
      buildCosts: { costs: { 'Modular Miner Smelter Module': { Cable: 7 } }, reason: 'less' },
    });
    expect(errorsOf(r)).toEqual([]);
    const m = r.model!;
    const recipe = (id: string) => m.recipes.find((x) => x.id === id)!;
    expect(recipe('coal-coal-generator')).toMatchObject({ tier: '4-4' });
    expect(recipe('coal-coal-generator').outputs).toContainEqual({ item: 'mw', rate: 250 });
    expect(
      m.recipes.filter((x) => x.name.startsWith('Solid Biomass Heater Mk.1 (Packaged Liquid')),
    ).toEqual([expect.objectContaining({ tier: '3-3' }), expect.objectContaining({ tier: '3-3' })]);
    expect(recipe('iron-ingot').powerMW).toBe(5);
    // The module's part of the cost changes on every miner that has it; the rest of the miner stays.
    const cable = (from: Model, name: string) =>
      from.machines.find((x) => x.name === name)!.buildCost!.find((c) => c.item === 'cable')
        ?.amount;
    for (const mk of [2, 3]) {
      const plain = cable(m, `Modular Miner Mk.${mk}`)!;
      expect(plain).toBe(cable(model, `Modular Miner Mk.${mk}`));
      expect(cable(m, `Modular Miner Mk.${mk} (Smelter Module)`)).toBe(plain + 7);
    }
    expect(renderReport(r)).toContain('Tier 4-4: Coal - Coal Generator');
    expect(renderReport(r)).toContain('Smelter: 5 MW');
    expect(renderReport(r)).toContain('Modular Miner Smelter Module costs Cable 7');
  });

  test.each([
    [{ recipes: { 'Iron Plate': { amounts: { 'Iron Ingot': '-3' }, reason: '-' } } }, 'redundant'],
    [{ recipes: { 'Iron Plate': { amounts: { 'Iron Ingot': '6' }, reason: '-' } } }, 'amount'],
    [{ recipes: { 'Iron Plate': { amounts: { Water: '-6' }, reason: '-' } } }, 'unknownPart'],
    [{ recipes: { Nonesuch: { amounts: { Water: '-6' }, reason: '-' } } }, 'unknownRecipe'],
    [{ parts: { Nonesuch: { sinkPoints: 5, reason: '-' } } }, 'unknownPart'],
    [{ parts: { 'Iron Rod': { shownAs: 'Iron Plate', reason: '-' } } }, 'name'],
    [{ recipeTiers: [{ tier: '5-0', recipes: ['Nonesuch'], reason: '-' }] }, 'unknownRecipe'],
    [
      { recipeTiers: [{ tier: '8-3', recipes: ['Coal - Coal Generator'], reason: '-' }] },
      'redundant',
    ],
    // overrides.json sets this one for every version.
    [{ recipeTiers: [{ tier: '5-0', recipes: ['Tin Ingot'], reason: '-' }] }, 'overridden'],
    [{ machinePower: { Nonesuch: { powerMW: 5, reason: '-' } } }, 'unknownMachine'],
    [{ machinePower: { Smelter: { powerMW: 4, reason: '-' } } }, 'redundant'],
    [{ buildCosts: { costs: { Nonesuch: { Cable: 5 } }, reason: '-' } }, 'unknownMachine'],
    [
      {
        buildCosts: {
          costs: { Constructor: { Cable: 2, 'Iron Plate': 10, Screws: 10 } },
          reason: '-',
        },
      },
      'redundant',
    ],
  ])('%j fails the build', (corrections, code) => {
    expect(codes(build(corrections))).toContain(`correction.${code}`);
  });
});
