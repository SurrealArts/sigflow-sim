import type {
  AxiomKind,
  RationalExpr,
  ReductionResult,
  ReductionStep,
  SFGEdge,
  SFGGraph,
  SFGNode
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
import { cloneGraph, normalizeInputForSolving, validateGraph } from './normalize';

interface InternalEdge {
  id: string;
  source: string;
  target: string;
  expr: RationalExpr;
  curveOffset?: number;
}

interface InternalState {
  nodes: SFGNode[];
  edges: InternalEdge[];
  inputId: string;
  outputId: string;
  nextEdgeSeq: number;
}

function toSFGGraph(state: InternalState): SFGGraph {
  const rawEdges: SFGEdge[] = state.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    gain: ratToText(e.expr)
  }));
  return {
    nodes: state.nodes.map((n) => ({ ...n })),
    edges: rawEdges
  };
}

function nodeLabel(state: InternalState, id: string): string {
  return state.nodes.find((n) => n.id === id)?.label ?? id;
}

function makeEdgeId(state: InternalState): string {
  let id = `red_e_${state.nextEdgeSeq++}`;
  while (state.edges.some((e) => e.id === id)) {
    id = `red_e_${state.nextEdgeSeq++}`;
  }
  return id;
}

function formatAlignedFormula(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `\\begin{aligned}${items.join(' \\\\[8pt] ')}\\end{aligned}`;
}

function pushStep(
  steps: ReductionStep[],
  axiom: AxiomKind,
  title: string,
  theoremRule: string,
  description: string,
  formulaLatex: string,
  graphBefore: SFGGraph,
  graphAfter: SFGGraph,
  highlightBefore: { nodeIds: string[]; edgeIds: string[] },
  highlightAfter: { nodeIds: string[]; edgeIds: string[] }
): void {
  steps.push({
    stepIndex: steps.length,
    axiom,
    title,
    theoremRule,
    description,
    formulaLatex,
    graphBefore,
    graphAfter,
    highlightBefore,
    highlightAfter
  });
}

