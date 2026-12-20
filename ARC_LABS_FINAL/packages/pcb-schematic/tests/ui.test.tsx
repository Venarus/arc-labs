// @vitest-environment happy-dom
/**
 * React layer: mounting / unmounting, Turkish interface, editing through the
 * panels, resource cleanup and the localisation dictionaries.
 *
 * happy-dom has neither a 2D canvas nor WebGL. The 2D context is replaced by a
 * recording stand-in so the tests can see that the editors really draw; the
 * missing WebGL context exercises the documented fallback of the 3D viewer.
 * Pixel-level behaviour is covered by the Electron end-to-end run (scripts/run-e2e.mjs).
 */
import { fireEvent, within } from '@testing-library/dom';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act, createRef, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mountDesignCheck,
  mountManufacturingExport,
  mountPcb3DViewer,
  mountPcbEditor,
  mountSchematicEditor,
  type MountHandle,
} from '../src/integration/mount';
import { createPcbSchematicModule, type PcbSchematicModule } from '../src/integration/module';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { EN_MESSAGES } from '../src/locales/en';
import { availableLocales, createTranslator, missingKeys, registerLocale, translate } from '../src/locales';
import { TR_MESSAGES } from '../src/locales/tr';
import { createSequentialIdGenerator } from '../src/shared/ids';
import { CanvasStage, type CanvasStageHandle } from '../src/ui/CanvasStage';
import type { SaveTarget } from '../src/ui/panels/ExportPanel';
import type { StageController, StageDocumentView, StageViewShift } from '../src/ui/stage';
import type { CheckNavigation } from '../src/ui/workspaces/DesignCheckWorkspace';
import { EdaHost, type EdaWorkspaceId } from '../docs/integration/react-host';
import { updateComponent } from '../src/schematic/operations';
import { applyCommand } from '../src/shared/applyCommand';
import type { EditCommand } from '../src/shared/commands';
import { ModuleError } from '../src/shared/errors';
import type { Project } from '../src/shared/types';
import { ledCircuit, ROOT } from './helpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Recording {
  calls: Map<string, number>;
  texts: string[];
  /** Destination offsets of drawImage calls (device pixels). */
  blits: Array<{ x: number; y: number }>;
}

function recordingContext(canvas: HTMLCanvasElement, recording: Recording): unknown {
  const state: Record<string | symbol, unknown> = { canvas };
  return new Proxy(state, {
    get(target, property) {
      if (property in target) {
        return target[property];
      }
      if (property === 'measureText') {
        return (value: string) => ({ width: String(value).length * 6 });
      }
      if (property === 'getLineDash') {
        return () => [];
      }
      return (...args: unknown[]) => {
        const name = String(property);
        recording.calls.set(name, (recording.calls.get(name) ?? 0) + 1);
        if (name === 'fillText' || name === 'strokeText') {
          recording.texts.push(String(args[0]));
        }
        if (name === 'drawImage') {
          recording.blits.push({ x: Number(args[1]), y: Number(args[2]) });
        }
        return undefined;
      };
    },
    set(target, property, value) {
      target[property] = value;
      return true;
    },
  });
}

let recording: Recording;
let container: HTMLDivElement;
let consoleErrors: unknown[][];
const mounted: Array<MountHandle<never>> = [];

async function settle(milliseconds = 60): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
  });
}

/**
 * Waits, inside act(), until something asynchronous has reached the DOM – for
 * example the 3D viewer, whose Three.js runtime is imported on demand.
 */
async function settleUntil(ready: () => boolean, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!ready() && Date.now() < deadline) {
    await settle(25);
  }
  expect(ready()).toBe(true);
}

async function mountView<O>(create: () => MountHandle<O>): Promise<MountHandle<O>> {
  let handle: MountHandle<O> | null = null;
  await act(async () => {
    handle = create();
  });
  mounted.push(handle as unknown as MountHandle<never>);
  await settle();
  return handle as unknown as MountHandle<O>;
}

async function unmountView(handle: MountHandle<unknown>): Promise<void> {
  await act(async () => {
    handle.unmount();
  });
  const index = mounted.indexOf(handle as MountHandle<never>);
  if (index >= 0) {
    mounted.splice(index, 1);
  }
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Types a value into a field and commits it with Enter, as a user would (two separate events). */
async function commitField(input: Element, value: string): Promise<void> {
  await act(async () => {
    fireEvent.change(input, { target: { value } });
  });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
}

function newModule(): PcbSchematicModule {
  return createPcbSchematicModule({ project: ledCircuit().project, idGenerator: createSequentialIdGenerator('ui') });
}

/** Counts the module listeners that are currently registered. */
function trackListeners(module: PcbSchematicModule): () => number {
  let active = 0;
  const original = module.on.bind(module);
  module.on = ((event: never, listener: never) => {
    active += 1;
    const off = original(event, listener);
    let released = false;
    return () => {
      if (!released) {
        released = true;
        active -= 1;
      }
      off();
    };
  }) as typeof module.on;
  return () => active;
}

beforeEach(() => {
  recording = { calls: new Map(), texts: [], blits: [] };
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') {
      return null;
    }
    let context = contexts.get(this);
    if (!context) {
      context = recordingContext(this, recording);
      contexts.set(this, context);
    }
    return context as never;
  } as never);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 600, width: 900, height: 600, toJSON: () => ({}) }) as DOMRect,
  );
  consoleErrors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args);
  });
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(async () => {
  for (const handle of [...mounted]) {
    await unmountView(handle);
  }
  container.remove();
  vi.restoreAllMocks();
});

