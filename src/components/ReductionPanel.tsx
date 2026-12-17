import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward
} from 'lucide-react';
import { useState } from 'react';
import type { AxiomKind, ReductionResult } from '../types/graph';
import { EquationDialog } from './EquationDialog';
import { MathExpr } from './MathExpr';

interface ReductionPanelProps {
  result: ReductionResult;
  isEquivalentToMason: boolean;
  activeStepIndex: number;
  phase: 'before' | 'after';
  playing: boolean;
  onTogglePlay: () => void;
  onStopPlay: () => void;
  onSelectStep: (index: number) => void;
  onPhaseChange: (phase: 'before' | 'after') => void;
  onCopyLatex: (latex: string) => void;
}

const AXIOM_LABELS: Record<AxiomKind, string> = {
  initial: 'Initial',
  'normalize-input': 'Source Isolation',
  'dead-branch': 'Dead Branch',
  parallel: 'Parallel Axiom',
  'self-loop': 'Self-Loop Theorem',
  series: 'Series Axiom',
  feedback: 'Feedback Theorem',
  'move-pickoff': 'Move Pickoff',
  'move-summing': 'Move Summing',
  'node-substitution': 'Star-Mesh'
};

export function ReductionPanel({
  result,
  isEquivalentToMason,
  activeStepIndex,
  phase,
  playing,
  onTogglePlay,
  onStopPlay,
  onSelectStep,
  onPhaseChange,
  onCopyLatex
}: ReductionPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mathScale, setMathScale] = useState(1.05);
  const [zoomEq, setZoomEq] = useState<{ title: string; subtitle?: string; latex: string } | null>(
    null
  );

  const total = result.steps.length;
  const clampedIdx = Math.max(0, Math.min(activeStepIndex, Math.max(0, total - 1)));

  if (!result.ok) {
    return (
      <div className="panel-stack">
        <div className="error-banner" role="alert">
          <strong>Cannot Reduce Diagram:</strong> {result.error}
        </div>
      </div>
    );
  }

  const copyWithBadge = (id: string, latex: string) => {
    onCopyLatex(latex);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const finalEq = `T = ${result.finalLatex ?? '0'}`;

  return (
    <div className="panel-stack" style={{ '--math-scale': String(mathScale) } as React.CSSProperties}>
      <div className="card card-accent">
        <div className="card-header">
          <h2 className="card-title">Reduced Transfer Function</h2>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {isEquivalentToMason && (
              <span className="badge badge-verified" title="Symbolically verified equal to Mason's Gain Formula">
                <Check size={12} aria-hidden="true" />
                Verified ≡ Mason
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

        <div className="math-box">
          <div className="math-box-bar">
            <span className="math-box-caption">Canonical Transfer Function</span>
            <div className="math-box-actions">
              <button
                type="button"
                className="math-code-btn"
                aria-label="Zoom final transfer function"
                title="Expand & zoom equation"
                onClick={() =>
                  setZoomEq({ title: 'Reduced Transfer Function', subtitle: 'Canonical simplified form', latex: finalEq })
                }
              >
                <Maximize2 size={11} aria-hidden="true" />
                <span>Zoom</span>
              </button>
              <button
                type="button"
                className="math-code-btn"
                aria-label="Copy transfer function LaTeX"
                title="Copy LaTeX"
                onClick={() => copyWithBadge('final', finalEq)}
              >
                {copiedId === 'final' ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                <span>{copiedId === 'final' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
          <div className="math-box-scroll">
            <MathExpr latex={finalEq} displayMode />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="playback-bar">
          <div className="toolbar-group" role="group" aria-label="Step playback">
            <button
              type="button"
              className="btn btn-icon"
              aria-label="First step"
              aria-disabled={clampedIdx === 0}
              onClick={() => {
                onStopPlay();
                onSelectStep(0);
              }}
            >
              <SkipBack size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Previous step"
              aria-disabled={clampedIdx === 0}
              onClick={() => {
                onStopPlay();
                if (clampedIdx > 0) onSelectStep(clampedIdx - 1);
              }}
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn"
              aria-label={playing ? 'Pause playback' : 'Play reduction steps'}
              onClick={onTogglePlay}
            >
              {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Next step"
              aria-disabled={clampedIdx >= total - 1}
              onClick={() => {
                onStopPlay();
                if (clampedIdx < total - 1) onSelectStep(clampedIdx + 1);
              }}
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Last step"
              aria-disabled={clampedIdx >= total - 1}
              onClick={() => {
                onStopPlay();
                onSelectStep(total - 1);
              }}
            >
              <SkipForward size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar-group" role="group" aria-label="Canvas step phase">
            <button
              type="button"
              className="btn"
              aria-pressed={phase === 'before'}
              onClick={() => {
                onStopPlay();
                onPhaseChange('before');
              }}
            >
              Before
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={phase === 'after'}
              onClick={() => {
                onStopPlay();
                onPhaseChange('after');
              }}
            >
              After
            </button>
          </div>
        </div>
      </div>

      {result.steps.map((step, idx) => {
        const isActive = idx === clampedIdx;
        const stepTitle = `${idx === 0 ? 'Step 0' : `Step ${idx}`}: ${step.title}`;
        const stepCopyId = `step_${step.stepIndex}`;
        return (
          <div
            key={step.stepIndex}
            role="button"
            tabIndex={0}
            className={`step-card ${isActive ? 'active' : ''}`}
            onClick={() => {
              onStopPlay();
              onSelectStep(idx);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onStopPlay();
                onSelectStep(idx);
              }
            }}
          >
            <div className="step-card-head">
              <span className="step-title">{stepTitle}</span>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                {isActive && idx > 0 && (
                  <span
                    className={`badge ${phase === 'before' ? 'badge-will-reduce' : 'badge-verified'}`}
                  >
                    {phase === 'before' ? 'Will Reduce' : 'Reduced'}
                  </span>
                )}
                <span className="badge badge-axiom">{AXIOM_LABELS[step.axiom]}</span>
              </div>
            </div>
            <p className="step-desc">{step.description}</p>
            <div className="math-box">
              <div className="math-box-bar">
                <span className="math-box-caption">
                  Rule: <MathExpr latex={step.theoremRule} />
                </span>
                <div className="math-box-actions">
                  <button
                    type="button"
                    className="math-code-btn"
                    aria-label={`Zoom ${stepTitle} equation`}
                    title="Expand & zoom equation"
                    onClick={(e) => {
                      e.stopPropagation();
                      setZoomEq({
                        title: stepTitle,
                        subtitle: step.description,
                        latex: step.formulaLatex
                      });
                    }}
                  >
                    <Maximize2 size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="math-code-btn"
                    aria-label={`Copy ${stepTitle} LaTeX`}
                    title="Copy step LaTeX"
                    onClick={(e) => {
                      e.stopPropagation();
                      copyWithBadge(stepCopyId, step.formulaLatex);
                    }}
                  >
                    {copiedId === stepCopyId ? (
                      <Check size={11} aria-hidden="true" />
                    ) : (
                      <Copy size={11} aria-hidden="true" />
                    )}
                    <span>{copiedId === stepCopyId ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <div className="math-box-scroll">
                <MathExpr latex={step.formulaLatex} displayMode />
              </div>
            </div>
          </div>
        );
      })}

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
