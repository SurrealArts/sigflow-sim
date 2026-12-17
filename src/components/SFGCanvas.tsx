import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Lock,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  SquarePlus,
  Trash2,
  Unlock,
  X
} from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  type PhysicsBody,
  DEFAULT_PHYSICS_CONFIG,
  computeSpineY,
  createPhysicsBodies,
  stepPhysics,
  syncPhysicsBodies
} from '../engine/physics';
import type { DiagramViewMode, SFGEdge, SFGGraph, SFGNode, StepHighlight } from '../types/graph';
import { NODE_RADIUS, computeFitView } from '../utils/geometry';
import { routeGraphEdges } from '../utils/routing';
import {
  type SelectionModifier,
  type SelectionSet,
  type WorldRect,
  applySelectionModifier,
  computeMarqueeHits,
  emptySelection,
  normalizeRect,
  selectionCount,
  toggleOrAddItem
} from '../utils/selection';
import { MathExpr } from './MathExpr';
import type { ToolMode } from './Toolbar';

export interface MasonHighlight {
  pathEdgeIds?: Set<string>;
  pathNodeIds?: Set<string>;
  loopHighlights?: Array<{ edgeIds: Set<string>; nodeIds: Set<string>; colorIndex: number }>;
  excludedLoopEdgeIds?: Set<string>;
  excludedLoopNodeIds?: Set<string>;
  legend?: {
    title: string;
    items: Array<{ label: string; tone: 'path' | 'surviving' | 'excluded' | 'loop' }>;
  };
  dimOthers?: boolean;
}

export interface ReductionBannerInfo {
  stepIndex: number;
  totalSteps: number;
  title: string;
  phase: 'before' | 'after';
  playing: boolean;
  onTogglePlay: () => void;
  onPhaseChange: (phase: 'before' | 'after') => void;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  canNext: boolean;
}

interface SFGCanvasProps {
  graph: SFGGraph;
  viewMode: DiagramViewMode;
  componentScale?: number;
  physicsEnabled: boolean;
  editable: boolean;
  mode: ToolMode;
  selectedNodeIds: Set<string>;
  selectedEdgeIds: Set<string>;
  onSelectionChange: (next: SelectionSet) => void;
  onDeleteSelection: () => void;
  onBatchSetLinear: (linear: boolean) => void;
  onBatchAlign: (kind: 'horizontal' | 'vertical' | 'distribute-x') => void;
  onBatchFlipSigns: () => void;
  onCommitNodesMove: (nodes: SFGNode[]) => void;
  onAddAtCanvas: (x: number, y: number) => void;
  onSplitEdge: (edgeId: string, x: number, y: number) => void;
  onSplitEdgeWithSum: (
    edgeId: string,
    x: number,
    y: number,
    connectFromNodeId?: string
  ) => string | null;
  onCreateTakeoffOnEdge: (edgeId: string, x: number, y: number) => string | null;
  onAddEdge: (sourceId: string, targetId: string) => string | null;
  onUpdateEdgeGain: (edgeId: string, gain: string) => void;
  onFlipEdgeSign: (edgeId: string) => void;
  onToggleWireOrBlock: (edgeId: string) => void;
  onExpandNodeToBlock: (nodeId: string) => void;
  onLoadStarterExample: () => void;
  onResetEdgeAutoRoute: (edgeId: string) => void;
  onUpdateEdgeCurveLive: (edgeId: string, curveOffset: number) => void;
  onCommitEdgeCurve: (edgeId: string, curveOffset: number) => void;
  onToggleNodeLinear: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  reductionHighlight?: {
    phase: 'before' | 'after';
    highlight: StepHighlight;
  };
  reductionBanner?: ReductionBannerInfo;
  masonHighlight?: MasonHighlight;
  normalizedNote?: string;
}

export interface SFGCanvasHandle {
  fitView: () => void;
  getSvgElement: () => SVGSVGElement | null;
  startInlineEditEdge: (edgeId: string) => void;
}

