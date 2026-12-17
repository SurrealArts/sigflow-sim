import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pause,
  Play,
  SkipBack,
  SkipForward
} from 'lucide-react';
import { useState } from 'react';
import type { AxiomKind, ReductionResult } from '../types/graph';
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
  const [copied, setCopied] = useState(false);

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
          <h2 className="card-title">Reduced Transfer Function</h2>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {isEquivalentToMason && (
              <span className="badge badge-verified" title="Symbolically verified equal to Mason's Gain Formula">
                <Check size={12} aria-hidden="true" />
                Verified ≡ Mason
              </span>
            )}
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
        </div>
        <div className="math-box">
          <MathExpr latex={`T = ${result.finalLatex ?? '0'}`} displayMode />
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
        return (
          <button
            key={step.stepIndex}
            type="button"
            className={`step-card ${isActive ? 'active' : ''}`}
            onClick={() => {
              onStopPlay();
              onSelectStep(idx);
            }}
          >
            <div className="step-card-head">
              <span className="step-title">
                {idx === 0 ? 'Step 0' : `Step ${idx}`}: {step.title}
              </span>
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
            <div className="math-box" style={{ marginBottom: 6 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>
                Axiom / Rule: <MathExpr latex={step.theoremRule} />
              </div>
              <MathExpr latex={step.formulaLatex} />
            </div>
          </button>
        );
      })}
    </div>
  );
}
