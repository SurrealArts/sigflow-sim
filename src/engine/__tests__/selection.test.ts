import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { routeGraphEdges } from '../../utils/routing';
import {
  alignSelectedNodes,
  applySelectionModifier,
  computeMarqueeHits,
  deleteSelection,
  normalizeRect,
  toggleOrAddItem
} from '../../utils/selection';

describe('Multi-select marquee, Shift/Ctrl modifiers & batch operations', () => {
  it('selects blocks and nodes inside marquee rect in both Block and SFG modes', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    const { routedEdges } = routeGraphEdges(canon, 'block');
    const g1Edge = routedEdges.find((r) => r.edge.gain === 'G1')!;

    // Box narrowly around G1 block only
    const g1OnlyRect = normalizeRect(
      g1Edge.anchorPos.x - 10,
      g1Edge.anchorPos.y - 10,
      g1Edge.anchorPos.x + 10,
      g1Edge.anchorPos.y + 10
    );
    const blockHits = computeMarqueeHits(canon.nodes, routedEdges, g1OnlyRect, 'block');
    expect(blockHits.edgeIds.has(g1Edge.edge.id)).toBe(true);
    expect(blockHits.nodeIds.size).toBe(0);

    // Wide box covering entire graph in SFG mode
    const sfgRouted = routeGraphEdges(canon, 'sfg').routedEdges;
    const fullRect = normalizeRect(0, 0, 1000, 600);
    const fullHits = computeMarqueeHits(canon.nodes, sfgRouted, fullRect, 'sfg');
    expect(fullHits.nodeIds.size).toBe(canon.nodes.length);
    expect(fullHits.edgeIds.size).toBe(canon.edges.length);
  });

  it('applies replace, add (Shift), and toggle (Ctrl) selection modifiers properly', () => {
    const prev = {
      nodeIds: new Set(['nR', 'n1']),
      edgeIds: new Set(['e1'])
    };
    const hits = {
      nodeIds: new Set(['n1', 'n2']),
      edgeIds: new Set(['e1', 'e2'])
    };

    const replaced = applySelectionModifier(prev, hits, 'replace');
    expect([...replaced.nodeIds].sort()).toEqual(['n1', 'n2']);
    expect([...replaced.edgeIds].sort()).toEqual(['e1', 'e2']);

    const added = applySelectionModifier(prev, hits, 'add');
    expect([...added.nodeIds].sort()).toEqual(['n1', 'n2', 'nR']);
    expect([...added.edgeIds].sort()).toEqual(['e1', 'e2']);

    const toggled = applySelectionModifier(prev, hits, 'toggle');
    expect([...toggled.nodeIds].sort()).toEqual(['n2', 'nR']);
    expect([...toggled.edgeIds].sort()).toEqual(['e2']);

    // Single-item Shift/Ctrl toggle
    const shiftAdd = toggleOrAddItem(prev, 'edge', 'e3', 'add');
    expect(shiftAdd.edgeIds.has('e1')).toBe(true);
    expect(shiftAdd.edgeIds.has('e3')).toBe(true);

    const ctrlOff = toggleOrAddItem(prev, 'node', 'n1', 'toggle');
    expect(ctrlOff.nodeIds.has('n1')).toBe(false);
    expect(ctrlOff.nodeIds.has('nR')).toBe(true);
  });

  it('deletes all selected nodes, incident edges, and selected edges atomically', () => {
    const bridge = PRESETS.find((p) => p.id === 'bridge-coupled')!.graph;
    const x2 = bridge.nodes.find((n) => n.label === 'X2')!;
    const outEdge = bridge.edges.find((e) => e.gain === 'G6')!;
    const next = deleteSelection(bridge, {
      nodeIds: new Set([x2.id]),
      edgeIds: new Set([outEdge.id])
    });

    expect(next.nodes.some((n) => n.id === x2.id)).toBe(false);
    expect(next.edges.some((e) => e.id === outEdge.id)).toBe(false);
    expect(next.edges.some((e) => e.source === x2.id || e.target === x2.id)).toBe(false);
  });

  it('aligns selected nodes horizontally, vertically, and distributes evenly', () => {
    const graph = {
      nodes: [
        { id: 'a', label: 'A', x: 100, y: 200, role: 'internal' as const, linear: true },
        { id: 'b', label: 'B', x: 160, y: 280, role: 'internal' as const, linear: true },
        { id: 'c', label: 'C', x: 400, y: 240, role: 'internal' as const, linear: true }
      ],
      edges: []
    };
    const ids = new Set(['a', 'b', 'c']);

    const horiz = alignSelectedNodes(graph, ids, 'horizontal');
    expect(new Set(horiz.nodes.map((n) => n.y)).size).toBe(1);

    const vert = alignSelectedNodes(graph, ids, 'vertical');
    expect(new Set(vert.nodes.map((n) => n.x)).size).toBe(1);
    expect(vert.nodes.every((n) => n.linear === false)).toBe(true);

    const dist = alignSelectedNodes(graph, ids, 'distribute-x');
    expect(dist.nodes.map((n) => n.x)).toEqual([100, 250, 400]);
  });
});
