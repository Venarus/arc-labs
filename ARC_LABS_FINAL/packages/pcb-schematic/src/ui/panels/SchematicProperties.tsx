import { type ReactNode } from 'react';
import { netOfPinIndex } from '../../connectivity/netDerivation';
import type { PcbSchematicModule } from '../../integration/module';
import { updateComponent, updateLabel, updatePowerPort, updateText } from '../../schematic/operations';
import { batch } from '../../shared/commands';
import { pinKey } from '../../shared/ids';
import type { Id, LocaleCode, ParameterValue, Project, SelectionItem } from '../../shared/types';
import { formatDecimal, formatParameterValue, localizeDecimals, parseParameterValue } from '../format';
import { Badge, CheckField, Field, Panel, SelectField, useTranslator } from '../kit';

export interface SchematicPropertiesProps {
  module: PcbSchematicModule;
  project: Project;
  sheetId: Id;
  items: readonly SelectionItem[];
  locale?: string;
}

/** Properties of the selected schematic object, or the sheet settings when nothing is selected. */
export function SchematicProperties(props: SchematicPropertiesProps): ReactNode {
  const { module, project, sheetId, items } = props;
  const t = useTranslator(props.locale);
  const locale: LocaleCode = props.locale === 'en' ? 'en' : 'tr';
  const sheet = project.schematic.sheets.find((entry) => entry.id === sheetId);
  const context = module.schematicContext();

  if (!sheet) {
    return null;
  }

  if (items.length === 0) {
    const { settings } = project.schematic;
    const setSettings = (changes: Partial<typeof settings>): void => {
      module.dispatch(batch(t('ui.props.sheetSettings'), [{ type: 'schematic.settings.set', settings: { ...settings, ...changes } }]));
    };
    return (
      <Panel title={t('ui.props.sheetSettings')} testId="schematic-properties">
        <Field
          label={t('ui.props.sheetName')}
          value={sheet.name}
          onCommit={(value) => {
            if (value.trim() !== '') {
              module.dispatch(batch(t('ui.props.sheetName'), [{ type: 'schematic.sheet.update', sheetId, changes: { name: value.trim() } }]));
            }
          }}
        />
        <SelectField
          label={t('ui.props.grid')}
          value={String(settings.gridSize)}
          options={[1.25, 2.5, 5].map((size) => ({ value: String(size), label: `${formatDecimal(size, locale)} mm` }))}
          onChange={(value) => setSettings({ gridSize: Number(value) })}
        />
        <CheckField label={t('ui.props.snap')} checked={settings.snapToGrid} onChange={(checked) => setSettings({ snapToGrid: checked })} />
        <CheckField label={t('ui.props.showGrid')} checked={settings.showGrid} onChange={(checked) => setSettings({ showGrid: checked })} />
        <p className="nl-hint">{t('ui.props.sheetStats', { symbols: sheet.symbols.length, wires: sheet.wires.length, nets: project.nets.length })}</p>
      </Panel>
    );
  }

  if (items.length > 1) {
    return (
      <Panel title={t('ui.props.title')} testId="schematic-properties">
        <p className="nl-hint">{t('ui.props.multiple', { count: items.length })}</p>
      </Panel>
    );
  }

  const item = items[0] as SelectionItem;

  if (item.kind === 'symbol') {
    const symbolInstance = sheet.symbols.find((entry) => entry.id === item.id);
    const component = symbolInstance ? project.components.find((entry) => entry.id === symbolInstance.componentId) : undefined;
    const definition = component ? module.symbols.getComponentDefinition(component.definitionId) : undefined;
    const symbol = component ? module.symbols.symbolForComponent(component) : undefined;
    if (!symbolInstance || !component) {
      return null;
    }
    const update = (changes: Parameters<typeof updateComponent>[2]['changes']): void => {
      module.dispatch(updateComponent(project, context, { componentId: component.id, changes }));
    };
    const listed = definition ? module.footprints.forDefinition(definition) : [];
    const alternatives = definition ? module.footprints.pinCompatible(definition).filter((entry) => !listed.includes(entry)) : [];
    const footprintOptions = [
      { value: '', label: t('ui.props.noFootprint') },
      ...listed.map((entry) => ({ value: entry.id, label: `${localizeDecimals(entry.name[locale], locale)}${entry.verification.status === 'unverified' ? ` (${t('ui.verification.short.unverified')})` : ''}` })),
      ...alternatives.map((entry) => ({ value: entry.id, label: `${localizeDecimals(entry.name[locale], locale)} – ${t('ui.props.pinCompatible')}` })),
    ];
    if (component.footprintId && !footprintOptions.some((option) => option.value === component.footprintId)) {
      footprintOptions.push({ value: component.footprintId, label: component.footprintId });
    }
    const nets = netOfPinIndex(project.nets);
    const assigned = component.footprintId ? module.footprints.get(component.footprintId) : undefined;
    return (
      <Panel title={t('ui.props.component')} testId="schematic-properties">
        <p className="nl-props__heading">
          {definition ? definition.name[locale] : component.definitionId}
          {symbol ? <Badge tone={symbol.verification.status === 'datasheet' ? 'ok' : symbol.verification.status === 'unverified' ? 'warn' : 'info'}>{t(`ui.verification.short.${symbol.verification.status}`)}</Badge> : null}
        </p>
        <Field label={t('ui.props.reference')} value={component.reference} testId="prop-reference" onCommit={(value) => value.trim() !== '' && update({ reference: value.trim() })} />
        <Field label={t('ui.props.value')} value={component.value} testId="prop-value" onCommit={(value) => update({ value })} />
        {(definition?.parameters ?? []).map((parameter) => {
          const current = component.parameters?.[parameter.id] ?? parameter.default ?? '';
          const commit = (raw: string): void => {
            let value: ParameterValue = raw;
            if (parameter.type === 'number') {
              // "100u", "4k7" and "0,55" are values; the unit may be typed or left out.
              const parsed = parseParameterValue(raw, parameter.unit);
              if (!Number.isFinite(parsed)) {
                return;
              }
              value = parsed;
            } else if (parameter.type === 'boolean') {
              value = raw === 'true';
            }
            update({ parameters: { ...(component.parameters ?? {}), [parameter.id]: value } });
          };
          if (parameter.type === 'enum' || parameter.type === 'boolean') {
            // An option is shown by its name ("Kırmızı"), not by the value it stores ("#e0261c").
            const options =
              parameter.type === 'boolean'
                ? [
                    { value: 'true', label: t('ui.common.yes') },
                    { value: 'false', label: t('ui.common.no') },
                  ]
                : (parameter.options ?? []).map((option) => ({ value: option, label: parameter.optionLabels?.[option]?.[locale] ?? option }));
            return <SelectField key={parameter.id} label={parameter.name[locale]} value={String(current)} options={options} testId={`sch-param-${parameter.id}`} onChange={commit} />;
          }
          if (parameter.type === 'number' && typeof current === 'number') {
            return <Field key={parameter.id} label={parameter.name[locale]} value={formatParameterValue(current, parameter.unit, locale)} testId={`sch-param-${parameter.id}`} onCommit={commit} />;
          }
          return <Field key={parameter.id} label={parameter.name[locale]} value={String(current)} suffix={parameter.unit} testId={`sch-param-${parameter.id}`} onCommit={commit} />;
        })}
        <SelectField label={t('ui.term.footprint')} value={component.footprintId ?? ''} options={footprintOptions} testId="prop-footprint" onChange={(value) => update({ footprintId: value === '' ? null : value })} />
        {assigned && assigned.verification.status === 'unverified' ? <p className="nl-hint nl-hint--warn">{t('ui.props.unverifiedFootprint')}</p> : null}
        <CheckField
          label={t('ui.props.excludeFromPcb')}
          checked={component.pcbPolicy === 'exclude'}
          onChange={(checked) => update({ pcbPolicy: checked ? 'exclude' : 'include' })}
        />
        {symbol && symbol.verification.status !== 'generic' ? (
          <p className={`nl-hint${symbol.verification.status === 'unverified' ? ' nl-hint--warn' : ''}`}>
            {t(`ui.verification.${symbol.verification.status}`)}
            {symbol.verification.sources[0] ? ` ${symbol.verification.sources[0].title}.` : ''}
          </p>
        ) : null}
        <table className="nl-table" aria-label={t('ui.props.pins')}>
          <thead>
            <tr>
              <th>{t('ui.props.pinNumber')}</th>
              <th>{t('ui.props.pinName')}</th>
              <th>{t('ui.props.net')}</th>
            </tr>
          </thead>
          <tbody>
            {(definition?.pins ?? []).map((pin) => (
              <tr key={pin.id}>
                <td>{pin.number}</td>
                <td>{pin.name}</td>
                <td>{nets.get(pinKey(component.id, pin.id))?.name ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    );
  }

  if (item.kind === 'label') {
    const label = sheet.labels.find((entry) => entry.id === item.id);
    if (!label) {
      return null;
    }
    return (
      <Panel title={t('ui.tool.label')} testId="schematic-properties">
        <Field
          label={t('ui.props.netName')}
          value={label.name}
          testId="prop-label-name"
          onCommit={(value) => value.trim() !== '' && module.dispatch(updateLabel(project, context, { sheetId, labelId: label.id, changes: { name: value.trim() } }))}
        />
        <SelectField
          label={t('ui.props.scope')}
          value={label.scope}
          options={[
            { value: 'local', label: t('ui.props.scopeLocal') },
            { value: 'global', label: t('ui.props.scopeGlobal') },
          ]}
          onChange={(value) => module.dispatch(updateLabel(project, context, { sheetId, labelId: label.id, changes: { scope: value === 'global' ? 'global' : 'local' } }))}
        />
      </Panel>
    );
  }

  if (item.kind === 'port') {
    const port = sheet.powerPorts.find((entry) => entry.id === item.id);
    if (!port) {
      return null;
    }
    return (
      <Panel title={t('ui.props.powerPort')} testId="schematic-properties">
        <Field
          label={t('ui.props.netName')}
          value={port.netName}
          onCommit={(value) => value.trim() !== '' && module.dispatch(updatePowerPort(project, context, { sheetId, portId: port.id, changes: { netName: value.trim() } }))}
        />
        <SelectField
          label={t('ui.props.portStyle')}
          value={port.style}
          options={[
            { value: 'ground', label: t('ui.tool.ground') },
            { value: 'supply', label: t('ui.tool.supply') },
          ]}
          onChange={(value) => module.dispatch(updatePowerPort(project, context, { sheetId, portId: port.id, changes: { style: value === 'supply' ? 'supply' : 'ground' } }))}
        />
      </Panel>
    );
  }

  if (item.kind === 'text') {
    const text = sheet.texts.find((entry) => entry.id === item.id);
    if (!text) {
      return null;
    }
    return (
      <Panel title={t('ui.tool.text')} testId="schematic-properties">
        <Field label={t('ui.props.text')} value={text.text} onCommit={(value) => value !== '' && module.dispatch(updateText(project, context, { sheetId, textId: text.id, changes: { text: value } }))} />
        <Field
          label={t('ui.props.textSize')}
          value={text.size}
          type="number"
          step={0.5}
          suffix="mm"
          onCommit={(value) => {
            const size = Number(value);
            if (size > 0 && size <= 50) {
              module.dispatch(updateText(project, context, { sheetId, textId: text.id, changes: { size } }));
            }
          }}
        />
      </Panel>
    );
  }

  return (
    <Panel title={t('ui.props.title')} testId="schematic-properties">
      <p className="nl-hint">{t(`ui.kind.${item.kind}`)}</p>
      <p className="nl-hint">{t('ui.props.deleteHint')}</p>
    </Panel>
  );
}
