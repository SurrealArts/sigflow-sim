import { ArrowLeftRight, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { validateGainExpr } from '../engine/cas';
import type { NodeRole, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import { MathExpr, gainToLatex } from './MathExpr';

interface InspectorPanelProps {
  graph: SFGGraph;
  selectedNode: SFGNode | null;
  selectedEdge: SFGEdge | null;
  onUpdateNode: (nodeId: string, patch: Partial<Pick<SFGNode, 'label' | 'role'>>) => void;
  onDeleteNode: (nodeId: string) => void;
  onUpdateEdgeGain: (edgeId: string, gain: string) => void;
  onUpdateEdgeCurve: (edgeId: string, curveOffset: number) => void;
  onReverseEdge: (edgeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onClearGraph: () => void;
}

const QUICK_GAINS = ['1', '-1', 'G1', 'G2', '-H1', '-H2', '1/s', 'K/(s+a)'];

export function InspectorPanel({
  graph,
  selectedNode,
  selectedEdge,
  onUpdateNode,
  onDeleteNode,
  onUpdateEdgeGain,
  onUpdateEdgeCurve,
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
              Branch {srcLabel} → {tgtLabel}
            </h2>
            {selectedEdge.source !== selectedEdge.target && (
              <button
                type="button"
                className="btn"
                onClick={() => onReverseEdge(selectedEdge.id)}
                title="Reverse branch direction"
              >
                <ArrowLeftRight size={14} aria-hidden="true" />
                <span>Reverse</span>
              </button>
            )}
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
              Curve Offset ({selectedEdge.curveOffset ?? 0}px)
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="edge-curve-range"
                type="range"
                min={-220}
                max={220}
                step={4}
                style={{ flex: 1 }}
                value={selectedEdge.curveOffset ?? 0}
                onChange={(e) => onUpdateEdgeCurve(selectedEdge.id, Number(e.target.value))}
              />
              <button
                type="button"
                className="btn"
                onClick={() => onUpdateEdgeCurve(selectedEdge.id, 0)}
              >
                Straight
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onDeleteEdge(selectedEdge.id)}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Delete Branch</span>
          </button>
        </div>
      </div>
    );
  }

  const inputNode = graph.nodes.find((n) => n.role === 'input');
  const outputNode = graph.nodes.find((n) => n.role === 'output');

  return (
    <div className="panel-stack">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Diagram Overview</h2>
          <span className="badge badge-axiom">
            {graph.nodes.length} nodes · {graph.edges.length} branches
          </span>
        </div>
        <p className="step-desc" style={{ marginBottom: 10 }}>
          Click any node or branch on the canvas to edit its properties, or double-click a gain
          pill to edit directly in place.
        </p>

        <div className="field-group">
          <span className="field-label">Input &amp; Output Nodes</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="badge badge-verified">Input: {inputNode?.label ?? 'None'}</span>
            <span className="badge badge-warn">Output: {outputNode?.label ?? 'None'}</span>
          </div>
        </div>

        <div className="field-group" style={{ marginTop: 12 }}>
          <span className="field-label">Quick Tips</span>
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)', fontSize: 12.5 }}>
            <li>
              Press <code>N</code> to add nodes, <code>B</code> (or <code>Shift+click</code>) to draw
              branches.
            </li>
            <li>Click the same node twice in Branch mode to create a self-loop.</li>
            <li>Drag the blue midpoint handle on a selected branch to bend feedback paths.</li>
          </ul>
        </div>

        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-danger" onClick={onClearGraph}>
            <Trash2 size={14} aria-hidden="true" />
            <span>Reset to Minimal R → Y</span>
          </button>
        </div>
      </div>
    </div>
  );
}
