import type { RationalExpr } from '../types/graph';
import { ratEqual, ratEval, ratVars } from './cas';

const TEST_POINTS = [2, 3, 5, 7, 11];

/**
 * Verifies exact symbolic equivalence between Reduction and Mason's Gain Formula,
 * double-checked at deterministic prime test points.
 */
export function verifyEquivalence(a?: RationalExpr, b?: RationalExpr): boolean {
  if (!a || !b) return false;
  if (!ratEqual(a, b)) return false;

  const vars = Array.from(new Set([...ratVars(a), ...ratVars(b)]));
  for (let p = 0; p < TEST_POINTS.length; p++) {
    const env: Record<string, number> = {};
    vars.forEach((v, idx) => {
      env[v] = TEST_POINTS[(p + idx) % TEST_POINTS.length] + idx * 0.37;
    });
    const va = ratEval(a, env);
    const vb = ratEval(b, env);
    if (va === null || vb === null) continue;
    if (Math.abs(va - vb) > 1e-7 * Math.max(1, Math.abs(va), Math.abs(vb))) {
      return false;
    }
  }
  return true;
}
