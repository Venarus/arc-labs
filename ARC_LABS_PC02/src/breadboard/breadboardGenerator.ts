import type {
  ComponentDefinition,
  ConfigurableLink,
  ConnectionGroup,
  PinDefinition,
} from '../shared/contract';
import { roundLength } from '../shared/math';

/**
 * Parametric description of a solderless breadboard model.
 *
 * The generator expands this compact description into EXPLICIT metadata: one pin definition
 * per hole and one connection group per internal metal strip. The engine only ever consumes
 * that explicit metadata, so breadboard models with different internal wiring simply provide
 * different connection groups. Nothing is inferred from hole adjacency.
 */

export type RailSplitMode =
  /** Each power rail is one continuous conductor. */
  | 'none'
  /** Each power rail is permanently split in the middle. */
  | 'center'
  /** Each power rail consists of two halves joined by a user-configurable link. */
  | 'configurable';

export interface BreadboardRailSpec {
  /** Terminal column with which the first rail hole is aligned (1-based). */
  startColumn: number;
  /** Holes per printed group. */
  groupSize: number;
  /** Number of groups per rail. */
  groupCount: number;
  /** Terminal columns skipped between two groups. */
  groupGapColumns: number;
  split: RailSplitMode;
  /** Distance in millimetres between the outer terminal row and the nearest rail row. */
  offset: number;
  /** Distance in millimetres between the two rail rows of one side. */
  rowSpacing: number;
}

export interface BreadboardSpec {
  id: string;
  version: string;
  name: string;
  names?: Record<string, string>;
  description?: string;
  /** Relative asset path of the 3D model. */
  assetUri: string;
  /** Hole pitch in millimetres. */
  pitch: number;
  /** Number of terminal strip columns. */
  columns: number;
  /** Holes per terminal strip (rows on each side of the centre channel). */
  rowsPerBank: number;
  /** Distance in millimetres between the two rows next to the centre channel. */
  centerGap: number;
  body: { length: number; width: number; height: number };
  /** Power rails on both long sides, or null for boards without rails. */
  rails: BreadboardRailSpec | null;
}

export type BreadboardHoleKind = 'terminal' | 'rail-positive' | 'rail-negative';

export interface BreadboardHole {
  pinId: string;
  kind: BreadboardHoleKind;
  /** Connection group the hole belongs to. */
  groupId: string;
  /** Position on the top surface in component-local millimetres. */
  x: number;
  z: number;
  /** Terminal column (1-based) for terminal holes, rail hole number for rail holes. */
  column: number;
  /** Row letter for terminal holes, rail code (TP, TN, BP, BN) for rail holes. */
  row: string;
}

export interface BreadboardLayout {
  spec: BreadboardSpec;
  holes: BreadboardHole[];
  groups: ConnectionGroup[];
  links: ConfigurableLink[];
  /** Row letters ordered from the near side (+Z) to the far side (-Z). */
  rowLetters: string[];
  /** Local Z of each terminal row, keyed by row letter. */
  rowZ: Record<string, number>;
  /** Local Z of each rail row, keyed by rail code. */
  railZ: Record<string, number>;
}

const ROW_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Rail codes: T = far side (-Z), B = near side (+Z); P = positive, N = negative. */
export const RAIL_CODES = ['TP', 'TN', 'BP', 'BN'] as const;
export type RailCode = (typeof RAIL_CODES)[number];

export function columnX(spec: BreadboardSpec, column: number): number {
  return roundLength((column - (spec.columns + 1) / 2) * spec.pitch);
}

