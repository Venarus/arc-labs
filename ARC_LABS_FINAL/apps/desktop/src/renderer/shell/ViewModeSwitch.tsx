import { useSimpleView, useT } from '../app/hooks';
import { setViewMode } from '../app/services';

/** Changes between the simple and the detailed form of the interface; always in the same place, at the right of the status bar. */
export function ViewModeSwitch() {
  const { t } = useT();
  const simple = useSimpleView();
  return (
    <div className="nl-viewmode" role="group" aria-label={t('status.viewMode')} data-testid="view-mode">
      <button type="button" aria-pressed={simple} data-tip={t('status.viewSimpleHint')} data-testid="view-mode-simple" onClick={() => setViewMode('simple')}>
        {t('status.viewSimple')}
      </button>
      <button type="button" aria-pressed={!simple} data-tip={t('status.viewFullHint')} data-testid="view-mode-full" onClick={() => setViewMode('full')}>
        {t('status.viewFull')}
      </button>
    </div>
  );
}
