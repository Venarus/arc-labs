import { useState } from 'react';
import type { ReactElement } from 'react';
import { MAX_SENSITIVITY, MIN_SENSITIVITY } from '../../camera/CameraController';
import type { ViewPreset } from '../../camera/CameraController';
import type { Engine3D } from '../../engine/Engine3D';
import type { MessageKey } from '../../locales/I18n';
import { useEngineText, useEngineValue, useViewportFocusKeeper } from './hooks';
import { Icon } from './icons';

export interface NavigationToolbarProps {
  engine: Engine3D;
  className?: string;
}

const VIEW_BUTTONS: ReadonlyArray<{ preset: Exclude<ViewPreset, 'perspective'>; label: MessageKey; tip: MessageKey }> = [
  { preset: 'top', label: 'view.top.short', tip: 'view.top.tip' },
  { preset: 'front', label: 'view.front.short', tip: 'view.front.tip' },
  { preset: 'side', label: 'view.side.short', tip: 'view.side.tip' },
  { preset: 'isometric', label: 'view.isometric.short', tip: 'view.isometric.tip' },
];

/**
 * Compact camera toolbar with Turkish labels and tooltips by default:
 * projection (Perspektif / Ortografik), standard views (Üst, Ön, Yan, İzometrik),
 * Seçilene Odaklan, Tümünü Sığdır, Kamerayı Sıfırla and the movement sensitivity.
 */
export function NavigationToolbar({ engine, className }: NavigationToolbarProps): ReactElement {
  const t = useEngineText(engine);
  const projection = useEngineValue(engine, ['cameraChange'], (current) => current.camera.projection);
  const hasSelection = useEngineValue(engine, ['selectionChange', 'projectChange'], (current) => {
    const selection = current.getSelection();
    return selection.components.length + selection.wires.length > 0;
  });
  const focusKeeper = useViewportFocusKeeper(engine);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sensitivity, setSensitivity] = useState(() => engine.camera.sensitivity.orbit);

  const applySensitivity = (value: number): void => {
    setSensitivity(value);
    engine.setCameraSensitivity({ orbit: value, pan: value, zoom: value });
  };

  return (
    <div
      className={className ? `notreda-toolbar notreda-toolbar--navigation ${className}` : 'notreda-toolbar notreda-toolbar--navigation'}
      role="toolbar"
      aria-label={t('toolbar.navigation')}
      {...focusKeeper}
    >
      <div className="notreda-toolbar__group">
        <button
          type="button"
          className="notreda-button"
          aria-pressed={projection === 'perspective'}
          title={t('view.perspective.tip')}
          onClick={() => engine.setProjection('perspective')}
        >
          {t('view.perspective')}
        </button>
        <button
          type="button"
          className="notreda-button"
          aria-pressed={projection === 'orthographic'}
          title={t('view.orthographic.tip')}
          onClick={() => engine.setProjection('orthographic')}
        >
          {t('view.orthographic')}
        </button>
      </div>
      <span className="notreda-toolbar__separator" />
      <div className="notreda-toolbar__group">
        {VIEW_BUTTONS.map((view) => (
          <button
            key={view.preset}
            type="button"
            className="notreda-button"
            title={t(view.tip)}
            aria-label={t(`view.${view.preset}` as MessageKey)}
            onClick={() => engine.setView(view.preset)}
          >
            {t(view.label)}
          </button>
        ))}
      </div>
      <span className="notreda-toolbar__separator" />
      <div className="notreda-toolbar__group">
        <button
          type="button"
          className="notreda-button"
          title={t('camera.focusSelection.tip')}
          aria-label={t('camera.focusSelection')}
          disabled={!hasSelection}
          onClick={() => engine.focusSelection()}
        >
          <Icon name="focus" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={t('camera.fitAll.tip')}
          aria-label={t('camera.fitAll')}
          onClick={() => engine.fitAll()}
        >
          <Icon name="fit" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={t('camera.reset.tip')}
          aria-label={t('camera.reset')}
          onClick={() => engine.resetCamera()}
        >
          <Icon name="reset" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={t('camera.sensitivity.tip')}
          aria-label={t('camera.sensitivity')}
          aria-pressed={settingsOpen}
          onClick={() => setSettingsOpen((open) => !open)}
        >
          <Icon name="settings" />
        </button>
      </div>
      {settingsOpen ? (
        <div className="notreda-popover">
          <label htmlFor="notreda-camera-sensitivity">
            {t('camera.sensitivity')}: {sensitivity.toFixed(1)}×
          </label>
          <input
            id="notreda-camera-sensitivity"
            type="range"
            min={MIN_SENSITIVITY}
            max={MAX_SENSITIVITY}
            step={0.1}
            value={sensitivity}
            onChange={(event) => applySensitivity(Number(event.target.value))}
          />
          <div className="notreda-popover__hint">{t('camera.navigationHelp')}</div>
        </div>
      ) : null}
    </div>
  );
}
