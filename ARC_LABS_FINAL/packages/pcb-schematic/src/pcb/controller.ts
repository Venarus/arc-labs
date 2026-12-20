/**
 * Interaction logic of the PCB editor: selection, placement edits, board
 * outline, manual routing, vias, zones, measuring. DOM-free like the schematic
 * controller.
 */
import type { FootprintLibrary } from '../footprints/registry';
import { fitView, screenToDocument, zoomAt, type ViewTransform } from '../geometry/transform';
import { nextCopperLayer, type LayerViewState } from '../layers/layers';
import { findRouteStart, RouteSession, type RouteMode, type RoutePreview } from '../routing/routeSession';
import type { EditCommand } from '../shared/commands';
import type { IdGenerator } from '../shared/ids';
import { UI_FONT, type Canvas2D, type EdaTheme } from '../shared/theme';
import { formatMm, quantizeMm, snapToGrid } from '../shared/units';
import type { CopperLayerId, Id, Project, SelectionItem, Vec2 } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import type { StageController, StageDocumentView, StageHost, StageKeyEvent, StagePointerEvent, StageViewShift, StageWheelEvent } from '../ui/stage';
import { copperConnectivity } from './connectivity';
import { flattenPcb, type FlatPcb } from './flatten';
import { hitTestPcb, pcbItemsInRect } from './hitTest';
import { boardBounds } from './model';
import {
  addCopper,
  addCutout,
  addHole,
  addPcbText,
  addVia,
  addZone,
  deletePcbItems,
  duplicatePcbItems,
  flipFootprints,
  movePcbItems,
  moveTrackEnd,
  rotateFootprints,
  setBoardOutline,
  setBoardRectangle,
  type PcbContext,
} from './operations';
import { renderPcb, type PcbMarker } from './render';

export type PcbTool = 'select' | 'route' | 'via' | 'outline_rect' | 'outline_polygon' | 'zone' | 'cutout' | 'measure' | 'hole' | 'text';

export interface PcbControllerHost extends StageHost {
  getProject(): Project;
  getSymbols(): SymbolLibrary;
  getFootprints(): FootprintLibrary;
  getIdGenerator(): IdGenerator;
  getSelection(): readonly SelectionItem[];
  getTheme(): EdaTheme;
  getLayers(): LayerViewState;
  getMarkers(): readonly PcbMarker[];
  getGrid(): number;
  getTrackWidth(): number;
  getRouteMode(): RouteMode;
  /** Net used for new zones and free vias. */
  getActiveNetId(): Id | null;
  showRatsnest(): boolean;
  isFlipped(): boolean;
  isReadOnly(): boolean;
  emitCommand(command: EditCommand): void;
  setSelection(items: SelectionItem[]): void;
  setTool(tool: PcbTool): void;
  setActiveLayer(layer: CopperLayerId): void;
  requestUndo(): void;
  requestRedo(): void;
  promptText(kind: 'silk', initial: string): string | null;
  activate(item: SelectionItem): void;
  status(text: string): void;
  /** Position of the pointer on the board in millimetres (snapped to the grid where a tool snaps), or null when it left. */
  cursor?(point: Vec2 | null): void;
}

interface DragState {
  kind: 'move' | 'box' | 'pan' | 'rect' | 'track_end';
  startScreen: Vec2;
  startDoc: Vec2;
  currentDoc: Vec2;
  moved: boolean;
  view: ViewTransform;
  trackEnd?: { trackId: Id; end: 'start' | 'end' };
}

const HIT_PX = 6;
const TRACK_WIDTHS = [0.2, 0.25, 0.4, 0.6, 0.8, 1.0];

export class PcbController implements StageController {
  view: ViewTransform = { scale: 8, offsetX: 40, offsetY: 40 };
  tool: PcbTool = 'select';
  private readonly host: PcbControllerHost;
  private width = 0;
  private height = 0;
  private fitted = false;
  private drag: DragState | null = null;
  private cursorDoc: Vec2 = { x: 0, y: 0 };
  private session: RouteSession | null = null;
  private preview: RoutePreview | null = null;
  private polygon: Vec2[] = [];
  private measure: { from: Vec2; to: Vec2 | null } | null = null;
  private spaceDown = false;
  private routeWidth: number | null = null;

