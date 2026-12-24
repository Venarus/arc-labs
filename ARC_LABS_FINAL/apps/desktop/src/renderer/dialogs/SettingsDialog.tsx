import { LANGUAGES, type Language } from '@notreda/core/src/locales/index';
import { GRAPHICS_QUALITIES, POWER_PREFERENCES, SETTINGS_LIMITS, type GraphicsQuality, type PowerPreference } from '@notreda/core/src/shared/settings';
import { useStore, useT } from '../app/hooks';
import { applySettings, bridge, closeDialog, showError, updateSettings } from '../app/services';
import { appInfoStore, settingsStore, uiStore } from '../app/stores';
import { Button, CommitField, Field, Select, Switch } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

function integer(text: string, limits: { min: number; max: number }): number | null {
  const value = Number(text.trim());
  return Number.isInteger(value) && value >= limits.min && value <= limits.max ? value : null;
}

export default function SettingsDialog() {
  const { t } = useT();
  const settings = useStore(settingsStore, (state) => state.settings);
  const info = useStore(appInfoStore, (state) => state.info);
  const accelerationChanged = info !== null && info.hardwareAcceleration !== settings.performance.hardwareAcceleration;

  const reset = async (): Promise<void> => {
    const result = await bridge.settings.reset();
    if (!result.ok) {
      showError(result.error, 'settings');
      return;
    }
    applySettings(result.value);
    uiStore.setState({ gridVisible: result.value.viewport.gridVisible });
  };

  const languageLabels: Record<Language, string> = { tr: t('settings.languageTr'), en: t('settings.languageEn') };
  const powerLabels: Record<PowerPreference, string> = {
    default: t('settings.powerDefault'),
    'high-performance': t('settings.powerHigh'),
    'low-power': t('settings.powerLow'),
  };
  const qualityLabels: Record<GraphicsQuality, string> = {
    low: t('settings.qualityLow'),
    medium: t('settings.qualityMedium'),
    high: t('settings.qualityHigh'),
  };

  return (
    <Dialog
      title={t('settings.title')}
      onClose={closeDialog}
      width={600}
      testId="dialog-settings"
      footer={
        <>
          <Button variant="ghost" onClick={() => void reset()} data-testid="settings-reset">
            {t('settings.reset')}
          </Button>
          <span className="nl-dialog__spacer" />
          <Button variant="primary" onClick={closeDialog} data-testid="settings-close">
            {t('common.close')}
          </Button>
        </>
      }
    >
      <section className="nl-settings">
        <h3>{t('settings.general')}</h3>
        <Field label={t('settings.language')}>
          <Select
            value={settings.language}
            options={LANGUAGES.map((language) => ({ value: language, label: languageLabels[language] }))}
            ariaLabel={t('settings.language')}
            testId="settings-language"
            onChange={(language) => void updateSettings({ language })}
          />
        </Field>

        <h3>{t('settings.saving')}</h3>
        <Switch
          checked={settings.autosave.enabled}
          label={t('settings.autosave')}
          hint={t('settings.autosaveHint')}
          testId="settings-autosave"
          onChange={(enabled) => void updateSettings({ autosave: { enabled } })}
        />
        <Field label={t('settings.autosaveInterval')}>
          <CommitField
            mono
            value={String(settings.autosave.intervalSeconds)}
            suffix={t('settings.seconds')}
            ariaLabel={t('settings.autosaveInterval')}
            disabled={!settings.autosave.enabled}
            testId="settings-autosave-interval"
            onCommit={(text) => {
              const intervalSeconds = integer(text, SETTINGS_LIMITS.autosaveIntervalSeconds);
              if (intervalSeconds === null) return false;
              void updateSettings({ autosave: { intervalSeconds } });
              return true;
            }}
          />
        </Field>
        <Switch
          checked={settings.autosave.saveToProjectFile}
          label={t('settings.autosaveToFile')}
          hint={t('settings.autosaveToFileHint')}
          disabled={!settings.autosave.enabled}
          testId="settings-autosave-file"
          onChange={(saveToProjectFile) => void updateSettings({ autosave: { saveToProjectFile } })}
        />
        <Switch
          checked={settings.backupOnSave}
          label={t('settings.backupOnSave')}
          hint={t('settings.backupOnSaveHint')}
          testId="settings-backup"
          onChange={(backupOnSave) => void updateSettings({ backupOnSave })}
        />
        <Field label={t('settings.historyLimit')}>
          <CommitField
            mono
            value={String(settings.historyLimit)}
            ariaLabel={t('settings.historyLimit')}
            testId="settings-history-limit"
            onCommit={(text) => {
              const historyLimit = integer(text, SETTINGS_LIMITS.historyLimit);
              if (historyLimit === null) return false;
              void updateSettings({ historyLimit });
              return true;
            }}
          />
        </Field>

        <h3>{t('settings.appearance')}</h3>
        <Field label={t('status.viewMode')}>
          <Select
            value={settings.ui.mode}
            options={[
              { value: 'simple', label: t('status.viewSimpleLong') },
              { value: 'full', label: t('status.viewFullLong') },
            ]}
            ariaLabel={t('status.viewMode')}
            testId="settings-view-mode"
            onChange={(mode) => void updateSettings({ ui: { mode } })}
          />
        </Field>
        <p className="nl-dialog__text nl-dialog__text--hint">{t('settings.viewModeHint')}</p>
        <Switch
          checked={settings.ui.hints}
          label={t('settings.hints')}
          hint={t('settings.hintsHint')}
          testId="settings-hints"
          onChange={(hints) => void updateSettings({ ui: { hints } })}
        />
        <Switch
          checked={settings.viewport.gridVisible}
          label={t('settings.showGrid')}
          testId="settings-grid"
          onChange={(gridVisible) => {
            uiStore.setState({ gridVisible });
            void updateSettings({ viewport: { gridVisible } });
          }}
        />
        <Switch
          checked={settings.ui.showPerformance}
          label={t('settings.showPerformance')}
          hint={t('settings.showPerformanceHint')}
          testId="settings-performance"
          onChange={(showPerformance) => void updateSettings({ ui: { showPerformance } })}
        />

        <h3>{t('settings.performance')}</h3>
        <Field label={t('settings.quality')}>
          <Select
            value={settings.viewport.quality}
            options={GRAPHICS_QUALITIES.map((quality) => ({ value: quality, label: qualityLabels[quality] }))}
            ariaLabel={t('settings.quality')}
            testId="settings-quality"
            onChange={(quality) => void updateSettings({ viewport: { quality } })}
          />
        </Field>
        <p className="nl-dialog__text nl-dialog__text--hint">{t('settings.qualityHint')}</p>
        <Switch
          checked={settings.performance.hardwareAcceleration}
          label={t('settings.hardwareAcceleration')}
          hint={accelerationChanged ? t('messages.settingsRestart') : t('common.requiresRestart')}
          testId="settings-gpu"
          onChange={(hardwareAcceleration) => void updateSettings({ performance: { hardwareAcceleration } })}
        />
        <Field label={t('settings.powerPreference')}>
          <Select
            value={settings.viewport.powerPreference}
            options={POWER_PREFERENCES.map((preference) => ({ value: preference, label: powerLabels[preference] }))}
            ariaLabel={t('settings.powerPreference')}
            testId="settings-power"
            onChange={(powerPreference) => void updateSettings({ viewport: { powerPreference } })}
          />
        </Field>

        <h3>{t('settings.privacy')}</h3>
        <p className="nl-dialog__text">{t('settings.privacyText')}</p>
        {info && (
          <Field label={t('settings.dataFolder')} wide>
            <span className="nl-value nl-value--mono nl-value--wrap">{info.userDataPath}</span>
          </Field>
        )}
      </section>
    </Dialog>
  );
}
