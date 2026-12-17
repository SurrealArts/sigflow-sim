export type NodeRole = 'input' | 'output' | 'internal';
export type DiagramViewMode = 'block' | 'sfg';
export type NodeVisualKind = 'auto' | 'summing' | 'takeoff';

export interface SFGNode {
  id: string;
  label: string;
  x: number;
  y: number;
  role: NodeRole;
  synthetic?: boolean;
  /** When true, node stays aligned to the horizontal linear spine in physics & auto-layout. */
  linear?: boolean;
  /** Optional explicit visual symbol in Block Diagram mode ('auto' infers from topology). */
  nodeKind?: NodeVisualKind;
}

export interface SFGEdge {
  id: string;
  source: string;
  target: string;
  gain: string;
  /** Perpendicular curve offset in px (or loop tilt for self-loops). */
  curveOffset?: number;
  /** True when user manually adjusted curveOffset; otherwise reactive router chooses clearance. */
  manualCurve?: boolean;
}

export interface SFGGraph {
  nodes: SFGNode[];
  edges: SFGEdge[];
}

export type MonomialMap = Map<string, number>;
/** Multivariate polynomial over Z: monomial key ("G1:1|H1:1", or "" for constant) -> bigint coeff */
export type Poly = Map<string, bigint>;

export interface RationalExpr {
  num: Poly;
  den: Poly;
}

export type AxiomKind =
  | 'initial'
  | 'normalize-input'
  | 'dead-branch'
  | 'parallel'
  | 'self-loop'
  | 'series'
  | 'feedback'
  | 'move-pickoff'
  | 'move-summing'
  | 'node-substitution';

export interface StepHighlight {
  nodeIds: string[];
  edgeIds: string[];
}

export interface ReductionStep {
  stepIndex: number;
  axiom: AxiomKind;
  title: string;
  theoremRule: string;
  description: string;
  formulaLatex: string;
  graphBefore: SFGGraph;
  graphAfter: SFGGraph;
  highlightBefore: StepHighlight;
  highlightAfter: StepHighlight;
}

export interface ReductionResult {
  ok: boolean;
  error?: string;
  steps: ReductionStep[];
  finalGain?: string;
  finalLatex?: string;
  finalExpr?: RationalExpr;
}

export interface MasonPath {
  id: string;
  label: string;
  nodeIds: string[];
  edgeIds: string[];
  gainText: string;
  gainLatex: string;
  expr: RationalExpr;
}

export interface MasonLoop {
  id: string;
  label: string;
  nodeIds: string[];
  edgeIds: string[];
  gainText: string;
  gainLatex: string;
  expr: RationalExpr;
}

export interface NonTouchingGroup {
  order: number;
  loopIds: string[];
  loopLabels: string[];
  productLatex: string;
  expr: RationalExpr;
}

export interface MasonCofactor {
  pathId: string;
  pathLabel: string;
  nonTouchingLoopIds: string[];
  groupsByOrder: NonTouchingGroup[][];
  symbolicLatex: string;
  expandedLatex: string;
  expr: RationalExpr;
}

export interface MasonResult {
  ok: boolean;
  error?: string;
  normalizedNote?: string;
  normalizedGraph: SFGGraph;
  forwardPaths: MasonPath[];
  loops: MasonLoop[];
  nonTouchingByOrder: NonTouchingGroup[][];
  determinantSymbolicLatex: string;
  determinantLatex: string;
  determinantExpr?: RationalExpr;
  cofactors: MasonCofactor[];
  unsimplifiedLatex?: string;
  finalLatex?: string;
  finalText?: string;
  finalExpr?: RationalExpr;
}

export interface PresetDefinition {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  graph: SFGGraph;
}
