import { useEffect, useMemo, useState } from 'react';
import { DRAWING_PAPERS, type DrawingOutput, type DrawingPaper, type DrawingRequest, type DrawingSources } from '@notreda/core/src/integration/moduleApis';
import { useSession, useT } from '../app/hooks';
import { bridge, closeDialog, registry } from '../app/services';
import { reportDiagnostic, type DialogState } from '../app/stores';
import { Button, Field, Select, Switch } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

type DrawingKind = Extract<DialogState, { kind: 'drawing-export' }>['drawing'];
type Format = 'svg' | 'pdf';
const SCALES = ['fit', '1', '2', '5', '10', '0.5'] as const;
type ScaleChoice = (typeof SCALES)[number];

interface Choices {
  format: Format;
  paper: DrawingPaper;
  orientation: 'landscape' | 'portrait';
  margin: number;
  scale: ScaleChoice;
  colorMode: 'color' | 'monochrome';
  titleBlock: boolean;
  /** Schematic: one sheet or all of them. */
  sheet: string;
  /** Board: the layers to draw. */
  layers: string[];
  mirror: boolean;
  drillTable: boolean;
  padNumbers: boolean;
}

/** The choices of the last export of each kind, for the rest of the session. */
const remembered: Partial<Record<DrawingKind, Choices>> = {};

function initialChoices(kind: DrawingKind, sources: DrawingSources | null): Choices {
  const previous = remembered[kind];
  const available = new Set(sources?.layers.map((layer) => layer.id) ?? []);
  const defaults = sources?.layers.filter((layer) => layer.defaultOn).map((layer) => layer.id) ?? [];
  const base: Choices = previous ?? {
    format: 'pdf',
    paper: 'A4',
    orientation: 'landscape',
    margin: 10,
    scale: 'fit',
    colorMode: 'color',
    titleBlock: true,
    sheet: 'all',
    layers: defaults,
    mirror: false,
    drillTable: true,
    padNumbers: true,
  };
  // Keep only what the open project has.
  const layers = base.layers.filter((layer) => available.has(layer));
  const sheet = base.sheet === 'all' || sources?.sheets.some((entry) => entry.id === base.sheet) ? base.sheet : 'all';
  return { ...base, layers: layers.length > 0 ? layers : defaults, sheet };
}

function scaleLabel(scale: ScaleChoice): string {
  if (scale === 'fit') return '';
  const value = Number(scale);
  return value >= 1 ? `${value}:1` : `1:${1 / value}`;
}

const svgDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * Exports the schematic sheets or the board as a vector drawing: SVG (one page) or PDF (every
 * page), on a chosen paper with a frame and a title block, at a chosen scale. The preview is the
 * drawing that will be written.
 */
