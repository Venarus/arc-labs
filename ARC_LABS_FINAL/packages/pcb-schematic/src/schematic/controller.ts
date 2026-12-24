/**
 * Interaction logic of the schematic editor (tools, selection, shortcuts).
 * DOM-free: it receives normalised pointer / key events and talks to the
 * outside world only through `SchematicControllerHost`, so it runs unchanged
 * inside React, inside tests and inside another shell.
 */
import { fitView, screenToDocument, symbolToSheet, zoomAt, type ViewTransform } from '../geometry/transform';
import type { EditCommand } from '../shared/commands';
import type { IdGenerator } from '../shared/ids';
import { UI_FONT, type Canvas2D, type EdaTheme } from '../shared/theme';
import { snapToGrid } from '../shared/units';
import type { Id, PinReference, Project, Rotation90, SchematicSheet, SelectionItem, Vec2 } from '../shared/types';
import { placedBounds, unitBounds, type SymbolLibrary } from '../symbols/registry';
import type { StageController, StageDocumentView, StageHost, StageKeyEvent, StagePointerEvent, StageViewShift, StageWheelEvent } from '../ui/stage';
import { DEFAULT_LIVE_DISPLAY, probeAt, renderLive, sheetFlow, type LiveDisplay, type ProbeKind, type SchematicLive, type SchematicProbe } from './live';
import { findPinAt, hitTestSheet, itemsInRect, labelBounds, portBounds, snapForWire, textBounds, type Rect, type SnapResult } from './hitTest';
import { indexSheet, orthogonalBends, resolveWireEnd, SCHEMATIC_GRID, sheetContentBounds, wirePolyline, type SheetIndex } from './model';
import {
  addWire,
  copyItems,
  deleteItems,
  duplicateItems,
  moveItems,
  pasteClipboard,
  placeComponent,
  placeJunction,
  placeLabel,
  placePowerPort,
  placeText,
  toggleNoConnect,
  transformItems,
  type EditContext,
  type SchematicClipboard,
} from './operations';
import { renderSheet, type SchematicMarker } from './render';

export type SchematicTool = 'select' | 'wire' | 'junction' | 'label' | 'power_ground' | 'power_supply' | 'text' | 'no_connect' | 'place' | 'probe_voltage' | 'probe_current';

export interface SchematicControllerHost extends StageHost {
  getProject(): Project;
  getSheetId(): Id;
  getLibrary(): SymbolLibrary;
  getIdGenerator(): IdGenerator;
  getSelection(): readonly SelectionItem[];
  getTheme(): EdaTheme;
  getMarkers(): readonly SchematicMarker[];
  isReadOnly(): boolean;
  emitCommand(command: EditCommand): void;
  setSelection(items: SelectionItem[]): void;
  setTool(tool: SchematicTool): void;
  requestUndo(): void;
  requestRedo(): void;
  /** Ask the user for a short text (net label name, annotation). Null = cancelled. */
  promptText(kind: 'label' | 'text' | 'power', initial: string): string | null;
  /** The user double-clicked an object (open its properties). */
  activate(item: SelectionItem): void;
  status(text: string): void;
  /** State of a running simulation, or null; and what of it is shown. */
  getLive?(): SchematicLive | null;
  getLiveDisplay?(): LiveDisplay;
  getProbes?(): readonly SchematicProbe[];
  getLocale?(): string;
  /** A part was pressed (true) or released (false) while the simulation runs. */
  operate?(componentId: Id, down: boolean): void;
  addProbe?(kind: ProbeKind, pin: PinReference): void;
  removeProbe?(probeId: Id): void;
}

interface DragState {
  kind: 'move' | 'box' | 'pan';
  startScreen: Vec2;
  startDoc: Vec2;
  currentDoc: Vec2;
  moved: boolean;
  /** View at the start of a pan. */
  view: ViewTransform;
}

const HIT_PX = 6;