export function solveByReduction(inputGraph: SFGGraph): ReductionResult {
  const validation = validateGraph(inputGraph);
  if (!validation.ok) {
    return { ok: false, error: validation.error, steps: [] };
  }

  const steps: ReductionStep[] = [];
  const originalSnap = cloneGraph(inputGraph);

  pushStep(
    steps,
    'initial',
    'Initial Signal Flow Graph',
    'T(s) = \\frac{Y(s)}{R(s)}',
    `Starting block-diagram reduction from ${validation.data.inputNode.label} to ${validation.data.outputNode.label}.`,
    `\\text{Nodes: } ${inputGraph.nodes.length},\\quad \\text{Branches: } ${inputGraph.edges.length}`,
    originalSnap,
    originalSnap,
    { nodeIds: [validation.data.inputNode.id, validation.data.outputNode.id], edgeIds: [] },
    { nodeIds: [validation.data.inputNode.id, validation.data.outputNode.id], edgeIds: [] }
  );

  const norm = normalizeInputForSolving(inputGraph);
  let workingGraph = norm.graph;

  if (norm.didNormalize) {
    const newInput = workingGraph.nodes.find((n) => n.role === 'input')!;
    const newEdge = workingGraph.edges[0];
    pushStep(
      steps,
      'normalize-input',
      'Isolate Pure Source Node',
      'R_{0} \\xrightarrow{1} R',
      norm.note ?? 'Prepend a unity-gain pure source node before the input.',
      `G_{\\text{src}} = 1`,
      originalSnap,
      cloneGraph(workingGraph),
      { nodeIds: [validation.data.inputNode.id], edgeIds: [] },
      { nodeIds: [newInput.id, validation.data.inputNode.id], edgeIds: [newEdge.id] }
    );
  }

  const normVal = validateGraph(workingGraph);
  if (!normVal.ok) {
    return { ok: false, error: normVal.error, steps };
  }

  const state: InternalState = {
    nodes: workingGraph.nodes.map((n) => ({ ...n })),
    edges: workingGraph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      expr: normVal.data.edgeExprs.get(e.id)!,
      curveOffset: e.curveOffset
    })),
    inputId: normVal.data.inputNode.id,
    outputId: normVal.data.outputNode.id,
    nextEdgeSeq: 1
  };

  const MAX_STEPS = 200;
  for (let iter = 0; iter < MAX_STEPS; iter++) {
    const isReduced =
      state.nodes.length === 2 &&
      state.edges.every((e) => e.source === state.inputId && e.target === state.outputId) &&
      state.edges.length <= 1;
    if (isReduced) break;

    const graphBefore = toSFGGraph(state);

    // Rule 1: Parallel Branches Axiom (same source & target with >= 2 edges)
    const parallelGroup = findParallelGroup(state);
    if (parallelGroup) {
      const [src, tgt, group] = parallelGroup;
      let sum = ratZero();
      for (const e of group) sum = ratAdd(sum, e.expr);

      const oldIds = new Set(group.map((e) => e.id));
      state.edges = state.edges.filter((e) => !oldIds.has(e.id));

      const termsLatex = group.map((e) => wrapLatexForMul(e.expr)).join(' + ');
      const newIds: string[] = [];
      if (!ratIsZero(sum)) {
        const nid = makeEdgeId(state);
        state.edges.push({ id: nid, source: src, target: tgt, expr: sum });
        newIds.push(nid);
      }

      const graphAfter = toSFGGraph(state);
      const sLbl = nodeLabel(state, src);
      const tLbl = nodeLabel(state, tgt);
      pushStep(
        steps,
        'parallel',
        'Combine Parallel Branches',
        'G_{\\text{eq}} = \\sum_{i} G_i',
        ratIsZero(sum)
          ? `Parallel branches from ${sLbl} to ${tLbl} cancel out to 0 and are removed.`
          : `Merged ${group.length} parallel branches from ${sLbl} to ${tLbl} by summing their gains.`,
        `${sLbl} \\to ${tLbl}:\\; ${termsLatex} = ${ratToLatex(sum)}`,
        graphBefore,
        graphAfter,
        { nodeIds: [src, tgt], edgeIds: Array.from(oldIds) },
        { nodeIds: [src, tgt], edgeIds: newIds }
      );
      continue;
    }

    // Rule 2: Self-Loop Elimination Theorem
    const selfLoop = state.edges.find((e) => e.source === e.target);
    if (selfLoop) {
      const nodeId = selfLoop.source;
      const lbl = nodeLabel(state, nodeId);
      const denom = ratSub(ratOne(), selfLoop.expr);
      if (ratIsZero(denom)) {
        return {
          ok: false,
          error: `Singular self-loop at node "${lbl}": 1 − L = 0 (infinite loop gain).`,
          steps
        };
      }

      const incoming = state.edges.filter((e) => e.target === nodeId && e.source !== nodeId);
      const oldHighlightIds = [selfLoop.id, ...incoming.map((e) => e.id)];
      const updatedEdgeIds: string[] = [];

      // Remove self-loop
      state.edges = state.edges.filter((e) => e.id !== selfLoop.id);

      const derivations: string[] = [];
      for (const inc of incoming) {
        const prevLatex = ratToLatex(inc.expr);
        inc.expr = ratDiv(inc.expr, denom);
        updatedEdgeIds.push(inc.id);
        derivations.push(
          `${nodeLabel(state, inc.source)} \\to ${lbl}:\\; \\frac{${prevLatex}}{1 - ${wrapLatexForMul(selfLoop.expr)}} = ${ratToLatex(inc.expr)}`
        );
      }

      const graphAfter = toSFGGraph(state);
      pushStep(
        steps,
        'self-loop',
        `Eliminate Self-Loop at ${lbl}`,
        'A^{\\prime}_{i} = \\frac{A_i}{1 - L}',
        incoming.length > 0
          ? `Eliminated self-loop at ${lbl} (L = ${ratToText(selfLoop.expr)}) by dividing ${incoming.length} incoming branch${incoming.length > 1 ? 'es' : ''} by (1 − L).`
          : `Removed isolated self-loop at ${lbl} (1 − L ≠ 0).`,
        derivations.length > 0
          ? formatAlignedFormula(derivations)
          : `1 - L = ${ratToLatex(denom)} \\neq 0`,
        graphBefore,
        graphAfter,
        { nodeIds: [nodeId], edgeIds: oldHighlightIds },
        { nodeIds: [nodeId], edgeIds: updatedEdgeIds }
      );
      continue;
    }

    // Rule 3: Dead-Branch / Isolated Internal Node Elimination
    const deadNode = findDeadInternalNode(state);
    if (deadNode) {
      const incident = state.edges.filter((e) => e.source === deadNode.id || e.target === deadNode.id);
      const incidentIds = incident.map((e) => e.id);
      state.nodes = state.nodes.filter((n) => n.id !== deadNode.id);
      state.edges = state.edges.filter((e) => e.source !== deadNode.id && e.target !== deadNode.id);

      const graphAfter = toSFGGraph(state);
      pushStep(
        steps,
        'dead-branch',
        `Remove Dead Node ${deadNode.label}`,
        '\\deg_{\\text{in}}(v) = 0 \\;\\lor\\; \\deg_{\\text{out}}(v) = 0 \\implies \\text{Prune } v',
        `Internal node ${deadNode.label} cannot transmit signal from ${nodeLabel(state, state.inputId)} to ${nodeLabel(state, state.outputId)}, so it is pruned.`,
        `\\text{Removed } ${deadNode.label} \\text{ and } ${incident.length} \\text{ incident branch(es)}`,
        graphBefore,
        graphAfter,
        { nodeIds: [deadNode.id], edgeIds: incidentIds },
        { nodeIds: [], edgeIds: [] }
      );
      continue;
    }

    // Rule 4: Series (Cascade) Axiom
    const seriesCandidate = findSeriesNode(state);
    if (seriesCandidate) {
      const [node, eIn, eOut] = seriesCandidate;
      const prod = ratMul(eIn.expr, eOut.expr);
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      state.edges = state.edges.filter((e) => e.id !== eIn.id && e.id !== eOut.id);

      const newIds: string[] = [];
      if (!ratIsZero(prod)) {
        const nid = makeEdgeId(state);
        state.edges.push({ id: nid, source: eIn.source, target: eOut.target, expr: prod });
        newIds.push(nid);
      }

      const graphAfter = toSFGGraph(state);
      const uLbl = nodeLabel(state, eIn.source);
      const wLbl = nodeLabel(state, eOut.target);
      pushStep(
        steps,
        'series',
        `Series Cascade through ${node.label}`,
        'G_{\\text{eq}} = G_1 \\cdot G_2',
        `Collapsed cascade ${uLbl} → ${node.label} → ${wLbl} into a single equivalent branch.`,
        `${uLbl} \\to ${wLbl}:\\; ${wrapLatexForMul(eIn.expr)} \\cdot ${wrapLatexForMul(eOut.expr)} = ${ratToLatex(prod)}`,
        graphBefore,
        graphAfter,
        { nodeIds: [node.id], edgeIds: [eIn.id, eOut.id] },
        { nodeIds: [eIn.source, eOut.target], edgeIds: newIds }
      );
      continue;
    }

    // Rule 5: Canonical Feedback Loop Theorem
    const fbCandidate = findCanonicalFeedback(state);
    if (fbCandidate) {
      const { u, v, forwardEdge, feedbackEdge, incomingToU } = fbCandidate;
      const gh = ratMul(forwardEdge.expr, feedbackEdge.expr);
      const denom = ratSub(ratOne(), gh);
      if (ratIsZero(denom)) {
        return {
          ok: false,
          error: `Singular feedback loop between "${u.label}" and "${v.label}": 1 − G·H = 0.`,
          steps
        };
      }
      const closedGain = ratDiv(forwardEdge.expr, denom);

      const oldEdgeIds = [forwardEdge.id, feedbackEdge.id, ...incomingToU.map((e) => e.id)];
      const oldSet = new Set(oldEdgeIds);
      state.nodes = state.nodes.filter((n) => n.id !== u.id);
      state.edges = state.edges.filter((e) => !oldSet.has(e.id));

      const newIds: string[] = [];
      const formulaParts: string[] = [
        `G_{\\text{loop}} = \\frac{${ratToLatex(forwardEdge.expr)}}{1 - ${wrapLatexForMul(forwardEdge.expr)} ${wrapLatexForMul(feedbackEdge.expr)}} = ${ratToLatex(closedGain)}`
      ];

      for (const inc of incomingToU) {
        const eff = ratMul(inc.expr, closedGain);
        if (!ratIsZero(eff)) {
          const nid = makeEdgeId(state);
          state.edges.push({ id: nid, source: inc.source, target: v.id, expr: eff });
          newIds.push(nid);
        }
        if (incomingToU.length > 1 || !ratIsZero(ratSub(inc.expr, ratOne()))) {
          formulaParts.push(
            `${nodeLabel(state, inc.source)} \\to ${v.label}:\\; ${ratToLatex(eff)}`
          );
        }
      }

      const graphAfter = toSFGGraph(state);
      pushStep(
        steps,
        'feedback',
        `Eliminate Feedback Loop (${u.label} ⇄ ${v.label})`,
        'G_{\\text{cl}} = \\frac{G}{1 - G H}',
        `Reduced canonical feedback loop between ${u.label} (forward G) and ${v.label} (feedback H) using the Feedback Loop Theorem.`,
        formatAlignedFormula(formulaParts),
        graphBefore,
        graphAfter,
        { nodeIds: [u.id, v.id], edgeIds: oldEdgeIds },
        { nodeIds: [v.id], edgeIds: newIds }
      );
      continue;
    }

    // Rule 6: Moving Pickoff Point / Moving Summing Point / Star-Mesh Node Substitution
    const elim = findBestInternalNode(state);
    if (!elim) {
      return { ok: false, error: 'Reduction stalled: unexpected graph topology.', steps };
    }

    const { node, incoming, outgoing } = elim;
    let axiom: AxiomKind = 'node-substitution';
    let title = `Eliminate Node ${node.label} (Star-Mesh)`;
    let theoremRule = 'G_{u_i \\to v_j} = A_i \\cdot B_j';
    let description = `Substituted node ${node.label} across ${incoming.length} incoming and ${outgoing.length} outgoing branches.`;

    if (incoming.length === 1 && outgoing.length > 1) {
      axiom = 'move-pickoff';
      title = `Move Pickoff Point (${node.label})`;
      theoremRule = 'u \\xrightarrow{A} x \\xrightarrow{B_j} v_j \\implies u \\xrightarrow{A \\cdot B_j} v_j';
      description = `Moved pickoff point at ${node.label} behind incoming gain ${ratToText(incoming[0].expr)}, distributing it across ${outgoing.length} outgoing branches.`;
    } else if (incoming.length > 1 && outgoing.length === 1) {
      axiom = 'move-summing';
      title = `Move Summing Point (${node.label})`;
      theoremRule = 'u_i \\xrightarrow{A_i} x \\xrightarrow{B} v \\implies u_i \\xrightarrow{A_i \\cdot B} v';
      description = `Moved summing junction at ${node.label} ahead of outgoing gain ${ratToText(outgoing[0].expr)}, scaling ${incoming.length} incoming branches.`;
    }

    const removedEdgeIds = [...incoming.map((e) => e.id), ...outgoing.map((e) => e.id)];
    const removedSet = new Set(removedEdgeIds);
    state.nodes = state.nodes.filter((n) => n.id !== node.id);
    state.edges = state.edges.filter((e) => !removedSet.has(e.id));

    const newIds: string[] = [];
    const formulaItems: string[] = [];

    for (const eIn of incoming) {
      for (const eOut of outgoing) {
        const prod = ratMul(eIn.expr, eOut.expr);
        if (!ratIsZero(prod)) {
          const nid = makeEdgeId(state);
          state.edges.push({ id: nid, source: eIn.source, target: eOut.target, expr: prod });
          newIds.push(nid);
        }
        if (formulaItems.length < 4) {
          formulaItems.push(
            `${nodeLabel(state, eIn.source)} \\to ${nodeLabel(state, eOut.target)}: ${ratToLatex(prod)}`
          );
        }
      }
    }
    if (incoming.length * outgoing.length > 4) {
      formulaItems.push(`\\ldots\\; (${incoming.length * outgoing.length} \\text{ total})`);
    }

    const graphAfter = toSFGGraph(state);
    pushStep(
      steps,
      axiom,
      title,
      theoremRule,
      description,
      formatAlignedFormula(formulaItems),
      graphBefore,
      graphAfter,
      { nodeIds: [node.id], edgeIds: removedEdgeIds },
      { nodeIds: [], edgeIds: newIds }
    );
  }

  // Check if solved
  const isSolved =
    state.nodes.length === 2 &&
    state.edges.every((e) => e.source === state.inputId && e.target === state.outputId) &&
    state.edges.length <= 1;

  if (!isSolved) {
    return {
      ok: false,
      error: 'Reduction exceeded maximum iteration limit (200 steps).',
      steps
    };
  }

  const finalExpr = state.edges.length === 1 ? state.edges[0].expr : ratZero();
  return {
    ok: true,
    steps,
    finalExpr,
    finalGain: ratToText(finalExpr),
    finalLatex: ratToLatex(finalExpr)
  };
}

