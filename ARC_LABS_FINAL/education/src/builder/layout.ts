/**
 * Lays a circuit out on a breadboard the way a careful student does.
 *
 * Parts that fit the board are seated on it one after the other. A part goes where as many of
 * its legs as possible share a strip with what they are connected to; where that cannot be done
 * a jumper wire joins the strips afterwards. Supply nets are distributed over the power rails.
 * Parts that do not fit a breadboard (a battery, a motor, an instrument, an Arduino Uno) stand
 * beside the board and are wired to it.
 *
 * The rules are those of the 3D workspace: a hole takes one leg or one wire end, the legs of a
 * part sit in holes within the tolerance of its pin spacing, two parts never share volume, a
 * hole under the body of a part is not used. What the layout produces is checked afterwards
 * against the nets of the recipe (builder/project.ts): the electrical connections of the built
 * project must be exactly those the recipe names.
 */
import type { BoardModel, Hole, RailId } from './breadboard';
import { boxesOverlap, placeBox, rotate, roundTo, type Box, type FootprintPin, type PartFootprint } from './geometry';

export interface LayoutPart {
  reference: string;
  footprint: PartFootprint;
  /** Seated on the breadboard (true) or standing beside it (false). */
  onBoard: boolean;
  /**
   * Side of the board a bench part stands on: sources on the left, instruments behind the board
   * with their front panels towards it, what the user operates in front, loads on the right.
   */
  zone: 'left' | 'right' | 'back' | 'front';
}

export interface Seat {
  reference: string;
  position: { x: number; y: number; z: number };
  rotation: number;
  /** Contact of the part -> hole of the board. */
  contacts: { pinId: string; hole: string }[];
}

export interface Endpoint {
  /** Reference designator of the part, or of the breadboard. */
  reference: string;
  pinId: string;
}

export interface JumperPlan {
  from: Endpoint;
  to: Endpoint;
  net: string;
  color: string;
}

export interface LayoutPlan {
  seats: Seat[];
  jumpers: JumperPlan[];
}

export interface LayoutInput {
  board: BoardModel;
  boardReference: string;
  parts: LayoutPart[];
  /** Net of an electrical pin; an unconnected pin has a net of its own. */
  netOf(reference: string, electricalPin: string): string;
  /** Nets that join at least two pins. */
  connected: ReadonlySet<string>;
  rails: { plus?: string; minus?: string };
}

export class LayoutError extends Error {}

/** How far a leg may be from the centre of its hole: a 5 mm capacitor sits in holes 5.08 mm apart. */
const SEAT_TOLERANCE = 0.4;
/** Free holes a strip keeps after a part was seated, for the wires that are still to come. */
const RESERVED_HOLES = 2;
const BODY_SLACK = 0.12;
const HOLE_MARGIN = 0.35;
/** Columns at both ends of the board that stay free. */
const END_MARGIN = 1;

const ROW_COST: Readonly<Record<string, number>> = { a: 2.6, b: 0.6, c: 0, d: 0.3, e: 2.0, f: 2.2, g: 0.5, h: 0.2, i: 0.8, j: 2.8 };

export const WIRE_COLORS = {
  black: '#26272a',
  red: '#d0312d',
  blue: '#2b6fd6',
  green: '#2e9e4f',
  yellow: '#f0c22e',
  orange: '#e8791e',
  white: '#e9e9e6',
  purple: '#8b45c4',
  gray: '#8c9096',
  brown: '#7a4a2a',
} as const;
const SIGNAL_COLORS = [WIRE_COLORS.blue, WIRE_COLORS.green, WIRE_COLORS.yellow, WIRE_COLORS.orange, WIRE_COLORS.purple, WIRE_COLORS.white, WIRE_COLORS.gray, WIRE_COLORS.brown];

interface Candidate {
  rotation: number;
  position: { x: number; y: number; z: number };
  holes: Hole[];
  bodies: Box[];
  covered: Hole[];
  cost: number;
}

const inside = (hole: Hole, box: Box, margin: number): boolean => hole.x > box.minX - margin && hole.x < box.maxX + margin && hole.z > box.minZ - margin && hole.z < box.maxZ + margin;