export class SchematicController implements StageController {
  view: ViewTransform = { scale: 4, offsetX: 20, offsetY: 20 };
  tool: SchematicTool = 'select';
  /** Component definition that the place tool drops. */
  placing: { definitionId: string; rotation: Rotation90; mirror: boolean } | null = null;
  clipboard: SchematicClipboard | null = null;
  private readonly host: SchematicControllerHost;
  private width = 0;
  private height = 0;
  private fitted = false;
  private drag: DragState | null = null;
  private cursorDoc: Vec2 = { x: 0, y: 0 };
  private snap: SnapResult | null = null;
  private wirePoints: Vec2[] = [];
  private spaceDown = false;
  /** Part that is held down with the mouse while the simulation runs. */
  private operating: Id | null = null;
  private hovered: Id | null = null;

  constructor(host: SchematicControllerHost) {
    this.host = host;
  }

  // -- helpers -----------------------------------------------------------------

  private sheet(): SchematicSheet | undefined {
    const project = this.host.getProject();
    return project.schematic.sheets.find((sheet) => sheet.id === this.host.getSheetId()) ?? project.schematic.sheets[0];
  }

  private index(): SheetIndex | null {
    const sheet = this.sheet();
    return sheet ? indexSheet(sheet, this.host.getLibrary()) : null;
  }

  private context(): EditContext {
    return { library: this.host.getLibrary(), idGenerator: this.host.getIdGenerator() };
  }

  private grid(): number {
    const settings = this.host.getProject().schematic.settings;
    return settings.snapToGrid && settings.gridSize > 0 ? settings.gridSize : 0;
  }

  private toDoc(event: { x: number; y: number }): Vec2 {
    return screenToDocument({ x: event.x, y: event.y }, this.view);
  }

  private snapped(point: Vec2): Vec2 {
    const grid = this.grid();
    return grid > 0 ? { x: snapToGrid(point.x, grid), y: snapToGrid(point.y, grid) } : point;
  }

  private emit(command: EditCommand): void {
    if (this.host.isReadOnly()) {
      return;
    }
    if (command.type === 'batch' && command.commands.length === 0) {
      return;
    }
    this.host.emitCommand(command);
  }

  setTool(tool: SchematicTool, definitionId?: string): void {
    this.tool = tool;
    this.wirePoints = [];
    this.drag = null;
    if (tool === 'place' && definitionId) {
      this.placing = { definitionId, rotation: 0, mirror: false };
    } else if (tool !== 'place') {
      this.placing = null;
    }
    this.host.requestRender('overlay');
  }

  zoomToFit(): void {
    const index = this.index();
    const sheet = this.sheet();
    if (!sheet || this.width === 0) {
      return;
    }
    const bounds = (index && sheetContentBounds(index)) ?? { minX: 0, minY: 0, maxX: sheet.width, maxY: sheet.height };
    this.view = fitView(
      { minX: bounds.minX - 10, minY: bounds.minY - 10, maxX: bounds.maxX + 10, maxY: bounds.maxY + 10 },
      this.width,
      this.height,
      30,
    );
    this.view.scale = Math.min(this.view.scale, 12);
    const centreX = (bounds.minX + bounds.maxX) / 2;
    const centreY = (bounds.minY + bounds.maxY) / 2;
    this.view.offsetX = this.width / 2 - centreX * this.view.scale;
    this.view.offsetY = this.height / 2 - centreY * this.view.scale;
    this.host.requestRender('view');
  }

  /** Centres the view on a sheet position (navigation from the check list). */
  focusOn(point: Vec2, scale = 8): void {
    this.view = { scale, offsetX: this.width / 2 - point.x * scale, offsetY: this.height / 2 - point.y * scale };
    this.host.requestRender('view');
  }

  setViewport(width: number, height: number): void {
    this.width = width;
    this.height = height;
    if (!this.fitted && width > 0 && height > 0) {
      this.fitted = true;
      this.zoomToFit();
    }
  }

  cursor(): string {
    if (this.drag?.kind === 'pan' || this.spaceDown) {
      return 'grabbing';
    }
    return this.tool === 'select' ? (this.hovered ? 'pointer' : 'default') : 'crosshair';
  }

