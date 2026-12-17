import type { Poly, RationalExpr } from '../types/graph';

export class ParseError extends Error {
  position: number;
  constructor(message: string, position: number) {
    super(message);
    this.name = 'ParseError';
    this.position = position;
  }
}

export class SingularLoopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SingularLoopError';
  }
}

// ---------- BigInt helpers ----------

function absBig(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

// ---------- Monomial key helpers ----------
// Key format: "" for constant 1, or "var1:exp1|var2:exp2" sorted by varName ascending.

type Monomial = Array<[string, number]>;

const monomCache = new Map<string, Monomial>();

function parseMonom(key: string): Monomial {
  if (key === '') return [];
  const cached = monomCache.get(key);
  if (cached) return cached;
  const parts = key.split('|');
  const res: Monomial = parts.map((p) => {
    const idx = p.lastIndexOf(':');
    return [p.slice(0, idx), Number(p.slice(idx + 1))];
  });
  monomCache.set(key, res);
  return res;
}

function formatMonom(entries: Monomial): string {
  if (entries.length === 0) return '';
  const filtered = entries.filter(([, e]) => e > 0);
  if (filtered.length === 0) return '';
  filtered.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return filtered.map(([v, e]) => `${v}:${e}`).join('|');
}

function mulMonomKey(k1: string, k2: string): string {
  if (k1 === '') return k2;
  if (k2 === '') return k1;
  const m1 = parseMonom(k1);
  const m2 = parseMonom(k2);
  const out: Monomial = [];
  let i = 0;
  let j = 0;
  while (i < m1.length && j < m2.length) {
    const [v1, e1] = m1[i];
    const [v2, e2] = m2[j];
    if (v1 === v2) {
      out.push([v1, e1 + e2]);
      i++;
      j++;
    } else if (v1 < v2) {
      out.push([v1, e1]);
      i++;
    } else {
      out.push([v2, e2]);
      j++;
    }
  }
  while (i < m1.length) out.push(m1[i++]);
  while (j < m2.length) out.push(m2[j++]);
  return out.map(([v, e]) => `${v}:${e}`).join('|');
}

function divMonomKey(k1: string, k2: string): string | null {
  if (k2 === '') return k1;
  if (k1 === '') return null;
  const m1 = parseMonom(k1);
  const m2 = parseMonom(k2);
  const out: Monomial = [];
  let i = 0;
  let j = 0;
  while (i < m1.length && j < m2.length) {
    const [v1, e1] = m1[i];
    const [v2, e2] = m2[j];
    if (v1 === v2) {
      if (e1 < e2) return null;
      if (e1 > e2) out.push([v1, e1 - e2]);
      i++;
      j++;
    } else if (v1 < v2) {
      out.push([v1, e1]);
      i++;
    } else {
      return null;
    }
  }
  if (j < m2.length) return null;
  while (i < m1.length) out.push(m1[i++]);
  return out.map(([v, e]) => `${v}:${e}`).join('|');
}

function totalDegreeOfKey(key: string): number {
  if (key === '') return 0;
  let sum = 0;
  for (const [, e] of parseMonom(key)) sum += e;
  return sum;
}

function monomCompareDesc(k1: string, k2: string): number {
  if (k1 === k2) return 0;
  const d1 = totalDegreeOfKey(k1);
  const d2 = totalDegreeOfKey(k2);
  if (d1 !== d2) return d2 - d1; // higher degree first
  const m1 = parseMonom(k1);
  const m2 = parseMonom(k2);
  const len = Math.min(m1.length, m2.length);
  for (let i = 0; i < len; i++) {
    if (m1[i][0] !== m2[i][0]) return m1[i][0] < m2[i][0] ? -1 : 1;
    if (m1[i][1] !== m2[i][1]) return m2[i][1] - m1[i][1];
  }
  return m1.length - m2.length;
}

// ---------- Polynomial operations ----------

export function polyZero(): Poly {
  return new Map();
}

export function polyOne(): Poly {
  return new Map([['', 1n]]);
}

export function polyConst(n: bigint): Poly {
  if (n === 0n) return new Map();
  return new Map([['', n]]);
}

export function polyVar(name: string): Poly {
  return new Map([[`${name}:1`, 1n]]);
}

export function polyIsZero(p: Poly): boolean {
  return p.size === 0;
}

export function polyIsOne(p: Poly): boolean {
  return p.size === 1 && p.get('') === 1n;
}

export function polyIsConst(p: Poly): boolean {
  return p.size === 0 || (p.size === 1 && p.has(''));
}

export function polyEqual(a: Poly, b: Poly): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

export function polyNeg(p: Poly): Poly {
  const out: Poly = new Map();
  for (const [k, v] of p) out.set(k, -v);
  return out;
}

export function polyAdd(a: Poly, b: Poly): Poly {
  const out: Poly = new Map(a);
  for (const [k, v] of b) {
    const next = (out.get(k) ?? 0n) + v;
    if (next === 0n) out.delete(k);
    else out.set(k, next);
  }
  return out;
}

export function polySub(a: Poly, b: Poly): Poly {
  const out: Poly = new Map(a);
  for (const [k, v] of b) {
    const next = (out.get(k) ?? 0n) - v;
    if (next === 0n) out.delete(k);
    else out.set(k, next);
  }
  return out;
}

export function polyMul(a: Poly, b: Poly): Poly {
  if (a.size === 0 || b.size === 0) return new Map();
  if (polyIsOne(a)) return new Map(b);
  if (polyIsOne(b)) return new Map(a);
  const out: Poly = new Map();
  for (const [k1, c1] of a) {
    for (const [k2, c2] of b) {
      const k = mulMonomKey(k1, k2);
      const next = (out.get(k) ?? 0n) + c1 * c2;
      if (next === 0n) out.delete(k);
      else out.set(k, next);
    }
  }
  return out;
}

export function polyScale(a: Poly, scalar: bigint): Poly {
  if (scalar === 0n || a.size === 0) return new Map();
  if (scalar === 1n) return new Map(a);
  const out: Poly = new Map();
  for (const [k, c] of a) out.set(k, c * scalar);
  return out;
}

export function polyPow(base: Poly, exp: number): Poly {
  if (exp === 0) return polyOne();
  if (exp === 1) return new Map(base);
  let res = polyOne();
  let b = base;
  let e = exp;
  while (e > 0) {
    if (e & 1) res = polyMul(res, b);
    e >>= 1;
    if (e > 0) b = polyMul(b, b);
  }
  return res;
}

function polyVars(p: Poly): Set<string> {
  const vars = new Set<string>();
  for (const k of p.keys()) {
    for (const [v] of parseMonom(k)) vars.add(v);
  }
  return vars;
}

function polyDegIn(p: Poly, v: string): number {
  let max = -1;
  for (const k of p.keys()) {
    let d = 0;
    for (const [mv, me] of parseMonom(k)) {
      if (mv === v) {
        d = me;
        break;
      }
    }
    if (d > max) max = d;
  }
  return max;
}

function polyLeadingTerm(p: Poly): [string, bigint] | null {
  let bestKey: string | null = null;
  let bestCoeff = 0n;
  for (const [k, c] of p) {
    if (bestKey === null || monomCompareDesc(k, bestKey) < 0) {
      bestKey = k;
      bestCoeff = c;
    }
  }
  return bestKey === null ? null : [bestKey, bestCoeff];
}

function polyMakePositive(p: Poly): Poly {
  const lt = polyLeadingTerm(p);
  if (!lt) return p;
  return lt[1] < 0n ? polyNeg(p) : p;
}

/** Exact multivariate polynomial division a / b; returns null if not divisible. */
export function polyExactDiv(a: Poly, b: Poly): Poly | null {
  if (polyIsZero(b)) return null;
  if (polyIsZero(a)) return polyZero();
  if (polyIsOne(b)) return new Map(a);
  if (polyIsConst(b)) {
    const c = b.get('')!;
    const out: Poly = new Map();
    for (const [k, v] of a) {
      if (v % c !== 0n) return null;
      out.set(k, v / c);
    }
    return out;
  }
  if (polyEqual(a, b)) return polyOne();

  const ltB = polyLeadingTerm(b)!;
  let rem: Poly = new Map(a);
  const quot: Poly = new Map();
  const maxSteps = Math.max(64, (a.size + 1) * (b.size + 1) * 4);

  for (let step = 0; step < maxSteps; step++) {
    if (rem.size === 0) return quot;
    const ltR = polyLeadingTerm(rem)!;
    const qKey = divMonomKey(ltR[0], ltB[0]);
    if (qKey === null) return null;
    if (ltR[1] % ltB[1] !== 0n) return null;
    const qCoeff = ltR[1] / ltB[1];
    quot.set(qKey, (quot.get(qKey) ?? 0n) + qCoeff);
    if (quot.get(qKey) === 0n) quot.delete(qKey);

    // rem -= (qCoeff * qKey) * b
    for (const [bk, bc] of b) {
      const mk = mulMonomKey(qKey, bk);
      const next = (rem.get(mk) ?? 0n) - qCoeff * bc;
      if (next === 0n) rem.delete(mk);
      else rem.set(mk, next);
    }
  }
  return null;
}

function polyIntContent(p: Poly): bigint {
  let g = 0n;
  for (const c of p.values()) {
    g = gcdBig(g, c);
    if (g === 1n) return 1n;
  }
  return g;
}

function polyCommonMonom(p: Poly): string {
  if (p.size === 0) return '';
  let common: Map<string, number> | null = null;
  for (const k of p.keys()) {
    const m = parseMonom(k);
    if (common === null) {
      common = new Map(m);
    } else {
      for (const [v, e] of Array.from(common.entries())) {
        const found = m.find(([mv]) => mv === v);
        if (!found) {
          common.delete(v);
        } else if (found[1] < e) {
          common.set(v, found[1]);
        }
      }
    }
    if (common.size === 0) return '';
  }
  if (!common || common.size === 0) return '';
  return formatMonom(Array.from(common.entries()));
}

function splitByVar(p: Poly, v: string): Map<number, Poly> {
  const res = new Map<number, Poly>();
  for (const [k, c] of p) {
    const m = parseMonom(k);
    let deg = 0;
    const rest: Monomial = [];
    for (const [mv, me] of m) {
      if (mv === v) deg = me;
      else rest.push([mv, me]);
    }
    const rk = formatMonom(rest);
    let bucket = res.get(deg);
    if (!bucket) {
      bucket = new Map();
      res.set(deg, bucket);
    }
    bucket.set(rk, (bucket.get(rk) ?? 0n) + c);
    if (bucket.get(rk) === 0n) bucket.delete(rk);
  }
  return res;
}

function joinByVar(coeffs: Map<number, Poly>, v: string): Poly {
  const out: Poly = new Map();
  for (const [deg, cp] of coeffs) {
    const vk = deg === 0 ? '' : `${v}:${deg}`;
    for (const [k, c] of cp) {
      const mk = mulMonomKey(k, vk);
      const next = (out.get(mk) ?? 0n) + c;
      if (next === 0n) out.delete(mk);
      else out.set(mk, next);
    }
  }
  return out;
}

function degOfCoeffs(coeffs: Map<number, Poly>): number {
  let max = -1;
  for (const [d, cp] of coeffs) {
    if (cp.size > 0 && d > max) max = d;
  }
  return max;
}

function mulCoeffsByMonom(coeffs: Map<number, Poly>, factor: Poly, shift: number): Map<number, Poly> {
  const out = new Map<number, Poly>();
  for (const [d, cp] of coeffs) {
    if (cp.size === 0) continue;
    const prod = polyMul(cp, factor);
    if (prod.size > 0) out.set(d + shift, prod);
  }
  return out;
}

function subCoeffs(a: Map<number, Poly>, b: Map<number, Poly>): Map<number, Poly> {
  const out = new Map<number, Poly>();
  for (const [d, cp] of a) {
    if (cp.size > 0) out.set(d, new Map(cp));
  }
  for (const [d, cp] of b) {
    const existing = out.get(d);
    const diff = existing ? polySub(existing, cp) : polyNeg(cp);
    if (diff.size === 0) out.delete(d);
    else out.set(d, diff);
  }
  return out;
}

function contentWrtVar(coeffs: Map<number, Poly>, depth: number): Poly {
  let g = polyZero();
  for (const cp of coeffs.values()) {
    if (cp.size === 0) continue;
    g = g.size === 0 ? cp : polyGcdInternal(g, cp, depth + 1);
    if (polyIsOne(g)) return polyOne();
  }
  return g.size === 0 ? polyOne() : polyMakePositive(g);
}

function primitivePartWrtVar(coeffs: Map<number, Poly>, content: Poly): Map<number, Poly> {
  if (polyIsOne(content)) return coeffs;
  const out = new Map<number, Poly>();
  for (const [d, cp] of coeffs) {
    if (cp.size === 0) continue;
    const q = polyExactDiv(cp, content);
    if (!q) return coeffs;
    if (q.size > 0) out.set(d, q);
  }
  return out;
}

function pseudoRem(a: Map<number, Poly>, b: Map<number, Poly>): Map<number, Poly> {
  const degB = degOfCoeffs(b);
  if (degB < 0) return new Map();
  let r = new Map<number, Poly>(a);
  const lcB = b.get(degB)!;
  let degR = degOfCoeffs(r);
  let iter = 0;
  while (degR >= degB && iter < 120) {
    iter++;
    const lcR = r.get(degR)!;
    const shift = degR - degB;
    const scaledR = mulCoeffsByMonom(r, lcB, 0);
    const scaledB = mulCoeffsByMonom(b, lcR, shift);
    r = subCoeffs(scaledR, scaledB);
    degR = degOfCoeffs(r);
  }
  return r;
}

function polyGcdInternal(a: Poly, b: Poly, depth: number): Poly {
  if (polyIsZero(a)) return polyMakePositive(b);
  if (polyIsZero(b)) return polyMakePositive(a);
  if (polyIsOne(a) || polyIsOne(b)) return polyOne();
  if (polyEqual(a, b)) return polyMakePositive(a);

  // Extract integer content
  const icA = polyIntContent(a);
  const icB = polyIntContent(b);
  const icG = gcdBig(icA, icB);
  const aInt = icA === 1n ? a : polyExactDiv(a, polyConst(icA))!;
  const bInt = icB === 1n ? b : polyExactDiv(b, polyConst(icB))!;

  if (polyIsConst(aInt) || polyIsConst(bInt)) {
    return polyConst(icG);
  }

  // Extract common monomial factor
  const cmA = polyCommonMonom(aInt);
  const cmB = polyCommonMonom(bInt);
  let cmG = '';
  if (cmA !== '' && cmB !== '') {
    const mA = parseMonom(cmA);
    const mB = parseMonom(cmB);
    const shared: Monomial = [];
    for (const [v, e1] of mA) {
      const f = mB.find(([mv]) => mv === v);
      if (f) shared.push([v, Math.min(e1, f[1])]);
    }
    cmG = formatMonom(shared);
  }

  const cmPoly = cmG === '' ? polyOne() : new Map([[cmG, 1n]]);
  const a1 = cmG === '' ? aInt : polyExactDiv(aInt, cmPoly)!;
  const b1 = cmG === '' ? bInt : polyExactDiv(bInt, cmPoly)!;
  const commonFactor = polyMul(polyConst(icG), cmPoly);

  if (polyIsOne(a1) || polyIsOne(b1)) return polyMakePositive(commonFactor);
  if (polyEqual(a1, b1)) return polyMakePositive(polyMul(commonFactor, a1));

  // Direct divisibility fast paths
  if (polyExactDiv(a1, b1) !== null) return polyMakePositive(polyMul(commonFactor, b1));
  if (polyExactDiv(b1, a1) !== null) return polyMakePositive(polyMul(commonFactor, a1));

  const varsA = polyVars(a1);
  const varsB = polyVars(b1);

  // Variables unique to only one side can be eliminated via content
  for (const v of varsA) {
    if (!varsB.has(v)) {
      const cA = contentWrtVar(splitByVar(a1, v), depth + 1);
      return polyMakePositive(polyMul(commonFactor, polyGcdInternal(cA, b1, depth + 1)));
    }
  }
  for (const v of varsB) {
    if (!varsA.has(v)) {
      const cB = contentWrtVar(splitByVar(b1, v), depth + 1);
      return polyMakePositive(polyMul(commonFactor, polyGcdInternal(a1, cB, depth + 1)));
    }
  }

  if (depth > 16) return polyMakePositive(commonFactor);

  // Choose shared variable with smallest max degree
  let bestVar = '';
  let bestDeg = Infinity;
  for (const v of varsA) {
    const d = Math.max(polyDegIn(a1, v), polyDegIn(b1, v));
    if (d < bestDeg) {
      bestDeg = d;
      bestVar = v;
    }
  }
  if (!bestVar) return polyMakePositive(commonFactor);

  const splitA = splitByVar(a1, bestVar);
  const splitB = splitByVar(b1, bestVar);
  const contA = contentWrtVar(splitA, depth + 1);
  const contB = contentWrtVar(splitB, depth + 1);
  const contG = polyGcdInternal(contA, contB, depth + 1);

  let ppA = primitivePartWrtVar(splitA, contA);
  let ppB = primitivePartWrtVar(splitB, contB);

  let varGcd = polyOne();
  let steps = 0;
  while (degOfCoeffs(ppB) > 0 && steps < 120) {
    steps++;
    const rem = pseudoRem(ppA, ppB);
    if (degOfCoeffs(rem) < 0) {
      varGcd = joinByVar(ppB, bestVar);
      break;
    }
    const contR = contentWrtVar(rem, depth + 1);
    ppA = ppB;
    ppB = primitivePartWrtVar(rem, contR);
  }
  // If deg(ppB) === 0 and non-zero, varGcd remains 1.

  return polyMakePositive(polyMul(commonFactor, polyMul(contG, varGcd)));
}

export function polyGcd(a: Poly, b: Poly): Poly {
  return polyGcdInternal(a, b, 0);
}

// ---------- Rational Expressions ----------

export function ratZero(): RationalExpr {
  return { num: polyZero(), den: polyOne() };
}

export function ratOne(): RationalExpr {
  return { num: polyOne(), den: polyOne() };
}

export function ratConst(n: bigint): RationalExpr {
  return { num: polyConst(n), den: polyOne() };
}

export function ratVar(name: string): RationalExpr {
  return { num: polyVar(name), den: polyOne() };
}

export function ratSimplify(num: Poly, den: Poly): RationalExpr {
  if (polyIsZero(den)) {
    throw new SingularLoopError('Division by zero (singular denominator)');
  }
  if (polyIsZero(num)) {
    return ratZero();
  }
  const g = polyGcd(num, den);
  let n = polyIsOne(g) ? num : (polyExactDiv(num, g) ?? num);
  let d = polyIsOne(g) ? den : (polyExactDiv(den, g) ?? den);

  // Normalize sign of denominator for canonical display:
  // If denominator has a constant term, prefer positive constant term when univariate/control form,
  // or keep leading term positive when sorted for display.
  // Specifically: pick the first term in display order and make it positive!
  const firstDenKey = sortKeysForDisplay(d)[0];
  if (firstDenKey !== undefined && (d.get(firstDenKey) ?? 0n) < 0n) {
    n = polyNeg(n);
    d = polyNeg(d);
  }
  return { num: n, den: d };
}

export function ratIsZero(r: RationalExpr): boolean {
  return polyIsZero(r.num);
}

export function ratIsOne(r: RationalExpr): boolean {
  return polyEqual(r.num, r.den);
}

export function ratNeg(r: RationalExpr): RationalExpr {
  return { num: polyNeg(r.num), den: r.den };
}

export function ratAdd(a: RationalExpr, b: RationalExpr): RationalExpr {
  if (ratIsZero(a)) return b;
  if (ratIsZero(b)) return a;
  if (polyEqual(a.den, b.den)) {
    return ratSimplify(polyAdd(a.num, b.num), a.den);
  }
  const g = polyGcd(a.den, b.den);
  if (polyIsOne(g)) {
    return ratSimplify(polyAdd(polyMul(a.num, b.den), polyMul(b.num, a.den)), polyMul(a.den, b.den));
  }
  const aScale = polyExactDiv(b.den, g) ?? b.den;
  const bScale = polyExactDiv(a.den, g) ?? a.den;
  const num = polyAdd(polyMul(a.num, aScale), polyMul(b.num, bScale));
  const den = polyMul(a.den, aScale);
  return ratSimplify(num, den);
}

export function ratSub(a: RationalExpr, b: RationalExpr): RationalExpr {
  return ratAdd(a, ratNeg(b));
}

export function ratMul(a: RationalExpr, b: RationalExpr): RationalExpr {
  if (ratIsZero(a) || ratIsZero(b)) return ratZero();
  if (ratIsOne(a)) return b;
  if (ratIsOne(b)) return a;
  return ratSimplify(polyMul(a.num, b.num), polyMul(a.den, b.den));
}

export function ratDiv(a: RationalExpr, b: RationalExpr): RationalExpr {
  if (polyIsZero(b.num)) {
    throw new SingularLoopError('Division by zero (1 - L = 0 or singular loop)');
  }
  if (ratIsZero(a)) return ratZero();
  if (ratIsOne(b)) return a;
  return ratSimplify(polyMul(a.num, b.den), polyMul(a.den, b.num));
}

export function ratPow(base: RationalExpr, exp: number): RationalExpr {
  if (!Number.isInteger(exp) || exp < 0) {
    throw new ParseError('Exponent must be a non-negative integer', 0);
  }
  if (exp === 0) return ratOne();
  return ratSimplify(polyPow(base.num, exp), polyPow(base.den, exp));
}

export function ratEqual(a: RationalExpr, b: RationalExpr): boolean {
  return polyEqual(polyMul(a.num, b.den), polyMul(b.num, a.den));
}

// ---------- Parser ----------

interface Token {
  kind: 'num' | 'id' | 'op' | 'lparen' | 'rparen' | 'eof';
  value: string;
  pos: number;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < input.length && /[0-9]/.test(input[i + 1]))) {
      const start = i;
      let sawDot = false;
      while (i < input.length) {
        const c = input[i];
        if (/[0-9]/.test(c)) {
          i++;
        } else if (c === '.' && !sawDot) {
          sawDot = true;
          i++;
        } else {
          break;
        }
      }
      tokens.push({ kind: 'num', value: input.slice(start, i), pos: start });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      i++;
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) i++;
      tokens.push({ kind: 'id', value: input.slice(start, i), pos: start });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ kind: 'op', value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(', pos: i });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')', pos: i });
      i++;
      continue;
    }
    throw new ParseError(`Unexpected character '${ch}'`, i);
  }
  tokens.push({ kind: 'eof', value: '', pos: input.length });
  return tokens;
}

