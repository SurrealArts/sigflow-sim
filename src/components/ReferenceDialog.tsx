import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { MathExpr } from './MathExpr';

interface ReferenceDialogProps {
  open: boolean;
  onClose: () => void;
}

const AXIOMS = [
  {
    name: '1. Series (Cascade) Axiom',
    latex: 'G_{\\text{eq}} = G_1 \\cdot G_2',
    desc: 'Two branches in cascade through an internal node with in-degree 1 and out-degree 1 collapse to their product.'
  },
  {
    name: '2. Parallel Branches Axiom',
    latex: 'G_{\\text{eq}} = \\sum_{i} G_i',
    desc: 'Multiple branches sharing the exact same source and target nodes sum into a single branch.'
  },
  {
    name: '3. Self-Loop Elimination Theorem',
    latex: 'A^{\\prime}_{i} = \\frac{A_i}{1 - L}',
    desc: 'A self-loop of gain L on a node is eliminated by dividing all incoming non-self branches by (1 − L).'
  },
  {
    name: '4. Canonical Feedback Loop Theorem',
    latex: 'G_{\\text{cl}} = \\frac{G}{1 - G H}',
    desc: 'A forward branch G paired with a feedback branch H collapses into a single closed-loop transmittance (use −H for negative feedback).'
  },
  {
    name: '5. Move Pickoff / Summing Point',
    latex: 'u \\xrightarrow{A} x \\xrightarrow{B_j} v_j \\implies u \\xrightarrow{A B_j} v_j',
    desc: 'Moving a pickoff point behind a block or a summing point ahead of a block distributes the shared gain across adjacent branches.'
  },
  {
    name: "6. Mason's Gain Formula",
    latex: 'T = \\frac{1}{\\Delta} \\sum_{k=1}^{N} P_k \\Delta_k',
    desc: 'Computes overall gain directly from forward paths Pk, graph determinant Δ, and non-touching loop cofactors Δk.'
  }
];

export function ReferenceDialog({ open, onClose }: ReferenceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback when `closedby="any"` is unsupported (Modern Web Guidance)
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

  return (
    <dialog
      ref={dialogRef}
      className="ref-dialog"
      aria-labelledby="ref-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={(e) => {
        e.currentTarget.returnValue = '';
        onClose();
      }}
    >
      <div className="ref-dialog-head">
        <h1 id="ref-dialog-title">Signal Flow Axioms, Mason&apos;s Formula &amp; Syntax</h1>
        <form method="dialog">
          <button type="submit" value="close" className="btn btn-icon" aria-label="Close reference">
            <X size={16} aria-hidden="true" />
          </button>
        </form>
      </div>

      <div className="ref-dialog-body">
        <div className="axiom-grid">
          {AXIOMS.map((ax) => (
            <div key={ax.name} className="card">
              <strong style={{ display: 'block', marginBottom: 6 }}>{ax.name}</strong>
              <div className="math-box" style={{ marginBottom: 6 }}>
                <MathExpr latex={ax.latex} displayMode />
              </div>
              <p className="step-desc" style={{ margin: 0 }}>
                {ax.desc}
              </p>
            </div>
          ))}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 6 }}>
            Branch Gain Expression Syntax
          </h2>
          <p className="step-desc" style={{ marginBottom: 4 }}>
            Supports exact symbolic polynomials and rational functions in any variable (e.g.{' '}
            <code>G1</code>, <code>-H1</code>, <code>K/(s+a)</code>, <code>1/s^2</code>,{' '}
            <code>2(s+1)</code>, <code>0.5*K_p</code>). Use negative signs like <code>-H1</code> for
            negative feedback.
          </p>
          <p className="step-desc" style={{ margin: 0 }}>
            <strong>Shortcuts:</strong> <code>V</code> Select / Marquee · <code>H</code> Pan (or hold Space) ·{' '}
            <code>N</code> Add Block/Node · <code>S</code> Add Sum ⊕ · <code>B</code> Connect ·{' '}
            <code>X</code> Delete · <code>Ctrl+A</code> Select All · <code>Shift</code>/<code>Ctrl</code>{' '}
            Multi-Select · <code>F</code> Fit View · <code>Ctrl+Z</code> Undo · <code>Ctrl+Y</code> Redo
          </p>
        </div>
      </div>
    </dialog>
  );
}
