import { ArrowLeftRight, Lock, Route, Sparkles, Trash2, Unlock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { validateGainExpr } from '../engine/cas';
import type { DiagramViewMode, NodeRole, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import { MathExpr, gainToLatex } from './MathExpr';

interface InspectorPanelProps {
  graph: SFGGraph;
  viewMode: DiagramViewMode;
  selectedNode: SFGNode | null;
  selectedEdge: SFGEdge | null;
  onUpdateNode: (nodeId: string, patch: Partial<Pick<SFGNode, 'label' | 'role' | 'linear'>>) => void;
  onDeleteNode: (nodeId: string) => void;
  onUpdateEdgeGain: (edgeId: string, gain: string) => void;
  onFlipEdgeSign: (edgeId: string) => void;
  onUpdateEdgeCurve: (edgeId: string, curveOffset: number) => void;
  onResetEdgeAutoRoute: (edgeId: string) => void;
  onResetAllAutoRoute: () => void;
  onAutoDetectSpine: () => void;
  onReverseEdge: (edgeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onClearGraph: () => void;
}

const QUICK_GAINS = ['1', '-1', 'G1', 'G2', '-H1', '-H2', '1/s', 'K/(s+a)'];

export function InspectorPanel({
  graph,
  viewMode,
  selectedNode,
  selectedEdge,
  onUpdateNode,
  onDeleteNode,
  onUpdateEdgeGain,
  onFlipEdgeSign,
  onUpdateEdgeCurve,
  onResetEdgeAutoRoute,
  onResetAllAutoRoute,
  onAutoDetectSpine,
  onReverseEdge,
  onDeleteEdge,
  onClearGraph
}: InspectorPanelProps) {
  const [gainDraft, setGainDraft] = useState(selectedEdge?.gain ?? '');

  useEffect(() => {
    setGainDraft(selectedEdge?.gain ?? '');
  }, [selectedEdge?.id, selectedEdge?.gain]);

  if (selectedNode) {
    const inDeg = graph.edges.filter((e) => e.target === selectedNode.id).length;
    const outDeg = graph.edges.filter((e) => e.source === selectedNode.id).length;
    const isLinear = selectedNode.linear !== false;

    return (
      <div className="panel-stack">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Node Properties</h2>
            <span className="badge badge-axiom">
              in: {inDeg} · out: {outDeg}
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="node-label-input" className="field-label">
              Node Label
            </label>
            <input
              id="node-label-input"
              type="text"
              className="text-input"
              value={selectedNode.label}
              onChange={(e) => onUpdateNode(selectedNode.id, { label: e.target.value })}
            />
          </div>

          <div className="field-group">
            <span className="field-label">Signal Role</span>
            <div className="role-segment" role="group" aria-label="Node role">
              {(['input', 'internal', 'output'] as NodeRole[]).map((role) => (
                <button
                  key={role}
                  type="button"
                  className="btn"
                  aria-pressed={selectedNode.role === role}
                  onClick={() => onUpdateNode(selectedNode.id, { role })}
                >
                  {role === 'input' ? 'Input' : role === 'output' ? 'Output' : 'Internal'}
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Linearity &amp; Physics Alignment</span>
            <div className="role-segment" style={{ gridTemplateColumns: '1fr 1fr' }} role="group" aria-label="Node linearity">
              <button
                type="button"
                className="btn"
                aria-pressed={isLinear}
                onClick={() => onUpdateNode(selectedNode.id, { linear: true })}
              >
                <Lock size={13} aria-hidden="true" />
                <span>Linear Spine</span>
              </button>
              <button
                type="button"
                className="btn"
                aria-pressed={!isLinear}
                onClick={() => onUpdateNode(selectedNode.id, { linear: false })}
              >
                <Unlock size={13} aria-hidden="true" />
                <span>Free 2D</span>
              </button>
            </div>
            <p className="step-desc" style={{ marginTop: 4, marginBottom: 0 }}>
              {isLinear
                ? 'Locked onto the horizontal elastic rail during Auto-Arrange and live physics.'
                : 'Floats freely in 2D via spring-repulsion (ideal for bridge or parallel branches).'}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onDeleteNode(selectedNode.id)}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Delete Node</span>
          </button>
        </div>
      </div>
    );
  }

  if (selectedEdge) {
    const srcLabel = graph.nodes.find((n) => n.id === selectedEdge.source)?.label ?? '?';
    const tgtLabel = graph.nodes.find((n) => n.id === selectedEdge.target)?.label ?? '?';
    const val = validateGainExpr(gainDraft);
    const preview = gainToLatex(gainDraft);

    return (
      <div className="panel-stack">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              {viewMode === 'block' ? 'Block' : 'Branch'}: {srcLabel} → {tgtLabel}
            </h2>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="btn"
                onClick={() => onFlipEdgeSign(selectedEdge.id)}
                title="Negate / flip gain sign"
              >
                <span>± Sign</span>
              </button>
              {selectedEdge.source !== selectedEdge.target && (
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => onReverseEdge(selectedEdge.id)}
                  aria-label="Reverse branch direction"
                  title="Reverse branch direction"
                >
                  <ArrowLeftRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="edge-gain-input" className="field-label">
              Symbolic Gain Expression
            </label>
            <input
              id="edge-gain-input"
              type="text"
              className={`text-input ${val.ok ? '' : 'error'}`}
              value={gainDraft}
              onChange={(e) => {
                const next = e.target.value;
                setGainDraft(next);
                if (validateGainExpr(next).ok) {
                  onUpdateEdgeGain(selectedEdge.id, next);
                }
              }}
              onBlur={() => {
                if (gainDraft.trim()) {
                  onUpdateEdgeGain(selectedEdge.id, gainDraft.trim());
                }
              }}
            />
            {!val.ok && <div className="field-error">{val.error}</div>}
          </div>

          <div className="field-group">
            <span className="field-label">Rendered Preview</span>
            <div className="math-box">
              <MathExpr latex={preview.latex} displayMode />
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Quick Insert</span>
            <div className="chip-row">
              {QUICK_GAINS.map((g) => (
                <button
                  key={g}
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setGainDraft(g);
                    onUpdateEdgeGain(selectedEdge.id, g);
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="edge-curve-range" className="field-label">
              Curve Offset ({selectedEdge.manualCurve ? `${selectedEdge.curveOffset ?? 0}px manual` : 'Auto-Routed'})
            </label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                id="edge-curve-range"
                type="range"
                min={-420}
                max={420}
                step={6}
                style={{ flex: 1 }}
                value={selectedEdge.curveOffset ?? 0}
                onChange={(e) => onUpdateEdgeCurve(selectedEdge.id, Number(e.target.value))}
              />
              <button
                type="button"
                className="btn"
                onClick={() => onResetEdgeAutoRoute(selectedEdge.id)}
                title="Let reactive router pick collision-free curve"
              >
                <Route size={13} aria-hidden="true" />
                <span>Auto</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onDeleteEdge(selectedEdge.id)}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Delete {viewMode === 'block' ? 'Block' : 'Branch'}</span>
          </button>
        </div>
      </div>
    );
  }

  const inputNode = graph.nodes.find((n) => n.role === 'input');
  const outputNode = graph.nodes.find((n) => n.role === 'output');
  const linearCount = graph.nodes.filter((n) => n.linear !== false).length;

  return (
    <div className="panel-stack">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Diagram Overview</h2>
          <span className="badge badge-axiom">
            {graph.nodes.length} nodes · {graph.edges.length} blocks
          </span>
        </div>
        <p className="step-desc" style={{ marginBottom: 10 }}>
          Switch anytime between <strong>Block Diagram</strong> (G-boxes, summing junctions, and
          takeoff points) and <strong>SFG</strong> (signal nodes &amp; branches). Both share the
          exact same symbolic model.
        </p>

        <div className="field-group">
          <span className="field-label">Terminals &amp; Linearity</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="badge badge-verified">Input: {inputNode?.label ?? 'None'}</span>
            <span className="badge badge-warn">Output: {outputNode?.label ?? 'None'}</span>
            <span className="badge badge-axiom">
              {linearCount}/{graph.nodes.length} Linear
            </span>
          </div>
        </div>

        <div className="field-group" style={{ marginTop: 10 }}>
          <span className="field-label">Smart Layout &amp; Routing</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onAutoDetectSpine}>
              <Sparkles size={14} aria-hidden="true" />
              <span>Auto-Detect Linear Spine</span>
            </button>
            <button type="button" className="btn" onClick={onResetAllAutoRoute}>
              <Route size={14} aria-hidden="true" />
              <span>Auto-Route All</span>
            </button>
          </div>
        </div>

        <div className="field-group" style={{ marginTop: 10 }}>
          <span className="field-label">Quick Tips</span>
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 12.5 }}>
            <li>
              Tap <strong>Elastic</strong> in the toolbar for live spring physics; drag any node to
              feel neighbor nodes respond while keeping linear nodes aligned.
            </li>
            <li>
              Press <code>N</code> (or tap <strong>Node</strong>) and tap any wire to split it and
              insert a new block inline.
            </li>
            <li>On mobile, pinch with 2 fingers to zoom &amp; pan the canvas.</li>
          </ul>
        </div>

        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn btn-danger" onClick={onClearGraph}>
            <Trash2 size={14} aria-hidden="true" />
            <span>Reset to Minimal R → Y</span>
          </button>
        </div>
      </div>
    </div>
  );
}