export const SFGCanvas = forwardRef<SFGCanvasHandle, SFGCanvasProps>(function SFGCanvas(
  {
    graph,
    viewMode,
    componentScale = 1,
    physicsEnabled,
    editable,
    mode,
    selectedNodeIds,
    selectedEdgeIds,
    onSelectionChange,
    onDeleteSelection,
    onBatchSetLinear,
    onBatchAlign,
    onBatchFlipSigns,
    onCommitNodesMove,
    onAddAtCanvas,
    onSplitEdge,
    onSplitEdgeWithSum,
    onCreateTakeoffOnEdge,
    onAddEdge,
    onUpdateEdgeGain,
    onFlipEdgeSign,
    onToggleWireOrBlock,
    onExpandNodeToBlock,
    onLoadStarterExample,
    onResetEdgeAutoRoute,
    onUpdateEdgeCurveLive,
    onCommitEdgeCurve,
    onToggleNodeLinear,
    onDeleteNode,
    onDeleteEdge,
    reductionHighlight,
    reductionBanner,
    masonHighlight,
    normalizedNote
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ panX: 40, panY: 20, zoom: 1 });
  const [pendingSourceId, setPendingSourceId] = useState<string | null>(null);
  const [hoverConnectTarget, setHoverConnectTarget] = useState<{
    nodeId: string;
    edgeId?: string;
  } | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<WorldRect | null>(null);

  const [inlineEdit, setInlineEdit] = useState<{ edgeId: string; value: string } | null>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const suppressNextOverlayClickRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON' ||
          target.closest('dialog'))
      ) {
        return;
      }
      e.preventDefault();
      setSpacePanning(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePanning(false);
    };
    const onBlur = () => setSpacePanning(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Local live node state so 60/120fps drag/physics never triggers App/CAS/storage re-renders
  const [liveNodes, setLiveNodes] = useState<SFGNode[]>(graph.nodes);
  const liveNodesRef = useRef<SFGNode[]>(graph.nodes);
  liveNodesRef.current = liveNodes;

  useEffect(() => {
    setLiveNodes(graph.nodes);
    liveNodesRef.current = graph.nodes;
  }, [graph.nodes]);

  // Multi-touch pointer tracking for pinch-to-zoom & 2-finger pan
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);

  // Elastic physics & routing hysteresis refs
  const latestEdgesRef = useRef(graph.edges);
  latestEdgesRef.current = graph.edges;
  const bodiesRef = useRef<PhysicsBody[]>(createPhysicsBodies(graph.nodes));
  const spineYRef = useRef<number>(computeSpineY(graph.nodes));
  const physicsRafRef = useRef<number | null>(null);
  const cameraRafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const wakePhysicsRef = useRef<() => void>(() => {});
  const onCommitNodesMoveRef = useRef(onCommitNodesMove);
  onCommitNodesMoveRef.current = onCommitNodesMove;
  const commitTimerRef = useRef<number | null>(null);
  const prevRoutesRef = useRef<Map<string, number>>(new Map());
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, []);

  // Clear routing hysteresis when switching between Block and SFG coordinate conventions
  useEffect(() => {
    prevRoutesRef.current.clear();
  }, [viewMode]);

  const dragRef = useRef<
    | { type: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | {
        type: 'marquee';
        startWX: number;
        startWY: number;
        curWX: number;
        curWY: number;
        modifier: SelectionModifier;
        baseSelection: SelectionSet;
        moved: boolean;
      }
    | {
        type: 'connect';
        sourceId: string;
        startClientX: number;
        startClientY: number;
        dragged: boolean;
      }
    | {
        type: 'node';
        nodeId: string;
        startWX: number;
        startWY: number;
        origX: number;
        origY: number;
        curWX: number;
        curWY: number;
        moved: boolean;
      }
    | {
        type: 'multi-node';
        startWX: number;
        startWY: number;
        origPositions: Map<string, { x: number; y: number }>;
        moved: boolean;
        fromOverlay?: boolean;
        collapseOnClick?: { kind: 'node' | 'edge'; id: string };
      }
    | {
        type: 'curve';
        edgeId: string;
        source: SFGNode;
        target: SFGNode;
        origCurve: number;
        moved: boolean;
        startClientX: number;
        startClientY: number;
      }
    | null
  >(null);

  // Track ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setViewportSize({ w: width, h: height });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute routed edges & topology using local liveNodes and routing hysteresis
  const liveGraph = useMemo(() => ({ nodes: liveNodes, edges: graph.edges }), [liveNodes, graph.edges]);
  const { routedEdges, nodeTopology } = useMemo(() => {
    const res = routeGraphEdges(liveGraph, viewMode, prevRoutesRef.current, componentScale);
    const nextMap = new Map<string, number>();
    for (const r of res.routedEdges) nextMap.set(r.edge.id, r.effectiveCurve);
    prevRoutesRef.current = nextMap;
    return res;
  }, [liveGraph, viewMode, componentScale]);

  const animateViewTo = useCallback((target: { panX: number; panY: number; zoom: number }, instant = false) => {
    if (cameraRafRef.current !== null) {
      cancelAnimationFrame(cameraRafRef.current);
      cameraRafRef.current = null;
    }
    const reduced =
      instant ||
      (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced) {
      setView(target);
      return;
    }
    const start = { ...viewRef.current };
    const startTime = performance.now();
    const duration = 220;

    const stepCam = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      setView({
        panX: start.panX + (target.panX - start.panX) * ease,
        panY: start.panY + (target.panY - start.panY) * ease,
        zoom: start.zoom + (target.zoom - start.zoom) * ease
      });
      if (t < 1) {
        cameraRafRef.current = requestAnimationFrame(stepCam);
      } else {
        cameraRafRef.current = null;
      }
    };
    cameraRafRef.current = requestAnimationFrame(stepCam);
  }, []);

  const fitView = useCallback(
    (instant = false) => {
      const extraPts = routedEdges.flatMap((r) => [
        r.anchorPos,
        r.geom.arrowPoint,
        r.geom.isSelfLoop ? r.geom.controlPoint : r.geom.arrowPoint
      ]);
      const next = computeFitView(liveNodes, viewportSize.w, viewportSize.h, extraPts);
      animateViewTo(next, instant);
    },
    [animateViewTo, liveNodes, routedEdges, viewportSize.w, viewportSize.h]
  );

  // Fit on initial mount once real viewport dimensions arrive
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (!didInitialFit.current && viewportSize.w > 100 && liveNodes.length > 0) {
      didInitialFit.current = true;
      fitView(true);
    }
  }, [fitView, liveNodes.length, viewportSize.w]);

  useImperativeHandle(
    ref,
    () => ({
      fitView: () => fitView(false),
      getSvgElement: () => svgRef.current,
      startInlineEditEdge: (edgeId: string) => {
        const edge = graph.edges.find((e) => e.id === edgeId);
        if (edge) setInlineEdit({ edgeId, value: edge.gain });
      }
    }),
    [fitView, graph.edges]
  );

  useEffect(() => {
    if (inlineEdit) {
      inlineInputRef.current?.focus();
      inlineInputRef.current?.select();
    }
  }, [inlineEdit?.edgeId]);

  useEffect(() => {
    if (!editable || mode !== 'add-edge') {
      setPendingSourceId(null);
      setHoverConnectTarget(null);
      setCursorWorld(null);
    }
  }, [editable, mode]);

  // Reactive Elastic Physics Loop
  useEffect(() => {
    bodiesRef.current = syncPhysicsBodies(bodiesRef.current, liveNodesRef.current);
    spineYRef.current = computeSpineY(liveNodesRef.current);
  }, [graph.nodes.length, graph.edges.length]);

  const linearSignature = useMemo(
    () => graph.nodes.map((n) => `${n.id}:${n.linear !== false ? 1 : 0}`).join(','),
    [graph.nodes]
  );

  useEffect(() => {
    if (!physicsEnabled || !editable) {
      if (physicsRafRef.current !== null) {
        cancelAnimationFrame(physicsRafRef.current);
        physicsRafRef.current = null;
      }
      lastFrameTimeRef.current = null;
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      let bodies = syncPhysicsBodies(bodiesRef.current, liveNodesRef.current);
      let nodes = liveNodesRef.current;
      let spineY = computeSpineY(nodes);
      for (let i = 0; i < 60; i++) {
        const step = stepPhysics(nodes, latestEdgesRef.current, bodies, null, null, {
          ...DEFAULT_PHYSICS_CONFIG,
          spineY
        });
        nodes = step.nextNodes;
        bodies = step.nextBodies;
        spineY = step.nextSpineY;
        if (step.isSettled) break;
      }
      bodiesRef.current = bodies;
      spineYRef.current = spineY;
      setLiveNodes(nodes);
      return;
    }

    let frameBudget = 180;
    const tick = (now: number) => {
      const prevTime = lastFrameTimeRef.current ?? now;
      lastFrameTimeRef.current = now;
      const dtScale = Math.max(0.25, Math.min(1.6, (now - prevTime) / 16.667));

      const drag = dragRef.current;
      const draggedId = drag?.type === 'node' ? drag.nodeId : null;
      const draggedPos = drag?.type === 'node' ? { x: drag.curWX, y: drag.curWY } : null;

      const synced = syncPhysicsBodies(bodiesRef.current, liveNodesRef.current);
      const res = stepPhysics(
        liveNodesRef.current,
        latestEdgesRef.current,
        synced,
        draggedId,
        draggedPos,
        { ...DEFAULT_PHYSICS_CONFIG, spineY: spineYRef.current },
        dtScale
      );
      bodiesRef.current = res.nextBodies;
      spineYRef.current = res.nextSpineY;
      liveNodesRef.current = res.nextNodes;
      setLiveNodes(res.nextNodes);

      frameBudget--;
      if (draggedId || (!res.isSettled && frameBudget > 0)) {
        physicsRafRef.current = requestAnimationFrame(tick);
      } else {
        physicsRafRef.current = null;
        lastFrameTimeRef.current = null;
      }
    };

    const wake = () => {
      frameBudget = 200;
      if (physicsRafRef.current === null) {
        lastFrameTimeRef.current = null;
        physicsRafRef.current = requestAnimationFrame(tick);
      }
    };

    wakePhysicsRef.current = wake;
    wake();

    return () => {
      if (physicsRafRef.current !== null) {
        cancelAnimationFrame(physicsRafRef.current);
        physicsRafRef.current = null;
      }
      lastFrameTimeRef.current = null;
    };
  }, [physicsEnabled, editable, linearSignature, graph.nodes.length, graph.edges.length]);

  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - view.panX) / view.zoom,
        y: (clientY - rect.top - view.panY) / view.zoom
      };
    },
    [view]
  );

  const nodeMap = useMemo(() => {
    const m = new Map<string, SFGNode>();
    for (const n of liveNodes) m.set(n.id, n);
    return m;
  }, [liveNodes]);

  const commitInlineEdit = () => {
    if (!inlineEdit) return;
    const trimmed = inlineEdit.value.trim();
    if (trimmed) {
      onUpdateEdgeGain(inlineEdit.edgeId, trimmed);
    }
    setInlineEdit(null);
  };

  const findConnectTargetAt = useCallback(
    (
      wx: number,
      wy: number,
      sourceId: string,
      excludeSelf: boolean
    ): { nodeId: string; edgeId?: string } | null => {
      const snapR = 34 * Math.max(0.85, componentScale);
      let bestNode: SFGNode | null = null;
      let bestDist = snapR;

      for (const n of liveNodesRef.current) {
        if (excludeSelf && n.id === sourceId) continue;
        const d = Math.hypot(wx - n.x, wy - n.y);
        if (d <= bestDist) {
          bestDist = d;
          bestNode = n;
        }
      }
      if (bestNode) {
        return { nodeId: bestNode.id };
      }

      if (viewMode === 'block') {
        for (const r of routedEdges) {
          if (r.isUnityWire || r.boxWidth <= 0) continue;
          const halfW = r.boxWidth / 2 + 12;
          const halfH = r.boxHeight / 2 + 12;
          if (
            Math.abs(wx - r.anchorPos.x) <= halfW &&
            Math.abs(wy - r.anchorPos.y) <= halfH
          ) {
            const targetId =
              r.edge.source === sourceId ? r.edge.target : r.edge.source;
            if (!excludeSelf || targetId !== sourceId) {
              return { nodeId: targetId, edgeId: r.edge.id };
            }
          }
        }
      }

      return null;
    },
    [componentScale, routedEdges, viewMode]
  );

  const finishConnection = useCallback(
    (sourceId: string, targetId: string) => {
      const createdId = onAddEdge(sourceId, targetId);
      setPendingSourceId(null);
      setHoverConnectTarget(null);
      setCursorWorld(null);
      if (createdId) {
        onSelectionChange({ nodeIds: new Set(), edgeIds: new Set([createdId]) });
        if (viewMode === 'sfg') {
          setInlineEdit({ edgeId: createdId, value: '1' });
        }
      }
    },
    [onAddEdge, onSelectionChange, viewMode]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        dragRef.current = null;
        const pts = Array.from(activeTouchesRef.current.values());
        pinchStateRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2
        };
        return;
      }
    }

    if (inlineEdit) commitInlineEdit();

    if (
      e.button === 1 ||
      e.button === 2 ||
      (e.button === 0 && (e.altKey || spacePanning || !editable || mode === 'pan'))
    ) {
      if (e.target === svgRef.current || e.button === 1 || e.button === 2 || spacePanning || mode === 'pan') {
        dragRef.current = {
          type: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          origPanX: view.panX,
          origPanY: view.panY
        };
        setIsPanning(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    if (editable && mode === 'select' && e.button === 0 && e.target === svgRef.current) {
      const pt = toWorld(e.clientX, e.clientY);
      const modifier: SelectionModifier =
        e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : 'replace';
      dragRef.current = {
        type: 'marquee',
        startWX: pt.x,
        startWY: pt.y,
        curWX: pt.x,
        curWY: pt.y,
        modifier,
        baseSelection: {
          nodeIds: new Set(selectedNodeIds),
          edgeIds: new Set(selectedEdgeIds)
        },
        moved: false
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (editable && mode === 'add-edge' && e.button === 0 && e.target === svgRef.current) {
      if (pendingSourceId) {
        setPendingSourceId(null);
        setHoverConnectTarget(null);
        setCursorWorld(null);
      }
      return;
    }

    if (editable && (mode === 'add-node' || mode === 'add-sum') && e.button === 0 && e.target === svgRef.current) {
      const pt = toWorld(e.clientX, e.clientY);
      onAddAtCanvas(Math.round(pt.x), Math.round(pt.y));
    }
  };

  const getModifier = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): SelectionModifier =>
    e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : 'replace';

  const handleNodePointerDown = (e: React.PointerEvent, node: SFGNode) => {
    if (e.button === 1 || e.button === 2 || spacePanning || mode === 'pan') {
      return;
    }
    e.stopPropagation();
    if (e.pointerType === 'touch' && activeTouchesRef.current.size >= 1) {
      // Allow 2-finger pinch even if 2nd finger lands on a node
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        dragRef.current = null;
        const pts = Array.from(activeTouchesRef.current.values());
        pinchStateRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2
        };
        return;
      }
    }

    if (inlineEdit) commitInlineEdit();

    const mod = getModifier(e);
    const currentSel: SelectionSet = {
      nodeIds: new Set(selectedNodeIds),
      edgeIds: new Set(selectedEdgeIds)
    };

    if (!editable) {
      onSelectionChange(toggleOrAddItem(currentSel, 'node', node.id, mod));
      return;
    }

    if (mode === 'delete') {
      onDeleteNode(node.id);
      return;
    }

    if (mode === 'add-edge') {
      if (!pendingSourceId) {
        setPendingSourceId(node.id);
        setHoverConnectTarget(null);
        setCursorWorld({ x: node.x, y: node.y });
        dragRef.current = {
          type: 'connect',
          sourceId: node.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          dragged: false
        };
        svgRef.current?.setPointerCapture(e.pointerId);
      } else {
        finishConnection(pendingSourceId, node.id);
      }
      return;
    }

    if (mod !== 'replace') {
      onSelectionChange(toggleOrAddItem(currentSel, 'node', node.id, mod));
      return;
    }

    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }

    const pt = toWorld(e.clientX, e.clientY);
    const totalSel = selectionCount(currentSel);

    if (selectedNodeIds.has(node.id) && totalSel > 1) {
      const origPositions = new Map<string, { x: number; y: number }>();
      for (const n of liveNodesRef.current) {
        if (selectedNodeIds.has(n.id)) {
          origPositions.set(n.id, { x: n.x, y: n.y });
        }
      }
      dragRef.current = {
        type: 'multi-node',
        startWX: pt.x,
        startWY: pt.y,
        origPositions,
        moved: false,
        collapseOnClick: { kind: 'node', id: node.id }
      };
      svgRef.current?.setPointerCapture(e.pointerId);
      return;
    }

    onSelectionChange({ nodeIds: new Set([node.id]), edgeIds: new Set() });
    dragRef.current = {
      type: 'node',
      nodeId: node.id,
      startWX: pt.x,
      startWY: pt.y,
      origX: node.x,
      origY: node.y,
      curWX: node.x,
      curWY: node.y,
      moved: false
    };
    if (physicsEnabled) wakePhysicsRef.current();
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handleEdgePointerDown = (e: React.PointerEvent, edge: SFGEdge) => {
    if (e.button === 1 || e.button === 2 || spacePanning || mode === 'pan') {
      return;
    }
    e.stopPropagation();
    if (inlineEdit) commitInlineEdit();
    if (editable && mode === 'delete') {
      onDeleteEdge(edge.id);
      return;
    }
    if (editable && mode === 'add-node') {
      const pt = toWorld(e.clientX, e.clientY);
      onSplitEdge(edge.id, Math.round(pt.x), Math.round(pt.y));
      return;
    }
    if (editable && mode === 'add-sum') {
      const pt = toWorld(e.clientX, e.clientY);
      onSplitEdgeWithSum(edge.id, Math.round(pt.x), Math.round(pt.y));
      return;
    }
    if (editable && mode === 'add-edge') {
      const routed = routedEdges.find((r) => r.edge.id === edge.id);
      if (viewMode === 'block' && routed?.isUnityWire) {
        const pt = toWorld(e.clientX, e.clientY);
        if (pendingSourceId) {
          onSplitEdgeWithSum(edge.id, Math.round(pt.x), Math.round(pt.y), pendingSourceId);
          setPendingSourceId(null);
          setHoverConnectTarget(null);
          setCursorWorld(null);
        } else {
          const takeoffId = onCreateTakeoffOnEdge(edge.id, Math.round(pt.x), Math.round(pt.y));
          if (takeoffId) {
            setPendingSourceId(takeoffId);
            setHoverConnectTarget(null);
            setCursorWorld(pt);
            dragRef.current = {
              type: 'connect',
              sourceId: takeoffId,
              startClientX: e.clientX,
              startClientY: e.clientY,
              dragged: false
            };
            svgRef.current?.setPointerCapture(e.pointerId);
          }
        }
      }
      return;
    }
    const mod = getModifier(e);
    onSelectionChange(
      toggleOrAddItem(
        { nodeIds: new Set(selectedNodeIds), edgeIds: new Set(selectedEdgeIds) },
        'edge',
        edge.id,
        mod
      )
    );
  };

  const startMultiDragFromEdge = (e: React.PointerEvent, edgeId: string) => {
    e.stopPropagation();
    if (!editable) return;
    const movingIds = new Set<string>(selectedNodeIds);
    if (movingIds.size === 0) {
      for (const ed of graph.edges) {
        if (selectedEdgeIds.has(ed.id)) {
          movingIds.add(ed.source);
          movingIds.add(ed.target);
        }
      }
    }
    if (movingIds.size === 0) return;

    const pt = toWorld(e.clientX, e.clientY);
    const origPositions = new Map<string, { x: number; y: number }>();
    for (const n of liveNodesRef.current) {
      if (movingIds.has(n.id)) {
        origPositions.set(n.id, { x: n.x, y: n.y });
      }
    }
    dragRef.current = {
      type: 'multi-node',
      startWX: pt.x,
      startWY: pt.y,
      origPositions,
      moved: false,
      fromOverlay: true,
      collapseOnClick: { kind: 'edge', id: edgeId }
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const startCurveDrag = (e: React.PointerEvent, edge: SFGEdge, initialCurve: number) => {
    e.stopPropagation();
    if (!editable) return;
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) return;
    dragRef.current = {
      type: 'curve',
      edgeId: edge.id,
      source: src,
      target: tgt,
      origCurve: initialCurve,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const prev = pinchStateRef.current;
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
          const factor = dist / prev.dist;
          const localMidX = midX - rect.left;
          const localMidY = midY - rect.top;
          const panDx = midX - prev.midX;
          const panDy = midY - prev.midY;
          setView((v) => {
            const nextZoom = Math.max(0.32, Math.min(2.6, v.zoom * factor));
            const scale = nextZoom / v.zoom;
            return {
              zoom: nextZoom,
              panX: localMidX - (localMidX - v.panX) * scale + panDx,
              panY: localMidY - (localMidY - v.panY) * scale + panDy
            };
          });
        }
        pinchStateRef.current = { dist, midX, midY };
        return;
      }
    }

    const pt = toWorld(e.clientX, e.clientY);
    const drag = dragRef.current;

    if (drag?.type === 'connect') {
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 10) {
        drag.dragged = true;
      }
      setCursorWorld(pt);
      setHoverConnectTarget(findConnectTargetAt(pt.x, pt.y, drag.sourceId, drag.dragged));
      return;
    }

    if (pendingSourceId) {
      setCursorWorld(pt);
      setHoverConnectTarget(findConnectTargetAt(pt.x, pt.y, pendingSourceId, false));
    }

    if (!drag) return;

    if (drag.type === 'pan') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      setView((v) => ({ ...v, panX: drag.origPanX + dx, panY: drag.origPanY + dy }));
    } else if (drag.type === 'marquee') {
      drag.curWX = pt.x;
      drag.curWY = pt.y;
      if (Math.hypot(drag.curWX - drag.startWX, drag.curWY - drag.startWY) * view.zoom > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        const rect = normalizeRect(drag.startWX, drag.startWY, drag.curWX, drag.curWY);
        setMarqueeRect(rect);
        const hits = computeMarqueeHits(
          liveNodesRef.current,
          routedEdges,
          rect,
          viewMode,
          componentScale
        );
        onSelectionChange(applySelectionModifier(drag.baseSelection, hits, drag.modifier));
      }
    } else if (drag.type === 'multi-node') {
      const dx = Math.round(pt.x - drag.startWX);
      const dy = Math.round(pt.y - drag.startWY);
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        drag.moved = true;
      }
      if (drag.moved) {
        const nextNodes = liveNodesRef.current.map((n) => {
          const orig = drag.origPositions.get(n.id);
          return orig ? { ...n, x: orig.x + dx, y: orig.y + dy } : n;
        });
        liveNodesRef.current = nextNodes;
        bodiesRef.current = syncPhysicsBodies(bodiesRef.current, nextNodes);
        setLiveNodes(nextNodes);
      }
    } else if (drag.type === 'node') {
      const nx = Math.round(drag.origX + (pt.x - drag.startWX));
      const ny = Math.round(drag.origY + (pt.y - drag.startWY));
      if (Math.abs(nx - drag.origX) > 2 || Math.abs(ny - drag.origY) > 2) {
        drag.moved = true;
      }
      drag.curWX = nx;
      drag.curWY = ny;
      if (physicsEnabled) {
        wakePhysicsRef.current();
      } else {
        const nextNodes = liveNodesRef.current.map((n) =>
          n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n
        );
        liveNodesRef.current = nextNodes;
        setLiveNodes(nextNodes);
      }
    } else if (drag.type === 'curve') {
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 4) {
        drag.moved = true;
        suppressNextOverlayClickRef.current = true;
      }
      if (!drag.moved) return;

      if (drag.source.id === drag.target.id) {
        const offset = Math.round(pt.x - drag.source.x);
        onUpdateEdgeCurveLive(drag.edgeId, Math.max(-180, Math.min(180, offset)));
      } else if (viewMode === 'block') {
        const dx = drag.target.x - drag.source.x;
        const dy = drag.target.y - drag.source.y;
        if (Math.abs(dy) < 28) {
          const avgY = (drag.source.y + drag.target.y) / 2;
          const nextOffset = Math.round(Math.max(-420, Math.min(420, pt.y - avgY)));
          onUpdateEdgeCurveLive(drag.edgeId, nextOffset);
        } else if (Math.abs(dx) < 28) {
          const avgX = (drag.source.x + drag.target.x) / 2;
          const nextOffset = Math.round(Math.max(-320, Math.min(320, pt.x - avgX)));
          onUpdateEdgeCurveLive(drag.edgeId, nextOffset);
        } else {
          const avgY = (drag.source.y + drag.target.y) / 2;
          const nextOffset = pt.y < avgY ? (drag.target.y < drag.source.y ? -60 : 60) : drag.target.y < drag.source.y ? 60 : -60;
          onUpdateEdgeCurveLive(drag.edgeId, nextOffset);
        }
      } else {
        const dx = drag.target.x - drag.source.x;
        const dy = drag.target.y - drag.source.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;
        const midX = (drag.source.x + drag.target.x) / 2;
        const midY = (drag.source.y + drag.target.y) / 2;
        const signedDist = (pt.x - midX) * nx + (pt.y - midY) * ny;
        const nextOffset = Math.round(Math.max(-480, Math.min(480, signedDist * 2)));
        onUpdateEdgeCurveLive(drag.edgeId, nextOffset);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchStateRef.current = null;
      }
    }

    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsPanning(false);
    if (svgRef.current?.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }

    if (drag.type === 'connect') {
      if (drag.dragged) {
        const pt = toWorld(e.clientX, e.clientY);
        const hit = findConnectTargetAt(pt.x, pt.y, drag.sourceId, true);
        if (hit) {
          finishConnection(drag.sourceId, hit.nodeId);
        } else {
          setPendingSourceId(null);
          setHoverConnectTarget(null);
          setCursorWorld(null);
        }
      }
    } else if (drag.type === 'marquee') {
      setMarqueeRect(null);
      if (!drag.moved && drag.modifier === 'replace') {
        onSelectionChange(emptySelection());
      }
    } else if (drag.type === 'multi-node') {
      if (drag.moved) {
        if (drag.fromOverlay) suppressNextOverlayClickRef.current = true;
        bodiesRef.current = createPhysicsBodies(liveNodesRef.current);
        spineYRef.current = computeSpineY(liveNodesRef.current);
        onCommitNodesMoveRef.current(liveNodesRef.current);
      } else if (drag.collapseOnClick && !drag.fromOverlay) {
        onSelectionChange(
          toggleOrAddItem(emptySelection(), drag.collapseOnClick.kind, drag.collapseOnClick.id, 'replace')
        );
      }
    } else if (drag.type === 'node' && drag.moved) {
      const snapped = liveNodesRef.current.map((n) =>
        n.id === drag.nodeId ? { ...n, x: drag.curWX, y: drag.curWY } : n
      );
      liveNodesRef.current = snapped;
      setLiveNodes(snapped);
      onCommitNodesMoveRef.current(snapped);

      if (physicsEnabled) {
        wakePhysicsRef.current();
        if (commitTimerRef.current !== null) {
          window.clearTimeout(commitTimerRef.current);
        }
        const committedSnapshot = snapped;
        commitTimerRef.current = window.setTimeout(() => {
          commitTimerRef.current = null;
          const settled = liveNodesRef.current;
          const movedAfterSettle = settled.some((n) => {
            const orig = committedSnapshot.find((c) => c.id === n.id);
            return orig ? Math.hypot(n.x - orig.x, n.y - orig.y) > 1 : false;
          });
          if (movedAfterSettle) {
            onCommitNodesMoveRef.current(settled);
          }
        }, 380);
      }
    } else if (drag.type === 'curve' && drag.moved) {
      const edge = graph.edges.find((ed) => ed.id === drag.edgeId);
      if (edge && edge.curveOffset !== undefined) {
        onCommitEdgeCurve(edge.id, edge.curveOffset);
      }
    }
  };

  // Non-passive wheel listener so preventDefault() zooms cleanly without passive listener warnings
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      setView((v) => {
        const nextZoom = Math.max(0.32, Math.min(2.6, v.zoom * factor));
        const scale = nextZoom / v.zoom;
        return {
          zoom: nextZoom,
          panX: mx - (mx - v.panX) * scale,
          panY: my - (my - v.panY) * scale
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const getEdgeHighlightClass = (edgeId: string): { cls: string; animated: boolean; dimmed: boolean } => {
    if (reductionHighlight) {
      const hit = reductionHighlight.highlight.edgeIds.includes(edgeId);
      if (hit) {
        return {
          cls: reductionHighlight.phase === 'before' ? 'hl-remove' : 'hl-new',
          animated: true,
          dimmed: false
        };
      }
      return { cls: '', animated: false, dimmed: false };
    }

    if (masonHighlight) {
      if (masonHighlight.pathEdgeIds?.has(edgeId)) {
        return { cls: 'hl-path', animated: true, dimmed: false };
      }
      if (masonHighlight.loopHighlights) {
        for (const lh of masonHighlight.loopHighlights) {
          if (lh.edgeIds.has(edgeId)) {
            return { cls: `hl-loop-${lh.colorIndex % 4}`, animated: true, dimmed: false };
          }
        }
      }
      if (masonHighlight.excludedLoopEdgeIds?.has(edgeId)) {
        return { cls: 'hl-excluded', animated: false, dimmed: false };
      }
      if (masonHighlight.dimOthers) {
        return { cls: '', animated: false, dimmed: true };
      }
    }

    return { cls: '', animated: false, dimmed: false };
  };

  const getNodeHighlightClass = (nodeId: string): { cls: string; dimmed: boolean } => {
    if (reductionHighlight) {
      const hit = reductionHighlight.highlight.nodeIds.includes(nodeId);
      if (hit) {
        return {
          cls: reductionHighlight.phase === 'before' ? 'hl-remove' : 'hl-new',
          dimmed: false
        };
      }
      return { cls: '', dimmed: false };
    }

    if (masonHighlight) {
      let hit = masonHighlight.pathNodeIds?.has(nodeId) ?? false;
      if (!hit && masonHighlight.loopHighlights) {
        hit = masonHighlight.loopHighlights.some((lh) => lh.nodeIds.has(nodeId));
      }
      if (hit) return { cls: 'hl-path', dimmed: false };
      if (masonHighlight.excludedLoopNodeIds?.has(nodeId)) {
        return { cls: 'hl-excluded', dimmed: false };
      }
      if (masonHighlight.dimOthers) return { cls: '', dimmed: true };
    }

    return { cls: '', dimmed: false };
  };

  // Spine rail guide coordinates
  const spineGuide = useMemo(() => {
    const lin = liveNodes.filter((n) => n.linear !== false);
    if (lin.length < 2) return null;
    const xs = lin.map((n) => n.x);
    const avgY = lin.reduce((acc, n) => acc + n.y, 0) / lin.length;
    return {
      x1: Math.min(...xs) - 40,
      x2: Math.max(...xs) + 40,
      y: avgY
    };
  }, [liveNodes]);

  const pendingSource = pendingSourceId ? nodeMap.get(pendingSourceId) : null;
  const hoverTargetNode = hoverConnectTarget ? nodeMap.get(hoverConnectTarget.nodeId) ?? null : null;
  const totalSelected = selectedNodeIds.size + selectedEdgeIds.size;
  const singleNodeId =
    selectedNodeIds.size === 1 && selectedEdgeIds.size === 0
      ? Array.from(selectedNodeIds)[0]
      : null;
  const singleEdgeId =
    selectedEdgeIds.size === 1 && selectedNodeIds.size === 0
      ? Array.from(selectedEdgeIds)[0]
      : null;
  const selectedRouted = singleEdgeId
    ? routedEdges.find((r) => r.edge.id === singleEdgeId) ?? null
    : null;
  const inlineRouted = inlineEdit ? routedEdges.find((r) => r.edge.id === inlineEdit.edgeId) : null;
  const selectedNode = singleNodeId ? nodeMap.get(singleNodeId) ?? null : null;

  const overlayScale = Math.max(0.45, Math.min(2.6, view.zoom * componentScale));

  return (
    <div
      id="sfg-canvas"
      ref={containerRef}
      style={{ '--overlay-scale': overlayScale.toFixed(3) } as React.CSSProperties}
      className={`sfg-viewport ${editable && mode === 'add-node' ? 'mode-add-node' : ''} ${editable && mode === 'add-sum' ? 'mode-add-sum' : ''} ${editable && mode === 'add-edge' ? 'mode-connect' : ''} ${mode === 'pan' || spacePanning ? 'mode-pan' : ''} ${isPanning ? 'mode-panning' : ''}`}
    >
      {/* Top Canvas HUD */}
      <div className="canvas-hud-top">
        {reductionBanner ? (
          <div className="canvas-hud-banner reduction-hud-banner">
            <div className="toolbar-group" role="group" aria-label="Reduction step controls">
              <button
                type="button"
                className="btn btn-icon"
                aria-label={reductionBanner.playing ? 'Pause reduction playback' : 'Play reduction animation'}
                title={reductionBanner.playing ? 'Pause' : 'Play step-by-step animation'}
                onClick={reductionBanner.onTogglePlay}
              >
                {reductionBanner.playing ? (
                  <Pause size={14} aria-hidden="true" />
                ) : (
                  <Play size={14} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Previous reduction step"
                aria-disabled={!reductionBanner.canPrev}
                onClick={() => {
                  if (reductionBanner.canPrev) reductionBanner.onPrev();
                }}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <span className="badge badge-axiom hud-step-badge">
                Step {reductionBanner.stepIndex} / {reductionBanner.totalSteps}
              </span>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Next reduction step"
                aria-disabled={!reductionBanner.canNext}
                onClick={() => {
                  if (reductionBanner.canNext) reductionBanner.onNext();
                }}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="toolbar-group" role="group" aria-label="Step state">
              <button
                type="button"
                className="btn"
                aria-pressed={reductionBanner.phase === 'before'}
                onClick={() => reductionBanner.onPhaseChange('before')}
              >
                Before
              </button>
              <button
                type="button"
                className="btn"
                aria-pressed={reductionBanner.phase === 'after'}
                onClick={() => reductionBanner.onPhaseChange('after')}
              >
                After
              </button>
            </div>
            {reductionBanner.stepIndex > 0 && (
              <span
                className={`badge hud-phase-badge ${
                  reductionBanner.phase === 'before' ? 'badge-will-reduce' : 'badge-verified'
                }`}
              >
                {reductionBanner.phase === 'before' ? 'Will Reduce' : 'Reduced'}
              </span>
            )}
            <strong className="hud-step-title">{reductionBanner.title}</strong>
          </div>
        ) : masonHighlight?.legend ? (
          <div className="canvas-hud-banner mason-legend-banner">
            <strong>
              {masonHighlight.legend.title
                .replace(/\\Delta_\{?(\d+)\}?/g, 'Δ$1')
                .replace(/P_\{?(\d+)\}?/g, 'P$1')
                .replace(/L_\{?(\d+)\}?/g, 'L$1')}
            </strong>
            <div className="mason-legend-items">
              {masonHighlight.legend.items.map((item) => (
                <span key={item.label} className="mason-legend-item">
                  <span className={`legend-swatch tone-${item.tone}`} aria-hidden="true" />
                  <span>{item.label.replace(/\\Delta_\{?(\d+)\}?/g, 'Δ$1').replace(/P_\{?(\d+)\}?/g, 'P$1').replace(/L_\{?(\d+)\}?/g, 'L$1')}</span>
                </span>
              ))}
            </div>
          </div>
        ) : normalizedNote ? (
          <div className="canvas-hud-banner">
            <span className="badge badge-warn">Normalized Source</span>
            <span>{normalizedNote}</span>
          </div>
        ) : pendingSource ? (
          <div className="canvas-hud-banner">
            <span className="badge badge-axiom">Connecting</span>
            <span>
              From <strong>{pendingSource.label}</strong> — drop or tap any node / block (click empty space to cancel)
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPendingSourceId(null);
                setHoverConnectTarget(null);
                setCursorWorld(null);
              }}
            >
              <X size={14} aria-hidden="true" />
              <span>Cancel</span>
            </button>
          </div>
        ) : (
          <div />
        )}
      </div>

      {/* SVG Diagram Layer */}
      <svg
        ref={svgRef}
        className="sfg-svg"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <g transform={`translate(${view.panX}, ${view.panY}) scale(${view.zoom})`}>
          {/* Linear Spine Guide Rail */}
          {editable && (physicsEnabled || selectedNode?.linear !== false) && spineGuide && (
            <line
              x1={spineGuide.x1}
              y1={spineGuide.y}
              x2={spineGuide.x2}
              y2={spineGuide.y}
              className="sfg-spine-guide"
            />
          )}

          {/* Routed Edges */}
          {routedEdges.map((r) => {
            const { edge, geom, arrowPoint, arrowAngleDeg } = r;
            const isSel = editable && selectedEdgeIds.has(edge.id);
            const hl = getEdgeHighlightClass(edge.id);
            const pathCls = [
              'sfg-edge-path',
              isSel ? 'selected' : '',
              hl.cls,
              hl.animated ? 'edge-flow-anim' : '',
              hl.dimmed ? 'dimmed' : ''
            ]
              .filter(Boolean)
              .join(' ');
            const arrowCls = ['sfg-arrow', isSel ? 'selected' : '', hl.cls, hl.dimmed ? 'dimmed' : '']
              .filter(Boolean)
              .join(' ');

            return (
              <g key={edge.id}>
                <path
                  d={geom.pathD}
                  className="sfg-edge-hit"
                  onPointerDown={(e) => handleEdgePointerDown(e, edge)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (editable) {
                      onSelectionChange({ nodeIds: new Set(), edgeIds: new Set([edge.id]) });
                      setInlineEdit({ edgeId: edge.id, value: edge.gain });
                    }
                  }}
                />
                <path d={geom.pathD} className={pathCls} />
                <polygon
                  points="-7,-4.5 7,0 -7,4.5"
                  transform={`translate(${arrowPoint.x.toFixed(2)}, ${arrowPoint.y.toFixed(2)}) rotate(${arrowAngleDeg.toFixed(2)}) scale(${componentScale.toFixed(3)})`}
                  className={arrowCls}
                />
              </g>
            );
          })}

          {/* Live branch preview while connecting */}
          {pendingSource && (hoverTargetNode || cursorWorld) && (() => {
            const rawEnd = hoverTargetNode
              ? { x: hoverTargetNode.x, y: hoverTargetNode.y }
              : cursorWorld!;
            const dx = rawEnd.x - pendingSource.x;
            const dy = rawEnd.y - pendingSource.y;
            const dist = Math.hypot(dx, dy) || 1;
            const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
            const back = hoverTargetNode ? Math.min(dist * 0.4, 22 * componentScale) : 7 * componentScale;
            const tipX = rawEnd.x - (dx / dist) * back;
            const tipY = rawEnd.y - (dy / dist) * back;
            return (
              <g pointerEvents="none">
                {hoverTargetNode && (
                  <circle
                    cx={hoverTargetNode.x}
                    cy={hoverTargetNode.y}
                    r={24 * componentScale}
                    className="sfg-connect-target-ring"
                  />
                )}
                <line
                  x1={pendingSource.x}
                  y1={pendingSource.y}
                  x2={tipX}
                  y2={tipY}
                  stroke={hoverTargetNode ? 'var(--input-color)' : 'var(--accent)'}
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                />
                {dist > 14 && (
                  <polygon
                    points="-7,-4.5 7,0 -7,4.5"
                    transform={`translate(${tipX.toFixed(2)}, ${tipY.toFixed(2)}) rotate(${angle.toFixed(2)}) scale(${componentScale.toFixed(3)})`}
                    fill={hoverTargetNode ? 'var(--input-color)' : 'var(--accent)'}
                  />
                )}
              </g>
            );
          })()}

          {/* Curve drag handle on selected edge */}
          {editable &&
            selectedRouted &&
            (viewMode === 'sfg' || selectedRouted.isUnityWire || selectedRouted.geom.isSelfLoop) && (
              <circle
                cx={
                  selectedRouted.geom.isSelfLoop
                    ? selectedRouted.geom.controlPoint.x
                    : selectedRouted.anchorPos.x
                }
                cy={
                  selectedRouted.geom.isSelfLoop
                    ? selectedRouted.geom.controlPoint.y
                    : selectedRouted.anchorPos.y
                }
                r={7}
                className="sfg-curve-handle"
                onPointerDown={(e) => startCurveDrag(e, selectedRouted.edge, selectedRouted.effectiveCurve)}
              >
                <title>Drag to curve branch</title>
              </circle>
            )}

          {/* Nodes */}
          {liveNodes.map((node) => {
            const isSel = editable && selectedNodeIds.has(node.id);
            const isPending = pendingSourceId === node.id;
            const nhl = getNodeHighlightClass(node.id);
            const bv = nodeTopology.get(node.id)?.blockVisual ?? 'junction';
            const isLinear = node.linear !== false;

            if (viewMode === 'block') {
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y}) scale(${componentScale.toFixed(3)})`}
                  className="sfg-node-group"
                  onPointerDown={(e) => handleNodePointerDown(e, node)}
                >
                  {/* Generous invisible hit target for touch & mouse */}
                  <circle r={24} className="sfg-node-hit" />

                  {(isSel || isPending) && (
                    <circle
                      r={bv === 'input' || bv === 'output' ? 28 : bv === 'summing' ? 22 : 14}
                      className="sfg-node-ring"
                    />
                  )}

                  {bv === 'input' || bv === 'output' ? (
                    <>
                      <rect
                        x={-23}
                        y={-17}
                        width={46}
                        height={34}
                        rx={10}
                        className={[
                          'sfg-block-terminal',
                          bv === 'input' ? 'role-input' : 'role-output',
                          isSel ? 'selected' : '',
                          nhl.cls,
                          nhl.dimmed ? 'dimmed' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      />
                      <text className="sfg-node-label">{node.label}</text>
                      <text y={28} className="sfg-node-role-tag">
                        {bv === 'input' ? 'IN' : 'OUT'}
                      </text>
                    </>
                  ) : bv === 'summing' ? (
                    <>
                      <circle
                        r={16}
                        className={[
                          'sfg-summing-circle',
                          isSel ? 'selected' : '',
                          nhl.cls,
                          nhl.dimmed ? 'dimmed' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      />
                      <line x1={-10} y1={-10} x2={10} y2={10} className="sfg-summing-cross" />
                      <line x1={-10} y1={10} x2={10} y2={-10} className="sfg-summing-cross" />
                      <text y={-23} className="sfg-node-micro-label">
                        {node.label}
                      </text>
                    </>
                  ) : (
                    <>
                      <circle
                        r={6.5}
                        className={[
                          'sfg-takeoff-dot',
                          isSel ? 'selected' : '',
                          nhl.cls,
                          nhl.dimmed ? 'dimmed' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      />
                      <text y={-14} className="sfg-node-micro-label">
                        {node.label}
                      </text>
                    </>
                  )}

                  {editable && isSel && isLinear && (
                    <circle cx={18} cy={-18} r={3.5} className="sfg-node-linear-badge">
                      <title>Linear spine locked</title>
                    </circle>
                  )}
                </g>
              );
            }

            // Signal Flow Graph (SFG) node circle
            const circleCls = [
              'sfg-node-circle',
              node.role === 'input' ? 'role-input' : node.role === 'output' ? 'role-output' : '',
              isSel ? 'selected' : '',
              nhl.cls,
              nhl.dimmed ? 'dimmed' : ''
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y}) scale(${componentScale.toFixed(3)})`}
                className="sfg-node-group"
                onPointerDown={(e) => handleNodePointerDown(e, node)}
              >
                <circle r={24} className="sfg-node-hit" />
                {(isSel || isPending) && <circle r={NODE_RADIUS + 6} className="sfg-node-ring" />}
                <circle r={NODE_RADIUS} className={circleCls} />
                <text className="sfg-node-label">{node.label}</text>
                {node.role !== 'internal' && (
                  <text y={NODE_RADIUS + 14} className="sfg-node-role-tag">
                    {node.role === 'input' ? 'IN' : 'OUT'}
                  </text>
                )}
              </g>
            );
          })}
          {/* Marquee Selection Box */}
          {marqueeRect && (
            <rect
              x={marqueeRect.minX}
              y={marqueeRect.minY}
              width={marqueeRect.maxX - marqueeRect.minX}
              height={marqueeRect.maxY - marqueeRect.minY}
              className="sfg-marquee-rect"
            />
          )}
        </g>
      </svg>

      {/* Synchronized HTML KaTeX Block Boxes / Gain Pills */}
      <div className="sfg-overlay-layer">
        {routedEdges.map((r) => {
          const { edge, anchorPos, isUnityWire, displayLatex, validGain, effectiveCurve, hasFraction } = r;
          if (viewMode === 'block' && isUnityWire) return null;
          if (inlineEdit?.edgeId === edge.id) return null;

          const sx = view.panX + anchorPos.x * view.zoom;
          const sy = view.panY + anchorPos.y * view.zoom;
          const isSel = editable && selectedEdgeIds.has(edge.id);
          const isConnectTarget = hoverConnectTarget?.edgeId === edge.id;
          const hl = getEdgeHighlightClass(edge.id);

          const baseCls = viewMode === 'block' ? 'sfg-block-box' : 'sfg-gain-pill';
          const cls = [
            baseCls,
            hasFraction ? 'has-fraction' : '',
            isSel ? 'selected' : '',
            isConnectTarget ? 'connect-target' : '',
            hl.cls,
            hl.dimmed ? 'dimmed' : ''
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={edge.id}
              type="button"
              style={{
                left: `${sx}px`,
                top: `${sy}px`,
                borderColor: !validGain ? 'var(--danger-color)' : undefined
              }}
              className={cls}
              title={
                editable
                  ? mode === 'add-edge'
                    ? 'Drag from output or click to connect into this block'
                    : viewMode === 'block'
                      ? 'Click to select · Shift add · Ctrl toggle · Drag to bend · Double-click to edit block'
                      : 'Click to select · Shift add · Ctrl toggle · Double-click to edit gain'
                  : `Gain: ${edge.gain}`
              }
              onPointerDown={(e) => {
                if (e.button === 1 || e.button === 2 || spacePanning || mode === 'pan') return;
                if (editable && mode === 'add-edge' && e.button === 0) {
                  e.stopPropagation();
                  suppressNextOverlayClickRef.current = true;
                  if (pendingSourceId) {
                    const targetId =
                      edge.source === pendingSourceId ? edge.target : edge.source;
                    finishConnection(pendingSourceId, targetId);
                  } else {
                    const tgtNode = nodeMap.get(edge.target);
                    setPendingSourceId(edge.target);
                    setHoverConnectTarget(null);
                    if (tgtNode) setCursorWorld({ x: tgtNode.x, y: tgtNode.y });
                    dragRef.current = {
                      type: 'connect',
                      sourceId: edge.target,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      dragged: false
                    };
                    svgRef.current?.setPointerCapture(e.pointerId);
                  }
                  return;
                }
                if (editable && mode === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                  if (selectedEdgeIds.has(edge.id) && totalSelected > 1) {
                    startMultiDragFromEdge(e, edge.id);
                  } else if (viewMode === 'block') {
                    startCurveDrag(e, edge, effectiveCurve);
                  }
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (suppressNextOverlayClickRef.current) {
                  suppressNextOverlayClickRef.current = false;
                  return;
                }
                if (spacePanning || mode === 'pan' || (editable && mode === 'add-edge')) return;
                if (editable && mode === 'delete') {
                  onDeleteEdge(edge.id);
                  return;
                }
                if (editable && mode === 'add-node') {
                  const pt = toWorld(e.clientX, e.clientY);
                  onSplitEdge(edge.id, Math.round(pt.x), Math.round(pt.y));
                  return;
                }
                if (editable && mode === 'add-sum') {
                  const pt = toWorld(e.clientX, e.clientY);
                  onSplitEdgeWithSum(edge.id, Math.round(pt.x), Math.round(pt.y));
                  return;
                }
                const mod = getModifier(e);
                onSelectionChange(
                  toggleOrAddItem(
                    { nodeIds: new Set(selectedNodeIds), edgeIds: new Set(selectedEdgeIds) },
                    'edge',
                    edge.id,
                    mod
                  )
                );
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (editable) {
                  onSelectionChange({ nodeIds: new Set(), edgeIds: new Set([edge.id]) });
                  setInlineEdit({ edgeId: edge.id, value: edge.gain });
                }
              }}
            >
              <MathExpr latex={hasFraction ? `\\displaystyle ${displayLatex}` : displayLatex} />
            </button>
          );
        })}

        {/* Interactive + / - Polarity Buttons on Summing Junction Inputs (Block Mode) */}
        {viewMode === 'block' &&
          routedEdges.map((r) => {
            if (!r.signAtTarget || !r.signPos) return null;
            const hl = getEdgeHighlightClass(r.edge.id);
            if (hl.dimmed) return null;
            const sx = view.panX + r.signPos.x * view.zoom;
            const sy = view.panY + r.signPos.y * view.zoom;
            const isNeg = r.signAtTarget === '-';
            return (
              <button
                key={`sign_${r.edge.id}`}
                type="button"
                className={`sfg-sign-btn ${isNeg ? 'is-neg' : ''} ${editable ? 'is-editable' : ''}`}
                style={{ left: `${sx}px`, top: `${sy}px` }}
                aria-label={`Polarity ${isNeg ? 'minus' : 'plus'} for ${r.edge.gain}. Click to flip sign.`}
                title={editable ? 'Click to toggle + / − polarity' : `Polarity: ${r.signAtTarget}`}
                disabled={!editable}
                onClick={(e) => {
                  e.stopPropagation();
                  if (editable) onFlipEdgeSign(r.edge.id);
                }}
              >
                {isNeg ? '−' : '+'}
              </button>
            );
          })}

        {/* Inline Gain Editor */}
        {inlineEdit && inlineRouted && (
          <form
            className="sfg-inline-editor"
            style={{
              left: `${view.panX + inlineRouted.anchorPos.x * view.zoom}px`,
              top: `${view.panY + inlineRouted.anchorPos.y * view.zoom}px`
            }}
            onSubmit={(e) => {
              e.preventDefault();
              commitInlineEdit();
            }}
          >
            <input
              ref={inlineInputRef}
              type="text"
              aria-label="Edit branch gain"
              value={inlineEdit.value}
              onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setInlineEdit(null);
                }
              }}
              onBlur={commitInlineEdit}
            />
            <button type="submit" className="btn btn-icon btn-primary" aria-label="Apply gain">
              <Check size={14} aria-hidden="true" />
            </button>
          </form>
        )}
      </div>

      {/* Empty Canvas Starter Overlay */}
      {editable && liveNodes.length === 0 && (
        <div className="empty-canvas-overlay">
          <div className="empty-canvas-card">
            <h2>Blank Diagram</h2>
            <p>
              {viewMode === 'block'
                ? 'Choose the Block tool (N) and click anywhere to spawn a transfer-function block, or start below:'
                : 'Choose the Node tool (N) and click anywhere to place signal nodes, or start below:'}
            </p>
            <div className="empty-canvas-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const center = toWorld(
                    (containerRef.current?.getBoundingClientRect().left ?? 0) + viewportSize.w / 2,
                    (containerRef.current?.getBoundingClientRect().top ?? 0) + viewportSize.h / 2
                  );
                  onAddAtCanvas(Math.round(center.x || 340), Math.round(center.y || 260));
                }}
              >
                <SquarePlus size={15} aria-hidden="true" />
                <span>{viewMode === 'block' ? 'Spawn Block (R → G1 → Y)' : 'Add Input Node (R)'}</span>
              </button>
              <button type="button" className="btn" onClick={onLoadStarterExample}>
                Load Canonical Example
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Canvas HUD */}
      <div className="canvas-hud-bottom">
        <div className="canvas-bottom-left">
          {/* Multi-Selection Batch Action Bar */}
          {editable && totalSelected >= 2 && !inlineEdit && (
            <div className="selection-action-bar" role="group" aria-label="Multi-selection batch actions">
              <span className="badge badge-axiom">
                {selectedNodeIds.size} nodes · {selectedEdgeIds.size} blocks
              </span>
              {selectedNodeIds.size >= 2 && (
                <button
                  type="button"
                  className="btn"
                  title="Align selected nodes horizontally"
                  onClick={() => onBatchAlign('horizontal')}
                >
                  <span>Align H</span>
                </button>
              )}
              {selectedNodeIds.size >= 1 && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onBatchSetLinear(true)}
                  >
                    <Lock size={12} aria-hidden="true" />
                    <span>Linear</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onBatchSetLinear(false)}
                  >
                    <Unlock size={12} aria-hidden="true" />
                    <span>Free</span>
                  </button>
                </>
              )}
              {selectedEdgeIds.size >= 1 && (
                <button type="button" className="btn" onClick={onBatchFlipSigns}>
                  <span>± Sign</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger"
                aria-label="Delete selected items"
                onClick={onDeleteSelection}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Clear selection"
                title="Clear selection (Esc)"
                onClick={() => onSelectionChange(emptySelection())}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Quick Touch/Click Selection Action Chip */}
          {editable && totalSelected === 1 && (selectedNode || selectedRouted) && !inlineEdit && (
            <div className="selection-action-bar" role="group" aria-label="Selected item actions">
              {selectedNode && (
                <>
                  <button
                    type="button"
                    className="btn"
                    aria-pressed={selectedNode.linear !== false}
                    onClick={() => onToggleNodeLinear(selectedNode.id)}
                  >
                    {selectedNode.linear !== false ? (
                      <Lock size={13} aria-hidden="true" />
                    ) : (
                      <Unlock size={13} aria-hidden="true" />
                    )}
                    <span>{selectedNode.linear !== false ? 'Linear: On' : 'Linear: Free'}</span>
                  </button>
                  {viewMode === 'block' && (
                    <button
                      type="button"
                      className="btn"
                      title="Expand node into a [G] block"
                      onClick={() => onExpandNodeToBlock(selectedNode.id)}
                    >
                      <SquarePlus size={13} aria-hidden="true" />
                      <span>→ Block</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger btn-icon"
                    aria-label="Delete selected node"
                    onClick={() => onDeleteNode(selectedNode.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </>
              )}

              {selectedRouted && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      setInlineEdit({
                        edgeId: selectedRouted.edge.id,
                        value: selectedRouted.edge.gain
                      })
                    }
                  >
                    <Edit3 size={13} aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onFlipEdgeSign(selectedRouted.edge.id)}
                  >
                    <span>± Sign</span>
                  </button>
                  {viewMode === 'block' && (
                    <button
                      type="button"
                      className="btn"
                      title="Swap between Block [G] and Unity Wire (1)"
                      onClick={() => onToggleWireOrBlock(selectedRouted.edge.id)}
                    >
                      <ArrowLeftRight size={13} aria-hidden="true" />
                      <span>{selectedRouted.isUnityWire ? '→ Block' : '→ Wire'}</span>
                    </button>
                  )}
                  {selectedRouted.edge.manualCurve && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onResetEdgeAutoRoute(selectedRouted.edge.id)}
                    >
                      <Route size={13} aria-hidden="true" />
                      <span>Auto-Route</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger btn-icon"
                    aria-label="Delete selected branch"
                    onClick={() => onDeleteEdge(selectedRouted.edge.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}

          <div className="canvas-hint-chip">
            {editable
              ? mode === 'add-edge'
                ? 'Connect mode · Drag (or click) from any node or block to another to draw an arrow · Esc to exit'
                : 'Drag empty space to box-select · Shift add · Ctrl toggle · Space/Middle-drag to pan'
              : 'Solver preview mode · Switch to Inspector tab to edit'}
          </div>
        </div>

        <div className="zoom-cluster" role="group" aria-label="Zoom controls">
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Zoom out"
            onClick={() => setView((v) => ({ ...v, zoom: Math.max(0.32, v.zoom * 0.85) }))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Zoom in"
            onClick={() => setView((v) => ({ ...v, zoom: Math.min(2.6, v.zoom * 1.15) }))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Reset fit view"
            title="Fit to View (F)"
            onClick={() => fitView(false)}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
