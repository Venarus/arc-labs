import { useState, type ReactNode } from 'react';
import type { PcbSchematicModule } from '../../integration/module';
import type { ModelResolution, ModelSlot, ViewerQuality } from '../../viewer3d/buildPcbScene';
import { Pcb3DViewer } from '../../viewer3d/Pcb3DViewer';
import { useModuleProject } from '../hooks';
import { SelectField, useTranslator } from '../kit';

export interface Viewer3DWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  /** GLB URL for a footprint instance (assets of @notreda/components); null keeps the placeholder body. */
  resolveModelUrl?: (slot: ModelSlot) => ModelResolution;
  initialQuality?: ViewerQuality;
  /** Without the bar of quality settings. */
  simple?: boolean;
}

/** 3D view of the actual PCB document ("3D PCB Görünümü"). */
export function Viewer3DWorkspace(props: Viewer3DWorkspaceProps): ReactNode {
  const { module } = props;
  const locale = props.locale ?? module.locale;
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  const [quality, setQuality] = useState<ViewerQuality>(props.initialQuality ?? 'medium');
  return (
    <div className={`nl-workspace nl-workspace--viewer ${props.className ?? ''}`} data-testid="viewer-workspace">
      {props.simple ? null : (
      <div className="nl-optionbar">
        <SelectField
          label={t('ui.viewer.quality')}
          value={quality}
          testId="viewer-quality"
          options={[
            { value: 'low', label: t('ui.viewer.qualityLow') },
            { value: 'medium', label: t('ui.viewer.qualityMedium') },
            { value: 'high', label: t('ui.viewer.qualityHigh') },
          ]}
          onChange={(value) => setQuality(value as ViewerQuality)}
        />
        <span className="nl-hint">{t('ui.viewer.hint')}</span>
      </div>
      )}
      <div className="nl-workspace__body">
        <main className="nl-workspace__main">
          <Pcb3DViewer
            project={project}
            footprints={module.footprints}
            symbols={module.symbols}
            quality={quality}
            locale={locale}
            resolveModelUrl={props.resolveModelUrl}
            onWebglStatus={(available) => module.reportWebgl(available)}
          />
        </main>
      </div>
    </div>
  );
}
