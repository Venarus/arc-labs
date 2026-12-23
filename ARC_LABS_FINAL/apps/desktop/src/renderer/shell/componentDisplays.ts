/**
 * The screens of the components in the 3D view: the reading of a multimeter, the traces of an
 * oscilloscope, the characters of an LCD, the pixels of an OLED, the lamps of an LED ring.
 *
 * For every component whose model has a screen the manager keeps one small canvas, draws on it
 * what the simulation reported for the component, and hands it to the 3D view. A canvas is
 * repainted only when its content changed, and it is released together with its component.
 */
import { readLibraryExtension, type LibraryDisplay } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, ParameterValue, Project, SimulationResult } from '@notreda/shared';
import type { ComponentVisualState } from '@notreda/simulation';
import type { Painter } from '../../integration/simulation/displayPainter';
import { displayContent, displayResolution, SUPPORTED_DISPLAY_TYPES, type Quantities } from '../../integration/simulation/displays';
import { faceSize, paintFace } from '../../integration/simulation/screens/face';
import { pictureKey, pictureOf, type Picture } from '../../integration/simulation/screens/pictures';

/** The part of the 3D view the manager uses. */
export interface DisplayTarget {
  setComponentDisplay?(componentId: string, canvas: HTMLCanvasElement | null): boolean;
  refreshComponentDisplay?(componentId: string): boolean;
}

export interface DisplayCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): Painter | null;
}

interface Entry {
  canvas: DisplayCanvas;
  /** Content of the last picture, as text: an unchanged screen is not painted again. */
  signature: string;
  /** False while the screen is dark and the canvas is not shown. */
  shown: boolean;
}

interface Screen {
  component: ComponentInstance;
  definition: ComponentDefinition;
  display: LibraryDisplay;
  defaults: Record<string, ParameterValue>;
}

export interface DisplayStatistics {
  /** Components with a screen in the project. */
  screens: number;
  /** Screens that show a picture right now. */
  lit: number;
  /** Pictures painted since the manager was created. */
  paints: number;
}

export class ComponentDisplays {
  private readonly entries = new Map<string, Entry>();
  private screens: Screen[] = [];
  private lastComponents: Project['components'] | null = null;
  private paints = 0;

  constructor(
    private readonly target: DisplayTarget,
    private readonly resolve: (definitionId: string) => ComponentDefinition | undefined,
    private readonly createCanvas: (width: number, height: number) => DisplayCanvas = defaultCanvas,
  ) {}

  /** True when the 3D view can show pictures on components at all. */
  get supported(): boolean {
    return typeof this.target.setComponentDisplay === 'function' && typeof this.target.refreshComponentDisplay === 'function';
  }

  /**
   * Brings every screen up to date with the project and with the newest result of the
   * simulation (`null` when there is none for the circuit as it is). `visuals` holds the pixels
   * of the graphic displays, which are too large for the quantities of a result.
   */
  update(project: Project | null, result: SimulationResult | null, visuals: Readonly<Record<string, ComponentVisualState>> = {}): void {
    if (!this.supported) return;
    const components = project?.components ?? [];
    if (components !== this.lastComponents) {
      this.lastComponents = components;
      this.screens = this.findScreens(components);
      const present = new Set(this.screens.map((screen) => screen.component.id));
      for (const id of Array.from(this.entries.keys())) {
        if (!present.has(id)) this.release(id);
      }
    }
    if (this.screens.length === 0) return;

    const states = new Map<string, Quantities>();
    if (result?.status === 'completed') {
      for (const state of result.componentStates ?? []) states.set(state.componentId, state.quantities);
    }
    for (const screen of this.screens) {
      const { component, display } = screen;
      const picture = shownBy(screen, states.get(component.id) ?? null, result ? visuals[component.id] : undefined);
      const entry = this.entries.get(component.id);
      if (!picture) {
        // A dark screen: the model shows its own glass.
        if (entry?.shown) {
          this.target.setComponentDisplay?.(component.id, null);
          entry.shown = false;
          entry.signature = '';
        }
        continue;
      }
      const signature = pictureKey(picture);
      if (entry?.shown && entry.signature === signature) continue;
      const current = this.entryFor(component.id, faceSize(picture, display));
      if (!current) continue;
      const context = current.canvas.getContext('2d');
      if (!context) continue;
      paintFace(context, current.canvas.width, current.canvas.height, picture, display);
      this.paints += 1;
      current.signature = signature;
      if (!current.shown) {
        current.shown = this.target.setComponentDisplay?.(component.id, current.canvas as unknown as HTMLCanvasElement) === true;
      }
      if (current.shown) this.target.refreshComponentDisplay?.(component.id);
    }
  }

  getStatistics(): DisplayStatistics {
    let lit = 0;
    for (const entry of this.entries.values()) if (entry.shown) lit += 1;
    return { screens: this.screens.length, lit, paints: this.paints };
  }

  /** Removes every picture and frees the canvases. The manager can be used again afterwards. */
  dispose(): void {
    for (const id of Array.from(this.entries.keys())) this.release(id);
    this.screens = [];
    this.lastComponents = null;
  }

  private findScreens(components: Project['components']): Screen[] {
    const screens: Screen[] = [];
    for (const component of components) {
      const definition = this.resolve(component.definitionId);
      const display = definition ? readLibraryExtension(definition)?.display : undefined;
      if (!definition || !display || !SUPPORTED_DISPLAY_TYPES.includes(display.type)) continue;
      const defaults: Record<string, ParameterValue> = {};
      for (const parameter of definition.parameters) defaults[parameter.id] = parameter.default;
      screens.push({ component, definition, display, defaults });
    }
    return screens;
  }

  /** The canvas of a component in the size its picture needs. */
  private entryFor(componentId: string, { width, height }: { width: number; height: number }): Entry | null {
    const known = this.entries.get(componentId);
    if (known?.canvas.width === width && known.canvas.height === height) return known;
    this.release(componentId);
    let canvas: DisplayCanvas;
    try {
      canvas = this.createCanvas(width, height);
    } catch {
      return null;
    }
    const entry: Entry = { canvas, signature: '', shown: false };
    this.entries.set(componentId, entry);
    return entry;
  }

  private release(componentId: string): void {
    const entry = this.entries.get(componentId);
    if (!entry) return;
    this.entries.delete(componentId);
    if (entry.shown) this.target.setComponentDisplay?.(componentId, null);
    // A canvas of size zero gives its pixel memory back at once.
    entry.canvas.width = 0;
    entry.canvas.height = 0;
  }
}

/** What the screen of a component shows now; null while it is dark. */
function shownBy({ component, definition, display, defaults }: Screen, quantities: Quantities | null, visual: ComponentVisualState | undefined): Picture | null {
  if (display.type === 'picture') return pictureOf(definition, component.parameters, visual, quantities);
  const content = displayContent(display, { ...defaults, ...component.parameters }, quantities, visual);
  return content && { kind: 'content', content, ...displayResolution(display) };
}

function defaultCanvas(width: number, height: number): DisplayCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as unknown as DisplayCanvas;
}
