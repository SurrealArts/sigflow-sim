import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import type { SFGGraph } from '../../types/graph';
import { parseExpr, ratEqual } from '../cas';
import { solveByMason } from '../mason';

describe("Mason's Gain Formula solver", () => {
  it('finds exact paths, loops, and Δ for Canonical Feedback preset', () => {
    const preset = PRESETS.find((p) => p.id === 'canonical-feedback')!;
    const res = solveByMason(preset.graph);
    expect(res.ok).toBe(true);
    expect(res.forwardPaths).toHaveLength(1);
    expect(res.loops).toHaveLength(1);
    expect(res.nonTouchingByOrder).toHaveLength(0);
    expect(ratEqual(res.finalExpr!, parseExpr('(G1*G2)/(1 + G1*G2*H1)'))).toBe(true);
  });

  it('finds non-touching loop pairs for Two Non-Touching Loops preset', () => {
    const preset = PRESETS.find((p) => p.id === 'two-non-touching')!;
    const res = solveByMason(preset.graph);
    expect(res.ok).toBe(true);
    expect(res.forwardPaths).toHaveLength(1);
    expect(res.loops).toHaveLength(2);
    expect(res.nonTouchingByOrder).toHaveLength(1);
    expect(res.nonTouchingByOrder[0]).toHaveLength(1);
    expect(ratEqual(res.determinantExpr!, parseExpr('1 + G1*H1 + G3*H2 + G1*G3*H1*H2'))).toBe(true);
  });

  it('computes non-trivial cofactor Δ2 for Interlocking Multi-Loop preset', () => {
    const preset = PRESETS.find((p) => p.id === 'interlocking-multiloop')!;
    const res = solveByMason(preset.graph);
    expect(res.ok).toBe(true);
    expect(res.forwardPaths).toHaveLength(2);
    expect(res.loops).toHaveLength(4);
    // P2 skips X2 and X3, so it does not touch loop (X2 <-> X3) with gain -G2*H1
    const c2 = res.cofactors[1];
    expect(c2.nonTouchingLoopIds).toHaveLength(1);
    expect(ratEqual(c2.expr, parseExpr('1 + G2*H1'))).toBe(true);
  });

  it('handles 3 mutually non-touching loops (triple product -L1*L2*L3)', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'A', label: 'A', x: 100, y: 0, role: 'internal' },
        { id: 'B', label: 'B', x: 200, y: 0, role: 'internal' },
        { id: 'C', label: 'C', x: 300, y: 0, role: 'internal' },
        { id: 'Y', label: 'Y', x: 400, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'A', gain: '1' },
        { id: 'e2', source: 'A', target: 'B', gain: 'G1' },
        { id: 'e3', source: 'B', target: 'C', gain: 'G2' },
        { id: 'e4', source: 'C', target: 'Y', gain: 'G3' },
        { id: 'l1', source: 'A', target: 'A', gain: 'L1' },
        { id: 'l2', source: 'B', target: 'B', gain: 'L2' },
        { id: 'l3', source: 'C', target: 'C', gain: 'L3' }
      ]
    };

    const res = solveByMason(graph);
    expect(res.ok).toBe(true);
    expect(res.loops).toHaveLength(3);
    expect(res.nonTouchingByOrder).toHaveLength(2); // order 2 pairs (3), order 3 triple (1)
    expect(res.nonTouchingByOrder[0]).toHaveLength(3);
    expect(res.nonTouchingByOrder[1]).toHaveLength(1);
    const expectedDet = parseExpr('(1 - L1)*(1 - L2)*(1 - L3)');
    expect(ratEqual(res.determinantExpr!, expectedDet)).toBe(true);
  });
});
