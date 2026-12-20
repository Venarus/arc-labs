import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { Engine3D } from '../../engine/Engine3D';
import { useEngineText, useEngineValue } from '../../integration/react';
import type { MessageKey } from '../../locales/I18n';
import type { ComponentInstance, PinReference, Project, Wire } from '../../shared/contract';
import { WIRE_COLOR_PALETTE } from '../../wires/wireStyle';
import type { PreviewText } from '../previewText';
import type { PreviewWorkspace } from '../previewWorkspace';

export interface InspectorProps {
  workspace: PreviewWorkspace;
  text: PreviewText;
  /** Marks that the manual visual test is in use (shown in the status bar). */
  onVisualTest(active: boolean): void;
}

const VISUAL_TEST_SOURCE = 'preview-manual-visual-test (not a simulation)';

function pinText(project: Project, pin: PinReference | null, looseLabel: string): string {
  if (!pin) {
    return looseLabel;
  }
  const component = project.components.find((entry) => entry.id === pin.componentId);
  return `${component?.name ?? pin.componentId} · ${pin.pinId}`;
}

function netNameOfPin(project: Project, pin: PinReference): string | null {
  const net = project.nets.find((entry) =>
    entry.pins.some((member) => member.componentId === pin.componentId && member.pinId === pin.pinId),
  );
  return net ? net.name : null;
}

/** Numeric editing of the transform of one component. */
function TransformEditor({ engine, component, text }: { engine: Engine3D; component: ComponentInstance; text: PreviewText }): ReactElement {
  const { position, rotation } = component.transform;
  const initial = {
    x: position.x.toFixed(2),
    y: position.y.toFixed(2),
    z: position.z.toFixed(2),
    rotation: rotation.y.toFixed(1),
  };
  const [draft, setDraft] = useState(initial);
  const signature = `${component.id}|${initial.x}|${initial.y}|${initial.z}|${initial.rotation}`;
  useEffect(() => {
    setDraft(initial);
    // The draft follows the authoritative transform whenever that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const apply = (): void => {
    const values = {
      x: Number(draft.x.replace(',', '.')),
      y: Number(draft.y.replace(',', '.')),
      z: Number(draft.z.replace(',', '.')),
      rotation: Number(draft.rotation.replace(',', '.')),
    };
    const applied = engine.transformComponent(component.id, {
      position: { x: values.x, y: values.y, z: values.z },
      rotation: { x: rotation.x, y: values.rotation, z: rotation.z },
    });
    if (!applied) {
      setDraft(initial);
    }
  };

  const field = (key: keyof typeof draft, label: string): ReactElement => (
    <label className="preview-number">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft[key]}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            apply();
          }
        }}
      />
    </label>
  );

  return (
    <div className="preview-section">
      <h3>{text('inspector.position')}</h3>
      <div className="preview-number-row">
        {field('x', 'X')}
        {field('y', 'Y')}
        {field('z', 'Z')}
      </div>
      <h3>{text('inspector.rotation')}</h3>
      <div className="preview-number-row">
        {field('rotation', 'Y')}
        <button type="button" className="preview-button" onClick={apply}>
          {text('inspector.apply')}
        </button>
      </div>
    </div>
  );
}

