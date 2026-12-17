import type { SFGEdge, SFGNode } from '../types/graph';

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
  springK: 0.042,
  railK: 0.14,
  repelK: 2200,
  damping: 0.82,
  restLength: 175,
  minLinearDx: 125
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
  config: PhysicsConfig,
  dtScale = 1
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

  const dt = Math.max(0.25, Math.min(1.6, dtScale));
  const bodyMap = new Map<string, PhysicsBody>();
  const nextBodies: PhysicsBody[] = bodies.map((b) => {
    const clone = { ...b };
    bodyMap.set(clone.id, clone);
    return clone;
  });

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
      const follow = 1 - Math.pow(0.84, dt);
      nextSpineY = config.spineY + (draggedPos.y - config.spineY) * follow;
    }
  }

  // 1. Linear Spine Rail & soft minimum-separation cushion (never skews user-positioned triangles/loops)
  const linearNodes = nodes
    .filter((n) => n.linear !== false)
    .sort((a, b) => {
      const ax = bodyMap.get(a.id)?.x ?? a.x;
      const bx = bodyMap.get(b.id)?.x ?? b.x;
      if (Math.abs(ax - bx) > 1e-3) return ax - bx;
      const roleOrder = (r: SFGNode['role']) => (r === 'input' ? 0 : r === 'output' ? 2 : 1);
      return roleOrder(a.role) - roleOrder(b.role);
    });

  for (const n of linearNodes) {
    const b = bodyMap.get(n.id)!;
    const f = forces.get(n.id)!;
    f.fy += (nextSpineY - b.y) * config.railK;
  }

  // Keep linear nodes from crowding inside minLinearDx without pulling already-spaced nodes
  for (let i = 0; i < linearNodes.length - 1; i++) {
    const nA = linearNodes[i];
    const nB = linearNodes[i + 1];
    const bA = bodyMap.get(nA.id)!;
    const bB = bodyMap.get(nB.id)!;
    const dx = bB.x - bA.x;
    if (dx < config.minLinearDx) {
      const overlap = config.minLinearDx - dx;
      const fx = Math.min(10, overlap * 0.11);
      forces.get(nA.id)!.fx -= fx;
      forces.get(nB.id)!.fx += fx;
    }
  }

  // 2. Subtle elastic neighbor nudge only while actively dragging a linear node
  if (draggedNodeId && draggedPos) {
    const draggedNode = nodeMap.get(draggedNodeId);
    if (draggedNode && draggedNode.linear !== false) {
      for (const e of edges) {
        if (e.source === e.target) continue;
        const otherId =
          e.source === draggedNodeId ? e.target : e.target === draggedNodeId ? e.source : null;
        if (!otherId) continue;
        const otherNode = nodeMap.get(otherId);
        if (!otherNode || otherNode.linear === false) continue;
        const bDrag = bodyMap.get(draggedNodeId)!;
        const bOther = bodyMap.get(otherId)!;
        const dx = bDrag.x - bOther.x;
        if (Math.abs(dx) < config.minLinearDx * 0.85) {
          const dir = dx >= 0 ? -1 : 1;
          forces.get(otherId)!.fx += dir * 1.4;
        }
      }
    }
  }

  // 3. Tight anti-overlap repulsion only when nodes physically overlap (< 78px)
  const repelRadius = 78;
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
        dx = j % 2 === 0 ? 1 : -1;
        dy = 0;
        dist = 1;
      }
      if (dist < repelRadius) {
        const strength =
          (1400 / (dist * dist + 140)) * ((repelRadius - dist) / repelRadius);
        const rx = (dx / dist) * strength;
        const ry = (dy / dist) * strength;
        forces.get(nA.id)!.fx -= rx;
        forces.get(nA.id)!.fy -= ry;
        forces.get(nB.id)!.fx += rx;
        forces.get(nB.id)!.fy += ry;
      }
    }
  }

  // 4. Frame-rate independent damped integration with deadzone
  let kineticEnergy = 0;
  const maxSpeed = 16;
  const damp = Math.pow(config.damping, dt);

  for (const b of nextBodies) {
    if (b.id === draggedNodeId && draggedPos) {
      continue;
    }
    const f = forces.get(b.id)!;
    b.vx = (b.vx + f.fx * dt) * damp;
    b.vy = (b.vy + f.fy * dt) * damp;

    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 0.045) {
      b.vx = 0;
      b.vy = 0;
    } else if (speed > maxSpeed) {
      b.vx = (b.vx / speed) * maxSpeed;
      b.vy = (b.vy / speed) * maxSpeed;
    }

    b.x += b.vx * dt;
    b.y += b.vy * dt;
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

  const isSettled = !draggedNodeId && kineticEnergy < 0.015;

  return {
    nextNodes,
    nextBodies,
    nextSpineY,
    kineticEnergy,
    isSettled
  };
}
