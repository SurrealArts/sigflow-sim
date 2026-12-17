import type { SFGEdge, SFGGraph, SFGNode } from '../types/graph';

export const NODE_RADIUS = 20;

export interface Point {
  x: number;
  y: number;
}

export interface EdgeGeometry {
  isSelfLoop: boolean;
  pathD: string;
  labelPoint: Point;
  arrowPoint: Point;
  arrowAngleDeg: number;
  controlPoint: Point;
}

export function computeEdgeGeometry(
  source: SFGNode,
  target: SFGNode,
  curveOffset = 0
): EdgeGeometry {
  if (source.id === target.id) {
    // Self-loop above the node (curveOffset shifts horizontal tilt / height)
    const cx = source.x;
    const cy = source.y;
    const r = NODE_RADIUS;
    const tilt = curveOffset * 0.6;
    const loopHeight = 76 + Math.abs(curveOffset) * 0.35;

    const startX = cx - r * 0.55;
    const startY = cy - r * 0.83;
    const endX = cx + r * 0.55;
    const endY = cy - r * 0.83;

    const c1x = cx - 44 + tilt;
    const c1y = cy - loopHeight;
    const c2x = cx + 44 + tilt;
    const c2y = cy - loopHeight;

    const pathD = `M ${startX.toFixed(2)} ${startY.toFixed(2)} C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${endX.toFixed(2)} ${endY.toFixed(2)}`;

    // Cubic bezier midpoint at t = 0.5
    const t = 0.5;
    const mt = 1 - t;
    const mx =
      mt ** 3 * startX + 3 * mt ** 2 * t * c1x + 3 * mt * t ** 2 * c2x + t ** 3 * endX;
    const my =
      mt ** 3 * startY + 3 * mt ** 2 * t * c1y + 3 * mt * t ** 2 * c2y + t ** 3 * endY;

    // Derivative at t = 0.5
    const dx =
      3 * mt ** 2 * (c1x - startX) + 6 * mt * t * (c2x - c1x) + 3 * t ** 2 * (endX - c2x);
    const dy =
      3 * mt ** 2 * (c1y - startY) + 6 * mt * t * (c2y - c1y) + 3 * t ** 2 * (endY - c2y);

    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    return {
      isSelfLoop: true,
      pathD,
      arrowPoint: { x: mx, y: my },
      arrowAngleDeg: angle,
      labelPoint: { x: mx, y: my - 20 },
      controlPoint: { x: cx + tilt, y: cy - loopHeight * 0.82 }
    };
  }

  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  // Normal perpendicular to chord (pointing "downward" for left-to-right edge, "upward" for right-to-left)
  const nx = -uy;
  const ny = ux;

  const midX = (source.x + target.x) / 2;
  const midY = (source.y + target.y) / 2;

  const ctrlX = midX + nx * curveOffset;
  const ctrlY = midY + ny * curveOffset;

  // Clip start & end at node circle boundary
  const v1x = ctrlX - source.x;
  const v1y = ctrlY - source.y;
  const len1 = Math.hypot(v1x, v1y) || 1;
  const startX = source.x + (v1x / len1) * NODE_RADIUS;
  const startY = source.y + (v1y / len1) * NODE_RADIUS;

  const v2x = target.x - ctrlX;
  const v2y = target.y - ctrlY;
  const len2 = Math.hypot(v2x, v2y) || 1;
  const endX = target.x - (v2x / len2) * NODE_RADIUS;
  const endY = target.y - (v2y / len2) * NODE_RADIUS;

  const pathD = `M ${startX.toFixed(2)} ${startY.toFixed(2)} Q ${ctrlX.toFixed(2)} ${ctrlY.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`;

  // Midpoint of quadratic bezier at t = 0.5
  const arrowX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
  const arrowY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;
  const tx = endX - startX;
  const ty = endY - startY;
  const angle = (Math.atan2(ty, tx) * 180) / Math.PI;

  // Offset gain pill slightly off the line so it never sits directly on top of the arrowhead
  const labelShift = Math.abs(curveOffset) < 6 ? -20 : Math.sign(curveOffset) * 20;
  const labelPoint = {
    x: arrowX + nx * labelShift,
    y: arrowY + ny * labelShift
  };

  return {
    isSelfLoop: false,
    pathD,
    arrowPoint: { x: arrowX, y: arrowY },
    arrowAngleDeg: angle,
    labelPoint,
    controlPoint: { x: ctrlX, y: ctrlY }
  };
}

