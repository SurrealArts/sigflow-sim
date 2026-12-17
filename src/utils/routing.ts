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
  /** Final collision-resolved position of the gain pill (SFG) or block box (Block mode). */
  anchorPos: Point;
  /** Approximate visual box dimensions for collision checks and bounds. */
  boxWidth: number;
  boxHeight: number;
  /** True when the rendered LaTeX contains a vertical fraction (\frac). */
  hasFraction: boolean;
  /** True when Block mode should draw a pure wire without a [ G ] block box. */
  isUnityWire: boolean;
  /** Sign shown at target summing junction in Block mode, if applicable. */
  signAtTarget?: '+' | '-';
  /** Position of the +/- polarity badge near the target summing junction. */
  signPos?: Point;
  /** KaTeX string to render inside the pill or block. */
  displayLatex: string;
  validGain: boolean;
  /** Direction arrow position & angle. */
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

function getBlockPortRadii(
  node: SFGNode,
  topo: Map<string, NodeTopologyInfo>
): { rx: number; ry: number } {
  const bv = topo.get(node.id)?.blockVisual ?? 'junction';
  if (bv === 'input' || bv === 'output') return { rx: 23, ry: 17 };
  if (bv === 'summing') return { rx: 16, ry: 16 };
  return { rx: 6.5, ry: 6.5 };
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
  viewMode: DiagramViewMode
): { w: number; h: number; hasFraction: boolean } {
  const hasFraction = displayLatex.includes('\\frac');
  if (isUnityWire) return { w: 0, h: 0, hasFraction };
  const cleanLen = Math.max(1, gain.trim().length);
  if (viewMode === 'block') {
    return {
      w: Math.max(60, Math.min(185, 34 + cleanLen * 8.4)),
      h: hasFraction ? 56 : 42,
      hasFraction
    };
  }
  return {
    w: Math.max(42, Math.min(155, 26 + cleanLen * 7.2)),
    h: hasFraction ? 44 : 30,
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

function boxesOverlap(a: PlacedBox, b: PlacedBox, pad = 12): boolean {
  return (
    Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + pad &&
    Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + pad
  );
}

function routeOrthogonalBlockEdge(
  edge: SFGEdge,
  source: SFGNode,
  target: SFGNode,
  allNodes: SFGNode[],
  allEdges: SFGEdge[],
  topo: Map<string, NodeTopologyInfo>,
  placedBoxes: PlacedBox[],
  box: { w: number; h: number },
  signAtTarget?: '+' | '-'
): {
  effectiveCurve: number;
  geom: EdgeGeometry;
  anchorPos: Point;
  arrowPoint: Point;
  arrowAngleDeg: number;
  signPos?: Point;
} {
  const srcR = getBlockPortRadii(source, topo);
  const tgtR = getBlockPortRadii(target, topo);
  const obstacles = allNodes.filter((n) => n.id !== source.id && n.id !== target.id);

  // Case 1: Self-loop (square 4-corner path above node)
  if (source.id === target.id) {
    const selfPeers = allEdges.filter((e) => e.source === source.id && e.target === target.id);
    const idx = Math.max(0, selfPeers.findIndex((e) => e.id === edge.id));
    const tilt = edge.manualCurve && edge.curveOffset !== undefined ? edge.curveOffset : 0;
    const laneY = source.y - (88 + idx * 52);
    const halfSpan = Math.max(28, box.w * 0.45);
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

    // Check if any intermediate obstacle lies along the straight chord
    const minX = Math.min(source.x, target.x);
    const maxX = Math.max(source.x, target.x);
    const midObstacles = obstacles.filter((w) => w.x > minX + 10 && w.x < maxX - 10);
    const chordHasObstacle = midObstacles.some((w) => Math.abs(w.y - avgY) < 58);

    // Straight horizontal forward line when unambiguous & obstacle-free
    const canBeStraight =
      !edge.manualCurve && isForward && sameDir.length === 1 && !chordHasObstacle;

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

    // Build candidate lane offsets (positive = below avgY, negative = above avgY)
    const candidateOffsets: number[] = [];
    if (edge.manualCurve && edge.curveOffset !== undefined) {
      candidateOffsets.push(edge.curveOffset);
    } else {
      for (const c of [0, 88, -88, 146, -146, 206, -206, 270, -270, 340, -340]) {
        if (c === 0 && (chordHasObstacle || !isForward || sameDir.length > 1)) continue;
        candidateOffsets.push(c);
      }
      if (midObstacles.length > 0) {
        const minObsY = Math.min(...midObstacles.map((w) => w.y));
        const maxObsY = Math.max(...midObstacles.map((w) => w.y));
        candidateOffsets.push(Math.round(maxObsY - avgY + 110));
        candidateOffsets.push(Math.round(minObsY - avgY - 110));
        candidateOffsets.push(Math.round(maxObsY - avgY + 165));
        candidateOffsets.push(Math.round(minObsY - avgY - 165));
      }
    }

    const minObsY = midObstacles.length > 0 ? Math.min(...midObstacles.map((w) => w.y)) : avgY;
    const maxObsY = midObstacles.length > 0 ? Math.max(...midObstacles.map((w) => w.y)) : avgY;
    const straddlesBoth = midObstacles.length > 0 && minObsY < avgY - 30 && maxObsY > avgY + 30;

    let bestOffset = candidateOffsets[0] ?? 96;
    let bestScore = Infinity;

    for (const off of candidateOffsets) {
      const laneY = avgY + off;
      const exitSign = off >= 0 ? 1 : -1;
      const pts =
        Math.abs(off) < 8
          ? [
              { x: source.x + dirX * srcR.rx, y: avgY },
              { x: target.x - dirX * tgtR.rx, y: avgY }
            ]
          : [
              { x: source.x, y: source.y + exitSign * srcR.ry },
              { x: source.x, y: laneY },
              { x: target.x, y: laneY },
              { x: target.x, y: target.y + exitSign * tgtR.ry }
            ];

      let penalty = 0;
      const samples = samplePolyline(pts, 6);
      for (const pt of samples) {
        for (const w of obstacles) {
          const d = Math.hypot(pt.x - w.x, pt.y - w.y);
          if (d < 74) {
            penalty += (74 - d) * 140 + 25000;
          }
        }
      }

      if (straddlesBoth && laneY > minObsY - 68 && laneY < maxObsY + 68) {
        penalty += 9000;
      }

      if (box.w > 0) {
        const candBox: PlacedBox = { cx: midX, cy: laneY, w: box.w, h: box.h };
        for (const pb of placedBoxes) {
          if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
        }
      }

      // Conventions: feedback (!isForward) prefers below (off > 0); feedforward skip prefers above (off < 0)
      if (!isForward && off < 0) penalty += 220;
      if (isForward && midObstacles.length > 0 && off > 0) penalty += 220;

      penalty += Math.abs(off) * 0.45;
      if (penalty < bestScore) {
        bestScore = penalty;
        bestOffset = off;
      }
    }

    const laneY = avgY + bestOffset;
    const exitSign = bestOffset >= 0 ? 1 : -1;
    const pts: Point[] =
      Math.abs(bestOffset) < 8
        ? [
            { x: source.x + dirX * srcR.rx, y: avgY },
            { x: target.x - dirX * tgtR.rx, y: avgY }
          ]
        : [
            { x: source.x, y: source.y + exitSign * srcR.ry },
            { x: source.x, y: laneY },
            { x: target.x, y: laneY },
            { x: target.x, y: target.y + exitSign * tgtR.ry }
          ];

    const endPt = pts[pts.length - 1];
    const isVertEntry = pts.length >= 4;
    const arrowAngleDeg = isVertEntry ? (exitSign > 0 ? -90 : 90) : dirX > 0 ? 0 : 180;
    const arrowPoint: Point = isVertEntry
      ? { x: endPt.x, y: endPt.y + exitSign * 7 }
      : { x: endPt.x - dirX * 7, y: endPt.y };
    const anchorPos: Point = { x: midX, y: laneY };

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
          ? { x: endPt.x - 14, y: endPt.y + exitSign * 14 }
          : { x: endPt.x - dirX * 14, y: endPt.y - 13 }
        : undefined
    };
  }

  // Case 3: Nearly Vertical endpoints (|dx| < 28, e.g. G3 & G4 in Bridge Network)
  if (Math.abs(dx) < 28) {
    const avgX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const dirY = dy >= 0 ? 1 : -1;

    const canBeStraight =
      !edge.manualCurve && sameDir.length === 1 && revDir.length === 0;

    if (canBeStraight) {
      const p0: Point = { x: avgX, y: source.y + dirY * srcR.ry };
      const p1: Point = { x: avgX, y: target.y - dirY * tgtR.ry };
      const pts = [p0, p1];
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

    const candidates =
      edge.manualCurve && edge.curveOffset !== undefined
        ? [edge.curveOffset]
        : [-78, 78, -138, 138, -198, 198];

    let bestOff = dirY > 0 ? -78 : 78;
    let bestScore = Infinity;

    for (const off of candidates) {
      const laneX = avgX + off;
      const sideSign = off >= 0 ? 1 : -1;
      const pts: Point[] = [
        { x: source.x + sideSign * srcR.rx, y: source.y },
        { x: laneX, y: source.y },
        { x: laneX, y: target.y },
        { x: target.x + sideSign * tgtR.rx, y: target.y }
      ];

      let penalty = 0;
      for (const pt of samplePolyline(pts, 5)) {
        for (const w of obstacles) {
          const d = Math.hypot(pt.x - w.x, pt.y - w.y);
          if (d < 70) penalty += (70 - d) * 120 + 20000;
        }
      }
      if (box.w > 0) {
        const candBox: PlacedBox = { cx: laneX, cy: midY, w: box.w, h: box.h };
        for (const pb of placedBoxes) {
          if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
        }
      }
      if (dirY > 0 && off > 0) penalty += 180;
      if (dirY < 0 && off < 0) penalty += 180;
      penalty += Math.abs(off) * 0.4;

      if (penalty < bestScore) {
        bestScore = penalty;
        bestOff = off;
      }
    }

    const laneX = avgX + bestOff;
    const sideSign = bestOff >= 0 ? 1 : -1;
    const pts: Point[] = [
      { x: source.x + sideSign * srcR.rx, y: source.y },
      { x: laneX, y: source.y },
      { x: laneX, y: target.y },
      { x: target.x + sideSign * tgtR.rx, y: target.y }
    ];
    const endPt = pts[3];
    const arrowAngleDeg = sideSign > 0 ? 180 : 0;
    const arrowPoint: Point = { x: endPt.x + sideSign * 7, y: endPt.y };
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
      signPos: signAtTarget ? { x: endPt.x + sideSign * 14, y: endPt.y - 13 } : undefined
    };
  }

  // Case 4: Diagonal endpoints (2-segment square L-shape: V->H or H->V)
  const signX = dx >= 0 ? 1 : -1;
  const signY = dy >= 0 ? 1 : -1;
  const midX = (source.x + target.x) / 2;

  const buildVH = (): { pts: Point[]; anchor: Point; arrow: Point; angle: number; signP: Point } => {
    const p0: Point = { x: source.x, y: source.y + signY * srcR.ry };
    const p1: Point = { x: source.x, y: target.y };
    const p2: Point = { x: target.x - signX * tgtR.rx, y: target.y };
    return {
      pts: [p0, p1, p2],
      anchor: { x: midX, y: target.y },
      arrow: { x: p2.x - signX * 7, y: p2.y },
      angle: signX > 0 ? 0 : 180,
      signP: { x: p2.x - signX * 14, y: p2.y - 13 }
    };
  };

  const buildHV = (): { pts: Point[]; anchor: Point; arrow: Point; angle: number; signP: Point } => {
    const p0: Point = { x: source.x + signX * srcR.rx, y: source.y };
    const p1: Point = { x: target.x, y: source.y };
    const p2: Point = { x: target.x, y: target.y - signY * tgtR.ry };
    return {
      pts: [p0, p1, p2],
      anchor: { x: midX, y: source.y },
      arrow: { x: p2.x, y: p2.y - signY * 7 },
      angle: signY > 0 ? 90 : -90,
      signP: { x: p2.x - 14, y: p2.y - signY * 14 }
    };
  };

  const vh = buildVH();
  const hv = buildHV();

  const scoreElbow = (
    opt: ReturnType<typeof buildVH>,
    preferred: boolean
  ): number => {
    let penalty = preferred ? 0 : 240;
    for (const pt of samplePolyline(opt.pts, 5)) {
      for (const w of obstacles) {
        const d = Math.hypot(pt.x - w.x, pt.y - w.y);
        if (d < 64) penalty += (64 - d) * 120 + 20000;
      }
    }
    if (box.w > 0) {
      const candBox: PlacedBox = { cx: opt.anchor.x, cy: opt.anchor.y, w: box.w, h: box.h };
      for (const pb of placedBoxes) {
        if (boxesOverlap(candBox, pb, 16)) penalty += 15000;
      }
    }
    return penalty;
  };

  // Prefer V->H when stepping off linear spine (source linear, target free),
  // and H->V when returning to linear spine (source free, target linear).
  const preferVH =
    edge.manualCurve && edge.curveOffset !== undefined
      ? edge.curveOffset < 0
      : source.linear !== false && target.linear === false;

  const chosen =
    scoreElbow(vh, preferVH) <= scoreElbow(hv, !preferVH) ? vh : hv;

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
    effectiveCurve: chosen === vh ? -60 : 60,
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
  alreadyRoutedMidpoints: Point[]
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

  const candidateSet = new Set<number>();
  if (revDir.length > 0) {
    for (const c of [48, -48, 92, -92, 145, -145, 210, -210]) candidateSet.add(c);
  } else {
    for (const c of [0, -72, 72, -128, 128, -185, 185, -250, 250, -320, 320]) candidateSet.add(c);
  }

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
    const pad = 100;
    candidateSet.add(Math.round(2 * (maxDw + pad)));
    candidateSet.add(Math.round(2 * (minDw - pad)));
    candidateSet.add(Math.round(2 * (maxDw + pad + 48)));
    candidateSet.add(Math.round(2 * (minDw - pad - 48)));
  }

  const clearance = 76;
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

    if (isFeedback && curveMid.y < midY) {
      penalty += 180;
    }
    if (isFeedforwardSkip && curveMid.y > midY) {
      penalty += 180;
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

function resolveLabelCollisions(items: RoutedEdge[], nodes: SFGNode[]): void {
  const active = items.filter((it) => !it.isUnityWire && it.boxWidth > 0);
  if (active.length === 0) return;

  const pad = 12;
  const nodeClear = NODE_RADIUS + 22;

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
  const placedBoxes: PlacedBox[] = [];
  const isSoleEdge = graph.edges.length === 1;

  // Route shorter direct edges first, then longer spans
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

    const tgtInfo = nodeTopology.get(tgt.id);
    const targetIsSumming = tgtInfo?.blockVisual === 'summing';
    const gainInfo = analyzeEdgeGainDisplay(edge, targetIsSumming, viewMode, isSoleEdge);
    const box = estimateLabelBox(edge.gain, gainInfo.displayLatex, gainInfo.isUnityWire, viewMode);

    if (viewMode === 'block') {
      const ortho = routeOrthogonalBlockEdge(
        edge,
        src,
        tgt,
        graph.nodes,
        graph.edges,
        nodeTopology,
        placedBoxes,
        box,
        gainInfo.signAtTarget
      );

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
        routedMidpoints
      );

      const geom = computeEdgeGeometry(src, tgt, effectiveCurve, NODE_RADIUS, NODE_RADIUS);
      const anchorPos: Point = { x: geom.labelPoint.x, y: geom.labelPoint.y };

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

  resolveLabelCollisions(routedEdges, graph.nodes);

  return { routedEdges, nodeTopology };
}
