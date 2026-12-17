import { Check, Copy, Download, FileCode, Image, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagramViewMode, SFGGraph } from '../types/graph';
import {
  buildStandaloneSvg,
  parseImportedText,
  renderSvgToPngBlob,
  serializeGraphToText
} from '../utils/io';

export type ImportExportTab = 'import' | 'export';
export type ExportFormat = 'text' | 'json' | 'svg' | 'png-white' | 'png-transparent';

interface ImportExportDialogProps {
  open: boolean;
  initialTab: ImportExportTab;
  graph: SFGGraph;
  viewMode: DiagramViewMode;
  componentScale: number;
  presetName: string;
  finalLatex?: string;
  onImportGraph: (graph: SFGGraph, sourceLabel: string) => void;
  onCopyText: (text: string, label: string) => void;
  onStatus: (msg: string) => void;
  onClose: () => void;
}

const FORMAT_LABELS: Array<{ id: ExportFormat; label: string; ext: string }> = [
  { id: 'text', label: 'Text DSL', ext: '.txt' },
  { id: 'json', label: 'JSON', ext: '.json' },
  { id: 'svg', label: 'SVG Vector', ext: '.svg' },
  { id: 'png-white', label: 'PNG (White BG)', ext: '.png' },
  { id: 'png-transparent', label: 'PNG (Transparent)', ext: '.png' }
];