/** Expands a breadboard specification into holes, strips and configurable links. */
export function generateBreadboardLayout(spec: BreadboardSpec): BreadboardLayout {
  if (spec.rowsPerBank * 2 > ROW_ALPHABET.length) {
    throw new RangeError('rowsPerBank is too large');
  }
  const holes: BreadboardHole[] = [];
  const groups: ConnectionGroup[] = [];
  const links: ConfigurableLink[] = [];
  const rowLetters: string[] = [];
  const rowZ: Record<string, number> = {};
  const railZ: Record<string, number> = {};

  // Terminal strips. Near bank: first letters, row 0 is the outermost row (largest +Z).
  // Far bank: next letters, first letter is next to the centre channel.
  const nearLetters = ROW_ALPHABET.slice(0, spec.rowsPerBank).split('');
  const farLetters = ROW_ALPHABET.slice(spec.rowsPerBank, spec.rowsPerBank * 2).split('');
  nearLetters.forEach((letter, index) => {
    rowZ[letter] = roundLength(spec.centerGap / 2 + (spec.rowsPerBank - 1 - index) * spec.pitch);
  });
  farLetters.forEach((letter, index) => {
    rowZ[letter] = roundLength(-(spec.centerGap / 2 + index * spec.pitch));
  });
  rowLetters.push(...nearLetters, ...farLetters);

  const nearName = `${nearLetters[0]}${nearLetters[nearLetters.length - 1]}`;
  const farName = `${farLetters[0]}${farLetters[farLetters.length - 1]}`;
  for (let column = 1; column <= spec.columns; column += 1) {
    const x = columnX(spec, column);
    for (const [letters, bankName] of [
      [nearLetters, nearName],
      [farLetters, farName],
    ] as const) {
      const groupId = `strip-${bankName}-${column}`;
      const pinIds: string[] = [];
      for (const letter of letters) {
        const pinId = `${letter}${column}`;
        pinIds.push(pinId);
        holes.push({ pinId, kind: 'terminal', groupId, x, z: rowZ[letter] as number, column, row: letter });
      }
      groups.push({ id: groupId, name: `${bankName} ${column}`, pinIds });
    }
  }

  // Power rails.
  const rails = spec.rails;
  if (rails) {
    const outerNearZ = rowZ[nearLetters[0] as string] as number;
    const outerFarZ = rowZ[farLetters[farLetters.length - 1] as string] as number;
    railZ.TN = roundLength(outerFarZ - rails.offset);
    railZ.TP = roundLength(outerFarZ - rails.offset - rails.rowSpacing);
    railZ.BP = roundLength(outerNearZ + rails.offset);
    railZ.BN = roundLength(outerNearZ + rails.offset + rails.rowSpacing);

    const holesPerRail = rails.groupSize * rails.groupCount;
    const leftGroupCount = Math.ceil(rails.groupCount / 2);
    for (const code of RAIL_CODES) {
      const kind: BreadboardHoleKind = code.endsWith('P') ? 'rail-positive' : 'rail-negative';
      const segments: Record<string, string[]> = {};
      for (let number = 1; number <= holesPerRail; number += 1) {
        const groupIndex = Math.floor((number - 1) / rails.groupSize);
        const indexInGroup = (number - 1) % rails.groupSize;
        const column = rails.startColumn + groupIndex * (rails.groupSize + rails.groupGapColumns) + indexInGroup;
        const segment = rails.split === 'none' ? '' : groupIndex < leftGroupCount ? '-L' : '-R';
        const groupId = `rail-${code}${segment}`;
        const pinId = `${code}${number}`;
        (segments[groupId] ??= []).push(pinId);
        holes.push({
          pinId,
          kind,
          groupId,
          x: columnX(spec, column),
          z: railZ[code] as number,
          column: number,
          row: code,
        });
      }
      const sign = code.endsWith('P') ? '+' : '-';
      for (const [groupId, pinIds] of Object.entries(segments)) {
        groups.push({ id: groupId, name: `${sign} ${groupId.slice('rail-'.length)}`, pinIds });
      }
      if (rails.split === 'configurable') {
        links.push({
          id: `bridge-${code}`,
          name: `${sign} ${code}`,
          groupIds: [`rail-${code}-L`, `rail-${code}-R`],
          defaultEnabled: true,
        });
      }
    }
  }

  return { spec, holes, groups, links, rowLetters, rowZ, railZ };
}

/** Builds the complete, explicit component definition of a breadboard model. */
export function generateBreadboardDefinition(spec: BreadboardSpec): ComponentDefinition {
  const layout = generateBreadboardLayout(spec);
  const { length, width, height } = spec.body;
  const pins: PinDefinition[] = layout.holes.map((hole) => {
    const pin: PinDefinition = {
      id: hole.pinId,
      name: hole.pinId,
      contact: 'breadboard-hole',
      position: { x: hole.x, y: height, z: hole.z },
    };
    if (hole.kind === 'rail-positive') {
      pin.label = '+';
    } else if (hole.kind === 'rail-negative') {
      pin.label = '-';
    }
    return pin;
  });

  const bounds = {
    min: { x: -length / 2, y: 0, z: -width / 2 },
    max: { x: length / 2, y: height, z: width / 2 },
  };
  const definition: ComponentDefinition = {
    id: spec.id,
    version: spec.version,
    name: spec.name,
    category: 'breadboard',
    designatorPrefix: 'BB',
    asset: { uri: spec.assetUri, format: 'glb', units: 'm', lodDistances: [700] },
    dimensions: { x: length, y: height, z: width },
    bounds,
    collision: [{ id: 'body', role: 'body', ...bounds }],
    pins,
    connectionGroups: layout.groups,
    placement: { mounting: 'free', rotationStep: 90, allowTilt: false },
    temporaryTestAsset: true,
  };
  if (spec.names) {
    definition.names = spec.names;
  }
  if (spec.description) {
    definition.description = spec.description;
  }
  if (layout.links.length > 0) {
    definition.configurableLinks = layout.links;
  }
  return definition;
}