class BoardState {
  /** Hole -> what sits in it ("R1.1", "wire"). */
  readonly occupied = new Map<string, string>();
  /** Hole -> the part whose body covers it. */
  readonly blocked = new Map<string, string>();
  readonly stripNet = new Map<string, string>();
  readonly bodies: { reference: string; box: Box }[] = [];

  constructor(readonly board: BoardModel) {}

  free(hole: Hole): boolean {
    return !this.occupied.has(hole.id) && !this.blocked.has(hole.id);
  }

  freeHoles(strip: string): Hole[] {
    return this.board.holesOfStrip(strip).filter((hole) => this.free(hole));
  }
}

function evaluate(state: BoardState, part: LayoutPart, input: LayoutInput, rotation: number, anchor: Hole): Candidate | null {
  const { board } = input;
  const pins = part.footprint.insertion;
  const turned = pins.map((pin) => rotate(pin.x, pin.z, rotation));
  const first = turned[0] as { x: number; z: number };
  const position = { x: roundTo(anchor.x - first.x), y: board.surfaceY, z: roundTo(anchor.z - first.z) };

  const holes: Hole[] = [];
  for (const pin of turned) {
    const hole = board.nearest(pin.x + position.x, pin.z + position.z, SEAT_TOLERANCE);
    if (!hole || hole.rail !== null || !state.free(hole) || holes.includes(hole)) return null;
    if (hole.column <= END_MARGIN || hole.column > board.columns - END_MARGIN) return null;
    holes.push(hole);
  }

  // A strip carries one net.
  const assigned = new Map<string, string>();
  let shared = 0;
  for (let index = 0; index < pins.length; index += 1) {
    const hole = holes[index] as Hole;
    const net = input.netOf(part.reference, (pins[index] as FootprintPin).electricalPin);
    const known = state.stripNet.get(hole.strip);
    const local = assigned.get(hole.strip);
    if ((known !== undefined && known !== net) || (local !== undefined && local !== net)) return null;
    if (known === net && input.connected.has(net)) shared += 1;
    assigned.set(hole.strip, net);
  }

  // Two parts never share volume, and a body does not sit on a leg or a wire that is already there.
  const bodies = part.footprint.body.map((box) => placeBox(box, rotation, position));
  for (const body of bodies) {
    for (const other of state.bodies) {
      if (boxesOverlap(body, other.box, BODY_SLACK)) return null;
    }
  }
  const own = new Set(holes.map((hole) => hole.id));
  const covered: Hole[] = [];
  for (const hole of board.holes.values()) {
    if (own.has(hole.id) || !bodies.some((body) => inside(hole, body, HOLE_MARGIN))) continue;
    if (state.occupied.has(hole.id)) return null;
    covered.push(hole);
  }
  // My legs must not stand under the body of another part (their holes are blocked: checked by free()).

  // Strips keep free holes for the wires that are still to come.
  const coveredIds = new Set(covered.map((hole) => hole.id));
  const remaining = (strip: string): number => board.holesOfStrip(strip).filter((hole) => state.free(hole) && !own.has(hole.id) && !coveredIds.has(hole.id)).length;
  for (const [strip, net] of assigned) {
    if (input.connected.has(net) && remaining(strip) < RESERVED_HOLES) return null;
  }
  for (const hole of covered) {
    const net = state.stripNet.get(hole.strip);
    if (net !== undefined && input.connected.has(net) && remaining(hole.strip) < RESERVED_HOLES) return null;
  }

  let newStrips = 0;
  for (const strip of assigned.keys()) if (!state.stripNet.has(strip)) newStrips += 1;
  const leftmost = Math.min(...holes.map((hole) => hole.column));
  const rowCost = holes.reduce((sum, hole) => sum + (ROW_COST[hole.row] ?? 1), 0) / holes.length;
  const turnCost = rotation === 0 ? 0 : rotation === 180 ? 0.4 : 0.8;
  const cost = -100 * shared + 8 * newStrips + 0.6 * leftmost + rowCost + turnCost;
  return { rotation, position, holes, bodies, covered, cost };
}