  // -- pointer -------------------------------------------------------------------

  pointerDown(event: StagePointerEvent): void {
    const doc = this.toDoc(event);
    this.cursorDoc = doc;
    if (event.button === 1 || event.button === 2 || this.spaceDown) {
      this.drag = { kind: 'pan', startScreen: { x: event.x, y: event.y }, startDoc: doc, currentDoc: doc, moved: false, view: { ...this.view } };
      return;
    }
    const index = this.index();
    const sheet = this.sheet();
    if (!index || !sheet || event.button !== 0) {
      return;
    }
    const tolerance = HIT_PX / this.view.scale;
    switch (this.tool) {
      case 'select': {
        const hit = hitTestSheet(index, this.host.getLibrary(), doc, tolerance);
        const selection = [...this.host.getSelection()];
        // While the circuit runs a button on the drawing is a button: it is pressed, not selected. Ctrl still selects it.
        const pressed = event.ctrlKey ? null : this.operableAt(index, doc);
        if (pressed) {
          this.operating = pressed;
          this.host.operate?.(pressed, true);
          break;
        }
        if (hit) {
          const already = selection.some((item) => item.kind === hit.kind && item.id === hit.id);
          if (event.shiftKey) {
            this.host.setSelection(already ? selection.filter((item) => !(item.kind === hit.kind && item.id === hit.id)) : [...selection, hit]);
          } else if (!already) {
            this.host.setSelection([hit]);
          }
          this.drag = { kind: 'move', startScreen: { x: event.x, y: event.y }, startDoc: doc, currentDoc: doc, moved: false, view: this.view };
        } else {
          if (!event.shiftKey) {
            this.host.setSelection([]);
          }
          this.drag = { kind: 'box', startScreen: { x: event.x, y: event.y }, startDoc: doc, currentDoc: doc, moved: false, view: this.view };
        }
        break;
      }
      case 'wire': {
        const snap = snapForWire(index, doc, tolerance * 1.5, this.grid() || SCHEMATIC_GRID);
        if (this.wirePoints.length === 0) {
          this.wirePoints = [snap.point];
        } else {
          const last = this.wirePoints[this.wirePoints.length - 1] as Vec2;
          const bends = orthogonalBends(last, snap.point, Math.abs(snap.point.x - last.x) >= Math.abs(snap.point.y - last.y));
          this.wirePoints.push(...bends, snap.point);
          if (snap.target !== 'grid') {
            this.finishWire();
          }
        }
        break;
      }
      case 'junction': {
        const snap = snapForWire(index, doc, tolerance * 1.5, this.grid() || SCHEMATIC_GRID);
        this.emit(placeJunction(this.host.getProject(), this.context(), { sheetId: sheet.id, x: snap.point.x, y: snap.point.y }).command);
        break;
      }
      case 'label': {
        const name = this.host.promptText('label', 'NET1');
        if (name && name.trim() !== '') {
          const snap = snapForWire(index, doc, tolerance * 1.5, this.grid() || SCHEMATIC_GRID);
          this.emit(placeLabel(this.host.getProject(), this.context(), { sheetId: sheet.id, x: snap.point.x, y: snap.point.y, name: name.trim() }).command);
        }
        break;
      }
      case 'power_ground':
      case 'power_supply': {
        const supply = this.tool === 'power_supply';
        const name = supply ? this.host.promptText('power', '+5V') : 'GND';
        if (name && name.trim() !== '') {
          const snap = snapForWire(index, doc, tolerance * 1.5, this.grid() || SCHEMATIC_GRID);
          this.emit(
            placePowerPort(this.host.getProject(), this.context(), {
              sheetId: sheet.id,
              x: snap.point.x,
              y: snap.point.y,
              netName: name.trim(),
              style: supply ? 'supply' : 'ground',
            }).command,
          );
        }
        break;
      }
      case 'text': {
        const text = this.host.promptText('text', '');
        if (text && text.trim() !== '') {
          const at = this.snapped(doc);
          this.emit(placeText(this.host.getProject(), this.context(), { sheetId: sheet.id, x: at.x, y: at.y, text }).command);
        }
        break;
      }
      case 'no_connect': {
        const pin = findPinAt(index, doc, tolerance * 2);
        if (pin) {
          this.emit(toggleNoConnect(this.host.getProject(), this.context(), { sheetId: sheet.id, componentId: pin.componentId, pinId: pin.pinId }).command);
        }
        break;
      }
      case 'probe_voltage':
      case 'probe_current': {
        const known = probeAt(this.host.getProject(), sheet, this.host.getLibrary(), this.host.getProbes?.() ?? [], doc);
        if (known) {
          this.host.removeProbe?.(known.id);
          break;
        }
        const pin = this.pinForProbe(index, sheet, doc, tolerance);
        if (pin) this.host.addProbe?.(this.tool === 'probe_voltage' ? 'voltage' : 'current', pin);
        break;
      }
      case 'place': {
        if (this.placing) {
          const at = this.snapped(doc);
          try {
            const result = placeComponent(this.host.getProject(), this.context(), {
              sheetId: sheet.id,
              definitionId: this.placing.definitionId,
              x: at.x,
              y: at.y,
              rotation: this.placing.rotation,
              mirror: this.placing.mirror,
            });
            this.emit(result.command);
            this.host.setSelection(result.created);
          } catch (error) {
            this.host.status(error instanceof Error ? error.message : String(error));
          }
        }
        break;
      }
      default:
        break;
    }
    this.host.requestRender('overlay');
  }

