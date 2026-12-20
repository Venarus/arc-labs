import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PcbSchematicModule } from '../../integration/module';
import type { SyncChange, SyncPlan } from '../../pcb/sync';
import { updateComponent } from '../../schematic/operations';
import type { LocaleCode, Project } from '../../shared/types';
import { localizeDecimals } from '../format';
import { Badge, CheckField, Panel, ToolButton, useTranslator } from '../kit';

export interface SyncPanelProps {
  module: PcbSchematicModule;
  project: Project;
  locale?: string;
  onApplied?(plan: SyncPlan): void;
  onError?(message: string): void;
}

/**
 * Controlled schematic -> PCB update. Non-destructive changes are applied with
 * one click; every destructive change (removed footprint, deleted copper ...)
 * is listed separately and only applied when the user ticks it.
 */
export function SyncPanel(props: SyncPanelProps): ReactNode {
  const { module, project } = props;
  const t = useTranslator(props.locale);
  const locale: LocaleCode = props.locale === 'en' ? 'en' : 'tr';
  const plan = useMemo<SyncPlan | null>(() => {
    try {
      return module.computeSyncPlan();
    } catch {
      return null;
    }
    // The plan depends on the project snapshot only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, project]);
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    setAccepted(new Set());
  }, [plan?.fingerprint]);

  if (!plan) {
    return null;
  }

  const footprintName = (footprintId: string): string => localizeDecimals(module.footprints.get(footprintId)?.name[locale] ?? footprintId, locale);
  const describe = (change: SyncChange): string => {
    switch (change.type) {
      case 'add_footprint':
        return t('ui.sync.addFootprint', { reference: change.reference, footprint: footprintName(change.footprintId) });
      case 'remove_footprint':
        return t('ui.sync.removeFootprint', { reference: change.reference, reason: t(`ui.sync.reason.${change.reason}`), tracks: change.attachedTracks });
      case 'replace_footprint':
        return t('ui.sync.replaceFootprint', { reference: change.reference, from: change.from, to: change.to, tracks: change.attachedTracks });
      case 'remove_copper':
        return t('ui.sync.removeCopper', { tracks: change.trackIds.length, vias: change.viaIds.length });
      case 'detach_zone':
        return t('ui.sync.detachZone');
      case 'decision_required':
        return t('ui.sync.decision', { reference: change.reference, reason: t(`ui.sync.reason.${change.reason}`) });
      default:
        return '';
    }
  };

  const safe = plan.changes.filter((change) => !change.destructive && change.type !== 'decision_required');
  const destructive = plan.changes.filter((change) => change.destructive);
  const decisions = plan.changes.filter((change): change is Extract<SyncChange, { type: 'decision_required' }> => change.type === 'decision_required');
  const applicable = safe.length + [...accepted].length;

  const apply = (): void => {
    try {
      const ids = new Set<string>([...safe.map((change) => change.id), ...accepted]);
      module.applySyncPlan(plan, { acceptedChangeIds: ids });
      props.onApplied?.(plan);
    } catch (error) {
      props.onError?.(error instanceof Error ? error.message : String(error));
    }
  };
  const decide = (componentId: string, changes: Parameters<typeof updateComponent>[2]['changes']): void => {
    try {
      module.dispatch(updateComponent(project, module.schematicContext(), { componentId, changes }));
    } catch (error) {
      props.onError?.(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Panel
      title={t('ui.sync.title')}
      testId="sync-panel"
      // A decision that waits is something to do: the panel opens for it and says so in its header.
      openOn={decisions.length}
      actions={
        <Badge tone={plan.upToDate && decisions.length === 0 ? 'ok' : 'warn'}>
          {!plan.upToDate ? t('ui.sync.pending', { count: plan.changes.length - decisions.length }) : decisions.length > 0 ? t('ui.sync.decisionCount', { count: decisions.length }) : t('ui.sync.upToDate')}
        </Badge>
      }
    >
      {plan.changes.length === 0 ? <p className="nl-hint" data-testid="sync-uptodate">{t('ui.sync.nothing')}</p> : null}
      {safe.length > 0 ? (
        <>
          <p className="nl-props__heading">{t('ui.sync.safeChanges')}</p>
          <ul className="nl-list nl-list--plain">
            {safe.map((change) => (
              <li key={change.id}>{describe(change)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {destructive.length > 0 ? (
        <>
          <p className="nl-props__heading nl-hint--warn">{t('ui.sync.destructiveChanges')}</p>
          <p className="nl-hint">{t('ui.sync.destructiveHint')}</p>
          {destructive.map((change) => (
            <CheckField
              key={change.id}
              label={describe(change)}
              checked={accepted.has(change.id)}
              testId={`sync-accept-${change.type}`}
              onChange={(checked) => {
                const next = new Set(accepted);
                if (checked) {
                  next.add(change.id);
                } else {
                  next.delete(change.id);
                }
                setAccepted(next);
              }}
            />
          ))}
        </>
      ) : null}
      {decisions.length > 0 ? (
        <>
          <p className="nl-props__heading">{t('ui.sync.decisions')}</p>
          {decisions.map((change) => {
            const others = change.suggestions.filter((footprintId) => footprintId !== change.recommended);
            return (
              <div key={change.id} className="nl-sync__decision" data-testid="sync-decision">
                <span>{describe(change)}</span>
                <p className="nl-hint">{t(`ui.sync.hint.${change.reason}`)}</p>
                <div className="nl-sync__actions">
                  {change.recommended !== null ? (
                    <button
                      type="button"
                      className="nl-button nl-button--primary"
                      title={t('ui.sync.recommendedTitle')}
                      data-testid="sync-assign-recommended"
                      onClick={() => decide(change.componentId, { footprintId: change.recommended, pcbPolicy: 'include' })}
                    >
                      {t('ui.sync.assignRecommended', { footprint: footprintName(change.recommended) })}
                    </button>
                  ) : null}
                  {others.length > 0 ? (
                    <select
                      className="nl-input"
                      aria-label={t('ui.sync.assign')}
                      value=""
                      data-testid="sync-assign"
                      onChange={(event) => event.target.value !== '' && decide(change.componentId, { footprintId: event.target.value, pcbPolicy: 'include' })}
                    >
                      <option value="">{change.recommended !== null ? t('ui.sync.assignOther') : t('ui.sync.assign')}</option>
                      {others.map((footprintId) => (
                        <option key={footprintId} value={footprintId}>
                          {footprintName(footprintId)}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" className="nl-button" data-testid="sync-exclude" onClick={() => decide(change.componentId, { pcbPolicy: 'exclude' })}>
                    {t('ui.sync.exclude')}
                  </button>
                </div>
              </div>
            );
          })}
        </>
      ) : null}
      {plan.excluded.length > 0 ? (
        <p className="nl-hint">
          {t('ui.sync.excluded', { list: plan.excluded.map((entry) => `${entry.reference} (${t(`ui.sync.reason.${entry.reason}`)})`).join(', ') })}
        </p>
      ) : null}
      <div className="nl-panel__footer">
        <ToolButton icon="sync" title={t('ui.sync.apply')} label={t('ui.sync.applyCount', { count: applicable })} disabled={applicable === 0} testId="sync-apply" onClick={apply} />
      </div>
    </Panel>
  );
}
