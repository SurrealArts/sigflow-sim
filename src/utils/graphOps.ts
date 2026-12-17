import type { SFGEdge, SFGGraph, SFGNode } from '../types/graph';

function makeId(prefix: string, existing: Set<string>): string {
  let candidate = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  while (existing.has(candidate)) {
    candidate = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }
  return candidate;
}

export function createBlankGraph(): SFGGraph {
  return { nodes: [], edges: [] };
}

export function nextNodeLabel(nodes: SFGNode[], prefix = 'X'): string {
  const used = new Set(nodes.map((n) => n.label));
  let idx = 1;
  while (used.has(`${prefix}${idx}`)) idx++;
  return `${prefix}${idx}`;
}

export function nextGainSymbol(edges: SFGEdge[], prefix = 'G'): string {
  const used = new Set(edges.map((e) => e.gain.trim()));
  let idx = 1;
  while (used.has(`${prefix}${idx}`)) idx++;
  return `${prefix}${idx}`;
}

export function spawnNodeOnCanvas(
  graph: SFGGraph,
  x: number,
  y: number
): { graph: SFGGraph; createdNodeId: string; label: string } {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const id = makeId('n', nodeIds);
  const hasInput = graph.nodes.some((n) => n.role === 'input');
  const hasOutput = graph.nodes.some((n) => n.role === 'output');

  let role: SFGNode['role'] = 'internal';
  let label: string;
  let linear = false;

  if (!hasInput) {
    role = 'input';
    label = graph.nodes.some((n) => n.label === 'R') ? nextNodeLabel(graph.nodes) : 'R';
    linear = true;
  } else if (!hasOutput) {
    role = 'output';
    label = graph.nodes.some((n) => n.label === 'Y') ? nextNodeLabel(graph.nodes) : 'Y';
    linear = true;
  } else {
    label = nextNodeLabel(graph.nodes);
  }

  const newNode: SFGNode = { id, label, x, y, role, linear };
  return {
    graph: {
      nodes: [...graph.nodes, newNode],
      edges: graph.edges.map((e) => ({ ...e }))
    },
    createdNodeId: id,
    label
  };
}

export function spawnBlockOnCanvas(
  graph: SFGGraph,
  x: number,
  y: number
): { graph: SFGGraph; createdEdgeId: string; gain: string } {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));
  const gain = nextGainSymbol(graph.edges, 'G');
  const eId = makeId('e', edgeIds);

  if (graph.nodes.length === 0) {
    const nR: SFGNode = { id: 'nR', label: 'R', x: x - 115, y, role: 'input', linear: true };
    const nY: SFGNode = { id: 'nY', label: 'Y', x: x + 115, y, role: 'output', linear: true };
    const edge: SFGEdge = { id: eId, source: nR.id, target: nY.id, gain };
    return {
      graph: { nodes: [nR, nY], edges: [edge] },
      createdEdgeId: eId,
      gain
    };
  }

  const linearNodes = graph.nodes.filter((n) => n.linear !== false);
  const avgY =
    linearNodes.length > 0
      ? Math.round(linearNodes.reduce((acc, n) => acc + n.y, 0) / linearNodes.length)
      : y;
  const nearSpine = linearNodes.length > 0 && Math.abs(y - avgY) < 60;
  const spawnY = nearSpine ? avgY : y;

  const hasInput = graph.nodes.some((n) => n.role === 'input');
  const hasOutput = graph.nodes.some((n) => n.role === 'output');

  const idA = makeId('n', nodeIds);
  nodeIds.add(idA);
  const idB = makeId('n', nodeIds);

  const labelA = !hasInput && !graph.nodes.some((n) => n.label === 'R') ? 'R' : nextNodeLabel(graph.nodes);
  const nA: SFGNode = {
    id: idA,
    label: labelA,
    x: x - 80,
    y: spawnY,
    role: !hasInput ? 'input' : 'internal',
    linear: !hasInput || nearSpine
  };

  const tempNodes = [...graph.nodes, nA];
  const labelB =
    !hasOutput && !tempNodes.some((n) => n.label === 'Y') ? 'Y' : nextNodeLabel(tempNodes);
  const nB: SFGNode = {
    id: idB,
    label: labelB,
    x: x + 80,
    y: spawnY,
    role: !hasOutput ? 'output' : 'internal',
    linear: !hasOutput || nearSpine
  };

  const edge: SFGEdge = { id: eId, source: idA, target: idB, gain };
  return {
    graph: {
      nodes: [...graph.nodes, nA, nB],
      edges: [...graph.edges, edge]
    },
    createdEdgeId: eId,
    gain
  };
}