export default function DrawingExportDialog({ dialog }: { dialog: Extract<DialogState, { kind: 'drawing-export' }> }) {
  const { t, tx, language } = useT();
  const kind = dialog.drawing;
  const document = useSession((state) => state.document);
  const api = registry.getApi('@notreda/pcb-schematic');
  const canDraw = typeof api?.exportDrawing === 'function' && typeof api.describeDrawing === 'function';
  // The sources follow the document (sheets, layers and board change with it).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sources = useMemo<DrawingSources | null>(() => (canDraw && document ? (api?.describeDrawing?.() ?? null) : null), [canDraw, document, language]);
  const [choices, setChoices] = useState<Choices>(() => initialChoices(kind, sources));
  const [output, setOutput] = useState<DrawingOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = <Key extends keyof Choices>(key: Key, value: Choices[Key]): void => setChoices((current) => ({ ...current, [key]: value }));

  const sheets = sources?.sheets ?? [];
  // An SVG file holds one page: with several sheets one of them is chosen.
  const singleSheet = choices.format === 'svg' && sheets.length > 1 && choices.sheet === 'all' ? (sheets[0]?.id ?? 'all') : choices.sheet;

  const request = useMemo<DrawingRequest>(() => {
    const common: DrawingRequest = {
      kind,
      paper: choices.paper,
      orientation: choices.orientation,
      margin: choices.margin,
      scale: choices.scale === 'fit' ? 'fit' : Number(choices.scale),
      colorMode: choices.colorMode,
      titleBlock: choices.titleBlock,
      ...(document ? { title: document.name } : {}),
    };
    if (kind === 'schematic') return { ...common, ...(singleSheet !== 'all' ? { sheetIds: [singleSheet] } : {}) };
    return { ...common, layers: choices.layers, mirror: choices.mirror, drillTable: choices.drillTable, padNumbers: choices.padNumbers };
  }, [kind, choices, singleSheet, document]);

  useEffect(() => {
    if (!canDraw || !document) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      Promise.resolve()
        .then(() => (api?.exportDrawing as NonNullable<typeof api.exportDrawing>)(request))
        .then(
          (result) => {
            if (cancelled) return;
            setOutput(result);
            setError(null);
          },
          (reason: unknown) => {
            if (cancelled) return;
            setOutput(null);
            setError(reason instanceof Error ? reason.message : String(reason));
          },
        );
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, canDraw, document, request]);

  const save = async (): Promise<void> => {
    if (!output || !document || busy || !api?.exportDrawing) return;
    setBusy(true);
    try {
      // Drawn again with the options as they are now: the preview may be a moment behind.
      let drawing: DrawingOutput;
      try {
        drawing = await Promise.resolve(api.exportDrawing(request));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
        return;
      }
      const suffix = kind === 'schematic' ? t('drawingExport.titleSchematic') : t('drawingExport.titlePcb');
      const suggestedName = `${document.name} - ${suffix}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90);
      const result =
        choices.format === 'svg'
          ? await bridge.project.exportFile({ suggestedName, extension: 'svg', formatLabel: 'SVG', content: (drawing.pages[0] as DrawingOutput['pages'][number]).svg })
          : await bridge.drawing.exportPdf({
              suggestedName,
              title: `${document.name} — ${suffix}`,
              pages: drawing.pages.map((page) => ({ svg: page.svg, width: page.width, height: page.height })),
            });
      if (!result.ok) {
        setError(`${tx(`errors.${result.error.code}`, undefined, t('errors.UNKNOWN'))} (${result.error.message})`);
        return;
      }
      if (!result.value) return;
      remembered[kind] = choices;
      reportDiagnostic('info', 'project', t('drawingExport.exported', { path: result.value.filePath }));
      for (const warning of drawing.warnings) reportDiagnostic('warning', 'module', warning);
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  const first = output?.pages[0];
  const paperName = choices.paper === 'auto' ? t('drawingExport.paperAuto') : `${choices.paper} ${t(choices.orientation === 'portrait' ? 'drawingExport.portrait' : 'drawingExport.landscape').toLocaleLowerCase(language)}`;
  const unavailable = !canDraw ? t('drawingExport.unavailable') : !document ? t('drawingExport.noProject') : null;

  return (
    <Dialog
      title={kind === 'schematic' ? t('drawingExport.titleSchematic') : t('drawingExport.titlePcb')}
      onClose={closeDialog}
      width={920}
      testId="dialog-drawing-export"
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!output || busy || unavailable !== null} data-testid="drawing-export">
            {busy ? t('drawingExport.exporting') : t('drawingExport.export')}
          </Button>
        </>
      }
    >
      <div className="nl-drawing" data-kind={kind}>
        <div className="nl-drawing__options">
          <Field label={t('drawingExport.format')}>
            <Select<Format>
              value={choices.format}
              ariaLabel={t('drawingExport.format')}
              testId="drawing-format"
              options={[
                { value: 'pdf', label: t('drawingExport.formatPdf') },
                { value: 'svg', label: t('drawingExport.formatSvg') },
              ]}
              onChange={(value) => change('format', value)}
            />
          </Field>
          {kind === 'schematic' && sheets.length > 0 && (
            <Field label={t('drawingExport.sheet')}>
              <Select<string>
                value={singleSheet}
                ariaLabel={t('drawingExport.sheet')}
                testId="drawing-sheet"
                options={[
                  ...(choices.format === 'pdf' || sheets.length === 1 ? [{ value: 'all', label: t('drawingExport.allSheets', { count: sheets.length }) }] : []),
                  ...sheets.map((sheet) => ({ value: sheet.id, label: sheet.name })),
                ]}
                onChange={(value) => change('sheet', value)}
              />
            </Field>
          )}
          <Field label={t('drawingExport.paper')}>
            <Select<DrawingPaper>
              value={choices.paper}
              ariaLabel={t('drawingExport.paper')}
              testId="drawing-paper"
              options={DRAWING_PAPERS.map((paper) => ({ value: paper, label: paper === 'auto' ? t('drawingExport.paperAuto') : paper }))}
              onChange={(value) => change('paper', value)}
            />
          </Field>
          <Field label={t('drawingExport.orientation')}>
            <Select<'landscape' | 'portrait'>
              value={choices.orientation}
              ariaLabel={t('drawingExport.orientation')}
              testId="drawing-orientation"
              disabled={choices.paper === 'auto'}
              options={[
                { value: 'landscape', label: t('drawingExport.landscape') },
                { value: 'portrait', label: t('drawingExport.portrait') },
              ]}
              onChange={(value) => change('orientation', value)}
            />
          </Field>
          <Field label={t('drawingExport.scale')}>
            <Select<ScaleChoice>
              value={choices.scale}
              ariaLabel={t('drawingExport.scale')}
              testId="drawing-scale"
              options={SCALES.map((scale) => ({ value: scale, label: scale === 'fit' ? t('drawingExport.scaleFit') : scaleLabel(scale) }))}
              onChange={(value) => change('scale', value)}
            />
          </Field>
          <Field label={t('drawingExport.margin')}>
            <Select<string>
              value={String(choices.margin)}
              ariaLabel={t('drawingExport.margin')}
              testId="drawing-margin"
              options={['0', '5', '10', '15', '20'].map((margin) => ({ value: margin, label: `${margin} mm` }))}
              onChange={(value) => change('margin', Number(value))}
            />
          </Field>
          <Field label={t('drawingExport.colorMode')}>
            <Select<'color' | 'monochrome'>
              value={choices.colorMode}
              ariaLabel={t('drawingExport.colorMode')}
              testId="drawing-color"
              options={[
                { value: 'color', label: t('drawingExport.color') },
                { value: 'monochrome', label: t('drawingExport.monochrome') },
              ]}
              onChange={(value) => change('colorMode', value)}
            />
          </Field>
          <Switch checked={choices.titleBlock} onChange={(value) => change('titleBlock', value)} label={t('drawingExport.titleBlock')} hint={t('drawingExport.titleBlockHint')} testId="drawing-title-block" />
          {kind === 'pcb' && (
            <>
              <Switch checked={choices.mirror} onChange={(value) => change('mirror', value)} label={t('drawingExport.mirror')} hint={t('drawingExport.mirrorHint')} testId="drawing-mirror" />
              <Switch checked={choices.drillTable} onChange={(value) => change('drillTable', value)} label={t('drawingExport.drillTable')} hint={t('drawingExport.drillTableHint')} testId="drawing-drill-table" />
              <Switch checked={choices.padNumbers} onChange={(value) => change('padNumbers', value)} label={t('drawingExport.padNumbers')} testId="drawing-pad-numbers" />
              <fieldset className="nl-drawing__layers" data-testid="drawing-layers">
                <legend>{t('drawingExport.layers')}</legend>
                {(sources?.layers ?? []).map((layer) => (
                  <label key={layer.id} className="nl-drawing__layer">
                    <input
                      type="checkbox"
                      checked={choices.layers.includes(layer.id)}
                      data-testid={`drawing-layer-${layer.id}`}
                      onChange={(event) =>
                        change(
                          'layers',
                          event.target.checked ? [...choices.layers, layer.id] : choices.layers.filter((entry) => entry !== layer.id),
                        )
                      }
                    />
                    <span>{layer.name}</span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
        </div>
        <div className="nl-drawing__preview">
          <div className="nl-drawing__paper" data-testid="drawing-preview" data-pages={output?.pages.length ?? 0}>
            {first ? <img src={svgDataUrl(first.svg)} alt={t('drawingExport.preview')} style={{ aspectRatio: `${first.width} / ${first.height}` }} /> : null}
          </div>
          {output && first && (
            <p className="nl-drawing__summary" data-testid="drawing-summary" data-scale={first.scale}>
              {t('drawingExport.summary', { pages: output.pages.length, paper: paperName, scale: scaleText(first.scale, language) })}
            </p>
          )}
          {choices.format === 'svg' && sheets.length > 1 && kind === 'schematic' && <p className="nl-dialog__text">{t('drawingExport.svgOneSheet')}</p>}
          {output?.warnings.map((warning) => (
            <p key={warning} className="nl-drawing__warning" data-testid="drawing-warning">
              {warning}
            </p>
          ))}
          {(unavailable ?? error) && (
            <p className="nl-drawing__error" role="alert" data-testid="drawing-error">
              {unavailable ?? error}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** "1:1", "2:1", "1:2,5" with the decimal sign of the language. */
function scaleText(scale: number, language: string): string {
  const format = (value: number): string => {
    const text = String(Math.round(value * 100) / 100);
    return language === 'en' ? text : text.replace('.', ',');
  };
  if (Math.abs(scale - 1) < 1e-6) return '1:1';
  return scale > 1 ? `${format(scale)}:1` : `1:${format(1 / scale)}`;
}
