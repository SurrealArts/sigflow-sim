import type {
  MasonCofactor,
  MasonLoop,
  MasonPath,
  MasonResult,
  NonTouchingGroup,
  RationalExpr,
  SFGEdge,
  SFGGraph
} from '../types/graph';
import {
  ratAdd,
  ratDiv,
  ratIsZero,
  ratMul,
  ratOne,
  ratSub,
  ratToLatex,
  ratToText,
  ratZero,
  wrapLatexForMul
} from './cas';
import { normalizeInputForSolving, validateGraph } from './normalize';

const MAX_PATHS = 200;
const MAX_LOOPS = 200;

export function solveByMason(inputGraph: SFGGraph): MasonResult {
  const initialValidation = validateGraph(inputGraph);
  if (!initialValidation.ok) {
    return {
      ok: false,
      error: initialValidation.error,
      normalizedGraph: inputGraph,
      forwardPaths: [],
      loops: [],
      nonTouchingByOrder: [],
      determinantSymbolicLatex: '1',
      determinantLatex: '1',
      cofactors: []
    };
  }

  const norm = normalizeInputForSolving(inputGraph);
  const graph = norm.graph;
  const val = validateGraph(graph);
  if (!val.ok) {
    return {
      ok: false,
      error: val.error,
      normalizedNote: norm.note,
      normalizedGraph: graph,
      forwardPaths: [],
      loops: [],
      nonTouchingByOrder: [],
      determinantSymbolicLatex: '1',
      determinantLatex: '1',
      cofactors: []
    };
  }

  const { inputNode, outputNode, edgeExprs } = val.data;

  // Build adjacency list preserving node & edge order
  const outEdges = new Map<string, SFGEdge[]>();
  for (const n of graph.nodes) outEdges.set(n.id, []);
  for (const e of graph.edges) outEdges.get(e.source)?.push(e);

  // 1. Enumerate all simple forward paths from inputNode to outputNode
  const forwardPaths: MasonPath[] = [];
  const visitedPath = new Set<string>([inputNode.id]);
  const curNodes: string[] = [inputNode.id];
  const curEdges: string[] = [];

  function dfsPaths(u: string, curExpr: RationalExpr): void {
    if (forwardPaths.length >= MAX_PATHS) return;
    if (u === outputNode.id) {
      const idx = forwardPaths.length + 1;
      forwardPaths.push({
        id: `P${idx}`,
        label: `P_${idx}`,
        nodeIds: [...curNodes],
        edgeIds: [...curEdges],
        gainText: ratToText(curExpr),
        gainLatex: ratToLatex(curExpr),
        expr: curExpr
      });
      return;
    }
    for (const edge of outEdges.get(u) ?? []) {
      if (visitedPath.has(edge.target)) continue;
      const eExpr = edgeExprs.get(edge.id)!;
      visitedPath.add(edge.target);
      curNodes.push(edge.target);
      curEdges.push(edge.id);
      dfsPaths(edge.target, ratMul(curExpr, eExpr));
      curEdges.pop();
      curNodes.pop();
      visitedPath.delete(edge.target);
    }
  }
  dfsPaths(inputNode.id, ratOne());

  // 2. Enumerate all simple directed loops (Johnson/canonical start-index DFS)
  const nodeIndex = new Map<string, number>();
  graph.nodes.forEach((n, idx) => nodeIndex.set(n.id, idx));

  const loops: MasonLoop[] = [];
  for (let startIdx = 0; startIdx < graph.nodes.length; startIdx++) {
    const startId = graph.nodes[startIdx].id;
    const visitedLoop = new Set<string>([startId]);
    const loopNodes: string[] = [startId];
    const loopEdges: string[] = [];

    function dfsLoops(u: string, curExpr: RationalExpr): void {
      if (loops.length >= MAX_LOOPS) return;
      for (const edge of outEdges.get(u) ?? []) {
        const tgtIdx = nodeIndex.get(edge.target)!;
        if (tgtIdx < startIdx) continue;
        const eExpr = edgeExprs.get(edge.id)!;
        if (edge.target === startId) {
          const idx = loops.length + 1;
          const nextExpr = ratMul(curExpr, eExpr);
          loops.push({
            id: `L${idx}`,
            label: `L_{${idx}}`,
            nodeIds: [...loopNodes],
            edgeIds: [...loopEdges, edge.id],
            gainText: ratToText(nextExpr),
            gainLatex: ratToLatex(nextExpr),
            expr: nextExpr
          });
        } else if (!visitedLoop.has(edge.target)) {
          visitedLoop.add(edge.target);
          loopNodes.push(edge.target);
          loopEdges.push(edge.id);
          dfsLoops(edge.target, ratMul(curExpr, eExpr));
          loopEdges.pop();
          loopNodes.pop();
          visitedLoop.delete(edge.target);
        }
      }
    }
    dfsLoops(startId, ratOne());
  }

  // 3. Non-touching loop combinations (by order 2, 3, ...)
  const loopNodeSets = loops.map((l) => new Set(l.nodeIds));
  const disjoint: boolean[][] = loops.map((_, i) =>
    loops.map((__, j) => {
      if (i === j) return false;
      for (const nid of loopNodeSets[i]) {
        if (loopNodeSets[j].has(nid)) return false;
      }
      return true;
    })
  );

  const nonTouchingByOrder = computeNonTouchingGroups(
    loops,
    loops.map((_, i) => i),
    disjoint
  );

  // 4. Determinant Delta = 1 - sum(L_i) + sum(L_i L_j) - sum(L_i L_j L_k) + ...
  const { symbolicLatex: detSymbolic, expr: detExpr } = buildDeterminant(loops, nonTouchingByOrder);
  const detLatex = ratToLatex(detExpr);

  if (ratIsZero(detExpr)) {
    return {
      ok: false,
      error: 'Graph determinant Δ = 0 (singular network; transfer function is undefined).',
      normalizedNote: norm.note,
      normalizedGraph: graph,
      forwardPaths,
      loops,
      nonTouchingByOrder,
      determinantSymbolicLatex: detSymbolic,
      determinantLatex: detLatex,
      determinantExpr: detExpr,
      cofactors: []
    };
  }

  // 5. Path cofactors Delta_k
  const cofactors: MasonCofactor[] = forwardPaths.map((path, kIdx) => {
    const pathSet = new Set(path.nodeIds);
    const eligibleIndices: number[] = [];
    for (let i = 0; i < loops.length; i++) {
      let touches = false;
      for (const nid of loopNodeSets[i]) {
        if (pathSet.has(nid)) {
          touches = true;
          break;
        }
      }
      if (!touches) eligibleIndices.push(i);
    }

    const eligibleLoops = eligibleIndices.map((i) => loops[i]);
    const groups = computeNonTouchingGroups(loops, eligibleIndices, disjoint);
    const { symbolicLatex, expr } = buildDeterminant(eligibleLoops, groups);

    return {
      pathId: path.id,
      pathLabel: `\\Delta_{${kIdx + 1}}`,
      nonTouchingLoopIds: eligibleLoops.map((l) => l.id),
      groupsByOrder: groups,
      symbolicLatex,
      expandedLatex: ratToLatex(expr),
      expr
    };
  });

  // 6. Final Transfer Function T = (sum P_k * Delta_k) / Delta
  if (forwardPaths.length === 0) {
    return {
      ok: true,
      normalizedNote: norm.note,
      normalizedGraph: graph,
      forwardPaths,
      loops,
      nonTouchingByOrder,
      determinantSymbolicLatex: detSymbolic,
      determinantLatex: detLatex,
      determinantExpr: detExpr,
      cofactors,
      unsimplifiedLatex: '0',
      finalLatex: '0',
      finalText: '0',
      finalExpr: ratZero()
    };
  }

  let numerator = ratZero();
  const numTermParts: string[] = [];
  for (let i = 0; i < forwardPaths.length; i++) {
    const p = forwardPaths[i];
    const d = cofactors[i];
    numerator = ratAdd(numerator, ratMul(p.expr, d.expr));
    const dLatex =
      d.expr.num.size === 1 && d.expr.den.size === 1 && d.expandedLatex === '1'
        ? ''
        : ` \\cdot ${wrapLatexForMul(d.expr)}`;
    numTermParts.push(`${wrapLatexForMul(p.expr)}${dLatex}`);
  }

  const finalExpr = ratDiv(numerator, detExpr);
  const unsimplifiedLatex = `\\frac{${numTermParts.join(' + ')}}{${detLatex}}`;

  return {
    ok: true,
    normalizedNote: norm.note,
    normalizedGraph: graph,
    forwardPaths,
    loops,
    nonTouchingByOrder,
    determinantSymbolicLatex: detSymbolic,
    determinantLatex: detLatex,
    determinantExpr: detExpr,
    cofactors,
    unsimplifiedLatex,
    finalLatex: ratToLatex(finalExpr),
    finalText: ratToText(finalExpr),
    finalExpr
  };
}

