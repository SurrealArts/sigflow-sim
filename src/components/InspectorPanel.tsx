import {
  ArrowLeftRight,
  CirclePlus,
  FilePlus2,
  Lock,
  Merge,
  PlusCircle,
  Route,
  Sparkles,
  SquarePlus,
  Trash2,
  Unlock
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { validateGainExpr } from '../engine/cas';
import type { DiagramViewMode, NodeRole, NodeVisualKind, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import { MathExpr, gainToLatex } from './MathExpr';

interface InspectorPanelProps {
  graph: SFGGraph;
  viewMode: DiagramViewMode;
  selectedNode: SFGNode | null;
  selectedEdge: SFGEdge | null;
  selectedNodeIds: Set<string>;
  selectedEdgeIds: Set<string>;
  onBatchSetLinear: (linear: boolean) => void;
  onBatchAlign: (kind: 'horizontal' | 'vertical' | 'distribute-x') => void;
  onBatchFlipSigns: () => void;
  onBatchAutoRoute: () => void;
  onDeleteSelection: () => void;
  onClearSelection: () => void;
  onUpdateNode: (
    nodeId: string,
    patch: Partial<Pick<SFGNode, 'label' | 'role' | 'linear' | 'nodeKind'>>
  ) => void;
  onDeleteNode: (nodeId: string) => void;
  onExpandNodeToBlock: (nodeId: string) => void;
  onSwapInputOutput: () => void;
  onUpdateEdgeGain: (edgeId: string, gain: string) => void;
  onRewireEdge: (edgeId: string, source: string, target: string) => void;
  onToggleWireOrBlock: (edgeId: string) => void;
  onCollapseBlockToNode: (edgeId: string) => void;
  onFlipEdgeSign: (edgeId: string) => void;
  onUpdateEdgeCurve: (edgeId: string, curveOffset: number) => void;
  onResetEdgeAutoRoute: (edgeId: string) => void;
  onResetAllAutoRoute: () => void;
  onAutoDetectSpine: () => void;
  onReverseEdge: (edgeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onQuickSpawnBlock: () => void;
  onQuickSpawnNode: () => void;
  onQuickSpawnSum: () => void;
  onNewBlank: () => void;
}

const QUICK_GAINS = ['1', '-1', 'G1', 'G2', '-H1', '-H2', '1/s', 'K/(s+a)'];

export function InspectorPanel({
  graph,
  viewMode,
  selectedNode,
  selectedEdge,
  selectedNodeIds,
  selectedEdgeIds,
  onBatchSetLinear,
  onBatchAlign,
  onBatchFlipSigns,
  onBatchAutoRoute,
  onDeleteSelection,
  onClearSelection,
  onUpdateNode,
  onDeleteNode,
  onExpandNodeToBlock,
  onSwapInputOutput,
  onUpdateEdgeGain,
  onRewireEdge,
  onToggleWireOrBlock,
  onCollapseBlockToNode,
  onFlipEdgeSign,
  onUpdateEdgeCurve,
  onResetEdgeAutoRoute,
  onResetAllAutoRoute,
  onAutoDetectSpine,
  onReverseEdge,
  onDeleteEdge,
  onQuickSpawnBlock,
  onQuickSpawnNode,
  onQuickSpawnSum,
  onNewBlank
}: InspectorPanelProps) {
  const [gainDraft, setGainDraft] = useState(selectedEdge?.gain ?? '');

  useEffect(() => {
    setGainDraft(selectedEdge?.gain ?? '');
  }, [selectedEdge?.id, selectedEdge?.gain]);

  const hasInput = graph.nodes.some((n) => n.role === 'input');
  const hasOutput = graph.nodes.some((n) => n.role === 'output');
  const totalSelected = selectedNodeIds.size + selectedEdgeIds.size;

  if (totalSelected >= 2) {
    return (
      <div className="panel-stack">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Multi-Selection</h2>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="badge badge-axiom">
                {selectedNodeIds.size} nodes · {selectedEdgeIds.size} blocks
              </span>
              <button type="button" className="btn" onClick={onClearSelection}>
                Clear
              </button>
            </div>
          </div>

          <p className="step-desc" style={{ marginBottom: 10 }}>
            Drag any selected node or block to move the entire group together. Hold <code>Shift</code>{' '}
            to add or <code>Ctrl</code> to toggle items.
          </p>

          {selectedNodeIds.size >= 2 && (
            <div className="field-group">
              <span className="field-label">Alignment &amp; Layout</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onBatchAlign('horizontal')}
                >
                  <span>Align Horizontal</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onBatchAlign('vertical')}
                >
                  <span>Align Vertical</span>
                </button>
                {selectedNodeIds.size >= 3 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onBatchAlign('distribute-x')}
                  >
                    <span>Distribute Evenly</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedNodeIds.size >= 1 && (
            <div className="field-group" style={{ marginTop: 10 }}>
              <span className="field-label">Linearity ({selectedNodeIds.size} nodes)</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onBatchSetLinear(true)}
                >
                  <Lock size={13} aria-hidden="true" />
                  <span>Lock All Linear</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onBatchSetLinear(false)}
                >
                  <Unlock size={13} aria-hidden="true" />
                  <span>Set All Free 2D</span>
                </button>
              </div>
            </div>
          )}

          {selectedEdgeIds.size >= 1 && (
            <div className="field-group" style={{ marginTop: 10 }}>
              <span className="field-label">Blocks / Branches ({selectedEdgeIds.size} selected)</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn" onClick={onBatchFlipSigns}>
                  <span>Flip All Signs (±)</span>
                </button>
                <button type="button" className="btn" onClick={onBatchAutoRoute}>
                  <Route size={13} aria-hidden="true" />
                  <span>Auto-Route Selected</span>
                </button>
              </div>
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-danger" onClick={onDeleteSelection}>
              <Trash2 size={14} aria-hidden="true" />
              <span>Delete Selected (Del)</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedNode) {
    const inDeg = graph.edges.filter((e) => e.target === selectedNode.id).length;
    const outDeg = graph.edges.filter((e) => e.source === selectedNode.id).length;
    const isLinear = selectedNode.linear !== false;

    return (
      <div className="panel-stack">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Node / Junction Properties</h2>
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

          {viewMode === 'block' && selectedNode.role === 'internal' && (
            <div className="field-group">
              <span className="field-label">Block Diagram Symbol</span>
              <div className="role-segment" role="group" aria-label="Block visual symbol">
                {(
                  [
                    ['auto', 'Auto'],
                    ['summing', 'Sum ⊕'],
                    ['takeoff', 'Takeoff •']
                  ] as Array<[NodeVisualKind, string]>
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    className="btn"
                    aria-pressed={(selectedNode.nodeKind ?? 'auto') === kind}
                    onClick={() => onUpdateNode(selectedNode.id, { nodeKind: kind })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {viewMode === 'block' && inDeg > 0 && (
            <div className="field-group">
              <span className="field-label">Incoming Signal Polarities (+ / −)</span>
              <div className="polarity-list">
                {graph.edges
                  .filter((e) => e.target === selectedNode.id)
                  .map((inc) => {
                    const srcLabel = graph.nodes.find((n) => n.id === inc.source)?.label ?? '?';
                    const isNeg = inc.gain.trim().startsWith('-');
                    return (
                      <div key={inc.id} className="polarity-row">
                        <span>
                          <strong>{srcLabel}</strong> → {selectedNode.label} ({inc.gain})
                        </span>
                        <button
                          type="button"
                          className="btn"
                          aria-pressed={isNeg}
                          onClick={() => onFlipEdgeSign(inc.id)}
                        >
                          {isNeg ? '− Negative' : '+ Positive'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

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

          <div className="field-group">
            <span className="field-label">Swap &amp; Convert</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => onExpandNodeToBlock(selectedNode.id)}
              >
                <SquarePlus size={14} aria-hidden="true" />
                <span>Expand to Block [G]</span>
              </button>
              <button
                type="button"
                className="btn"
                aria-disabled={!hasInput || !hasOutput}
                onClick={() => {
                  if (hasInput && hasOutput) onSwapInputOutput();
                }}
              >
                <ArrowLeftRight size={14} aria-hidden="true" />
                <span>Swap IN ↔ OUT</span>
              </button>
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
    const srcNode = graph.nodes.find((n) => n.id === selectedEdge.source);
    const tgtNode = graph.nodes.find((n) => n.id === selectedEdge.target);
    const srcLabel = srcNode?.label ?? '?';
    const tgtLabel = tgtNode?.label ?? '?';
    const val = validateGainExpr(gainDraft);
    const preview = gainToLatex(gainDraft);
    const isUnityWire = selectedEdge.gain.trim() === '1';
    const canCollapse =
      selectedEdge.source !== selectedEdge.target &&
      srcNode &&
      tgtNode &&
      !(
        (srcNode.role === 'input' && tgtNode.role === 'output') ||
        (srcNode.role === 'output' && tgtNode.role === 'input')
      );

    return (
      <div className="panel-stack">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              {viewMode === 'block' ? (isUnityWire ? 'Signal Wire' : 'Block') : 'Branch'}: {srcLabel} → {tgtLabel}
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
                  aria-label="Swap source and target direction"
                  title="Swap source ↔ target"
                >
                  <ArrowLeftRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Endpoints (From ⇄ To)</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 6, alignItems: 'center' }}>
              <select
                aria-label="Source node"
                className="preset-select"
                style={{ maxWidth: 'none' }}
                value={selectedEdge.source}
                onChange={(e) => onRewireEdge(selectedEdge.id, e.target.value, selectedEdge.target)}
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} ({n.role})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Swap endpoints"
                title="Swap From ↔ To"
                onClick={() => onReverseEdge(selectedEdge.id)}
              >
                <ArrowLeftRight size={14} aria-hidden="true" />
              </button>
              <select
                aria-label="Target node"
                className="preset-select"
                style={{ maxWidth: 'none' }}
                value={selectedEdge.target}
                onChange={(e) => onRewireEdge(selectedEdge.id, selectedEdge.source, e.target.value)}
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} ({n.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Swap &amp; Convert</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => onToggleWireOrBlock(selectedEdge.id)}
              >
                <ArrowLeftRight size={14} aria-hidden="true" />
                <span>{isUnityWire ? 'Convert to Block [G]' : 'Convert to Wire (1)'}</span>
              </button>
              <button
                type="button"
                className="btn"
                aria-disabled={!canCollapse}
                title={canCollapse ? 'Merge source and target into one node' : 'Cannot merge Input and Output directly'}
                onClick={() => {
                  if (canCollapse) onCollapseBlockToNode(selectedEdge.id);
                }}
              >
                <Merge size={14} aria-hidden="true" />
                <span>Collapse to Node</span>
              </button>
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
          <span className="field-label">Create &amp; Swap</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onQuickSpawnBlock}>
              <SquarePlus size={14} aria-hidden="true" />
              <span>Spawn Block [G]</span>
            </button>
            <button type="button" className="btn" onClick={onQuickSpawnSum}>
              <CirclePlus size={14} aria-hidden="true" />
              <span>Add Sum ⊕</span>
            </button>
            <button type="button" className="btn" onClick={onQuickSpawnNode}>
              <PlusCircle size={14} aria-hidden="true" />
              <span>Add Node (X)</span>
            </button>
            <button
              type="button"
              className="btn"
              aria-disabled={!hasInput || !hasOutput}
              onClick={() => {
                if (hasInput && hasOutput) onSwapInputOutput();
              }}
            >
              <ArrowLeftRight size={14} aria-hidden="true" />
              <span>Swap IN ↔ OUT</span>
            </button>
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
              In <strong>Block</strong> view, the <code>N</code> tool spawns <strong>Blocks [G]</strong>;
              in <strong>SFG</strong> view, it spawns <strong>Nodes (X)</strong>. Click any wire to split it!
            </li>
            <li>
              Tap <strong>Elastic</strong> in the toolbar for live spring physics; drag any node to
              feel neighbor nodes respond while keeping linear nodes aligned.
            </li>
            <li>On mobile, pinch with 2 fingers to zoom &amp; pan the canvas.</li>
          </ul>
        </div>

        <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-danger" onClick={onNewBlank}>
            <FilePlus2 size={14} aria-hidden="true" />
            <span>New Blank Diagram</span>
          </button>
        </div>
      </div>
    </div>
  );
}
