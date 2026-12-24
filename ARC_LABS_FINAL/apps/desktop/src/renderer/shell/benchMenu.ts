/**
 * The menu a right click on the bench opens: what can be done with the part, the wire, the thing or the empty
 * place under the pointer. The actions are those of the toolbar and the menus.
 */
import type { ViewMenuRequest } from '@notreda/core/src/integration/moduleApis';
import { operablePart } from '../../integration/simulation/operable';
import { programmablePart } from '../../integration/simulation/programmable';
import { actions, dispatchSafely } from '../app/actions';
import { contextMenuEntries, type ContextMenuEntry } from '../app/commands';
import { openDialog, resolveDefinition, session, setSelection, setWorkspace } from '../app/services';
import { settingsStore, simulationStore, uiStore } from '../app/stores';
import { openTool } from '../tools/registry';
import { sayIn } from '../tools/say';
import { removeProp } from '../tools/world/worldLive';
import { openContextMenu } from '../ui/ContextMenu';
import { WIRE_COLORS } from '../ui/wireColors';

const TEXT = {
  bench: ['Tezgâh', 'Bench'],
  wire: ['Kablo', 'Wire'],
  thing: ['Nesne', 'Thing'],
  connect: ['Kablo çek', 'Draw a wire'],
  press: ['Bas ve bırak', 'Press and let go'],
  toggle: ['Konumunu değiştir', 'Switch over'],
  code: ['Kodunu aç', 'Open its code'],
  blocks: ['Bloklarla kodla', 'Code with blocks'],
  color: ['Rengi: {name}', 'Colour: {name}'],
  black: ['siyah', 'black'],
  red: ['kırmızı', 'red'],
  blue: ['mavi', 'blue'],
  green: ['yeşil', 'green'],
  yellow: ['sarı', 'yellow'],
  add: ['Parça ekle…', 'Add a part…'],
  circuits: ['Hazır devre aç…', 'Open a ready circuit…'],
  all: ['Tümünü seç', 'Select everything'],
  fit: ['Hepsini göster', 'Show everything'],
  gridOff: ['Izgarayı gizle', 'Hide the grid'],
  gridOn: ['Izgarayı göster', 'Show the grid'],
  run: ['Çalıştır', 'Run'],
  stop: ['Durdur', 'Stop'],
  advisor: ['Devremde ne yanlış?', 'What is wrong with my circuit?'],
  remove: ['Kaldır', 'Remove'],
} as const;

const RECOLOURS = ['black', 'red', 'blue', 'green', 'yellow'] as const;
/** How long a button that is pressed from the menu stays down. */
const PRESS_MS = 400;

function componentEntries(componentId: string, say: ReturnType<typeof sayIn<typeof TEXT>>): ContextMenuEntry[] {
  const component = session.getDocument()?.components.find((entry) => entry.id === componentId);
  if (!component) return [];
  const definition = resolveDefinition(component.definitionId);
  const own: ContextMenuEntry[] = [];
  const operated = operablePart(component, definition);
  if (operated) {
    const set = (value: boolean): void => void dispatchSafely(() => session.dispatch({ type: 'component/set-parameter', componentId, parameterId: operated.parameterId, value }, { coalesceKey: `bench-menu:${componentId}` }));
    own.push(
      operated.mode === 'hold'
        ? {
            id: 'press',
            label: say('press'),
            run: () => {
              set(true);
              window.setTimeout(() => set(false), PRESS_MS);
            },
          }
        : { id: 'toggle', label: say('toggle'), run: () => set(!operated.active) },
    );
  }
  if (programmablePart(definition)) {
    own.push({
      id: 'code',
      label: say('code'),
      run: () => {
        setSelection({ kind: 'component', id: componentId });
        uiStore.setState({ simulationPanel: 'mcu' });
        setWorkspace('simulation');
      },
    });
    if (programmablePart(definition)?.kind === 'board') own.push({ id: 'blocks', label: say('blocks'), run: () => openTool('blocks') });
  }
  own.push({ id: 'wire', label: say('connect'), run: () => uiStore.setState({ tool: 'wire' }) });
  // "Select" is no action here: the click has selected the part.
  return [...own, ...contextMenuEntries({ kind: 'component', id: componentId }).filter((entry) => entry.id !== 'select')];
}

function wireEntries(wireId: string, say: ReturnType<typeof sayIn<typeof TEXT>>): ContextMenuEntry[] {
  const wire = session.getDocument()?.wires.find((entry) => entry.id === wireId);
  if (!wire) return [];
  const colours = WIRE_COLORS.filter((entry) => (RECOLOURS as readonly string[]).includes(entry.id) && entry.color !== wire.color?.toLowerCase());
  return [
    ...colours.map((entry) => ({
      id: `color-${entry.id}`,
      label: say('color', { name: say(entry.id as (typeof RECOLOURS)[number]) }),
      swatch: entry.color,
      run: () => void dispatchSafely(() => session.dispatch({ type: 'wire/update', wireId, patch: { color: entry.color.toUpperCase() } })),
    })),
    ...contextMenuEntries({ kind: 'wire', id: wireId }).filter((entry) => entry.id !== 'select'),
  ];
}

function benchEntries(say: ReturnType<typeof sayIn<typeof TEXT>>): ContextMenuEntry[] {
  const document = session.getDocument();
  const filled = (document?.components.length ?? 0) > 0;
  const running = simulationStore.getState().status === 'running';
  return [
    ...(filled ? [running ? { id: 'stop', label: say('stop'), run: actions.stopSimulation } : { id: 'run', label: say('run'), run: actions.startSimulation }] : []),
    { id: 'wire', label: say('connect'), run: () => uiStore.setState({ tool: 'wire' }) },
    { id: 'add', label: say('add'), run: actions.focusSearch },
    { id: 'circuits', label: say('circuits'), run: () => openDialog({ kind: 'circuits' }) },
    ...(filled
      ? [
          { id: 'advisor', label: say('advisor'), run: () => openTool('advisor') },
          { id: 'select-all', label: say('all'), run: actions.selectAll },
          { id: 'fit', label: say('fit'), run: actions.zoomToFit },
        ]
      : []),
    { id: 'grid', label: say(uiStore.getState().gridVisible ? 'gridOff' : 'gridOn'), run: actions.toggleGrid },
  ];
}

export function openBenchMenu(request: ViewMenuRequest, origin: { left: number; top: number }): void {
  const say = sayIn(TEXT, settingsStore.getState().settings.language === 'en' ? 'en' : 'tr');
  const [x, y] = [origin.left + request.x, origin.top + request.y];
  const { target } = request;
  if (target?.kind === 'component') {
    const reference = session.getDocument()?.components.find((entry) => entry.id === target.componentId)?.reference ?? '';
    openContextMenu(x, y, reference, componentEntries(target.componentId, say));
  } else if (target?.kind === 'wire') openContextMenu(x, y, say('wire'), wireEntries(target.wireId, say));
  else if (target?.kind === 'prop') openContextMenu(x, y, say('thing'), [{ id: 'remove-prop', label: say('remove'), run: () => removeProp(target.propId) }]);
  else openContextMenu(x, y, say('bench'), benchEntries(say));
}