function findParallelGroup(state: InternalState): [string, string, InternalEdge[]] | null {
  const buckets = new Map<string, InternalEdge[]>();
  for (const e of state.edges) {
    const key = `${e.source}-->${e.target}`;
    const list = buckets.get(key) ?? [];
    list.push(e);
    buckets.set(key, list);
  }
  for (const [, list] of buckets) {
    if (list.length >= 2) {
      return [list[0].source, list[0].target, list];
    }
  }
  return null;
}

function findDeadInternalNode(state: InternalState): SFGNode | null {
  for (const n of state.nodes) {
    if (n.id === state.inputId || n.id === state.outputId) continue;
    const hasIn = state.edges.some((e) => e.target === n.id && e.source !== n.id);
    const hasOut = state.edges.some((e) => e.source === n.id && e.target !== n.id);
    if (!hasIn || !hasOut) return n;
  }
  return null;
}

function findSeriesNode(state: InternalState): [SFGNode, InternalEdge, InternalEdge] | null {
  for (const n of state.nodes) {
    if (n.id === state.inputId || n.id === state.outputId) continue;
    const inc = state.edges.filter((e) => e.target === n.id && e.source !== n.id);
    const out = state.edges.filter((e) => e.source === n.id && e.target !== n.id);
    if (inc.length === 1 && out.length === 1) {
      return [n, inc[0], out[0]];
    }
  }
  return null;
}