describe('schematic workspace', () => {
  it('mounts in Turkish, draws the sheet and unmounts without leaving anything behind', async () => {
    const module = newModule();
    const listeners = trackListeners(module);
    const handle = await mountView(() => mountSchematicEditor(module, container));
    const view = within(container);
    expect(view.getByTestId('schematic-workspace')).toBeTruthy();
    expect(view.getByRole('toolbar').getAttribute('aria-label')).toBe('Şematik Tasarım');
    expect(view.getByTestId('tool-wire').getAttribute('title')).toBe('Bağlantı Oluştur (W)');
    expect(view.getByTestId('tool-junction').getAttribute('title')).toBe('Bağlantı Noktası (J)');
    expect(view.getByTestId('symbol-library').textContent).toContain('Bileşen Ekle');
    expect(view.getByTestId('erc-panel').textContent).toContain('Elektriksel Kural Kontrolü');
    expect(view.getByTestId('schematic-status').textContent).toMatch(/3\s*bileşen/i);
    // The editor drew something for every part of the sheet.
    expect(container.querySelectorAll('canvas')).toHaveLength(2);
    const drawCalls = [...recording.calls.values()].reduce((sum, count) => sum + count, 0);
    expect(drawCalls).toBeGreaterThan(100);
    expect(recording.texts).toEqual(expect.arrayContaining(['R1', 'D1', 'J1', '330']));
    expect(listeners()).toBeGreaterThan(0);

    await unmountView(handle);
    expect(container.innerHTML).toBe('');
    expect(listeners()).toBe(0);
    // Nothing reacts to later changes: no errors, no drawing.
    const before = [...recording.calls.values()].reduce((sum, count) => sum + count, 0);
    module.dispatch({ type: 'batch', label: 'Ad', commands: [{ type: 'project.rename', name: 'Sonra' }] });
    await settle(320);
    expect([...recording.calls.values()].reduce((sum, count) => sum + count, 0)).toBe(before);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });

  it('places a component picked from the library with a click on the sheet', async () => {
    const module = newModule();
    await mountView(() => mountSchematicEditor(module, container));
    const view = within(container);
    const search = view.getByTestId('symbol-search') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(search, { target: { value: 'ne555' } });
    });
    const entry = view.getByTestId('symbol-ne555');
    expect(entry.textContent).toMatch(/555/);
    await click(entry);
    expect(view.getByTestId('schematic-status').textContent).toContain('Bileşen Ekle');
    const overlay = view.getByRole('application') as HTMLCanvasElement;
    expect(overlay.getAttribute('aria-label')).toBeTruthy();
    const before = module.getProject().components.length;
    await act(async () => {
      fireEvent.pointerMove(overlay, { clientX: 700, clientY: 450, button: 0, pointerId: 1 });
      fireEvent.pointerDown(overlay, { clientX: 700, clientY: 450, button: 0, pointerId: 1 });
      fireEvent.pointerUp(overlay, { clientX: 700, clientY: 450, button: 0, pointerId: 1 });
    });
    await settle();
    const components = module.getProject().components;
    expect(components).toHaveLength(before + 1);
    const timer = components[components.length - 1]!;
    expect(timer.definitionId).toBe('ne555');
    expect(timer.reference).toBe('U1');
    expect(module.getSchematicDocument().sheets[0]!.symbols.some((symbol) => symbol.componentId === timer.id)).toBe(true);
    expect(view.getByTestId('schematic-status').textContent).toMatch(/4\s*bileşen/i);
    // The live ERC notices the unconnected pins of the new part, in Turkish.
    await settle(350);
    expect(view.getByTestId('erc-list').textContent).toMatch(/Bağlantısız pin/);
    // Undo through the toolbar removes it again.
    await click(view.getByTestId('action-undo'));
    expect(module.getProject().components).toHaveLength(before);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });

  it('edits the selected component through the properties panel', async () => {
    const module = newModule();
    const commands: string[] = [];
    module.on('command', (command) => commands.push(command.type === 'batch' ? command.label : command.type));
    await mountView(() => mountSchematicEditor(module, container));
    const view = within(container);
    expect(view.queryByTestId('prop-value')).toBeNull();
    const resistor = module.getProject().components.find((component) => component.reference === 'R1')!;
    await act(async () => {
      module.setSelection({ componentIds: [resistor.id], netIds: [], items: [] });
    });
    const value = view.getByTestId('prop-value') as HTMLInputElement;
    expect(value.value).toBe('330');
    expect((view.getByTestId('prop-reference') as HTMLInputElement).value).toBe('R1');
    expect((view.getByTestId('action-rotate') as HTMLButtonElement).disabled).toBe(false);
    await commitField(value, '470');
    expect(module.getProject().components.find((component) => component.id === resistor.id)!.value).toBe('470');
    expect(commands).toHaveLength(1);
    // An unknown footprint cannot be chosen: the list only offers compatible ones.
    const footprint = view.getByTestId('prop-footprint') as HTMLSelectElement;
    const options = [...footprint.options].map((option) => option.value);
    expect(options).toContain('');
    expect(options).toContain(resistor.footprintId);
    await click(view.getByTestId('action-undo'));
    expect((view.getByTestId('prop-value') as HTMLInputElement).value).toBe('330');
    expect((view.getByTestId('action-redo') as HTMLButtonElement).disabled).toBe(false);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });

  it('switches language through the mount options and defaults to the module locale', async () => {
    const module = newModule();
    const handle = await mountView(() => mountSchematicEditor(module, container, { locale: 'en' }));
    const view = within(container);
    expect(view.getByRole('toolbar').getAttribute('aria-label')).toBe('Schematic Design');
    await act(async () => {
      handle.update({ locale: 'tr' });
    });
    expect(view.getByRole('toolbar').getAttribute('aria-label')).toBe('Şematik Tasarım');
    module.dispose();
  });
});

