import { ChevronDown, ChevronRight, Copy, RotateCw, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import { buildConnectivityIndex, describeComponentConnections, pinKey, referencedPinIds } from '@notreda/core/src/core/project/connectivity';
import { localize } from '@notreda/core/src/core/project/definitions';
import { formatNumber, formatSI, formatSIEditable, parseNumber, parseSI } from '@notreda/core/src/core/units/si';
import {
  NET_CLASSES,
  WIRE_KINDS,
  type ComponentInstance,
  type Net,
  type ParameterDefinition,
  type ParameterValue,
  type PinReference,
  type Project,
  type Vec3,
  type Wire,
} from '@notreda/shared';
import { actions, deleteSelection, dispatchSafely } from '../app/actions';
import { useSession, useStore, useT, type Translation } from '../app/hooks';
import { dispatchEdit, resolveDefinition, setSelection, togglePanel } from '../app/services';
import { fileStore, libraryStore, uiStore } from '../app/stores';
import { Button, CommitField, EmptyState, Field, IconButton, Section, Select } from '../ui/controls';
import { ICON, ICON_SMALL } from '../ui/icons';
import { WireColorPalette } from '../ui/WireColorPalette';
import { AUTOMATIC_WIRE_COLOR } from '../ui/wireColors';

const apply = (command: ProjectCommand): boolean => dispatchSafely(() => dispatchEdit(command));

function Value({ children, mono, testId }: { children: ReactNode; mono?: boolean; testId?: string }) {
  return (
    <span className={`nl-value${mono ? ' nl-value--mono' : ''}`} data-testid={testId}>
      {children}
    </span>
  );
}

function formatDate(iso: string | undefined, locale: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/* ------------------------------------------------------------------ */

function ProjectProperties({ document, tr }: { document: Project; tr: Translation }) {
  const { t, locale } = tr;
  const filePath = useStore(fileStore, (state) => state.filePath);
  return (
    <>
      <Section title={t('properties.project')}>
        <Field label={t('properties.name')}>
          <CommitField value={document.name} ariaLabel={t('properties.name')} testId="prop-project-name" onCommit={(text) => apply({ type: 'project/rename', name: text })} />
        </Field>
        <Field label={t('properties.description')}>
          <CommitField
            value={document.metadata?.description ?? ''}
            ariaLabel={t('properties.description')}
            onCommit={(text) => apply({ type: 'project/set-description', description: text })}
          />
        </Field>
        <Field label={t('properties.file')}>
          <Value testId="prop-project-file">{filePath ?? t('properties.notSavedYet')}</Value>
        </Field>
        <Field label={t('properties.created')}>
          <Value>{formatDate(document.metadata?.createdAt, locale)}</Value>
        </Field>
        <Field label={t('properties.modified')}>
          <Value>{formatDate(document.metadata?.modifiedAt, locale)}</Value>
        </Field>
      </Section>
      <Section title={t('properties.general')}>
        <Field label={t('properties.componentCount')}>
          <Value mono testId="prop-count-components">
            {document.components.length}
          </Value>
        </Field>
        <Field label={t('properties.netCount')}>
          <Value mono>{document.nets.length}</Value>
        </Field>
        <Field label={t('properties.wireCount')}>
          <Value mono>{document.wires.length}</Value>
        </Field>
        <Field label={t('properties.gridSize')}>
          <CommitField
            mono
            value={formatNumber(document.settings.grid.size, locale)}
            suffix="mm"
            ariaLabel={t('properties.gridSize')}
            testId="prop-grid-size"
            onCommit={(text) => {
              const size = parseNumber(text);
              return size !== null && apply({ type: 'project/update-settings', grid: { size } });
            }}
          />
        </Field>
        <Field label={t('properties.schemaVersion')}>
          <Value mono>{document.schemaVersion}</Value>
        </Field>
        <Field label={t('properties.id')}>
          <Value mono>{document.id}</Value>
        </Field>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */

function ParameterEditor({ component, parameter, tr }: { component: ComponentInstance; parameter: ParameterDefinition; tr: Translation }) {
  const { t, language, locale } = tr;
  const label = localize(parameter.name, language);
  const value: ParameterValue = component.parameters[parameter.id] ?? parameter.default;
  const set = (next: ParameterValue): boolean =>
    apply({ type: 'component/set-parameter', componentId: component.id, parameterId: parameter.id, value: next });
  const testId = `prop-param-${parameter.id}`;

  if (parameter.kind === 'number' || parameter.kind === 'integer') {
    const numeric = typeof value === 'number' ? value : Number(value);
    const unit = parameter.unit ?? '';
    return (
      <Field label={label}>
        <CommitField
          mono
          value={formatSI(numeric, unit, { locale })}
          editValue={formatSIEditable(numeric, unit, locale)}
          ariaLabel={label}
          testId={testId}
          onCommit={(text) => {
            const parsed = parseSI(text, unit);
            if (parsed === null) return false;
            return set(parameter.kind === 'integer' ? Math.round(parsed) : parsed);
          }}
        />
      </Field>
    );
  }
  if (parameter.kind === 'enum') {
    const options = (parameter.options ?? []).map((option) => ({ value: option.value, label: localize(option.label, language) }));
    // A choice of colours (a jumper wire, an LED) is offered as colours, each with its name.
    if (options.length > 0 && options.every((option) => /^#[0-9a-fA-F]{6}$/.test(option.value))) {
      return (
        <Field label={label}>
          <div className="nl-wirepalette" role="radiogroup" aria-label={label} data-testid={testId} data-value={String(value)}>
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={String(value).toLowerCase() === option.value.toLowerCase()}
                aria-label={option.label}
                data-tip={option.label}
                className="nl-wirepalette__swatch"
                style={{ background: option.value }}
                data-testid={`${testId}-${option.value.slice(1).toLowerCase()}`}
                onClick={() => void set(option.value)}
              />
            ))}
          </div>
        </Field>
      );
    }
    return (
      <Field label={label}>
        <Select value={String(value)} options={options} ariaLabel={label} testId={testId} onChange={(next) => void set(next)} />
      </Field>
    );
  }
  if (parameter.kind === 'boolean') {
    return (
      <Field label={label}>
        <Select
          value={value === true ? 'true' : 'false'}
          options={[
            { value: 'true', label: t('common.yes') },
            { value: 'false', label: t('common.no') },
          ]}
          ariaLabel={label}
          testId={testId}
          onChange={(next) => void set(next === 'true')}
        />
      </Field>
    );
  }
  return (
    <Field label={label}>
      <CommitField value={String(value)} ariaLabel={label} testId={testId} onCommit={(text) => set(text)} />
    </Field>
  );
}

function VectorEditor({ vector, unit, label, locale, testId, onChange }: { vector: Vec3; unit: string; label: string; locale: string; testId: string; onChange: (next: Vec3) => boolean }) {
  return (
    <div className="nl-vector">
      {(['x', 'y', 'z'] as const).map((axis) => (
        <label key={axis} className="nl-vector__axis" data-axis={axis}>
          <span>{axis.toUpperCase()}</span>
          <CommitField
            mono
            value={formatNumber(vector[axis], locale)}
            suffix={unit}
            ariaLabel={`${label} ${axis.toUpperCase()}`}
            testId={`${testId}-${axis}`}
            onCommit={(text) => {
              const parsed = parseNumber(text);
              return parsed !== null && onChange({ ...vector, [axis]: parsed });
            }}
          />
        </label>
      ))}
    </div>
  );
}

/** The part of the floating card that is folded until it is asked for; it stays as it was for the next selection. */
function Details({ children }: { children: ReactNode }) {
  const { t } = useT();
  const open = useStore(uiStore, (state) => state.inspectorDetails);
  return (
    <div className="nl-inspector__details">
      <button type="button" className="nl-inspector__more" aria-expanded={open} data-testid="prop-details" onClick={() => uiStore.setState({ inspectorDetails: !open })}>
        {open ? <ChevronDown {...ICON_SMALL} /> : <ChevronRight {...ICON_SMALL} />}
        {t('properties.details')}
      </button>
      {open && children}
    </div>
  );
}

function ComponentProperties({ document, component, tr, floating }: { document: Project; component: ComponentInstance; tr: Translation; floating: boolean }) {
  const { t, tx, language, locale } = tr;
  const definition = resolveDefinition(component.definitionId);
  const references = new Map(document.components.map((entry) => [entry.id, entry.reference]));
  const pinName = (pinId: string): string => definition?.pins.find((pin) => pin.id === pinId)?.name ?? pinId;
  const peerLabel = (pin: PinReference): string => `${references.get(pin.componentId) ?? '?'}.${pin.pinId}`;

  const allPinIds = definition ? definition.pins.map((pin) => pin.id) : referencedPinIds(document, component.id);
  const connections = describeComponentConnections(document, component.id, allPinIds, resolveDefinition);
  const connectedOnly = allPinIds.length > 48;
  const pinRows = connectedOnly ? connections.filter((entry) => entry.net) : connections;
  const wired = connections.filter((entry) => entry.wires.length > 0);
  const setTransform = (patch: Partial<ComponentInstance['transform']>): boolean =>
    apply({ type: 'component/set-transform', componentId: component.id, transform: { ...component.transform, ...patch } });

  const general = (
      <Section title={t('properties.general')}>
        <Field label={t('properties.reference')}>
          <CommitField
            mono
            value={component.reference}
            ariaLabel={t('properties.reference')}
            testId="prop-reference"
            onCommit={(text) => apply({ type: 'component/update', componentId: component.id, patch: { reference: text } })}
          />
        </Field>
        <Field label={t('properties.label')}>
          <CommitField
            value={component.label ?? ''}
            ariaLabel={t('properties.label')}
            testId="prop-label"
            onCommit={(text) => apply({ type: 'component/update', componentId: component.id, patch: { label: text } })}
          />
        </Field>
        <Field label={t('properties.type')}>
          <Value testId="prop-type">{definition ? localize(definition.name, language) : '—'}</Value>
        </Field>
        {definition && (
          <Field label={t('properties.category')}>
            <Value>{tx(`categories.${definition.category}`)}</Value>
          </Field>
        )}
        <Field label={t('properties.definitionId')}>
          <Value mono>{component.definitionId}</Value>
        </Field>
      </Section>
  );
  const parameters = (
      <Section title={t(floating ? 'properties.values' : 'properties.parameters')}>
        {definition ? (
          definition.parameters.length > 0 ? (
            definition.parameters.map((parameter) => <ParameterEditor key={parameter.id} component={component} parameter={parameter} tr={tr} />)
          ) : (
            <p className="nl-section__note">{t('properties.noParameters')}</p>
          )
        ) : (
          <>
            <p className="nl-notice nl-notice--inline" data-testid="prop-unresolved">
              {t('properties.unresolvedDefinition')}
            </p>
            {Object.entries(component.parameters).map(([key, value]) => (
              <Field key={key} label={key}>
                <Value mono>{String(value)}</Value>
              </Field>
            ))}
          </>
        )}
      </Section>
  );
  const placementAndPins = (
    <>
      <Section title={t('properties.position')}>
        <VectorEditor vector={component.transform.position} unit="mm" label={t('properties.position')} locale={locale} testId="prop-position" onChange={(position) => setTransform({ position })} />
      </Section>
      <Section title={t('properties.rotation')}>
        <VectorEditor vector={component.transform.rotation} unit="°" label={t('properties.rotation')} locale={locale} testId="prop-rotation" onChange={(rotation) => setTransform({ rotation })} />
      </Section>

      <Section title={t('properties.pins')} count={allPinIds.length}>
        {connectedOnly && <p className="nl-section__note">{t('properties.connectedPinsOnly', { total: allPinIds.length })}</p>}
        {pinRows.length === 0 ? (
          <p className="nl-section__note">{t('properties.noPins')}</p>
        ) : (
          <table className="nl-table" data-testid="prop-pins">
            <thead>
              <tr>
                <th>{t('properties.pin')}</th>
                <th>{t('properties.pinType')}</th>
                <th>{t('properties.net')}</th>
              </tr>
            </thead>
            <tbody>
              {pinRows.map((entry) => {
                const pin = definition?.pins.find((candidate) => candidate.id === entry.pin.pinId);
                return (
                  <tr key={entry.pin.pinId}>
                    <td className="nl-table__mono">{pinName(entry.pin.pinId)}</td>
                    <td>{pin ? tx(`pinTypes.${pin.electricalType}`) : '—'}</td>
                    <td>
                      {entry.net ? (
                        <button type="button" className="nl-inlinelink" onClick={() => setSelection({ kind: 'net', id: entry.net!.id })}>
                          {entry.net.name}
                        </button>
                      ) : (
                        <span className="nl-muted">{t('properties.notConnected')}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={t('properties.connections')} count={wired.reduce((total, entry) => total + entry.wires.length, 0)}>
        {wired.length === 0 ? (
          <p className="nl-section__note">{t('properties.noConnections')}</p>
        ) : (
          <ul className="nl-connections" data-testid="prop-connections">
            {wired.flatMap((entry) =>
              entry.wires.map((wire, index) => (
                <li key={wire.id}>
                  <button type="button" className="nl-connections__row" onClick={() => setSelection({ kind: 'wire', id: wire.id })}>
                    <span className="nl-wireswatch" style={{ background: wire.color ?? 'var(--nl-fg-3)' }} />
                    <span className="nl-table__mono">
                      {pinName(entry.pin.pinId)} → {entry.peers[index] ? peerLabel(entry.peers[index]) : '?'}
                    </span>
                    <span className="nl-muted">{tx(`wireKinds.${wire.kind}`)}</span>
                  </button>
                </li>
              )),
            )}
          </ul>
        )}
      </Section>
    </>
  );

  if (floating) {
    // What is changed most comes first: the values of the part, then what can be done with it.
    return (
      <>
        {parameters}
        <div className="nl-inspector__actions">
          <Button variant="secondary" icon={<RotateCw {...ICON_SMALL} />} onClick={actions.rotateClockwise} data-testid="prop-rotate" tip={`${t('viewport.toolRotate')} (R)`}>
            {t('viewport.toolRotate')}
          </Button>
          <Button variant="secondary" icon={<Copy {...ICON_SMALL} />} onClick={actions.duplicateSelection} data-testid="prop-duplicate" tip={`${t('properties.duplicate')} (Ctrl+D)`}>
            {t('properties.duplicate')}
          </Button>
          <Button variant="danger" icon={<Trash2 {...ICON_SMALL} />} onClick={deleteSelection} data-testid="prop-delete" tip={`${t('common.delete')} (Del)`}>
            {t('common.delete')}
          </Button>
        </div>
        <Details>
          {general}
          {placementAndPins}
        </Details>
      </>
    );
  }
  return (
    <>
      {general}
      {parameters}
      {placementAndPins}
      <div className="nl-panel__actions">
        <Button variant="danger" icon={<Trash2 {...ICON_SMALL} />} onClick={deleteSelection} data-testid="prop-delete">
          {t('properties.deleteComponent')}
        </Button>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

function PinLink({ document, pin }: { document: Project; pin: PinReference }) {
  const component = buildConnectivityIndex(document).componentById.get(pin.componentId);
  const definition = component ? resolveDefinition(component.definitionId) : undefined;
  const name = definition?.pins.find((candidate) => candidate.id === pin.pinId)?.name ?? pin.pinId;
  return (
    <button type="button" className="nl-inlinelink nl-table__mono" onClick={() => setSelection({ kind: 'component', id: pin.componentId })}>
      {component?.reference ?? '?'} · {name}
    </button>
  );
}

function WireProperties({ document, wire, tr, floating }: { document: Project; wire: Wire; tr: Translation; floating: boolean }) {
  const { t, tx } = tr;
  const net = document.nets.find((candidate) => candidate.id === wire.netId);
  const palette = (
    // The standard jumper colours and a colour of one's own; the connection itself is not changed.
    <WireColorPalette
      value={wire.color ?? null}
      label={t('properties.color')}
      testId="prop-wire-palette"
      onChange={(color) => {
        apply({ type: 'wire/update', wireId: wire.id, patch: { color: color.toUpperCase() } });
        // The next wire is drawn in the colour that was chosen last, unless wires are coloured automatically.
        if (uiStore.getState().wireColor !== AUTOMATIC_WIRE_COLOR) uiStore.setState({ wireColor: color.toLowerCase() });
      }}
    />
  );
  const colorCode = (
    <span className="nl-colorfield">
      <span className="nl-wireswatch nl-wireswatch--large" style={{ background: wire.color ?? 'transparent' }} />
      <CommitField
        mono
        value={wire.color ?? ''}
        placeholder="#RRGGBB"
        ariaLabel={t('properties.color')}
        testId="prop-wire-color"
        onCommit={(text) => apply({ type: 'wire/update', wireId: wire.id, patch: { color: text.trim().toUpperCase() } })}
      />
    </span>
  );
  const kind = (
    <Field label={t('properties.wireKind')}>
      <Select
        value={wire.kind}
        options={WIRE_KINDS.map((entry) => ({ value: entry, label: tx(`wireKinds.${entry}`) }))}
        ariaLabel={t('properties.wireKind')}
        testId="prop-wire-kind"
        onChange={(value) => void apply({ type: 'wire/update', wireId: wire.id, patch: { kind: value } })}
      />
    </Field>
  );
  const identifier = (
    <Field label={t('properties.id')}>
      <Value mono>{wire.id}</Value>
    </Field>
  );
  const ends = (
    <>
      <Field label={t('properties.from')}>
        <PinLink document={document} pin={wire.from} />
      </Field>
      <Field label={t('properties.to')}>
        <PinLink document={document} pin={wire.to} />
      </Field>
    </>
  );
  const netField = (
    <Field label={t('properties.net')}>
      {net ? (
        <button type="button" className="nl-inlinelink" onClick={() => setSelection({ kind: 'net', id: net.id })}>
          {net.name}
        </button>
      ) : (
        <Value>—</Value>
      )}
    </Field>
  );
  const remove = (
    <div className="nl-panel__actions">
      <Button variant="danger" icon={<Trash2 {...ICON_SMALL} />} onClick={deleteSelection} data-testid="prop-delete">
        {t('properties.deleteWire')}
      </Button>
    </div>
  );

  if (floating) {
    return (
      <>
        <Section title={t('properties.color')}>{palette}</Section>
        <Section title={t('properties.endpoints')}>{ends}</Section>
        {remove}
        <Details>
          <Section title={t('properties.general')}>
            {kind}
            <Field label={t('properties.color')}>{colorCode}</Field>
            {netField}
            {identifier}
          </Section>
        </Details>
      </>
    );
  }
  return (
    <>
      <Section title={t('properties.general')}>
        {kind}
        <Field label={t('properties.color')}>
          <span className="nl-colorfield nl-colorfield--stacked">
            {palette}
            {colorCode}
          </span>
        </Field>
        {identifier}
      </Section>
      <Section title={t('properties.endpoints')}>
        {ends}
        {netField}
      </Section>
      {remove}
    </>
  );
}

function NetProperties({ document, net, tr }: { document: Project; net: Net; tr: Translation }) {
  const { t, tx } = tr;
  const wires = document.wires.filter((wire) => wire.netId === net.id);
  return (
    <>
      <Section title={t('properties.general')}>
        <Field label={t('properties.netName')}>
          <CommitField mono value={net.name} ariaLabel={t('properties.netName')} testId="prop-net-name" onCommit={(text) => apply({ type: 'net/update', netId: net.id, patch: { name: text } })} />
        </Field>
        <Field label={t('properties.netClass')}>
          <Select
            value={net.class}
            options={NET_CLASSES.map((netClass) => ({ value: netClass, label: tx(`netClasses.${netClass}`) }))}
            ariaLabel={t('properties.netClass')}
            testId="prop-net-class"
            onChange={(netClass) => void apply({ type: 'net/update', netId: net.id, patch: { class: netClass } })}
          />
        </Field>
        <Field label={t('properties.wires')}>
          <Value mono>{wires.length}</Value>
        </Field>
        <Field label={t('properties.id')}>
          <Value mono>{net.id}</Value>
        </Field>
      </Section>
      <Section title={t('properties.pins')} count={net.pins.length}>
        <ul className="nl-connections" data-testid="prop-net-pins">
          {net.pins.slice(0, 200).map((pin) => (
            <li key={pinKey(pin)}>
              <PinLink document={document} pin={pin} />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Context-sensitive properties: only what is relevant to the current selection is shown.
 * `floating` is the card of the simple view: the name of the part, its values, and the rest on request.
 */
export function PropertiesPanel({ floating = false }: { floating?: boolean }) {
  const tr = useT();
  const { t } = tr;
  const document = useSession((state) => state.document);
  const selection = useStore(uiStore, (state) => state.selection);
  // Definition names and pins depend on the library content.
  useStore(libraryStore, (state) => state.definitions);

  let title = t('properties.title');
  let heading = t('properties.project');
  let body: ReactNode;
  if (!document) {
    body = <EmptyState text={t('properties.noProject')} />;
  } else {
    const component = selection?.kind === 'component' ? document.components.find((entry) => entry.id === selection.id) : undefined;
    const wire = selection?.kind === 'wire' ? document.wires.find((entry) => entry.id === selection.id) : undefined;
    const net = selection?.kind === 'net' ? document.nets.find((entry) => entry.id === selection.id) : undefined;
    if (component) {
      const definition = resolveDefinition(component.definitionId);
      title = component.label || (definition ? localize(definition.name, tr.language) : component.reference);
      heading = floating ? component.reference : `${t('properties.selectionComponent')} · ${component.reference}`;
      body = <ComponentProperties key={component.id} document={document} component={component} tr={tr} floating={floating} />;
    } else if (wire) {
      title = t('properties.selectionWire');
      heading = floating ? '' : t('properties.selectionWire');
      body = <WireProperties key={wire.id} document={document} wire={wire} tr={tr} floating={floating} />;
    } else if (net) {
      title = t('properties.selectionNet');
      heading = floating ? net.name : `${t('properties.selectionNet')} · ${net.name}`;
      body = <NetProperties key={net.id} document={document} net={net} tr={tr} />;
    } else {
      body = <ProjectProperties document={document} tr={tr} />;
    }
  }

  return (
    <div className="nl-panel__content" data-testid="properties-panel" data-selection={selection?.kind ?? 'none'}>
      <header className="nl-panel__header">
        <h2 className={floating ? 'nl-inspector__title' : 'nl-panel__title'} title={floating ? title : undefined}>
          {floating ? title : t('properties.title')}
        </h2>
        <span className="nl-panel__subtitle" data-testid="properties-heading">
          {heading}
        </span>
        {floating ? (
          <IconButton label={t('common.close')} hint="Esc" icon={<X {...ICON} />} data-testid="right-collapse" onClick={() => setSelection(null)} />
        ) : (
          <IconButton label={t('common.collapse')} hint="Ctrl+Alt+B" icon={<ChevronRight {...ICON} />} data-testid="right-collapse" onClick={() => togglePanel('right')} />
        )}
      </header>
      <div className="nl-panel__scroll">{body}</div>
    </div>
  );
}
