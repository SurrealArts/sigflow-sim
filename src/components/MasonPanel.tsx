import { Check, Copy, Maximize2 } from 'lucide-react';
import { useState } from 'react';
import type { MasonResult } from '../types/graph';
import { EquationDialog } from './EquationDialog';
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
      legend: {
        title: `Forward Path ${path.label}`,
        items: [{ label: `${path.label} active`, tone: 'path' }]
      },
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
      legend: {
        title: `Feedback Loop ${loop.label}`,
        items: [{ label: `${loop.label} loop`, tone: 'loop' }]
      },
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
    return {
      loopHighlights,
      legend: {
        title: `Non-Touching Set (${sel.loopIds.join(', ')})`,
        items: [{ label: 'Mutually disjoint loops', tone: 'surviving' }]
      },
      dimOthers: true
    };
  }

  if (sel.kind === 'cofactor') {
    const path = result.forwardPaths.find((p) => p.id === sel.pathId);
    const cof = result.cofactors.find((c) => c.pathId === sel.pathId);
    if (!path || !cof) return undefined;

    const survivingSet = new Set(cof.nonTouchingLoopIds);
    const loopHighlights = cof.nonTouchingLoopIds
      .map((lid, sIdx) => {
        const idx = result.loops.findIndex((l) => l.id === lid);
        const loop = result.loops[idx];
        // Use green (2), amber (0), violet (1) — never red (3), which is reserved for excluded loops
        const safeColors = [2, 0, 1];
        return loop
          ? {
              edgeIds: new Set(loop.edgeIds),
              nodeIds: new Set(loop.nodeIds),
              colorIndex: safeColors[sIdx % safeColors.length]
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const excludedLoops = result.loops.filter((l) => !survivingSet.has(l.id));
    const excludedLoopEdgeIds = new Set<string>();
    const excludedLoopNodeIds = new Set<string>();
    for (const l of excludedLoops) {
      for (const eid of l.edgeIds) excludedLoopEdgeIds.add(eid);
      for (const nid of l.nodeIds) excludedLoopNodeIds.add(nid);
    }

    return {
      pathEdgeIds: new Set(path.edgeIds),
      pathNodeIds: new Set(path.nodeIds),
      loopHighlights,
      excludedLoopEdgeIds,
      excludedLoopNodeIds,
      legend: {
        title: `Cofactor ${cof.pathLabel} (${path.label})`,
        items: [
          { label: `Path ${path.label}`, tone: 'path' },
          { label: `Surviving (${cof.nonTouchingLoopIds.length})`, tone: 'surviving' },
          { label: `Touching / Excluded (${excludedLoops.length})`, tone: 'excluded' }
        ]
      },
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mathScale, setMathScale] = useState(1.05);
  const [zoomEq, setZoomEq] = useState<{ title: string; subtitle?: string; latex: string } | null>(
    null
  );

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

  const copyWithBadge = (id: string, latex: string) => {
    onCopyLatex(latex);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const prettyCaption = (s: string) =>
    s
      .replace(/\\Delta_\{?(\d+)\}?/g, 'Δ$1')
      .replace(/P_\{?(\d+)\}?/g, 'P$1')
      .replace(/L_\{?(\d+)\}?/g, 'L$1');

  const renderMathBox = (
    id: string,
    caption: string,
    latex: string,
    dialogTitle: string,
    displayMode = true
  ) => (
    <div className="math-box">
      <div className="math-box-bar">
        <span className="math-box-caption">{prettyCaption(caption)}</span>
        <div className="math-box-actions">
          <button
            type="button"
            className="math-code-btn"
            aria-label={`Expand ${prettyCaption(dialogTitle)}`}
            title="Expand & zoom equation"
            onClick={(e) => {
              e.stopPropagation();
              setZoomEq({ title: prettyCaption(dialogTitle), subtitle: prettyCaption(caption), latex });
            }}
          >
            <Maximize2 size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="math-code-btn"
            aria-label={`Copy ${prettyCaption(dialogTitle)} LaTeX`}
            title="Copy LaTeX"
            onClick={(e) => {
              e.stopPropagation();
              copyWithBadge(id, latex);
            }}
          >
            {copiedId === id ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            <span>{copiedId === id ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <div className="math-box-scroll">
        <MathExpr latex={latex} displayMode={displayMode} />
      </div>
    </div>
  );

  return (
    <div className="panel-stack" style={{ '--math-scale': String(mathScale) } as React.CSSProperties}>
      <div className="card card-accent">
        <div className="card-header">
          <h2 className="card-title">Mason&apos;s Gain Formula</h2>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {isEquivalentToReduction && (
              <span className="badge badge-verified" title="Symbolically verified equal to Block Diagram Reduction">
                <Check size={12} aria-hidden="true" />
                Verified ≡ Reduction
              </span>
            )}
            <div className="math-zoom-bar" role="group" aria-label="Formula zoom">
              <button
                type="button"
                className="math-code-btn"
                aria-label="Decrease formula font size"
                onClick={() => setMathScale((s) => Math.max(0.85, Number((s - 0.1).toFixed(2))))}
              >
                A−
              </button>
              <span className="math-zoom-readout">{Math.round(mathScale * 100)}%</span>
              <button
                type="button"
                className="math-code-btn"
                aria-label="Increase formula font size"
                onClick={() => setMathScale((s) => Math.min(1.6, Number((s + 0.1).toFixed(2))))}
              >
                A+
              </button>
            </div>
          </div>
        </div>
        {renderMathBox(
          'mason-rule',
          'General Formula',
          'T = \\frac{1}{\\Delta}\\sum_{k=1}^{N} P_k \\Delta_k',
          "Mason's Gain Formula"
        )}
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
                const latex = `${p.label} = ${p.gainLatex}`;
                return (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    className={`mason-item ${active ? 'active' : ''}`}
                    onClick={() => onSelect(active ? { kind: 'all' } : { kind: 'path', pathId: p.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(active ? { kind: 'all' } : { kind: 'path', pathId: p.id });
                      }
                    }}
                  >
                    <div className="mason-item-top">
                      <span className="node-chain">{p.nodeIds.map(nodeLabel).join(' → ')}</span>
                      <span className="badge badge-axiom">Path</span>
                    </div>
                    {renderMathBox(`path_${p.id}`, `${p.label} Transmittance`, latex, `Path ${p.label}`)}
                  </div>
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
                const latex = `${l.label} = ${l.gainLatex}`;
                return (
                  <div
                    key={l.id}
                    role="button"
                    tabIndex={0}
                    className={`mason-item ${active ? 'active' : ''}`}
                    onClick={() => onSelect(active ? { kind: 'all' } : { kind: 'loop', loopId: l.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(active ? { kind: 'all' } : { kind: 'loop', loopId: l.id });
                      }
                    }}
                  >
                    <div className="mason-item-top">
                      <span className="node-chain">{chain}</span>
                      <span className={`badge badge-loop-${idx % 4}`}>Loop {idx + 1}</span>
                    </div>
                    {renderMathBox(`loop_${l.id}`, `${l.label} Loop Gain`, latex, `Loop ${l.label}`)}
                  </div>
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
                    const latex = `${g.productLatex} = ${
                      result.loops.length > 0
                        ? g.loopIds.map((id) => result.loops.find((l) => l.id === id)?.gainLatex).join(' \\cdot ')
                        : ''
                    }`;
                    return (
                      <div
                        key={g.loopIds.join('-')}
                        role="button"
                        tabIndex={0}
                        className={`mason-item ${active ? 'active' : ''}`}
                        onClick={() =>
                          onSelect(active ? { kind: 'all' } : { kind: 'group', loopIds: g.loopIds })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelect(active ? { kind: 'all' } : { kind: 'group', loopIds: g.loopIds });
                          }
                        }}
                      >
                        <div className="mason-item-top">
                          <span className="node-chain">Non-touching set</span>
                          <span className="badge badge-axiom">Order {g.order}</span>
                        </div>
                        {renderMathBox(
                          `group_${g.loopIds.join('_')}`,
                          `Order-${g.order} Product`,
                          latex,
                          `Non-Touching Group (${g.loopIds.join(' · ')})`
                        )}
                      </div>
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
          {renderMathBox(
            'delta-sym',
            'Symbolic Expansion',
            `\\Delta = ${result.determinantSymbolicLatex}`,
            'Graph Determinant Δ (Symbolic)'
          )}
          <div style={{ height: 6 }} />
          {renderMathBox(
            'delta-exp',
            'Substituted Expression',
            `\\Delta = ${result.determinantLatex}`,
            'Graph Determinant Δ (Expanded)'
          )}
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
              const survivingSet = new Set(c.nonTouchingLoopIds);
              const excludedLoops = result.loops.filter((l) => !survivingSet.has(l.id));
              const latex = `${c.pathLabel} = ${c.symbolicLatex} = ${c.expandedLatex}`;

              return (
                <div
                  key={c.pathId}
                  role="button"
                  tabIndex={0}
                  className={`mason-item mason-cofactor-card ${active ? 'active' : ''}`}
                  onClick={() =>
                    onSelect(active ? { kind: 'all' } : { kind: 'cofactor', pathId: c.pathId })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(active ? { kind: 'all' } : { kind: 'cofactor', pathId: c.pathId });
                    }
                  }}
                >
                  <div className="mason-item-top">
                    <strong>
                      Cofactor for P{idx + 1} (Tap to highlight on canvas)
                    </strong>
                    <span className="badge badge-axiom">For P{idx + 1}</span>
                  </div>

                  {renderMathBox(
                    `cof_${c.pathId}`,
                    `${c.pathLabel} Formula`,
                    latex,
                    `Path Cofactor ${c.pathLabel}`
                  )}

                  <div className="mason-chip-groups">
                    <div className="mason-chip-row">
                      <span className="mason-chip-label">Surviving:</span>
                      {c.nonTouchingLoopIds.length === 0 ? (
                        <span className="node-chain">
                          None (all loops touch P{idx + 1}, so <MathExpr latex={`\\Delta_${idx + 1} = 1`} />)
                        </span>
                      ) : (
                        c.nonTouchingLoopIds.map((lid) => {
                          const lp = result.loops.find((l) => l.id === lid);
                          return (
                            <span key={lid} className="mason-chip mason-chip-surviving">
                              ✓ <MathExpr latex={lp?.label ?? lid} />
                            </span>
                          );
                        })
                      )}
                    </div>
                    {excludedLoops.length > 0 && (
                      <div className="mason-chip-row">
                        <span className="mason-chip-label">Excluded (touching P{idx + 1}):</span>
                        {excludedLoops.map((lp) => (
                          <span key={lp.id} className="mason-chip mason-chip-excluded">
                            ✕ <MathExpr latex={lp.label} />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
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
          </div>
          {result.unsimplifiedLatex && result.unsimplifiedLatex !== result.finalLatex && (
            <div style={{ marginBottom: 8 }}>
              {renderMathBox(
                'mason-sub',
                'Substituted Formula',
                `T = ${result.unsimplifiedLatex}`,
                'Substituted Transfer Function'
              )}
            </div>
          )}
          {renderMathBox(
            'mason-final',
            'Canonical Simplified Form',
            `T = ${result.finalLatex ?? '0'}`,
            'Final Simplified Transfer Function'
          )}
        </div>
      )}

      <EquationDialog
        open={zoomEq !== null}
        title={zoomEq?.title ?? ''}
        subtitle={zoomEq?.subtitle}
        latex={zoomEq?.latex ?? ''}
        onCopyLatex={onCopyLatex}
        onClose={() => setZoomEq(null)}
      />
    </div>
  );
}
