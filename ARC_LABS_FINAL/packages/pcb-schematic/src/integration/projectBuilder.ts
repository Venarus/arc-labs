/**
 * Scripting helper that drives the same operations as the interactive editors.
 * It is used to build the reproducible example projects, the benchmarks and
 * many tests – and it doubles as a compact example of the public API.
 */
import { autoroute, type AutorouteOptions, type AutorouteResult } from '../autorouting/autorouter';
import { buildZoneFillCommand, fillZonesSync } from '../copper-zones/zoneFill';
import { runDrc, type DrcResult } from '../drc/drc';
import { runErc, type ErcResult } from '../erc/erc';
import { exportManufacturing, type ManufacturingExportSettings, type ManufacturingPackage } from '../export/manufacturing';
import { createDefaultFootprintLibrary, type FootprintLibrary } from '../footprints/registry';
import { pinKey, createSequentialIdGenerator, type IdGenerator } from '../shared/ids';
import { applyCommand } from '../shared/applyCommand';
import type { EditCommand } from '../shared/commands';
import { ModuleError } from '../shared/errors';
import { nmToMm } from '../shared/units';
import type { BoardSide, ComponentInstance, CopperLayerId, Id, Net, Project, Rotation90, Vec2 } from '../shared/types';
import { createDefaultSymbolLibrary, type SymbolLibrary } from '../symbols/registry';
import { flattenPcb } from '../pcb/flatten';
import { createEmptyProject } from '../pcb/model';
import {
  addCopper,
  addHole,
  addPcbText,
  addZone,
  buildAutorouteCommand,
  placeFootprint,
  setBoardRectangle,
  setStackup,
  type PcbContext,
} from '../pcb/operations';
import { indexSheet } from '../schematic/model';
import {
  addWire,
  moveItems,
  placeComponent,
  placeJunction,
  placeLabel,
  placePowerPort,
  placeText,
  toggleNoConnect,
  type EditContext,
} from '../schematic/operations';

export interface BuilderOptions {
  /** Prefix of the deterministic identifiers. */
  idNamespace?: string;
  symbols?: SymbolLibrary;
  footprints?: FootprintLibrary;
}

export class ProjectBuilder {
  project: Project;
  readonly symbols: SymbolLibrary;
  readonly footprints: FootprintLibrary;
  readonly idGenerator: IdGenerator;
  sheetId: Id;

  constructor(name: string, options: BuilderOptions = {}) {
    this.idGenerator = createSequentialIdGenerator(options.idNamespace ?? '');
    this.symbols = options.symbols ?? createDefaultSymbolLibrary();
    this.footprints = options.footprints ?? createDefaultFootprintLibrary();
    this.project = createEmptyProject(this.idGenerator, name);
    this.sheetId = (this.project.schematic.sheets[0] as { id: Id }).id;
  }

  get schematicContext(): EditContext {
    return { library: this.symbols, idGenerator: this.idGenerator };
  }

  get pcbContext(): PcbContext {
    return { symbols: this.symbols, footprints: this.footprints, idGenerator: this.idGenerator };
  }

  apply(command: EditCommand): this {
    this.project = applyCommand(this.project, command).project;
    return this;
  }

  component(reference: string): ComponentInstance {
    const found = this.project.components.find((component) => component.reference === reference);
    if (!found) {
      throw new ModuleError('UNKNOWN_COMPONENT', `No component with reference "${reference}"`);
    }
    return found;
  }

  net(name: string): Net {
    const found = this.project.nets.find((net) => net.name === name);
    if (!found) {
      throw new ModuleError('INVALID_COMMAND', `No net named "${name}"`);
    }
    return found;
  }

  /** Net that contains a pin given as "R1.2". */
  netOfPin(pinRef: string): Net | undefined {
    const { componentId, pinId } = this.parsePin(pinRef);
    return this.project.nets.find((net) => net.pins.some((pin) => pin.componentId === componentId && pin.pinId === pinId));
  }

  private parsePin(pinRef: string): { componentId: Id; pinId: string } {
    const dot = pinRef.indexOf('.');
    if (dot < 0) {
      throw new ModuleError('INVALID_COMMAND', `Pin reference "${pinRef}" must look like "R1.2"`);
    }
    return { componentId: this.component(pinRef.slice(0, dot)).id, pinId: pinRef.slice(dot + 1) };
  }

