import { parseExpr, ratIsOne, ratNeg, ratToLatex } from '../engine/cas';
import type { DiagramViewMode, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import {
  type EdgeGeometry,
  NODE_RADIUS,
  type Point,
  computeEdgeGeometry,
  evalQuadraticBezier,
  polylineToSvgPath,
  samplePolyline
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
  anchorPos: Point;
  boxWidth: number;
  boxHeight: number;
  hasFraction: boolean;
  isUnityWire: boolean;
  signAtTarget?: '+' | '-';
  signPos?: Point;
  displayLatex: string;
  validGain: boolean;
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
      info.blockVisual = n.nodeKind === 'summing' || info.inDeg >= 1 ? 'summing' : 'input';
    } else if (n.role === 'output') {
      info.blockVisual = 'output';
    } else if (n.nodeKind === 'summing') {
      info.blockVisual = 'summing';
    } else if (n.nodeKind === 'takeoff') {
      info.blockVisual = 'pickoff';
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

function getBlockPortRadii(
  node: SFGNode,
  topo: Map<string, NodeTopologyInfo>,
  componentScale = 1
): { rx: number; ry: number } {
  const bv = topo.get(node.id)?.blockVisual ?? 'junction';
  if (bv === 'input' || bv === 'output') return { rx: 23 * componentScale, ry: 17 * componentScale };
  if (bv === 'summing') return { rx: 16 * componentScale, ry: 16 * componentScale };
  return { rx: 6.5 * componentScale, ry: 6.5 * componentScale };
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
      if (ratIsOne(expr) && edge.source !== edge.target && !isSoleEdge) {
        return {
          displayLatex: '1',
          validGain: true,
          isUnityWire: true,
          signAtTarget: targetIsSumming ? '+' : undefined
        };
      }

      if (targetIsSumming) {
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

function estimateLabelBox(
  gain: string,
  displayLatex: string,
  isUnityWire: boolean,
  viewMode: DiagramViewMode,
  componentScale = 1
): { w: number; h: number; hasFraction: boolean } {
  const hasFraction = displayLatex.includes('\\frac');
  if (isUnityWire) return { w: 0, h: 0, hasFraction };
  const cleanLen = Math.max(1, gain.trim().length);
  if (viewMode === 'block') {
    return {
      w: Math.max(60, Math.min(185, 34 + cleanLen * 8.4)) * componentScale,
      h: (hasFraction ? 58 : 42) * componentScale,
      hasFraction
    };
  }
  return {
    w: Math.max(42, Math.min(155, 26 + cleanLen * 7.2)) * componentScale,
    h: (hasFraction ? 48 : 30) * componentScale,
    hasFraction
  };
}

// =========================================================================
// 1. SQUARE ORTHOGONAL ROUTING (Block Diagram Mode)
// =========================================================================

interface PlacedBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

interface PlacedSegment {
  a: Point;
  b: Point;
}

type CardinalFace = 'top' | 'bottom' | 'left' | 'right';

function boxesOverlap(a: PlacedBox, b: PlacedBox, pad = 12): boolean {
  return (
    Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + pad &&
    Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + pad
  );
}

/**
 * Checks whether two orthogonal segments overlap collinearly within `tol` px.
 */
export function segmentsCollinearOverlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  tol = 7
): boolean {
  const aHoriz = Math.abs(a1.y - a2.y) < 0.5;
  const bHoriz = Math.abs(b1.y - b2.y) < 0.5;
  const aVert = Math.abs(a1.x - a2.x) < 0.5;
  const bVert = Math.abs(b1.x - b2.x) < 0.5;

  if (aHoriz && bHoriz && Math.abs(a1.y - b1.y) < tol) {
    const aMin = Math.min(a1.x, a2.x);
    const aMax = Math.max(a1.x, a2.x);
    const bMin = Math.min(b1.x, b2.x);
    const bMax = Math.max(b1.x, b2.x);
    return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 4;
  }

  if (aVert && bVert && Math.abs(a1.x - b1.x) < tol) {
    const aMin = Math.min(a1.y, a2.y);
    const aMax = Math.max(a1.y, a2.y);
    const bMin = Math.min(b1.y, b2.y);
    const bMax = Math.max(b1.y, b2.y);
    return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 4;
  }

  return false;
}

function polylineCollinearPenalty(pts: Point[], placedSegments: PlacedSegment[]): number {
  let penalty = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a1 = pts[i];
    const a2 = pts[i + 1];
    if (Math.hypot(a2.x - a1.x, a2.y - a1.y) < 1) continue;
    for (const seg of placedSegments) {
      if (segmentsCollinearOverlap(a1, a2, seg.a, seg.b, 8)) {
        penalty += 18000;
      }
    }
  }
  return penalty;
}

/**
 * Computes a unique port offset on a node's face so multiple wires entering/exiting
 * the same face sit cleanly side-by-side without overlapping stems.
 */
function allocateFaceOffset(
  usedFaceSlots: Map<string, Set<number>>,
  nodeId: string,
  face: CardinalFace,
  topo: Map<string, NodeTopologyInfo>,
  preferredSide: -1 | 0 | 1 = 0
): number {
  const bv = topo.get(nodeId)?.blockVisual ?? 'junction';
  if (bv === 'pickoff' || bv === 'junction') return 0;

  const key = `${nodeId}:${face}`;
  let used = usedFaceSlots.get(key);
  if (!used) {
    used = new Set<number>();
    usedFaceSlots.set(key, used);
  }

  const candidates =
    preferredSide === 0
      ? [0, -9, 9, -16, 16]
      : [preferredSide * 9, -preferredSide * 9, 0, preferredSide * 16, -preferredSide * 16];

  for (const c of candidates) {
    if (!used.has(c)) {
      used.add(c);
      return c;
    }
  }
  const extra = (used.size + 1) * 7 * (preferredSide || 1);
  used.add(extra);
  return extra;
}

function routeOrthogonalBlockEdge(
  edge: SFGEdge,
  source: SFGNode,
  target: SFGNode,
  allNodes: SFGNode[],
  allEdges: SFGEdge[],
  topo: Map<string, NodeTopologyInfo>,
  placedBoxes: PlacedBox[],
  placedSegments: PlacedSegment[],
  usedFaceSlots: Map<string, Set<number>>,
  box: { w: number; h: number },
  prevOffset: number | undefined,
  signAtTarget?: '+' | '-',
  componentScale = 1
): {
  effectiveCurve: number;
  geom: EdgeGeometry;
  anchorPos: Point;
  arrowPoint: Point;
  arrowAngleDeg: number;
  signPos?: Point;
} {
  const srcR = getBlockPortRadii(source, topo, componentScale);
  const tgtR = getBlockPortRadii(target, topo, componentScale);
  const obstacles = allNodes.filter((n) => n.id !== source.id && n.id !== target.id);

  // Case 1: Self-loop (square 4-corner path above node)
  if (source.id === target.id) {
    const selfPeers = allEdges.filter((e) => e.source === source.id && e.target === target.id);
    const idx = Math.max(0, selfPeers.findIndex((e) => e.id === edge.id));
    const tilt = edge.manualCurve && edge.curveOffset !== undefined ? edge.curveOffset : 0;
    const laneY = source.y - (88 + idx * 54);
    const halfSpan = Math.max(30, box.w * 0.45);
    const exitX = source.x + Math.min(srcR.rx, 10);
    const entryX = source.x - Math.min(tgtR.rx, 10);
    const topRightX = source.x + halfSpan + tilt;
    const topLeftX = source.x - halfSpan + tilt;
    const stepY = source.y - srcR.ry - 14;

    const p0: Point = { x: exitX, y: source.y - srcR.ry };
    const p3: Point = { x: entryX, y: source.y - tgtR.ry };
    const usePts: Point[] =
      Math.abs(topRightX - exitX) < 1 && Math.abs(topLeftX - entryX) < 1
        ? [p0, { x: exitX, y: laneY }, { x: entryX, y: laneY }, p3]
        : [
            p0,
            { x: exitX, y: stepY },
            { x: topRightX, y: stepY },
            { x: topRightX, y: laneY },
            { x: topLeftX, y: laneY },
            { x: topLeftX, y: stepY },
            { x: entryX, y: stepY },
            p3
          ];
    const anchorPos: Point = { x: (topLeftX + topRightX) / 2, y: laneY };
    const arrowPoint: Point = { x: p3.x, y: p3.y - 7 };
    const geom: EdgeGeometry = {
      isSelfLoop: true,
      pathD: polylineToSvgPath(usePts),
      startPoint: usePts[0],
      endPoint: p3,
      labelPoint: anchorPos,
      arrowPoint,
      arrowAngleDeg: 90,
      controlPoint: anchorPos,
      polyline: usePts
    };
    return {
      effectiveCurve: tilt,
      geom,
      anchorPos,
      arrowPoint,
      arrowAngleDeg: 90,
      signPos: signAtTarget ? { x: p3.x - 14, y: p3.y - 14 } : undefined
    };
  }

  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const sameDir = allEdges.filter((e) => e.source === source.id && e.target === target.id);
  const revDir = allEdges.filter((e) => e.source === target.id && e.target === source.id);

  // Case 2: Nearly Horizontal endpoints (|dy| < 28)
  if (Math.abs(dy) < 28) {
    const avgY = (source.y + target.y) / 2;
    const midX = (source.x + target.x) / 2;
    const dirX = dx >= 0 ? 1 : -1;
    const isForward = dx > 0;

    const minX = Math.min(source.x, target.x);
    const maxX = Math.max(source.x, target.x);
    const midObstacles = obstacles.filter((w) => w.x > minX + 10 && w.x < maxX - 10);
    const chordHasObstacle = midObstacles.some((w) => Math.abs(w.y - avgY) < 58);

    const sameDirIdx = sameDir.findIndex((e) => e.id === edge.id);
    const canBeStraight =
      !edge.manualCurve && isForward && sameDirIdx === 0 && !chordHasObstacle;

    if (canBeStraight) {
      const p0: Point = { x: source.x + dirX * srcR.rx, y: source.y };
      const p1: Point = { x: target.x - dirX * tgtR.rx, y: target.y };
      const pts =
        Math.abs(source.y - target.y) <= 2
          ? [p0, { x: p1.x, y: source.y }]
          : [p0, { x: midX, y: source.y }, { x: midX, y: target.y }, p1];
      const anchorPos: Point = { x: midX, y: source.y };
      const arrowPoint: Point = { x: p1.x - dirX * 7, y: p1.y };
      const geom: EdgeGeometry = {
        isSelfLoop: false,
        pathD: polylineToSvgPath(pts),
        startPoint: p0,
        endPoint: p1,
        labelPoint: anchorPos,
        arrowPoint,
        arrowAngleDeg: dirX > 0 ? 0 : 180,
        controlPoint: anchorPos,
        polyline: pts
      };
      return {
        effectiveCurve: 0,
        geom,
        anchorPos,
        arrowPoint,
        arrowAngleDeg: dirX > 0 ? 0 : 180,
        signPos: signAtTarget ? { x: p1.x - dirX * 14, y: p1.y - 13 } : undefined
      };
    }

    const candidateSet = new Set<number>();
    if (edge.manualCurve && edge.curveOffset !== undefined) {
      candidateSet.add(edge.curveOffset);
    } else {
      if (prevOffset !== undefined) candidateSet.add(prevOffset);
      for (const c of [0, 88, -88, 146, -146, 206, -206, 270, -270, 340, -340]) {
        if (c === 0 && (chordHasObstacle || !isForward || sameDirIdx > 0)) continue;
        candidateSet.add(c);
      }
      if (midObstacles.length > 0) {
        const minObsY = Math.min(...midObstacles.map((w) => w.y));
        const maxObsY = Math.max(...midObstacles.map((w) => w.y));
        candidateSet.add(Math.round(maxObsY - avgY + 110));
        candidateSet.add(Math.round(minObsY - avgY - 110));
        candidateSet.add(Math.round(maxObsY - avgY + 165));
        candidateSet.add(Math.round(minObsY - avgY - 165));
      }
    }

    const minObsY = midObstacles.length > 0 ? Math.min(...midObstacles.map((w) => w.y)) : avgY;
    const maxObsY = midObstacles.length > 0 ? Math.max(...midObstacles.map((w) => w.y)) : avgY;
    const straddlesBoth = midObstacles.length > 0 && minObsY < avgY - 30 && maxObsY > avgY + 30;

    // Peek at likely face slots so scoring also checks real vertical stem clearance
    const srcFace: CardinalFace = 'bottom';
    const tgtFace: CardinalFace = 'bottom';

    let bestOffset = Array.from(candidateSet)[0] ?? 96;
    let bestScore = Infinity;

    for (const off of candidateSet) {
      const laneY = avgY + off;
      const exitSign = off >= 0 ? 1 : -1;
      const sxTest = source.x + (exitSign > 0 ? -dirX * 4 : 0);
      const txTest = target.x + (exitSign > 0 ? dirX * 4 : 0);
      const pts =
        Math.abs(off) < 8
          ? [
              { x: source.x + dirX * srcR.rx, y: avgY },
              { x: target.x - dirX * tgtR.rx, y: avgY }
            ]
          : [
              { x: sxTest, y: source.y + exitSign * srcR.ry },
              { x: sxTest, y: laneY },
              { x: txTest, y: laneY },
              { x: txTest, y: target.y + exitSign * tgtR.ry }
            ];

      let penalty = 0;
      for (const pt of samplePolyline(pts, 6)) {
        for (const w of obstacles) {
          const d = Math.hypot(pt.x - w.x, pt.y - w.y);
          if (d < 74) penalty += (74 - d) * 140 + 25000;
        }
      }

      if (straddlesBoth && laneY > minObsY - 68 && laneY < maxObsY + 68) {
        penalty += 9000;
      }

      penalty += polylineCollinearPenalty(pts, placedSegments);

      if (box.w > 0) {
        const candBox: PlacedBox = { cx: midX, cy: laneY, w: box.w, h: box.h };
        for (const pb of placedBoxes) {
          if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
        }
      }

      if (!isForward && off < 0) penalty += 220;
      if (isForward && midObstacles.length > 0 && off > 0) penalty += 220;

      // Hysteresis continuity bonus while dragging
      if (prevOffset !== undefined && Math.sign(off) === Math.sign(prevOffset)) {
        penalty -= Math.max(0, 700 - Math.abs(off - prevOffset) * 8);
      }

      penalty += Math.abs(off) * 0.45;
      if (penalty < bestScore) {
        bestScore = penalty;
        bestOffset = off;
      }
    }

    const laneY = avgY + bestOffset;
    const exitSign = bestOffset >= 0 ? 1 : -1;
    const finalSrcFace: CardinalFace = exitSign > 0 ? 'bottom' : 'top';
    const finalTgtFace: CardinalFace = exitSign > 0 ? 'bottom' : 'top';
    const sPortOff =
      Math.abs(bestOffset) < 8
        ? 0
        : allocateFaceOffset(usedFaceSlots, source.id, finalSrcFace, topo, dirX > 0 ? 1 : -1);
    const tPortOff =
      Math.abs(bestOffset) < 8
        ? 0
        : allocateFaceOffset(usedFaceSlots, target.id, finalTgtFace, topo, dirX > 0 ? -1 : 1);
    void srcFace;
    void tgtFace;

    const sxPort = source.x + sPortOff;
    const txPort = target.x + tPortOff;

    const pts: Point[] =
      Math.abs(bestOffset) < 8
        ? [
            { x: source.x + dirX * srcR.rx, y: avgY },
            { x: target.x - dirX * tgtR.rx, y: avgY }
          ]
        : [
            { x: sxPort, y: source.y + exitSign * srcR.ry },
            { x: sxPort, y: laneY },
            { x: txPort, y: laneY },
            { x: txPort, y: target.y + exitSign * tgtR.ry }
          ];

    const endPt = pts[pts.length - 1];
    const isVertEntry = pts.length >= 4;
    const arrowAngleDeg = isVertEntry ? (exitSign > 0 ? -90 : 90) : dirX > 0 ? 0 : 180;
    const arrowPoint: Point = isVertEntry
      ? { x: endPt.x, y: endPt.y + exitSign * 7 }
      : { x: endPt.x - dirX * 7, y: endPt.y };
    const anchorPos: Point = { x: (sxPort + txPort) / 2, y: laneY };

    const geom: EdgeGeometry = {
      isSelfLoop: false,
      pathD: polylineToSvgPath(pts),
      startPoint: pts[0],
      endPoint: endPt,
      labelPoint: anchorPos,
      arrowPoint,
      arrowAngleDeg,
      controlPoint: anchorPos,
      polyline: pts
    };

    return {
      effectiveCurve: bestOffset,
      geom,
      anchorPos,
      arrowPoint,
      arrowAngleDeg,
      signPos: signAtTarget
        ? isVertEntry
          ? {
              x: endPt.x + (tPortOff < 0 ? -15 : tPortOff > 0 ? 15 : dirX > 0 ? -15 : 15),
              y: endPt.y + exitSign * 14
            }
          : { x: endPt.x - dirX * 14, y: endPt.y - 13 }
        : undefined
    };
  }

  // Case 3: Nearly Vertical endpoints (|dx| < 28, e.g. G3 & G4 in Bridge Network)
  // Route via facing top/bottom ports inside the vertical gap so left/right ports stay free!
  if (Math.abs(dx) < 28) {
    const avgX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const dirY = dy >= 0 ? 1 : -1;

    const canBeStraight = !edge.manualCurve && sameDir.length === 1 && revDir.length === 0;
    if (canBeStraight) {
      const p0: Point = { x: source.x, y: source.y + dirY * srcR.ry };
      const p1: Point = { x: target.x, y: target.y - dirY * tgtR.ry };
      const pts =
        Math.abs(source.x - target.x) <= 2
          ? [p0, { x: source.x, y: p1.y }]
          : [p0, { x: source.x, y: midY }, { x: target.x, y: midY }, p1];
      const anchorPos: Point = { x: avgX, y: midY };
      const arrowPoint: Point = { x: p1.x, y: p1.y - dirY * 7 };
      const arrowAngleDeg = dirY > 0 ? 90 : -90;
      const geom: EdgeGeometry = {
        isSelfLoop: false,
        pathD: polylineToSvgPath(pts),
        startPoint: p0,
        endPoint: p1,
        labelPoint: anchorPos,
        arrowPoint,
        arrowAngleDeg,
        controlPoint: anchorPos,
        polyline: pts
      };
      return {
        effectiveCurve: 0,
        geom,
        anchorPos,
        arrowPoint,
        arrowAngleDeg,
        signPos: signAtTarget ? { x: p1.x - 14, y: p1.y - dirY * 14 } : undefined
      };
    }

    // Use facing vertical corridor (exiting source's facing face, stepping out to laneX, returning to target's facing face)
    const candidates =
      edge.manualCurve && edge.curveOffset !== undefined
        ? [edge.curveOffset]
        : [
            ...(prevOffset !== undefined ? [prevOffset] : []),
            -58,
            58,
            -98,
            98,
            -148,
            148
          ];

    const stubY = 20;
    const srcOutY = source.y + dirY * srcR.ry;
    const tgtInY = target.y - dirY * tgtR.ry;
    const yJog1 = srcOutY + dirY * stubY;
    const yJog2 = tgtInY - dirY * stubY;

    let bestOff = dirY > 0 ? -58 : 58;
    let bestScore = Infinity;

    for (const off of candidates) {
      const laneX = avgX + off;
      const portShift = off >= 0 ? 9 : -9;
      const sxPort = source.x + portShift;
      const txPort = target.x + portShift;
      const pts: Point[] = [
        { x: sxPort, y: srcOutY },
        { x: sxPort, y: yJog1 },
        { x: laneX, y: yJog1 },
        { x: laneX, y: yJog2 },
        { x: txPort, y: yJog2 },
        { x: txPort, y: tgtInY }
      ];

      let penalty = 0;
      for (const pt of samplePolyline(pts, 4)) {
        for (const w of obstacles) {
          const d = Math.hypot(pt.x - w.x, pt.y - w.y);
          if (d < 66) penalty += (66 - d) * 120 + 20000;
        }
      }
      penalty += polylineCollinearPenalty(pts, placedSegments);

      if (box.w > 0) {
        const candBox: PlacedBox = { cx: laneX, cy: midY, w: box.w, h: box.h };
        for (const pb of placedBoxes) {
          if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
        }
      }
      // Downward prefers left (-), upward prefers right (+)
      if (dirY > 0 && off > 0) penalty += 180;
      if (dirY < 0 && off < 0) penalty += 180;
      if (prevOffset !== undefined && Math.sign(off) === Math.sign(prevOffset)) {
        penalty -= 500;
      }
      penalty += Math.abs(off) * 0.4;

      if (penalty < bestScore) {
        bestScore = penalty;
        bestOff = off;
      }
    }

    const laneX = avgX + bestOff;
    const prefSide: -1 | 1 = bestOff >= 0 ? 1 : -1;
    const sFace: CardinalFace = dirY > 0 ? 'bottom' : 'top';
    const tFace: CardinalFace = dirY > 0 ? 'top' : 'bottom';
    const sPortOff = allocateFaceOffset(usedFaceSlots, source.id, sFace, topo, prefSide);
    const tPortOff = allocateFaceOffset(usedFaceSlots, target.id, tFace, topo, prefSide);
    const sxPort = source.x + sPortOff;
    const txPort = target.x + tPortOff;

    const pts: Point[] = [
      { x: sxPort, y: srcOutY },
      { x: sxPort, y: yJog1 },
      { x: laneX, y: yJog1 },
      { x: laneX, y: yJog2 },
      { x: txPort, y: yJog2 },
      { x: txPort, y: tgtInY }
    ];
    const endPt = pts[pts.length - 1];
    const arrowAngleDeg = dirY > 0 ? 90 : -90;
    const arrowPoint: Point = { x: endPt.x, y: endPt.y - dirY * 7 };
    const anchorPos: Point = { x: laneX, y: midY };

    const geom: EdgeGeometry = {
      isSelfLoop: false,
      pathD: polylineToSvgPath(pts),
      startPoint: pts[0],
      endPoint: endPt,
      labelPoint: anchorPos,
      arrowPoint,
      arrowAngleDeg,
      controlPoint: anchorPos,
      polyline: pts
    };

    return {
      effectiveCurve: bestOff,
      geom,
      anchorPos,
      arrowPoint,
      arrowAngleDeg,
      signPos: signAtTarget
        ? { x: endPt.x + (tPortOff >= 0 ? 14 : -14), y: endPt.y - dirY * 14 }
        : undefined
    };
  }

  // Case 4: Diagonal endpoints (2-segment square L-shape: V->H or H->V)
  const signX = dx >= 0 ? 1 : -1;
  const signY = dy >= 0 ? 1 : -1;
  const midX = (source.x + target.x) / 2;

  const buildVH = (sOff: number, tOff: number) => {
    const p0: Point = { x: source.x + sOff, y: source.y + signY * srcR.ry };
    const p1: Point = { x: source.x + sOff, y: target.y + tOff };
    const p2: Point = { x: target.x - signX * tgtR.rx, y: target.y + tOff };
    return {
      kind: 'vh' as const,
      pts: [p0, p1, p2],
      anchor: { x: midX, y: target.y + tOff },
      arrow: { x: p2.x - signX * 7, y: p2.y },
      angle: signX > 0 ? 0 : 180,
      signP: { x: p2.x - signX * 14, y: p2.y + (tOff >= 0 ? 13 : -13) }
    };
  };

  const buildHV = (sOff: number, tOff: number) => {
    const p0: Point = { x: source.x + signX * srcR.rx, y: source.y + sOff };
    const p1: Point = { x: target.x + tOff, y: source.y + sOff };
    const p2: Point = { x: target.x + tOff, y: target.y - signY * tgtR.ry };
    return {
      kind: 'hv' as const,
      pts: [p0, p1, p2],
      anchor: { x: midX, y: source.y + sOff },
      arrow: { x: p2.x, y: p2.y - signY * 7 },
      angle: signY > 0 ? 90 : -90,
      signP: { x: p2.x + (tOff >= 0 ? 14 : -14), y: p2.y - signY * 14 }
    };
  };

  const vhPreview = buildVH(0, 0);
  const hvPreview = buildHV(0, 0);

  const scoreElbow = (
    opt: ReturnType<typeof buildVH> | ReturnType<typeof buildHV>,
    preferred: boolean
  ): number => {
    let penalty = preferred ? 0 : 240;
    for (const pt of samplePolyline(opt.pts, 5)) {
      for (const w of obstacles) {
        const d = Math.hypot(pt.x - w.x, pt.y - w.y);
        if (d < 64) penalty += (64 - d) * 120 + 20000;
      }
    }
    penalty += polylineCollinearPenalty(opt.pts, placedSegments);
    if (box.w > 0) {
      const candBox: PlacedBox = { cx: opt.anchor.x, cy: opt.anchor.y, w: box.w, h: box.h };
      for (const pb of placedBoxes) {
        if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
      }
    }
    if (prevOffset !== undefined) {
      const prevWasVH = prevOffset < 0;
      if ((opt.kind === 'vh') === prevWasVH) penalty -= 450;
    }
    return penalty;
  };

  const preferVH =
    edge.manualCurve && edge.curveOffset !== undefined
      ? edge.curveOffset < 0
      : source.linear !== false && target.linear === false;

  const useVH = scoreElbow(vhPreview, preferVH) <= scoreElbow(hvPreview, !preferVH);

  let chosen: ReturnType<typeof buildVH> | ReturnType<typeof buildHV>;
  if (useVH) {
    const sFace: CardinalFace = signY > 0 ? 'bottom' : 'top';
    const tFace: CardinalFace = signX > 0 ? 'left' : 'right';
    const sOff = allocateFaceOffset(usedFaceSlots, source.id, sFace, topo, signX > 0 ? 1 : -1);
    const tOff = allocateFaceOffset(usedFaceSlots, target.id, tFace, topo, 0);
    chosen = buildVH(sOff, tOff);
  } else {
    const sFace: CardinalFace = signX > 0 ? 'right' : 'left';
    const tFace: CardinalFace = signY > 0 ? 'top' : 'bottom';
    const sOff = allocateFaceOffset(usedFaceSlots, source.id, sFace, topo, 0);
    const tOff = allocateFaceOffset(usedFaceSlots, target.id, tFace, topo, signX > 0 ? -1 : 1);
    chosen = buildHV(sOff, tOff);
  }

  const geom: EdgeGeometry = {
    isSelfLoop: false,
    pathD: polylineToSvgPath(chosen.pts),
    startPoint: chosen.pts[0],
    endPoint: chosen.pts[chosen.pts.length - 1],
    labelPoint: chosen.anchor,
    arrowPoint: chosen.arrow,
    arrowAngleDeg: chosen.angle,
    controlPoint: chosen.anchor,
    polyline: chosen.pts
  };

  return {
    effectiveCurve: useVH ? -60 : 60,
    geom,
    anchorPos: chosen.anchor,
    arrowPoint: chosen.arrow,
    arrowAngleDeg: chosen.angle,
    signPos: signAtTarget ? chosen.signP : undefined
  };
}

// =========================================================================
// 2. CURVED BEZIER ROUTING (Signal Flow Graph / X Mode)
// =========================================================================

function computeSmartCurveOffsetSFG(
  edge: SFGEdge,
  source: SFGNode,
  target: SFGNode,
  allNodes: SFGNode[],
  allEdges: SFGEdge[],
  alreadyRoutedMidpoints: Point[],
  prevOffset: number | undefined
): number {
  if (edge.manualCurve && edge.curveOffset !== undefined) {
    return edge.curveOffset;
  }

  if (source.id === target.id) {
    const selfPeers = allEdges.filter((e) => e.source === source.id && e.target === target.id);
    const idx = selfPeers.findIndex((e) => e.id === edge.id);
    if (idx <= 0) return 0;
    return idx % 2 === 1 ? Math.ceil(idx / 2) * 44 : -Math.ceil(idx / 2) * 44;
  }

  const sameDir = allEdges.filter((e) => e.source === source.id && e.target === target.id);
  const revDir = allEdges.filter((e) => e.source === target.id && e.target === source.id);

  if (sameDir.length > 1) {
    const idx = sameDir.findIndex((e) => e.id === edge.id);
    if (revDir.length > 0) {
      return 52 + idx * 54;
    }
    const center = (sameDir.length - 1) / 2;
    return Math.round((idx - center) * 68);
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

  const obstacles = allNodes.filter((n) => n.id !== source.id && n.id !== target.id);

  // Check if any intermediate obstacle blocks the straight chord
  let chordBlocked = false;
  for (const w of obstacles) {
    const proj = (w.x - source.x) * ux + (w.y - source.y) * uy;
    if (proj > 10 && proj < dist - 10) {
      const perp = Math.abs((w.x - source.x) * nx + (w.y - source.y) * ny);
      if (perp < 54) {
        chordBlocked = true;
        break;
      }
    }
  }

  // Forward single branches with a clear chord stay straight (0), even when a reverse feedback edge exists
  const isForward = dx > 10;
  if (isForward && !chordBlocked) {
    return 0;
  }

  const candidateSet = new Set<number>();
  if (prevOffset !== undefined) candidateSet.add(prevOffset);
  if (revDir.length > 0) {
    for (const c of [56, -56, 84, -84, 128, -128, 185, -185]) candidateSet.add(c);
  } else {
    for (const c of [0, -72, 72, -128, 128, -185, 185, -250, 250, -320, 320]) candidateSet.add(c);
  }

  const isFeedback = target.x < source.x - 10;
  const isLocalVerticalPair = Math.abs(dx) < 36 && revDir.length > 0;
  const envelopeReach = isLocalVerticalPair ? 62 : Math.max(145, dist * 0.45);

  let minDw = Infinity;
  let maxDw = -Infinity;
  let hasMidObstacle = false;
  for (const w of obstacles) {
    const proj = (w.x - source.x) * ux + (w.y - source.y) * uy;
    if (proj >= -40 && proj <= dist + 40) {
      const dw = (w.x - midX) * nx + (w.y - midY) * ny;
      if (Math.abs(dw) <= envelopeReach) {
        hasMidObstacle = true;
        minDw = Math.min(minDw, dw);
        maxDw = Math.max(maxDw, dw);
      }
    }
  }
  if (hasMidObstacle) {
    const pad = 100;
    candidateSet.add(Math.round(2 * (maxDw + pad)));
    candidateSet.add(Math.round(2 * (minDw - pad)));
    candidateSet.add(Math.round(2 * (maxDw + pad + 48)));
    candidateSet.add(Math.round(2 * (minDw - pad - 48)));
  }

  const clearance = isLocalVerticalPair ? 52 : 76;
  const isFeedforwardSkip = target.x > source.x + 10 && hasMidObstacle;
  const straddlesBothSides = hasMidObstacle && minDw < -30 && maxDw > 30;

  let bestOffset = revDir.length > 0 ? 48 : 0;
  let bestScore = Infinity;

  for (const cand of candidateSet) {
    const ctrlX = midX + nx * cand;
    const ctrlY = midY + ny * cand;
    const curveMid = evalQuadraticBezier(source, { x: ctrlX, y: ctrlY }, target, 0.5);

    let penalty = 0;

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

    if (straddlesBothSides) {
      const midDw = (curveMid.x - midX) * nx + (curveMid.y - midY) * ny;
      if (midDw > minDw - 70 && midDw < maxDw + 70) {
        penalty += 6000;
      }
    }

    for (const otherMid of alreadyRoutedMidpoints) {
      const dMid = Math.hypot(curveMid.x - otherMid.x, curveMid.y - otherMid.y);
      if (dMid < 64) {
        penalty += (64 - dMid) * 35 + 900;
      }
    }

    if (revDir.length > 0 && Math.abs(cand) < 28) {
      penalty += 8000;
    }

    if (isFeedback && curveMid.y < midY) penalty += 180;
    if (isFeedforwardSkip && curveMid.y > midY) penalty += 180;

    if (prevOffset !== undefined && Math.sign(cand) === Math.sign(prevOffset)) {
      penalty -= Math.max(0, 700 - Math.abs(cand - prevOffset) * 8);
    }

    penalty += Math.abs(cand) * 0.45;

    if (penalty < bestScore) {
      bestScore = penalty;
      bestOffset = cand;
    }
  }

  return bestOffset;
}

// =========================================================================
// 3. SHARED COLLISION RESOLVER & ENTRYPOINT
// =========================================================================

function resolveLabelCollisions(
  items: RoutedEdge[],
  nodes: SFGNode[],
  componentScale = 1
): void {
  const active = items.filter((it) => !it.isUnityWire && it.boxWidth > 0);
  if (active.length === 0) return;

  const pad = 12 * Math.max(0.8, componentScale);
  const nodeClear = (NODE_RADIUS + 22) * Math.max(0.8, componentScale);

  for (let pass = 0; pass < 10; pass++) {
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

  // Separate nearby + / - polarity badges around multi-input summing junctions
  const signedItems = items.filter((it) => it.signPos !== undefined);
  const minSignDist = 24 * Math.max(0.85, componentScale);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < signedItems.length; i++) {
      for (let j = i + 1; j < signedItems.length; j++) {
        const a = signedItems[i].signPos!;
        const b = signedItems[j].signPos!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < minSignDist) {
          if (dist < 1) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          const push = (minSignDist - dist) * 0.55;
          a.x -= (dx / dist) * push;
          a.y -= (dy / dist) * push;
          b.x += (dx / dist) * push;
          b.y += (dy / dist) * push;
        }
      }
    }
  }
}

export function routeGraphEdges(
  graph: SFGGraph,
  viewMode: DiagramViewMode,
  prevRoutes?: Map<string, number>,
  componentScale = 1
): {
  routedEdges: RoutedEdge[];
  nodeTopology: Map<string, NodeTopologyInfo>;
} {
  const nodeMap = new Map<string, SFGNode>();
  for (const n of graph.nodes) nodeMap.set(n.id, n);

  const nodeTopology = analyzeNodeTopology(graph);
  const routedEdges: RoutedEdge[] = [];
  const routedMidpoints: Point[] = [];
  const placedBoxes: PlacedBox[] = [];
  const placedSegments: PlacedSegment[] = [];
  const usedFaceSlots = new Map<string, Set<number>>();

  const ordered = [...graph.edges].sort((a, b) => {
    const sa = nodeMap.get(a.source);
    const ta = nodeMap.get(a.target);
    const sb = nodeMap.get(b.source);
    const tb = nodeMap.get(b.target);
    const da = sa && ta ? Math.hypot(ta.x - sa.x, ta.y - sa.y) : 0;
    const db = sb && tb ? Math.hypot(tb.x - sb.x, tb.y - sb.y) : 0;
    return da - db;
  });

  const graphCenterY =
    graph.nodes.length > 0
      ? graph.nodes.reduce((acc, n) => acc + n.y, 0) / graph.nodes.length
      : 260;

  const byId = new Map<string, RoutedEdge>();

  for (const edge of ordered) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;

    const tgtInfo = nodeTopology.get(tgt.id);
    const targetIsSumming = tgtInfo?.blockVisual === 'summing';
    const isSoleTerminalEdge =
      graph.edges.length === 1 &&
      src.role === 'input' &&
      tgt.role === 'output' &&
      !targetIsSumming;
    const gainInfo = analyzeEdgeGainDisplay(edge, targetIsSumming, viewMode, isSoleTerminalEdge);
    const box = estimateLabelBox(
      edge.gain,
      gainInfo.displayLatex,
      gainInfo.isUnityWire,
      viewMode,
      componentScale
    );
    const prevOff = prevRoutes?.get(edge.id);

    if (viewMode === 'block') {
      const ortho = routeOrthogonalBlockEdge(
        edge,
        src,
        tgt,
        graph.nodes,
        graph.edges,
        nodeTopology,
        placedBoxes,
        placedSegments,
        usedFaceSlots,
        box,
        prevOff,
        gainInfo.signAtTarget,
        componentScale
      );

      if (ortho.geom.polyline) {
        const pts = ortho.geom.polyline;
        for (let i = 0; i < pts.length - 1; i++) {
          placedSegments.push({ a: pts[i], b: pts[i + 1] });
        }
      }

      if (!gainInfo.isUnityWire && box.w > 0) {
        placedBoxes.push({
          cx: ortho.anchorPos.x,
          cy: ortho.anchorPos.y,
          w: box.w,
          h: box.h
        });
      }

      byId.set(edge.id, {
        edge,
        effectiveCurve: ortho.effectiveCurve,
        geom: ortho.geom,
        anchorPos: ortho.anchorPos,
        boxWidth: box.w,
        boxHeight: box.h,
        hasFraction: box.hasFraction,
        isUnityWire: gainInfo.isUnityWire,
        signAtTarget: gainInfo.signAtTarget,
        signPos: ortho.signPos,
        displayLatex: gainInfo.displayLatex,
        validGain: gainInfo.validGain,
        arrowPoint: ortho.arrowPoint,
        arrowAngleDeg: ortho.arrowAngleDeg
      });
    } else {
      const effectiveCurve = computeSmartCurveOffsetSFG(
        edge,
        src,
        tgt,
        graph.nodes,
        graph.edges,
        routedMidpoints,
        prevOff
      );

      const nodeR = NODE_RADIUS * componentScale;
      const geom = computeEdgeGeometry(src, tgt, effectiveCurve, nodeR, nodeR);
      let anchorPos: Point = { x: geom.labelPoint.x, y: geom.labelPoint.y };

      // For straight diagonal SFG branches (e.g. Bridge Network G1, G2, G5, G6),
      // place gain pills on the outside of the graph's vertical centroid to keep interior clean.
      if (effectiveCurve === 0 && Math.abs(tgt.y - src.y) >= 24) {
        const dx = tgt.x - src.x;
        const dy = tgt.y - src.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;
        const midY = (src.y + tgt.y) / 2;
        const wantDown = midY > graphCenterY;
        const sign = (wantDown && ny >= 0) || (!wantDown && ny <= 0) ? 1 : -1;
        anchorPos = {
          x: geom.arrowPoint.x + nx * sign * 22,
          y: geom.arrowPoint.y + ny * sign * 22
        };
      }

      routedMidpoints.push({ x: geom.arrowPoint.x, y: geom.arrowPoint.y });

      byId.set(edge.id, {
        edge,
        effectiveCurve,
        geom,
        anchorPos,
        boxWidth: box.w,
        boxHeight: box.h,
        hasFraction: box.hasFraction,
        isUnityWire: false,
        displayLatex: gainInfo.displayLatex,
        validGain: gainInfo.validGain,
        arrowPoint: geom.arrowPoint,
        arrowAngleDeg: geom.arrowAngleDeg
      });
    }
  }

  for (const edge of graph.edges) {
    const r = byId.get(edge.id);
    if (r) routedEdges.push(r);
  }

  resolveLabelCollisions(routedEdges, graph.nodes, componentScale);

  return { routedEdges, nodeTopology };
}