function numberToRational(raw: string, pos: number): RationalExpr {
  if (!raw.includes('.')) {
    return ratConst(BigInt(raw));
  }
  const [whole, frac] = raw.split('.');
  if (frac === undefined) throw new ParseError(`Invalid number '${raw}'`, pos);
  const scale = 10n ** BigInt(frac.length);
  const num = BigInt((whole || '0') + frac);
  return ratSimplify(polyConst(num), polyConst(scale));
}

export function parseExpr(input: string): RationalExpr {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new ParseError('Gain expression cannot be empty', 0);
  }
  const tokens = tokenize(trimmed);
  let idx = 0;

  const peek = () => tokens[idx];
  const consume = () => tokens[idx++];

  function canStartImplicitMul(tok: Token): boolean {
    return tok.kind === 'id' || tok.kind === 'lparen' || tok.kind === 'num';
  }

  function parseAddSub(): RationalExpr {
    let left = parseMulDiv();
    while (peek().kind === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      left = op === '+' ? ratAdd(left, right) : ratSub(left, right);
    }
    return left;
  }

  function parseMulDiv(): RationalExpr {
    let left = parseUnary();
    while (true) {
      const t = peek();
      if (t.kind === 'op' && (t.value === '*' || t.value === '/')) {
        const op = consume().value;
        const right = parseUnary();
        if (op === '*') left = ratMul(left, right);
        else {
          if (ratIsZero(right)) throw new ParseError('Division by zero', t.pos);
          left = ratDiv(left, right);
        }
      } else if (canStartImplicitMul(t)) {
        const right = parseUnary();
        left = ratMul(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): RationalExpr {
    const t = peek();
    if (t.kind === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const inner = parseUnary();
      return t.value === '-' ? ratNeg(inner) : inner;
    }
    return parsePow();
  }

  function parsePow(): RationalExpr {
    const base = parsePrimary();
    if (peek().kind === 'op' && peek().value === '^') {
      const opTok = consume();
      // Allow optional unary + or integer exponent
      const expTok = peek();
      if (expTok.kind !== 'num' || expTok.value.includes('.')) {
        throw new ParseError('Exponent must be a non-negative integer', opTok.pos);
      }
      consume();
      const exp = Number(expTok.value);
      if (!Number.isSafeInteger(exp) || exp > 20) {
        throw new ParseError('Exponent must be an integer between 0 and 20', expTok.pos);
      }
      return ratPow(base, exp);
    }
    return base;
  }

  function parsePrimary(): RationalExpr {
    const t = peek();
    if (t.kind === 'num') {
      consume();
      return numberToRational(t.value, t.pos);
    }
    if (t.kind === 'id') {
      consume();
      return ratVar(t.value);
    }
    if (t.kind === 'lparen') {
      consume();
      const inner = parseAddSub();
      if (peek().kind !== 'rparen') {
        throw new ParseError("Missing closing ')'", peek().pos);
      }
      consume();
      return inner;
    }
    throw new ParseError(t.kind === 'eof' ? 'Unexpected end of expression' : `Unexpected '${t.value}'`, t.pos);
  }

  const result = parseAddSub();
  if (peek().kind !== 'eof') {
    throw new ParseError(`Unexpected '${peek().value}'`, peek().pos);
  }
  return result;
}

export function validateGainExpr(input: string): { ok: true; expr: RationalExpr } | { ok: false; error: string } {
  try {
    return { ok: true, expr: parseExpr(input) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid expression' };
  }
}

// ---------- Formatting (LaTeX & Plain Text) ----------

function sortKeysForDisplay(p: Poly): string[] {
  const keys = Array.from(p.keys());
  const vars = polyVars(p);
  const isUnivariateS = vars.size === 1 && vars.has('s');

  if (isUnivariateS) {
    // Textbook Laplace style: descending degree in s (s^2 + 3s + 2)
    return keys.sort((k1, k2) => totalDegreeOfKey(k2) - totalDegreeOfKey(k1));
  }

  // Textbook SFG style: ascending total degree so "1 + G1*H1 + ..." puts 1 first
  return keys.sort((k1, k2) => {
    const d1 = totalDegreeOfKey(k1);
    const d2 = totalDegreeOfKey(k2);
    if (d1 !== d2) return d1 - d2;
    return k1 < k2 ? -1 : k1 > k2 ? 1 : 0;
  });
}

export function varToLatex(name: string): string {
  // e.g. G1 -> G_{1}, H12 -> H_{12}, K_p -> K_{p}, alpha -> \alpha
  const greek: Record<string, string> = {
    alpha: '\\alpha',
    beta: '\\beta',
    gamma: '\\gamma',
    delta: '\\delta',
    omega: '\\omega',
    tau: '\\tau',
    zeta: '\\zeta',
    sigma: '\\sigma'
  };
  if (greek[name]) return greek[name];
  const underscoreIdx = name.indexOf('_');
  if (underscoreIdx > 0 && underscoreIdx < name.length - 1) {
    const base = name.slice(0, underscoreIdx);
    const sub = name.slice(underscoreIdx + 1);
    return `${greek[base] ?? base}_{${sub}}`;
  }
  const match = /^([a-zA-Z]+?)([0-9]+)$/.exec(name);
  if (match) {
    return `${match[1]}_{${match[2]}}`;
  }
  return name;
}

function monomToLatex(key: string): string {
  if (key === '') return '';
  return parseMonom(key)
    .map(([v, e]) => {
      const vl = varToLatex(v);
      return e === 1 ? vl : `${vl}^{${e}}`;
    })
    .join(' ');
}

function monomToText(key: string): string {
  if (key === '') return '';
  return parseMonom(key)
    .map(([v, e]) => (e === 1 ? v : `${v}^${e}`))
    .join('*');
}

export function polyToLatex(p: Poly): string {
  if (polyIsZero(p)) return '0';
  const keys = sortKeysForDisplay(p);
  const parts: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const c = p.get(k)!;
    const neg = c < 0n;
    const absC = absBig(c);
    const mon = monomToLatex(k);
    let term: string;
    if (mon === '') {
      term = absC.toString();
    } else if (absC === 1n) {
      term = mon;
    } else {
      term = `${absC.toString()} ${mon}`;
    }
    if (i === 0) {
      parts.push(neg ? `-${term}` : term);
    } else {
      parts.push(neg ? ` - ${term}` : ` + ${term}`);
    }
  }
  return parts.join('');
}

export function polyToText(p: Poly): string {
  if (polyIsZero(p)) return '0';
  const keys = sortKeysForDisplay(p);
  const parts: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const c = p.get(k)!;
    const neg = c < 0n;
    const absC = absBig(c);
    const mon = monomToText(k);
    let term: string;
    if (mon === '') {
      term = absC.toString();
    } else if (absC === 1n) {
      term = mon;
    } else {
      term = `${absC.toString()}*${mon}`;
    }
    if (i === 0) {
      parts.push(neg ? `-${term}` : term);
    } else {
      parts.push(neg ? ` - ${term}` : ` + ${term}`);
    }
  }
  return parts.join('');
}

export function ratToLatex(r: RationalExpr): string {
  if (polyIsZero(r.num)) return '0';
  if (polyIsOne(r.den)) return polyToLatex(r.num);

  // Pull overall minus sign outside fraction when numerator is a single negative term
  if (r.num.size === 1) {
    const [[k, c]] = Array.from(r.num.entries());
    if (c < 0n) {
      const posNum: Poly = new Map([[k, -c]]);
      return `-\\frac{${polyToLatex(posNum)}}{${polyToLatex(r.den)}}`;
    }
  }
  return `\\frac{${polyToLatex(r.num)}}{${polyToLatex(r.den)}}`;
}

export function ratToText(r: RationalExpr): string {
  if (polyIsZero(r.num)) return '0';
  if (polyIsOne(r.den)) return polyToText(r.num);
  const nStr = r.num.size > 1 ? `(${polyToText(r.num)})` : polyToText(r.num);
  const dStr = r.den.size > 1 || (r.den.size === 1 && monomContainsMulOrPow(r.den)) ? `(${polyToText(r.den)})` : polyToText(r.den);
  return `${nStr}/${dStr}`;
}

function monomContainsMulOrPow(p: Poly): boolean {
  for (const [k, c] of p) {
    if (k === '') continue;
    const m = parseMonom(k);
    if (c !== 1n || m.length > 1 || (m.length === 1 && m[0][1] > 1)) return true;
  }
  return false;
}

export function wrapLatexForMul(r: RationalExpr): string {
  if (polyIsOne(r.den) && r.num.size > 1) {
    return `\\left(${ratToLatex(r)}\\right)`;
  }
  if (r.num.size === 1 && polyIsOne(r.den)) {
    const [[, c]] = Array.from(r.num.entries());
    if (c < 0n) return `\\left(${ratToLatex(r)}\\right)`;
  }
  return ratToLatex(r);
}

// ---------- Numerical evaluation (for double-checking equivalence) ----------

export function polyVarsList(p: Poly): string[] {
  return Array.from(polyVars(p)).sort();
}

export function ratVars(r: RationalExpr): string[] {
  const s = new Set([...polyVars(r.num), ...polyVars(r.den)]);
  return Array.from(s).sort();
}

export function polyEval(p: Poly, env: Record<string, number>): number {
  let total = 0;
  for (const [k, c] of p) {
    let term = Number(c);
    for (const [v, e] of parseMonom(k)) {
      const val = env[v] ?? 1;
      term *= val ** e;
    }
    total += term;
  }
  return total;
}

export function ratEval(r: RationalExpr, env: Record<string, number>): number | null {
  const d = polyEval(r.den, env);
  if (Math.abs(d) < 1e-12) return null;
  return polyEval(r.num, env) / d;
}
