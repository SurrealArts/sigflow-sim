import { describe, expect, it } from 'vitest';
import {
  ParseError,
  SingularLoopError,
  parseExpr,
  polyGcd,
  ratAdd,
  ratDiv,
  ratEqual,
  ratMul,
  ratSub,
  ratToLatex,
  ratToText
} from '../cas';

describe('CAS parser and polynomial/rational algebra', () => {
  it('parses numbers, decimals, identifiers, implicit multiplication, and precedence', () => {
    const a = parseExpr('2s + 0.5');
    const b = parseExpr('2*s + 1/2');
    expect(ratEqual(a, b)).toBe(true);

    const c = parseExpr('2(s+1)');
    const d = parseExpr('2*s + 2');
    expect(ratEqual(c, d)).toBe(true);

    const e = parseExpr('(s+1)(s+2)');
    const f = parseExpr('s^2 + 3s + 2');
    expect(ratEqual(e, f)).toBe(true);

    const g = parseExpr('-G1*H1');
    const h = parseExpr('(-1)*G1*H1');
    expect(ratEqual(g, h)).toBe(true);
  });

  it('rejects invalid expressions and literal division by zero', () => {
    expect(() => parseExpr('')).toThrow(ParseError);
    expect(() => parseExpr('G1 + ')).toThrow(ParseError);
    expect(() => parseExpr('1 / 0')).toThrow(ParseError);
    expect(() => parseExpr('(G1 + G2')).toThrow(ParseError);
  });

  it('cancels multivariate polynomial GCDs accurately', () => {
    // ((G1*G2)/(1 - G1*H1)) / (1 + (G1*G2*H2)/(1 - G1*H1))
    // = (G1*G2) / (1 - G1*H1 + G1*G2*H2)
    const g1g2 = parseExpr('G1*G2');
    const loop1 = parseExpr('1 - G1*H1');
    const num = ratDiv(g1g2, loop1);
    const den = ratAdd(parseExpr('1'), ratDiv(parseExpr('G1*G2*H2'), loop1));
    const result = ratDiv(num, den);
    const expected = parseExpr('(G1*G2) / (1 - G1*H1 + G1*G2*H2)');
    expect(ratEqual(result, expected)).toBe(true);
  });

  it('handles Laplace rational transfer functions cleanly', () => {
    // (K/s^2) / (1 + a/s + b/s^2) = K / (s^2 + a*s + b)
    const num = parseExpr('K / s^2');
    const den = parseExpr('1 + a/s + b/s^2');
    const res = ratDiv(num, den);
    const expected = parseExpr('K / (s^2 + a*s + b)');
    expect(ratEqual(res, expected)).toBe(true);
    expect(ratToLatex(res)).toContain('\\frac{K}');
  });

  it('computes GCD of (a*b + a*c) and (b + c)', () => {
    const p1 = parseExpr('a*b + a*c').num;
    const p2 = parseExpr('b + c').num;
    const g = polyGcd(p1, p2);
    expect(ratEqual({ num: g, den: parseExpr('1').den }, parseExpr('b + c'))).toBe(true);
  });

  it('throws SingularLoopError when dividing by zero rational', () => {
    const one = parseExpr('1');
    const zero = ratSub(parseExpr('G1'), parseExpr('G1'));
    expect(() => ratDiv(one, zero)).toThrow(SingularLoopError);
  });

  it('formats control-system variables and subscripts in LaTeX and text', () => {
    const expr = ratDiv(parseExpr('G1*G2'), parseExpr('1 + G1*G2*H1'));
    expect(ratToLatex(expr)).toBe('\\frac{G_{1} G_{2}}{1 + G_{1} G_{2} H_{1}}');
    expect(ratToText(ratMul(parseExpr('G1'), parseExpr('G2')))).toBe('G1*G2');
  });
});
