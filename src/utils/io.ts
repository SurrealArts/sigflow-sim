import type { DiagramViewMode, NodeRole, NodeVisualKind, SFGEdge, SFGGraph, SFGNode } from '../types/graph';
import { routeGraphEdges } from './routing';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function serializeGraphToText(
  graph: SFGGraph,
  meta?: { name?: string; finalLatex?: string }
): string {
  const lines: string[] = [];
  lines.push(`# SigFlow Sim Diagram${meta?.name ? ` — ${meta.name}` : ''}`);
  lines.push('# Syntax: node <Label> (<x>, <y>) [input|output|internal] [linear|free] [auto|summing|takeoff]');
  lines.push('# Syntax: edge <Source> -> <Target> : <gain>');
  lines.push('');

  const labelById = new Map(graph.nodes.map((n) => [n.id, n.label]));

  for (const n of graph.nodes) {
    const lin = n.linear === false ? 'free' : 'linear';
    const kind = n.nodeKind && n.nodeKind !== 'auto' ? ` ${n.nodeKind}` : '';
    lines.push(
      `node ${n.label} (${Math.round(n.x)}, ${Math.round(n.y)}) ${n.role} ${lin}${kind}`
    );
  }

  if (graph.nodes.length > 0 && graph.edges.length > 0) {
    lines.push('');
  }

  for (const e of graph.edges) {
    const src = labelById.get(e.source) ?? e.source;
    const tgt = labelById.get(e.target) ?? e.target;
    lines.push(`edge ${src} -> ${tgt} : ${e.gain}`);
  }

  if (meta?.finalLatex) {
    lines.push('');
    lines.push(`# T = ${meta.finalLatex}`);
  }

  return `${lines.join('\n')}\n`;
}

