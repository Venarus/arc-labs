import { LocateFixed, Power, RotateCcw, Search } from 'lucide-react';
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { readLibraryExtension, readSimulationExtension } from '@notreda/components';
import type { ComponentInstance, LocalizedText, ParameterDefinition, ParameterValue, Project } from '@notreda/shared';
import { session, setSelection } from '../../../renderer/app/services';
import { Button, CommitField, EmptyState, IconButton, Select, Switch } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import { PRESSED } from '../operable';
import { takesOverLive } from '../runPlan';
import { drivenByWorld } from '../../world/world';
import { definitionOf, parseValue, useProject, useTexts, type Texts } from './environment';
import { sliderScale } from './sliderScale';

/**
 * The Controls panel: everything of the circuit that can be operated while it runs - buttons, knobs and
 * the surroundings of the sensors. Nothing is listed by hand: a parameter of a part belongs here when it
 * moves the part in the 3D view, when it is the surroundings of a sensor, or when its simulation model
 * takes a new value over during a run. A new sensor therefore appears here by itself.
 */

interface ControlEntry {
  component: ComponentInstance;
  parameter: ParameterDefinition;
  value: ParameterValue;
}

interface ControlGroup {
  component: ComponentInstance;
  name: LocalizedText;
  entries: ControlEntry[];
}

/** The name in the language of the application; a part without an English name keeps its Turkish one. */
const nameIn = (name: LocalizedText, locale: 'tr' | 'en'): string => name[locale] ?? name.tr;

/** From this many parts on the panel offers a search field. */
const SEARCH_FROM = 7;

/** Units that are shown with an SI prefix (10 mm, 4,7 kΩ); the others stay as they are (25 °C, 400 ppm). */
const PREFIXED_UNITS = new Set(['V', 'A', 'Ω', 'F', 'H', 'Hz', 'W', 's', 'm', 'Pa', 'lx']);

export function controlGroups(project: Project): ControlGroup[] {
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    const simulation = definition ? readSimulationExtension(definition) : null;
    if (!definition || simulation?.kind !== 'model') return [];
    const chosen = new Set([...(readLibraryExtension(definition)?.movableParts ?? []).map((part) => part.parameter), ...Object.keys(simulation.environment ?? {})]);
    const entries = definition.parameters.flatMap((parameter) => {
      const target = simulation.parameterMap[parameter.id];
      if (!chosen.has(parameter.id) && (target === undefined || !takesOverLive(simulation.modelId, target))) return [];
      return [{ component, parameter, value: component.parameters[parameter.id] ?? parameter.default }];
    });
    return entries.length > 0 ? [{ component, name: definition.name, entries }] : [];
  });
}

function setParameter(entry: ControlEntry, value: ParameterValue, coalesce: boolean): void {
  try {
    session.dispatch(
      { type: 'component/set-parameter', componentId: entry.component.id, parameterId: entry.parameter.id, value },
      coalesce ? { coalesceKey: `simulation-control:${entry.component.id}:${entry.parameter.id}` } : {},
    );
  } catch {
    // An out-of-range value is refused by the project; the control keeps showing the stored value.
  }
}

function quantityText(value: number, unit: string, { format, locale }: Texts): string {
  if (PREFIXED_UNITS.has(unit)) return format(value, unit, 4);
  const digits = new Intl.NumberFormat(locale, { maximumSignificantDigits: 5 }).format(value);
  return unit ? `${digits} ${unit}` : digits;
}

/** A key that is down only while the pointer (or the space bar) holds it. */
function HoldButton({ entry, label }: { entry: ControlEntry; label: string }) {
  const { s } = useTexts();
  const down = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setParameter(entry, true, true);
  };
  const up = (): void => setParameter(entry, false, true);
  return (
    <Button
      variant="secondary"
      className={`nl-sim-hold${entry.value === true ? ' is-down' : ''}`}
      icon={<Power {...ICON} />}
      aria-label={`${label}: ${s('holdKey')}`}
      data-testid={`sim-hold-${entry.component.reference}-${entry.parameter.id}`}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(event) => {
        if (event.key === ' ' && !event.repeat) setParameter(entry, true, true);
      }}
      onKeyUp={(event) => {
        if (event.key === ' ') up();
      }}
    >
      {s('holdKey')}
    </Button>
  );
}

