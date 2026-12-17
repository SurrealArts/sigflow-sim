import { parseExpr, ratIsOne, ratNeg, ratToLatex } from '../engine/cas';
import type { DiagramViewMode, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import {
  type EdgeGeometry,
  NODE_RADIUS,
  type Point,
  computeEdgeGeometry,
  evalQuadraticBezier
} from './geometry';

export type BlockNodeVisual = 'input' | 'output' | 'summing' | 'pickoff' | 'junction';

export interface NodeTopologyInfo {
  inDeg: number;
  outDeg: number;
  blockVisual: BlockNodeVisual;
}

export interface RoutedEdge {
  edge: SFGEdge;
  effectiveCurve: number;
  geom: EdgeGeometry;
  /** Final collision-resolved position of the gain pill (SFG) or block box (Block mode). */
  anchorPos: Point;
  /** Approximate visual box dimensions for collision checks and bounds. */
  boxWidth: number;
  boxHeight: number;
  /** True when Block mode should draw a pure wire without a [ G ] block box. */
  isUnityWire: boolean;
  /** Sign shown at target summing junction in Block mode, if applicable. */
  signAtTarget?: '+' | '-';
  /** Position of the +/- polarity badge near the target summing junction. */
  signPos?: Point;
  /** KaTeX string to render inside the pill or block. */
  displayLatex: string;
  validGain: boolean;
  /** Direction arrow position & angle (near target in Block mode, midpoint in SFG mode). */
  arrowPoint: Point;
  arrowAngleDeg: number;
}

export function analyzeNodeTopology(graph: SFGGraph): Map<string, NodeTopologyInfo> {
  const map = new Map<string, NodeTopologyInfo>();
  for (const n of graph.nodes) {
    map.set(n.id, { inDeg: 0, outDeg: 0, blockVisual: 'junction' });
  }
  for (const e of graph.edges) {
    const src = map.get(e.source);
    const tgt = map.get(e.target);
    if (src) src.outDeg++;
    if (tgt) tgt.inDeg++;
  }
  for (const n of graph.nodes) {
    const info = map.get(n.id)!;
    if (n.role === 'input') {
      info.blockVisual = info.inDeg >= 1 ? 'summing' : 'input';
    } else if (n.role === 'output') {
      info.blockVisual = 'output';
    } else if (info.inDeg >= 2) {
      info.blockVisual = 'summing';
    } else if (info.inDeg === 1 && info.outDeg >= 2) {
      info.blockVisual = 'pickoff';
    } else {
      info.blockVisual = 'junction';
    }
  }
  return map;
}

function getTargetNodeRadius(
  target: SFGNode,
  topo: Map<string, NodeTopologyInfo>,
  viewMode: DiagramViewMode
): number {
  if (viewMode === 'sfg') return NODE_RADIUS;
  const bv = topo.get(target.id)?.blockVisual ?? 'junction';
  if (bv === 'summing') return 16;
  if (bv === 'input' || bv === 'output') return 22;
  return 6;
}

function analyzeEdgeGainDisplay(
  edge: SFGEdge,
  targetIsSumming: boolean,
  viewMode: DiagramViewMode,
  isSoleEdge: boolean
): {
  displayLatex: string;
  validGain: boolean;
  isUnityWire: boolean;
  signAtTarget?: '+' | '-';
} {
  try {
    const expr = parseExpr(edge.gain);
    const rawTrimmed = edge.gain.trim();

    if (viewMode === 'block') {
      // Pure unity wire when gain === 1 and not a self-loop and not the only edge in a 2-node graph
      if (ratIsOne(expr) && edge.source !== edge.target && !isSoleEdge) {
        return {
          displayLatex: '1',
          validGain: true,
          isUnityWire: true,
          signAtTarget: targetIsSumming ? '+' : undefined
        };
      }

      if (targetIsSumming) {
        // Check if every numerator term is negative (e.g. -H1, -1, -a, -(s+1))
        let allNeg = expr.num.size > 0;
        for (const c of expr.num.values()) {
          if (c >= 0n) {
            allNeg = false;
            break;
          }
        }
        if (allNeg) {
          const absExpr = ratNeg(expr);
          const unityNeg = ratIsOne(absExpr) && edge.source !== edge.target && !isSoleEdge;
          return {
            displayLatex: ratToLatex(absExpr),
            validGain: true,
            isUnityWire: unityNeg,
            signAtTarget: '-'
          };
        }
        return {
          displayLatex: ratToLatex(expr),
          validGain: true,
          isUnityWire: false,
          signAtTarget: '+'
        };
      }

      if (rawTrimmed === '1' && edge.source !== edge.target && !isSoleEdge) {
        return { displayLatex: '1', validGain: true, isUnityWire: true };
      }
    }

    return {
      displayLatex: ratToLatex(expr),
      validGain: true,
      isUnityWire: false,
      signAtTarget: viewMode === 'block' && targetIsSumming ? '+' : undefined
    };
  } catch {
    const safe = edge.gain.replace(/[{}]/g, '') || '?';
    return {
      displayLatex: `\\text{${safe}}`,
      validGain: false,
      isUnityWire: false,
      signAtTarget: viewMode === 'block' && targetIsSumming ? '+' : undefined
    };
  }
}

function estimateLabelBox(gain: string, isUnityWire: boolean, viewMode: DiagramViewMode): { w: number; h: number } {
  if (isUnityWire) return { w: 0, h: 0 };
  const len = Math.max(1, gain.trim().length);
  if (viewMode === 'block') {
    return { w: Math.max(50, Math.min(138, 28 + len * 7.5)), h: 34 };
  }
  return { w: Math.max(38, Math.min(118, 22 + len * 6.8)), h: 25 };
}

/**
 * Selects an obstacle-free curveOffset for an edge unless manualCurve is set.
 */
function computeSmartCurveOffset(
  edge: SFGEdge,
  source: SFGNode,
  target: SFGNode,
  allNodes: SFGNode[],
  allEdges: SFGEdge[],
  alreadyRoutedMidpoints: Point[],
  viewMode: DiagramViewMode
): number {
  if (edge.manualCurve && edge.curveOffset !== undefined) {
    return edge.curveOffset;
  }

  // Self-loops: stack cleanly above the node
  if (source.id === target.id) {
    const selfPeers = allEdges.filter((e) => e.source === source.id && e.target === target.id);
    const idx = selfPeers.findIndex((e) => e.id === edge.id);
    if (idx <= 0) return 0;
    return idx % 2 === 1 ? Math.ceil(idx / 2) * 44 : -Math.ceil(idx / 2) * 44;
  }

  const sameDir = allEdges.filter((e) => e.source === source.id && e.target === target.id);
  const revDir = allEdges.filter((e) => e.source === target.id && e.target === source.id);

  // Multiple parallel edges with identical endpoints
  if (sameDir.length > 1) {
    const idx = sameDir.findIndex((e) => e.id === edge.id);
    if (revDir.length > 0) {
      return 52 + idx * 54;
    }
    const center = (sameDir.length - 1) / 2;
    return Math.round((idx - center) * 68);
  }

  // Direct antiparallel pair (e.g. G3 & G4 in Bridge Network)
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const midX = (source.x + target.x) / 2;
  const midY = (source.y + target.y) / 2;

  const obstacles = allNodes.filter((n) => n.id !== source.id && n.id !== target.id);

  // Collect envelope candidates so long spanning edges always have a candidate outside all obstacles
  const candidateSet = new Set<number>();
  if (revDir.length > 0) {
    for (const c of [48, -48, 92, -92, 145, -145, 210, -210]) candidateSet.add(c);
  } else {
    for (const c of [0, -72, 72, -128, 128, -185, 185, -250, 250, -320, 320]) candidateSet.add(c);
  }

  // Add exact obstacle-envelope clearance candidates
  let minDw = Infinity;
  let maxDw = -Infinity;
  let hasMidObstacle = false;
  for (const w of obstacles) {
    const proj = (w.x - source.x) * ux + (w.y - source.y) * uy;
    if (proj >= -40 && proj <= dist + 40) {
      hasMidObstacle = true;
      const dw = (w.x - midX) * nx + (w.y - midY) * ny;
      minDw = Math.min(minDw, dw);
      maxDw = Math.max(maxDw, dw);
    }
  }
  if (hasMidObstacle) {
    const pad = viewMode === 'block' ? 115 : 95;
    candidateSet.add(Math.round(2 * (maxDw + pad)));
    candidateSet.add(Math.round(2 * (minDw - pad)));
    candidateSet.add(Math.round(2 * (maxDw + pad + 48)));
    candidateSet.add(Math.round(2 * (minDw - pad - 48)));
  }

  const clearance = viewMode === 'block' ? 80 : 76;
  const isFeedback = target.x < source.x - 10;
  const isFeedforwardSkip = target.x > source.x + 10 && hasMidObstacle;
  const straddlesBothSides = hasMidObstacle && minDw < -30 && maxDw > 30;

  let bestOffset = revDir.length > 0 ? 48 : 0;
  let bestScore = Infinity;

  for (const cand of candidateSet) {
    const ctrlX = midX + nx * cand;
    const ctrlY = midY + ny * cand;
    const curveMid = evalQuadraticBezier(source, { x: ctrlX, y: ctrlY }, target, 0.5);

    let penalty = 0;

    // 1. Heavy obstacle clearance penalty across 9 interior samples
    for (let s = 1; s <= 9; s++) {
      const t = s / 10;
      const pt = evalQuadraticBezier(source, { x: ctrlX, y: ctrlY }, target, t);
      for (const w of obstacles) {
        const d = Math.hypot(pt.x - w.x, pt.y - w.y);
        if (d < clearance) {
          penalty += (clearance - d) * 120 + 25000;
        }
      }
    }

    // 1b. If obstacles sit on both sides of the chord (e.g. Bridge Network X2/X3),
    // avoid slicing through the interior web of cross-edges between them.
    if (straddlesBothSides) {
      const midDw = (curveMid.x - midX) * nx + (curveMid.y - midY) * ny;
      if (midDw > minDw - 70 && midDw < maxDw + 70) {
        penalty += 6000;
      }
    }

    // 2. Crowding penalty near already-routed edge midpoints
    for (const otherMid of alreadyRoutedMidpoints) {
      const dMid = Math.hypot(curveMid.x - otherMid.x, curveMid.y - otherMid.y);
      if (dMid < 64) {
        penalty += (64 - dMid) * 35 + 900;
      }
    }

    // 3. Mild preference against straight 0 when there's an antiparallel peer
    if (revDir.length > 0 && Math.abs(cand) < 28) {
      penalty += 8000;
    }

    // 4. Textbook directional conventions:
    //    - Feedback (right -> left) gently prefers arching below the spine (higher y)
    //    - Feedforward skip (left -> right skipping nodes) gently prefers arching above (lower y)
    if (isFeedback && curveMid.y < midY) {
      penalty += 180;
    }
    if (isFeedforwardSkip && curveMid.y > midY) {
      penalty += 180;
    }

    // 5. Prefer tightest graceful curve once clear of obstacles
    penalty += Math.abs(cand) * 0.45;

    if (penalty < bestScore) {
      bestScore = penalty;
      bestOffset = cand;
    }
  }

  return bestOffset;
}

/**
 * Resolves residual overlaps between edge labels/blocks and nodes via bounded spring separation.
 */
function resolveLabelCollisions(
  items: RoutedEdge[],
  nodes: SFGNode[]
): void {
  const active = items.filter((it) => !it.isUnityWire && it.boxWidth > 0);
  if (active.length === 0) return;

  const pad = 10;
  const nodeClear = NODE_RADIUS + 20;

  for (let pass = 0; pass < 10; pass++) {
    // Label vs Label AABB separation
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        const dx = b.anchorPos.x - a.anchorPos.x;
        const dy = b.anchorPos.y - a.anchorPos.y;
        const overlapX = (a.boxWidth + b.boxWidth) / 2 + pad - Math.abs(dx);
        const overlapY = (a.boxHeight + b.boxHeight) / 2 + pad - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          if (overlapY <= overlapX) {
            const sign = dy >= 0 ? 1 : -1;
            const shift = overlapY * 0.55;
            a.anchorPos.y -= sign * shift;
            b.anchorPos.y += sign * shift;
          } else {
            const sign = dx >= 0 ? 1 : -1;
            const shift = overlapX * 0.55;
            a.anchorPos.x -= sign * shift;
            b.anchorPos.x += sign * shift;
          }
        }
      }
    }

    // Label vs Node circle separation
    for (const a of active) {
      for (const n of nodes) {
        const dx = a.anchorPos.x - n.x;
        const dy = a.anchorPos.y - n.y;
        const rx = a.boxWidth / 2 + nodeClear;
        const ry = a.boxHeight / 2 + nodeClear;
        if (Math.abs(dx) < rx && Math.abs(dy) < ry) {
          const pushX = rx - Math.abs(dx);
          const pushY = ry - Math.abs(dy);
          if (pushY <= pushX) {
            a.anchorPos.y += (dy >= 0 ? 1 : -1) * pushY * 0.65;
          } else {
            a.anchorPos.x += (dx >= 0 ? 1 : -1) * pushX * 0.65;
          }
        }
      }
    }
  }
}

