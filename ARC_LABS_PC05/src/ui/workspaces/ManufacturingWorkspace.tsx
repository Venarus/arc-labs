import { type ReactNode } from 'react';
import type { ManufacturingPackage } from '../../export/manufacturing';
import type { PcbSchematicModule } from '../../integration/module';
import { useModuleProject } from '../hooks';
import { useTranslator } from '../kit';
import { ExportPanel, type SaveTarget } from '../panels/ExportPanel';

export interface ManufacturingWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  onSave?(target: SaveTarget): void | Promise<void>;
  onSaveAll?(targets: SaveTarget[]): void | Promise<void>;
  onExported?(pack: ManufacturingPackage): void;
}

/** Manufacturing export workspace ("Üretim Dosyaları"). */
export function ManufacturingWorkspace(props: ManufacturingWorkspaceProps): ReactNode {
  const { module } = props;
  const locale = props.locale ?? module.locale;
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  return (
    <div className={`nl-workspace nl-workspace--manufacturing ${props.className ?? ''}`} data-testid="manufacturing-workspace">
      <div className="nl-manufacturing">
        <header className="nl-manufacturing__intro">
          <h2>{t('ui.term.exportManufacturing')}</h2>
          <p className="nl-hint">{t('ui.export.formats')}</p>
          <p className="nl-hint nl-hint--warn">{t('ui.export.reviewNotice')}</p>
        </header>
        <ExportPanel module={module} project={project} locale={locale} onSave={props.onSave} onSaveAll={props.onSaveAll} onExported={props.onExported} />
      </div>
    </div>
  );
}
