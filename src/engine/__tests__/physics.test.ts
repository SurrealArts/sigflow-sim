import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { autoLayoutGraph } from '../../utils/geometry';
import {
  DEFAULT_PHYSICS_CONFIG,
  computeSpineY,
  createPhysicsBodies,
  stepPhysics
} from '../physics';

describe('Reactive elastic physics and linearity constraints', () => {
  it('converges canonical-feedback cleanly onto a horizontal linear spine', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    // Perturb node positions slightly
    let nodes = canon.nodes.map((n, i) => ({
      ...n,
      y: n.y + (i % 2 === 0 ? 35 : -35)
    }));
    let bodies = createPhysicsBodies(nodes);
    let spineY = computeSpineY(nodes);
    let settled = false;

    for (let i = 0; i < 240; i++) {
      const res = stepPhysics(nodes, canon.edges, bodies, null, null, {
        ...DEFAULT_PHYSICS_CONFIG,
        spineY
      });
      nodes = res.nextNodes;
      bodies = res.nextBodies;
      spineY = res.nextSpineY;
      if (res.isSettled) {
        settled = true;
        break;
      }
    }

    expect(settled).toBe(true);
    for (const n of nodes) {
      expect(Math.abs(n.y - spineY)).toBeLessThan(2);
    }
    for (let i = 0; i < nodes.length - 1; i++) {
      expect(nodes[i].x).toBeLessThan(nodes[i + 1].x);
    }
  });

  it('keeps linear nodes aligned while allowing non-linear bridge nodes free 2D separation', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    let nodes = bridge.nodes.map((n) => ({ ...n }));
    let bodies = createPhysicsBodies(nodes);
    let spineY = computeSpineY(nodes);
    let settled = false;

    for (let i = 0; i < 260; i++) {
      const res = stepPhysics(nodes, bridge.edges, bodies, null, null, {
        ...DEFAULT_PHYSICS_CONFIG,
        spineY
      });
      nodes = res.nextNodes;
      bodies = res.nextBodies;
      spineY = res.nextSpineY;
      if (res.isSettled) {
        settled = true;
        break;
      }
    }

    expect(settled).toBe(true);
    const linearNodes = nodes.filter((n) => n.linear !== false);
    for (const ln of linearNodes) {
      expect(Math.abs(ln.y - spineY)).toBeLessThan(2);
    }

    const x2 = nodes.find((n) => n.id === 'n2')!;
    const x3 = nodes.find((n) => n.id === 'n3')!;
    expect(Math.hypot(x2.x - x3.x, x2.y - x3.y)).toBeGreaterThan(100);
  });

  it('autoLayoutGraph aligns linear nodes on spine and separates non-linear nodes symmetrically', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const scrambled = {
      ...bridge,
      nodes: bridge.nodes.map((n, idx) => ({ ...n, x: 50 + idx * 10, y: 100 + idx * 40 }))
    };
    const laidOut = autoLayoutGraph(scrambled);

    const nR = laidOut.nodes.find((n) => n.id === 'nR')!;
    const n1 = laidOut.nodes.find((n) => n.id === 'n1')!;
    const nY = laidOut.nodes.find((n) => n.id === 'nY')!;
    const n2 = laidOut.nodes.find((n) => n.id === 'n2')!;
    const n3 = laidOut.nodes.find((n) => n.id === 'n3')!;

    expect(nR.y).toBe(n1.y);
    expect(n1.y).toBe(nY.y);
    expect(n2.y).not.toBe(n1.y);
    expect(n3.y).not.toBe(n1.y);
    expect(Math.abs(n2.y - n3.y)).toBeGreaterThan(180);
  });

  it('converges smoothly at both 60Hz (dtScale=1) and 120Hz (dtScale=0.5) without jitter', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    for (const dtScale of [0.5, 1.0]) {
      let nodes = canon.nodes.map((n, i) => ({
        ...n,
        y: n.y + (i % 2 === 0 ? 25 : -25)
      }));
      let bodies = createPhysicsBodies(nodes);
      let spineY = computeSpineY(nodes);
      let settled = false;
      const steps = Math.round(360 / dtScale);
      for (let i = 0; i < steps; i++) {
        const res = stepPhysics(
          nodes,
          canon.edges,
          bodies,
          null,
          null,
          { ...DEFAULT_PHYSICS_CONFIG, spineY },
          dtScale
        );
        nodes = res.nextNodes;
        bodies = res.nextBodies;
        spineY = res.nextSpineY;
        if (res.isSettled) {
          settled = true;
          break;
        }
      }
      expect(settled).toBe(true);
    }
  });
});