export function ImportExportDialog({
  open,
  initialTab,
  graph,
  viewMode,
  componentScale,
  presetName,
  finalLatex,
  onImportGraph,
  onCopyText,
  onStatus,
  onClose
}: ImportExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<ImportExportTab>(initialTab);
  const [format, setFormat] = useState<ExportFormat>('text');
  const [pasteDraft, setPasteDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTab(initialTab);
    setImportError(null);
    setCopied(false);
  }, [initialTab, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback when `closedby="any"` is unsupported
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

  const exportText = useMemo(
    () => serializeGraphToText(graph, { name: presetName, finalLatex }),
    [graph, presetName, finalLatex]
  );
  const exportJson = useMemo(() => JSON.stringify(graph, null, 2), [graph]);
  const exportSvgWhite = useMemo(
    () => buildStandaloneSvg(graph, viewMode, { background: 'white', componentScale }),
    [graph, viewMode, componentScale]
  );
  const exportSvgTransparent = useMemo(
    () => buildStandaloneSvg(graph, viewMode, { background: 'transparent', componentScale }),
    [graph, viewMode, componentScale]
  );

  const previewText =
    format === 'text'
      ? exportText
      : format === 'json'
        ? exportJson
        : format === 'svg'
          ? exportSvgWhite
          : null;

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const safeSlug = presetName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'diagram';

  const handleDownload = async () => {
    setBusy(true);
    try {
      if (format === 'text') {
        triggerBlobDownload(new Blob([exportText], { type: 'text/plain;charset=utf-8' }), `sigflow-${safeSlug}.txt`);
        onStatus('Exported diagram as Text (.txt)');
      } else if (format === 'json') {
        triggerBlobDownload(new Blob([exportJson], { type: 'application/json' }), `sigflow-${safeSlug}.json`);
        onStatus('Exported diagram as JSON (.json)');
      } else if (format === 'svg') {
        triggerBlobDownload(new Blob([exportSvgWhite], { type: 'image/svg+xml;charset=utf-8' }), `sigflow-${safeSlug}-${viewMode}.svg`);
        onStatus('Exported diagram as SVG');
      } else if (format === 'png-white') {
        const blob = await renderSvgToPngBlob(exportSvgWhite, 2);
        triggerBlobDownload(blob, `sigflow-${safeSlug}-${viewMode}-white.png`);
        onStatus('Exported PNG (White background)');
      } else if (format === 'png-transparent') {
        const blob = await renderSvgToPngBlob(exportSvgTransparent, 2);
        triggerBlobDownload(blob, `sigflow-${safeSlug}-${viewMode}-transparent.png`);
        onStatus('Exported PNG (Transparent background)');
      }
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyImport = () => {
    try {
      const parsed = parseImportedText(pasteDraft);
      setImportError(null);
      onImportGraph(parsed, 'pasted text');
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse diagram text.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setPasteDraft(text);
      const parsed = parseImportedText(text);
      setImportError(null);
      onImportGraph(parsed, file.name);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import file.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="ref-dialog io-dialog"
      aria-labelledby="io-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={(e) => {
        e.currentTarget.returnValue = '';
        onClose();
      }}
    >
      <div className="ref-dialog-head">
        <h1 id="io-dialog-title">Import &amp; Export Diagram</h1>
        <form method="dialog">
          <button type="submit" value="close" className="btn btn-icon" aria-label="Close Import Export dialog">
            <X size={16} aria-hidden="true" />
          </button>
        </form>
      </div>

      <div className="ref-dialog-body">
        <div className="side-tabs" role="tablist" aria-label="Import or Export mode">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={tab === 'import'}
            onClick={() => setTab('import')}
          >
            <Upload size={14} aria-hidden="true" />
            <span>Import (Paste / File)</span>
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={tab === 'export'}
            onClick={() => setTab('export')}
          >
            <Download size={14} aria-hidden="true" />
            <span>Export As…</span>
          </button>
        </div>

        {tab === 'import' ? (
          <div className="panel-stack">
            <div className="field-group">
              <div className="card-header">
                <label htmlFor="import-textarea" className="field-label">
                  Paste JSON or Text DSL (e.g. <code>R -&gt; X1 : G1</code>)
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setPasteDraft(exportText)}
                  >
                    Load Current as Text
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>Upload .json / .txt</span>
                  </button>
                </div>
              </div>
              <textarea
                id="import-textarea"
                className="io-textarea"
                rows={10}
                placeholder={'R -> X1 : 1\nX1 -> X2 : G1\nX2 -> Y : G2\nX2 -> X1 : -H1'}
                value={pasteDraft}
                onChange={(e) => {
                  setPasteDraft(e.target.value);
                  if (importError) setImportError(null);
                }}
              />
              <input
                ref={fileRef}
                type="file"
                accept=".json,.txt,application/json,text/plain"
                className="sr-only"
                aria-label="Upload JSON or Text diagram file"
                onChange={handleFileChange}
              />
            </div>

            {importError && (
              <div className="error-banner" role="alert">
                {importError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleApplyImport}>
                <Upload size={14} aria-hidden="true" />
                <span>Load Diagram into Canvas</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="panel-stack">
            <div className="field-group">
              <span className="field-label">Select Export Format</span>
              <div className="chip-row" role="group" aria-label="Export format">
                {FORMAT_LABELS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    className="btn"
                    aria-pressed={format === fmt.id}
                    onClick={() => {
                      setFormat(fmt.id);
                      setCopied(false);
                    }}
                  >
                    {fmt.id.startsWith('png') || fmt.id === 'svg' ? (
                      <Image size={13} aria-hidden="true" />
                    ) : (
                      <FileCode size={13} aria-hidden="true" />
                    )}
                    <span>{fmt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {previewText !== null ? (
              <div className="field-group">
                <div className="card-header">
                  <span className="field-label">Preview</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onCopyText(previewText, format.toUpperCase());
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    }}
                  >
                    {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    <span>{copied ? 'Copied' : 'Copy Text'}</span>
                  </button>
                </div>
                <textarea className="io-textarea" rows={10} readOnly value={previewText} />
              </div>
            ) : (
              <div
                className={`png-preview-frame ${format === 'png-transparent' ? 'checkerboard' : 'white-bg'}`}
                dangerouslySetInnerHTML={{
                  __html: format === 'png-white' ? exportSvgWhite : exportSvgTransparent
                }}
              />
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={handleDownload}
              >
                <Download size={14} aria-hidden="true" />
                <span>
                  {busy
                    ? 'Rendering…'
                    : `Download ${FORMAT_LABELS.find((f) => f.id === format)?.label ?? ''}`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
