import type { SFGGraph, SFGNode } from '../types/graph';

export const NODE_RADIUS = 20;

export interface Point {
  x: number;
  y: number;
}

export interface EdgeGeometry {
  isSelfLoop: boolean;
  pathD: string;
  startPoint: Point;
  endPoint: Point;
  labelPoint: Point;
  arrowPoint: Point;
  arrowAngleDeg: number;
  controlPoint: Point;
  polyline?: Point[];
}

export function polylineToSvgPath(points: Point[]): string {
  if (points.length === 0) return '';
  return points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
}

export function samplePolyline(points: Point[], samplesPerSeg = 5): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let s = 0; s <= samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

export function evalQuadraticBezier(p0: Point, p1: Point, p2: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
  };
}

export function computeEdgeGeometry(
  source: SFGNode,
  target: SFGNode,
  curveOffset = 0,
  sourceRadius = NODE_RADIUS,
  targetRadius = NODE_RADIUS
): EdgeGeometry {
  if (source.id === target.id) {
    const cx = source.x;
    const cy = source.y;
    const r = Math.max(12, sourceRadius);
    const tilt = curveOffset * 0.6;
    const loopHeight = 78 + Math.abs(curveOffset) * 0.35;

    const startX = cx - r * 0.55;
    const startY = cy - r * 0.83;
    const endX = cx + r * 0.55;
    const endY = cy - r * 0.83;

    const c1x = cx - 46 + tilt;
    const c1y = cy - loopHeight;
    const c2x = cx + 46 + tilt;
    const c2y = cy - loopHeight;

    const pathD = `M ${startX.toFixed(2)} ${startY.toFixed(2)} C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${endX.toFixed(2)} ${endY.toFixed(2)}`;

    const t = 0.5;
    const mt = 1 - t;
    const mx =
      mt ** 3 * startX + 3 * mt ** 2 * t * c1x + 3 * mt * t ** 2 * c2x + t ** 3 * endX;
    const my =
      mt ** 3 * startY + 3 * mt ** 2 * t * c1y + 3 * mt * t ** 2 * c2y + t ** 3 * endY;

    const dx =
      3 * mt ** 2 * (c1x - startX) + 6 * mt * t * (c2x - c1x) + 3 * t ** 2 * (endX - c2x);
    const dy =
      3 * mt ** 2 * (c1y - startY) + 6 * mt * t * (c2y - c1y) + 3 * t ** 2 * (endY - c2y);

    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    return {
      isSelfLoop: true,
      pathD,
      startPoint: { x: startX, y: startY },
      endPoint: { x: endX, y: endY },
      arrowPoint: { x: mx, y: my },
      arrowAngleDeg: angle,
      labelPoint: { x: mx, y: my - 22 },
      controlPoint: { x: cx + tilt, y: cy - loopHeight * 0.82 }
    };
  }

  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;

  const midX = (source.x + target.x) / 2;
  const midY = (source.y + target.y) / 2;

  const ctrlX = midX + nx * curveOffset;
  const ctrlY = midY + ny * curveOffset;

  const v1x = ctrlX - source.x;
  const v1y = ctrlY - source.y;
  const len1 = Math.hypot(v1x, v1y) || 1;
  const startX = source.x + (v1x / len1) * sourceRadius;
  const startY = source.y + (v1y / len1) * sourceRadius;

  const v2x = target.x - ctrlX;
  const v2y = target.y - ctrlY;
  const len2 = Math.hypot(v2x, v2y) || 1;
  const endX = target.x - (v2x / len2) * targetRadius;
  const endY = target.y - (v2y / len2) * targetRadius;

  const pathD = `M ${startX.toFixed(2)} ${startY.toFixed(2)} Q ${ctrlX.toFixed(2)} ${ctrlY.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`;

  const arrowX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
  const arrowY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;
  const tx = endX - startX;
  const ty = endY - startY;
  const angle = (Math.atan2(ty, tx) * 180) / Math.PI;

  const labelShift = Math.abs(curveOffset) < 6 ? -20 : Math.sign(curveOffset) * 20;
  const labelPoint = {
    x: arrowX + nx * labelShift,
    y: arrowY + ny * labelShift
  };

  return {
    isSelfLoop: false,
    pathD,
    startPoint: { x: startX, y: startY },
    endPoint: { x: endX, y: endY },
    arrowPoint: { x: arrowX, y: arrowY },
    arrowAngleDeg: angle,
    labelPoint,
    controlPoint: { x: ctrlX, y: ctrlY }
  };
}

/**
 * Compute topological layer indices from the Input node.
 */
