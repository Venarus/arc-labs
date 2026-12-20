import type { ReactElement } from 'react';
import { useEngineText, useEngineValue } from '../../integration/react';
import { QUALITY_LEVELS } from '../../rendering/quality';
import type { QualityLevel } from '../../rendering/quality';
import type { PreviewText } from '../previewText';
import type { PreviewWorkspace } from '../previewWorkspace';

export interface TopBarProps {
  workspace: PreviewWorkspace;
  text: PreviewText;
  onNew(): void;
  onOpen(): void;
  onSave(): void;
  onDemo(): void;
}

/** Title, file actions, graphics quality and language of the standalone preview. */
export function TopBar({ workspace, text, onNew, onOpen, onSave, onDemo }: TopBarProps): ReactElement {
  const { engine } = workspace;
  const t = useEngineText(engine);
  const quality = useEngineValue(engine, ['qualityChange'], (current) => current.getQuality());
  const locale = useEngineValue(engine, ['localeChange'], (current) => current.i18n.locale);
  const projectName = useEngineValue(engine, ['projectChange', 'projectLoad'], (current) => current.getProject().name);

  return (
    <header className="preview-topbar">
      <div className="preview-brand">
        <span className="preview-brand__mark" aria-hidden="true" />
        <span className="preview-brand__name">{text('app.title')}</span>
        <span className="preview-brand__subtitle">{text('app.subtitle')}</span>
      </div>
      <div className="preview-topbar__group" role="group">
        <button type="button" className="preview-button" title={text('file.new.tip')} onClick={onNew}>
          {text('file.new')}
        </button>
        <button type="button" className="preview-button" title={text('file.open.tip')} onClick={onOpen}>
          {text('file.open')}
        </button>
        <button type="button" className="preview-button" title={text('file.save.tip')} onClick={onSave}>
          {text('file.save')}
        </button>
        <button type="button" className="preview-button" title={text('file.demo.tip')} onClick={onDemo}>
          {text('file.demo')}
        </button>
      </div>
      <div className="preview-topbar__project" title={projectName}>
        {projectName}
      </div>
      <span className="preview-badge" title={text('app.testAssets.tip')}>
        {text('app.testAssets')}
      </span>
      <label className="preview-field" title={t('quality.tip')}>
        <span>{t('quality.label')}</span>
        <select value={quality} onChange={(event) => workspace.setQuality(event.target.value as QualityLevel)}>
          {QUALITY_LEVELS.map((level) => (
            <option key={level} value={level}>
              {t(`quality.${level}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="preview-field">
        <span>{text('language.label')}</span>
        <select value={locale} onChange={(event) => workspace.setLocale(event.target.value)}>
          <option value="tr">Türkçe</option>
          <option value="en">English</option>
        </select>
      </label>
    </header>
  );
}