  pointerMove(event: StagePointerEvent): void {
    const doc = this.toDoc(event);
    this.cursorDoc = doc;
    if (this.drag) {
      const distance = Math.hypot(event.x - this.drag.startScreen.x, event.y - this.drag.startScreen.y);
      if (distance > 3) {
        this.drag.moved = true;
      }
      this.drag.currentDoc = doc;
      if (this.drag.kind === 'pan') {
        this.view = {
          ...this.drag.view,
          offsetX: this.drag.view.offsetX + (event.x - this.drag.startScreen.x),
          offsetY: this.drag.view.offsetY + (event.y - this.drag.startScreen.y),
        };
        this.host.requestRender('view');
        return;
      }
    }
    const index = this.index();
    this.hovered = index && this.tool === 'select' ? this.operableAt(index, doc) : null;
    if (index && (this.tool === 'wire' || this.tool === 'junction' || this.tool === 'label' || this.tool === 'power_ground' || this.tool === 'power_supply')) {
      this.snap = snapForWire(index, doc, (HIT_PX * 1.5) / this.view.scale, this.grid() || SCHEMATIC_GRID);
    } else {
      this.snap = null;
    }
    this.host.requestRender('overlay');
  }

  pointerUp(event: StagePointerEvent): void {
    if (this.operating) {
      this.host.operate?.(this.operating, false);
      this.operating = null;
    }
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      return;
    }
    const sheet = this.sheet();
    const index = this.index();
    if (drag.kind === 'move' && drag.moved && sheet) {
      const grid = this.grid();
      const rawX = drag.currentDoc.x - drag.startDoc.x;
      const rawY = drag.currentDoc.y - drag.startDoc.y;
      const dx = grid > 0 ? snapToGrid(rawX, grid) : rawX;
      const dy = grid > 0 ? snapToGrid(rawY, grid) : rawY;
      this.emit(moveItems(this.host.getProject(), this.context(), { sheetId: sheet.id, items: this.host.getSelection(), dx, dy }).command);
    } else if (drag.kind === 'box' && drag.moved && index) {
      const rect: Rect = {
        minX: Math.min(drag.startDoc.x, drag.currentDoc.x),
        minY: Math.min(drag.startDoc.y, drag.currentDoc.y),
        maxX: Math.max(drag.startDoc.x, drag.currentDoc.x),
        maxY: Math.max(drag.startDoc.y, drag.currentDoc.y),
      };
      const mode = drag.currentDoc.x >= drag.startDoc.x ? 'contain' : 'touch';
      const found = itemsInRect(index, this.host.getLibrary(), rect, mode);
      const existing = event.shiftKey ? [...this.host.getSelection()] : [];
      const merged = [...existing];
      for (const item of found) {
        if (!merged.some((entry) => entry.kind === item.kind && entry.id === item.id)) {
          merged.push(item);
        }
      }
      this.host.setSelection(merged);
    }
    this.host.requestRender('overlay');
  }

  doubleClick(event: StagePointerEvent): void {
    if (this.tool === 'wire' && this.wirePoints.length >= 2) {
      this.finishWire();
      return;
    }
    const index = this.index();
    if (index && this.tool === 'select') {
      const hit = hitTestSheet(index, this.host.getLibrary(), this.toDoc(event), HIT_PX / this.view.scale);
      if (hit) {
        this.host.activate(hit);
      }
    }
  }

  wheel(event: StageWheelEvent): void {
    const factor = Math.exp(-event.deltaY * 0.0015);
    this.view = zoomAt(this.view, { x: event.x, y: event.y }, factor, 0.4, 60);
    this.host.requestRender('view');
  }

  /** The part at a point that can be operated in the running circuit. */
  private operableAt(index: SheetIndex, point: Vec2): Id | null {
    const live = this.host.getLive?.();
    if (!live?.running || live.operable.size === 0) {
      return null;
    }
    const hit = hitTestSheet(index, this.host.getLibrary(), point, HIT_PX / this.view.scale);
    const componentId = hit?.kind === 'symbol' ? index.symbols.get(hit.id)?.componentId : undefined;
    return componentId && live.operable.has(componentId) ? componentId : null;
  }

  /** The pin a probe is put on: the one under the pointer, else the nearer end of the wire that was clicked. */
  private pinForProbe(index: SheetIndex, sheet: SchematicSheet, point: Vec2, tolerance: number): PinReference | null {
    const pin = findPinAt(index, point, tolerance * 2);
    if (pin) {
      return { componentId: pin.componentId, pinId: pin.pinId };
    }
    const hit = hitTestSheet(index, this.host.getLibrary(), point, tolerance * 1.5);
    const wire = hit?.kind === 'wire' ? index.wires.get(hit.id) : undefined;
    if (!wire) {
      return null;
    }
    const net = sheetFlow(this.host.getProject(), sheet).wireNets.get(wire.id);
    const pins = this.host.getProject().nets.find((candidate) => candidate.id === net)?.pins ?? [];
    let best: { pin: PinReference; distance: number } | null = null;
    for (const candidate of pins) {
      const at = resolveWireEnd(index, { kind: 'pin', componentId: candidate.componentId, pinId: candidate.pinId });
      const distance = at ? Math.hypot(at.x - point.x, at.y - point.y) : Infinity;
      if (distance < (best?.distance ?? Infinity)) {
        best = { pin: { componentId: candidate.componentId, pinId: candidate.pinId }, distance };
      }
    }
    return best?.pin ?? null;
  }

  private finishWire(): void {
    const sheet = this.sheet();
    const points = this.wirePoints;
    this.wirePoints = [];
    if (sheet && points.length >= 2) {
      const result = addWire(this.host.getProject(), this.context(), { sheetId: sheet.id, points });
      this.emit(result.command);
    }
    this.host.requestRender('overlay');
  }

  // -- keyboard --------------------------------------------------------------------

  keyDown(event: StageKeyEvent): boolean {
    const sheet = this.sheet();
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === ' ') {
      this.spaceDown = true;
      return true;
    }
    if (!sheet) {
      return false;
    }
    const project = this.host.getProject();
    const selection = this.host.getSelection();
    if (event.ctrlKey) {
      switch (key) {
        case 'z':
          if (event.shiftKey) {
            this.host.requestRedo();
          } else {
            this.host.requestUndo();
          }
          return true;
        case 'y':
          this.host.requestRedo();
          return true;
        case 'c':
          this.clipboard = copyItems(project, this.context(), { sheetId: sheet.id, items: selection });
          return true;
        case 'x':
          this.clipboard = copyItems(project, this.context(), { sheetId: sheet.id, items: selection });
          this.emit(deleteItems(project, this.context(), { sheetId: sheet.id, items: selection }).command);
          this.host.setSelection([]);
          return true;
        case 'v':
          if (this.clipboard) {
            const result = pasteClipboard(project, this.context(), { sheetId: sheet.id, clipboard: this.clipboard, at: this.snapped(this.cursorDoc) });
            this.emit(result.command);
            this.host.setSelection(result.created);
          }
          return true;
        case 'd': {
          const result = duplicateItems(project, this.context(), { sheetId: sheet.id, items: selection });
          this.emit(result.command);
          if (result.created.length > 0) {
            this.host.setSelection(result.created);
          }
          return true;
        }
        case 'a': {
          const all: SelectionItem[] = [
            ...sheet.symbols.map((item): SelectionItem => ({ kind: 'symbol', id: item.id })),
            ...sheet.wires.map((item): SelectionItem => ({ kind: 'wire', id: item.id })),
            ...sheet.junctions.map((item): SelectionItem => ({ kind: 'junction', id: item.id })),
            ...sheet.labels.map((item): SelectionItem => ({ kind: 'label', id: item.id })),
            ...sheet.powerPorts.map((item): SelectionItem => ({ kind: 'port', id: item.id })),
            ...sheet.texts.map((item): SelectionItem => ({ kind: 'text', id: item.id })),
          ];
          this.host.setSelection(all);
          return true;
        }
        default:
          return false;
      }
    }
    switch (key) {
      case 'Escape':
        if (this.wirePoints.length > 0) {
          this.wirePoints = [];
        } else if (this.tool !== 'select') {
          this.host.setTool('select');
        } else {
          this.host.setSelection([]);
        }
        this.host.requestRender('overlay');
        return true;
      case 'Enter':
        if (this.tool === 'wire' && this.wirePoints.length >= 2) {
          this.finishWire();
          return true;
        }
        return false;
      case 'Backspace':
        if (this.tool === 'wire' && this.wirePoints.length > 0) {
          this.wirePoints.pop();
          this.host.requestRender('overlay');
          return true;
        }
        return this.deleteSelection();
      case 'Delete':
        return this.deleteSelection();
      case 'r':
        if (this.tool === 'place' && this.placing) {
          this.placing.rotation = ((this.placing.rotation + (event.shiftKey ? 270 : 90)) % 360) as Rotation90;
          this.host.requestRender('overlay');
          return true;
        }
        this.emit(transformItems(project, this.context(), { sheetId: sheet.id, items: selection, kind: event.shiftKey ? 'rotate_cw' : 'rotate_ccw' }).command);
        return true;
      case 'x':
        if (this.tool === 'place' && this.placing) {
          this.placing.mirror = !this.placing.mirror;
          this.host.requestRender('overlay');
          return true;
        }
        this.emit(transformItems(project, this.context(), { sheetId: sheet.id, items: selection, kind: 'mirror_x' }).command);
        return true;
      case 'y':
        this.emit(transformItems(project, this.context(), { sheetId: sheet.id, items: selection, kind: 'mirror_y' }).command);
        return true;
      case 'f':
        this.zoomToFit();
        return true;
      case 'v':
        this.host.setTool('select');
        return true;
      case 'w':
        this.host.setTool('wire');
        return true;
      case 'j':
        this.host.setTool('junction');
        return true;
      case 'l':
        this.host.setTool('label');
        return true;
      case 'g':
        this.host.setTool('power_ground');
        return true;
      case 'p':
        this.host.setTool('power_supply');
        return true;
      case 't':
        this.host.setTool('text');
        return true;
      case 'n':
        this.host.setTool('no_connect');
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (selection.length === 0) {
          return false;
        }
        const step = this.grid() || SCHEMATIC_GRID;
        const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
        const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
        this.emit(moveItems(project, this.context(), { sheetId: sheet.id, items: selection, dx, dy }).command);
        return true;
      }
      default:
        return false;
    }
  }

  keyUp(event: StageKeyEvent): void {
    if (event.key === ' ') {
      this.spaceDown = false;
    }
  }

  private deleteSelection(): boolean {
    const sheet = this.sheet();
    const selection = this.host.getSelection();
    if (!sheet || selection.length === 0) {
      return false;
    }
    this.emit(deleteItems(this.host.getProject(), this.context(), { sheetId: sheet.id, items: selection }).command);
    this.host.setSelection([]);
    return true;
  }

  // -- rendering ---------------------------------------------------------------------

  documentView(): StageDocumentView {
    return this.view;
  }

  renderDocument(ctx: Canvas2D, width: number, height: number, pixelRatio: number, shift?: StageViewShift): void {
    const sheet = this.sheet();
    const project = this.host.getProject();
    const theme = this.host.getTheme();
    if (!sheet) {
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, width, height);
      return;
    }
    renderSheet(ctx, project, sheet, this.host.getLibrary(), {
      view: shift ? { ...this.view, offsetX: this.view.offsetX + shift.x, offsetY: this.view.offsetY + shift.y } : this.view,
      width,
      height,
      pixelRatio,
      theme,
      selection: new Set(this.host.getSelection().map((item) => `${item.kind}:${item.id}`)),
      showGrid: project.schematic.settings.showGrid,
      gridSize: project.schematic.settings.gridSize,
      markers: this.host.getMarkers(),
    });
  }

  renderOverlay(ctx: Canvas2D, width: number, height: number, pixelRatio: number): void {
    const theme = this.host.getTheme();
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const { view } = this;
    ctx.setTransform(pixelRatio * view.scale, 0, 0, pixelRatio * view.scale, pixelRatio * view.offsetX, pixelRatio * view.offsetY);
    const pixel = 1 / view.scale;
    const index = this.index();
    const sheet = this.sheet();
    const live = this.host.getLive?.() ?? null;
    const probes = this.host.getProbes?.() ?? [];
    if (sheet && (live || probes.length > 0)) {
      renderLive(ctx, this.host.getProject(), sheet, this.host.getLibrary(), {
        live,
        display: this.host.getLiveDisplay?.() ?? DEFAULT_LIVE_DISPLAY,
        probes,
        hovered: this.hovered,
        theme,
        locale: this.host.getLocale?.() ?? 'tr',
        time: performance.now(),
        pixel,
      });
    }
    // Wire in progress.
    if (this.tool === 'wire' && this.wirePoints.length > 0) {
      const target = this.snap?.point ?? this.cursorDoc;
      const last = this.wirePoints[this.wirePoints.length - 1] as Vec2;
      const bends = orthogonalBends(last, target, Math.abs(target.x - last.x) >= Math.abs(target.y - last.y));
      ctx.strokeStyle = theme.wire;
      ctx.lineWidth = Math.max(0.25, pixel * 1.5);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      [...this.wirePoints, ...bends, target].forEach((point, pointIndex) => {
        if (pointIndex === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.stroke();
    }
    // Snap marker.
    if (this.snap) {
      const electrical = this.snap.target !== 'grid';
      ctx.strokeStyle = electrical ? theme.accent : theme.textMuted;
      ctx.lineWidth = Math.max(0.15, pixel * 1.5);
      const size = electrical ? 1.2 : 0.7;
      ctx.strokeRect(this.snap.point.x - size, this.snap.point.y - size, size * 2, size * 2);
    }
    // Symbol about to be placed.
    if (this.tool === 'place' && this.placing) {
      const definition = this.host.getLibrary().symbolForDefinition(this.placing.definitionId);
      const unit = definition?.units[0];
      if (unit) {
        const at = this.snapped(this.cursorDoc);
        const placement = { x: at.x, y: at.y, rotation: this.placing.rotation, mirror: this.placing.mirror };
        const body = unitBounds(unit).body;
        const corners = [
          symbolToSheet(body.minX, body.minY, placement),
          symbolToSheet(body.maxX, body.minY, placement),
          symbolToSheet(body.maxX, body.maxY, placement),
          symbolToSheet(body.minX, body.maxY, placement),
        ];
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.2, pixel * 1.5);
        ctx.setLineDash([pixel * 4, pixel * 3]);
        ctx.beginPath();
        corners.forEach((corner, cornerIndex) => {
          if (cornerIndex === 0) {
            ctx.moveTo(corner.x, corner.y);
          } else {
            ctx.lineTo(corner.x, corner.y);
          }
        });
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = theme.accent;
        for (const pin of unit.pins) {
          const position = symbolToSheet(pin.x, pin.y, placement);
          ctx.fillRect(position.x - 0.4, position.y - 0.4, 0.8, 0.8);
        }
        ctx.font = `2px ${UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(definition.name.tr, at.x, Math.min(...corners.map((corner) => corner.y)) - 1);
      }
    }
    // Drag feedback.
    const drag = this.drag;
    if (drag && drag.moved && index && sheet) {
      if (drag.kind === 'box') {
        const left = drag.currentDoc.x >= drag.startDoc.x;
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = pixel;
        ctx.setLineDash(left ? [] : [pixel * 4, pixel * 3]);
        ctx.strokeRect(drag.startDoc.x, drag.startDoc.y, drag.currentDoc.x - drag.startDoc.x, drag.currentDoc.y - drag.startDoc.y);
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = theme.accent;
        ctx.fillRect(drag.startDoc.x, drag.startDoc.y, drag.currentDoc.x - drag.startDoc.x, drag.currentDoc.y - drag.startDoc.y);
        ctx.globalAlpha = 1;
      } else if (drag.kind === 'move') {
        const grid = this.grid();
        const dx = grid > 0 ? snapToGrid(drag.currentDoc.x - drag.startDoc.x, grid) : drag.currentDoc.x - drag.startDoc.x;
        const dy = grid > 0 ? snapToGrid(drag.currentDoc.y - drag.startDoc.y, grid) : drag.currentDoc.y - drag.startDoc.y;
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.2, pixel * 1.5);
        ctx.setLineDash([pixel * 4, pixel * 3]);
        const library = this.host.getLibrary();
        for (const item of this.host.getSelection()) {
          let rect: Rect | null = null;
          if (item.kind === 'symbol') {
            const symbol = index.symbols.get(item.id);
            const unit = symbol ? library.getSymbol(symbol.symbolId)?.units[symbol.unit] : undefined;
            rect = symbol && unit ? placedBounds(symbol, unit, true) : null;
          } else if (item.kind === 'label') {
            const label = index.labels.get(item.id);
            rect = label ? labelBounds(label) : null;
          } else if (item.kind === 'port') {
            const port = index.ports.get(item.id);
            rect = port ? portBounds(port) : null;
          } else if (item.kind === 'text') {
            const text = sheet.texts.find((entry) => entry.id === item.id);
            rect = text ? textBounds(text) : null;
          } else if (item.kind === 'junction') {
            const junction = index.junctions.get(item.id);
            rect = junction ? { minX: junction.x - 0.8, minY: junction.y - 0.8, maxX: junction.x + 0.8, maxY: junction.y + 0.8 } : null;
          } else if (item.kind === 'wire') {
            const wire = index.wires.get(item.id);
            const polyline = wire ? wirePolyline(index, wire) : null;
            if (polyline) {
              ctx.beginPath();
              polyline.forEach((point, pointIndex) => {
                if (pointIndex === 0) {
                  ctx.moveTo(point.x + dx, point.y + dy);
                } else {
                  ctx.lineTo(point.x + dx, point.y + dy);
                }
              });
              ctx.stroke();
            }
          }
          if (rect) {
            ctx.strokeRect(rect.minX + dx, rect.minY + dy, rect.maxX - rect.minX, rect.maxY - rect.minY);
          }
        }
        ctx.setLineDash([]);
      }
    }
  }
}
