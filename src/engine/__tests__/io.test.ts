import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../data/presets';
import { flipEdgeGainSign, spawnSummingJunction } from '../../utils/graphOps';
import { buildStandaloneSvg, parseImportedText, serializeGraphToText } from '../../utils/io';

describe('Text/JSON Import & SVG Export utilities', () => {
  it('round-trips canonical-feedback through serializeGraphToText and parseImportedText', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    const text = serializeGraphToText(canon, { name: 'Canonical' });
    const parsed = parseImportedText(text);

    expect(parsed.nodes.length).toBe(canon.nodes.length);
    expect(parsed.edges.length).toBe(canon.edges.length);
    expect(parsed.nodes.find((n) => n.role === 'input')?.label).toBe('R');
    expect(parsed.nodes.find((n) => n.role === 'output')?.label).toBe('Y');
    expect(parsed.edges.map((e) => e.gain)).toEqual(canon.edges.map((e) => e.gain));
  });

  it('parses shorthand pasted branch syntax (R -> X1 : G1) into a valid graph', () => {
    const raw = `
      # Feedback shorthand
      R -> X1 : 1
      X1 -> X2 : G1
      X2 -> Y : G2
      Y -> X1 : -H1
    `;
    const parsed = parseImportedText(raw);
    expect(parsed.nodes.map((n) => n.label)).toEqual(['R', 'X1', 'X2', 'Y']);
    expect(parsed.nodes[0].role).toBe('input');
    expect(parsed.nodes[3].role).toBe('output');
    expect(parsed.edges.length).toBe(4);
    expect(parsed.edges[3].gain).toBe('-H1');
  });

  it('parses JSON string and preserves explicit summing nodeKind', () => {
    const spawned = spawnSummingJunction(
      { nodes: [{ id: 'nR', label: 'R', x: 80, y: 260, role: 'input', linear: true }], edges: [] },
      240,
      260
    );
    const json = JSON.stringify(spawned.graph);
    const parsed = parseImportedText(json);
    const sumNode = parsed.nodes.find((n) => n.nodeKind === 'summing');
    expect(sumNode).toBeDefined();

    const text = serializeGraphToText(parsed);
    expect(text).toContain('summing');
    const reparsed = parseImportedText(text);
    expect(reparsed.nodes.find((n) => n.label === sumNode!.label)?.nodeKind).toBe('summing');
  });

  it('builds standalone SVGs with white vs transparent background options', () => {
    const canon = PRESETS.find((p) => p.id === 'canonical-feedback')!.graph;
    const svgWhite = buildStandaloneSvg(canon, 'block', { background: 'white', componentScale: 1.2 });
    const svgTransparent = buildStandaloneSvg(canon, 'sfg', { background: 'transparent' });

    expect(svgWhite).toContain('<rect');
    expect(svgWhite).toContain('fill="#ffffff"');
    expect(svgWhite).toContain('scale(1.20)');

    expect(svgTransparent).not.toMatch(/<rect[^>]*width="\d+"[^>]*fill="#ffffff"/);
    expect(svgTransparent).toContain('<circle');
  });

  it('flips unary polarity cleanly for simple and parenthesized gains', () => {
    expect(flipEdgeGainSign('1')).toBe('-1');
    expect(flipEdgeGainSign('-1')).toBe('1');
    expect(flipEdgeGainSign('H1')).toBe('-H1');
    expect(flipEdgeGainSign('-H1')).toBe('H1');
    expect(flipEdgeGainSign('G1 + G2')).toBe('-(G1 + G2)');
    expect(flipEdgeGainSign('-(G1 + G2)')).toBe('G1 + G2');
  });
});