  /** Sheet position of a pin given as "R1.2". */
  pin(pinRef: string): Vec2 {
    const { componentId, pinId } = this.parsePin(pinRef);
    for (const sheet of this.project.schematic.sheets) {
      const placed = indexSheet(sheet, this.symbols).pins.get(pinKey(componentId, pinId));
      if (placed) {
        return { x: placed.x, y: placed.y };
      }
    }
    throw new ModuleError('INVALID_COMMAND', `Pin "${pinRef}" is not on the schematic`);
  }

  private point(target: string | Vec2): Vec2 {
    return typeof target === 'string' ? this.pin(target) : target;
  }

  // -- schematic --------------------------------------------------------------------

  place(
    definitionId: string,
    reference: string,
    x: number,
    y: number,
    options: { value?: string; rotation?: Rotation90; mirror?: boolean; footprintId?: string | null } = {},
  ): this {
    const result = placeComponent(this.project, this.schematicContext, {
      sheetId: this.sheetId,
      definitionId,
      reference,
      x,
      y,
      rotation: options.rotation ?? 0,
      mirror: options.mirror ?? false,
      value: options.value,
      footprintId: options.footprintId,
    });
    return this.apply(result.command);
  }

  /** Moves one unit of a multi-unit symbol (0 = first unit) so that its origin lands on (x, y). */
  unit(reference: string, unitIndex: number, x: number, y: number): this {
    const component = this.component(reference);
    const sheet = this.project.schematic.sheets.find((entry) => entry.id === this.sheetId);
    const symbol = sheet?.symbols.find((entry) => entry.componentId === component.id && entry.unit === unitIndex);
    if (!symbol) {
      throw new ModuleError('INVALID_COMMAND', `Component "${reference}" has no unit ${unitIndex} on this sheet`);
    }
    const result = moveItems(this.project, this.schematicContext, {
      sheetId: this.sheetId,
      items: [{ kind: 'symbol', id: symbol.id }],
      dx: x - symbol.x,
      dy: y - symbol.y,
    });
    return this.apply(result.command);
  }

  /**
   * Draws a wire between two pins / points. Without `bends` an orthogonal path
   * with at most one corner is chosen (`first` selects the first leg).
   */
  wire(from: string | Vec2, to: string | Vec2, options: { bends?: Vec2[]; first?: 'horizontal' | 'vertical' } = {}): this {
    const start = this.point(from);
    const end = this.point(to);
    let bends = options.bends;
    if (!bends) {
      if (start.x === end.x || start.y === end.y) {
        bends = [];
      } else {
        bends = (options.first ?? 'horizontal') === 'horizontal' ? [{ x: end.x, y: start.y }] : [{ x: start.x, y: end.y }];
      }
    }
    const result = addWire(this.project, this.schematicContext, { sheetId: this.sheetId, points: [start, ...bends, end] });
    return this.apply(result.command);
  }

  /**
   * Ground symbol wired to a pin; the symbol sits at pin + (dx, dy). `first`
   * selects the first leg of the connecting wire when it needs a corner.
   */
  ground(at: string | Vec2, dx = 0, dy = 5, name = 'GND', first: 'horizontal' | 'vertical' = 'vertical'): this {
    const origin = this.point(at);
    const position = { x: origin.x + dx, y: origin.y + dy };
    this.apply(
      placePowerPort(this.project, this.schematicContext, { sheetId: this.sheetId, x: position.x, y: position.y, netName: name, style: 'ground' }).command,
    );
    return dx === 0 && dy === 0 ? this : this.wire(origin, position, { first });
  }

  /** Supply symbol wired to a pin; the symbol sits at pin + (dx, dy). */
  supply(name: string, at: string | Vec2, dx = 0, dy = -5, first: 'horizontal' | 'vertical' = 'vertical'): this {
    const origin = this.point(at);
    const position = { x: origin.x + dx, y: origin.y + dy };
    this.apply(
      placePowerPort(this.project, this.schematicContext, { sheetId: this.sheetId, x: position.x, y: position.y, netName: name, style: 'supply' }).command,
    );
    return dx === 0 && dy === 0 ? this : this.wire(origin, position, { first });
  }

  label(name: string, at: string | Vec2, dx = 5, dy = 0, scope: 'local' | 'global' = 'local'): this {
    const origin = this.point(at);
    const position = { x: origin.x + dx, y: origin.y + dy };
    this.apply(placeLabel(this.project, this.schematicContext, { sheetId: this.sheetId, x: position.x, y: position.y, name, scope }).command);
    return dx === 0 && dy === 0 ? this : this.wire(origin, position);
  }