export function expandNodeToBlock(
  graph: SFGGraph,
  nodeId: string
): { graph: SFGGraph; createdEdgeId: string; gain: string } | null {
  const targetNode = graph.nodes.find((n) => n.id === nodeId);
  if (!targetNode) return null;

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));
  const newNodeId = makeId('n', nodeIds);
  const newEdgeId = makeId('e', edgeIds);
  const gain = nextGainSymbol(graph.edges, 'G');
  const freshLabel = nextNodeLabel(graph.nodes);

  const wasOutput = targetNode.role === 'output';

  const leftNode: SFGNode = {
    ...targetNode,
    x: Math.round(targetNode.x - 65),
    label: wasOutput ? freshLabel : targetNode.label,
    role: wasOutput ? 'internal' : targetNode.role
  };

  const rightNode: SFGNode = {
    id: newNodeId,
    label: wasOutput ? targetNode.label : freshLabel,
    x: Math.round(targetNode.x + 65),
    y: targetNode.y,
    role: wasOutput ? 'output' : 'internal',
    linear: targetNode.linear
  };

  const nextEdges = graph.edges.map((e) => {
    if (e.source === nodeId && e.target === nodeId) {
      // Self-loop becomes feedback around the new block
      return { ...e, source: newNodeId, target: nodeId, manualCurve: undefined, curveOffset: undefined };
    }
    if (e.source === nodeId) {
      return { ...e, source: newNodeId };
    }
    return { ...e };
  });

  nextEdges.push({
    id: newEdgeId,
    source: nodeId,
    target: newNodeId,
    gain
  });

  return {
    graph: {
      nodes: [...graph.nodes.map((n) => (n.id === nodeId ? leftNode : { ...n })), rightNode],
      edges: nextEdges
    },
    createdEdgeId: newEdgeId,
    gain
  };
}

export function collapseBlockToNode(
  graph: SFGGraph,
  edgeId: string
): { graph: SFGGraph; survivingNodeId: string } | null {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge || edge.source === edge.target) return null;

  const src = graph.nodes.find((n) => n.id === edge.source);
  const tgt = graph.nodes.find((n) => n.id === edge.target);
  if (!src || !tgt) return null;

  if (
    (src.role === 'input' && tgt.role === 'output') ||
    (src.role === 'output' && tgt.role === 'input')
  ) {
    return null;
  }

  // Prefer keeping whichever endpoint is input or output
  const keep = tgt.role === 'input' || tgt.role === 'output' ? tgt : src;
  const drop = keep.id === src.id ? tgt : src;

  const mergedNode: SFGNode = {
    ...keep,
    x: Math.round((src.x + tgt.x) / 2),
    y: Math.round((src.y + tgt.y) / 2),
    linear: src.linear !== false || tgt.linear !== false
  };

  const nextNodes = graph.nodes
    .filter((n) => n.id !== drop.id)
    .map((n) => (n.id === keep.id ? mergedNode : { ...n }));

  const nextEdges = graph.edges
    .filter((e) => e.id !== edgeId)
    .map((e) => ({
      ...e,
      source: e.source === drop.id ? keep.id : e.source,
      target: e.target === drop.id ? keep.id : e.target,
      manualCurve: undefined,
      curveOffset: undefined
    }));

  return {
    graph: { nodes: nextNodes, edges: nextEdges },
    survivingNodeId: keep.id
  };
}

export function toggleEdgeWireOrBlock(
  graph: SFGGraph,
  edgeId: string
): { graph: SFGGraph; nextGain: string } | null {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return null;

  const isUnity = edge.gain.trim() === '1';
  const nextGain = isUnity ? nextGainSymbol(graph.edges, 'G') : '1';
  return {
    graph: {
      nodes: graph.nodes.map((n) => ({ ...n })),
      edges: graph.edges.map((e) => (e.id === edgeId ? { ...e, gain: nextGain } : { ...e }))
    },
    nextGain
  };
}

