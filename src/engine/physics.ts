import type { SFGEdge, SFGNode } from '../types/graph';
import { computeTopologicalLayers } from '../utils/geometry';

export interface PhysicsBody {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface PhysicsConfig {
  spineY: number;
  springK: number;
  railK: number;
  repelK: number;
  damping: number;
  restLength: number;
  minLinearDx: number;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  spineY: 260,
  springK: 0.075,
  railK: 0.28,
  repelK: 2600,
  damping: 0.74,
  restLength: 175,
  minLinearDx: 120
};

export function computeSpineY(nodes: SFGNode[]): number {
  const linear = nodes.filter((n) => n.linear !== false);
  if (linear.length === 0) return 260;
  return linear.reduce((acc, n) => acc + n.y, 0) / linear.length;
}

export function createPhysicsBodies(nodes: SFGNode[]): PhysicsBody[] {
  return nodes.map((n) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    vx: 0,
    vy: 0
  }));
}

export function syncPhysicsBodies(prev: PhysicsBody[], nodes: SFGNode[]): PhysicsBody[] {
  const prevMap = new Map(prev.map((b) => [b.id, b]));
  return nodes.map((n) => {
    const old = prevMap.get(n.id);
    if (old) {
      return { id: n.id, x: n.x, y: n.y, vx: old.vx, vy: old.vy };
    }
    return { id: n.id, x: n.x, y: n.y, vx: 0, vy: 0 };
  });
}

