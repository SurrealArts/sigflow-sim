import { GitMerge, Network, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InspectorPanel } from './components/InspectorPanel';
import { MasonPanel, type MasonFocusSelection, buildMasonHighlight } from './components/MasonPanel';
import { ReductionPanel } from './components/ReductionPanel';
import { ReferenceDialog } from './components/ReferenceDialog';
import { SFGCanvas, type SFGCanvasHandle } from './components/SFGCanvas';
import { Toolbar, type ToolMode } from './components/Toolbar';
import { PRESETS } from './data/presets';
import { solveByMason } from './engine/mason';
import { cloneGraph } from './engine/normalize';
import { solveByReduction } from './engine/reduction';
import { verifyEquivalence } from './engine/verify';
import type { SFGEdge, SFGGraph, SFGNode } from './types/graph';
import { autoLayoutGraph, computeEdgeGeometry, suggestCurveOffset } from './utils/geometry';

type ActiveTab = 'edit' | 'reduction' | 'mason';

const STORAGE_KEY = 'sigflow-sim:state:v1';
const MAX_HISTORY = 50;

function loadInitialState(): { graph: SFGGraph; presetId: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { graph?: SFGGraph; presetId?: string };
      if (parsed.graph && Array.isArray(parsed.graph.nodes) && Array.isArray(parsed.graph.edges)) {
        return { graph: parsed.graph, presetId: parsed.presetId ?? 'custom' };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return { graph: cloneGraph(PRESETS[0].graph), presetId: PRESETS[0].id };
}

function getSystemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function getInitialResolvedDark(): boolean {
  try {
    const stored = localStorage.getItem('color-scheme');
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
  } catch {
    // ignore
  }
  return getSystemPrefersDark();
}

export default function App() {
  const initial = useMemo(loadInitialState, []);

  const [graph, setGraph] = useState<SFGGraph>(initial.graph);
  const [activePresetId, setActivePresetId] = useState<string>(initial.presetId);
  const [history, setHistory] = useState<SFGGraph[]>([initial.graph]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);

  const [mode, setMode] = useState<ToolMode>('select');
  const [activeTab, setActiveTab] = useState<ActiveTab>('edit');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [reductionStepIdx, setReductionStepIdx] = useState(0);
  const [reductionPhase, setReductionPhase] = useState<'before' | 'after'>('after');
  const [masonSelection, setMasonSelection] = useState<MasonFocusSelection>({ kind: 'all' });

  const [refOpen, setRefOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [isDarkResolved, setIsDarkResolved] = useState<boolean>(getInitialResolvedDark);

  const canvasRef = useRef<SFGCanvasHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Persist graph in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ graph, presetId: activePresetId }));
    } catch {
      // ignore quota errors
    }
  }, [graph, activePresetId]);

  // Sync theme with OS preference changes & other tabs (Modern Web Guidance)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      try {
        const stored = localStorage.getItem('color-scheme');
        if (stored === 'dark' || stored === 'light') {
          setIsDarkResolved(stored === 'dark');
          const meta = document.querySelector('meta[name="color-scheme"]');
          if (meta) meta.setAttribute('content', stored);
        } else {
          setIsDarkResolved(mq.matches);
          const meta = document.querySelector('meta[name="color-scheme"]');
          if (meta) meta.setAttribute('content', 'light dark');
        }
      } catch {
        setIsDarkResolved(mq.matches);
      }
    };
    mq.addEventListener('change', sync);
    window.addEventListener('storage', sync);
    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const targetDark = !isDarkResolved;
    const target = targetDark ? 'dark' : 'light';
    const sysDark = getSystemPrefersDark();
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (targetDark === sysDark) {
        localStorage.removeItem('color-scheme');
        if (meta) meta.setAttribute('content', 'light dark');
      } else {
        localStorage.setItem('color-scheme', target);
        if (meta) meta.setAttribute('content', target);
      }
    } catch {
      if (meta) meta.setAttribute('content', target);
    }
    setIsDarkResolved(targetDark);
    setStatusMessage(`Switched to ${target} theme`);
  }, [isDarkResolved]);

  const commitGraph = useCallback(
    (next: SFGGraph, nextPresetId = 'custom') => {
      const snap = cloneGraph(next);
      setGraph(snap);
      setActivePresetId(nextPresetId);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const updated = [...sliced, snap].slice(-MAX_HISTORY);
        setHistoryIdx(updated.length - 1);
        return updated;
      });
    },
    [historyIdx]
  );

  const canUndo = historyIdx > 0;
  const canRedo = historyIdx < history.length - 1;

  const undo = useCallback(() => {
    if (!canUndo) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    setGraph(cloneGraph(history[nextIdx]));
    setActivePresetId('custom');
    setStatusMessage('Undid last change');
  }, [canUndo, history, historyIdx]);

  const redo = useCallback(() => {
    if (!canRedo) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setGraph(cloneGraph(history[nextIdx]));
    setActivePresetId('custom');
    setStatusMessage('Redid change');
  }, [canRedo, history, historyIdx]);

  // Reactive solvers
  const reductionResult = useMemo(() => solveByReduction(graph), [graph]);
  const masonResult = useMemo(() => solveByMason(graph), [graph]);
  const isEquivalent = useMemo(
    () =>
      reductionResult.ok &&
      masonResult.ok &&
      verifyEquivalence(reductionResult.finalExpr, masonResult.finalExpr),
    [reductionResult, masonResult]
  );

  // Clamp reduction step index when graph changes
  useEffect(() => {
    if (reductionResult.steps.length === 0) {
      setReductionStepIdx(0);
    } else if (reductionStepIdx >= reductionResult.steps.length) {
      setReductionStepIdx(reductionResult.steps.length - 1);
    }
  }, [reductionResult.steps.length, reductionStepIdx]);

  const handleSelectPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const next = cloneGraph(preset.graph);
    commitGraph(next, preset.id);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setReductionStepIdx(0);
    setReductionPhase('after');
    setMasonSelection({ kind: 'all' });
    setStatusMessage(`Loaded preset: ${preset.name}`);
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleAddNode = (x: number, y: number) => {
    const existingLabels = new Set(graph.nodes.map((n) => n.label));
    let nIdx = 1;
    while (existingLabels.has(`X${nIdx}`)) nIdx++;
    const id = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const hasInput = graph.nodes.some((n) => n.role === 'input');
    const hasOutput = graph.nodes.some((n) => n.role === 'output');
    const role = !hasInput ? 'input' : !hasOutput ? 'output' : 'internal';
    const nextNode: SFGNode = { id, label: `X${nIdx}`, x, y, role };
    const next = { ...graph, nodes: [...graph.nodes, nextNode] };
    commitGraph(next);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setStatusMessage(`Added node ${nextNode.label}`);
  };

  const handleAddEdge = (sourceId: string, targetId: string): string | null => {
    const id = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const curveOffset = suggestCurveOffset(graph.edges, sourceId, targetId);
    const nextEdge: SFGEdge = { id, source: sourceId, target: targetId, gain: '1', curveOffset };
    const next = { ...graph, edges: [...graph.edges, nextEdge] };
    commitGraph(next);
    setSelectedNodeId(null);
    setSelectedEdgeId(id);
    setStatusMessage('Added branch');
    return id;
  };

  const handleUpdateNode = (nodeId: string, patch: Partial<Pick<SFGNode, 'label' | 'role'>>) => {
    const nextNodes = graph.nodes.map((n) => {
      if (n.id === nodeId) return { ...n, ...patch };
      // Ensure single input / single output
      if (patch.role === 'input' && n.role === 'input') return { ...n, role: 'internal' as const };
      if (patch.role === 'output' && n.role === 'output') return { ...n, role: 'internal' as const };
      return n;
    });
    commitGraph({ ...graph, nodes: nextNodes });
  };

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const next: SFGGraph = {
        nodes: graph.nodes.filter((n) => n.id !== nodeId),
        edges: graph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId)
      };
      commitGraph(next);
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      setStatusMessage('Deleted node');
    },
    [commitGraph, graph, selectedNodeId]
  );

  const handleUpdateEdgeGain = (edgeId: string, gain: string) => {
    const nextEdges = graph.edges.map((e) => (e.id === edgeId ? { ...e, gain } : e));
    commitGraph({ ...graph, edges: nextEdges });
  };

  const handleUpdateEdgeCurveLive = (edgeId: string, curveOffset: number) => {
    setGraph((prev) => ({
      ...prev,
      edges: prev.edges.map((e) => (e.id === edgeId ? { ...e, curveOffset } : e))
    }));
  };

  const handleCommitEdgeCurve = (edgeId: string, curveOffset: number) => {
    const nextEdges = graph.edges.map((e) => (e.id === edgeId ? { ...e, curveOffset } : e));
    commitGraph({ ...graph, edges: nextEdges });
  };

  const handleReverseEdge = (edgeId: string) => {
    const nextEdges = graph.edges.map((e) =>
      e.id === edgeId ? { ...e, source: e.target, target: e.source } : e
    );
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage('Reversed branch direction');
  };

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      const next: SFGGraph = {
        ...graph,
        edges: graph.edges.filter((e) => e.id !== edgeId)
      };
      commitGraph(next);
      if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
      setStatusMessage('Deleted branch');
    },
    [commitGraph, graph, selectedEdgeId]
  );

  const handleAutoLayout = () => {
    const laidOut = autoLayoutGraph(graph);
    commitGraph(laidOut, activePresetId);
    setStatusMessage('Auto-arranged nodes left-to-right');
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleClearGraph = () => {
    const minimal: SFGGraph = {
      nodes: [
        { id: 'nR', label: 'R', x: 140, y: 260, role: 'input' },
        { id: 'nY', label: 'Y', x: 560, y: 260, role: 'output' }
      ],
      edges: [{ id: 'e1', source: 'nR', target: 'nY', gain: 'G1', curveOffset: 0 }]
    };
    commitGraph(minimal);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setStatusMessage('Reset to minimal R → Y diagram');
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sigflow-${activePresetId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported JSON diagram');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SFGGraph;
      if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        throw new Error('Invalid SFG JSON schema');
      }
      commitGraph(parsed, 'custom');
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setStatusMessage(`Imported ${file.name}`);
      window.requestAnimationFrame(() => canvasRef.current?.fitView());
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to import JSON');
    }
  };

  const handleExportSvg = () => {
    // Build a clean standalone SVG with embedded text labels
    const pad = 80;
    const xs = graph.nodes.map((n) => n.x);
    const ys = graph.nodes.map((n) => n.y);
    const minX = (xs.length ? Math.min(...xs) : 0) - pad;
    const minY = (ys.length ? Math.min(...ys) : 0) - pad - 40;
    const maxX = (xs.length ? Math.max(...xs) : 600) + pad;
    const maxY = (ys.length ? Math.max(...ys) : 400) + pad;
    const width = Math.max(300, maxX - minX);
    const height = Math.max(240, maxY - minY);

    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const edgesMarkup = graph.edges
      .map((edge) => {
        const s = nodeMap.get(edge.source);
        const t = nodeMap.get(edge.target);
        if (!s || !t) return '';
        const g = computeEdgeGeometry(s, t, edge.curveOffset ?? 0);
        return `
          <path d="${g.pathD}" fill="none" stroke="#475569" stroke-width="2" />
          <polygon points="-7,-4.5 7,0 -7,4.5" transform="translate(${g.arrowPoint.x.toFixed(1)},${g.arrowPoint.y.toFixed(1)}) rotate(${g.arrowAngleDeg.toFixed(1)})" fill="#475569" />
          <text x="${g.labelPoint.x.toFixed(1)}" y="${g.labelPoint.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="monospace" font-size="13" font-weight="600" fill="#0f172a">${escapeXml(edge.gain)}</text>
        `;
      })
      .join('');

    const nodesMarkup = graph.nodes
      .map((n) => {
        const stroke = n.role === 'input' ? '#059669' : n.role === 'output' ? '#d97706' : '#0f172a';
        const fill = n.role === 'input' ? '#ecfdf5' : n.role === 'output' ? '#fffbeb' : '#ffffff';
        return `
          <circle cx="${n.x}" cy="${n.y}" r="20" fill="${fill}" stroke="${stroke}" stroke-width="2.5" />
          <text x="${n.x}" y="${n.y}" text-anchor="middle" dominant-baseline="central" font-family="monospace" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(n.label)}</text>
        `;
      })
      .join('');

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">
  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#ffffff" />
  ${edgesMarkup}
  ${nodesMarkup}
</svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sigflow-${activePresetId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported SVG diagram');
  };

  const handleCopyLatex = async (latex: string) => {
    try {
      await navigator.clipboard.writeText(latex);
      setStatusMessage('LaTeX copied to clipboard');
    } catch {
      setStatusMessage('Clipboard access denied');
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        setMode('select');
        setMasonSelection({ kind: 'all' });
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'v') setMode('select');
      else if (k === 'n') setMode('add-node');
      else if (k === 'b') setMode('add-edge');
      else if (k === 'x') setMode('delete');
      else if (k === 'f') canvasRef.current?.fitView();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && activeTab === 'edit') {
        if (selectedEdgeId) handleDeleteEdge(selectedEdgeId);
        else if (selectedNodeId) handleDeleteNode(selectedNodeId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleDeleteEdge, handleDeleteNode, redo, selectedEdgeId, selectedNodeId, undo]);

  // Decide what graph & highlights the canvas renders based on activeTab
  const currentReductionStep =
    reductionResult.ok && reductionResult.steps.length > 0
      ? reductionResult.steps[Math.min(reductionStepIdx, reductionResult.steps.length - 1)]
      : null;

  const canvasGraph = useMemo(() => {
    if (activeTab === 'reduction' && currentReductionStep) {
      return reductionPhase === 'before'
        ? currentReductionStep.graphBefore
        : currentReductionStep.graphAfter;
    }
    if (activeTab === 'mason' && masonResult.ok) {
      return masonResult.normalizedGraph;
    }
    return graph;
  }, [activeTab, currentReductionStep, reductionPhase, masonResult, graph]);

  const masonHighlight = useMemo(() => {
    if (activeTab !== 'mason') return undefined;
    return buildMasonHighlight(masonResult, masonSelection);
  }, [activeTab, masonResult, masonSelection]);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph.nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => graph.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph.edges, selectedEdgeId]
  );

  return (
    <div className="app-shell">
      <Toolbar
        mode={mode}
        onModeChange={(m) => {
          setMode(m);
          if (activeTab !== 'edit') setActiveTab('edit');
        }}
        presets={PRESETS}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onFitView={() => canvasRef.current?.fitView()}
        onAutoLayout={handleAutoLayout}
        onImportJson={() => fileInputRef.current?.click()}
        onExportJson={handleExportJson}
        onExportSvg={handleExportSvg}
        onOpenReference={() => setRefOpen(true)}
        isDarkResolved={isDarkResolved}
        onToggleTheme={toggleTheme}
        statusMessage={statusMessage}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="Import diagram JSON file"
        onChange={handleImportFile}
      />

      <main className="workbench">
        <section className="canvas-pane" aria-label="Signal flow graph canvas">
          <SFGCanvas
            ref={canvasRef}
            graph={canvasGraph}
            editable={activeTab === 'edit'}
            mode={mode}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            onSelectNode={(id) => {
              setSelectedNodeId(id);
              if (id) setSelectedEdgeId(null);
            }}
            onSelectEdge={(id) => {
              setSelectedEdgeId(id);
              if (id) setSelectedNodeId(null);
            }}
            onMoveNodesLive={(nodes) => setGraph((prev) => ({ ...prev, nodes }))}
            onCommitNodesMove={(nodes) => commitGraph({ ...graph, nodes })}
            onAddNode={handleAddNode}
            onAddEdge={handleAddEdge}
            onUpdateEdgeGain={handleUpdateEdgeGain}
            onUpdateEdgeCurveLive={handleUpdateEdgeCurveLive}
            onCommitEdgeCurve={handleCommitEdgeCurve}
            onDeleteNode={handleDeleteNode}
            onDeleteEdge={handleDeleteEdge}
            reductionHighlight={
              activeTab === 'reduction' && currentReductionStep
                ? {
                    phase: reductionPhase,
                    highlight:
                      reductionPhase === 'before'
                        ? currentReductionStep.highlightBefore
                        : currentReductionStep.highlightAfter
                  }
                : undefined
            }
            reductionBanner={
              activeTab === 'reduction' && currentReductionStep
                ? {
                    stepIndex: currentReductionStep.stepIndex,
                    totalSteps: reductionResult.steps.length - 1,
                    title: currentReductionStep.title,
                    phase: reductionPhase,
                    onPhaseChange: setReductionPhase,
                    canPrev: reductionStepIdx > 0,
                    canNext: reductionStepIdx < reductionResult.steps.length - 1,
                    onPrev: () => setReductionStepIdx((i) => Math.max(0, i - 1)),
                    onNext: () =>
                      setReductionStepIdx((i) => Math.min(reductionResult.steps.length - 1, i + 1))
                  }
                : undefined
            }
            masonHighlight={masonHighlight}
            normalizedNote={activeTab === 'mason' ? masonResult.normalizedNote : undefined}
          />
        </section>

        <aside className="side-pane" aria-label="Inspector and symbolic solvers">
          <div className="side-tabs" role="tablist" aria-label="Workspace mode">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'edit'}
              className="tab-btn"
              onClick={() => setActiveTab('edit')}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Inspector</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'reduction'}
              className="tab-btn"
              onClick={() => setActiveTab('reduction')}
            >
              <GitMerge size={14} aria-hidden="true" />
              <span>Reduction</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mason'}
              className="tab-btn"
              onClick={() => setActiveTab('mason')}
            >
              <Network size={14} aria-hidden="true" />
              <span>Mason&apos;s Rule</span>
            </button>
          </div>

          <div className="side-body" role="tabpanel">
            {activeTab === 'edit' && (
              <InspectorPanel
                graph={graph}
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                onUpdateNode={handleUpdateNode}
                onDeleteNode={handleDeleteNode}
                onUpdateEdgeGain={handleUpdateEdgeGain}
                onUpdateEdgeCurve={(edgeId, curveOffset) => {
                  const nextEdges = graph.edges.map((e) =>
                    e.id === edgeId ? { ...e, curveOffset } : e
                  );
                  commitGraph({ ...graph, edges: nextEdges });
                }}
                onReverseEdge={handleReverseEdge}
                onDeleteEdge={handleDeleteEdge}
                onClearGraph={handleClearGraph}
              />
            )}

            {activeTab === 'reduction' && (
              <ReductionPanel
                result={reductionResult}
                isEquivalentToMason={isEquivalent}
                activeStepIndex={reductionStepIdx}
                phase={reductionPhase}
                onSelectStep={setReductionStepIdx}
                onPhaseChange={setReductionPhase}
                onCopyLatex={handleCopyLatex}
              />
            )}

            {activeTab === 'mason' && (
              <MasonPanel
                result={masonResult}
                isEquivalentToReduction={isEquivalent}
                selection={masonSelection}
                onSelect={setMasonSelection}
                onCopyLatex={handleCopyLatex}
              />
            )}
          </div>
        </aside>
      </main>

      <ReferenceDialog open={refOpen} onClose={() => setRefOpen(false)} />
    </div>
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