function seatPart(state: BoardState, part: LayoutPart, input: LayoutInput): Seat {
  let best: Candidate | null = null;
  for (const rotation of [0, 180, 90, 270]) {
    for (const anchor of input.board.terminalHoles) {
      if (!state.free(anchor)) continue;
      const candidate = evaluate(state, part, input, rotation, anchor);
      if (candidate && (best === null || candidate.cost < best.cost - 1e-9)) best = candidate;
    }
  }
  if (!best) throw new LayoutError(`${part.reference} (${part.footprint.definition.id}) does not fit on the breadboard any more`);
  const pins = part.footprint.insertion;
  best.holes.forEach((hole, index) => {
    const pin = pins[index] as FootprintPin;
    state.occupied.set(hole.id, `${part.reference}.${pin.pinId}`);
    state.stripNet.set(hole.strip, input.netOf(part.reference, pin.electricalPin));
  });
  for (const hole of best.covered) state.blocked.set(hole.id, part.reference);
  for (const box of best.bodies) state.bodies.push({ reference: part.reference, box });
  return {
    reference: part.reference,
    position: best.position,
    rotation: best.rotation,
    contacts: best.holes.map((hole, index) => ({ pinId: (pins[index] as FootprintPin).pinId, hole: hole.id })),
  };
}

/** The order in which parts are seated: integrated circuits first, then outwards from the supply. */
function seatingOrder(parts: LayoutPart[], input: LayoutInput): LayoutPart[] {
  const onBoard = parts.filter((part) => part.onBoard);
  const netsOf = (part: LayoutPart): string[] => [...new Set(part.footprint.electricalPins.map((pin) => input.netOf(part.reference, pin)).filter((net) => input.connected.has(net)))];
  const large = onBoard.filter((part) => part.footprint.insertion.length > 4).sort((first, second) => second.footprint.insertion.length - first.footprint.insertion.length);
  const ordered: LayoutPart[] = [...large];
  const pending = onBoard.filter((part) => !large.includes(part));
  const reached = new Set<string>();
  for (const part of large) for (const net of netsOf(part)) reached.add(net);
  if (reached.size === 0 && input.rails.plus) reached.add(input.rails.plus);
  while (pending.length > 0) {
    // The part that shares the most nets with what is already placed; recipe order breaks ties.
    let bestIndex = 0;
    let bestScore = -1;
    pending.forEach((part, index) => {
      const score = netsOf(part).filter((net) => reached.has(net)).length;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    });
    const [next] = pending.splice(bestIndex, 1) as [LayoutPart];
    ordered.push(next);
    for (const net of netsOf(next)) reached.add(net);
  }
  return ordered;
}

const GRID = 2.54;
const snap = (value: number): number => roundTo(Math.round(value / GRID) * GRID);

/** Parts beside the board, each zone a row of parts centred on the board. */
function placeBench(parts: LayoutPart[], board: BoardModel): Seat[] {
  const seats: Seat[] = [];
  const gap = 10;
  const margin = 14;
  const stack = (zone: LayoutPart['zone']): void => {
    const members = parts.filter((part) => !part.onBoard && part.zone === zone);
    if (members.length === 0) return;
    const alongX = zone === 'back' || zone === 'front';
    const along = (part: LayoutPart): number => (alongX ? part.footprint.bounds.maxX - part.footprint.bounds.minX : part.footprint.bounds.maxZ - part.footprint.bounds.minZ);
    const total = members.reduce((sum, part) => sum + along(part), 0) + gap * (members.length - 1);
    let cursor = -total / 2;
    for (const part of members) {
      const { bounds } = part.footprint;
      // A part with legs below its seating plane stands on them.
      const y = bounds.minY < 0 ? roundTo(-bounds.minY) : 0;
      let x: number;
      let z: number;
      if (alongX) {
        x = cursor - bounds.minX;
        // Behind the board the front of a part faces the board; in front of it, its back does.
        z = zone === 'back' ? board.bounds.minZ - margin - bounds.maxZ : board.bounds.maxZ + margin - bounds.minZ;
      } else {
        z = cursor - bounds.minZ;
        x = zone === 'left' ? board.bounds.minX - margin - bounds.maxX : board.bounds.maxX + margin - bounds.minX;
      }
      cursor += along(part) + gap;
      seats.push({ reference: part.reference, position: { x: snap(x), y, z: snap(z) }, rotation: 0, contacts: [] });
    }
  };
  stack('left');
  stack('right');
  stack('back');
  stack('front');
  return seats;
}

