import {
  Activity,
  BookOpen,
  Box,
  CirclePlus,
  Download,
  FilePlus2,
  GitBranchPlus,
  Hand,
  LayoutGrid,
  Maximize2,
  Minus,
  Moon,
  MousePointer2,
  Plus,
  PlusCircle,
  Redo2,
  Share2,
  SquarePlus,
  Sun,
  Trash2,
  Undo2,
  Upload
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DiagramViewMode, PresetDefinition } from '../types/graph';

export type ToolMode = 'select' | 'pan' | 'add-node' | 'add-sum' | 'add-edge' | 'delete';

interface ToolbarProps {
  viewMode: DiagramViewMode;
  onViewModeChange: (viewMode: DiagramViewMode) => void;
  componentScale: number;
  onComponentScaleChange: (scale: number) => void;
  physicsEnabled: boolean;
  onTogglePhysics: () => void;
  mode: ToolMode;
  onModeChange: (mode: ToolMode) => void;
  presets: PresetDefinition[];
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  onNewBlank: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFitView: () => void;
  onAutoLayout: () => void;
  onOpenImport: () => void;
  onOpenExportAs: () => void;
  onOpenReference: () => void;
  isDarkResolved: boolean;
  onToggleTheme: () => void;
  statusMessage: string;
}

export function Toolbar({
  viewMode,
  onViewModeChange,
  componentScale,
  onComponentScaleChange,
  physicsEnabled,
  onTogglePhysics,
  mode,
  onModeChange,
  presets,
  activePresetId,
  onSelectPreset,
  onNewBlank,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onFitView,
  onAutoLayout,
  onOpenImport,
  onOpenExportAs,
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
            <div className="brand-title-row">
              <span className="brand-title">SigFlow Sim</span>
              <span className="brand-version" title={`Version v${__APP_VERSION__}`}>
                v{__APP_VERSION__}
              </span>
            </div>
            <span className="brand-sub">Block Diagram &amp; SFG Symbolic Solver</span>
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
          <div role="group" aria-label="Representation view" className="toolbar-group view-switch">
            <button
              type="button"
              className="btn"
              aria-pressed={viewMode === 'block'}
              aria-label="Block diagram view"
              title="Block Diagram View (Boxes & Summing Junctions)"
              onClick={() => onViewModeChange('block')}
            >
              <Box size={14} aria-hidden="true" />
              <span>Block</span>
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={viewMode === 'sfg'}
              aria-label="Signal flow graph view"
              title="Signal Flow Graph View (Nodes & Directed Branches)"
              onClick={() => onViewModeChange('sfg')}
            >
              <Share2 size={14} aria-hidden="true" />
              <span>SFG</span>
            </button>
          </div>

          <div role="group" aria-label="Presets and new diagram" className="toolbar-group">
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
              {activePresetId === 'blank' && <option value="blank">Blank Diagram</option>}
              {activePresetId === 'custom' && <option value="custom">Custom Diagram</option>}
            </select>
            <button
              type="button"
              className="btn"
              aria-label="New blank diagram"
              title="New Blank Diagram"
              onClick={onNewBlank}
            >
              <FilePlus2 size={15} aria-hidden="true" />
              <span>New</span>
            </button>
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          <div role="group" aria-label="Canvas mode" className="toolbar-group">
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'select'}
              aria-label="Select and box-marquee (V)"
              title="Select, Drag & Box-Marquee (V)"
              onClick={() => onModeChange('select')}
            >
              <MousePointer2 size={15} aria-hidden="true" />
              <span>Select</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-pressed={mode === 'pan'}
              aria-label="Pan canvas (H or hold Space)"
              title="Pan Canvas (H or hold Space)"
              onClick={() => onModeChange('pan')}
            >
              <Hand size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'add-node'}
              aria-label={viewMode === 'block' ? 'Add block or split wire (N)' : 'Add node or split wire (N)'}
              title={viewMode === 'block' ? 'Add Block [G] / Split Wire (N)' : 'Add Node X / Split Wire (N)'}
              onClick={() => onModeChange('add-node')}
            >
              {viewMode === 'block' ? (
                <SquarePlus size={15} aria-hidden="true" />
              ) : (
                <PlusCircle size={15} aria-hidden="true" />
              )}
              <span>{viewMode === 'block' ? 'Block' : 'Node'}</span>
            </button>
            {viewMode === 'block' && (
              <button
                type="button"
                className="btn"
                aria-pressed={mode === 'add-sum'}
                aria-label="Add summing junction circle-cross (S)"
                title="Add Summing Junction ⊕ (S)"
                onClick={() => onModeChange('add-sum')}
              >
                <CirclePlus size={15} aria-hidden="true" />
                <span>Sum ⊕</span>
              </button>
            )}
            <button
              type="button"
              className="btn"
              aria-pressed={mode === 'add-edge'}
              aria-label="Connect arrow or wire (B)"
              title="Connect Arrow / Wire (B) — Drag or click source → target"
              onClick={() => onModeChange('add-edge')}
            >
              <GitBranchPlus size={15} aria-hidden="true" />
              <span>Connect</span>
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

          <div role="group" aria-label="Physics and layout" className="toolbar-group">
            <button
              type="button"
              className="btn"
              aria-pressed={physicsEnabled}
              aria-label="Toggle reactive elastic physics (P)"
              title="Reactive Elastic Physics (P)"
              onClick={onTogglePhysics}
            >
              <Activity size={15} aria-hidden="true" />
              <span>Elastic</span>
            </button>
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
              title="Auto-Arrange (Respects Linear Nodes)"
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
            <div className="scale-pill" role="group" aria-label="Component absolute scale">
              <button
                type="button"
                className="math-code-btn"
                aria-label="Decrease component scale"
                title="Shrink components (stretched layout)"
                onClick={() =>
                  onComponentScaleChange(Math.max(0.7, Number((componentScale - 0.1).toFixed(2))))
                }
              >
                <Minus size={11} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="math-code-btn"
                aria-label="Reset component scale to 100%"
                title="Absolute Component Scale (Click to reset 100%)"
                onClick={() => onComponentScaleChange(1)}
              >
                <span className="scale-readout">{Math.round(componentScale * 100)}%</span>
              </button>
              <button
                type="button"
                className="math-code-btn"
                aria-label="Increase component scale"
                title="Enlarge components (compact layout)"
                onClick={() =>
                  onComponentScaleChange(Math.min(1.5, Number((componentScale + 0.1).toFixed(2))))
                }
              >
                <Plus size={11} aria-hidden="true" />
              </button>
            </div>
          </div>

          <span role="separator" aria-orientation="vertical" className="toolbar-sep" />

          <div role="group" aria-label="Import, export, and help" className="toolbar-group">
            <button
              type="button"
              className="btn"
              aria-label="Import JSON or text diagram"
              title="Import Paste / File"
              onClick={onOpenImport}
            >
              <Upload size={15} aria-hidden="true" />
              <span>Import</span>
            </button>
            <button
              type="button"
              className="btn"
              aria-label="Export As Text, JSON, SVG, or PNG"
              title="Export As… (Text / JSON / SVG / PNG)"
              onClick={onOpenExportAs}
            >
              <Download size={15} aria-hidden="true" />
              <span>Export As…</span>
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