  constructor(host: PcbControllerHost) {
    this.host = host;
  }

  // -- helpers -------------------------------------------------------------------

  private context(): PcbContext {
    return { symbols: this.host.getSymbols(), footprints: this.host.getFootprints(), idGenerator: this.host.getIdGenerator() };
  }

  private flat(): FlatPcb {
    return flattenPcb(this.host.getProject(), this.host.getFootprints(), this.host.getSymbols());
  }

  private toDoc(event: { x: number; y: number }): Vec2 {
    return screenToDocument({ x: event.x, y: event.y }, this.view);
  }

  private snapped(point: Vec2): Vec2 {
    const grid = this.host.getGrid();
    return grid > 0 ? { x: snapToGrid(point.x, grid), y: snapToGrid(point.y, grid) } : { x: quantizeMm(point.x), y: quantizeMm(point.y) };
  }

  private emit(command: EditCommand): void {
    if (this.host.isReadOnly() || (command.type === 'batch' && command.commands.length === 0)) {
      return;
    }
    this.host.emitCommand(command);
  }

  private guard(action: () => void): void {
    try {
      action();
    } catch (error) {
      this.host.status(error instanceof Error ? error.message : String(error));
    }
  }

  setTool(tool: PcbTool): void {
    this.tool = tool;
    this.session = null;
    this.preview = null;
    this.polygon = [];
    this.drag = null;
    if (tool !== 'measure') {
      this.measure = null;
    }
    this.host.requestRender('overlay');
  }

  zoomToFit(): void {
    const bounds = boardBounds(this.host.getProject().pcb) ?? { minX: 0, minY: 0, maxX: 50, maxY: 40 };
    const flipped = this.host.isFlipped();
    this.view = fitView(
      { minX: bounds.minX - 4, minY: bounds.minY - 4, maxX: bounds.maxX + 4, maxY: bounds.maxY + 16 },
      this.width,
      this.height,
      24,
      flipped,
    );
    this.host.requestRender('view');
  }

  focusOn(point: Vec2, scale = 24): void {
    const flipped = this.host.isFlipped();
    this.view = { scale, offsetX: this.width / 2 - (flipped ? -point.x : point.x) * scale, offsetY: this.height / 2 - point.y * scale, flipped };
    this.host.requestRender('view');
  }

  /** Called by the host when the "view from bottom" option changes. */
  syncFlip(): void {
    if ((this.view.flipped ?? false) !== this.host.isFlipped()) {
      this.zoomToFit();
    }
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
    return this.tool === 'select' ? 'default' : 'crosshair';
  }

  /** True while a route is being drawn (the host shows routing hints). */
  isRouting(): boolean {
    return this.session !== null;
  }

  // -- pointer ---------------------------------------------------------------------