export function stepPhysics(
  nodes: SFGNode[],
  edges: SFGEdge[],
  bodies: PhysicsBody[],
  draggedNodeId: string | null,
  draggedPos: { x: number; y: number } | null,
  config: PhysicsConfig
): {
  nextNodes: SFGNode[];
  nextBodies: PhysicsBody[];
  nextSpineY: number;
  kineticEnergy: number;
  isSettled: boolean;
} {
  if (nodes.length === 0) {
    return {
      nextNodes: [],
      nextBodies: [],
      nextSpineY: config.spineY,
      kineticEnergy: 0,
      isSettled: true
    };
  }

  const layers = computeTopologicalLayers({ nodes, edges });
  const bodyMap = new Map<string, PhysicsBody>();
  const nextBodies: PhysicsBody[] = bodies.map((b) => {
    const clone = { ...b };
    bodyMap.set(clone.id, clone);
    return clone;
  });

  // Ensure every node has a body
  for (const n of nodes) {
    if (!bodyMap.has(n.id)) {
      const nb = { id: n.id, x: n.x, y: n.y, vx: 0, vy: 0 };
      nextBodies.push(nb);
      bodyMap.set(n.id, nb);
    }
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const forces = new Map<string, { fx: number; fy: number }>();
  for (const n of nodes) forces.set(n.id, { fx: 0, fy: 0 });

  // Update spineY if dragging a linear node vertically
  let nextSpineY = config.spineY;
  if (draggedNodeId && draggedPos) {
    const draggedBody = bodyMap.get(draggedNodeId);
    const draggedNode = nodeMap.get(draggedNodeId);
    if (draggedBody) {
      draggedBody.x = draggedPos.x;
      draggedBody.y = draggedPos.y;
      draggedBody.vx = 0;
      draggedBody.vy = 0;
    }
    if (draggedNode && draggedNode.linear !== false) {
      nextSpineY = config.spineY + (draggedPos.y - config.spineY) * 0.25;
    }
  }

  // 1. Hooke's Law springs along edges
  for (const e of edges) {
    if (e.source === e.target) continue;
    const bA = bodyMap.get(e.source);
    const bB = bodyMap.get(e.target);
    if (!bA || !bB) continue;

    const lA = layers.get(e.source) ?? 0;
    const lB = layers.get(e.target) ?? 0;
    const span = Math.max(1, Math.abs(lB - lA));
    const k = span > 1 ? config.springK * 0.2 : config.springK;
    const targetLen = span * config.restLength;

    const dx = bB.x - bA.x;
    const dy = bB.y - bA.y;
    const dist = Math.hypot(dx, dy) || 1;
    const stretch = dist - targetLen;
    const f = stretch * k;
    const fx = (dx / dist) * f;
    const fy = (dy / dist) * f;

    const fA = forces.get(e.source)!;
    const fB = forces.get(e.target)!;
    fA.fx += fx;
    fA.fy += fy;
    fB.fx -= fx;
    fB.fy -= fy;
  }

  // 2. Linear Spine Rail & Ordering forces
  const linearNodes = nodes
    .filter((n) => n.linear !== false)
    .sort((a, b) => {
      const la = layers.get(a.id) ?? 0;
      const lb = layers.get(b.id) ?? 0;
      if (la !== lb) return la - lb;
      return a.x - b.x;
    });

  for (const n of linearNodes) {
    const b = bodyMap.get(n.id)!;
    const f = forces.get(n.id)!;
    f.fy += (nextSpineY - b.y) * config.railK;
  }

  for (let i = 0; i < linearNodes.length - 1; i++) {
    const nA = linearNodes[i];
    const nB = linearNodes[i + 1];
    const bA = bodyMap.get(nA.id)!;
    const bB = bodyMap.get(nB.id)!;
    const dx = bB.x - bA.x;
    const targetDx = config.restLength;
    const diff = dx - targetDx;
    // Strong enforcement if closer than minLinearDx, gentle spacing otherwise
    const kOrder = dx < config.minLinearDx ? 0.22 : 0.055;
    const fx = diff * kOrder;
    forces.get(nA.id)!.fx += fx;
    forces.get(nB.id)!.fx -= fx;
  }

  // 3. Pairwise node repulsion (prevents overlap and keeps off-spine nodes crisp)
  const repelRadius = 155;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const nA = nodes[i];
      const nB = nodes[j];
      const bA = bodyMap.get(nA.id)!;
      const bB = bodyMap.get(nB.id)!;
      let dx = bB.x - bA.x;
      let dy = bB.y - bA.y;
      let dist = Math.hypot(dx, dy);
      if (dist < 1) {
        dx = 0;
        dy = j % 2 === 0 ? 1 : -1;
        dist = 1;
      }
      if (dist < repelRadius) {
        const strength = (config.repelK / (dist * dist + 140)) * ((repelRadius - dist) / repelRadius);
        const rx = (dx / dist) * strength;
        const ry = (dy / dist) * strength;
        forces.get(nA.id)!.fx -= rx;
        forces.get(nA.id)!.fy -= ry;
        forces.get(nB.id)!.fx += rx;
        forces.get(nB.id)!.fy += ry;
      }
    }
  }

  // 4. Integrate velocities & positions
  let kineticEnergy = 0;
  const maxSpeed = 20;

  for (const b of nextBodies) {
    if (b.id === draggedNodeId && draggedPos) {
      continue;
    }
    const f = forces.get(b.id)!;
    b.vx = (b.vx + f.fx) * config.damping;
    b.vy = (b.vy + f.fy) * config.damping;

    const speed = Math.hypot(b.vx, b.vy);
    if (speed > maxSpeed) {
      b.vx = (b.vx / speed) * maxSpeed;
      b.vy = (b.vy / speed) * maxSpeed;
    }

    b.x += b.vx;
    b.y += b.vy;
    kineticEnergy += b.vx * b.vx + b.vy * b.vy;
  }

  const nextNodes = nodes.map((n) => {
    const b = bodyMap.get(n.id)!;
    return {
      ...n,
      x: b.x,
      y: b.y
    };
  });

  const isSettled = !draggedNodeId && kineticEnergy < 0.03;

  return {
    nextNodes,
    nextBodies,
    nextSpineY,
    kineticEnergy,
    isSettled
  };
}
