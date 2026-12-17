import { Check, ChevronLeft, ChevronRight, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react';
import type { SFGEdge, SFGGraph, SFGNode, StepHighlight } from '../types/graph';
import { NODE_RADIUS, computeEdgeGeometry, computeFitView } from '../utils/geometry';
import { MathExpr, gainToLatex } from './MathExpr';
import type { ToolMode } from './Toolbar';

export interface MasonHighlight {
  pathEdgeIds?: Set<string>;
  pathNodeIds?: Set<string>;
  loopHighlights?: Array<{ edgeIds: Set<string>; nodeIds: Set<string>; colorIndex: number }>;
  dimOthers?: boolean;
}

export interface ReductionBannerInfo {
  stepIndex: number;
  totalSteps: number;
  title: string;
  phase: 'before' | 'after';
  onPhaseChange: (phase: 'before' | 'after') => void;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  canNext: boolean;
}

interface SFGCanvasProps {
  graph: SFGGraph;
  editable: boolean;
  mode: ToolMode;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onMoveNodesLive: (nodes: SFGNode[]) => void;
  onCommitNodesMove: (nodes: SFGNode[]) => void;
  onAddNode: (x: number, y: number) => void;
  onAddEdge: (sourceId: string, targetId: string) => string | null;
  onUpdateEdgeGain: (edgeId: string, gain: string) => void;
  onUpdateEdgeCurveLive: (edgeId: string, curveOffset: number) => void;
  onCommitEdgeCurve: (edgeId: string, curveOffset: number) => void;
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
    editable,
    mode,
    selectedNodeId,
    selectedEdgeId,
    onSelectNode,
    onSelectEdge,
    onMoveNodesLive,
    onCommitNodesMove,
    onAddNode,
    onAddEdge,
    onUpdateEdgeGain,
    onUpdateEdgeCurveLive,
    onCommitEdgeCurve,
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
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const [inlineEdit, setInlineEdit] = useState<{ edgeId: string; value: string } | null>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);

  const dragRef = useRef<
    | { type: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | { type: 'node'; nodeId: string; startWX: number; startWY: number; origX: number; origY: number; moved: boolean }
    | { type: 'curve'; edgeId: string; source: SFGNode; target: SFGNode; origCurve: number; moved: boolean }
    | null
  >(null);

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

  const fitView = useCallback(() => {
    const next = computeFitView(graph.nodes, viewportSize.w, viewportSize.h);
    setView(next);
  }, [graph.nodes, viewportSize.w, viewportSize.h]);

  // Fit on initial mount once viewport size is known
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (!didInitialFit.current && viewportSize.w > 100 && graph.nodes.length > 0) {
      didInitialFit.current = true;
      setView(computeFitView(graph.nodes, viewportSize.w, viewportSize.h));
    }
  }, [graph.nodes, viewportSize.w, viewportSize.h]);

  useImperativeHandle(
    ref,
    () => ({
      fitView,
      getSvgElement: () => svgRef.current,
      startInlineEditEdge: (edgeId: string) => {
        const edge = graph.edges.find((e) => e.id === edgeId);
        if (edge) {
          setInlineEdit({ edgeId, value: edge.gain });
        }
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

  // Clear pending branch source when leaving add-edge mode or switching to solver view
  useEffect(() => {
    if (!editable || mode !== 'add-edge') {
      setPendingSourceId(null);
    }
  }, [editable, mode]);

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
    for (const n of graph.nodes) m.set(n.id, n);
    return m;
  }, [graph.nodes]);

  const edgeGeoms = useMemo(() => {
    const list: Array<{ edge: SFGEdge; geom: ReturnType<typeof computeEdgeGeometry> }> = [];
    for (const edge of graph.edges) {
      const src = nodeMap.get(edge.source);
      const tgt = nodeMap.get(edge.target);
      if (!src || !tgt) continue;
      list.push({ edge, geom: computeEdgeGeometry(src, tgt, edge.curveOffset ?? 0) });
    }
    return list;
  }, [graph.edges, nodeMap]);

  const commitInlineEdit = () => {
    if (!inlineEdit) return;
    const trimmed = inlineEdit.value.trim();
    if (trimmed) {
      onUpdateEdgeGain(inlineEdit.edgeId, trimmed);
    }
    setInlineEdit(null);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (inlineEdit) {
      commitInlineEdit();
    }
    if (e.button === 1 || (e.button === 0 && (e.altKey || !editable || mode === 'select'))) {
      if (e.target === svgRef.current) {
        onSelectNode(null);
        onSelectEdge(null);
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

    if (editable && mode === 'add-node' && e.button === 0 && e.target === svgRef.current) {
      const pt = toWorld(e.clientX, e.clientY);
      onAddNode(Math.round(pt.x), Math.round(pt.y));
    }
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: SFGNode) => {
    e.stopPropagation();
    if (inlineEdit) commitInlineEdit();

    if (!editable) {
      onSelectNode(node.id);
      return;
    }

    if (mode === 'delete') {
      onDeleteNode(node.id);
      return;
    }

    if (mode === 'add-edge' || (mode === 'select' && e.shiftKey)) {
      if (!pendingSourceId) {
        setPendingSourceId(node.id);
        setCursorWorld({ x: node.x, y: node.y });
      } else {
        const createdId = onAddEdge(pendingSourceId, node.id);
        setPendingSourceId(null);
        if (createdId) {
          onSelectEdge(createdId);
          setInlineEdit({ edgeId: createdId, value: '1' });
        }
      }
      return;
    }

    onSelectNode(node.id);
    const pt = toWorld(e.clientX, e.clientY);
    dragRef.current = {
      type: 'node',
      nodeId: node.id,
      startWX: pt.x,
      startWY: pt.y,
      origX: node.x,
      origY: node.y,
      moved: false
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handleEdgePointerDown = (e: React.PointerEvent, edge: SFGEdge) => {
    e.stopPropagation();
    if (inlineEdit) commitInlineEdit();
    if (editable && mode === 'delete') {
      onDeleteEdge(edge.id);
      return;
    }
    onSelectEdge(edge.id);
  };

  const handleCurveHandlePointerDown = (e: React.PointerEvent, edge: SFGEdge) => {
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
      origCurve: edge.curveOffset ?? 0,
      moved: false
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toWorld(e.clientX, e.clientY);
    if (pendingSourceId) {
      setCursorWorld(pt);
    }

    const drag = dragRef.current;
    if (!drag) return;

    if (drag.type === 'pan') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      setView((v) => ({ ...v, panX: drag.origPanX + dx, panY: drag.origPanY + dy }));
    } else if (drag.type === 'node') {
      const nx = Math.round(drag.origX + (pt.x - drag.startWX));
      const ny = Math.round(drag.origY + (pt.y - drag.startWY));
      if (Math.abs(nx - drag.origX) > 1 || Math.abs(ny - drag.origY) > 1) {
        drag.moved = true;
      }
      const nextNodes = graph.nodes.map((n) => (n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n));
      onMoveNodesLive(nextNodes);
    } else if (drag.type === 'curve') {
      drag.moved = true;
      if (drag.source.id === drag.target.id) {
        const offset = Math.round(pt.x - drag.source.x);
        onUpdateEdgeCurveLive(drag.edgeId, Math.max(-160, Math.min(160, offset)));
      } else {
        const dx = drag.target.x - drag.source.x;
        const dy = drag.target.y - drag.source.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist;
        const ny = dx / dist;
        const midX = (drag.source.x + drag.target.x) / 2;
        const midY = (drag.source.y + drag.target.y) / 2;
        // Quadratic bezier midpoint is halfway to control point, so curveOffset = 2 * signed normal distance from chord to cursor
        const signedDist = (pt.x - midX) * nx + (pt.y - midY) * ny;
        const nextOffset = Math.round(Math.max(-260, Math.min(260, signedDist * 2)));
        onUpdateEdgeCurveLive(drag.edgeId, nextOffset);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsPanning(false);
    if (svgRef.current?.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }

    if (drag.type === 'node' && drag.moved) {
      onCommitNodesMove(graph.nodes);
    } else if (drag.type === 'curve' && drag.moved) {
      const edge = graph.edges.find((ed) => ed.id === drag.edgeId);
      if (edge) onCommitEdgeCurve(edge.id, edge.curveOffset ?? 0);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setView((v) => {
      const nextZoom = Math.max(0.35, Math.min(2.4, v.zoom * factor));
      const scale = nextZoom / v.zoom;
      return {
        zoom: nextZoom,
        panX: mx - (mx - v.panX) * scale,
        panY: my - (my - v.panY) * scale
      };
    });
  };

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
      if (masonHighlight.loopHighlights) {
        for (const lh of masonHighlight.loopHighlights) {
          if (lh.edgeIds.has(edgeId)) {
            return { cls: `hl-loop-${lh.colorIndex % 4}`, animated: true, dimmed: false };
          }
        }
      }
      if (masonHighlight.pathEdgeIds?.has(edgeId)) {
        return { cls: 'hl-path', animated: true, dimmed: false };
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
      if (masonHighlight.dimOthers) return { cls: '', dimmed: true };
    }

    return { cls: '', dimmed: false };
  };

  const pendingSource = pendingSourceId ? nodeMap.get(pendingSourceId) : null;
  const selectedEdgeGeom = selectedEdgeId ? edgeGeoms.find((eg) => eg.edge.id === selectedEdgeId) : null;
  const inlineGeom = inlineEdit ? edgeGeoms.find((eg) => eg.edge.id === inlineEdit.edgeId) : null;

  return (
    <div
      id="sfg-canvas"
      ref={containerRef}
      className={`sfg-viewport ${editable && mode === 'add-node' ? 'mode-add-node' : ''} ${isPanning ? 'mode-panning' : ''}`}
      onWheel={handleWheel}
    >
      {/* Top Canvas HUD */}
      <div className="canvas-hud-top">
        {reductionBanner ? (
          <div className="canvas-hud-banner">
            <span className="badge badge-axiom">
              Step {reductionBanner.stepIndex} / {reductionBanner.totalSteps}
            </span>
            <strong>{reductionBanner.title}</strong>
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
            <div className="toolbar-group">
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
          </div>
        ) : normalizedNote ? (
          <div className="canvas-hud-banner">
            <span className="badge badge-warn">Normalized Source</span>
            <span>{normalizedNote}</span>
          </div>
        ) : pendingSource ? (
          <div className="canvas-hud-banner">
            <span className="badge badge-axiom">Drawing Branch</span>
            <span>
              From <strong>{pendingSource.label}</strong> — click target node (or same node for self-loop), Esc to cancel
            </span>
          </div>
        ) : (
          <div />
        )}
      </div>

      {/* SVG Diagram Layer */}
      <svg
        ref={svgRef}
        className="sfg-svg"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <g transform={`translate(${view.panX}, ${view.panY}) scale(${view.zoom})`}>
          {/* Edges */}
          {edgeGeoms.map(({ edge, geom }) => {
            const isSel = editable && selectedEdgeId === edge.id;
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
                      onSelectEdge(edge.id);
                      setInlineEdit({ edgeId: edge.id, value: edge.gain });
                    }
                  }}
                />
                <path d={geom.pathD} className={pathCls} />
                <polygon
                  points="-7,-4.5 7,0 -7,4.5"
                  transform={`translate(${geom.arrowPoint.x.toFixed(2)}, ${geom.arrowPoint.y.toFixed(2)}) rotate(${geom.arrowAngleDeg.toFixed(2)})`}
                  className={arrowCls}
                />
              </g>
            );
          })}

          {/* Live branch preview while connecting */}
          {pendingSource && cursorWorld && (
            <line
              x1={pendingSource.x}
              y1={pendingSource.y}
              x2={cursorWorld.x}
              y2={cursorWorld.y}
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}

          {/* Curve drag handle on selected edge */}
          {editable && selectedEdgeGeom && (
            <circle
              cx={
                selectedEdgeGeom.geom.isSelfLoop
                  ? selectedEdgeGeom.geom.controlPoint.x
                  : selectedEdgeGeom.geom.arrowPoint.x
              }
              cy={
                selectedEdgeGeom.geom.isSelfLoop
                  ? selectedEdgeGeom.geom.controlPoint.y
                  : selectedEdgeGeom.geom.arrowPoint.y
              }
              r={6.5}
              className="sfg-curve-handle"
              onPointerDown={(e) => handleCurveHandlePointerDown(e, selectedEdgeGeom.edge)}
            >
              <title>Drag to curve branch</title>
            </circle>
          )}

          {/* Nodes */}
          {graph.nodes.map((node) => {
            const isSel = editable && selectedNodeId === node.id;
            const isPending = pendingSourceId === node.id;
            const nhl = getNodeHighlightClass(node.id);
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
                transform={`translate(${node.x}, ${node.y})`}
                className="sfg-node-group"
                onPointerDown={(e) => handleNodePointerDown(e, node)}
              >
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
        </g>
      </svg>

      {/* Synchronized HTML KaTeX Gain Pill Layer */}
      <div className="sfg-overlay-layer">
        {edgeGeoms.map(({ edge, geom }) => {
          const sx = view.panX + geom.labelPoint.x * view.zoom;
          const sy = view.panY + geom.labelPoint.y * view.zoom;
          const isSel = editable && selectedEdgeId === edge.id;
          const hl = getEdgeHighlightClass(edge.id);
          const { latex, valid } = gainToLatex(edge.gain);

          if (inlineEdit?.edgeId === edge.id) return null;

          const pillCls = [
            'sfg-gain-pill',
            isSel ? 'selected' : '',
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
                borderColor: !valid ? 'var(--danger-color)' : undefined
              }}
              className={pillCls}
              title={editable ? 'Click to select, double-click to edit gain' : `Gain: ${edge.gain}`}
              onClick={(e) => {
                e.stopPropagation();
                if (editable && mode === 'delete') {
                  onDeleteEdge(edge.id);
                  return;
                }
                onSelectEdge(edge.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (editable) {
                  onSelectEdge(edge.id);
                  setInlineEdit({ edgeId: edge.id, value: edge.gain });
                }
              }}
            >
              <MathExpr latex={latex} />
            </button>
          );
        })}

        {/* Inline Gain Editor */}
        {inlineEdit && inlineGeom && (
          <form
            className="sfg-inline-editor"
            style={{
              left: `${view.panX + inlineGeom.geom.labelPoint.x * view.zoom}px`,
              top: `${view.panY + inlineGeom.geom.labelPoint.y * view.zoom}px`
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

      {/* Bottom Canvas HUD */}
      <div className="canvas-hud-bottom">
        <div className="canvas-hint-chip">
          {editable
            ? 'Double-click any gain pill to edit · Shift+click nodes to connect · Scroll to zoom'
            : 'Solver preview mode · Switch to Edit tab to modify diagram'}
        </div>

        <div className="zoom-cluster" role="group" aria-label="Zoom controls">
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Zoom out"
            onClick={() => setView((v) => ({ ...v, zoom: Math.max(0.35, v.zoom * 0.85) }))}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Zoom in"
            onClick={() => setView((v) => ({ ...v, zoom: Math.min(2.4, v.zoom * 1.15) }))}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Reset fit view"
            title="Fit to View (F)"
            onClick={fitView}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
