import { useMemo, useState } from 'react';
import { sameCircuit } from '@notreda/core/src/core/project/compare';
import { useT } from '../app/hooks';
import { comparisonSections, comparisonText, comparisonVerdict, type ReportContext, type ReportTone } from '../app/compareReport';
import { bridge, closeDialog, resolveDefinition } from '../app/services';
import type { DialogState } from '../app/stores';
import { Button } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

const MARKS: Record<ReportTone, string> = { added: '+', removed: '−', changed: '~' };

/** The differences between two versions of a project, in the terms of the circuit. */
export default function CompareDialog({ dialog }: { dialog: Extract<DialogState, { kind: 'compare' }> }) {
  const { t, tx, language } = useT();
  const [message, setMessage] = useState<string | null>(null);
  const context = useMemo<ReportContext>(
    () => ({
      t: (key, params) => tx(key, params),
      language,
      // A part that exists only in the other version is described by the definition stored in it.
      definition: (definitionId) => resolveDefinition(definitionId) ?? dialog.before.definitions?.find((definition) => definition.id === definitionId),
    }),
    [tx, language, dialog.before],
  );
  const sections = useMemo(() => comparisonSections(dialog.comparison, context), [dialog.comparison, context]);
  const verdict = comparisonVerdict(dialog.comparison, context);

  const save = async (): Promise<void> => {
    const content = comparisonText(dialog.comparison, context, { before: dialog.beforeLabel, after: dialog.afterLabel });
    const result = await bridge.project.exportFile({
      suggestedName: `${dialog.comparison.name.after} ${t('compare.reportFormat')}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80),
      extension: 'txt',
      formatLabel: t('compare.reportFormat'),
      content,
    });
    if (!result.ok) setMessage(`${tx(`errors.${result.error.code}`, undefined, t('errors.UNKNOWN'))} (${result.error.message})`);
    else if (result.value) setMessage(t('compare.saved', { path: result.value.filePath }));
  };

  return (
    <Dialog
      title={t('compare.title')}
      onClose={closeDialog}
      width={760}
      testId="dialog-compare"
      footer={
        <>
          <Button variant="secondary" onClick={() => void save()} data-testid="compare-save">
            {t('compare.saveReport')}
          </Button>
          <Button variant="primary" onClick={closeDialog} data-autofocus data-testid="compare-close">
            {t('common.close')}
          </Button>
        </>
      }
    >
      <p className="nl-dialog__lead" data-testid="compare-versions">
        {dialog.beforeLabel} → {dialog.afterLabel}
      </p>
      <p className="nl-dialog__text" data-testid="compare-verdict" data-identical={String(dialog.comparison.identical)} data-same-circuit={String(sameCircuit(dialog.comparison))}>
        {verdict}
      </p>
      <div className="nl-compare" data-testid="compare-sections">
        {sections.map((section) => (
          <section key={section.id} className="nl-compare__section" data-section={section.id}>
            <h4>
              {section.title} <span className="nl-count">{section.lines.length}</span>
            </h4>
            <ul>
              {section.lines.map((line, index) => (
                <li key={index} data-tone={line.tone}>
                  <span className="nl-compare__mark" aria-hidden="true">
                    {MARKS[line.tone]}
                  </span>
                  <span>{line.text}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {message && (
        <p className="nl-dialog__text" data-testid="compare-message">
          {message}
        </p>
      )}
    </Dialog>
  );
}