/**
 * Compute default curve offset when adding a new edge between source and target
 * so it doesn't collide with existing edges between the same endpoints.
 */
export function suggestCurveOffset(edges: SFGEdge[], sourceId: string, targetId: string): number {
  if (sourceId === targetId) {
    const existingSelf = edges.filter((e) => e.source === sourceId && e.target === targetId);
    return existingSelf.length * 36;
  }
  const sameDir = edges.filter((e) => e.source === sourceId && e.target === targetId);
  const revDir = edges.filter((e) => e.source === targetId && e.target === sourceId);
  if (sameDir.length === 0 && revDir.length === 0) return 0;
  if (sameDir.length === 0 && revDir.length > 0) return 52;
  const offsets = [0, -52, 52, -96, 96, -140, 140];
  for (const cand of offsets) {
    if (!sameDir.some((e) => Math.abs((e.curveOffset ?? 0) - cand) < 20)) {
      return cand;
    }
  }
  return (sameDir.length + 1) * 44;
}

/**
 * Topological left-to-right auto-layout for arbitrary SFGs.
 */
export function autoLayoutGraph(graph: SFGGraph): SFGGraph {
  if (graph.nodes.length === 0) return graph;

  const input = graph.nodes.find((n) => n.role === 'input') ?? graph.nodes[0];
  const output = graph.nodes.find((n) => n.role === 'output') ?? graph.nodes[graph.nodes.length - 1];

  // BFS distance from input node along forward edges
  const dist = new Map<string, number>();
  dist.set(input.id, 0);
  const queue: string[] = [input.id];
  while (queue.length > 0) {
    const u = queue.shift()!;
    const d = dist.get(u)!;
    for (const e of graph.edges) {
      if (e.source === u && !dist.has(e.target)) {
        dist.set(e.target, d + 1);
        queue.push(e.target);
      }
    }
  }

  let maxLayer = 0;
  for (const d of dist.values()) {
    if (d > maxLayer) maxLayer = d;
  }
  for (const n of graph.nodes) {
    if (!dist.has(n.id)) {
      dist.set(n.id, ++maxLayer);
    }
  }
  if (output && output.id !== input.id) {
    const outDist = dist.get(output.id) ?? 1;
    let highestNonOut = 0;
    for (const n of graph.nodes) {
      if (n.id !== output.id) {
        highestNonOut = Math.max(highestNonOut, dist.get(n.id) ?? 0);
      }
    }
    if (outDist <= highestNonOut) {
      dist.set(output.id, highestNonOut + 1);
    }
  }

  const layers = new Map<number, SFGNode[]>();
  for (const n of graph.nodes) {
    const l = dist.get(n.id) ?? 0;
    const list = layers.get(l) ?? [];
    list.push(n);
    layers.set(l, list);
  }

  const xStep = 165;
  const yStep = 135;
  const startX = 90;
  const centerY = 260;

  const nextNodes = graph.nodes.map((n) => {
    const l = dist.get(n.id) ?? 0;
    const siblings = layers.get(l) ?? [n];
    const idx = siblings.findIndex((s) => s.id === n.id);
    const totalH = (siblings.length - 1) * yStep;
    return {
      ...n,
      x: startX + l * xStep,
      y: centerY - totalH / 2 + idx * yStep
    };
  });

  return {
    nodes: nextNodes,
    edges: graph.edges.map((e) => ({ ...e }))
  };
}

export function computeFitView(
  nodes: SFGNode[],
  viewportW: number,
  viewportH: number
): { panX: number; panY: number; zoom: number } {
  if (nodes.length === 0 || viewportW <= 0 || viewportH <= 0) {
    return { panX: 0, panY: 0, zoom: 1 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y);
  }
  const padX = 110;
  const padY = 140;
  const contentW = Math.max(240, maxX - minX + padX * 2);
  const contentH = Math.max(220, maxY - minY + padY * 2);
  const zoom = Math.max(0.45, Math.min(1.35, Math.min(viewportW / contentW, viewportH / contentH)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    zoom,
    panX: viewportW / 2 - cx * zoom,
    panY: viewportH / 2 - cy * zoom
  };
}
