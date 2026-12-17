import { Check, Copy, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MathExpr } from './MathExpr';

interface EquationDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  latex: string;
  onCopyLatex: (latex: string) => void;
  onClose: () => void;
}

export function EquationDialog({
  open,
  title,
  subtitle,
  latex,
  onCopyLatex,
  onClose
}: EquationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [scale, setScale] = useState(1.25);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setCopied(false);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback when `closedby="any"` is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleCopy = () => {
    onCopyLatex(latex);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <dialog
      ref={dialogRef}
      className="ref-dialog equation-dialog"
      aria-labelledby="eq-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={(e) => {
        e.currentTarget.returnValue = '';
        onClose();
      }}
    >
      <div className="ref-dialog-head">
        <div style={{ minWidth: 0 }}>
          <h1 id="eq-dialog-title">{title}</h1>
          {subtitle && (
            <p className="step-desc" style={{ margin: '2px 0 0' }}>
              {subtitle}
            </p>
          )}
        </div>
        <div className="toolbar-group" style={{ flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Decrease equation size"
            onClick={() => setScale((s) => Math.max(0.85, Number((s - 0.15).toFixed(2))))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="zoom-readout">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Increase equation size"
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Reset equation zoom"
            onClick={() => setScale(1.25)}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
          <button type="button" className="btn" onClick={handleCopy}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy LaTeX'}</span>
          </button>
          <form method="dialog" style={{ display: 'inline-flex' }}>
            <button type="submit" value="close" className="btn btn-icon" aria-label="Close equation viewer">
              <X size={16} aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>

      <div className="ref-dialog-body">
        <div className="math-zoom-stage" style={{ fontSize: `${scale * 1.15}em` }}>
          <MathExpr latex={latex} displayMode />
        </div>
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Raw LaTeX source
          </summary>
          <pre className="raw-code-block">{latex}</pre>
        </details>
      </div>
    </dialog>
  );
}
