import { useMemo, useState, type ReactNode } from 'react';
import type { PcbSchematicModule } from '../../integration/module';
import { toSpiceText, type NetlistPurpose } from '../../netlist/netlist';
import type { Project } from '../../shared/types';
import { Panel, SelectField, ToolButton, useTranslator } from '../kit';
import { downloadInBrowser, type SaveTarget } from './ExportPanel';

export interface NetlistPanelProps {
  module: PcbSchematicModule;
  project: Project;
  locale?: string;
  onSave?(target: SaveTarget): void | Promise<void>;
}

/** Structured netlist of the current project (JSON) with an experimental SPICE-style text view. */
export function NetlistPanel(props: NetlistPanelProps): ReactNode {
  const t = useTranslator(props.locale);
  const [purpose, setPurpose] = useState<NetlistPurpose>('full');
  const [format, setFormat] = useState<'json' | 'spice'>('json');
  const netlist = useMemo(() => {
    try {
      return props.module.generateNetlist(purpose);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.module, props.project, purpose]);
  const text = useMemo(() => {
    if (!netlist) {
      return '';
    }
    return format === 'json' ? JSON.stringify(netlist, null, 2) : toSpiceText(netlist);
  }, [netlist, format]);
  const save = props.onSave ?? downloadInBrowser;

  return (
    <Panel title={t('ui.netlist.title')} testId="netlist-panel">
      <SelectField
        label={t('ui.netlist.purpose')}
        value={purpose}
        options={[
          { value: 'full', label: t('ui.netlist.full') },
          { value: 'simulation', label: t('ui.netlist.simulation') },
          { value: 'pcb', label: t('ui.netlist.pcb') },
        ]}
        onChange={(value) => setPurpose(value as NetlistPurpose)}
      />
      <SelectField
        label={t('ui.netlist.format')}
        value={format}
        options={[
          { value: 'json', label: 'JSON' },
          { value: 'spice', label: t('ui.netlist.spice') },
        ]}
        onChange={(value) => setFormat(value === 'spice' ? 'spice' : 'json')}
      />
      {netlist ? (
        <p className="nl-hint" data-testid="netlist-summary">
          {t('ui.netlist.summary', { components: netlist.components.length, nets: netlist.nets.length, excluded: netlist.excluded.length })}
        </p>
      ) : null}
      <pre className="nl-code" data-testid="netlist-text">
        {text.length > 8000 ? `${text.slice(0, 8000)}\n…` : text}
      </pre>
      <div className="nl-panel__footer">
        <ToolButton
          icon="save"
          title={t('ui.netlist.save')}
          label={t('ui.netlist.save')}
          disabled={!netlist}
          onClick={() => void save({ name: format === 'json' ? 'netlist.json' : 'netlist.cir', mimeType: format === 'json' ? 'application/json' : 'text/plain', content: text })}
        />
      </div>
    </Panel>
  );
}
