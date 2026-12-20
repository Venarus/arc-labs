import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ExportFile, ManufacturingExportSettings, ManufacturingPackage } from '../../export/manufacturing';
import type { PcbSchematicModule } from '../../integration/module';
import { isCancelledError } from '../../shared/errors';
import type { Project } from '../../shared/types';
import { formatDecimal } from '../format';
import { Badge, CheckField, Panel, SelectField, ToolButton, useTranslator } from '../kit';

export interface SaveTarget {
  name: string;
  mimeType: string;
  content: string | Uint8Array;
}

export interface ExportPanelProps {
  module: PcbSchematicModule;
  project: Project;
  locale?: string;
  /**
   * Stores one file. Default: a browser download. A desktop host passes its own
   * implementation (for example an Electron save dialog with path validation).
   */
  onSave?(target: SaveTarget): void | Promise<void>;
  /** Stores every file into one folder chosen by the user (desktop hosts only). */
  onSaveAll?(targets: SaveTarget[]): void | Promise<void>;
  onExported?(pack: ManufacturingPackage): void;
}

/** Default save implementation: lets the browser download the content. */
export function downloadInBrowser(target: SaveTarget): void {
  const part: BlobPart = typeof target.content === 'string' ? target.content : (target.content.slice().buffer as ArrayBuffer);
  const blob = new Blob([part], { type: target.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = target.name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Manufacturing export: settings, export report and the generated files ("Üretim Dosyaları"). */
export function ExportPanel(props: ExportPanelProps): ReactNode {
  const { module, project } = props;
  const t = useTranslator(props.locale);
  const [settings, setSettings] = useState<ManufacturingExportSettings>({ naming: 'protel', origin: 'board_bottom_left', tentVias: true, includePaste: true, includeBom: true, includePickPlace: true, zip: true });
  const [pack, setPack] = useState<ManufacturingPackage | null>(null);
  const [exportedFrom, setExportedFrom] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [preview, setPreview] = useState<ExportFile | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const save = props.onSave ?? downloadInBrowser;
  const stale = pack !== null && exportedFrom !== project;

  const run = (confirmReview: boolean): void => {
    setBusy(true);
    setError('');
    const source = project;
    module
      .exportManufacturing({ ...settings, userReviewConfirmed: confirmReview })
      .promise.then(
        (result) => {
          if (!alive.current) {
            return;
          }
          setPack(result);
          setExportedFrom(source);
          setPreview(null);
          props.onExported?.(result);
        },
        (failure: unknown) => {
          if (alive.current && !isCancelledError(failure)) {
            setError(failure instanceof Error ? failure.message : String(failure));
          }
        },
      )
      .finally(() => {
        if (alive.current) {
          setBusy(false);
        }
      });
  };
  const patch = (changes: Partial<ManufacturingExportSettings>): void => setSettings({ ...settings, ...changes });
  const report = pack?.report;
  const tone = report?.status === 'reviewed_by_user' ? 'ok' : report?.status === 'blocked' ? 'error' : 'warn';

  return (
    <div className="nl-export" data-testid="export-panel">
      <Panel title={t('ui.export.settings')}>
        <SelectField
          label={t('ui.export.naming')}
          value={settings.naming ?? 'protel'}
          options={[
            { value: 'protel', label: t('ui.export.namingProtel') },
            { value: 'descriptive', label: t('ui.export.namingDescriptive') },
          ]}
          onChange={(value) => patch({ naming: value === 'descriptive' ? 'descriptive' : 'protel' })}
        />
        <SelectField
          label={t('ui.export.origin')}
          value={settings.origin ?? 'board_bottom_left'}
          options={[
            { value: 'board_bottom_left', label: t('ui.export.originBoard') },
            { value: 'document', label: t('ui.export.originDocument') },
          ]}
          onChange={(value) => patch({ origin: value === 'document' ? 'document' : 'board_bottom_left' })}
        />
        <CheckField label={t('ui.export.tentVias')} checked={settings.tentVias ?? true} onChange={(checked) => patch({ tentVias: checked })} />
        <CheckField label={t('ui.export.paste')} checked={settings.includePaste ?? true} onChange={(checked) => patch({ includePaste: checked })} />
        <CheckField label={t('ui.export.bom')} checked={settings.includeBom ?? true} onChange={(checked) => patch({ includeBom: checked })} />
        <CheckField label={t('ui.export.pickPlace')} checked={settings.includePickPlace ?? true} onChange={(checked) => patch({ includePickPlace: checked })} />
        <div className="nl-panel__footer">
          <ToolButton icon="export" title={t('ui.export.run')} label={busy ? t('ui.busy') : t('ui.export.run')} disabled={busy} testId="export-run" onClick={() => run(false)} />
        </div>
        {error !== '' ? <p className="nl-hint nl-hint--error" role="alert">{error}</p> : null}
      </Panel>

      {report && pack ? (
        <>
          <Panel title={t('ui.export.report')} testId="export-report" actions={<Badge tone={tone}>{t(`export.status.${report.status}`)}</Badge>}>
            {stale ? <p className="nl-hint nl-hint--warn" data-testid="export-stale">{t('ui.export.stale')}</p> : null}
            <table className="nl-table">
              <tbody>
                <tr>
                  <th>{t('ui.export.boardSize')}</th>
                  <td>{`${formatDecimal(report.board.widthMm, props.locale)} × ${formatDecimal(report.board.heightMm, props.locale)} × ${formatDecimal(report.board.thicknessMm, props.locale)} mm`}</td>
                </tr>
                <tr>
                  <th>{t('ui.export.copperLayers')}</th>
                  <td>{report.board.copperLayers.length}</td>
                </tr>
                <tr>
                  <th>{t('ui.export.holes')}</th>
                  <td>{t('ui.export.holeCounts', { plated: report.drill.platedHoles, nonPlated: report.drill.nonPlatedHoles, slots: report.drill.slots })}</td>
                </tr>
                <tr>
                  <th>{t('ui.export.components')}</th>
                  <td>{t('ui.export.componentCounts', { placed: report.components.placed, smd: report.components.smd, tht: report.components.throughHole, excluded: report.components.excluded })}</td>
                </tr>
                <tr>
                  <th>{t('ui.term.unrouted')}</th>
                  <td data-testid="export-unrouted">{report.routing.unroutedConnections}</td>
                </tr>
                <tr>
                  <th>{t('ui.term.drc')}</th>
                  <td>{t('ui.check.counts', { errors: report.designRules.errors, warnings: report.designRules.warnings })}</td>
                </tr>
                <tr>
                  <th>{t('ui.export.fileChecks')}</th>
                  <td>{report.validation.allFilesPassed ? t('ui.export.fileChecksOk', { count: report.validation.internalChecks.length }) : t('ui.export.fileChecksFailed')}</td>
                </tr>
              </tbody>
            </table>
            {report.blockers.length > 0 ? (
              <>
                <p className="nl-props__heading nl-hint--error">{t('ui.export.blockers')}</p>
                <ul className="nl-list nl-list--plain" data-testid="export-blockers">
                  {report.blockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {report.footprints.unverified.length > 0 ? <p className="nl-hint nl-hint--warn" data-testid="export-unverified-help">{t('ui.export.unverified')}</p> : null}
            {report.unsupported.length > 0 ? (
              <>
                <p className="nl-props__heading">{t('ui.export.unsupported')}</p>
                <ul className="nl-list nl-list--plain">
                  {report.unsupported.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className="nl-hint">{report.validation.note}</p>
            <p className="nl-hint">{report.disclaimer}</p>
            <CheckField
              label={t('ui.export.reviewConfirm')}
              checked={reviewed && report.status === 'reviewed_by_user' && !stale}
              disabled={busy || stale || report.blockers.length > 0}
              testId="export-review"
              onChange={(checked) => {
                setReviewed(checked);
                run(checked);
              }}
            />
          </Panel>

          <Panel title={t('ui.export.files', { count: pack.files.length })} testId="export-files">
            <ul className="nl-list nl-export__files">
              {pack.files.map((file) => (
                <li key={file.name} className="nl-export__file">
                  <button type="button" className="nl-list__item" title={t('ui.export.preview')} onClick={() => setPreview(preview?.name === file.name ? null : file)}>
                    <span className="nl-list__primary">{file.name}</span>
                    <span className="nl-list__secondary">{file.layer ? file.layer : t(`ui.export.kind.${file.kind}`)}</span>
                  </button>
                  <ToolButton icon="save" title={t('ui.export.saveFile', { name: file.name })} onClick={() => void save({ name: file.name, mimeType: file.mimeType, content: file.content })} />
                </li>
              ))}
            </ul>
            {preview ? (
              <pre className="nl-code" data-testid="export-preview" aria-label={preview.name}>
                {preview.content.length > 6000 ? `${preview.content.slice(0, 6000)}\n…` : preview.content}
              </pre>
            ) : null}
            <div className="nl-panel__footer">
              {pack.zip ? (
                <ToolButton
                  icon="save"
                  title={t('ui.export.saveZip')}
                  label={t('ui.export.saveZip')}
                  testId="export-zip"
                  onClick={() => void save({ name: pack.zipName, mimeType: 'application/zip', content: pack.zip as Uint8Array })}
                />
              ) : null}
              {props.onSaveAll ? (
                <ToolButton
                  icon="open"
                  title={t('ui.export.saveAll')}
                  label={t('ui.export.saveAll')}
                  testId="export-save-all"
                  onClick={() => void props.onSaveAll?.(pack.files.map((file) => ({ name: file.name, mimeType: file.mimeType, content: file.content })))}
                />
              ) : null}
            </div>
          </Panel>
        </>
      ) : (
        <p className="nl-hint">{t('ui.export.intro')}</p>
      )}
    </div>
  );
}