export function routeGraphEdges(graph: SFGGraph, viewMode: DiagramViewMode): {
  routedEdges: RoutedEdge[];
  nodeTopology: Map<string, NodeTopologyInfo>;
} {
  const nodeMap = new Map<string, SFGNode>();
  for (const n of graph.nodes) nodeMap.set(n.id, n);

  const nodeTopology = analyzeNodeTopology(graph);
  const routedEdges: RoutedEdge[] = [];
  const routedMidpoints: Point[] = [];
  const isSoleEdge = graph.edges.length === 1;

  // Route direct/short edges first, then long-span feedback/feedforward edges so arcs avoid inner labels
  const ordered = [...graph.edges].sort((a, b) => {
    const sa = nodeMap.get(a.source);
    const ta = nodeMap.get(a.target);
    const sb = nodeMap.get(b.source);
    const tb = nodeMap.get(b.target);
    const da = sa && ta ? Math.hypot(ta.x - sa.x, ta.y - sa.y) : 0;
    const db = sb && tb ? Math.hypot(tb.x - sb.x, tb.y - sb.y) : 0;
    return da - db;
  });

  const byId = new Map<string, RoutedEdge>();

  for (const edge of ordered) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;

    const effectiveCurve = computeSmartCurveOffset(
      edge,
      src,
      tgt,
      graph.nodes,
      graph.edges,
      routedMidpoints,
      viewMode
    );

    const srcRadius =
      viewMode === 'sfg'
        ? NODE_RADIUS
        : (() => {
            const bv = nodeTopology.get(src.id)?.blockVisual ?? 'junction';
            if (bv === 'summing') return 16;
            if (bv === 'input' || bv === 'output') return 22;
            return 6;
          })();
    const tgtRadius = getTargetNodeRadius(tgt, nodeTopology, viewMode);

    const geom = computeEdgeGeometry(src, tgt, effectiveCurve, srcRadius, tgtRadius);
    const tgtInfo = nodeTopology.get(tgt.id);
    const targetIsSumming = tgtInfo?.blockVisual === 'summing';

    const gainInfo = analyzeEdgeGainDisplay(edge, targetIsSumming, viewMode, isSoleEdge);
    const box = estimateLabelBox(edge.gain, gainInfo.isUnityWire, viewMode);

    const anchorPos: Point =
      viewMode === 'block'
        ? { x: geom.arrowPoint.x, y: geom.arrowPoint.y }
        : { x: geom.labelPoint.x, y: geom.labelPoint.y };

    // Compute arrowhead & polarity badge placement
    let arrowPoint = geom.arrowPoint;
    let arrowAngleDeg = geom.arrowAngleDeg;
    let signPos: Point | undefined;

    if (viewMode === 'block' && !geom.isSelfLoop) {
      // Put directional arrowhead near target node entrance (t = 0.88 or 12px before target)
      const nearPt = evalQuadraticBezier(geom.startPoint, geom.controlPoint, geom.endPoint, 0.86);
      const tx = geom.endPoint.x - nearPt.x;
      const ty = geom.endPoint.y - nearPt.y;
      const angle = (Math.atan2(ty, tx) * 180) / Math.PI;
      const len = Math.hypot(tx, ty) || 1;
      const back = 10;
      arrowPoint = {
        x: geom.endPoint.x - (tx / len) * back,
        y: geom.endPoint.y - (ty / len) * back
      };
      arrowAngleDeg = angle;

      if (gainInfo.signAtTarget) {
        // Place + / - slightly outside the summing circle, offset perpendicular to wire
        const pnx = -ty / len;
        const pny = tx / len;
        signPos = {
          x: geom.endPoint.x - (tx / len) * 18 + pnx * 12,
          y: geom.endPoint.y - (ty / len) * 18 + pny * 12
        };
      }
    }

    routedMidpoints.push({ x: geom.arrowPoint.x, y: geom.arrowPoint.y });

    byId.set(edge.id, {
      edge,
      effectiveCurve,
      geom,
      anchorPos,
      boxWidth: box.w,
      boxHeight: box.h,
      isUnityWire: gainInfo.isUnityWire,
      signAtTarget: gainInfo.signAtTarget,
      signPos,
      displayLatex: gainInfo.displayLatex,
      validGain: gainInfo.validGain,
      arrowPoint,
      arrowAngleDeg
    });
  }

  // Restore original edge order
  for (const edge of graph.edges) {
    const r = byId.get(edge.id);
    if (r) routedEdges.push(r);
  }

  resolveLabelCollisions(routedEdges, graph.nodes);

  return { routedEdges, nodeTopology };
}
