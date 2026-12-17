import { describe, expect, it } from 'vitest';
import type { SFGGraph } from '../../types/graph';
import { parseExpr, ratEqual } from '../cas';
import { solveByReduction } from '../reduction';

describe('Step-by-step block diagram reduction solver', () => {
  it('applies Series, Parallel, and Canonical Feedback axioms', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
        { id: 'X2', label: 'X2', x: 200, y: 0, role: 'internal' },
        { id: 'Y', label: 'Y', x: 300, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X1', gain: '1' },
        { id: 'e2', source: 'X1', target: 'X2', gain: 'G1' },
        { id: 'e3', source: 'X1', target: 'X2', gain: 'G2' },
        { id: 'e4', source: 'X2', target: 'Y', gain: 'G3' },
        { id: 'e5', source: 'Y', target: 'X1', gain: '-H1' }
      ]
    };

    const res = solveByReduction(graph);
    expect(res.ok).toBe(true);
    const axioms = res.steps.map((s) => s.axiom);
    expect(axioms).toContain('parallel');
    expect(axioms).toContain('series');
    expect(axioms).toContain('feedback');

    const expected = parseExpr('((G1 + G2) * G3) / (1 + (G1 + G2) * G3 * H1)');
    expect(ratEqual(res.finalExpr!, expected)).toBe(true);
  });

  it('applies Self-Loop Elimination Theorem', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
        { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X1', gain: 'G1' },
        { id: 'e2', source: 'X1', target: 'X1', gain: 'L1' },
        { id: 'e3', source: 'X1', target: 'Y', gain: 'G2' }
      ]
    };

    const res = solveByReduction(graph);
    expect(res.ok).toBe(true);
    expect(res.steps.some((s) => s.axiom === 'self-loop')).toBe(true);
    expect(ratEqual(res.finalExpr!, parseExpr('(G1*G2)/(1 - L1)'))).toBe(true);
  });

  it('applies Move Pickoff Point and Move Summing Point theorems', () => {
    const pickoffGraph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
        { id: 'X2', label: 'X2', x: 200, y: 60, role: 'internal' },
        { id: 'X3', label: 'X3', x: 250, y: -60, role: 'internal' },
        { id: 'Y', label: 'Y', x: 350, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X1', gain: 'G1' },
        { id: 'e2', source: 'X1', target: 'X2', gain: 'G2' },
        { id: 'e3', source: 'X1', target: 'X3', gain: 'G3' },
        { id: 'e4', source: 'R', target: 'X2', gain: 'G4' },
        { id: 'e5', source: 'X2', target: 'Y', gain: 'G5' },
        { id: 'e6', source: 'X2', target: 'X3', gain: 'G6' },
        { id: 'e7', source: 'R', target: 'X3', gain: 'G7' },
        { id: 'e8', source: 'X3', target: 'Y', gain: 'G8' }
      ]
    };

    const res1 = solveByReduction(pickoffGraph);
    expect(res1.ok).toBe(true);
    expect(res1.steps.some((s) => s.axiom === 'move-pickoff')).toBe(true);
    expect(
      ratEqual(res1.finalExpr!, parseExpr('(G1*G2 + G4)*G5 + (G1*G3 + G7 + (G1*G2 + G4)*G6)*G8'))
    ).toBe(true);

    const summingGraph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'X1', label: 'X1', x: 200, y: 0, role: 'internal' },
        { id: 'X2', label: 'X2', x: 100, y: 60, role: 'internal' },
        { id: 'Y', label: 'Y', x: 300, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X1', gain: 'G1' },
        { id: 'e2', source: 'R', target: 'X2', gain: 'G2' },
        { id: 'e3', source: 'X2', target: 'X1', gain: 'G3' },
        { id: 'e4', source: 'X2', target: 'Y', gain: 'G4' },
        { id: 'e5', source: 'X1', target: 'Y', gain: 'G5' }
      ]
    };

    const res2 = solveByReduction(summingGraph);
    expect(res2.ok).toBe(true);
    expect(res2.steps.some((s) => s.axiom === 'move-summing')).toBe(true);
    expect(ratEqual(res2.finalExpr!, parseExpr('(G1 + G2*G3)*G5 + G2*G4'))).toBe(true);
  });

  it('prunes dead internal nodes cleanly', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'D', label: 'Dead', x: 100, y: 100, role: 'internal' },
        { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'Y', gain: 'G1' },
        { id: 'e2', source: 'R', target: 'D', gain: 'G2' }
      ]
    };

    const res = solveByReduction(graph);
    expect(res.ok).toBe(true);
    expect(res.steps.some((s) => s.axiom === 'dead-branch')).toBe(true);
    expect(ratEqual(res.finalExpr!, parseExpr('G1'))).toBe(true);
  });

  it('normalizes input nodes that receive feedback', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'Y', gain: 'G1' },
        { id: 'e2', source: 'Y', target: 'R', gain: '-H1' }
      ]
    };

    const res = solveByReduction(graph);
    expect(res.ok).toBe(true);
    expect(res.steps.some((s) => s.axiom === 'normalize-input')).toBe(true);
    expect(ratEqual(res.finalExpr!, parseExpr('G1 / (1 + G1*H1)'))).toBe(true);
  });

  it('reports singular self-loop errors gracefully', () => {
    const graph: SFGGraph = {
      nodes: [
        { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
        { id: 'X', label: 'X', x: 100, y: 0, role: 'internal' },
        { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X', gain: 'G1' },
        { id: 'e2', source: 'X', target: 'X', gain: '1' },
        { id: 'e3', source: 'X', target: 'Y', gain: 'G2' }
      ]
    };

    const res = solveByReduction(graph);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/1 − L = 0|Singular/i);
  });
});
