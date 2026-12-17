import type { RationalExpr, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import { parseExpr } from './cas';

export interface ValidatedGraph {
  inputNode: SFGNode;
  outputNode: SFGNode;
  edgeExprs: Map<string, RationalExpr>;
}

export function validateGraph(graph: SFGGraph): { ok: true; data: ValidatedGraph } | { ok: false; error: string } {
  const inputs = graph.nodes.filter((n) => n.role === 'input');
  const outputs = graph.nodes.filter((n) => n.role === 'output');

  if (inputs.length === 0) {
    return { ok: false, error: 'Diagram must have one Input node (mark a node as Input).' };
  }
  if (inputs.length > 1) {
    return { ok: false, error: `Diagram has ${inputs.length} Input nodes; exactly one Input is required.` };
  }
  if (outputs.length === 0) {
    return { ok: false, error: 'Diagram must have one Output node (mark a node as Output).' };
  }
  if (outputs.length > 1) {
    return { ok: false, error: `Diagram has ${outputs.length} Output nodes; exactly one Output is required.` };
  }

  const inputNode = inputs[0];
  const outputNode = outputs[0];
  if (inputNode.id === outputNode.id) {
    return { ok: false, error: 'Input and Output must be distinct nodes.' };
  }

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeExprs = new Map<string, RationalExpr>();

  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      return { ok: false, error: `Branch "${edge.id}" references a missing node.` };
    }
    try {
      edgeExprs.set(edge.id, parseExpr(edge.gain));
    } catch (err) {
      const srcLabel = graph.nodes.find((n) => n.id === edge.source)?.label ?? edge.source;
      const tgtLabel = graph.nodes.find((n) => n.id === edge.target)?.label ?? edge.target;
      const msg = err instanceof Error ? err.message : 'Invalid expression';
      return { ok: false, error: `Invalid gain on branch ${srcLabel} → ${tgtLabel} ("${edge.gain}"): ${msg}` };
    }
  }

  return { ok: true, data: { inputNode, outputNode, edgeExprs } };
}

export function cloneGraph(graph: SFGGraph): SFGGraph {
  return {
    nodes: graph.nodes.map((n) => ({ ...n })),
    edges: graph.edges.map((e) => ({ ...e }))
  };
}

/**
 * If the designated Input node has incoming feedback branches, Mason's Gain Formula
 * and node-elimination reduction require isolating a pure source node with zero in-degree.
 * We prepend a synthetic source node connected with unity gain (1) into the original input node.
 */
export function normalizeInputForSolving(graph: SFGGraph): {
  graph: SFGGraph;
  didNormalize: boolean;
  note?: string;
} {
  const inputNode = graph.nodes.find((n) => n.role === 'input');
  if (!inputNode) {
    return { graph: cloneGraph(graph), didNormalize: false };
  }
  const hasIncoming = graph.edges.some((e) => e.target === inputNode.id);
  if (!hasIncoming) {
    return { graph: cloneGraph(graph), didNormalize: false };
  }

  const baseId = '__src';
  let srcId = baseId;
  let suffix = 1;
  while (graph.nodes.some((n) => n.id === srcId)) {
    srcId = `${baseId}_${suffix++}`;
  }

  let edgeId = '__e_src';
  let eSuffix = 1;
  while (graph.edges.some((e) => e.id === edgeId)) {
    edgeId = `__e_src_${eSuffix++}`;
  }

  const srcNode: SFGNode = {
    id: srcId,
    label: `${inputNode.label}₀`,
    x: inputNode.x - 130,
    y: inputNode.y,
    role: 'input',
    synthetic: true,
    linear: inputNode.linear ?? true
  };

  const nextNodes: SFGNode[] = [
    srcNode,
    ...graph.nodes.map((n) => (n.id === inputNode.id ? { ...n, role: 'internal' as const } : { ...n }))
  ];
  const nextEdges: SFGEdge[] = [
    { id: edgeId, source: srcId, target: inputNode.id, gain: '1', curveOffset: 0 },
    ...graph.edges.map((e) => ({ ...e }))
  ];

  return {
    graph: { nodes: nextNodes, edges: nextEdges },
    didNormalize: true,
    note: `Input node "${inputNode.label}" has incoming branches, so a pure unity-gain source node (${srcNode.label} → ${inputNode.label}) was prepended.`
  };
}

/**
 * Recompute sensible curve offsets for visualization of reduced intermediate graphs
 * so parallel or antiparallel branches never overlap on the canvas.
 */
export function assignCleanCurveOffsets(edges: SFGEdge[]): SFGEdge[] {
  const byDirected = new Map<string, SFGEdge[]>();
  for (const e of edges) {
    const key = `${e.source}->${e.target}`;
    const list = byDirected.get(key) ?? [];
    list.push({ ...e });
    byDirected.set(key, list);
  }

  const result: SFGEdge[] = [];
  for (const [key, list] of byDirected) {
    const [src, tgt] = key.split('->');
    if (src === tgt) {
      list.forEach((e, i) => {
        e.curveOffset = i === 0 ? 0 : i * 38;
        result.push(e);
      });
      continue;
    }
    const hasReverse = byDirected.has(`${tgt}->${src}`);
    if (list.length === 1 && !hasReverse) {
      list[0].curveOffset = 0;
      result.push(list[0]);
    } else if (list.length === 1 && hasReverse) {
      // Curve both directions consistently to the right of their travel direction
      list[0].curveOffset = 46;
      result.push(list[0]);
    } else {
      const start = hasReverse ? 34 : -((list.length - 1) * 38) / 2;
      const step = 38;
      list.forEach((e, i) => {
        e.curveOffset = Math.round(start + i * step);
        result.push(e);
      });
    }
  }
  return result;
}
