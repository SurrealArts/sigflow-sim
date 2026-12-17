import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { evalQuadraticBezier } from '../../utils/geometry';
import { routeGraphEdges } from '../../utils/routing';

describe('Obstacle-aware reactive router and Block Diagram classifier', () => {
  it('routes -H1 feedback cleanly around X2 and X3 on Cross-Coupled Bridge Network', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const nodeMap = new Map(bridge.nodes.map((n) => [n.id, n]));

    for (const viewMode of ['block', 'sfg'] as const) {
      const { routedEdges } = routeGraphEdges(bridge, viewMode);
      const h1 = routedEdges.find((r) => r.edge.gain === '-H1')!;
      expect(h1).toBeDefined();

      const x2 = nodeMap.get('n2')!;
      const x3 = nodeMap.get('n3')!;

      for (let s = 1; s <= 9; s++) {
        const pt = evalQuadraticBezier(
          h1.geom.startPoint,
          h1.geom.controlPoint,
          h1.geom.endPoint,
          s / 10
        );
        expect(Math.hypot(pt.x - x2.x, pt.y - x2.y)).toBeGreaterThan(50);
        expect(Math.hypot(pt.x - x3.x, pt.y - x3.y)).toBeGreaterThan(50);
      }
    }
  });

  it.each(PRESETS.map((p) => [p.id, p] as const))(
    'produces zero label/block AABB overlaps on preset: %s',
    (_, preset) => {
      for (const viewMode of ['block', 'sfg'] as const) {
        const { routedEdges } = routeGraphEdges(preset.graph, viewMode);
        const visible = routedEdges.filter((r) => !r.isUnityWire && r.boxWidth > 0);

        for (let i = 0; i < visible.length; i++) {
          for (let j = i + 1; j < visible.length; j++) {
            const a = visible[i];
            const b = visible[j];
            const overlapX = (a.boxWidth + b.boxWidth) / 2 - Math.abs(b.anchorPos.x - a.anchorPos.x);
            const overlapY = (a.boxHeight + b.boxHeight) / 2 - Math.abs(b.anchorPos.y - a.anchorPos.y);
            expect(overlapX > 0 && overlapY > 0).toBe(false);
          }
        }
      }
    }
  );

  it('classifies summing junction polarity and unity wires in Block Diagram mode', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    const { routedEdges, nodeTopology } = routeGraphEdges(canon, 'block');

    expect(nodeTopology.get('n1')?.blockVisual).toBe('summing');
    expect(nodeTopology.get('n2')?.blockVisual).toBe('junction');

    const inputWire = routedEdges.find((r) => r.edge.id === 'e1')!;
    expect(inputWire.isUnityWire).toBe(true);
    expect(inputWire.signAtTarget).toBe('+');

    const fbBlock = routedEdges.find((r) => r.edge.id === 'e4')!;
    expect(fbBlock.isUnityWire).toBe(false);
    expect(fbBlock.signAtTarget).toBe('-');
    expect(fbBlock.displayLatex).toBe('H_{1}');
  });
});