export function computeTopologicalLayers(graph: SFGGraph): Map<string, number> {
  const input = graph.nodes.find((n) => n.role === 'input') ?? graph.nodes[0];
  const output = graph.nodes.find((n) => n.role === 'output') ?? graph.nodes[graph.nodes.length - 1];
  const dist = new Map<string, number>();
  if (!input) return dist;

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
  for (const d of dist.values()) maxLayer = Math.max(maxLayer, d);
  for (const n of graph.nodes) {
    if (!dist.has(n.id)) dist.set(n.id, ++maxLayer);
  }

  if (output && output.id !== input.id) {
    let highestNonOut = 0;
    for (const n of graph.nodes) {
      if (n.id !== output.id) highestNonOut = Math.max(highestNonOut, dist.get(n.id) ?? 0);
    }
    if ((dist.get(output.id) ?? 1) <= highestNonOut) {
      dist.set(output.id, highestNonOut + 1);
    }
  }
  return dist;
}

/**
 * Marks nodes along the primary shortest path from Input to Output as linear: true,
 * and branching off-spine nodes as linear: false.
 */
export function detectLinearSpine(graph: SFGGraph): SFGGraph {
  const input = graph.nodes.find((n) => n.role === 'input');
  const output = graph.nodes.find((n) => n.role === 'output');
  if (!input || !output) return graph;

  const parent = new Map<string, string>();
  const visited = new Set<string>([input.id]);
  const queue: string[] = [input.id];
  let found = false;

  while (queue.length > 0 && !found) {
    const u = queue.shift()!;
    for (const e of graph.edges) {
      if (e.source === u && !visited.has(e.target)) {
        visited.add(e.target);
        parent.set(e.target, u);
        if (e.target === output.id) {
          found = true;
          break;
        }
        queue.push(e.target);
      }
    }
  }

  const spineIds = new Set<string>([input.id, output.id]);
  if (found) {
    let cur: string | undefined = output.id;
    while (cur) {
      spineIds.add(cur);
      cur = parent.get(cur);
    }
  }

  return {
    nodes: graph.nodes.map((n) => ({ ...n, linear: spineIds.has(n.id) })),
    edges: graph.edges.map((e) => ({ ...e }))
  };
}

/**
 * Linearity-aware topological left-to-right auto-layout:
 * - Nodes with linear !== false stay aligned on the central horizontal spine.
 * - Nodes with linear === false in each column arrange symmetrically above & below the spine.
 */
export function autoLayoutGraph(graph: SFGGraph): SFGGraph {
  if (graph.nodes.length === 0) return graph;

  const dist = computeTopologicalLayers(graph);
  const layers = new Map<number, SFGNode[]>();
  for (const n of graph.nodes) {
    const l = dist.get(n.id) ?? 0;
    const list = layers.get(l) ?? [];
    list.push(n);
    layers.set(l, list);
  }

  const linearNodes = graph.nodes.filter((n) => n.linear !== false);
  const centerY =
    linearNodes.length > 0
      ? Math.round(linearNodes.reduce((acc, n) => acc + n.y, 0) / linearNodes.length)
      : 260;

  const xStep = 180;
  const yBranchStep = 135;
  const startX = 85;

  const nextPos = new Map<string, Point>();

  for (const [layerIdx, group] of layers) {
    const spineGroup = group.filter((n) => n.linear !== false);
    const freeGroup = group.filter((n) => n.linear === false);

    // Place linear nodes on the spine (spread horizontally if multiple share a layer)
    spineGroup.forEach((n, idx) => {
      nextPos.set(n.id, {
        x: startX + layerIdx * xStep + idx * 95,
        y: centerY
      });
    });

    // Place non-linear nodes symmetrically above and below the spine
    freeGroup.forEach((n, idx) => {
      const tier = Math.floor(idx / 2) + 1;
      const sign = idx % 2 === 0 ? -1 : 1;
      nextPos.set(n.id, {
        x: startX + layerIdx * xStep,
        y: centerY + sign * tier * yBranchStep
      });
    });
  }

  return {
    nodes: graph.nodes.map((n) => {
      const p = nextPos.get(n.id);
      return p ? { ...n, x: p.x, y: p.y } : { ...n };
    }),
    edges: graph.edges.map((e) => ({ ...e, manualCurve: undefined, curveOffset: undefined }))
  };
}

export function computeFitView(
  nodes: SFGNode[],
  viewportW: number,
  viewportH: number,
  extraPoints: Point[] = []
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
  for (const p of extraPoints) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  const padX = 95;
  const padY = 95;
  const contentW = Math.max(240, maxX - minX + padX * 2);
  const contentH = Math.max(220, maxY - minY + padY * 2);
  const zoom = Math.max(0.38, Math.min(1.25, Math.min(viewportW / contentW, viewportH / contentH)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    zoom,
    panX: viewportW / 2 - cx * zoom,
    panY: viewportH / 2 - cy * zoom
  };
}
