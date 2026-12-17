import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { evalQuadraticBezier, samplePolyline } from '../../utils/geometry';
import { routeGraphEdges, segmentsCollinearOverlap } from '../../utils/routing';
import { DEFAULT_PHYSICS_CONFIG, computeSpineY, createPhysicsBodies, stepPhysics } from '../physics';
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

      // Verify zero collinear segment overlaps between different edges
      const collisions: string[] = [];
      for (let i = 0; i < routedEdges.length; i++) {
        for (let j = i + 1; j < routedEdges.length; j++) {
          const ptsA = routedEdges[i].geom.polyline!;
          const ptsB = routedEdges[j].geom.polyline!;
          for (let sa = 0; sa < ptsA.length - 1; sa++) {
            for (let sb = 0; sb < ptsB.length - 1; sb++) {
              if (segmentsCollinearOverlap(ptsA[sa], ptsA[sa + 1], ptsB[sb], ptsB[sb + 1], 7)) {
                collisions.push(
                  `${preset.id}: ${routedEdges[i].edge.gain}[${sa}] (${JSON.stringify(ptsA[sa])}->${JSON.stringify(ptsA[sa + 1])}) vs ${routedEdges[j].edge.gain}[${sb}] (${JSON.stringify(ptsB[sb])}->${JSON.stringify(ptsB[sb + 1])})`
                );
              }
            }
          }
        }
      }
      expect(collisions).toEqual([]);
    }
  });

  it('keeps forward SFG chain branches straight (0) while feedback curves below on Two Non-Touching Loops', () => {
    const preset = PRESETS.find((p) => p.id === 'two-non-touching')!.graph;
    const { routedEdges } = routeGraphEdges(preset, 'sfg');
    const g1 = routedEdges.find((r) => r.edge.gain === 'G1')!;
    const g2 = routedEdges.find((r) => r.edge.gain === 'G2')!;
    const g3 = routedEdges.find((r) => r.edge.gain === 'G3')!;
    const h1 = routedEdges.find((r) => r.edge.gain === '-H1')!;
    const h2 = routedEdges.find((r) => r.edge.gain === '-H2')!;

    expect(g1.effectiveCurve).toBe(0);
    expect(g2.effectiveCurve).toBe(0);
    expect(g3.effectiveCurve).toBe(0);
    expect(h1.arrowPoint.y).toBeGreaterThan(285);
    expect(h2.arrowPoint.y).toBeGreaterThan(285);
  });

  it('places diagonal Bridge SFG gain pills on the outside of the diamond', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const { routedEdges } = routeGraphEdges(bridge, 'sfg');
    const g1 = routedEdges.find((r) => r.edge.gain === 'G1')!;
    const g5 = routedEdges.find((r) => r.edge.gain === 'G5')!;
    const g2 = routedEdges.find((r) => r.edge.gain === 'G2')!;
    const g6 = routedEdges.find((r) => r.edge.gain === 'G6')!;

    expect(g1.anchorPos.y).toBeLessThan(g1.geom.arrowPoint.y);
    expect(g5.anchorPos.y).toBeLessThan(g5.geom.arrowPoint.y);
    expect(g2.anchorPos.y).toBeGreaterThan(g2.geom.arrowPoint.y);
    expect(g6.anchorPos.y).toBeGreaterThan(g6.geom.arrowPoint.y);
  });

  it('routes G3 and G4 cleanly inside the Cross-Coupled Bridge diamond between X1 and Y', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const x1 = bridge.nodes.find((n) => n.id === 'n1')!;
    const y = bridge.nodes.find((n) => n.id === 'nY')!;
    for (const viewMode of ['block', 'sfg'] as const) {
      const { routedEdges } = routeGraphEdges(bridge, viewMode);
      const g3 = routedEdges.find((r) => r.edge.gain === 'G3')!;
      const g4 = routedEdges.find((r) => r.edge.gain === 'G4')!;

      for (const r of [g3, g4]) {
        expect(r.anchorPos.x).toBeGreaterThan(x1.x + 40);
        expect(r.anchorPos.x).toBeLessThan(y.x - 40);
      }
      expect(Math.abs(g3.anchorPos.x - g4.anchorPos.x)).toBeGreaterThan(60);
    }

    // Also verify after Elastic physics settles X2 & X3 closer together
    let nodes = bridge.nodes.map((n) => ({ ...n }));
    let bodies = createPhysicsBodies(nodes);
    let spineY = computeSpineY(nodes);
    for (let i = 0; i < 200; i++) {
      const res = stepPhysics(nodes, bridge.edges, bodies, null, null, {
        ...DEFAULT_PHYSICS_CONFIG,
        spineY
      });
      nodes = res.nextNodes;
      bodies = res.nextBodies;
      spineY = res.nextSpineY;
      if (res.isSettled) break;
    }
    const settledSfg = routeGraphEdges({ nodes, edges: bridge.edges }, 'sfg');
    const sx1 = nodes.find((n) => n.id === 'n1')!;
    const sy = nodes.find((n) => n.id === 'nY')!;
    const sx3 = nodes.find((n) => n.id === 'n3')!;
    const sg3 = settledSfg.routedEdges.find((r) => r.edge.gain === 'G3')!;
    const sg4 = settledSfg.routedEdges.find((r) => r.edge.gain === 'G4')!;
    const sh1 = settledSfg.routedEdges.find((r) => r.edge.gain === '-H1')!;
    expect(sg3.anchorPos.x).toBeGreaterThan(sx1.x + 15);
    expect(sg3.anchorPos.x).toBeLessThan(sy.x - 15);
    expect(sg4.anchorPos.x).toBeGreaterThan(sx1.x + 15);
    expect(sg4.anchorPos.x).toBeLessThan(sy.x - 15);
    expect(sh1.anchorPos.y).toBeGreaterThan(sx3.y + 30);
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

  it('keeps a sole input -> summing wire as a plain arrow while showing sole R -> Y gain box', () => {
    const toSum = routeGraphEdges(
      {
        nodes: [
          { id: 'nR', label: 'R', x: 80, y: 260, role: 'input', linear: true },
          { id: 'n1', label: 'X1', x: 240, y: 260, role: 'internal', linear: true, nodeKind: 'summing' }
        ],
        edges: [{ id: 'e1', source: 'nR', target: 'n1', gain: '1' }]
      },
      'block'
    );
    expect(toSum.routedEdges[0].isUnityWire).toBe(true);
    expect(toSum.routedEdges[0].signAtTarget).toBe('+');

    const soleTerminal = routeGraphEdges(
      {
        nodes: [
          { id: 'nR', label: 'R', x: 80, y: 260, role: 'input', linear: true },
          { id: 'nY', label: 'Y', x: 320, y: 260, role: 'output', linear: true }
        ],
        edges: [{ id: 'e1', source: 'nR', target: 'nY', gain: '1' }]
      },
      'block'
    );
    expect(soleTerminal.routedEdges[0].isUnityWire).toBe(false);
  });

  it('keeps primary parallel branch straight on spine and separates summing polarity badges', () => {
    const pvf = PRESETS.find((p) => p.id === 'parallel-velocity-feedback')!.graph;
    const { routedEdges } = routeGraphEdges(pvf, 'block');
    const upperTen = routedEdges.find((r) => r.edge.id === 'e3')!;
    const lowerTen = routedEdges.find((r) => r.edge.id === 'e4')!;
    expect(upperTen.effectiveCurve).toBe(0);
    expect(lowerTen.effectiveCurve).toBeGreaterThan(50);

    const signs = routedEdges.filter((r) => r.signPos !== undefined).map((r) => r.signPos!);
    for (let i = 0; i < signs.length; i++) {
      for (let j = i + 1; j < signs.length; j++) {
        expect(Math.hypot(signs[i].x - signs[j].x, signs[i].y - signs[j].y)).toBeGreaterThanOrEqual(20);
      }
    }
  });
});
