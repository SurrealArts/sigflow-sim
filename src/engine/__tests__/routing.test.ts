import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { evalQuadraticBezier, samplePolyline } from '../../utils/geometry';
import { routeGraphEdges } from '../../utils/routing';
import { solveByReduction } from '../reduction';

describe('Square Block Diagram & Curved SFG Routing', () => {
  it('uses strictly orthogonal straight lines (no Bezier curves) in Block mode across all presets', () => {
    for (const preset of PRESETS) {
      const { routedEdges } = routeGraphEdges(preset.graph, 'block');
      for (const r of routedEdges) {
        expect(r.geom.pathD).not.toMatch(/[QC]/);
        expect(r.geom.polyline).toBeDefined();
        const pts = r.geom.polyline!;
        for (let i = 0; i < pts.length - 1; i++) {
          const dx = Math.abs(pts[i + 1].x - pts[i].x);
          const dy = Math.abs(pts[i + 1].y - pts[i].y);
          expect(dx < 0.01 || dy < 0.01).toBe(true);
        }
      }
    }
  });

  it('keeps forward equivalent branch G1*G2 straight horizontal in Reduction Step 1 Block mode', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    const red = solveByReduction(canon);
    expect(red.ok).toBe(true);
    const step1 = red.steps[1].graphAfter;
    const { routedEdges } = routeGraphEdges(step1, 'block');
    const fwd = routedEdges.find((r) => r.edge.gain.includes('G1'))!;
    const fb = routedEdges.find((r) => r.edge.gain.includes('H1'))!;
    expect(fwd.effectiveCurve).toBe(0);
    expect(fb.effectiveCurve).toBeGreaterThan(0); // routes below
  });

  it('routes -H1 feedback cleanly around X2 and X3 on Cross-Coupled Bridge Network in both Block & SFG modes', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const nodeMap = new Map(bridge.nodes.map((n) => [n.id, n]));
    const x2 = nodeMap.get('n2')!;
    const x3 = nodeMap.get('n3')!;

    // Block mode (orthogonal polyline)
    const blockRes = routeGraphEdges(bridge, 'block');
    const h1Block = blockRes.routedEdges.find((r) => r.edge.gain === '-H1')!;
    for (const pt of samplePolyline(h1Block.geom.polyline!, 6)) {
      expect(Math.hypot(pt.x - x2.x, pt.y - x2.y)).toBeGreaterThan(50);
      expect(Math.hypot(pt.x - x3.x, pt.y - x3.y)).toBeGreaterThan(50);
    }

    // SFG mode (Bezier curve)
    const sfgRes = routeGraphEdges(bridge, 'sfg');
    const h1Sfg = sfgRes.routedEdges.find((r) => r.edge.gain === '-H1')!;
    expect(h1Sfg.geom.pathD).toMatch(/Q/);
    for (let s = 1; s <= 9; s++) {
      const pt = evalQuadraticBezier(
        h1Sfg.geom.startPoint,
        h1Sfg.geom.controlPoint,
        h1Sfg.geom.endPoint,
        s / 10
      );
      expect(Math.hypot(pt.x - x2.x, pt.y - x2.y)).toBeGreaterThan(50);
      expect(Math.hypot(pt.x - x3.x, pt.y - x3.y)).toBeGreaterThan(50);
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