function ControlRow({ entry }: { entry: ControlEntry }) {
  const texts = useTexts();
  const { component, parameter, value } = entry;
  const title = nameIn(parameter.name, texts.locale);
  const label = `${component.reference} · ${title}`;
  const testId = `sim-control-${component.reference}-${parameter.id}`;
  const hint = parameter.description && nameIn(parameter.description, texts.locale);
  const row = { className: 'nl-sim-control', 'data-control': `${component.reference}.${parameter.id}` };

  if (drivenByWorld(session.getDocument(), definitionOf(component), parameter.id)) {
    const shown = typeof value === 'number' ? quantityText(value, parameter.unit ?? '', texts) : texts.s(value === true ? 'on' : 'off');
    return (
      <div {...row} data-driven="world">
        <span className="nl-sim-control__title">
          <span data-tip={hint}>{title}</span>
          <b data-testid={`${testId}-value`}>{shown}</b>
        </span>
        <p className="nl-sim-note">{texts.s('setByWorld')}</p>
      </div>
    );
  }
  if (parameter.kind === 'boolean') {
    return (
      <div {...row}>
        <Switch checked={value === true} label={title} onChange={(checked) => setParameter(entry, checked, false)} testId={testId} />
        {PRESSED.test(parameter.id) && <HoldButton entry={entry} label={label} />}
      </div>
    );
  }
  if (parameter.kind === 'enum') {
    const options = parameter.options ?? [];
    return (
      <div {...row}>
        <span className="nl-sim-control__title" data-tip={hint}>
          {title}
        </span>
        <Select
          value={String(value)}
          ariaLabel={label}
          testId={testId}
          options={options.map((option) => ({ value: String(option.value), label: option.label?.[texts.locale] ?? String(option.value) }))}
          onChange={(next) => {
            const option = options.find((candidate) => String(candidate.value) === next);
            if (option) setParameter(entry, option.value, false);
          }}
        />
      </div>
    );
  }
  if ((parameter.kind !== 'number' && parameter.kind !== 'integer') || typeof value !== 'number') return null;
  const { min, max } = parameter;
  const unit = parameter.unit ?? '';
  const bounded = min !== undefined && max !== undefined && max > min;
  const scale = bounded ? sliderScale(min, max) : null;
  return (
    <div {...row}>
      <span className="nl-sim-control__title">
        <span data-tip={hint}>{title}</span>
        <CommitField
          value={quantityText(value, unit, texts)}
          editValue={String(value)}
          ariaLabel={label}
          mono
          testId={`${testId}-value`}
          onCommit={(text) => {
            const parsed = parseValue(text);
            if (!Number.isFinite(parsed) || (min !== undefined && parsed < min) || (max !== undefined && parsed > max)) return false;
            setParameter(entry, parameter.kind === 'integer' ? Math.round(parsed) : parsed, false);
            return true;
          }}
        />
      </span>
      {bounded && scale && (
        <input
          type="range"
          aria-label={label}
          aria-valuetext={quantityText(value, unit, texts)}
          min={0}
          max={1}
          step={parameter.kind === 'integer' && max - min <= 1000 ? 1 / (max - min) : 0.001}
          value={scale.position(value)}
          data-testid={testId}
          onChange={(event) => {
            const next = scale.value(Number(event.target.value));
            setParameter(entry, parameter.kind === 'integer' ? Math.round(next) : next, true);
          }}
        />
      )}
    </div>
  );
}

function ControlCard({ group }: { group: ControlGroup }) {
  const { s, locale } = useTexts();
  const { component, entries } = group;
  const changed = entries.filter((entry) => entry.value !== entry.parameter.default);
  return (
    <section className="nl-sim-controlcard" aria-label={component.reference} data-component={component.reference}>
      <header>
        <strong>{component.reference}</strong>
        <span>{nameIn(group.name, locale)}</span>
        <IconButton label={s('controlsReset')} icon={<RotateCcw {...ICON} />} disabled={changed.length === 0} onClick={() => changed.forEach((entry) => setParameter(entry, entry.parameter.default, true))} />
        <IconButton label={s('showIn3d')} icon={<LocateFixed {...ICON} />} onClick={() => setSelection({ kind: 'component', id: component.id })} />
      </header>
      {entries.map((entry) => (
        <ControlRow key={entry.parameter.id} entry={entry} />
      ))}
    </section>
  );
}

export function ControlsPanel() {
  const { s, locale } = useTexts();
  const project = useProject();
  const groups = useMemo(() => (project ? controlGroups(project) : []), [project]);
  const [search, setSearch] = useState('');
  if (!project) return <EmptyState title={s('noProject')} />;
  if (groups.length === 0) return <EmptyState title={s('noControls')} text={s('controlsHint')} />;

  const wanted = search.trim().toLocaleLowerCase(locale);
  const matches = (group: ControlGroup): boolean =>
    [group.component.reference, nameIn(group.name, locale), ...group.entries.map((entry) => nameIn(entry.parameter.name, locale))].some((text) => text.toLocaleLowerCase(locale).includes(wanted));
  const shown = wanted ? groups.filter(matches) : groups;

  return (
    <div className="nl-sim-controls" data-testid="sim-controls">
      <div className="nl-sim-controls__head">
        <p className="nl-sim-note">{s('controlsHint')}</p>
        {groups.length >= SEARCH_FROM && (
          <div className="nl-input nl-sim-controls__search">
            <Search {...ICON} />
            <input type="search" value={search} placeholder={s('controlsSearch')} aria-label={s('controlsSearch')} data-testid="sim-controls-search" onChange={(event) => setSearch(event.target.value)} />
          </div>
        )}
      </div>
      <div className="nl-sim-controls__grid">
        {shown.map((group) => (
          <ControlCard key={group.component.id} group={group} />
        ))}
      </div>
    </div>
  );
}