  junction(x: number, y: number): this {
    return this.apply(placeJunction(this.project, this.schematicContext, { sheetId: this.sheetId, x, y }).command);
  }

  noConnect(pinRef: string): this {
    const { componentId, pinId } = this.parsePin(pinRef);
    return this.apply(toggleNoConnect(this.project, this.schematicContext, { sheetId: this.sheetId, componentId, pinId }).command);
  }

  note(text: string, x: number, y: number, size = 2.5): this {
    return this.apply(placeText(this.project, this.schematicContext, { sheetId: this.sheetId, x, y, text, size }).command);
  }

  // -- PCB --------------------------------------------------------------------------

  board(width: number, height: number, x = 0, y = 0): this {
    return this.apply(setBoardRectangle(this.project, x, y, width, height));
  }

  stackup(layers: CopperLayerId[]): this {
    return this.apply(setStackup(this.project, layers));
  }

  footprint(reference: string, x: number, y: number, rotation = 0, side: BoardSide = 'top'): this {
    const component = this.component(reference);
    return this.apply(placeFootprint(this.project, this.pcbContext, { componentId: component.id, x, y, rotation, side }).command);
  }

  /** Board position of the pad that carries a pin given as "R1.2" (first pad of that pin). */
  pad(pinRef: string): Vec2 {
    const { componentId, pinId } = this.parsePin(pinRef);
    const found = flattenPcb(this.project, this.footprints, this.symbols).pads.find((pad) => pad.componentId === componentId && pad.pinId === pinId);
    if (!found) {
      throw new ModuleError('INVALID_COMMAND', `Pin "${pinRef}" has no pad on the board`);
    }
    return { x: nmToMm(found.x), y: nmToMm(found.y) };
  }

  /** Manual track through the given points on one layer. */
  track(netName: string, layer: CopperLayerId, points: Vec2[], width?: number): this {
    const net = this.net(netName);
    const tracks = [];
    for (let index = 0; index + 1 < points.length; index += 1) {
      const a = points[index] as Vec2;
      const b = points[index + 1] as Vec2;
      tracks.push({ netId: net.id, layer, width: width ?? this.project.pcb.rules.defaultTrackWidth, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
    return this.apply(addCopper(this.project, this.pcbContext, { tracks, vias: [] }).command);
  }

  via(netName: string, x: number, y: number): this {
    const net = this.net(netName);
    const { rules } = this.project.pcb;
    return this.apply(
      addCopper(this.project, this.pcbContext, {
        tracks: [],
        vias: [{ netId: net.id, x, y, diameter: rules.defaultViaDiameter, drill: rules.defaultViaDrill }],
      }).command,
    );
  }

  zone(netName: string, layer: CopperLayerId, outline: Vec2[], options: { thermalRelief?: boolean; clearance?: number; priority?: number } = {}): this {
    const net = this.net(netName);
    return this.apply(addZone(this.project, this.pcbContext, { netId: net.id, layer, outline, name: netName, ...options }).command);
  }

  hole(x: number, y: number, diameter = 3.2): this {
    return this.apply(addHole(this.project, this.pcbContext, { x, y, diameter }).command);
  }

  silk(text: string, x: number, y: number, size = 1.2, side: BoardSide = 'top'): this {
    return this.apply(addPcbText(this.project, this.pcbContext, { layer: side === 'top' ? 'top_silk' : 'bottom_silk', text, x, y, size }).command);
  }

  fillZones(): this {
    const outcome = fillZonesSync(this.project, this.footprints, this.symbols);
    return this.apply(buildZoneFillCommand(this.project, outcome.fills));
  }

  /** Runs the autorouter and applies whatever it could route. */
  async autoroute(options: AutorouteOptions = {}): Promise<AutorouteResult> {
    const result = await autoroute(this.project, this.footprints, this.symbols, options);
    this.apply(buildAutorouteCommand(this.project, this.pcbContext, result).command);
    return result;
  }

  erc(): ErcResult {
    return runErc(this.project, this.symbols, { footprints: this.footprints });
  }

  drc(): DrcResult {
    return runDrc(this.project, this.footprints, this.symbols);
  }

  export(settings: ManufacturingExportSettings = {}): ManufacturingPackage {
    return exportManufacturing(this.project, this.footprints, this.symbols, settings);
  }
}
