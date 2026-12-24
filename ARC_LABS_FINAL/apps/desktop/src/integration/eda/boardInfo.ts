/** The printed board as other parts of the application need it: its shape, its holes and what stands on it. */
import { footprintToBoard, type FootprintLibrary, type Project as EdaProject } from '@notreda/pcb-schematic';

export interface BoardPartInfo {
  reference: string;
  /** Middle of the body on the board (mm). */
  x: number;
  y: number;
  /** Size of the body as it lies on the board. */
  width: number;
  length: number;
  height: number;
  top: boolean;
  /** What the outside has to reach: a connector at the edge, a lamp from above, a button from above. */
  access: 'side' | 'light' | 'press' | null;
}

export interface BoardInfo {
  name: string;
  /** Corner with the smallest coordinates and size of the board (mm). */
  x: number;
  y: number;
  width: number;
  length: number;
  thickness: number;
  holes: { x: number; y: number; diameter: number }[];
  parts: BoardPartInfo[];
}

export function describeBoard(project: EdaProject, footprints: FootprintLibrary): BoardInfo | null {
  const { board, footprints: placed, holes } = project.pcb;
  if (board.outline.length < 3 || placed.length === 0) return null;
  const xs = board.outline.map((point) => point.x);
  const ys = board.outline.map((point) => point.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const info: BoardInfo = { name: project.name, x, y, width: Math.max(...xs) - x, length: Math.max(...ys) - y, thickness: board.thickness, holes: holes.map((hole) => ({ x: hole.x, y: hole.y, diameter: hole.diameter })), parts: [] };
  for (const placement of placed) {
    const footprint = footprints.get(placement.footprintId);
    if (!footprint) continue;
    // Mounting holes of a module (an Arduino) are holes of the board under it.
    for (const pad of footprint.pads) {
      if (pad.type !== 'npth' || !pad.drill || pad.drill.diameter < 2.4) continue;
      const at = footprintToBoard(pad.x, pad.y, placement);
      info.holes.push({ x: at.x, y: at.y, diameter: pad.drill.diameter });
    }
    const { body } = footprint;
    if (body.shape === 'none') continue;
    const component = project.components.find((entry) => entry.id === placement.componentId);
    const middle = footprintToBoard(body.offsetX ?? 0, body.offsetY ?? 0, placement);
    const across = Math.round(placement.rotation / 90) % 2 !== 0;
    const definition = `${component?.definitionId ?? ''} ${footprint.id}`;
    info.parts.push({
      reference: component?.reference ?? '',
      x: middle.x,
      y: middle.y,
      width: across ? body.length : body.width,
      length: across ? body.width : body.length,
      height: body.height + (body.standoff ?? 0),
      top: placement.side === 'top',
      access: body.shape === 'led' || /led|display|lcd|oled|photoresistor/.test(definition) ? 'light' : /button|switch|potentiometer/.test(definition) ? 'press' : body.shape === 'terminal_block' || /connector|header|terminal|usb|jack/.test(definition) ? 'side' : null,
    });
  }
  return info;
}

let source: (() => BoardInfo | null) | null = null;

/** The module with the board says where it is described. */
export function setBoardSource(next: (() => BoardInfo | null) | null): void {
  source = next;
}

export const currentBoard = (): BoardInfo | null => source?.() ?? null;
