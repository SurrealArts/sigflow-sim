import type { DiagramViewMode, SFGGraph, SFGNode } from '../types/graph';
import { NODE_RADIUS } from './geometry';
import type { RoutedEdge } from './routing';

export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SelectionSet {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

export type SelectionModifier = 'replace' | 'add' | 'toggle';

export function emptySelection(): SelectionSet {
  return { nodeIds: new Set(), edgeIds: new Set() };
}

export function selectionCount(sel: SelectionSet): number {
  return sel.nodeIds.size + sel.edgeIds.size;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): WorldRect {
  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2)
  };
}

export function rectIntersectsRect(a: WorldRect, b: WorldRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function getNodeHitRadius(node: SFGNode, allNodesEdgesCount: { inDeg: number; outDeg: number }, viewMode: DiagramViewMode, componentScale: number): number {
  if (viewMode === 'sfg') {
    return NODE_RADIUS * componentScale;
  }
  if (node.role === 'input' || node.role === 'output') {
    return 23 * componentScale;
  }
  if (node.nodeKind === 'summing' || allNodesEdgesCount.inDeg >= 2) {
    return 16 * componentScale;
  }
  return 10 * componentScale;
}

export function computeMarqueeHits(
  nodes: SFGNode[],
  routedEdges: RoutedEdge[],
  rect: WorldRect,
  viewMode: DiagramViewMode,
  componentScale = 1
): SelectionSet {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  const degMap = new Map<string, { inDeg: number; outDeg: number }>();
  for (const n of nodes) degMap.set(n.id, { inDeg: 0, outDeg: 0 });
  for (const r of routedEdges) {
    const s = degMap.get(r.edge.source);
    const t = degMap.get(r.edge.target);
    if (s) s.outDeg++;
    if (t) t.inDeg++;
  }

  for (const n of nodes) {
    const deg = degMap.get(n.id) ?? { inDeg: 0, outDeg: 0 };
    const radius = getNodeHitRadius(n, deg, viewMode, componentScale);
    const nodeBox: WorldRect = {
      minX: n.x - radius,
      minY: n.y - radius,
      maxX: n.x + radius,
      maxY: n.y + radius
    };
    if (rectIntersectsRect(rect, nodeBox)) {
      nodeIds.add(n.id);
    }
  }

  for (const r of routedEdges) {
    let hit = false;
    if (!r.isUnityWire && r.boxWidth > 0) {
      const halfW = r.boxWidth / 2;
      const halfH = r.boxHeight / 2;
      const labelBox: WorldRect = {
        minX: r.anchorPos.x - halfW,
        minY: r.anchorPos.y - halfH,
        maxX: r.anchorPos.x + halfW,
        maxY: r.anchorPos.y + halfH
      };
      if (rectIntersectsRect(rect, labelBox)) {
        hit = true;
      }
    } else if (r.isUnityWire) {
      const wireArrowBox: WorldRect = {
        minX: r.arrowPoint.x - 8 * componentScale,
        minY: r.arrowPoint.y - 8 * componentScale,
        maxX: r.arrowPoint.x + 8 * componentScale,
        maxY: r.arrowPoint.y + 8 * componentScale
      };
      if (rectIntersectsRect(rect, wireArrowBox)) {
        hit = true;
      }
    }

    if (!hit && nodeIds.has(r.edge.source) && nodeIds.has(r.edge.target)) {
      hit = true;
    }

    if (hit) {
      edgeIds.add(r.edge.id);
    }
  }

  return { nodeIds, edgeIds };
}

export function applySelectionModifier(
  prev: SelectionSet,
  hits: SelectionSet,
  modifier: SelectionModifier
): SelectionSet {
  if (modifier === 'replace') {
    return {
      nodeIds: new Set(hits.nodeIds),
      edgeIds: new Set(hits.edgeIds)
    };
  }

  if (modifier === 'add') {
    const nodeIds = new Set(prev.nodeIds);
    for (const id of hits.nodeIds) nodeIds.add(id);
    const edgeIds = new Set(prev.edgeIds);
    for (const id of hits.edgeIds) edgeIds.add(id);
    return { nodeIds, edgeIds };
  }

  // 'toggle' (Ctrl / Meta): symmetric difference
  const nodeIds = new Set(prev.nodeIds);
  for (const id of hits.nodeIds) {
    if (nodeIds.has(id)) nodeIds.delete(id);
    else nodeIds.add(id);
  }
  const edgeIds = new Set(prev.edgeIds);
  for (const id of hits.edgeIds) {
    if (edgeIds.has(id)) edgeIds.delete(id);
    else edgeIds.add(id);
  }
  return { nodeIds, edgeIds };
}

export function toggleOrAddItem(
  prev: SelectionSet,
  kind: 'node' | 'edge',
  id: string,
  modifier: SelectionModifier
): SelectionSet {
  if (modifier === 'replace') {
    return kind === 'node'
      ? { nodeIds: new Set([id]), edgeIds: new Set() }
      : { nodeIds: new Set(), edgeIds: new Set([id]) };
  }

  const nodeIds = new Set(prev.nodeIds);
  const edgeIds = new Set(prev.edgeIds);
  const target = kind === 'node' ? nodeIds : edgeIds;

  if (modifier === 'add') {
    target.add(id);
  } else {
    if (target.has(id)) target.delete(id);
    else target.add(id);
  }
  return { nodeIds, edgeIds };
}

export function deleteSelection(graph: SFGGraph, selection: SelectionSet): SFGGraph {
  return {
    nodes: graph.nodes.filter((n) => !selection.nodeIds.has(n.id)).map((n) => ({ ...n })),
    edges: graph.edges
      .filter(
        (e) =>
          !selection.edgeIds.has(e.id) &&
          !selection.nodeIds.has(e.source) &&
          !selection.nodeIds.has(e.target)
      )
      .map((e) => ({ ...e }))
  };
}

export function alignSelectedNodes(
  graph: SFGGraph,
  nodeIds: Set<string>,
  kind: 'horizontal' | 'vertical' | 'distribute-x'
): SFGGraph {
  const selected = graph.nodes.filter((n) => nodeIds.has(n.id));
  if (selected.length < 2) return graph;

  if (kind === 'horizontal') {
    const avgY = Math.round(selected.reduce((acc, n) => acc + n.y, 0) / selected.length);
    return {
      nodes: graph.nodes.map((n) => (nodeIds.has(n.id) ? { ...n, y: avgY } : { ...n })),
      edges: graph.edges.map((e) => ({ ...e }))
    };
  }

  if (kind === 'vertical') {
    const avgX = Math.round(selected.reduce((acc, n) => acc + n.x, 0) / selected.length);
    const hasDiffY = new Set(selected.map((n) => Math.round(n.y))).size > 1;
    return {
      nodes: graph.nodes.map((n) =>
        nodeIds.has(n.id)
          ? { ...n, x: avgX, ...(hasDiffY ? { linear: false } : {}) }
          : { ...n }
      ),
      edges: graph.edges.map((e) => ({ ...e }))
    };
  }

  // 'distribute-x'
  if (selected.length < 3) return graph;
  const sorted = [...selected].sort((a, b) => a.x - b.x);
  const minX = sorted[0].x;
  const maxX = sorted[sorted.length - 1].x;
  const step = (maxX - minX) / (sorted.length - 1);
  const nextXById = new Map<string, number>();
  sorted.forEach((n, idx) => {
    nextXById.set(n.id, Math.round(minX + idx * step));
  });

  return {
    nodes: graph.nodes.map((n) =>
      nextXById.has(n.id) ? { ...n, x: nextXById.get(n.id)! } : { ...n }
    ),
    edges: graph.edges.map((e) => ({ ...e }))
  };
}
