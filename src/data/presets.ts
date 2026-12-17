import type { PresetDefinition } from '../types/graph';

export const PRESETS: PresetDefinition[] = [
  {
    id: 'canonical-feedback',
    name: 'Canonical Feedback Loop',
    subtitle: 'Classic closed-loop control system',
    description:
      'Standard negative-feedback plant G1·G2 with feedback sensor H1. Reduces to G1·G2 / (1 + G1·G2·H1).',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 90, y: 260, role: 'input' },
        { id: 'n1', label: 'X1', x: 260, y: 260, role: 'internal' },
        { id: 'n2', label: 'X2', x: 450, y: 260, role: 'internal' },
        { id: 'nY', label: 'Y', x: 640, y: 260, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1', curveOffset: 0 },
        { id: 'e3', source: 'n2', target: 'nY', gain: 'G2', curveOffset: 0 },
        { id: 'e4', source: 'nY', target: 'n1', gain: '-H1', curveOffset: 105 }
      ]
    }
  },
  {
    id: 'two-non-touching',
    name: 'Two Non-Touching Loops',
    subtitle: 'Cascaded loops demonstrating L1·L2',
    description:
      'Two disjoint feedback loops separated by forward gain G2, showcasing the +L1·L2 non-touching product in Δ.',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 75, y: 260, role: 'input' },
        { id: 'n1', label: 'X1', x: 205, y: 260, role: 'internal' },
        { id: 'n2', label: 'X2', x: 350, y: 260, role: 'internal' },
        { id: 'n3', label: 'X3', x: 495, y: 260, role: 'internal' },
        { id: 'n4', label: 'X4', x: 640, y: 260, role: 'internal' },
        { id: 'nY', label: 'Y', x: 775, y: 260, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1', curveOffset: 0 },
        { id: 'e3', source: 'n2', target: 'n3', gain: 'G2', curveOffset: 0 },
        { id: 'e4', source: 'n3', target: 'n4', gain: 'G3', curveOffset: 0 },
        { id: 'e5', source: 'n4', target: 'nY', gain: '1', curveOffset: 0 },
        { id: 'e6', source: 'n2', target: 'n1', gain: '-H1', curveOffset: 78 },
        { id: 'e7', source: 'n4', target: 'n3', gain: '-H2', curveOffset: 78 }
      ]
    }
  },
  {
    id: 'interlocking-multiloop',
    name: 'Interlocking Multi-Loop + Feedforward',
    subtitle: '2 forward paths, 3 loops, non-trivial Δ2',
    description:
      'Feedforward branch G5 bypasses the inner loop (X2 ⇄ X3), producing cofactor Δ2 = 1 + G2·H1 ≠ 1.',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 75, y: 270, role: 'input' },
        { id: 'n1', label: 'X1', x: 205, y: 270, role: 'internal' },
        { id: 'n2', label: 'X2', x: 350, y: 270, role: 'internal' },
        { id: 'n3', label: 'X3', x: 495, y: 270, role: 'internal' },
        { id: 'n4', label: 'X4', x: 640, y: 270, role: 'internal' },
        { id: 'nY', label: 'Y', x: 775, y: 270, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1', curveOffset: 0 },
        { id: 'e3', source: 'n2', target: 'n3', gain: 'G2', curveOffset: 0 },
        { id: 'e4', source: 'n3', target: 'n4', gain: 'G3', curveOffset: 0 },
        { id: 'e5', source: 'n4', target: 'nY', gain: 'G4', curveOffset: 0 },
        { id: 'e6', source: 'n1', target: 'n4', gain: 'G5', curveOffset: -155 },
        { id: 'e7', source: 'n3', target: 'n2', gain: '-H1', curveOffset: -86 },
        { id: 'e8', source: 'n2', target: 'n1', gain: '-H2', curveOffset: -86 },
        { id: 'e9', source: 'n4', target: 'n1', gain: '-H3', curveOffset: -175 }
      ]
    }
  },
  {
    id: 'parallel-selfloop',
    name: 'Parallel Branches & Self-Loop',
    subtitle: 'Parallel axiom + self-loop theorem',
    description:
      'Parallel branches G1, G2 feeding into node X2 with self-loop L1 and outer feedback -H1.',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 85, y: 260, role: 'input' },
        { id: 'n1', label: 'X1', x: 245, y: 260, role: 'internal' },
        { id: 'n2', label: 'X2', x: 465, y: 260, role: 'internal' },
        { id: 'nY', label: 'Y', x: 665, y: 260, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1', curveOffset: -52 },
        { id: 'e3', source: 'n1', target: 'n2', gain: 'G2', curveOffset: 52 },
        { id: 'e4', source: 'n2', target: 'n2', gain: 'L1', curveOffset: 0 },
        { id: 'e5', source: 'n2', target: 'nY', gain: 'G3', curveOffset: 0 },
        { id: 'e6', source: 'nY', target: 'n1', gain: '-H1', curveOffset: 125 }
      ]
    }
  },
  {
    id: 'integrator-laplace',
    name: '2nd-Order Laplace System',
    subtitle: 'Rational transfer function in s',
    description:
      'Double-integrator plant (1/s) with gain K, rate damping (-a), and position feedback (-b) simplifying to K / (s^2 + a*s + b).',
    graph: {
      nodes: [
        { id: 'nR', label: 'R(s)', x: 85, y: 260, role: 'input' },
        { id: 'n1', label: 'E', x: 245, y: 260, role: 'internal' },
        { id: 'n2', label: 'V', x: 445, y: 260, role: 'internal' },
        { id: 'nY', label: 'Y(s)', x: 645, y: 260, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: 'K', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: '1/s', curveOffset: 0 },
        { id: 'e3', source: 'n2', target: 'nY', gain: '1/s', curveOffset: 0 },
        { id: 'e4', source: 'n2', target: 'n1', gain: '-a', curveOffset: 78 },
        { id: 'e5', source: 'nY', target: 'n1', gain: '-b', curveOffset: 138 }
      ]
    }
  },
  {
    id: 'bridge-coupled',
    name: 'Cross-Coupled Bridge Network',
    subtitle: 'Star-Mesh / Node Substitution showcase',
    description:
      'Non-series-parallel bridge topology with bidirectional coupling (G3, G4) and outer feedback (-H1).',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 85, y: 260, role: 'input' },
        { id: 'n1', label: 'X1', x: 225, y: 260, role: 'internal' },
        { id: 'n2', label: 'X2', x: 420, y: 140, role: 'internal' },
        { id: 'n3', label: 'X3', x: 420, y: 380, role: 'internal' },
        { id: 'nY', label: 'Y', x: 635, y: 260, role: 'output' }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1', curveOffset: 0 },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1', curveOffset: 0 },
        { id: 'e3', source: 'n1', target: 'n3', gain: 'G2', curveOffset: 0 },
        { id: 'e4', source: 'n2', target: 'n3', gain: 'G3', curveOffset: 38 },
        { id: 'e5', source: 'n3', target: 'n2', gain: 'G4', curveOffset: 38 },
        { id: 'e6', source: 'n2', target: 'nY', gain: 'G5', curveOffset: 0 },
        { id: 'e7', source: 'n3', target: 'nY', gain: 'G6', curveOffset: 0 },
        { id: 'e8', source: 'nY', target: 'n1', gain: '-H1', curveOffset: 185 }
      ]
    }
  }
];
