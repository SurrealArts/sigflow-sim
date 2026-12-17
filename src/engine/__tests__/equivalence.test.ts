import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import type { SFGGraph } from '../../types/graph';
import { parseExpr, ratEqual } from '../cas';
import { solveByMason } from '../mason';
import { solveByReduction } from '../reduction';
import { verifyEquivalence } from '../verify';

describe('Reduction ≡ Mason equivalence verification', () => {
  it.each(PRESETS.map((p) => [p.id, p] as const))('matches on preset: %s', (_, preset) => {
    const red = solveByReduction(preset.graph);
    const mason = solveByMason(preset.graph);

    expect(red.ok).toBe(true);
    expect(mason.ok).toBe(true);
    expect(verifyEquivalence(red.finalExpr, mason.finalExpr)).toBe(true);
  });

  it('matches on 2nd-order Laplace preset closed form K/(s^2 + a*s + b)', () => {
    const laplace = PRESETS.find((p) => p.id === 'integrator-laplace')!;
    const red = solveByReduction(laplace.graph);
    const mason = solveByMason(laplace.graph);
    expect(red.ok && mason.ok).toBe(true);
    expect(ratEqual(red.finalExpr!, parseExpr('K / (s^2 + a*s + b)'))).toBe(true);
    expect(verifyEquivalence(red.finalExpr, mason.finalExpr)).toBe(true);
  });

  const adversarialGraphs: Array<{ name: string; graph: SFGGraph }> = [
    {
      name: 'parallel edges inside a feedback loop',
      graph: {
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
          { id: 'e5', source: 'X2', target: 'X1', gain: '-H1' },
          { id: 'e6', source: 'X2', target: 'X1', gain: '-H2' }
        ]
      }
    },
    {
      name: 'self-loop directly on the output node with feedback',
      graph: {
        nodes: [
          { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
          { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
          { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
        ],
        edges: [
          { id: 'e1', source: 'R', target: 'X1', gain: '1' },
          { id: 'e2', source: 'X1', target: 'Y', gain: 'G1' },
          { id: 'e3', source: 'Y', target: 'Y', gain: 'L1' },
          { id: 'e4', source: 'Y', target: 'X1', gain: '-H1' }
        ]
      }
    },
    {
      name: 'disconnected graph returning 0 transfer function',
      graph: {
        nodes: [
          { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
          { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
          { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
        ],
        edges: [
          { id: 'e1', source: 'R', target: 'X1', gain: 'G1' },
          { id: 'e2', source: 'X1', target: 'X1', gain: 'L1' }
        ]
      }
    },
    {
      name: 'feedback directly into input node plus feedforward',
      graph: {
        nodes: [
          { id: 'R', label: 'R', x: 0, y: 0, role: 'input' },
          { id: 'X1', label: 'X1', x: 100, y: 0, role: 'internal' },
          { id: 'Y', label: 'Y', x: 200, y: 0, role: 'output' }
        ],
        edges: [
          { id: 'e1', source: 'R', target: 'X1', gain: 'G1' },
          { id: 'e2', source: 'X1', target: 'Y', gain: 'G2' },
          { id: 'e3', source: 'R', target: 'Y', gain: 'G3' },
          { id: 'e4', source: 'Y', target: 'R', gain: '-H1' }
        ]
      }
    }
  ];

  it.each(adversarialGraphs)('matches on adversarial topology: $name', ({ graph }) => {
    const red = solveByReduction(graph);
    const mason = solveByMason(graph);
    expect(red.ok).toBe(true);
    expect(mason.ok).toBe(true);
    expect(verifyEquivalence(red.finalExpr, mason.finalExpr)).toBe(true);
  });
});