export function spawnSummingJunction(
  graph: SFGGraph,
  x: number,
  y: number
): { graph: SFGGraph; createdNodeId: string; label: string } {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const id = makeId('n', nodeIds);
  const label = nextNodeLabel(graph.nodes, 'X');

  const linearNodes = graph.nodes.filter((n) => n.linear !== false);
  const avgY =
    linearNodes.length > 0
      ? Math.round(linearNodes.reduce((acc, n) => acc + n.y, 0) / linearNodes.length)
      : y;
  const nearSpine = linearNodes.length > 0 && Math.abs(y - avgY) < 60;
  const spawnY = nearSpine ? avgY : y;

  const newNode: SFGNode = {
    id,
    label,
    x,
    y: spawnY,
    role: 'internal',
    linear: nearSpine,
    nodeKind: 'summing'
  };

  return {
    graph: {
      nodes: [...graph.nodes, newNode],
      edges: graph.edges.map((e) => ({ ...e }))
    },
    createdNodeId: id,
    label
  };
}

export function flipEdgeGainSign(rawGain: string): string {
  const trimmed = rawGain.trim();
  if (!trimmed) return '-1';

  const hasTopLevelAddSub = (expr: string): boolean => {
    let depth = 0;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (ch === '+' || ch === '-') && i > 0) {
        return true;
      }
    }
    return false;
  };

  if (trimmed.startsWith('-(') && trimmed.endsWith(')')) {
    let depth = 0;
    let closesAtEnd = true;
    for (let i = 1; i < trimmed.length; i++) {
      if (trimmed[i] === '(') depth++;
      else if (trimmed[i] === ')') depth--;
      if (depth === 0 && i < trimmed.length - 1) {
        closesAtEnd = false;
        break;
      }
    }
    if (closesAtEnd) {
      return trimmed.slice(2, -1).trim();
    }
  }

  if (trimmed.startsWith('-')) {
    const rest = trimmed.slice(1).trim();
    if (!hasTopLevelAddSub(rest)) {
      return rest;
    }
    return `-(${trimmed})`;
  }

  if (hasTopLevelAddSub(trimmed)) {
    return `-(${trimmed})`;
  }
  return `-${trimmed}`;
}

export function insertNodeOnEdge(
  graph: SFGGraph,
  edgeId: string,
  x: number,
  y: number,
  nodeKind: 'summing' | 'takeoff'
): { graph: SFGGraph; createdNodeId: string; label: string } | null {
  const edge = graph.edges.find((e) => e.id === edgeId);
  if (!edge) return null;

  const src = graph.nodes.find((n) => n.id === edge.source);
  const tgt = graph.nodes.find((n) => n.id === edge.target);
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));

  const newId = makeId('n', nodeIds);
  const label = nextNodeLabel(graph.nodes, 'X');
  const linear = Boolean(
    src && tgt && src.linear !== false && tgt.linear !== false && Math.abs(src.y - tgt.y) < 35
  );
  const nodeY = linear && src && tgt ? Math.round((src.y + tgt.y) / 2) : Math.round(y);
  const nodeX =
    src && tgt && Math.abs(tgt.x - src.x) > 80
      ? Math.max(Math.min(src.x, tgt.x) + 36, Math.min(Math.max(src.x, tgt.x) - 36, Math.round(x)))
      : Math.round(x);

  const newNode: SFGNode = {
    id: newId,
    label,
    x: nodeX,
    y: nodeY,
    role: 'internal',
    linear,
    nodeKind
  };

  const eAId = makeId('e', edgeIds);
  edgeIds.add(eAId);
  const eBId = makeId('e', edgeIds);

  const eA: SFGEdge =
    nodeKind === 'summing'
      ? { id: eAId, source: edge.source, target: newId, gain: '1' }
      : { id: eAId, source: edge.source, target: newId, gain: edge.gain };
  const eB: SFGEdge =
    nodeKind === 'summing'
      ? { id: eBId, source: newId, target: edge.target, gain: edge.gain }
      : { id: eBId, source: newId, target: edge.target, gain: '1' };

  return {
    graph: {
      nodes: [...graph.nodes.map((n) => ({ ...n })), newNode],
      edges: [...graph.edges.filter((e) => e.id !== edgeId).map((e) => ({ ...e })), eA, eB]
    },
    createdNodeId: newId,
    label
  };
}

export function swapInputOutputRoles(graph: SFGGraph): SFGGraph {
  const input = graph.nodes.find((n) => n.role === 'input');
  const output = graph.nodes.find((n) => n.role === 'output');
  if (!input || !output) return graph;

  return {
    nodes: graph.nodes.map((n) => {
      if (n.id === input.id) {
        return { ...n, role: 'output' };
      }
      if (n.id === output.id) {
        return { ...n, role: 'input' };
      }
      return { ...n };
    }),
    edges: graph.edges.map((e) => ({
      ...e,
      source: e.target,
      target: e.source,
      manualCurve: undefined,
      curveOffset: undefined
    }))
  };
}
