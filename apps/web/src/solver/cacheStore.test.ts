import { describe, expect, test } from 'vitest';
import { usableCaches } from './cacheStore';

describe('saved solver caches (A90)', () => {
  const stored = { dataHash: 'd1', solverCode: 's1', solves: [], costs: [] };

  test('are used for the same data and solver code', () => {
    expect(usableCaches(stored, 'd1', 's1')).toEqual({ dataHash: 'd1', solves: [], costs: [] });
  });

  test('start cold after a data change or a solver change alone (BF-3)', () => {
    expect(usableCaches(stored, 'd2', 's1')).toBeUndefined();
    expect(usableCaches(stored, 'd1', 's2')).toBeUndefined();
    // Saved before the solver code was stamped.
    expect(usableCaches({ dataHash: 'd1', solves: [], costs: [] }, 'd1', 's1')).toBeUndefined();
  });

  test('ignore anything that is not a saved cache', () => {
    expect(usableCaches(undefined, 'd1', 's1')).toBeUndefined();
    expect(usableCaches({ ...stored, solves: 'x' }, 'd1', 's1')).toBeUndefined();
  });
});