describe('PCB workspace', () => {
  it('shows layers, unrouted connections and routes automatically on request', async () => {
    const module = newModule();
    const listeners = trackListeners(module);
    const handle = await mountView(() => mountPcbEditor(module, container));
    const view = within(container);
    expect(view.getByRole('toolbar').getAttribute('aria-label')).toBe('PCB Tasarımı');
    const layerPanel = view.getByTestId('layer-panel');
    for (const term of ['Katmanlar', 'Üst Bakır', 'Alt Bakır', 'Kart Sınırı']) {
      expect(layerPanel.textContent).toContain(term);
    }
    expect(container.textContent).toContain('Yol Genişliği');
    expect(view.getByTestId('autoroute-start').textContent).toContain('Otomatik Yönlendirme');
    expect(view.getByTestId('autoroute-start').getAttribute('title')).toContain('Deneysel');
    const unrouted = module.getRatsnest().length;
    expect(unrouted).toBeGreaterThan(0);
    expect(view.getByTestId('unrouted-count').textContent).toContain('Bağlantısız Hatlar');
    expect(view.getByTestId('unrouted-count').textContent).toContain(String(unrouted));
    // The board is drawn with strokes and fills (reference texts use the stroke font, not fillText).
    // Paths are batched per layer, so there are few stroke / fill calls but many path segments.
    expect((recording.calls.get('stroke') ?? 0) + (recording.calls.get('fill') ?? 0)).toBeGreaterThan(5);
    expect((recording.calls.get('lineTo') ?? 0) + (recording.calls.get('arc') ?? 0)).toBeGreaterThan(100);

    // Layer visibility and the active copper layer.
    const eye = view.getByTestId('layer-eye-top_silk');
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    await click(eye);
    expect(view.getByTestId('layer-eye-top_silk').getAttribute('aria-pressed')).toBe('false');
    await click(view.getByTestId('layer-activate-bottom_copper'));
    expect(view.getByTestId('layer-activate-bottom_copper').getAttribute('aria-pressed')).toBe('true');
    expect(view.getByTestId('pcb-status').textContent).toContain('Alt Bakır');
    // Quick layer views: copper and the board edge for routing, everything, the usual view again.
    await click(view.getByTestId('layer-preset-copper'));
    expect(view.getByTestId('layer-eye-top_copper').getAttribute('aria-pressed')).toBe('true');
    expect(view.getByTestId('layer-eye-outline').getAttribute('aria-pressed')).toBe('true');
    expect(view.getByTestId('layer-eye-bottom_silk').getAttribute('aria-pressed')).toBe('false');
    await click(view.getByTestId('layer-preset-all'));
    expect(view.getByTestId('layer-eye-top_paste').getAttribute('aria-pressed')).toBe('true');
    await click(view.getByTestId('layer-preset-default'));
    expect(view.getByTestId('layer-eye-top_paste').getAttribute('aria-pressed')).toBe('false');
    expect(view.getByTestId('layer-eye-top_silk').getAttribute('aria-pressed')).toBe('true');
    // The same choice sits in the option bar, next to grid and track width; the two follow each other.
    const layerSelect = view.getByTestId('pcb-active-layer') as HTMLSelectElement;
    expect(layerSelect.value).toBe('bottom_copper');
    expect(Array.from(layerSelect.options, (option) => option.textContent)).toEqual(['Üst Bakır', 'Alt Bakır']);
    await act(async () => {
      fireEvent.change(layerSelect, { target: { value: 'top_copper' } });
    });
    expect(view.getByTestId('layer-activate-top_copper').getAttribute('aria-pressed')).toBe('true');
    expect(view.getByTestId('pcb-status').textContent).toContain('Üst Bakır');

    // "Show next" walks through the connections that are still to be routed: each one is brought
    // into view, its net becomes the active one and the status line names it.
    const netSelect = view.getByTestId('pcb-active-net') as HTMLSelectElement;
    expect(netSelect.value).toBe('');
    const shown = new Set<string>();
    for (let step = 0; step < unrouted; step += 1) {
      await click(view.getByTestId('unrouted-next'));
      expect(netSelect.value).not.toBe('');
      shown.add(netSelect.value);
      expect(view.getByTestId('pcb-status').textContent).toContain('Yönlendirilecek bağlantı');
    }
    expect(shown).toEqual(new Set(module.getRatsnest().map((line) => line.netId)));
    await act(async () => {
      fireEvent.change(netSelect, { target: { value: '' } });
    });

    await click(view.getByTestId('autoroute-start'));
    await settle(400);
    expect(module.getPcbDocument().tracks.length).toBeGreaterThan(0);
    expect(module.getRatsnest()).toHaveLength(0);
    expect(view.getByTestId('unrouted-count').textContent).toMatch(/\b0\b/);
    // Nothing is left to show.
    expect(view.queryByTestId('unrouted-next')).toBeNull();
    await click(view.getByTestId('pcb-undo'));
    expect(module.getPcbDocument().tracks).toHaveLength(0);

    await unmountView(handle);
    expect(container.innerHTML).toBe('');
    expect(listeners()).toBe(0);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });

  it('takes a circuit with a battery to the board: recommended footprint, update, automatic placement', async () => {
    const builder = new ProjectBuilder('Pilli LED', { idNamespace: 'bat' });
    builder.place('battery', 'BT1', 40, 60);
    builder.place('resistor', 'R1', 85, 60, { value: '330' });
    builder.place('led', 'D1', 115, 60);
    builder.wire('R1.2', 'D1.A');
    const module = createPcbSchematicModule({ project: builder.project, idGenerator: createSequentialIdGenerator('ui') });
    await mountView(() => mountPcbEditor(module, container));
    const view = within(container);

    // The battery has no package: the panel says so in its header and recommends a screw terminal.
    const panel = view.getByTestId('sync-panel');
    expect(panel.textContent).toContain('BT1: karta lehimlenen bir kılıfı yok.');
    const recommended = view.getByTestId('sync-assign-recommended');
    expect(recommended.textContent).toBe("Klemens 2'li (5,08 mm) ata");
    // Other footprints are a choice below it; the land patterns of resistors and LEDs are not among them.
    const others = [...view.getByTestId('sync-assign').querySelectorAll('option')].map((option) => (option as HTMLOptionElement).value).filter(Boolean);
    expect(others).toEqual(['pinheader_1x02']);
    await click(recommended);
    expect(module.getProject().components.find((component) => component.reference === 'BT1')?.footprintId).toBe('screw_terminal_1x02_p5.08');
    expect(view.queryByTestId('sync-decision')).toBeNull();

    // The update puts the three footprints below the board ...
    await click(view.getByTestId('sync-apply'));
    expect(module.getPcbDocument().footprints).toHaveLength(3);
    expect(module.footprintsOffBoard()).toHaveLength(3);
    expect(view.getByTestId('pcb-status').textContent).toContain('Otomatik Yerleştir');

    // ... and the button of the toolbar puts them on it, as one step that can be undone.
    const place = view.getByTestId('autoplace-start');
    expect(place.textContent).toContain('Otomatik Yerleştir');
    await click(place);
    expect(module.footprintsOffBoard()).toHaveLength(0);
    expect(view.getByTestId('pcb-status').textContent).toContain('3 ayak izi karta yerleştirildi.');
    await click(view.getByTestId('pcb-undo'));
    expect(module.footprintsOffBoard()).toHaveLength(3);
    await click(view.getByTestId('pcb-redo'));
    expect(module.footprintsOffBoard()).toHaveLength(0);
    // With nothing waiting and nothing selected the button explains itself instead of doing nothing.
    await click(view.getByTestId('autoplace-start'));
    expect(view.getByTestId('pcb-status').textContent).toContain('Kartın dışında bekleyen ayak izi yok');

    // The board of a new project is 50 x 40 mm; three parts need far less. "Fit Board" sets it to
    // what is on it - the automatic estimate of a suitable size - as one step that can be undone.
    const boardSize = (): { width: number; height: number } => {
      const outline = module.getPcbDocument().board.outline;
      const xs = outline.map((point) => point.x);
      const ys = outline.map((point) => point.y);
      return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    };
    expect(boardSize()).toEqual({ width: 50, height: 40 });
    const fit = view.getByTestId('board-fit');
    expect(fit.textContent).toContain('Kartı Sığdır');
    await click(fit);
    const fitted = boardSize();
    expect(fitted.width * fitted.height).toBeLessThan(0.8 * 50 * 40);
    expect(view.getByTestId('pcb-status').textContent).toContain(`Kart ${fitted.width} × ${fitted.height} mm olarak ayarlandı (önce 50 × 40 mm).`);
    expect(module.footprintsOffBoard()).toHaveLength(0);
    // A second press has nothing to do and says so.
    await click(view.getByTestId('board-fit'));
    expect(boardSize()).toEqual(fitted);
    expect(view.getByTestId('pcb-status').textContent).toContain('Kart zaten üzerindekilere göre boyutlandırılmış');
    await click(view.getByTestId('pcb-undo'));
    expect(boardSize()).toEqual({ width: 50, height: 40 });
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });

  it('changes the board through the properties panel', async () => {
    const module = newModule();
    await mountView(() => mountPcbEditor(module, container));
    const view = within(container);
    const width = view.getByTestId('board-width') as HTMLInputElement;
    expect(Number(width.value)).toBe(36);
    await commitField(width, '50');
    const xs = module.getPcbDocument().board.outline.map((point) => point.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(50);
    const thickness = view.getByTestId('board-thickness') as HTMLInputElement;
    await commitField(thickness, '1');
    expect(module.getPcbDocument().board.thickness).toBe(1);
    // Nonsense is refused and the document keeps its value.
    await commitField(view.getByTestId('board-thickness'), '-3');
    expect(module.getPcbDocument().board.thickness).toBe(1);
    module.dispose();
  });
});

describe('integration example: React host (docs/integration/react-host.tsx)', () => {
  it('applies the commands in the host, feeds every snapshot back and disposes the module', async () => {
    let hostProject: Project = ledCircuit().project;
    const undoStack: EditCommand[] = [];
    const historyRequests: string[] = [];
    const modules: PcbSchematicModule[] = [];
    let module: PcbSchematicModule | null = null;
    const root = createRoot(container);
    const render = async (workspace: EdaWorkspaceId): Promise<void> => {
      await act(async () => {
        root.render(
          <StrictMode>
            <EdaHost
              project={hostProject}
              workspace={workspace}
              canUndo={undoStack.length > 0}
              onHistoryRequest={(action) => {
                historyRequests.push(action);
                if (action === 'undo') {
                  hostProject = applyCommand(hostProject, undoStack.pop()!).project;
                }
              }}
              onProjectChange={(project, _command, inverse) => {
                hostProject = project;
                undoStack.push(inverse);
              }}
              onModule={(instance) => {
                module = instance;
                if (instance) {
                  modules.push(instance);
                }
              }}
            />
          </StrictMode>,
        );
      });
      await settle();
    };
    await render('schematic');
    const live = (): PcbSchematicModule => module as unknown as PcbSchematicModule;
    expect(within(container).getByTestId('schematic-workspace')).toBeTruthy();
    expect(live().mode).toBe('controlled');
    expect(live().getProject().components.map((component) => component.reference)).toEqual(['J1', 'R1', 'D1']);
    // StrictMode mounted the effect twice: the first instance was disposed, the second one is live.
    expect(modules).toHaveLength(2);
    expect(() => modules[0]!.dispatch({ type: 'project.rename', name: 'x' })).toThrow(ModuleError);

    // An edit from the module arrives in the host as a command and comes back as a snapshot.
    const resistor = hostProject.components.find((component) => component.reference === 'R1')!;
    await act(async () => {
      live().dispatch(updateComponent(live().getProject(), live().schematicContext(), { componentId: resistor.id, changes: { value: '1k' } }));
    });
    expect(hostProject.components.find((component) => component.id === resistor.id)!.value).toBe('1k');
    expect(live().getProject().components.find((component) => component.id === resistor.id)!.value).toBe('1k');
    expect(undoStack).toHaveLength(1);

    // The history is the host's. Once it reports that it can undo, the undo button of the
    // editor is enabled; pressing it sends a request up, and the new snapshot comes down as a prop.
    const undoButton = (): HTMLButtonElement => within(container).getByTestId('action-undo') as HTMLButtonElement;
    expect(undoButton().disabled).toBe(true);
    await render('schematic');
    expect(undoButton().disabled).toBe(false);
    await click(undoButton());
    expect(historyRequests).toEqual(['undo']);
    await render('schematic');
    expect(live().getProject().components.find((component) => component.id === resistor.id)!.value).toBe('330');
    expect(undoButton().disabled).toBe(true);
    await render('pcb');
    expect(within(container).getByTestId('pcb-workspace')).toBeTruthy();
    expect(live().getProject().components.find((component) => component.id === resistor.id)!.value).toBe('330');

    await render('check');
    expect(within(container).getByTestId('check-workspace')).toBeTruthy();
    await render('manufacturing');
    expect(within(container).getByTestId('manufacturing-workspace')).toBeTruthy();
    // Without WebGL (happy-dom) the 3D workspace shows its notice; the host keeps working.
    await render('viewer');
    await settleUntil(() => within(container).queryByTestId('webgl-unavailable') !== null);

    const last = live();
    await act(async () => {
      root.unmount();
    });
    expect(container.innerHTML).toBe('');
    expect(module).toBeNull();
    expect(() => last.dispatch({ type: 'project.rename', name: 'x' })).toThrow(ModuleError);
    expect(consoleErrors).toEqual([]);
  });
});

describe('3D viewer without WebGL', () => {
  it('shows a notice, reports the capability and leaves the 2D editors usable', async () => {
    const module = newModule();
    expect(module.getCapabilities().viewer3d).toBeNull();
    const viewer = document.createElement('div');
    container.appendChild(viewer);
    const handle = await mountView(() => mountPcb3DViewer(module, viewer));
    // The Three.js runtime is loaded on demand, so the notice appears asynchronously.
    await settleUntil(() => within(viewer).queryByTestId('webgl-unavailable') !== null);
    const notice = within(viewer).getByTestId('webgl-unavailable');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toMatch(/WebGL/);
    expect(module.getCapabilities().viewer3d).toBe(false);
    expect(within(viewer).getByTestId('viewer3d-host').querySelector('canvas')).toBeNull();
    // The 2D PCB editor still mounts and draws next to it.
    const editor = document.createElement('div');
    container.appendChild(editor);
    await mountView(() => mountPcbEditor(module, editor));
    expect(within(editor).getByTestId('pcb-workspace')).toBeTruthy();
    expect(recording.calls.size).toBeGreaterThan(0);
    await unmountView(handle);
    expect(viewer.innerHTML).toBe('');
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });
});

describe('design check workspace', () => {
  it('runs ERC and DRC, lists findings in Turkish and navigates to them', async () => {
    const module = newModule();
    const navigations: CheckNavigation[] = [];
    await mountView(() => mountDesignCheck(module, container, { autoRun: false, onNavigate: (target) => navigations.push(target) }));
    const view = within(container);
    expect(view.getByRole('toolbar').getAttribute('aria-label')).toBe('Tasarım Kontrolü');
    expect(view.queryByTestId('check-drc-summary')).toBeNull();
    await click(view.getByTestId('check-run-erc'));
    expect(view.getByTestId('check-erc').textContent).toMatch(/0 hata/i);
    await click(view.getByTestId('check-run-drc'));
    await settle(250);
    const summary = view.getByTestId('check-drc-summary');
    expect(summary.textContent).toMatch(new RegExp(String(module.getRatsnest().length)));
    const findings = within(view.getByTestId('check-drc-list')).getAllByRole('button');
    expect(findings.length).toBeGreaterThan(0);
    expect(view.getByTestId('check-drc-list').textContent).toContain('DRC_UNROUTED');
    await click(findings[0]!);
    expect(navigations).toHaveLength(1);
    expect(navigations[0]!.workspace).toBe('pcb');
    expect(Number.isFinite(navigations[0]!.focus.x)).toBe(true);
    // The disclaimer is always visible: passing checks is not a guarantee.
    expect(view.getByTestId('check-drc').textContent!.length).toBeGreaterThan(40);
    // Results are flagged as outdated once the project changes.
    await act(async () => {
      module.dispatch({ type: 'batch', label: 'Ad', commands: [{ type: 'project.rename', name: 'Değişti' }] });
    });
    expect(container.querySelectorAll('.nl-hint--warn').length).toBeGreaterThanOrEqual(2);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });
});

describe('manufacturing workspace', () => {
  it('exports, explains why the package is blocked and hands files to the host', async () => {
    const module = newModule();
    const saved: SaveTarget[] = [];
    await mountView(() => mountManufacturingExport(module, container, { onSave: (target) => void saved.push(target) }));
    const view = within(container);
    expect(view.getByTestId('manufacturing-workspace')).toBeTruthy();
    expect(view.getByTestId('export-run').textContent).toContain('Üretim Dosyalarını Dışa Aktar');
    expect(view.queryByTestId('export-report')).toBeNull();
    await click(view.getByTestId('export-run'));
    await settle(400);
    const report = view.getByTestId('export-report');
    expect(report.textContent).toContain('Bağlantısız Hatlar');
    expect(Number(view.getByTestId('export-unrouted').textContent)).toBe(module.getRatsnest().length);
    expect(view.getByTestId('export-blockers').children.length).toBeGreaterThan(0);
    // An unrouted board can never be confirmed as reviewed.
    expect((view.getByTestId('export-review') as HTMLInputElement).disabled).toBe(true);
    const files = view.getByTestId('export-files');
    for (const extension of ['.GTL', '.GBL', '.GKO', '.DRL', '.csv']) {
      expect(files.textContent).toContain(extension);
    }
    await click(view.getByTestId('export-zip'));
    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toMatch(/\.zip$/);
    expect(saved[0]!.content).toBeInstanceOf(Uint8Array);
    // "PK" – a real ZIP archive.
    expect([...(saved[0]!.content as Uint8Array).slice(0, 2)]).toEqual([0x50, 0x4b]);
    expect(consoleErrors).toEqual([]);
    module.dispose();
  });
});

/** Controller stand-in with a controllable view and a controllable redraw cost. */
class FakeController implements StageController {
  view: StageDocumentView = { scale: 2, offsetX: 0, offsetY: 0 };
  costMs = 6;
  readonly renders: Array<{ width: number; height: number; shift: StageViewShift | undefined }> = [];

  setViewport(): void {}
  pointerDown(): void {}
  pointerMove(): void {}
  pointerUp(): void {}
  doubleClick(): void {}
  wheel(): void {}
  keyDown(): boolean {
    return false;
  }
  keyUp(): void {}
  documentView(): StageDocumentView {
    return this.view;
  }
  renderDocument(_ctx: unknown, width: number, height: number, _ratio: number, shift?: StageViewShift): void {
    this.renders.push({ width, height, shift });
    const until = performance.now() + this.costMs;
    while (performance.now() < until) {
      // Busy wait: stands in for a document that is expensive to draw.
    }
  }
  renderOverlay(): void {}
  cursor(): string {
    return 'default';
  }
}

describe('canvas stage', () => {
  async function mountStage(controller: FakeController): Promise<{ stage: CanvasStageHandle; unmount(): Promise<void> }> {
    const handle = createRef<CanvasStageHandle>();
    const root = createRoot(container);
    await act(async () => {
      root.render(<CanvasStage ref={handle} ariaLabel="test" createController={() => controller} />);
    });
    await settle(40);
    return {
      stage: handle.current as CanvasStageHandle,
      unmount: async () => {
        await act(async () => {
          root.unmount();
        });
      },
    };
  }

  async function frame(stage: CanvasStageHandle, layer: 'document' | 'view' | 'overlay'): Promise<void> {
    await act(async () => {
      stage.invalidate(layer);
    });
    await settle(30);
  }

  it('pans a heavy document by moving a cached frame instead of redrawing it', async () => {
    const controller = new FakeController();
    const { stage, unmount } = await mountStage(controller);
    // First frame: drawn straight into the visible canvas (viewport 900 x 600 from the mocked layout).
    expect(controller.renders).toEqual([{ width: 900, height: 600, shift: undefined }]);
    expect(stage.renderStats()).toEqual({ directRenders: 1, cacheBuilds: 0, cacheBlits: 0 });
    expect(stage.lastDocumentRenderMs()).toBeGreaterThanOrEqual(5);

    // First pan frame: the viewport plus half a viewport on every side is rendered once ...
    controller.view = { scale: 2, offsetX: 100, offsetY: 40 };
    await frame(stage, 'view');
    expect(controller.renders).toHaveLength(2);
    expect(controller.renders[1]).toEqual({ width: 1800, height: 1200, shift: { x: 450, y: 300 } });
    expect(recording.blits).toEqual([{ x: -450, y: -300 }]);
    expect(stage.renderStats()).toEqual({ directRenders: 1, cacheBuilds: 1, cacheBlits: 1 });

    // ... and further pan frames only move that image.
    controller.view = { scale: 2, offsetX: 300, offsetY: -10 };
    await frame(stage, 'view');
    controller.view = { scale: 2, offsetX: -350, offsetY: 340 };
    await frame(stage, 'view');
    expect(controller.renders).toHaveLength(2);
    expect(recording.blits.slice(1)).toEqual([
      { x: 200 - 450, y: -50 - 300 },
      { x: -450 - 450, y: 300 - 300 },
    ]);
    expect(stage.renderStats().cacheBlits).toBe(3);

    // Leaving the cached margin renders a new cache around the new position.
    controller.view = { scale: 2, offsetX: -351, offsetY: 341 };
    await frame(stage, 'view');
    expect(controller.renders).toHaveLength(3);
    expect(controller.renders[2]!.shift).toEqual({ x: 450, y: 300 });
    expect(recording.blits[recording.blits.length - 1]).toEqual({ x: -450, y: -300 });

    // An overlay-only request never touches the document layer.
    await frame(stage, 'overlay');
    expect(controller.renders).toHaveLength(3);
    expect(recording.blits).toHaveLength(4);
    await unmount();
  });

  it('redraws directly when the zoom level or the content changes, and for light documents', async () => {
    const controller = new FakeController();
    const { stage, unmount } = await mountStage(controller);
    controller.view = { scale: 2, offsetX: 10, offsetY: 10 };
    await frame(stage, 'view');
    expect(stage.renderStats()).toEqual({ directRenders: 1, cacheBuilds: 1, cacheBlits: 1 });

    // Zoom: every frame is drawn directly, the cached frame of the old zoom level is not used.
    controller.view = { scale: 2.5, offsetX: 10, offsetY: 10 };
    await frame(stage, 'view');
    controller.view = { scale: 3, offsetX: 10, offsetY: 10 };
    await frame(stage, 'view');
    expect(stage.renderStats()).toEqual({ directRenders: 3, cacheBuilds: 1, cacheBlits: 1 });
    expect(controller.renders[controller.renders.length - 1]).toEqual({ width: 900, height: 600, shift: undefined });

    // Panning at the new zoom level builds a new cache.
    controller.view = { scale: 3, offsetX: 60, offsetY: 10 };
    await frame(stage, 'view');
    expect(stage.renderStats()).toEqual({ directRenders: 3, cacheBuilds: 2, cacheBlits: 2 });

    // Changed content is never shown from the cache: direct redraw, and the next pan frame renders a fresh cache.
    await frame(stage, 'document');
    expect(stage.renderStats()).toEqual({ directRenders: 4, cacheBuilds: 2, cacheBlits: 2 });
    controller.view = { scale: 3, offsetX: 61, offsetY: 10 };
    await frame(stage, 'view');
    expect(stage.renderStats()).toEqual({ directRenders: 4, cacheBuilds: 3, cacheBlits: 3 });

    // A document that redraws quickly does not get a cache at all.
    controller.costMs = 0;
    await frame(stage, 'document');
    for (const offsetX of [70, 80, 90]) {
      controller.view = { scale: 3, offsetX, offsetY: 10 };
      await frame(stage, 'view');
    }
    expect(stage.renderStats()).toEqual({ directRenders: 8, cacheBuilds: 3, cacheBlits: 3 });
    await unmount();
    expect(container.innerHTML).toBe('');
  });
});

describe('localisation', () => {
  const REQUIRED_TERMS = [
    'Şematik Tasarım',
    'PCB Tasarımı',
    '3D PCB Görünümü',
    'Tasarım Kontrolü',
    'Üretim Dosyaları',
    'Bileşen Ekle',
    'Bağlantı Oluştur',
    'Bağlantı Noktası',
    'Bakır Yol',
    'Yol Genişliği',
    'Katmanlar',
    'Üst Bakır',
    'Alt Bakır',
    'Geçiş Deliği',
    'Toprak Düzlemi',
    'Kart Sınırı',
    'Ayak İzi',
    'Otomatik Yönlendirme',
    'Elektriksel Kural Kontrolü',
    'Tasarım Kuralı Kontrolü',
    'Üretim Dosyalarını Dışa Aktar',
    'Malzeme Listesi',
    'Delik Dosyası',
    'Bağlantısız Hatlar',
  ];

  function sourceFiles(directory: string): string[] {
    const result: string[] = [];
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) {
        result.push(...sourceFiles(path));
      } else if (/\.(ts|tsx)$/.test(name)) {
        result.push(path);
      }
    }
    return result;
  }

  it('has the required Turkish terminology', () => {
    const values = Object.values(TR_MESSAGES as Record<string, string>);
    for (const term of REQUIRED_TERMS) {
      expect(values.some((value) => value.includes(term)), term).toBe(true);
    }
    for (const message of ['Bağlantısız pin', 'Güç bağlantısı eksik', 'Çakışan çıkış pinleri', 'PCB ayak izi bulunamadı', 'Geçersiz bağlantı noktası', 'Aynı referans numarası kullanılıyor']) {
      expect(values.some((value) => value.includes(message)), message).toBe(true);
    }
  });

  it('keeps Turkish and English complete and consistent', () => {
    const turkish = TR_MESSAGES as Record<string, string>;
    const english = EN_MESSAGES as Record<string, string>;
    expect(Object.keys(turkish).length).toBeGreaterThan(400);
    expect(missingKeys('en')).toEqual([]);
    expect(Object.keys(english).filter((key) => !(key in turkish))).toEqual([]);
    const placeholders = (value: string): string[] => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1] as string).sort();
    for (const key of Object.keys(turkish)) {
      expect(placeholders(english[key] as string), key).toEqual(placeholders(turkish[key] as string));
      expect(turkish[key], key).not.toBe('');
      expect(english[key], key).not.toBe('');
    }
  });

  it('defines every message key that the source code uses', () => {
    const turkish = TR_MESSAGES as Record<string, string>;
    const used = new Set<string>();
    const dynamicPrefixes = new Set<string>();
    for (const file of sourceFiles(join(ROOT, 'src'))) {
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(/\bt\(\s*'([^'\n]+)'/g)) {
        used.add(match[1] as string);
      }
      for (const match of content.matchAll(/\b(?:translate|messageKey:|nameKey:|key:)\s*\(?\s*'((?:ui|app|erc|drc|layer|export|viewer|bom|pnp|sync|route)\.[^'\n]+)'/g)) {
        used.add(match[1] as string);
      }
      for (const match of content.matchAll(/\bt\(\s*`([^`$\n]+)\$\{/g)) {
        dynamicPrefixes.add(match[1] as string);
      }
    }
    expect(used.size).toBeGreaterThan(250);
    const missing = [...used].filter((key) => !(key in turkish)).sort();
    expect(missing).toEqual([]);
    for (const prefix of dynamicPrefixes) {
      expect(Object.keys(turkish).some((key) => key.startsWith(prefix)), `keys starting with "${prefix}"`).toBe(true);
    }
  });

  it('falls back to Turkish and accepts additional languages at runtime', () => {
    expect(availableLocales()).toEqual(expect.arrayContaining(['tr', 'en']));
    expect(translate('ui.workspace.pcb')).toBe('PCB Tasarımı');
    expect(translate('ui.workspace.pcb', undefined, 'en')).toBe('PCB Design');
    expect(translate('ui.workspace.pcb', undefined, 'xx')).toBe('PCB Tasarımı');
    expect(translate('no.such.key')).toBe('no.such.key');
    registerLocale('de', { 'ui.workspace.pcb': 'Leiterplattenentwurf' });
    const german = createTranslator('de');
    expect(german('ui.workspace.pcb')).toBe('Leiterplattenentwurf');
    expect(german('ui.workspace.schematic')).toBe('Şematik Tasarım');
    expect(translate('ui.pcb.unrouted', { count: 3 })).toContain('3');
  });
});