  pointerDown(event: StagePointerEvent): void {
    const doc = this.toDoc(event);
    this.cursorDoc = doc;
    if (event.button === 1 || event.button === 2 || this.spaceDown) {
      this.drag = { kind: 'pan', startScreen: { x: event.x, y: event.y }, startDoc: doc, currentDoc: doc, moved: false, view: { ...this.view } };
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const project = this.host.getProject();
    const tolerance = HIT_PX / this.view.scale;
    const start = (kind: DragState['kind']): DragState => ({
      kind,
      startScreen: { x: event.x, y: event.y },
      startDoc: doc,
      currentDoc: doc,
      moved: false,
      view: this.view,
    });
    switch (this.tool) {
      case 'select': {
        const flat = this.flat();
        const selection = [...this.host.getSelection()];
        // Dragging the end of the single selected track reshapes it.
        if (selection.length === 1 && selection[0]?.kind === 'track') {
          const track = project.pcb.tracks.find((entry) => entry.id === selection[0]?.id);
          if (track) {
            const reach = Math.max(tolerance, track.width / 2);
            const nearStart = Math.hypot(doc.x - track.x1, doc.y - track.y1) <= reach;
            const nearEnd = Math.hypot(doc.x - track.x2, doc.y - track.y2) <= reach;
            if (nearStart || nearEnd) {
              this.drag = { ...start('track_end'), trackEnd: { trackId: track.id, end: nearStart ? 'start' : 'end' } };
              break;
            }
          }
        }
        const hit = hitTestPcb(flat, project.pcb, doc, tolerance, this.host.getLayers());
        if (hit) {
          const already = selection.some((item) => item.kind === hit.kind && item.id === hit.id);
          if (event.shiftKey) {
            this.host.setSelection(already ? selection.filter((item) => !(item.kind === hit.kind && item.id === hit.id)) : [...selection, hit]);
          } else if (!already) {
            this.host.setSelection([hit]);
          }
          this.drag = start('move');
        } else {
          if (!event.shiftKey) {
            this.host.setSelection([]);
          }
          this.drag = start('box');
        }
        break;
      }
      case 'route':
        this.routeClick(doc, tolerance);
        break;
      case 'via': {
        const flat = this.flat();
        const origin = findRouteStart(flat, doc, this.host.getLayers().active, tolerance);
        const netId = origin?.netId ?? this.host.getActiveNetId();
        if (!netId) {
          this.host.status('pcb.status.viaNeedsNet');
          break;
        }
        const at = origin ? { x: origin.x, y: origin.y } : this.snapped(doc);
        this.guard(() => this.emit(addVia(project, this.context(), { netId, x: at.x, y: at.y }).command));
        break;
      }
      case 'outline_rect':
        this.drag = { ...start('rect'), startDoc: this.snapped(doc) };
        break;
      case 'outline_polygon':
      case 'zone':
      case 'cutout':
        this.polygon.push(this.snapped(doc));
        break;
      case 'measure':
        this.measure = this.measure && this.measure.to === null ? { from: this.measure.from, to: this.snapped(doc) } : { from: this.snapped(doc), to: null };
        break;
      case 'hole': {
        const at = this.snapped(doc);
        this.guard(() => this.emit(addHole(project, this.context(), { x: at.x, y: at.y, diameter: 3.2 }).command));
        break;
      }
      case 'text': {
        const text = this.host.promptText('silk', '');
        if (text && text.trim() !== '') {
          const at = this.snapped(doc);
          this.guard(() => this.emit(addPcbText(project, this.context(), { layer: 'top_silk', text: text.trim(), x: at.x, y: at.y }).command));
        }
        break;
      }
      default:
        break;
    }
    this.host.requestRender('overlay');
  }

  private routeClick(doc: Vec2, tolerance: number): void {
    const project = this.host.getProject();
    if (!this.session) {
      const flat = this.flat();
      const origin = findRouteStart(flat, doc, this.host.getLayers().active, tolerance);
      if (!origin) {
        this.host.status('pcb.status.routeNeedsNet');
        return;
      }
      const { rules, stackup } = project.pcb;
      this.session = new RouteSession(flat, rules, stackup, origin, {
        width: this.routeWidth ?? this.host.getTrackWidth(),
        viaDiameter: rules.defaultViaDiameter,
        viaDrill: rules.defaultViaDrill,
        mode: this.host.getRouteMode(),
        grid: this.host.getGrid(),
      });
      if (origin.layer !== this.host.getLayers().active) {
        this.host.setActiveLayer(origin.layer);
      }
      this.preview = this.session.preview(doc, tolerance);
      return;
    }
    const added = this.session.addCorner(doc, tolerance);
    if (!added) {
      this.host.status('pcb.status.routeBlocked');
    }
    if (this.session.finished) {
      this.finishRoute();
    } else {
      this.preview = this.session.preview(doc, tolerance);
    }
  }

  private finishRoute(): void {
    const session = this.session;
    this.session = null;
    this.preview = null;
    if (session && session.hasCopper()) {
      const copper = session.result();
      this.guard(() => this.emit(addCopper(this.host.getProject(), this.context(), copper).command));
    }
    this.host.requestRender('overlay');
  }

  private finishPolygon(): void {
    const points = this.polygon;
    this.polygon = [];
    if (points.length < 3) {
      return;
    }
    const project = this.host.getProject();
    this.guard(() => {
      if (this.tool === 'outline_polygon') {
        this.emit(setBoardOutline(project, points));
      } else if (this.tool === 'cutout') {
        this.emit(addCutout(project, this.context(), points).command);
      } else if (this.tool === 'zone') {
        const netId = this.host.getActiveNetId();
        if (!netId) {
          this.host.status('pcb.status.zoneNeedsNet');
        }
        this.emit(addZone(project, this.context(), { netId, layer: this.host.getLayers().active, outline: points }).command);
      }
    });
    this.host.requestRender('overlay');
  }

  pointerMove(event: StagePointerEvent): void {
    const doc = this.toDoc(event);
    this.cursorDoc = doc;
    this.host.cursor?.(doc);
    if (this.drag) {
      if (Math.hypot(event.x - this.drag.startScreen.x, event.y - this.drag.startScreen.y) > 3) {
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
    if (this.session) {
      this.preview = this.session.preview(doc, HIT_PX / this.view.scale);
    }
    this.host.requestRender('overlay');
  }

  pointerUp(event: StagePointerEvent): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      return;
    }
    const project = this.host.getProject();
    const grid = this.host.getGrid();
    const delta = (): Vec2 => {
      const rawX = drag.currentDoc.x - drag.startDoc.x;
      const rawY = drag.currentDoc.y - drag.startDoc.y;
      return { x: grid > 0 ? snapToGrid(rawX, grid) : quantizeMm(rawX), y: grid > 0 ? snapToGrid(rawY, grid) : quantizeMm(rawY) };
    };
    if (drag.kind === 'move' && drag.moved) {
      const d = delta();
      this.guard(() => this.emit(movePcbItems(project, this.context(), { items: this.host.getSelection(), dx: d.x, dy: d.y }).command));
    } else if (drag.kind === 'track_end' && drag.moved && drag.trackEnd) {
      const at = this.snapped(drag.currentDoc);
      const target = drag.trackEnd;
      this.guard(() => this.emit(moveTrackEnd(project, this.context(), { trackId: target.trackId, end: target.end, x: at.x, y: at.y }).command));
    } else if (drag.kind === 'box' && drag.moved) {
      const rect = {
        minX: Math.min(drag.startDoc.x, drag.currentDoc.x),
        minY: Math.min(drag.startDoc.y, drag.currentDoc.y),
        maxX: Math.max(drag.startDoc.x, drag.currentDoc.x),
        maxY: Math.max(drag.startDoc.y, drag.currentDoc.y),
      };
      const found = pcbItemsInRect(this.flat(), project.pcb, rect);
      const merged = event.shiftKey ? [...this.host.getSelection()] : [];
      for (const item of found) {
        if (!merged.some((entry) => entry.kind === item.kind && entry.id === item.id)) {
          merged.push(item);
        }
      }
      this.host.setSelection(merged);
    } else if (drag.kind === 'rect' && drag.moved) {
      const end = this.snapped(drag.currentDoc);
      const x = Math.min(drag.startDoc.x, end.x);
      const y = Math.min(drag.startDoc.y, end.y);
      const width = Math.abs(end.x - drag.startDoc.x);
      const height = Math.abs(end.y - drag.startDoc.y);
      if (width > 0 && height > 0) {
        this.guard(() => this.emit(setBoardRectangle(project, x, y, width, height)));
      }
    }
    this.host.requestRender('overlay');
  }

  doubleClick(event: StagePointerEvent): void {
    if (this.tool === 'route' && this.session) {
      this.finishRoute();
      return;
    }
    if (this.polygon.length >= 3) {
      // The second click of the double-click added a duplicate corner.
      const last = this.polygon[this.polygon.length - 1];
      const previous = this.polygon[this.polygon.length - 2];
      if (last && previous && last.x === previous.x && last.y === previous.y) {
        this.polygon.pop();
      }
      this.finishPolygon();
      return;
    }
    if (this.tool === 'select') {
      const hit = hitTestPcb(this.flat(), this.host.getProject().pcb, this.toDoc(event), HIT_PX / this.view.scale, this.host.getLayers());
      if (hit) {
        this.host.activate(hit);
      }
    }
  }

  wheel(event: StageWheelEvent): void {
    const factor = Math.exp(-event.deltaY * 0.0015);
    this.view = zoomAt(this.view, { x: event.x, y: event.y }, factor, 0.5, 400);
    this.host.requestRender('view');
  }

  // -- keyboard ----------------------------------------------------------------------

  keyDown(event: StageKeyEvent): boolean {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === ' ') {
      this.spaceDown = true;
      return true;
    }
    const project = this.host.getProject();
    const selection = this.host.getSelection();
    const footprintIds = selection.filter((item) => item.kind === 'footprint').map((item) => item.id);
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
        case 'd': {
          const step = this.host.getGrid() > 0 ? this.host.getGrid() * 2 : 2.54;
          const result = duplicatePcbItems(project, this.context(), { items: selection, dx: step, dy: step });
          this.emit(result.command);
          if (result.skippedFootprints > 0) {
            this.host.status('pcb.status.footprintsNotDuplicated');
          }
          if (result.created.length > 0) {
            this.host.setSelection(result.created);
          }
          return true;
        }
        default:
          return false;
      }
    }
    switch (key) {
      case 'Escape':
        if (this.session) {
          this.session = null;
          this.preview = null;
        } else if (this.polygon.length > 0) {
          this.polygon = [];
        } else if (this.measure) {
          this.measure = null;
        } else if (this.tool !== 'select') {
          this.host.setTool('select');
        } else {
          this.host.setSelection([]);
        }
        this.host.requestRender('overlay');
        return true;
      case 'Enter':
        if (this.session) {
          this.finishRoute();
          return true;
        }
        if (this.polygon.length >= 3) {
          this.finishPolygon();
          return true;
        }
        return false;
      case 'Backspace':
        if (this.session) {
          if (!this.session.undoStep()) {
            this.session = null;
            this.preview = null;
          } else {
            this.preview = this.session.preview(this.cursorDoc, HIT_PX / this.view.scale);
            this.host.setActiveLayer(this.session.layer);
          }
          this.host.requestRender('overlay');
          return true;
        }
        if (this.polygon.length > 0) {
          this.polygon.pop();
          this.host.requestRender('overlay');
          return true;
        }
        return this.deleteSelection();
      case 'Delete':
        return this.deleteSelection();
      case 'v':
        if (this.session) {
          const outcome = this.session.addVia();
          if (!outcome.ok) {
            this.host.status('pcb.status.viaBlocked');
          } else {
            this.host.setActiveLayer(this.session.layer);
          }
          this.preview = this.session.preview(this.cursorDoc, HIT_PX / this.view.scale);
          this.host.requestRender('overlay');
          return true;
        }
        this.host.setTool('via');
        return true;
      case '/':
        if (this.session) {
          this.session.toggleCorner();
          this.preview = this.session.preview(this.cursorDoc, HIT_PX / this.view.scale);
          this.host.requestRender('overlay');
          return true;
        }
        return false;
      case 'w':
        if (this.session) {
          const current = TRACK_WIDTHS.findIndex((width) => width >= this.session!.width - 1e-9);
          const next = TRACK_WIDTHS[(current + 1) % TRACK_WIDTHS.length] as number;
          this.session.setWidth(next);
          this.routeWidth = next;
          this.preview = this.session.preview(this.cursorDoc, HIT_PX / this.view.scale);
          this.host.requestRender('overlay');
          return true;
        }
        return false;
      case 'r':
        if (footprintIds.length > 0) {
          this.emit(rotateFootprints(project, this.context(), { ids: footprintIds, delta: event.shiftKey ? -90 : 90 }).command);
          return true;
        }
        return false;
      case 'f':
        if (footprintIds.length > 0) {
          this.emit(flipFootprints(project, this.context(), { ids: footprintIds }).command);
        } else {
          this.zoomToFit();
        }
        return true;
      case 'x':
        this.host.setTool('route');
        return true;
      case 's':
        this.host.setTool('select');
        return true;
      case 'm':
        this.host.setTool('measure');
        return true;
      case '+':
      case '-': {
        const layers = this.host.getLayers();
        this.host.setActiveLayer(nextCopperLayer(project.pcb.stackup, layers.active));
        return true;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (selection.length === 0) {
          return false;
        }
        const step = this.host.getGrid() > 0 ? this.host.getGrid() : 0.254;
        const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
        const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
        this.emit(movePcbItems(project, this.context(), { items: selection, dx: this.view.flipped ? -dx : dx, dy }).command);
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
    const selection = this.host.getSelection();
    if (selection.length === 0) {
      return false;
    }
    this.emit(deletePcbItems(this.host.getProject(), this.context(), { items: selection }).command);
    this.host.setSelection([]);
    return true;
  }

  // -- rendering -----------------------------------------------------------------------

  documentView(): StageDocumentView {
    return { ...this.view, flipped: this.host.isFlipped() };
  }

  renderDocument(ctx: Canvas2D, width: number, height: number, pixelRatio: number, shift?: StageViewShift): void {
    const project = this.host.getProject();
    const flat = this.flat();
    const ratsnest = this.host.showRatsnest() ? copperConnectivity(flat) : null;
    this.view = { ...this.view, flipped: this.host.isFlipped() };
    renderPcb(ctx, project, flat, ratsnest, this.host.getFootprints(), {
      view: shift ? { ...this.view, offsetX: this.view.offsetX + shift.x, offsetY: this.view.offsetY + shift.y } : this.view,
      width,
      height,
      pixelRatio,
      theme: this.host.getTheme(),
      layers: this.host.getLayers(),
      selection: new Set(this.host.getSelection().map((item) => `${item.kind}:${item.id}`)),
      showGrid: true,
      gridSize: this.host.getGrid() > 0 ? this.host.getGrid() : 1.27,
      showRatsnest: this.host.showRatsnest(),
      ratsnestNetId: this.host.getActiveNetId(),
      markers: this.host.getMarkers(),
    });
  }

  renderOverlay(ctx: Canvas2D, width: number, height: number, pixelRatio: number): void {
    const theme = this.host.getTheme();
    const layers = this.host.getLayers();
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const { view } = this;
    const mirror = view.flipped ? -1 : 1;
    ctx.setTransform(pixelRatio * view.scale * mirror, 0, 0, pixelRatio * view.scale, pixelRatio * view.offsetX, pixelRatio * view.offsetY);
    const pixel = 1 / view.scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Route in progress: committed copper, then the candidate segments.
    if (this.session) {
      for (const track of this.session.pendingTracks) {
        ctx.strokeStyle = layers.colors[track.layer];
        ctx.lineWidth = Math.max(track.width, pixel);
        ctx.beginPath();
        ctx.moveTo(track.x1, track.y1);
        ctx.lineTo(track.x2, track.y2);
        ctx.stroke();
      }
      for (const via of this.session.pendingVias) {
        ctx.fillStyle = theme.via;
        ctx.beginPath();
        ctx.arc(via.x, via.y, via.diameter / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.preview) {
        const blocked = this.preview.blocked;
        for (const track of this.preview.segments) {
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = blocked ? theme.error : layers.colors[track.layer];
          ctx.lineWidth = Math.max(track.width, pixel);
          ctx.beginPath();
          ctx.moveTo(track.x1, track.y1);
          ctx.lineTo(track.x2, track.y2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        // Clearance feedback: mark every spot that is too close.
        for (const hit of this.preview.hits) {
          ctx.strokeStyle = theme.error;
          ctx.lineWidth = Math.max(0.08, pixel * 1.5);
          ctx.beginPath();
          ctx.arc(hit.x, hit.y, Math.max(0.4, pixel * 7), 0, Math.PI * 2);
          ctx.stroke();
        }
        if (this.preview.snap.target) {
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = Math.max(0.08, pixel * 1.5);
          ctx.beginPath();
          ctx.arc(this.preview.snap.x, this.preview.snap.y, Math.max(0.5, pixel * 6), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    // Polygon tools.
    if (this.polygon.length > 0) {
      const cursor = this.snapped(this.cursorDoc);
      ctx.strokeStyle = this.tool === 'zone' ? layers.colors[layers.active] : layers.colors.outline;
      ctx.lineWidth = Math.max(0.12, pixel * 1.5);
      ctx.setLineDash([pixel * 5, pixel * 3]);
      ctx.beginPath();
      [...this.polygon, cursor].forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const drag = this.drag;
    if (drag && drag.moved) {
      if (drag.kind === 'box' || drag.kind === 'rect') {
        const end = drag.kind === 'rect' ? this.snapped(drag.currentDoc) : drag.currentDoc;
        ctx.strokeStyle = drag.kind === 'rect' ? layers.colors.outline : theme.accent;
        ctx.lineWidth = Math.max(0.1, pixel * 1.2);
        ctx.strokeRect(drag.startDoc.x, drag.startDoc.y, end.x - drag.startDoc.x, end.y - drag.startDoc.y);
        if (drag.kind === 'rect') {
          this.label(ctx, `${formatMm(Math.abs(end.x - drag.startDoc.x), 2)} x ${formatMm(Math.abs(end.y - drag.startDoc.y), 2)} mm`, end, theme);
        }
      } else if (drag.kind === 'move') {
        const grid = this.host.getGrid();
        const rawX = drag.currentDoc.x - drag.startDoc.x;
        const rawY = drag.currentDoc.y - drag.startDoc.y;
        const dx = grid > 0 ? snapToGrid(rawX, grid) : rawX;
        const dy = grid > 0 ? snapToGrid(rawY, grid) : rawY;
        const project = this.host.getProject();
        const flat = this.flat();
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = Math.max(0.1, pixel * 1.5);
        ctx.setLineDash([pixel * 4, pixel * 3]);
        for (const item of this.host.getSelection()) {
          if (item.kind === 'footprint') {
            const instance = project.pcb.footprints.find((entry) => entry.id === item.id);
            const definition = flat.footprintDefinitions.get(item.id);
            if (instance && definition) {
              const box = definition.courtyard;
              ctx.save();
              ctx.translate(instance.x + dx, instance.y + dy);
              ctx.rotate((-instance.rotation * Math.PI) / 180);
              ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
              ctx.restore();
            }
          } else if (item.kind === 'track') {
            const track = project.pcb.tracks.find((entry) => entry.id === item.id);
            if (track) {
              ctx.beginPath();
              ctx.moveTo(track.x1 + dx, track.y1 + dy);
              ctx.lineTo(track.x2 + dx, track.y2 + dy);
              ctx.stroke();
            }
          } else if (item.kind === 'via' || item.kind === 'hole') {
            const target = item.kind === 'via' ? project.pcb.vias.find((entry) => entry.id === item.id) : project.pcb.holes.find((entry) => entry.id === item.id);
            if (target) {
              ctx.beginPath();
              ctx.arc(target.x + dx, target.y + dy, 0.6, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
        ctx.setLineDash([]);
      } else if (drag.kind === 'track_end' && drag.trackEnd) {
        const track = this.host.getProject().pcb.tracks.find((entry) => entry.id === drag.trackEnd?.trackId);
        if (track) {
          const at = this.snapped(drag.currentDoc);
          const fixed = drag.trackEnd.end === 'start' ? { x: track.x2, y: track.y2 } : { x: track.x1, y: track.y1 };
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = Math.max(track.width, pixel);
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.moveTo(fixed.x, fixed.y);
          ctx.lineTo(at.x, at.y);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    // Measuring tape.
    if (this.measure) {
      const to = this.measure.to ?? this.snapped(this.cursorDoc);
      const { from } = this.measure;
      ctx.strokeStyle = theme.measure;
      ctx.lineWidth = Math.max(0.08, pixel * 1.5);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      this.label(ctx, `${formatMm(Math.hypot(dx, dy), 3)} mm  (Δx ${formatMm(Math.abs(dx), 3)}, Δy ${formatMm(Math.abs(dy), 3)})`, to, theme);
    }
  }

  private label(ctx: Canvas2D, text: string, at: Vec2, theme: EdaTheme): void {
    const pixel = 1 / this.view.scale;
    ctx.save();
    ctx.translate(at.x, at.y);
    if (this.view.flipped) {
      ctx.scale(-1, 1);
    }
    ctx.font = `${12 * pixel}px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = theme.measure;
    ctx.fillText(text, 8 * pixel, -6 * pixel);
    ctx.restore();
  }
}