function computeNonTouchingGroups(
  allLoops: MasonLoop[],
  eligibleGlobalIndices: number[],
  disjoint: boolean[][]
): NonTouchingGroup[][] {
  if (eligibleGlobalIndices.length < 2) return [];
  const byOrder: NonTouchingGroup[][] = [];

  // Enumerate cliques of size >= 2 among eligibleGlobalIndices
  const chosen: number[] = [];

  function backtrack(startPos: number): void {
    if (chosen.length >= 2) {
      const order = chosen.length;
      while (byOrder.length < order - 1) byOrder.push([]);
      let prod = ratOne();
      for (const gi of chosen) prod = ratMul(prod, allLoops[gi].expr);
      byOrder[order - 2].push({
        order,
        loopIds: chosen.map((gi) => allLoops[gi].id),
        loopLabels: chosen.map((gi) => allLoops[gi].label),
        productLatex: chosen.map((gi) => allLoops[gi].label).join(' '),
        expr: prod
      });
    }

    for (let pos = startPos; pos < eligibleGlobalIndices.length; pos++) {
      const candidate = eligibleGlobalIndices[pos];
      let ok = true;
      for (const c of chosen) {
        if (!disjoint[c][candidate]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      chosen.push(candidate);
      backtrack(pos + 1);
      chosen.pop();
    }
  }

  backtrack(0);
  return byOrder;
}

function buildDeterminant(
  singleLoops: MasonLoop[],
  nonTouchingByOrder: NonTouchingGroup[][]
): { symbolicLatex: string; expr: RationalExpr } {
  let expr = ratOne();
  const parts: string[] = ['1'];

  if (singleLoops.length > 0) {
    let sum1 = ratZero();
    for (const l of singleLoops) sum1 = ratAdd(sum1, l.expr);
    expr = ratSub(expr, sum1);
    const term1 = singleLoops.length === 1 ? singleLoops[0].label : `\\left(${singleLoops.map((l) => l.label).join(' + ')}\\right)`;
    parts.push(`- ${term1}`);
  }

  for (let idx = 0; idx < nonTouchingByOrder.length; idx++) {
    const groups = nonTouchingByOrder[idx];
    if (groups.length === 0) continue;
    const order = idx + 2;
    let sumOrder = ratZero();
    for (const g of groups) sumOrder = ratAdd(sumOrder, g.expr);
    expr = order % 2 === 0 ? ratAdd(expr, sumOrder) : ratSub(expr, sumOrder);

    const sign = order % 2 === 0 ? '+' : '-';
    const joined =
      groups.length === 1 ? groups[0].productLatex : `\\left(${groups.map((g) => g.productLatex).join(' + ')}\\right)`;
    parts.push(`${sign} ${joined}`);
  }

  return {
    symbolicLatex: parts.join(' '),
    expr
  };
}