function findCanonicalFeedback(state: InternalState): {
  u: SFGNode;
  v: SFGNode;
  forwardEdge: InternalEdge;
  feedbackEdge: InternalEdge;
  incomingToU: InternalEdge[];
} | null {
  for (const u of state.nodes) {
    if (u.id === state.inputId || u.id === state.outputId) continue;
    const outFromU = state.edges.filter((e) => e.source === u.id && e.target !== u.id);
    if (outFromU.length !== 1) continue;
    const forwardEdge = outFromU[0];
    const vId = forwardEdge.target;
    const v = state.nodes.find((n) => n.id === vId);
    if (!v) continue;

    // Require v to have ONLY forwardEdge as incoming edge so the feedback loop exits cleanly at v
    const inToV = state.edges.filter((e) => e.target === vId && e.source !== vId);
    if (inToV.length !== 1) continue;

    const fbEdges = state.edges.filter((e) => e.source === vId && e.target === u.id);
    if (fbEdges.length !== 1) continue;
    const feedbackEdge = fbEdges[0];

    const incomingToU = state.edges.filter(
      (e) => e.target === u.id && e.id !== feedbackEdge.id && e.source !== u.id
    );
    if (incomingToU.length === 0) continue;

    return { u, v, forwardEdge, feedbackEdge, incomingToU };
  }
  return null;
}

function findBestInternalNode(state: InternalState): {
  node: SFGNode;
  incoming: InternalEdge[];
  outgoing: InternalEdge[];
} | null {
  let best: { node: SFGNode; incoming: InternalEdge[]; outgoing: InternalEdge[]; cost: number; degSum: number } | null =
    null;
  for (const n of state.nodes) {
    if (n.id === state.inputId || n.id === state.outputId) continue;
    const incoming = state.edges.filter((e) => e.target === n.id && e.source !== n.id);
    const outgoing = state.edges.filter((e) => e.source === n.id && e.target !== n.id);
    const cost = incoming.length * outgoing.length;
    const degSum = incoming.length + outgoing.length;
    if (!best || cost < best.cost || (cost === best.cost && degSum < best.degSum)) {
      best = { node: n, incoming, outgoing, cost, degSum };
    }
  }
  return best ? { node: best.node, incoming: best.incoming, outgoing: best.outgoing } : null;
}