function ComponentInspector({ workspace, text, component, project, onVisualTest }: InspectorProps & { component: ComponentInstance; project: Project }): ReactElement {
  const { engine } = workspace;
  const t = useEngineText(engine);
  const locale = engine.i18n.locale;
  const definition = engine.registry.get(component.definitionId)?.definition;
  const [brightness, setBrightness] = useState(0);
  const [pressed, setPressed] = useState(false);
  const bindings = definition?.visualBindings ?? [];
  const hasBrightness = bindings.some((binding) => binding.channel === 'brightness');
  const hasClosed = bindings.some((binding) => binding.channel === 'closed');

  useEffect(() => {
    setBrightness(0);
    setPressed(false);
  }, [component.id]);

  const applyVisualTest = (nextBrightness: number, nextPressed: boolean): void => {
    setBrightness(nextBrightness);
    setPressed(nextPressed);
    engine.applySimulationState({
      source: VISUAL_TEST_SOURCE,
      componentStates: {
        [component.id]: {
          ...(hasBrightness ? { brightness: nextBrightness } : {}),
          ...(hasClosed ? { closed: nextPressed } : {}),
        },
      },
    });
    onVisualTest(true);
  };

  const shownPins = (definition?.pins ?? []).slice(0, 40);
  return (
    <>
      <div className="preview-section">
        <h3>{text('inspector.component')}</h3>
        <div className="preview-keyvalue">
          <span>{component.name}</span>
          <span>{definition ? (definition.names?.[locale] ?? definition.name) : component.definitionId}</span>
        </div>
        {definition?.description ? <p className="preview-panel__hint">{definition.description}</p> : null}
      </div>
      <TransformEditor engine={engine} component={component} text={text} />
      <div className="preview-section">
        <h3>{text('inspector.seated')}</h3>
        {component.contacts && component.contacts.length > 0 ? (
          <ul className="preview-list">
            {component.contacts.map((contact) => (
              <li key={contact.pinId}>
                <span>{contact.pinId}</span>
                <span>{pinText(project, contact.target, '')}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="preview-panel__hint">{text('inspector.notSeated')}</p>
        )}
      </div>
      {definition?.configurableLinks && definition.configurableLinks.length > 0 ? (
        <div className="preview-section">
          <h3>{text('inspector.links')}</h3>
          <ul className="preview-list">
            {definition.configurableLinks.map((link) => {
              const enabled = component.links?.[link.id] ?? link.defaultEnabled;
              return (
                <li key={link.id}>
                  <span>{link.name}</span>
                  <button
                    type="button"
                    className="preview-button"
                    aria-pressed={enabled}
                    onClick={() => engine.setComponentLink(component.id, link.id, !enabled)}
                  >
                    {text(enabled ? 'inspector.linkOn' : 'inspector.linkOff')}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {shownPins.length > 0 && shownPins.length === definition?.pins.length ? (
        <div className="preview-section">
          <h3>{text('inspector.pins')}</h3>
          <ul className="preview-list">
            {shownPins.map((pin) => {
              const net = netNameOfPin(project, { componentId: component.id, pinId: pin.id });
              return (
                <li key={pin.id}>
                  <span title={pin.name}>
                    {pin.label ?? pin.id} · {pin.name}
                  </span>
                  <span className={net ? 'preview-net' : 'preview-muted'}>{net ?? text('inspector.pinNoNet')}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {hasBrightness || hasClosed ? (
        <details className="preview-section preview-visual-test">
          <summary>{text('inspector.visualTest')}</summary>
          <p className="preview-panel__hint">{text('inspector.visualTest.note')}</p>
          {hasBrightness ? (
            <label className="preview-slider">
              <span>
                {text('inspector.visualTest.brightness')}: {Math.round(brightness * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={brightness}
                onChange={(event) => applyVisualTest(Number(event.target.value), pressed)}
              />
            </label>
          ) : null}
          {hasClosed ? (
            <label className="preview-check">
              <input type="checkbox" checked={pressed} onChange={(event) => applyVisualTest(brightness, event.target.checked)} />
              <span>{text('inspector.visualTest.pressed')}</span>
            </label>
          ) : null}
          <button
            type="button"
            className="preview-button"
            onClick={() => {
              engine.clearSimulationState();
              setBrightness(0);
              setPressed(false);
              onVisualTest(false);
            }}
          >
            {text('inspector.visualTest.clear')}
          </button>
        </details>
      ) : null}
      <div className="preview-section preview-actions">
        <button type="button" className="preview-button" onClick={() => engine.focusSelection()}>
          {t('camera.focusSelection')}
        </button>
        <button type="button" className="preview-button" onClick={() => engine.duplicateSelection()}>
          {t('command.duplicate')}
        </button>
        <button type="button" className="preview-button preview-button--danger" onClick={() => engine.deleteSelection()}>
          {t('command.delete')}
        </button>
      </div>
    </>
  );
}

function WireInspector({ workspace, text, wire, project }: { workspace: PreviewWorkspace; text: PreviewText; wire: Wire; project: Project }): ReactElement {
  const { engine } = workspace;
  const t = useEngineText(engine);
  const net = wire.netId ? project.nets.find((entry) => entry.id === wire.netId) : undefined;
  const activePoint = useEngineValue(engine, ['selectionChange', 'projectChange', 'operationChange'], (current) =>
    current.interaction.getActiveRoutePoint(),
  );
  const loose = t('wire.looseEnd');

  return (
    <>
      <div className="preview-section">
        <h3>{text('inspector.wire')}</h3>
        <ul className="preview-list">
          <li>
            <span>{text('inspector.wireStart')}</span>
            <span>{pinText(project, wire.start.pin, loose)}</span>
          </li>
          <li>
            <span>{text('inspector.wireEnd')}</span>
            <span>{pinText(project, wire.end.pin, loose)}</span>
          </li>
          <li>
            <span>{text('inspector.wireNet')}</span>
            <span className={net ? 'preview-net' : 'preview-muted'}>{net ? net.name : text('inspector.pinNoNet')}</span>
          </li>
        </ul>
      </div>
      <div className="preview-section">
        <h3>{t('wire.color')}</h3>
        <div className="preview-swatches" role="group" aria-label={t('wire.color')}>
          {WIRE_COLOR_PALETTE.map((option) => (
            <button
              key={option.id}
              type="button"
              className="preview-swatch"
              style={{ backgroundColor: option.color }}
              aria-pressed={wire.color.toLowerCase() === option.color}
              aria-label={t(`wireColor.${option.id}` as MessageKey)}
              title={t(`wireColor.${option.id}` as MessageKey)}
              onClick={() => engine.setWireColor(option.color)}
            />
          ))}
        </div>
      </div>
      <div className="preview-section">
        <label className="preview-slider">
          <span>
            {t('wire.curvature')}: {wire.route.curvature.toFixed(2)}
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={wire.route.curvature}
            onChange={(event) => engine.setWireCurvature(wire.id, Number(event.target.value))}
          />
        </label>
      </div>
      <div className="preview-section">
        <h3>{t('wire.routePoints')}</h3>
        {wire.route.points.length === 0 ? (
          <p className="preview-panel__hint">{text('inspector.noRoutePoints')}</p>
        ) : (
          <ul className="preview-list">
            {wire.route.points.map((point, index) => (
              <li key={`${index}-${point.x}-${point.y}-${point.z}`} className={activePoint === index ? 'preview-list__active' : undefined}>
                <span>
                  {index + 1}. {point.x.toFixed(1)} / {point.y.toFixed(1)} / {point.z.toFixed(1)}
                </span>
                <button
                  type="button"
                  className="preview-button"
                  title={text('inspector.removePoint')}
                  aria-label={text('inspector.removePoint')}
                  onClick={() => engine.interaction.removeRoutePoint(wire.id, index)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="preview-section preview-actions">
        <button type="button" className="preview-button" disabled={!wire.start.pin} onClick={() => engine.disconnectWireEnd(wire.id, 'start')}>
          {t('wire.disconnectStart')}
        </button>
        <button type="button" className="preview-button" disabled={!wire.end.pin} onClick={() => engine.disconnectWireEnd(wire.id, 'end')}>
          {t('wire.disconnectEnd')}
        </button>
        <button type="button" className="preview-button preview-button--danger" onClick={() => engine.deleteSelection()}>
          {t('command.delete')}
        </button>
      </div>
    </>
  );
}

function ProjectInspector({ workspace, text, project }: { workspace: PreviewWorkspace; text: PreviewText; project: Project }): ReactElement {
  const { engine } = workspace;
  const settings = useEngineValue(engine, ['settingsChange', 'projectLoad'], (current) => current.getSettings());
  const [highlighted, setHighlighted] = useState<string | null>(null);

  useEffect(() => () => engine.highlightNet(null), [engine]);

  return (
    <>
      <div className="preview-section">
        <h3>{text('inspector.project')}</h3>
        <ul className="preview-list">
          <li>
            <span>{text('inspector.components')}</span>
            <span>{project.components.length}</span>
          </li>
          <li>
            <span>{text('inspector.wires')}</span>
            <span>{project.wires.length}</span>
          </li>
          <li>
            <span>{text('inspector.nets')}</span>
            <span>{project.nets.length}</span>
          </li>
        </ul>
      </div>
      <div className="preview-section">
        <h3>{text('inspector.snapping')}</h3>
        <label className="preview-check">
          <input type="checkbox" checked={settings.pinSnap} onChange={(event) => engine.updateSettings({ pinSnap: event.target.checked })} />
          <span>{text('inspector.pinSnap')}</span>
        </label>
        <label className="preview-check">
          <input type="checkbox" checked={settings.gridSnap} onChange={(event) => engine.updateSettings({ gridSnap: event.target.checked })} />
          <span>{text('inspector.gridSnap')}</span>
        </label>
        <label className="preview-field preview-field--row">
          <span>{text('inspector.gridSize')}</span>
          <select value={settings.gridSize} onChange={(event) => engine.updateSettings({ gridSize: Number(event.target.value) })}>
            {[0.5, 1, 1.27, 2.54, 5.08].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="preview-section">
        <h3>{text('inspector.nets')}</h3>
        {project.nets.length === 0 ? (
          <p className="preview-panel__hint">{text('inspector.noNets')}</p>
        ) : (
          <ul className="preview-list preview-list--nets">
            {project.nets.map((net) => (
              <li key={net.id}>
                <button
                  type="button"
                  className="preview-button preview-net-button"
                  aria-pressed={highlighted === net.id}
                  title={net.pins.map((pin) => pinText(project, pin, '')).join(', ')}
                  onClick={() => {
                    const next = highlighted === net.id ? null : net.id;
                    setHighlighted(next);
                    engine.highlightNet(next);
                  }}
                >
                  <span className="preview-net">{net.name}</span>
                  <span className="preview-muted">{text('inspector.netPins', { count: net.pins.length })}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** Properties of the current selection; with nothing selected: project summary and nets. */
export function Inspector(props: InspectorProps): ReactElement {
  const { workspace, text } = props;
  const { engine } = workspace;
  const state = useEngineValue(engine, ['projectChange', 'selectionChange', 'projectLoad'], (current) => ({
    project: current.getProject(),
    selection: current.getSelection(),
  }));
  const { project, selection } = state;
  const component =
    selection.components.length === 1 && selection.wires.length === 0
      ? project.components.find((entry) => entry.id === selection.components[0])
      : undefined;
  const wire =
    selection.wires.length === 1 && selection.components.length === 0
      ? project.wires.find((entry) => entry.id === selection.wires[0])
      : undefined;
  const count = selection.components.length + selection.wires.length;

  let content: ReactElement;
  if (component) {
    content = <ComponentInspector {...props} component={component} project={project} />;
  } else if (wire) {
    content = <WireInspector workspace={workspace} text={text} wire={wire} project={project} />;
  } else if (count > 1) {
    content = (
      <div className="preview-section">
        <p>{text('inspector.multi', { components: selection.components.length, wires: selection.wires.length })}</p>
        <div className="preview-actions">
          <button type="button" className="preview-button" onClick={() => engine.focusSelection()}>
            {engine.i18n.t('camera.focusSelection')}
          </button>
          <button type="button" className="preview-button preview-button--danger" onClick={() => engine.deleteSelection()}>
            {engine.i18n.t('command.delete')}
          </button>
        </div>
      </div>
    );
  } else {
    content = <ProjectInspector workspace={workspace} text={text} project={project} />;
  }

  return (
    <aside className="preview-panel preview-inspector" aria-label={text('inspector.title')}>
      <h2 className="preview-panel__title">{text('inspector.title')}</h2>
      {content}
    </aside>
  );
}
