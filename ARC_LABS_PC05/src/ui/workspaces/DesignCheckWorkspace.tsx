import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DrcResult } from '../../drc/drc';
import type { ErcResult } from '../../erc/erc';
import type { PcbSchematicModule } from '../../integration/module';
import { isCancelledError } from '../../shared/errors';
import type { Project } from '../../shared/types';
import type { EngineJob } from '../../workers/client';
import { useModuleProject, type FocusRequest } from '../hooks';
import { Badge, Panel, ToolButton, useTranslator } from '../kit';
import { ViolationList, type AnyViolation } from '../panels/ViolationList';

export interface CheckNavigation {
  workspace: 'schematic' | 'pcb';
  focus: FocusRequest;
  violation: AnyViolation;
}

export interface DesignCheckWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  /** Run both checks when the workspace opens. */
  autoRun?: boolean;
  /** The user asked to see a finding in its editor. */
  onNavigate?(target: CheckNavigation): void;
}

let focusToken = 1;

/** Electrical and design rule checking in one place ("Tasarım Kontrolü"). */
export function DesignCheckWorkspace(props: DesignCheckWorkspaceProps): ReactNode {
  const { module } = props;
  const locale = props.locale ?? module.locale;
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  const [erc, setErc] = useState<{ result: ErcResult; source: Project } | null>(null);
  const [drc, setDrc] = useState<{ result: DrcResult; source: Project } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const job = useRef<EngineJob<DrcResult> | null>(null);
  const alive = useRef(true);

  const runErc = (): void => {
    try {
      setErc({ result: module.runErc({ locale }), source: module.getProject() });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const runDrc = (): void => {
    job.current?.cancel();
    setError('');
    setProgress({ done: 0, total: 0 });
    const source = module.getProject();
    const started = module.runDrc({ locale }, (next) => {
      if (alive.current) {
        setProgress({ done: next.done, total: next.total });
      }
    });
    job.current = started;
    started.promise.then(
      (result) => {
        if (alive.current && job.current === started) {
          setDrc({ result, source });
          setProgress(null);
          job.current = null;
        }
      },
      (failure: unknown) => {
        if (alive.current && job.current === started) {
          setProgress(null);
          job.current = null;
          if (!isCancelledError(failure)) {
            setError(failure instanceof Error ? failure.message : String(failure));
          }
        }
      },
    );
  };

  useEffect(() => {
    alive.current = true;
    if (props.autoRun ?? true) {
      runErc();
      runDrc();
    }
    return () => {
      alive.current = false;
      job.current?.cancel();
      job.current = null;
    };
    // Runs once per mount; later runs are started by the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigate = (workspace: 'schematic' | 'pcb') => (violation: AnyViolation): void => {
    const location = violation.location as { sheetId?: string; x: number; y: number } | undefined;
    if (!location) {
      return;
    }
    focusToken += 1;
    props.onNavigate?.({ workspace, violation, focus: { token: focusToken, x: location.x, y: location.y, sheetId: location.sheetId } });
  };
  const ercStale = erc !== null && erc.source !== project;
  const drcStale = drc !== null && drc.source !== project;
  const tone = (errors: number, warnings: number): 'ok' | 'warn' | 'error' => (errors > 0 ? 'error' : warnings > 0 ? 'warn' : 'ok');

  return (
    <div className={`nl-workspace nl-workspace--check ${props.className ?? ''}`} data-testid="check-workspace">
      <div className="nl-toolbar" role="toolbar" aria-label={t('ui.workspace.check')}>
        <ToolButton icon="schematic" title={t('ui.term.erc')} label={t('ui.check.runErc')} testId="check-run-erc" onClick={runErc} />
        {progress ? (
          <ToolButton icon="stop" title={t('ui.check.cancel')} label={t('ui.check.progress', { done: progress.done, total: progress.total })} testId="check-cancel-drc" onClick={() => job.current?.cancel()} />
        ) : (
          <ToolButton icon="board" title={t('ui.term.drc')} label={t('ui.check.runDrc')} testId="check-run-drc" onClick={runDrc} />
        )}
        {error !== '' ? <span className="nl-hint nl-hint--error" role="alert">{error}</span> : null}
      </div>
      <div className="nl-checkgrid">
        <section className="nl-checkgrid__column" aria-label={t('ui.term.erc')}>
          <Panel
            title={t('ui.term.erc')}
            testId="check-erc"
            actions={erc ? <Badge tone={tone(erc.result.errorCount, erc.result.warningCount)}>{t('ui.check.counts', { errors: erc.result.errorCount, warnings: erc.result.warningCount })}</Badge> : null}
          >
            {ercStale ? <p className="nl-hint nl-hint--warn">{t('ui.check.stale')}</p> : null}
            {erc ? (
              <ViolationList violations={erc.result.violations} locale={locale} emptyText={t('ui.check.ercClean')} testId="check-erc-list" onNavigate={navigate('schematic')} />
            ) : (
              <p className="nl-hint">{t('ui.check.notRun')}</p>
            )}
            <p className="nl-hint">{erc?.result.disclaimer ?? t('ui.check.ercDisclaimer')}</p>
          </Panel>
        </section>
        <section className="nl-checkgrid__column" aria-label={t('ui.term.drc')}>
          <Panel
            title={t('ui.term.drc')}
            testId="check-drc"
            actions={drc ? <Badge tone={tone(drc.result.errorCount, drc.result.warningCount)}>{t('ui.check.counts', { errors: drc.result.errorCount, warnings: drc.result.warningCount })}</Badge> : null}
          >
            {drcStale ? <p className="nl-hint nl-hint--warn">{t('ui.check.stale')}</p> : null}
            {drc ? (
              <>
                <p className="nl-hint" data-testid="check-drc-summary">
                  {t('ui.check.drcSummary', { objects: drc.result.checkedObjects, unrouted: drc.result.unroutedCount })}
                </p>
                <ViolationList violations={drc.result.violations} locale={locale} emptyText={t('ui.check.drcClean')} testId="check-drc-list" onNavigate={navigate('pcb')} />
              </>
            ) : (
              <p className="nl-hint">{progress ? t('ui.busy') : t('ui.check.notRun')}</p>
            )}
            <p className="nl-hint">{drc?.result.disclaimer ?? t('ui.check.drcDisclaimer')}</p>
          </Panel>
        </section>
      </div>
    </div>
  );
}
