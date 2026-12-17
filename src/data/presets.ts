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
        { id: 'nR', label: 'R', x: 90, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 265, y: 260, role: 'internal', linear: true },
        { id: 'n2', label: 'X2', x: 455, y: 260, role: 'internal', linear: true },
        { id: 'nY', label: 'Y', x: 645, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1' },
        { id: 'e3', source: 'n2', target: 'nY', gain: 'G2' },
        { id: 'e4', source: 'nY', target: 'n1', gain: '-H1' }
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
        { id: 'nR', label: 'R', x: 75, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 215, y: 260, role: 'internal', linear: true },
        { id: 'n2', label: 'X2', x: 365, y: 260, role: 'internal', linear: true },
        { id: 'n3', label: 'X3', x: 515, y: 260, role: 'internal', linear: true },
        { id: 'n4', label: 'X4', x: 665, y: 260, role: 'internal', linear: true },
        { id: 'nY', label: 'Y', x: 805, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1' },
        { id: 'e3', source: 'n2', target: 'n3', gain: 'G2' },
        { id: 'e4', source: 'n3', target: 'n4', gain: 'G3' },
        { id: 'e5', source: 'n4', target: 'nY', gain: '1' },
        { id: 'e6', source: 'n2', target: 'n1', gain: '-H1' },
        { id: 'e7', source: 'n4', target: 'n3', gain: '-H2' }
      ]
    }
  },
  {
    id: 'interlocking-multiloop',
    name: 'Interlocking Multi-Loop + Feedforward',
    subtitle: '2 forward paths, 4 loops, non-trivial Δ2',
    description:
      'Feedforward branch G5 bypasses the inner loop (X2 ⇄ X3), producing cofactor Δ2 = 1 + G2·H1 ≠ 1.',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 75, y: 270, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 215, y: 270, role: 'internal', linear: true },
        { id: 'n2', label: 'X2', x: 370, y: 270, role: 'internal', linear: true },
        { id: 'n3', label: 'X3', x: 525, y: 270, role: 'internal', linear: true },
        { id: 'n4', label: 'X4', x: 680, y: 270, role: 'internal', linear: true },
        { id: 'nY', label: 'Y', x: 825, y: 270, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1' },
        { id: 'e3', source: 'n2', target: 'n3', gain: 'G2' },
        { id: 'e4', source: 'n3', target: 'n4', gain: 'G3' },
        { id: 'e5', source: 'n4', target: 'nY', gain: 'G4' },
        { id: 'e6', source: 'n1', target: 'n4', gain: 'G5' },
        { id: 'e7', source: 'n3', target: 'n2', gain: '-H1' },
        { id: 'e8', source: 'n2', target: 'n1', gain: '-H2' },
        { id: 'e9', source: 'n4', target: 'n1', gain: '-H3' }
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
        { id: 'nR', label: 'R', x: 85, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 255, y: 260, role: 'internal', linear: true },
        { id: 'n2', label: 'X2', x: 475, y: 260, role: 'internal', linear: true },
        { id: 'nY', label: 'Y', x: 675, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1' },
        { id: 'e3', source: 'n1', target: 'n2', gain: 'G2' },
        { id: 'e4', source: 'n2', target: 'n2', gain: 'L1' },
        { id: 'e5', source: 'n2', target: 'nY', gain: 'G3' },
        { id: 'e6', source: 'nY', target: 'n1', gain: '-H1' }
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
        { id: 'nR', label: 'R(s)', x: 85, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'E', x: 255, y: 260, role: 'internal', linear: true },
        { id: 'n2', label: 'V', x: 460, y: 260, role: 'internal', linear: true },
        { id: 'nY', label: 'Y(s)', x: 665, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: 'K' },
        { id: 'e2', source: 'n1', target: 'n2', gain: '1/s' },
        { id: 'e3', source: 'n2', target: 'nY', gain: '1/s' },
        { id: 'e4', source: 'n2', target: 'n1', gain: '-a' },
        { id: 'e5', source: 'nY', target: 'n1', gain: '-b' }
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
        { id: 'nR', label: 'R', x: 85, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 235, y: 260, role: 'internal', linear: true },
        { id: 'n2', label: 'X2', x: 440, y: 125, role: 'internal', linear: false },
        { id: 'n3', label: 'X3', x: 440, y: 395, role: 'internal', linear: false },
        { id: 'nY', label: 'Y', x: 655, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: 'G1' },
        { id: 'e3', source: 'n1', target: 'n3', gain: 'G2' },
        { id: 'e4', source: 'n2', target: 'n3', gain: 'G3' },
        { id: 'e5', source: 'n3', target: 'n2', gain: 'G4' },
        { id: 'e6', source: 'n2', target: 'nY', gain: 'G5' },
        { id: 'e7', source: 'n3', target: 'nY', gain: 'G6' },
        { id: 'e8', source: 'nY', target: 'n1', gain: '-H1' }
      ]
    }
  },
  {
    id: 'parallel-velocity-feedback',
    name: 'Parallel + Velocity Feedback (s-Domain)',
    subtitle: 'T(s) = 400 / (s² + 16s + 400)',
    description:
      'Dual parallel gain blocks (10 || 10) feeding a 1/(s+12) and 20/s plant with inner velocity feedback (-0.2s) and outer unity negative feedback (-1).',
    graph: {
      nodes: [
        { id: 'nR', label: 'R', x: 75, y: 260, role: 'input', linear: true },
        { id: 'n1', label: 'X1', x: 185, y: 260, role: 'internal', linear: true, nodeKind: 'summing' },
        { id: 'n2', label: 'X2', x: 285, y: 260, role: 'internal', linear: true, nodeKind: 'takeoff' },
        { id: 'n3', label: 'X3', x: 465, y: 260, role: 'internal', linear: true, nodeKind: 'summing' },
        { id: 'n4', label: 'X4', x: 625, y: 260, role: 'internal', linear: true },
        { id: 'n5', label: 'X5', x: 780, y: 260, role: 'internal', linear: true, nodeKind: 'takeoff' },
        { id: 'nC', label: 'C', x: 885, y: 260, role: 'output', linear: true }
      ],
      edges: [
        { id: 'e1', source: 'nR', target: 'n1', gain: '1' },
        { id: 'e2', source: 'n1', target: 'n2', gain: '1' },
        { id: 'e3', source: 'n2', target: 'n3', gain: '10' },
        { id: 'e4', source: 'n2', target: 'n3', gain: '10', curveOffset: 92, manualCurve: true },
        { id: 'e5', source: 'n3', target: 'n4', gain: '1/(s+12)' },
        { id: 'e6', source: 'n4', target: 'n5', gain: '20/s' },
        { id: 'e7', source: 'n5', target: 'nC', gain: '1' },
        { id: 'e8', source: 'n5', target: 'n3', gain: '-0.2s', curveOffset: 108, manualCurve: true },
        { id: 'e9', source: 'n5', target: 'n1', gain: '-1', curveOffset: -115, manualCurve: true }
      ]
    }
  }
];
