import { expect, test } from 'vitest';
import { gatherLeftovers, leftoverSplurgers, SPLURGER } from './cleanup';
import type { Conn, Live, Save } from './outpost';

const conn = (part: string, links: number, rate = '10'): Conn => ({
  part,
  rate,
  flow: rate,
  links,
});

test('leftovers: one Splurger per part, from linked machines only', () => {
  // 1 and 3 make A for 2 and leave Slag; 1 also leaves Dust. 4 has no links (a batch row).
  const save: Save = {
    Outpost: 0,
    Data: [
      { Name: 'Outpost', X: 0, Y: 0 },
      { Name: 'Maker', X: 100, Y: 0, Parent: 0 },
      {
        Name: 'Taker',
        X: 300,
        Y: 0,
        Parent: 0,
        Inputs: {
          A: [
            [1, 'A'],
            [3, 'A'],
          ],
        },
      },
      { Name: 'Maker', X: 100, Y: 200, Parent: 0 },
      { Name: 'Maker', X: 100, Y: 400, Parent: 0 },
    ],
  };
  const live: Live = {
    nodes: [
      {
        i: 1,
        count: '1',
        limit: null,
        in: [],
        out: [conn('A', 1), conn('Slag', 0), conn('Dust', 0)],
      },
      { i: 2, count: '1', limit: null, in: [conn('A', 2)], out: [] },
      { i: 3, count: '1', limit: null, in: [], out: [conn('A', 1), conn('Slag', 0, '5')] },
      { i: 4, count: '1', limit: null, in: [], out: [conn('A', 0), conn('Slag', 0)] },
    ],
  };
  const added = gatherLeftovers(save, 0, live, (name) => name !== 'Outpost');
  expect(added).toEqual([5, 6]);
  expect(save.Data.slice(5).map((n) => [n.Name, n.Parent, n.Inputs])).toEqual([
    [SPLURGER, 0, [[[1, 'Dust']]]],
    [
      SPLURGER,
      0,
      [
        [
          [1, 'Slag'],
          [3, 'Slag'],
        ],
      ],
    ],
  ]);
  // Run again: the Splurgers now take those outputs, so nothing more is added.
  const linked = live.nodes.map((n) =>
    n.i === 4 ? n : { ...n, out: n.out.map((c) => ({ ...c, links: 1 })) },
  );
  expect(gatherLeftovers(save, 0, { nodes: linked }, (name) => name !== 'Outpost')).toEqual([]);
  // The layout keeps them in the last column on every clean-up, also when nothing new was gathered.
  expect(leftoverSplurgers(save, 0)).toEqual([5, 6]);
});
