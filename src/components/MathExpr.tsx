import katex from 'katex';
import { useMemo } from 'react';
import { parseExpr, ratToLatex } from '../engine/cas';

interface MathExprProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

export function MathExpr({ latex, displayMode = false, className }: MathExprProps) {
  const html = useMemo(() => {
    return katex.renderToString(latex || '0', {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false
    });
  }, [latex, displayMode]);

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function gainToLatex(rawGain: string): { latex: string; valid: boolean } {
  try {
    const expr = parseExpr(rawGain);
    return { latex: ratToLatex(expr), valid: true };
  } catch {
    return { latex: `\\text{${rawGain.replace(/[{}]/g, '') || '?'}}`, valid: false };
  }
}
