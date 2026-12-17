import { describe, expect, it } from 'vitest';
import {
  collapseBlockToNode,
  createBlankGraph,
  expandNodeToBlock,
  insertNodeOnEdge,
  spawnBlockOnCanvas,
  spawnNodeOnCanvas,
  swapInputOutputRoles,
  toggleEdgeWireOrBlock
} from '../../utils/graphOps';
import { routeGraphEdges } from '../../utils/routing';
import { parseExpr, ratEqual } from '../cas';
import { solveByMason } from '../mason';
import { DEFAULT_PHYSICS_CONFIG, createPhysicsBodies, stepPhysics } from '../physics';
import { solveByReduction } from '../reduction';

describe('Blank diagram, block spawning, and swap/convert operations', () => {
  it('handles blank graph safely across solvers, router, and physics', () => {
    const blank = createBlankGraph();
    expect(blank.nodes).toHaveLength(0);
    expect(blank.edges).toHaveLength(0);

    expect(solveByReduction(blank).ok).toBe(false);
    expect(solveByMason(blank).ok).toBe(false);
    expect(routeGraphEdges(blank, 'block').routedEdges).toHaveLength(0);

    const phys = stepPhysics(
      blank.nodes,
      blank.edges,
      createPhysicsBodies(blank.nodes),
      null,
      null,
      DEFAULT_PHYSICS_CONFIG
    );
    expect(phys.isSettled).toBe(true);
  });

  it('spawns a complete solvable block R --G1--> Y on blank canvas, and internal blocks thereafter', () => {
    const blank = createBlankGraph();
    const first = spawnBlockOnCanvas(blank, 300, 260);
    expect(first.graph.nodes).toHaveLength(2);
    expect(first.graph.edges).toHaveLength(1);
    expect(first.gain).toBe('G1');

    const red = solveByReduction(first.graph);
    const mason = solveByMason(first.graph);
    expect(red.ok && mason.ok).toBe(true);
    expect(ratEqual(red.finalExpr!, parseExpr('G1'))).toBe(true);

    const second = spawnBlockOnCanvas(first.graph, 500, 400);
    expect(second.graph.nodes).toHaveLength(4);
    expect(second.graph.edges).toHaveLength(2);
    expect(second.gain).toBe('G2');
  });

  it('spawns Input R, Output Y, and internal X nodes sequentially in Node mode', () => {
    const blank = createBlankGraph();
    const s1 = spawnNodeOnCanvas(blank, 100, 200);
    expect(s1.graph.nodes[0].role).toBe('input');
    expect(s1.label).toBe('R');

    const s2 = spawnNodeOnCanvas(s1.graph, 300, 200);
    expect(s2.graph.nodes[1].role).toBe('output');
    expect(s2.label).toBe('Y');

    const s3 = spawnNodeOnCanvas(s2.graph, 200, 200);
    expect(s3.graph.nodes[2].role).toBe('internal');
    expect(s3.label).toBe('X1');
  });

  it('expands a node into a [G] block while preserving connectivity and self-loops', () => {
    const graph = {
      nodes: [
        { id: 'R', label: 'R', x: 100, y: 200, role: 'input' as const, linear: true },
        { id: 'X1', label: 'X1', x: 250, y: 200, role: 'internal' as const, linear: true },
        { id: 'Y', label: 'Y', x: 400, y: 200, role: 'output' as const, linear: true }
      ],
      edges: [
        { id: 'e1', source: 'R', target: 'X1', gain: '1' },
        { id: 'e2', source: 'X1', target: 'X1', gain: 'L1' },
        { id: 'e3', source: 'X1', target: 'Y', gain: 'G1' }
      ]
    };

    const expanded = expandNodeToBlock(graph, 'X1')!;
    expect(expanded).not.toBeNull();
    expect(expanded.graph.nodes).toHaveLength(4);
    expect(expanded.graph.edges).toHaveLength(4);
    expect(expanded.gain).toBe('G2');

    // Original transfer function was G1 / (1 - L1); after expanding X1 with G2, it becomes G1*G2 / (1 - L1*G2)
    const red = solveByReduction(expanded.graph);
    const mason = solveByMason(expanded.graph);
    expect(red.ok && mason.ok).toBe(true);
    expect(ratEqual(red.finalExpr!, parseExpr('(G1*G2)/(1 - L1*G2)'))).toBe(true);
  });

  it('collapses an internal block back into a node and refuses merging Input with Output directly', () => {
    const twoNode = spawnBlockOnCanvas(createBlankGraph(), 200, 200).graph;
    expect(collapseBlockToNode(twoNode, twoNode.edges[0].id)).toBeNull();

    const chain = expandNodeToBlock(twoNode, 'nR')!.graph;
    const midEdge = chain.edges.find((e) => e.source === 'nR')!;
    const collapsed = collapseBlockToNode(chain, midEdge.id)!;
    expect(collapsed).not.toBeNull();
    expect(collapsed.graph.nodes).toHaveLength(2);
    expect(collapsed.graph.edges).toHaveLength(1);
  });

  it('toggles between Wire (1) and Block [G], and swaps IN <-> OUT roles with flow reversal', () => {
    const g = expandNodeToBlock(spawnBlockOnCanvas(createBlankGraph(), 200, 200).graph, 'nR')!.graph;
    const eid = g.edges[0].id;

    const wired = toggleEdgeWireOrBlock(g, eid)!;
    expect(wired.nextGain).toBe('1');

    const blocked = toggleEdgeWireOrBlock(wired.graph, eid)!;
    expect(blocked.nextGain).toBe('G1');

    const swapped = swapInputOutputRoles(blocked.graph);
    const r = swapped.nodes.find((n) => n.id === 'nR')!;
    const y = swapped.nodes.find((n) => n.id === 'nY')!;
    expect(r.role).toBe('output');
    expect(y.role).toBe('input');
    // Still solvable from new Input (Y) to new Output (R)!
    const red = solveByReduction(swapped);
    const mason = solveByMason(swapped);
    expect(red.ok && mason.ok).toBe(true);
    expect(ratEqual(red.finalExpr!, parseExpr('G1*G2'))).toBe(true);
  });

  it('inserts inline summing junctions and takeoff points onto existing edges cleanly', () => {
    const start = spawnBlockOnCanvas(createBlankGraph(), 300, 260).graph;
    const sumRes = insertNodeOnEdge(start, start.edges[0].id, 220, 270, 'summing')!;
    expect(sumRes).not.toBeNull();
    const sumNode = sumRes.graph.nodes.find((n) => n.id === sumRes.createdNodeId)!;
    expect(sumNode.nodeKind).toBe('summing');
    expect(sumNode.y).toBe(260);
    expect(sumRes.graph.edges).toHaveLength(2);
    expect(sumRes.graph.edges[0].gain).toBe('1');
    expect(sumRes.graph.edges[1].gain).toBe('G1');

    const wireId = sumRes.graph.edges[0].id;
    const takeRes = insertNodeOnEdge(sumRes.graph, wireId, 160, 255, 'takeoff')!;
    expect(takeRes.graph.nodes.find((n) => n.id === takeRes.createdNodeId)?.nodeKind).toBe('takeoff');
    expect(takeRes.graph.edges).toHaveLength(3);
  });
});