interface OffPin {
  reference: string;
  contacts: FootprintPin[];
  /** Position of the first contact on the bench, for choosing the nearest hole. */
  x: number;
  z: number;
}

export function planLayout(input: LayoutInput): LayoutPlan {
  const { board } = input;
  const state = new BoardState(board);
  const seats: Seat[] = [];
  for (const part of seatingOrder(input.parts, input)) seats.push(seatPart(state, part, input));
  const benchSeats = placeBench(input.parts, board);
  seats.push(...benchSeats);

  const jumpers: JumperPlan[] = [];
  const boardEnd = (hole: Hole): Endpoint => ({ reference: input.boardReference, pinId: hole.id });
  const take = (hole: Hole): Hole => {
    state.occupied.set(hole.id, 'wire');
    return hole;
  };
  /** Wire ends already attached to a contact of a bench part. */
  const contactUse = new Map<string, number>();
  const attach = (pin: OffPin): Endpoint => {
    for (const contact of pin.contacts) {
      const key = `${pin.reference}.${contact.pinId}`;
      const used = contactUse.get(key) ?? 0;
      if (used < contact.capacity) {
        contactUse.set(key, used + 1);
        return { reference: pin.reference, pinId: contact.pinId };
      }
    }
    throw new LayoutError(`${pin.reference}: no contact of the pin takes another wire`);
  };

  // Bench pins by net.
  const offPins = new Map<string, OffPin[]>();
  for (const part of input.parts) {
    if (part.onBoard) continue;
    const seat = benchSeats.find((entry) => entry.reference === part.reference) as Seat;
    for (const electricalPin of part.footprint.electricalPins) {
      const net = input.netOf(part.reference, electricalPin);
      if (!input.connected.has(net)) continue;
      // Wires prefer the contact that carries the name of the pin, then the others in order.
      const contacts = part.footprint.contacts.filter((contact) => contact.electricalPin === electricalPin).sort((a, b) => Number(b.pinId === electricalPin) - Number(a.pinId === electricalPin));
      const head = contacts[0] as FootprintPin;
      const list = offPins.get(net) ?? [];
      list.push({ reference: part.reference, contacts, x: head.x + seat.position.x, z: head.z + seat.position.z });
      offPins.set(net, list);
    }
  }
  // Pins of one part that the part joins itself need one wire, not one each.
  for (const part of input.parts) {
    if (part.onBoard) continue;
    for (const group of part.footprint.internalGroups) {
      const net = input.netOf(part.reference, group[0] as string);
      const list = offPins.get(net);
      if (!list) continue;
      const members = list.filter((pin) => pin.reference === part.reference && group.includes(pin.contacts[0]?.electricalPin ?? ''));
      for (const extra of members.slice(1)) list.splice(list.indexOf(extra), 1);
    }
  }

  const stripsOf = (net: string): string[] => [...state.stripNet.entries()].filter(([, owner]) => owner === net).map(([strip]) => strip);
  const stripColumn = (strip: string): number => board.holesOfStrip(strip)[0]?.column ?? 0;
  const stripZ = (strip: string): number => {
    const holes = board.holesOfStrip(strip);
    return holes.reduce((sum, hole) => sum + hole.z, 0) / holes.length;
  };

  let signalIndex = 0;
  const nets = [...input.connected].sort((first, second) => {
    // Supply nets first, so that they get the rail holes nearest to their strips.
    const rank = (net: string): number => (net === input.rails.plus ? 0 : net === input.rails.minus ? 1 : 2);
    return rank(first) - rank(second);
  });

  for (const net of nets) {
    const strips = stripsOf(net).sort((first, second) => stripColumn(first) - stripColumn(second) || stripZ(second) - stripZ(first));
    const pins = offPins.get(net) ?? [];
    const isPlus = net === input.rails.plus;
    const isMinus = net === input.rails.minus;
    const color = isPlus ? WIRE_COLORS.red : isMinus ? WIRE_COLORS.black : (SIGNAL_COLORS[signalIndex++ % SIGNAL_COLORS.length] as string);
    const wire = (from: Endpoint, to: Endpoint): void => {
      jumpers.push({ from, to, net, color });
    };

    if ((isPlus || isMinus) && strips.length + pins.length >= 3) {
      // Over the power rails: strips in front of the channel use the front rails, the others the back rails.
      const railOf = (strip: string): RailId => (stripZ(strip) > 0 ? (isPlus ? 'bp' : 'bn') : isPlus ? 'tp' : 'tn');
      const used = new Set<RailId>();
      const railHole = (rail: RailId, x: number): Hole => {
        const free = board.rail(rail).filter((hole) => state.free(hole));
        if (free.length === 0) throw new LayoutError(`The ${rail} rail has no free hole left for "${net}"`);
        free.sort((first, second) => Math.abs(first.x - x) - Math.abs(second.x - x));
        used.add(rail);
        return take(free[0] as Hole);
      };
      for (const strip of strips) {
        const rail = railOf(strip);
        const railZ = (board.rail(rail)[0] as Hole).z;
        const free = state.freeHoles(strip).sort((first, second) => Math.abs(first.z - railZ) - Math.abs(second.z - railZ));
        if (free.length === 0) throw new LayoutError(`Strip ${strip} has no free hole left for "${net}"`);
        const from = take(free[0] as Hole);
        wire(boardEnd(from), boardEnd(railHole(rail, from.x)));
      }
      const home: RailId = used.size > 0 ? ([...used][0] as RailId) : isPlus ? 'bp' : 'bn';
      for (const pin of pins) {
        // A bench part takes the rail on its side of the board when that rail is in use.
        const side: RailId = pin.z > 0 ? (isPlus ? 'bp' : 'bn') : isPlus ? 'tp' : 'tn';
        const rail = used.has(side) ? side : home;
        wire(attach(pin), boardEnd(railHole(rail, pin.x)));
      }
      if (used.size === 2) {
        const [first, second] = [...used] as [RailId, RailId];
        const end = (rail: RailId): Hole => {
          const free = board.rail(rail).filter((hole) => state.free(hole));
          if (free.length === 0) throw new LayoutError(`The ${rail} rail has no free hole left for "${net}"`);
          return take(free[free.length - 1] as Hole);
        };
        wire(boardEnd(end(first)), boardEnd(end(second)));
      }
      continue;
    }

    if (strips.length === 0) {
      if (pins.length === 2) {
        wire(attach(pins[0] as OffPin), attach(pins[1] as OffPin));
        continue;
      }
      // Three or more bench pins meet in a strip of the board.
      const junction = [...board.strips.keys()].find((strip) => {
        const holes = board.holesOfStrip(strip);
        return holes[0]?.rail === null && !state.stripNet.has(strip) && holes.every((hole) => state.free(hole)) && (holes[0]?.column ?? 0) > END_MARGIN;
      });
      if (!junction) throw new LayoutError(`No free strip left to join the pins of "${net}"`);
      state.stripNet.set(junction, net);
      strips.push(junction);
    }

    // Strips of one net are joined in a chain, left to right.
    for (let index = 1; index < strips.length; index += 1) {
      const fromFree = state.freeHoles(strips[index - 1] as string);
      const toFree = state.freeHoles(strips[index] as string);
      let bestPair: [Hole, Hole] | null = null;
      let bestLength = Number.POSITIVE_INFINITY;
      for (const from of fromFree) {
        for (const to of toFree) {
          // Shortest wire; among equals the one along the outer rows, away from the parts.
          const length = Math.hypot(from.x - to.x, from.z - to.z) - 0.05 * (Math.abs(from.z) + Math.abs(to.z));
          if (length < bestLength) {
            bestLength = length;
            bestPair = [from, to];
          }
        }
      }
      if (!bestPair) throw new LayoutError(`No free holes left to join the strips of "${net}"`);
      wire(boardEnd(take(bestPair[0])), boardEnd(take(bestPair[1])));
    }
    for (const pin of pins) {
      let bestHole: Hole | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const strip of strips) {
        const spare = state.freeHoles(strip);
        // A strip in the middle of a chain keeps one hole in reserve only when it has more than one.
        for (const hole of spare) {
          const distance = Math.hypot(hole.x - pin.x, hole.z - pin.z);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestHole = hole;
          }
        }
      }
      if (!bestHole) throw new LayoutError(`No free hole left for ${pin.reference} on "${net}"`);
      wire(attach(pin), boardEnd(take(bestHole)));
    }
  }

  return { seats, jumpers };
}
