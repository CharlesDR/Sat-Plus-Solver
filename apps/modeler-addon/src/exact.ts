/**
 * Exact rational arithmetic for the counts written into Modeler.
 *
 * Modeler's Manual calculator works in exact fractions, so a Max written from
 * a solver's floating-point count carries its rounding into every count and
 * flow Modeler derives from it: a machine the plan leaves at 0 shows as
 * -0.0000000001 (flagged as negative), and an output that should stay at
 * 10749/40 moves in its ninth digit. The writer instead solves Modeler's own
 * balances exactly, with everything the plan leaves alone held at today's
 * exact value, and takes a planned count only where nothing else fixes it.
 */

export interface Q {
  n: bigint;
  d: bigint;
}

const abs = (x: bigint) => (x < 0n ? -x : x);
const gcd = (a: bigint, b: bigint): bigint => {
  let [x, y] = [abs(a), abs(b)];
  while (y) [x, y] = [y, x % y];
  return x;
};

export function q(n: bigint, d = 1n): Q {
  if (d === 0n) throw new RangeError('zero denominator');
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

export const ZERO = q(0n);
export const isZero = (a: Q) => a.n === 0n;
export const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
export const div = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n);
export const toNumber = (a: Q) => Number(a.n) / Number(a.d);
export const text = (a: Q) => (a.d === 1n ? String(a.n) : `${a.n}/${a.d}`);

/**
 * The simplest fraction within `tolerance` (relative) of `x`; with 0, the
 * simplest one that is the same double, which recovers a recipe rate such as
 * 1/3 or 7.5 exactly.
 */
export function fromNumber(x: number, tolerance = 0): Q {
  if (!Number.isFinite(x)) throw new RangeError(`Not a finite number: ${x}`);
  const target = Math.abs(x);
  const sign = x < 0 ? -1n : 1n;
  let [h0, h1, k0, k1] = [0n, 1n, 1n, 0n];
  let rest = target;
  for (let step = 0; step < 80; step++) {
    const a = Math.floor(rest);
    const big = BigInt(a);
    [h0, h1] = [h1, big * h1 + h0];
    [k0, k1] = [k1, big * k1 + k0];
    const near = Number(h1) / Number(k1);
    if (near === target || Math.abs(near - target) <= tolerance * Math.max(1, target)) break;
    const frac = rest - a;
    if (frac === 0) break;
    rest = 1 / frac;
  }
  return q(sign * h1, k1);
}

/** Modeler's number text: "3", "7.5", "1/3", "-4670/559". Anything else (∞, ?) is undefined. */
export function fromText(s: string | null | undefined): Q | undefined {
  if (s === null || s === undefined) return undefined;
  const t = s.trim();
  const m = /^(-?\d+)(?:\/(\d+))?$/.exec(t);
  if (m) return q(BigInt(m[1]!), BigInt(m[2] ?? '1'));
  const dec = /^(-?)(\d*)\.(\d+)$/.exec(t);
  if (dec) return q(BigInt(`${dec[1]}${dec[2] || '0'}${dec[3]}`), 10n ** BigInt(dec[3]!.length));
  return undefined;
}

/** One linear equation: the sum of coefficient × unknown equals `rhs`. */
export interface Equation {
  terms: Map<number, Q>;
  rhs: Q;
}

/**
 * Exact Gaussian elimination, one equation at a time. An equation that adds
 * nothing (redundant) or contradicts the ones before (conflict) is dropped,
 * as Modeler drops it.
 */
export function eliminator() {
  /** Pivot unknown → its equation, scaled so the pivot's coefficient is 1. */
  const basis = new Map<number, Equation>();

  const reduce = (e: Equation): Equation => {
    const terms = new Map(e.terms);
    let rhs = e.rhs;
    for (;;) {
      let hit: number | undefined;
      for (const v of terms.keys())
        if (basis.has(v)) {
          hit = v;
          break;
        }
      if (hit === undefined) break;
      const b = basis.get(hit)!;
      const f = terms.get(hit)!;
      for (const [v, c] of b.terms) {
        const y = sub(terms.get(v) ?? ZERO, mul(f, c));
        if (isZero(y)) terms.delete(v);
        else terms.set(v, y);
      }
      rhs = sub(rhs, mul(f, b.rhs));
    }
    return { terms, rhs };
  };

  const addEquation = (e: Equation): 'added' | 'redundant' | 'conflict' => {
    const r = reduce(e);
    if (r.terms.size === 0) return isZero(r.rhs) ? 'redundant' : 'conflict';
    const pivot = Math.min(...r.terms.keys());
    const c = r.terms.get(pivot)!;
    const terms = new Map<number, Q>();
    for (const [v, x] of r.terms) terms.set(v, div(x, c));
    basis.set(pivot, { terms, rhs: div(r.rhs, c) });
    return 'added';
  };

  /**
   * Each unknown's value, where the equations fix it. A pivot's equation names
   * only unknowns that became pivots after it, so this resolves without cycles.
   */
  const values = (): Map<number, Q> => {
    const memo = new Map<number, Q | null>();
    const value = (v: number): Q | null => {
      if (memo.has(v)) return memo.get(v)!;
      const b = basis.get(v);
      let out: Q | null = null;
      if (b) {
        let acc = b.rhs;
        out = acc;
        for (const [u, c] of b.terms) {
          if (u === v) continue;
          const x = value(u);
          if (x === null) {
            out = null;
            break;
          }
          acc = sub(acc, mul(c, x));
          out = acc;
        }
      }
      memo.set(v, out);
      return out;
    };
    const all = new Map<number, Q>();
    for (const v of basis.keys()) {
      const x = value(v);
      if (x !== null) all.set(v, x);
    }
    return all;
  };

  return { addEquation, values };
}
