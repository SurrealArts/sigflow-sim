import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import type { MasonResult } from '../types/graph';
import { MathExpr } from './MathExpr';
import type { MasonHighlight } from './SFGCanvas';

export type MasonFocusSelection =
  | { kind: 'all' }
  | { kind: 'path'; pathId: string }
  | { kind: 'loop'; loopId: string }
  | { kind: 'group'; loopIds: string[] }
  | { kind: 'cofactor'; pathId: string };

interface MasonPanelProps {
  result: MasonResult;
  isEquivalentToReduction: boolean;
  selection: MasonFocusSelection;
  onSelect: (sel: MasonFocusSelection) => void;
  onCopyLatex: (latex: string) => void;
}

type StageFilter = 'all' | 'paths' | 'loops' | 'nontouching' | 'delta' | 'cofactors' | 'final';

export function buildMasonHighlight(result: MasonResult, sel: MasonFocusSelection): MasonHighlight | undefined {
  if (!result.ok) return undefined;
  if (sel.kind === 'all') return undefined;

  if (sel.kind === 'path') {
    const path = result.forwardPaths.find((p) => p.id === sel.pathId);
    if (!path) return undefined;
    return {
      pathEdgeIds: new Set(path.edgeIds),
      pathNodeIds: new Set(path.nodeIds),
      dimOthers: true
    };
  }

  if (sel.kind === 'loop') {
    const idx = result.loops.findIndex((l) => l.id === sel.loopId);
    const loop = result.loops[idx];
    if (!loop) return undefined;
    return {
      loopHighlights: [
        {
          edgeIds: new Set(loop.edgeIds),
          nodeIds: new Set(loop.nodeIds),
          colorIndex: idx
        }
      ],
      dimOthers: true
    };
  }

  if (sel.kind === 'group') {
    const loopHighlights = sel.loopIds
      .map((lid) => {
        const idx = result.loops.findIndex((l) => l.id === lid);
        const loop = result.loops[idx];
        return loop
          ? { edgeIds: new Set(loop.edgeIds), nodeIds: new Set(loop.nodeIds), colorIndex: idx }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return { loopHighlights, dimOthers: true };
  }

  if (sel.kind === 'cofactor') {
    const path = result.forwardPaths.find((p) => p.id === sel.pathId);
    const cof = result.cofactors.find((c) => c.pathId === sel.pathId);
    if (!path || !cof) return undefined;
    const loopHighlights = cof.nonTouchingLoopIds
      .map((lid) => {
        const idx = result.loops.findIndex((l) => l.id === lid);
        const loop = result.loops[idx];
        return loop
          ? { edgeIds: new Set(loop.edgeIds), nodeIds: new Set(loop.nodeIds), colorIndex: idx }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return {
      pathEdgeIds: new Set(path.edgeIds),
      pathNodeIds: new Set(path.nodeIds),
      loopHighlights,
      dimOthers: true
    };
  }

  return undefined;
}

export function MasonPanel({
  result,
  isEquivalentToReduction,
  selection,
  onSelect,
  onCopyLatex
}: MasonPanelProps) {
  const [stage, setStage] = useState<StageFilter>('all');
  const [copied, setCopied] = useState(false);

  if (!result.ok) {
    return (
      <div className="panel-stack">
        <div className="error-banner" role="alert">
          <strong>Mason&apos;s Formula Error:</strong> {result.error}
        </div>
      </div>
    );
  }

  const nodeLabel = (id: string) =>
    result.normalizedGraph.nodes.find((n) => n.id === id)?.label ?? id;

  const showSection = (s: StageFilter) => stage === 'all' || stage === s;

  const handleCopy = () => {
    if (!result.finalLatex) return;
    onCopyLatex(`T = ${result.finalLatex}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="panel-stack">
      <div className="card card-accent">
        <div className="card-header">
          <h2 className="card-title">Mason&apos;s Gain Formula</h2>
          {isEquivalentToReduction && (
            <span className="badge badge-verified" title="Symbolically verified equal to Block Diagram Reduction">
              <Check size={12} aria-hidden="true" />
              Verified ≡ Reduction
            </span>
          )}
        </div>
        <div className="math-box">
          <MathExpr latex="T = \frac{1}{\Delta}\sum_{k=1}^{N} P_k \Delta_k" displayMode />
        </div>
        <div className="mason-stage-tabs" style={{ marginTop: 10 }} role="group" aria-label="Mason formula stages">
          {(
            [
              ['all', 'All Steps'],
              ['paths', `1. Paths (${result.forwardPaths.length})`],
              ['loops', `2. Loops (${result.loops.length})`],
              ['nontouching', '3. Non-Touching'],
              ['delta', '4. Δ'],
              ['cofactors', '5. Δk'],
              ['final', '6. Final T']
            ] as Array<[StageFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="btn"
              aria-pressed={stage === id}
              onClick={() => setStage(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Forward Paths */}
      {showSection('paths') && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">1. Forward Paths ({result.forwardPaths.length})</h3>
            {selection.kind !== 'all' && (
              <button type="button" className="btn" onClick={() => onSelect({ kind: 'all' })}>
                Clear Highlight
              </button>
            )}
          </div>
          {result.forwardPaths.length === 0 ? (
            <p className="step-desc">No forward path reaches the output node (T = 0).</p>
          ) : (
            <div className="panel-stack" style={{ gap: 8 }}>
              {result.forwardPaths.map((p) => {
                const active = selection.kind === 'path' && selection.pathId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`mason-item ${active ? 'active' : ''}`}
                    onClick={() => onSelect(active ? { kind: 'all' } : { kind: 'path', pathId: p.id })}
                  >
                    <div className="mason-item-top">
                      <strong>
                        <MathExpr latex={`${p.label} = ${p.gainLatex}`} />
                      </strong>
                      <span className="badge badge-axiom">Path</span>
                    </div>
                    <span className="node-chain">{p.nodeIds.map(nodeLabel).join(' → ')}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. Individual Loops */}
      {showSection('loops') && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">2. Feedback Loops ({result.loops.length})</h3>
          </div>
          {result.loops.length === 0 ? (
            <p className="step-desc">No closed feedback loops (Δ = 1).</p>
          ) : (
            <div className="panel-stack" style={{ gap: 8 }}>
              {result.loops.map((l, idx) => {
                const active = selection.kind === 'loop' && selection.loopId === l.id;
                const chain = [...l.nodeIds, l.nodeIds[0]].map(nodeLabel).join(' → ');
                return (
                  <button
                    key={l.id}
                    type="button"
                    className={`mason-item ${active ? 'active' : ''}`}
                    onClick={() => onSelect(active ? { kind: 'all' } : { kind: 'loop', loopId: l.id })}
                  >
                    <div className="mason-item-top">
                      <strong>
                        <MathExpr latex={`${l.label} = ${l.gainLatex}`} />
                      </strong>
                      <span className={`badge badge-loop-${idx % 4}`}>Loop {idx + 1}</span>
                    </div>
                    <span className="node-chain">{chain}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Non-Touching Loop Combinations */}
      {showSection('nontouching') && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">3. Non-Touching Loop Combinations</h3>
          </div>
          {result.nonTouchingByOrder.length === 0 ? (
            <p className="step-desc">
              No sets of 2 or more mutually non-touching loops exist in this graph.
            </p>
          ) : (
            <div className="panel-stack" style={{ gap: 8 }}>
              {result.nonTouchingByOrder.map((groups, ordIdx) => (
                <div key={ordIdx} className="panel-stack" style={{ gap: 6 }}>
                  <span className="field-label">
                    Taken {ordIdx + 2} at a time ({groups.length})
                  </span>
                  {groups.map((g) => {
                    const active =
                      selection.kind === 'group' &&
                      selection.loopIds.join(',') === g.loopIds.join(',');
                    return (
                      <button
                        key={g.loopIds.join('-')}
                        type="button"
                        className={`mason-item ${active ? 'active' : ''}`}
                        onClick={() =>
                          onSelect(active ? { kind: 'all' } : { kind: 'group', loopIds: g.loopIds })
                        }
                      >
                        <div className="mason-item-top">
                          <MathExpr latex={`${g.productLatex} = ${result.loops.length > 0 ? g.loopIds.map((id) => result.loops.find((l) => l.id === id)?.gainLatex).join(' \\cdot ') : ''}`} />
                          <span className="badge badge-axiom">Order {g.order}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. Determinant Delta */}
      {showSection('delta') && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">4. Graph Determinant Δ</h3>
          </div>
          <div className="math-box" style={{ marginBottom: 6 }}>
            <MathExpr latex={`\\Delta = ${result.determinantSymbolicLatex}`} displayMode />
          </div>
          <div className="math-box">
            <MathExpr latex={`\\Delta = ${result.determinantLatex}`} displayMode />
          </div>
        </div>
      )}

      {/* 5. Path Cofactors Delta_k */}
      {showSection('cofactors') && result.cofactors.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">5. Path Cofactors Δk</h3>
          </div>
          <div className="panel-stack" style={{ gap: 8 }}>
            {result.cofactors.map((c, idx) => {
              const active = selection.kind === 'cofactor' && selection.pathId === c.pathId;
              return (
                <button
                  key={c.pathId}
                  type="button"
                  className={`mason-item ${active ? 'active' : ''}`}
                  onClick={() =>
                    onSelect(active ? { kind: 'all' } : { kind: 'cofactor', pathId: c.pathId })
                  }
                >
                  <div className="mason-item-top">
                    <MathExpr latex={`${c.pathLabel} = ${c.symbolicLatex} = ${c.expandedLatex}`} />
                    <span className="badge badge-axiom">For P{idx + 1}</span>
                  </div>
                  <span className="node-chain">
                    {c.nonTouchingLoopIds.length === 0
                      ? `All loops touch P${idx + 1}`
                      : `Non-touching loops: ${c.nonTouchingLoopIds.join(', ')}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. Final Transfer Function */}
      {showSection('final') && (
        <div className="card card-accent">
          <div className="card-header">
            <h3 className="card-title">6. Assembled &amp; Simplified Transfer Function</h3>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Copy transfer function LaTeX"
              title="Copy LaTeX"
              onClick={handleCopy}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>
          </div>
          {result.unsimplifiedLatex && result.unsimplifiedLatex !== result.finalLatex && (
            <div className="math-box" style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>
                Substituted Formula
              </div>
              <MathExpr latex={`T = ${result.unsimplifiedLatex}`} displayMode />
            </div>
          )}
          <div className="math-box">
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>
              Canonical Simplified Form
            </div>
            <MathExpr latex={`T = ${result.finalLatex ?? '0'}`} displayMode />
          </div>
        </div>
      )}
    </div>
  );
}
