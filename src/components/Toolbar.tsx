import {
  BookOpen,
  Download,
  GitBranchPlus,
  LayoutGrid,
  Maximize2,
  Moon,
  MousePointer2,
  PlusCircle,
  Redo2,
  Sun,
  Trash2,
  Undo2,
  Upload
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { PresetDefinition } from '../types/graph';

export type ToolMode = 'select' | 'add-node' | 'add-edge' | 'delete';

interface ToolbarProps {
  mode: ToolMode;
  onModeChange: (mode: ToolMode) => void;
  presets: PresetDefinition[];
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFitView: () => void;
  onAutoLayout: () => void;
  onImportJson: () => void;
  onExportJson: () => void;
  onExportSvg: () => void;
  onOpenReference: () => void;
  isDarkResolved: boolean;
  onToggleTheme: () => void;
  statusMessage: string;
}

export function Toolbar({
  mode,
  onModeChange,
  presets,
  activePresetId,
  onSelectPreset,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onFitView,
  onAutoLayout,
  onImportJson,
  onExportJson,
  onExportSvg,
  onOpenReference,
  isDarkResolved,
  onToggleTheme,
  statusMessage
}: ToolbarProps) {
  const barRef = useRef<HTMLDivElement>(null);

  // Roving tabindex fallback when native focusgroup is unsupported (Modern Web Guidance)
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || 'focusGroup' in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(bar.querySelectorAll<HTMLElement>('button, select'));
    const items = getItems();
    items.forEach((el, idx) => {
      el.tabIndex = idx === 0 ? 0 : -1;
    });

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      const current = getItems();
      if (current.includes(target)) {
        current.forEach((el) => {
          el.tabIndex = el === target ? 0 : -1;
        });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const current = getItems();
      const idx = current.indexOf(document.activeElement as HTMLElement);
      if (idx === -1) return;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + current.length) % current.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + current.length) % current.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = current.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        current[nextIdx].focus();
      }
    };

    bar.addEventListener('focusin', onFocusIn);
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            SFG
          </div>
          <div className="brand-text">
            <span className="brand-title">SigFlow Sim</span>
            <span className="brand-sub">Signal Flow Graph &amp; Symbolic Solver</span>
          </div>
        </div>

        <div
          ref={barRef}
          role="toolbar"
          {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
          aria-label="Diagram tools"
          aria-controls="sfg-canvas"
          className="toolbar-main"
        >
          <div role="group" aria-label="Presets" className="toolbar-group">
            <select
              aria-label="Load preset diagram"
              className="preset-select"
              value={activePresetId}
              onChange={(e) => onSelectPreset(e.target.value)}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              {activePresetId === 'custom' && <option value="custom">Custom Diagram</option>}
            </select>
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          <div role="group" aria-label="Canvas mode" className="toolbar-group">
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'select'}
              aria-label="Select and move (V)"
              title="Select & Move (V)"
              onClick={() => onModeChange('select')}
            >
              <MousePointer2 size={15} aria-hidden="true" />
              <span>Select</span>
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'add-node'}
              aria-label="Add node (N)"
              title="Add Node (N)"
              onClick={() => onModeChange('add-node')}
            >
              <PlusCircle size={15} aria-hidden="true" />
              <span>Node</span>
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'add-edge'}
              aria-label="Add branch (B)"
              title="Add Branch (B)"
              onClick={() => onModeChange('add-edge')}
            >
              <GitBranchPlus size={15} aria-hidden="true" />
              <span>Branch</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-pressed={mode === 'delete'}
              aria-label="Delete tool (X)"
              title="Delete Tool (X)"
              onClick={() => onModeChange('delete')}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          <div role="group" aria-label="History and layout" className="toolbar-group">
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Undo (Ctrl+Z)"
              title="Undo (Ctrl+Z)"
              aria-disabled={!canUndo}
              onClick={() => {
                if (canUndo) onUndo();
              }}
            >
              <Undo2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Redo (Ctrl+Y)"
              title="Redo (Ctrl+Y)"
              aria-disabled={!canRedo}
              onClick={() => {
                if (canRedo) onRedo();
              }}
            >
              <Redo2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Auto-layout nodes"
              title="Auto-Layout Left-to-Right"
              onClick={onAutoLayout}
            >
              <LayoutGrid size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Fit diagram to view (F)"
              title="Fit to View (F)"
              onClick={onFitView}
            >
              <Maximize2 size={15} aria-hidden="true" />
            </button>
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          <div role="group" aria-label="Import, export, and help" className="toolbar-group">
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Import JSON"
              title="Import JSON"
              onClick={onImportJson}
            >
              <Upload size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Export JSON"
              title="Export JSON"
              onClick={onExportJson}
            >
              <Download size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn"
              aria-label="Export SVG"
              title="Export SVG Diagram"
              onClick={onExportSvg}
            >
              <span>SVG</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label={isDarkResolved ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDarkResolved ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={onToggleTheme}
            >
              {isDarkResolved ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="btn"
              aria-label="Axioms and syntax reference"
              title="Axioms, Mason's Formula & Shortcuts"
              onClick={onOpenReference}
            >
              <BookOpen size={15} aria-hidden="true" />
              <span>Axioms</span>
            </button>
          </div>
        </div>
      </header>
      <p role="status" className="sr-only">
        {statusMessage}
      </p>
    </>
  );
}
