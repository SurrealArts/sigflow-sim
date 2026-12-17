import { ChevronDown, ChevronUp, GitMerge, Network, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImportExportDialog, type ImportExportTab } from './components/ImportExportDialog';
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
import type { DiagramViewMode, SFGEdge, SFGGraph, SFGNode } from './types/graph';
import { autoLayoutGraph, detectLinearSpine } from './utils/geometry';
import {
  collapseBlockToNode,
  createBlankGraph,
  expandNodeToBlock,
  flipEdgeGainSign,
  insertNodeOnEdge,
  nextGainSymbol,
  nextNodeLabel,
  spawnBlockOnCanvas,
  spawnNodeOnCanvas,
  spawnSummingJunction,
  swapInputOutputRoles,
  toggleEdgeWireOrBlock
} from './utils/graphOps';
import {
  type SelectionSet,
  alignSelectedNodes,
  deleteSelection,
  emptySelection
} from './utils/selection';

type ActiveTab = 'edit' | 'reduction' | 'mason';
type SheetState = 'minimized' | 'half' | 'expanded';

const STORAGE_KEY = 'sigflow-sim:state:v2';
const MAX_HISTORY = 50;

function loadInitialState(): {
  graph: SFGGraph;
  presetId: string;
  viewMode: DiagramViewMode;
  physicsEnabled: boolean;
  componentScale: number;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        graph?: SFGGraph;
        presetId?: string;
        viewMode?: DiagramViewMode;
        physicsEnabled?: boolean;
        componentScale?: number;
      };
      if (parsed.graph && Array.isArray(parsed.graph.nodes) && Array.isArray(parsed.graph.edges)) {
        return {
          graph: parsed.graph,
          presetId: parsed.presetId ?? 'custom',
          viewMode: parsed.viewMode === 'sfg' ? 'sfg' : 'block',
          physicsEnabled: parsed.physicsEnabled ?? true,
          componentScale:
            typeof parsed.componentScale === 'number' &&
            parsed.componentScale >= 0.7 &&
            parsed.componentScale <= 1.5
              ? parsed.componentScale
              : 1
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return {
    graph: cloneGraph(PRESETS[0].graph),
    presetId: PRESETS[0].id,
    viewMode: 'block',
    physicsEnabled: true,
    componentScale: 1
  };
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
  const [viewMode, setViewMode] = useState<DiagramViewMode>(initial.viewMode);
  const [componentScale, setComponentScale] = useState<number>(initial.componentScale);
  const [physicsEnabled, setPhysicsEnabled] = useState<boolean>(initial.physicsEnabled);
  const [history, setHistory] = useState<SFGGraph[]>([initial.graph]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);

  const [mode, setMode] = useState<ToolMode>('select');
  const [activeTab, setActiveTab] = useState<ActiveTab>('edit');
  const [sheetState, setSheetState] = useState<SheetState>('minimized');
  const [selection, setSelection] = useState<SelectionSet>(emptySelection);

  const selectOnlyNode = useCallback((nodeId: string | null) => {
    setSelection(nodeId ? { nodeIds: new Set([nodeId]), edgeIds: new Set() } : emptySelection());
  }, []);

  const selectOnlyEdge = useCallback((edgeId: string | null) => {
    setSelection(edgeId ? { nodeIds: new Set(), edgeIds: new Set([edgeId]) } : emptySelection());
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(emptySelection());
  }, []);

  const [reductionStepIdx, setReductionStepIdx] = useState(0);
  const [reductionPhase, setReductionPhase] = useState<'before' | 'after'>('after');
  const [reductionPlaying, setReductionPlaying] = useState(false);
  const [masonSelection, setMasonSelection] = useState<MasonFocusSelection>({ kind: 'all' });

  const [refOpen, setRefOpen] = useState(false);
  const [ioDialog, setIoDialog] = useState<{ open: boolean; tab: ImportExportTab }>({
    open: false,
    tab: 'export'
  });
  const [statusMessage, setStatusMessage] = useState('');
  const [isDarkResolved, setIsDarkResolved] = useState<boolean>(getInitialResolvedDark);

  const canvasRef = useRef<SFGCanvasHandle>(null);

  // Persist graph & preferences (debounced 300ms to prevent main-thread stutter)
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ graph, presetId: activePresetId, viewMode, physicsEnabled, componentScale })
        );
      } catch {
        // ignore quota errors
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [graph, activePresetId, viewMode, physicsEnabled, componentScale]);

  // Sync theme with OS preference & other tabs (Modern Web Guidance)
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
    const prevSnap = cloneGraph(history[nextIdx]);
    setHistoryIdx(nextIdx);
    setGraph(prevSnap);
    setActivePresetId(prevSnap.nodes.length === 0 ? 'blank' : 'custom');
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

  // Reactive solvers — keyed to topology & gains only (immune to node x/y drag updates)
  const topologyKey = useMemo(() => {
    const nKey = graph.nodes.map((n) => `${n.id}:${n.label}:${n.role}`).join('|');
    const eKey = graph.edges.map((e) => `${e.id}:${e.source}->${e.target}:${e.gain}`).join('|');
    return `${nKey}__${eKey}`;
  }, [graph.nodes, graph.edges]);

  const latestGraphForSolver = useRef(graph);
  latestGraphForSolver.current = graph;

  const reductionResult = useMemo(
    () => solveByReduction(latestGraphForSolver.current),
    [topologyKey]
  );
  const masonResult = useMemo(
    () => solveByMason(latestGraphForSolver.current),
    [topologyKey]
  );
  const isEquivalent = useMemo(
    () =>
      reductionResult.ok &&
      masonResult.ok &&
      verifyEquivalence(reductionResult.finalExpr, masonResult.finalExpr),
    [reductionResult, masonResult]
  );

  useEffect(() => {
    if (reductionResult.steps.length === 0) {
      setReductionStepIdx(0);
      setReductionPlaying(false);
    } else if (reductionStepIdx >= reductionResult.steps.length) {
      setReductionStepIdx(reductionResult.steps.length - 1);
      setReductionPlaying(false);
    }
  }, [reductionResult.steps.length, reductionStepIdx]);

  // Stop reduction playback when switching away from Reduction tab
  useEffect(() => {
    if (activeTab !== 'reduction' && reductionPlaying) {
      setReductionPlaying(false);
    }
  }, [activeTab, reductionPlaying]);

  // Two-beat Reduction Playback: Step k Before ("Will Reduce") -> Step k After ("Reduced") -> Step k+1 Before
  useEffect(() => {
    if (!reductionPlaying || !reductionResult.ok) return;
    const total = reductionResult.steps.length;
    if (total <= 1) {
      setReductionPlaying(false);
      return;
    }

    const delay = reductionPhase === 'before' ? 1150 : 1250;
    const id = window.setTimeout(() => {
      if (reductionStepIdx === 0) {
        setReductionStepIdx(1);
        setReductionPhase('before');
      } else if (reductionPhase === 'before') {
        setReductionPhase('after');
      } else if (reductionStepIdx < total - 1) {
        setReductionStepIdx(reductionStepIdx + 1);
        setReductionPhase('before');
      } else {
        setReductionPlaying(false);
      }
    }, delay);

    return () => window.clearTimeout(id);
  }, [reductionPlaying, reductionResult.ok, reductionResult.steps.length, reductionStepIdx, reductionPhase]);

  const handleToggleReductionPlay = useCallback(() => {
    const total = reductionResult.steps.length;
    if (total <= 1) return;
    if (reductionPlaying) {
      setReductionPlaying(false);
      return;
    }
    if (reductionStepIdx === 0 || (reductionStepIdx >= total - 1 && reductionPhase === 'after')) {
      setReductionStepIdx(1);
      setReductionPhase('before');
    }
    setReductionPlaying(true);
  }, [reductionPlaying, reductionPhase, reductionResult.steps.length, reductionStepIdx]);

  const handleSelectPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const next = cloneGraph(preset.graph);
    commitGraph(next, preset.id);
    clearSelection();
    setReductionStepIdx(0);
    setReductionPhase('after');
    setMasonSelection({ kind: 'all' });
    setStatusMessage(`Loaded preset: ${preset.name}`);
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleNewBlank = () => {
    const blank = createBlankGraph();
    commitGraph(blank, 'blank');
    clearSelection();
    setReductionStepIdx(0);
    setReductionPhase('after');
    setReductionPlaying(false);
    setMasonSelection({ kind: 'all' });
    setActiveTab('edit');
    setStatusMessage('Created new blank diagram');
  };

  const handleSpawnNodeAt = (x: number, y: number) => {
    const res = spawnNodeOnCanvas(graph, x, y);
    commitGraph(res.graph);
    selectOnlyNode(res.createdNodeId);
    setStatusMessage(`Added node ${res.label}`);
  };

  const handleSpawnBlockAt = (x: number, y: number) => {
    const res = spawnBlockOnCanvas(graph, x, y);
    commitGraph(res.graph);
    selectOnlyEdge(res.createdEdgeId);
    setStatusMessage(`Spawned block ${res.gain}`);
  };

  const handleSpawnSumAt = (x: number, y: number) => {
    const res = spawnSummingJunction(graph, x, y);
    commitGraph(res.graph);
    selectOnlyNode(res.createdNodeId);
    setStatusMessage(`Added summing junction ${res.label} (⊕)`);
  };

  const handleAddAtCanvas = (x: number, y: number) => {
    if (mode === 'add-sum') {
      handleSpawnSumAt(x, y);
      return;
    }
    if (viewMode === 'block') {
      handleSpawnBlockAt(x, y);
    } else {
      handleSpawnNodeAt(x, y);
    }
  };

  const handleExpandNodeToBlock = (nodeId: string) => {
    const res = expandNodeToBlock(graph, nodeId);
    if (!res) return;
    commitGraph(res.graph);
    selectOnlyEdge(res.createdEdgeId);
    setStatusMessage(`Expanded node into block ${res.gain}`);
  };

  const handleCollapseBlockToNode = (edgeId: string) => {
    const res = collapseBlockToNode(graph, edgeId);
    if (!res) return;
    commitGraph(res.graph);
    selectOnlyNode(res.survivingNodeId);
    setStatusMessage('Collapsed block into node');
  };

  const handleToggleWireOrBlock = (edgeId: string) => {
    const res = toggleEdgeWireOrBlock(graph, edgeId);
    if (!res) return;
    commitGraph(res.graph);
    setStatusMessage(res.nextGain === '1' ? 'Converted block to unity wire' : `Converted wire to block ${res.nextGain}`);
  };

  const handleSwapInputOutput = () => {
    const swapped = swapInputOutputRoles(graph);
    commitGraph(swapped);
    setStatusMessage('Swapped Input ↔ Output terminals');
  };

  const handleRewireEdge = (edgeId: string, source: string, target: string) => {
    const nextEdges = graph.edges.map((e) =>
      e.id === edgeId ? { ...e, source, target, manualCurve: undefined, curveOffset: undefined } : e
    );
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage('Updated branch endpoints');
  };

  const handleSplitEdge = (edgeId: string, x: number, y: number) => {
    const edge = graph.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const src = graph.nodes.find((n) => n.id === edge.source);
    const tgt = graph.nodes.find((n) => n.id === edge.target);
    const newLabel = nextNodeLabel(graph.nodes);

    const newNodeId = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const bothLinear = src && tgt && src.linear !== false && tgt.linear !== false;
    const nodeY = bothLinear ? Math.round((src.y + tgt.y) / 2) : y;
    const newNode: SFGNode = {
      id: newNodeId,
      label: newLabel,
      x,
      y: nodeY,
      role: 'internal',
      linear: Boolean(bothLinear)
    };

    const eA: SFGEdge = {
      id: `e_${Date.now().toString(36)}_a`,
      source: edge.source,
      target: newNodeId,
      gain: edge.gain
    };
    const eB: SFGEdge = {
      id: `e_${Date.now().toString(36)}_b`,
      source: newNodeId,
      target: edge.target,
      gain: viewMode === 'block' ? nextGainSymbol(graph.edges, 'G') : '1'
    };

    const next: SFGGraph = {
      nodes: [...graph.nodes, newNode],
      edges: [...graph.edges.filter((e) => e.id !== edgeId), eA, eB]
    };
    commitGraph(next);
    selectOnlyEdge(eB.id);
    setStatusMessage(`Inserted ${newNode.label} along branch`);
  };

  const handleSplitEdgeWithSum = (
    edgeId: string,
    x: number,
    y: number,
    connectFromNodeId?: string
  ): string | null => {
    const res = insertNodeOnEdge(graph, edgeId, x, y, 'summing');
    if (!res) return null;
    if (connectFromNodeId) {
      const connEdge: SFGEdge = {
        id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        source: connectFromNodeId,
        target: res.createdNodeId,
        gain: '1'
      };
      commitGraph({
        nodes: res.graph.nodes,
        edges: [...res.graph.edges, connEdge]
      });
      selectOnlyEdge(connEdge.id);
      setStatusMessage(`Connected into new summing junction ${res.label} (⊕)`);
    } else {
      commitGraph(res.graph);
      selectOnlyNode(res.createdNodeId);
      setStatusMessage(`Inserted summing junction ${res.label} (⊕) inline`);
    }
    return res.createdNodeId;
  };

  const handleCreateTakeoffOnEdge = (edgeId: string, x: number, y: number): string | null => {
    const res = insertNodeOnEdge(graph, edgeId, x, y, 'takeoff');
    if (!res) return null;
    commitGraph(res.graph);
    selectOnlyNode(res.createdNodeId);
    setStatusMessage(`Created takeoff point ${res.label} (•) on wire`);
    return res.createdNodeId;
  };

  const handleAddEdge = (sourceId: string, targetId: string): string | null => {
    const id = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nextEdge: SFGEdge = {
      id,
      source: sourceId,
      target: targetId,
      gain: '1'
    };
    const next = { ...graph, edges: [...graph.edges, nextEdge] };
    commitGraph(next);
    selectOnlyEdge(id);
    setStatusMessage(
      viewMode === 'block'
        ? 'Connected signal arrow (double-click to add gain block)'
        : 'Added branch'
    );
    return id;
  };

  const handleUpdateNode = (
    nodeId: string,
    patch: Partial<Pick<SFGNode, 'label' | 'role' | 'linear' | 'nodeKind'>>
  ) => {
    const nextNodes = graph.nodes.map((n) => {
      if (n.id === nodeId) return { ...n, ...patch };
      if (patch.role === 'input' && n.role === 'input') return { ...n, role: 'internal' as const };
      if (patch.role === 'output' && n.role === 'output') return { ...n, role: 'internal' as const };
      return n;
    });
    commitGraph({ ...graph, nodes: nextNodes });
  };

  const handleToggleNodeLinear = (nodeId: string) => {
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const nextLinear = node.linear === false;
    handleUpdateNode(nodeId, { linear: nextLinear });
    setStatusMessage(`${node.label} set to ${nextLinear ? 'Linear Spine' : 'Free 2D'}`);
  };

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const next: SFGGraph = {
        nodes: graph.nodes.filter((n) => n.id !== nodeId),
        edges: graph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId)
      };
      commitGraph(next);
      setSelection((prev) => {
        if (!prev.nodeIds.has(nodeId)) return prev;
        const nodeIds = new Set(prev.nodeIds);
        nodeIds.delete(nodeId);
        return { nodeIds, edgeIds: new Set(prev.edgeIds) };
      });
      setStatusMessage('Deleted node');
    },
    [commitGraph, graph]
  );

  const handleUpdateEdgeGain = (edgeId: string, gain: string) => {
    const nextEdges = graph.edges.map((e) => (e.id === edgeId ? { ...e, gain } : e));
    commitGraph({ ...graph, edges: nextEdges });
  };

  const handleFlipEdgeSign = (edgeId: string) => {
    const edge = graph.edges.find((e) => e.id === edgeId);
    if (!edge) return;
    const nextGain = flipEdgeGainSign(edge.gain);
    handleUpdateEdgeGain(edgeId, nextGain);
    setStatusMessage(`Flipped gain sign to ${nextGain}`);
  };

  const handleUpdateEdgeCurveLive = (edgeId: string, curveOffset: number) => {
    setGraph((prev) => ({
      ...prev,
      edges: prev.edges.map((e) =>
        e.id === edgeId ? { ...e, curveOffset, manualCurve: true } : e
      )
    }));
  };

  const handleCommitEdgeCurve = (edgeId: string, curveOffset: number) => {
    const nextEdges = graph.edges.map((e) =>
      e.id === edgeId ? { ...e, curveOffset, manualCurve: true } : e
    );
    commitGraph({ ...graph, edges: nextEdges });
  };

  const handleResetEdgeAutoRoute = (edgeId: string) => {
    const nextEdges = graph.edges.map((e) =>
      e.id === edgeId ? { ...e, manualCurve: undefined, curveOffset: undefined } : e
    );
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage('Reset branch to auto-routing');
  };

  const handleResetAllAutoRoute = () => {
    const nextEdges = graph.edges.map((e) => ({
      ...e,
      manualCurve: undefined,
      curveOffset: undefined
    }));
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage('Auto-routed all branches');
  };

  const handleAutoDetectSpine = () => {
    const detected = autoLayoutGraph(detectLinearSpine(graph));
    commitGraph(detected);
    setStatusMessage('Detected linear spine and arranged diagram');
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleReverseEdge = (edgeId: string) => {
    const nextEdges = graph.edges.map((e) =>
      e.id === edgeId
        ? { ...e, source: e.target, target: e.source, manualCurve: undefined, curveOffset: undefined }
        : e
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
      setSelection((prev) => {
        if (!prev.edgeIds.has(edgeId)) return prev;
        const edgeIds = new Set(prev.edgeIds);
        edgeIds.delete(edgeId);
        return { nodeIds: new Set(prev.nodeIds), edgeIds };
      });
      setStatusMessage('Deleted branch');
    },
    [commitGraph, graph]
  );

  const handleDeleteSelection = useCallback(() => {
    if (selection.nodeIds.size === 0 && selection.edgeIds.size === 0) return;
    const next = deleteSelection(graph, selection);
    commitGraph(next);
    clearSelection();
    setStatusMessage(
      `Deleted ${selection.nodeIds.size} node(s) and ${selection.edgeIds.size} block(s)`
    );
  }, [clearSelection, commitGraph, graph, selection]);

  const handleBatchSetLinear = useCallback(
    (linear: boolean) => {
      if (selection.nodeIds.size === 0) return;
      const nextNodes = graph.nodes.map((n) =>
        selection.nodeIds.has(n.id) ? { ...n, linear } : { ...n }
      );
      commitGraph({ ...graph, nodes: nextNodes });
      setStatusMessage(
        `Set ${selection.nodeIds.size} node(s) to ${linear ? 'Linear Spine' : 'Free 2D'}`
      );
    },
    [commitGraph, graph, selection.nodeIds]
  );

  const handleBatchAlign = useCallback(
    (kind: 'horizontal' | 'vertical' | 'distribute-x') => {
      if (selection.nodeIds.size < 2) return;
      const next = alignSelectedNodes(graph, selection.nodeIds, kind);
      commitGraph(next);
      setStatusMessage(
        kind === 'horizontal'
          ? 'Aligned selected nodes horizontally'
          : kind === 'vertical'
            ? 'Aligned selected nodes vertically'
            : 'Distributed selected nodes evenly'
      );
    },
    [commitGraph, graph, selection.nodeIds]
  );

  const handleBatchFlipSigns = useCallback(() => {
    if (selection.edgeIds.size === 0) return;
    const nextEdges = graph.edges.map((e) =>
      selection.edgeIds.has(e.id) ? { ...e, gain: flipEdgeGainSign(e.gain) } : { ...e }
    );
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage(`Flipped sign on ${selection.edgeIds.size} selected block(s)`);
  }, [commitGraph, graph, selection.edgeIds]);

  const handleBatchAutoRoute = useCallback(() => {
    if (selection.edgeIds.size === 0) return;
    const nextEdges = graph.edges.map((e) =>
      selection.edgeIds.has(e.id)
        ? { ...e, manualCurve: undefined, curveOffset: undefined }
        : { ...e }
    );
    commitGraph({ ...graph, edges: nextEdges });
    setStatusMessage(`Auto-routed ${selection.edgeIds.size} selected block(s)`);
  }, [commitGraph, graph, selection.edgeIds]);

  const handleSelectAll = useCallback(() => {
    setSelection({
      nodeIds: new Set(graph.nodes.map((n) => n.id)),
      edgeIds: new Set(graph.edges.map((e) => e.id))
    });
    setStatusMessage(`Selected all ${graph.nodes.length} nodes and ${graph.edges.length} blocks`);
  }, [graph.edges, graph.nodes]);

  const handleNudgeSelection = useCallback(
    (dx: number, dy: number) => {
      const targetNodeIds = new Set(selection.nodeIds);
      if (targetNodeIds.size === 0 && selection.edgeIds.size > 0) {
        for (const e of graph.edges) {
          if (selection.edgeIds.has(e.id)) {
            targetNodeIds.add(e.source);
            targetNodeIds.add(e.target);
          }
        }
      }
      if (targetNodeIds.size === 0) return;
      const nextNodes = graph.nodes.map((n) =>
        targetNodeIds.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : { ...n }
      );
      commitGraph({ ...graph, nodes: nextNodes });
    },
    [commitGraph, graph, selection.edgeIds, selection.nodeIds]
  );

  const handleAutoLayout = () => {
    const laidOut = autoLayoutGraph(graph);
    commitGraph(laidOut, activePresetId);
    setStatusMessage('Auto-arranged nodes respecting linear flags');
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleImportGraph = (imported: SFGGraph, sourceLabel: string) => {
    commitGraph(imported, 'custom');
    clearSelection();
    setReductionStepIdx(0);
    setReductionPhase('after');
    setMasonSelection({ kind: 'all' });
    setStatusMessage(`Imported diagram from ${sourceLabel}`);
    window.requestAnimationFrame(() => canvasRef.current?.fitView());
  };

  const handleCopyText = async (text: string, label = 'LaTeX') => {
    try {
      await navigator.clipboard.writeText(text);
      setStatusMessage(`${label} copied to clipboard`);
    } catch {
      setStatusMessage('Clipboard access denied');
    }
  };

  const handleCopyLatex = async (latex: string) => {
    await handleCopyText(latex, 'LaTeX');
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        clearSelection();
        setMode('select');
        setMasonSelection({ kind: 'all' });
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && activeTab === 'edit') {
        e.preventDefault();
        handleSelectAll();
        return;
      }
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
      else if (k === 'h') setMode('pan');
      else if (k === 'n') setMode('add-node');
      else if (k === 's' && viewMode === 'block') setMode('add-sum');
      else if (k === 'b') setMode('add-edge');
      else if (k === 'x') setMode('delete');
      else if (k === 'p') setPhysicsEnabled((p) => !p);
      else if (k === 'f') canvasRef.current?.fitView();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && activeTab === 'edit') {
        handleDeleteSelection();
      } else if (
        activeTab === 'edit' &&
        (selection.nodeIds.size > 0 || selection.edgeIds.size > 0) &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 24 : 8;
        if (e.key === 'ArrowUp') handleNudgeSelection(0, -step);
        else if (e.key === 'ArrowDown') handleNudgeSelection(0, step);
        else if (e.key === 'ArrowLeft') handleNudgeSelection(-step, 0);
        else if (e.key === 'ArrowRight') handleNudgeSelection(step, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    clearSelection,
    handleDeleteSelection,
    handleNudgeSelection,
    handleSelectAll,
    redo,
    selection.edgeIds.size,
    selection.nodeIds.size,
    undo,
    viewMode
  ]);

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

  const selectedNode = useMemo(() => {
    if (selection.nodeIds.size !== 1 || selection.edgeIds.size !== 0) return null;
    const onlyId = Array.from(selection.nodeIds)[0];
    return graph.nodes.find((n) => n.id === onlyId) ?? null;
  }, [graph.nodes, selection]);

  const selectedEdge = useMemo(() => {
    if (selection.edgeIds.size !== 1 || selection.nodeIds.size !== 0) return null;
    const onlyId = Array.from(selection.edgeIds)[0];
    return graph.edges.find((e) => e.id === onlyId) ?? null;
  }, [graph.edges, selection]);

  const cycleSheetState = () => {
    setSheetState((s) => (s === 'minimized' ? 'half' : s === 'half' ? 'expanded' : 'minimized'));
  };

  const handleTabClick = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (sheetState === 'minimized') {
      setSheetState('half');
    }
  };

  return (
    <div className="app-shell">
      <Toolbar
        viewMode={viewMode}
        onViewModeChange={(vm) => {
          setViewMode(vm);
          if (vm === 'sfg' && mode === 'add-sum') setMode('add-node');
          setStatusMessage(
            vm === 'block' ? 'Converted to Block Diagram view' : 'Converted to Signal Flow Graph view'
          );
        }}
        componentScale={componentScale}
        onComponentScaleChange={(s) => {
          setComponentScale(s);
          setStatusMessage(`Component scale set to ${Math.round(s * 100)}%`);
        }}
        physicsEnabled={physicsEnabled}
        onTogglePhysics={() => {
          setPhysicsEnabled((p) => {
            const next = !p;
            setStatusMessage(next ? 'Elastic physics enabled' : 'Elastic physics paused');
            return next;
          });
        }}
        mode={mode}
        onModeChange={(m) => {
          setMode(m);
          if (activeTab !== 'edit') setActiveTab('edit');
        }}
        presets={PRESETS}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        onNewBlank={handleNewBlank}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onFitView={() => canvasRef.current?.fitView()}
        onAutoLayout={handleAutoLayout}
        onOpenImport={() => setIoDialog({ open: true, tab: 'import' })}
        onOpenExportAs={() => setIoDialog({ open: true, tab: 'export' })}
        onOpenReference={() => setRefOpen(true)}
        isDarkResolved={isDarkResolved}
        onToggleTheme={toggleTheme}
        statusMessage={statusMessage}
      />

      <main className={`workbench sheet-state-${sheetState}`}>
        <section className="canvas-pane" aria-label="Signal flow graph canvas">
          <SFGCanvas
            ref={canvasRef}
            graph={canvasGraph}
            viewMode={viewMode}
            componentScale={componentScale}
            physicsEnabled={physicsEnabled}
            editable={activeTab === 'edit'}
            mode={mode}
            selectedNodeIds={selection.nodeIds}
            selectedEdgeIds={selection.edgeIds}
            onSelectionChange={setSelection}
            onDeleteSelection={handleDeleteSelection}
            onBatchSetLinear={handleBatchSetLinear}
            onBatchAlign={handleBatchAlign}
            onBatchFlipSigns={handleBatchFlipSigns}
            onCommitNodesMove={(nodes) => commitGraph({ ...graph, nodes })}
            onAddAtCanvas={handleAddAtCanvas}
            onSplitEdge={handleSplitEdge}
            onSplitEdgeWithSum={handleSplitEdgeWithSum}
            onCreateTakeoffOnEdge={handleCreateTakeoffOnEdge}
            onAddEdge={handleAddEdge}
            onUpdateEdgeGain={handleUpdateEdgeGain}
            onFlipEdgeSign={handleFlipEdgeSign}
            onToggleWireOrBlock={handleToggleWireOrBlock}
            onExpandNodeToBlock={handleExpandNodeToBlock}
            onLoadStarterExample={() => handleSelectPreset(PRESETS[0].id)}
            onResetEdgeAutoRoute={handleResetEdgeAutoRoute}
            onUpdateEdgeCurveLive={handleUpdateEdgeCurveLive}
            onCommitEdgeCurve={handleCommitEdgeCurve}
            onToggleNodeLinear={handleToggleNodeLinear}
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
                    playing: reductionPlaying,
                    onTogglePlay: handleToggleReductionPlay,
                    onPhaseChange: (p) => {
                      setReductionPlaying(false);
                      setReductionPhase(p);
                    },
                    canPrev: reductionStepIdx > 0,
                    canNext: reductionStepIdx < reductionResult.steps.length - 1,
                    onPrev: () => {
                      setReductionPlaying(false);
                      setReductionStepIdx((i) => Math.max(0, i - 1));
                    },
                    onNext: () => {
                      setReductionPlaying(false);
                      setReductionStepIdx((i) => Math.min(reductionResult.steps.length - 1, i + 1));
                    }
                  }
                : undefined
            }
            masonHighlight={masonHighlight}
            normalizedNote={activeTab === 'mason' ? masonResult.normalizedNote : undefined}
          />
        </section>

        <aside
          className={`side-pane sheet-${sheetState}`}
          aria-label="Inspector and symbolic solvers"
        >
          <div className="sheet-handle-bar" onClick={cycleSheetState}>
            <span className="sheet-toggle-btn" aria-hidden="true">
              {sheetState === 'minimized' ? 'Open Panel' : sheetState === 'half' ? 'Expand' : 'Minimize'}
            </span>
            <div className="sheet-grip" aria-hidden="true" />
            <button
              type="button"
              className="sheet-toggle-btn"
              aria-label={
                sheetState === 'minimized'
                  ? 'Expand bottom panel'
                  : sheetState === 'half'
                    ? 'Maximize bottom panel'
                    : 'Minimize bottom panel'
              }
              onClick={(e) => {
                e.stopPropagation();
                cycleSheetState();
              }}
            >
              {sheetState === 'expanded' ? (
                <ChevronDown size={15} aria-hidden="true" />
              ) : (
                <ChevronUp size={15} aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="side-tabs" role="tablist" aria-label="Workspace mode">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'edit'}
              className="tab-btn"
              onClick={() => handleTabClick('edit')}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>Inspector</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'reduction'}
              className="tab-btn"
              onClick={() => handleTabClick('reduction')}
            >
              <GitMerge size={14} aria-hidden="true" />
              <span>Reduction</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mason'}
              className="tab-btn"
              onClick={() => handleTabClick('mason')}
            >
              <Network size={14} aria-hidden="true" />
              <span>Mason&apos;s Rule</span>
            </button>
          </div>

          <div className="side-body" role="tabpanel">
            {activeTab === 'edit' && (
              <InspectorPanel
                graph={graph}
                viewMode={viewMode}
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                selectedNodeIds={selection.nodeIds}
                selectedEdgeIds={selection.edgeIds}
                onBatchSetLinear={handleBatchSetLinear}
                onBatchAlign={handleBatchAlign}
                onBatchFlipSigns={handleBatchFlipSigns}
                onBatchAutoRoute={handleBatchAutoRoute}
                onDeleteSelection={handleDeleteSelection}
                onClearSelection={clearSelection}
                onUpdateNode={handleUpdateNode}
                onDeleteNode={handleDeleteNode}
                onExpandNodeToBlock={handleExpandNodeToBlock}
                onSwapInputOutput={handleSwapInputOutput}
                onUpdateEdgeGain={handleUpdateEdgeGain}
                onRewireEdge={handleRewireEdge}
                onToggleWireOrBlock={handleToggleWireOrBlock}
                onCollapseBlockToNode={handleCollapseBlockToNode}
                onFlipEdgeSign={handleFlipEdgeSign}
                onUpdateEdgeCurve={(edgeId, curveOffset) => {
                  const nextEdges = graph.edges.map((e) =>
                    e.id === edgeId ? { ...e, curveOffset, manualCurve: true } : e
                  );
                  commitGraph({ ...graph, edges: nextEdges });
                }}
                onResetEdgeAutoRoute={handleResetEdgeAutoRoute}
                onResetAllAutoRoute={handleResetAllAutoRoute}
                onAutoDetectSpine={handleAutoDetectSpine}
                onReverseEdge={handleReverseEdge}
                onDeleteEdge={handleDeleteEdge}
                onQuickSpawnBlock={() => handleSpawnBlockAt(360, 260)}
                onQuickSpawnNode={() => handleSpawnNodeAt(360, 260)}
                onQuickSpawnSum={() => {
                  if (viewMode !== 'block') setViewMode('block');
                  handleSpawnSumAt(360, 260);
                }}
                onNewBlank={handleNewBlank}
              />
            )}

            {activeTab === 'reduction' && (
              <ReductionPanel
                result={reductionResult}
                isEquivalentToMason={isEquivalent}
                activeStepIndex={reductionStepIdx}
                phase={reductionPhase}
                playing={reductionPlaying}
                onTogglePlay={handleToggleReductionPlay}
                onStopPlay={() => setReductionPlaying(false)}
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

      <ImportExportDialog
        open={ioDialog.open}
        initialTab={ioDialog.tab}
        graph={graph}
        viewMode={viewMode}
        componentScale={componentScale}
        presetName={
          PRESETS.find((p) => p.id === activePresetId)?.name ??
          (activePresetId === 'blank' ? 'Blank Diagram' : 'Custom Diagram')
        }
        finalLatex={masonResult.ok ? masonResult.finalLatex : undefined}
        onImportGraph={handleImportGraph}
        onCopyText={handleCopyText}
        onStatus={setStatusMessage}
        onClose={() => setIoDialog((prev) => ({ ...prev, open: false }))}
      />

      <ReferenceDialog open={refOpen} onClose={() => setRefOpen(false)} />
    </div>
  );
}