function normalizeJsonGraph(parsed: unknown): SFGGraph {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON structure: expected an object.');
  }
  const obj = parsed as { nodes?: unknown; edges?: unknown };
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    throw new Error('Invalid SFG JSON: missing "nodes" or "edges" arrays.');
  }

  const nodes: SFGNode[] = obj.nodes.map((raw, i) => {
    const n = raw as Partial<SFGNode>;
    const id = typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `n${i + 1}`;
    const label = typeof n.label === 'string' && n.label.trim() ? n.label.trim() : id;
    const x = typeof n.x === 'number' && Number.isFinite(n.x) ? n.x : 120 + i * 140;
    const y = typeof n.y === 'number' && Number.isFinite(n.y) ? n.y : 260;
    const role: NodeRole =
      n.role === 'input' || n.role === 'output' || n.role === 'internal' ? n.role : 'internal';
    const nodeKind: NodeVisualKind | undefined =
      n.nodeKind === 'summing' || n.nodeKind === 'takeoff' || n.nodeKind === 'auto'
        ? n.nodeKind
        : undefined;
    return {
      id,
      label,
      x,
      y,
      role,
      linear: n.linear !== false,
      ...(nodeKind ? { nodeKind } : {})
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: SFGEdge[] = obj.edges.map((raw, i) => {
    const e = raw as Partial<SFGEdge>;
    const id = typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `e${i + 1}`;
    const source = typeof e.source === 'string' ? e.source.trim() : '';
    const target = typeof e.target === 'string' ? e.target.trim() : '';
    if (!nodeIds.has(source) || !nodeIds.has(target)) {
      throw new Error(`Edge ${id} references an unknown source/target node.`);
    }
    const gain = typeof e.gain === 'string' && e.gain.trim() ? e.gain.trim() : '1';
    return {
      id,
      source,
      target,
      gain,
      ...(typeof e.curveOffset === 'number' ? { curveOffset: e.curveOffset } : {}),
      ...(e.manualCurve ? { manualCurve: true } : {})
    };
  });

  return { nodes, edges };
}

export function parseImportedText(raw: string): SFGGraph {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Paste JSON or text diagram lines first.');
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return normalizeJsonGraph(parsed);
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

  if (lines.length === 0) {
    throw new Error('No node or edge definitions found in pasted text.');
  }

  const nodesByLabel = new Map<string, SFGNode>();
  const rawEdges: Array<{ src: string; tgt: string; gain: string }> = [];

  const ensureNode = (label: string, idxHint: number): SFGNode => {
    const existing = nodesByLabel.get(label);
    if (existing) return existing;
    const role: NodeRole =
      label.toUpperCase() === 'R'
        ? 'input'
        : label.toUpperCase() === 'Y' || label.toUpperCase() === 'C'
          ? 'output'
          : 'internal';
    const created: SFGNode = {
      id: `n_${nodesByLabel.size + 1}`,
      label,
      x: 100 + idxHint * 155,
      y: 260,
      role,
      linear: true
    };
    nodesByLabel.set(label, created);
    return created;
  };

  for (const line of lines) {
    if (/^node\s+/i.test(line)) {
      const rest = line.replace(/^node\s+/i, '').trim();
      const coordMatch = rest.match(/\((-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\)/);
      const label = (coordMatch ? rest.slice(0, coordMatch.index).trim() : rest.split(/\s+/)[0]).trim();
      if (!label) throw new Error(`Invalid node line: "${line}"`);
      const tailTokens = (coordMatch ? rest.slice((coordMatch.index ?? 0) + coordMatch[0].length) : rest.slice(label.length))
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

      const role: NodeRole = tailTokens.includes('input')
        ? 'input'
        : tailTokens.includes('output')
          ? 'output'
          : 'internal';
      const linear = !tailTokens.includes('free');
      const nodeKind: NodeVisualKind | undefined = tailTokens.includes('summing') || tailTokens.includes('sum')
        ? 'summing'
        : tailTokens.includes('takeoff')
          ? 'takeoff'
          : undefined;

      const x = coordMatch ? Number(coordMatch[1]) : 100 + nodesByLabel.size * 155;
      const y = coordMatch ? Number(coordMatch[2]) : 260;

      const existing = nodesByLabel.get(label);
      const id = existing?.id ?? `n_${nodesByLabel.size + 1}`;
      nodesByLabel.set(label, {
        id,
        label,
        x,
        y,
        role,
        linear,
        ...(nodeKind ? { nodeKind } : {})
      });
      continue;
    }

    const edgeBody = line.replace(/^edge\s+/i, '').trim();
    const arrowMatch = edgeBody.match(/^(.+?)\s*->\s*(.+?)\s*:\s*(.+)$/);
    if (arrowMatch) {
      const src = arrowMatch[1].trim();
      const tgt = arrowMatch[2].trim();
      const gain = arrowMatch[3].trim();
      if (!src || !tgt || !gain) {
        throw new Error(`Invalid branch line: "${line}"`);
      }
      rawEdges.push({ src, tgt, gain });
      continue;
    }

    throw new Error(`Unrecognized line: "${line}". Expected "node ..." or "A -> B : G1".`);
  }

  // Ensure every referenced endpoint node exists
  for (const re of rawEdges) {
    ensureNode(re.src, nodesByLabel.size);
    ensureNode(re.tgt, nodesByLabel.size);
  }

  const nodes = Array.from(nodesByLabel.values());
  if (nodes.length > 0 && !nodes.some((n) => n.role === 'input')) {
    nodes[0].role = 'input';
  }
  if (nodes.length > 1 && !nodes.some((n) => n.role === 'output')) {
    nodes[nodes.length - 1].role = 'output';
  }

  const edges: SFGEdge[] = rawEdges.map((re, i) => ({
    id: `e_${i + 1}`,
    source: nodesByLabel.get(re.src)!.id,
    target: nodesByLabel.get(re.tgt)!.id,
    gain: re.gain
  }));

  return { nodes, edges };
}

export function buildStandaloneSvg(
  graph: SFGGraph,
  viewMode: DiagramViewMode,
  options: { background?: 'white' | 'transparent'; componentScale?: number } = {}
): string {
  const background = options.background ?? 'white';
  const componentScale = options.componentScale ?? 1;
  const { routedEdges, nodeTopology } = routeGraphEdges(graph, viewMode, undefined, componentScale);

  const pad = 80;
  const xs = [
    ...graph.nodes.map((n) => n.x),
    ...routedEdges.map((r) => r.anchorPos.x),
    ...routedEdges.map((r) => r.arrowPoint.x)
  ];
  const ys = [
    ...graph.nodes.map((n) => n.y),
    ...routedEdges.map((r) => r.anchorPos.y),
    ...routedEdges.map((r) => r.arrowPoint.y)
  ];

  const minX = Math.round((xs.length ? Math.min(...xs) : 0) - pad);
  const minY = Math.round((ys.length ? Math.min(...ys) : 0) - pad);
  const maxX = Math.round((xs.length ? Math.max(...xs) : 600) + pad);
  const maxY = Math.round((ys.length ? Math.max(...ys) : 400) + pad);
  const width = Math.max(320, maxX - minX);
  const height = Math.max(220, maxY - minY);

  const edgesMarkup = routedEdges
    .map((r) => {
      const boxW = Math.max(52, r.boxWidth || 56);
      const boxH = Math.max(36, r.boxHeight || 36);
      const labelText =
        viewMode === 'block' && r.signAtTarget === '-'
          ? r.edge.gain.trim().replace(/^-\s*/, '')
          : r.edge.gain.trim();

      const labelMarkup =
        viewMode === 'block' && r.isUnityWire
          ? ''
          : viewMode === 'block'
            ? `<rect x="${(r.anchorPos.x - boxW / 2).toFixed(1)}" y="${(r.anchorPos.y - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="6" fill="#ffffff" stroke="#334155" stroke-width="1.8" />
               <text x="${r.anchorPos.x.toFixed(1)}" y="${r.anchorPos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${(13 * componentScale).toFixed(1)}" font-weight="700" fill="#0f172a">${escapeXml(labelText)}</text>`
            : `<rect x="${(r.anchorPos.x - boxW / 2).toFixed(1)}" y="${(r.anchorPos.y - 14 * componentScale).toFixed(1)}" width="${boxW.toFixed(1)}" height="${(28 * componentScale).toFixed(1)}" rx="${(14 * componentScale).toFixed(1)}" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2" />
               <text x="${r.anchorPos.x.toFixed(1)}" y="${r.anchorPos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${(12.5 * componentScale).toFixed(1)}" font-weight="700" fill="#0f172a">${escapeXml(r.edge.gain)}</text>`;

      const signMarkup =
        viewMode === 'block' && r.signAtTarget && r.signPos
          ? `<circle cx="${r.signPos.x.toFixed(1)}" cy="${r.signPos.y.toFixed(1)}" r="${(9.5 * componentScale).toFixed(1)}" fill="#ffffff" stroke="${r.signAtTarget === '-' ? '#dc2626' : '#059669'}" stroke-width="1.4" />
             <text x="${r.signPos.x.toFixed(1)}" y="${r.signPos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="${(13 * componentScale).toFixed(1)}" font-weight="800" fill="${r.signAtTarget === '-' ? '#dc2626' : '#059669'}">${r.signAtTarget === '-' ? '−' : '+'}</text>`
          : '';

      return `
        <path d="${r.geom.pathD}" fill="none" stroke="#475569" stroke-width="2.2" stroke-linecap="round" />
        <polygon points="-7,-4.5 7,0 -7,4.5" transform="translate(${r.arrowPoint.x.toFixed(1)},${r.arrowPoint.y.toFixed(1)}) rotate(${r.arrowAngleDeg.toFixed(1)}) scale(${componentScale.toFixed(2)})" fill="#475569" />
        ${labelMarkup}
        ${signMarkup}
      `;
    })
    .join('');

  const nodesMarkup = graph.nodes
    .map((n) => {
      const bv = nodeTopology.get(n.id)?.blockVisual ?? 'junction';
      const stroke = n.role === 'input' ? '#059669' : n.role === 'output' ? '#d97706' : '#0f172a';
      const fill = n.role === 'input' ? '#ecfdf5' : n.role === 'output' ? '#fffbeb' : '#ffffff';

      if (viewMode === 'block') {
        if (bv === 'input' || bv === 'output') {
          return `
            <g transform="translate(${n.x}, ${n.y}) scale(${componentScale.toFixed(2)})">
              <rect x="-23" y="-17" width="46" height="34" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2.5" />
              <text text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(n.label)}</text>
              <text y="28" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#475569">${bv === 'input' ? 'IN' : 'OUT'}</text>
            </g>
          `;
        }
        if (bv === 'summing') {
          return `
            <g transform="translate(${n.x}, ${n.y}) scale(${componentScale.toFixed(2)})">
              <circle r="16" fill="#ffffff" stroke="#0f172a" stroke-width="2.2" />
              <line x1="-10" y1="-10" x2="10" y2="10" stroke="#475569" stroke-width="1.8" />
              <line x1="-10" y1="10" x2="10" y2="-10" stroke="#475569" stroke-width="1.8" />
              <text y="-23" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="600" fill="#475569">${escapeXml(n.label)}</text>
            </g>
          `;
        }
        return `
          <g transform="translate(${n.x}, ${n.y}) scale(${componentScale.toFixed(2)})">
            <circle r="6.5" fill="#0f172a" stroke="#ffffff" stroke-width="1.6" />
            <text y="-14" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="600" fill="#475569">${escapeXml(n.label)}</text>
          </g>
        `;
      }

      return `
        <g transform="translate(${n.x}, ${n.y}) scale(${componentScale.toFixed(2)})">
          <circle r="20" fill="${fill}" stroke="${stroke}" stroke-width="2.5" />
          <text text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(n.label)}</text>
          ${n.role !== 'internal' ? `<text y="34" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#475569">${n.role === 'input' ? 'IN' : 'OUT'}</text>` : ''}
        </g>
      `;
    })
    .join('');

  const bgRect =
    background === 'white'
      ? `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#ffffff" />`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">
  ${bgRect}
  ${edgesMarkup}
  ${nodesMarkup}
</svg>`;
}

export async function renderSvgToPngBlob(svgMarkup: string, pixelScale = 2): Promise<Blob> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svgEl = doc.documentElement;
  const width = Math.max(320, Number(svgEl.getAttribute('width')) || 800);
  const height = Math.max(220, Number(svgEl.getAttribute('height')) || 500);

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to render SVG image for PNG export.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * pixelScale);
    canvas.height = Math.round(height * pixelScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable.');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(pixelScale, pixelScale);
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas PNG serialization failed.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
