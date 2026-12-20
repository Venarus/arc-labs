/**
 * What a component of the library can be used for, in the words of the interface.
 *
 * The support levels come from COMPONENT_SUPPORT_MATRIX.json, which is computed from the
 * packages (validated 3D model, simulation model, bound schematic symbol, footprint). This
 * module turns them into the four indicators of the library panel. It adds one fact the
 * matrix cannot know: a real part without a drawn symbol is still shown in the schematic,
 * as a block symbol generated from its pin list (integration/eda/library).
 */
import type { ComponentSupport } from '@notreda/components';

export const CAPABILITY_IDS = ['model3d', 'simulation', 'schematic', 'pcb'] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];

/** `full`: validated or verified. `partial`: usable with a stated restriction. `none`: not available. */
export type CapabilityLevel = 'full' | 'partial' | 'none';

export interface CapabilityInfo {
  id: CapabilityId;
  level: CapabilityLevel;
  /** Key of the explanation under `library.capability` of the locales. */
  note: string;
}

export type LibraryRole = 'part' | 'prototyping';

export interface CapabilityContext {
  /**
   * The package says that the technical data of the part - pin functions, ratings and
   * dimensions - were not compared with the maker's documents. A symbol and a footprint are
   * then usable, never "verified": which pin is the emitter is exactly what has not been
   * checked. The 3D model is still validated in the sense of the support matrix (its geometry
   * and pin anchors match the metadata), and its note says what that does not cover.
   */
  pinDataUnverified?: boolean;
}

export function describeCapabilities(support: ComponentSupport | undefined, role: LibraryRole, context: CapabilityContext = {}): CapabilityInfo[] {
  if (!support) return [];
  const prototyping = role === 'prototyping';
  const pinsUnverified = context.pinDataUnverified === true;
  const model3d: CapabilityInfo =
    support.model3d === 'validated'
      ? { id: 'model3d', level: 'full', note: pinsUnverified ? 'model3dDataUnverified' : 'model3dValidated' }
      : support.model3d === 'available'
        ? { id: 'model3d', level: 'partial', note: 'model3dAvailable' }
        : { id: 'model3d', level: 'none', note: 'model3dNone' };

  let simulation: CapabilityInfo;
  // A part of a package with unverified data is simulated by the model of its family with the values
  // the package gives: the model is validated, the values of this part are not - unless a part-specific
  // model took its values from the manufacturer's datasheet (the detail card names the document).
  const simulationValidated = support.simulation === 'validated-full' || support.simulation === 'validated-simplified';
  if (pinsUnverified && simulationValidated && support.simulationData === 'datasheet') {
    simulation = { id: 'simulation', level: 'full', note: 'simulationDatasheetModel' };
  } else if (pinsUnverified && simulationValidated) {
    simulation = { id: 'simulation', level: 'partial', note: 'simulationDataUnverified' };
  } else if (support.simulation === 'validated-full') simulation = { id: 'simulation', level: 'full', note: 'simulationFull' };
  else if (support.simulation === 'validated-simplified') simulation = { id: 'simulation', level: 'full', note: 'simulationSimplified' };
  else if (support.simulation === 'experimental') simulation = { id: 'simulation', level: 'partial', note: 'simulationExperimental' };
  else if (support.simulation === 'connectivity') simulation = { id: 'simulation', level: 'partial', note: 'simulationConnectivity' };
  else simulation = { id: 'simulation', level: 'none', note: 'simulationNone' };

  let schematic: CapabilityInfo;
  if (prototyping && support.schematic === 'none') schematic = { id: 'schematic', level: 'none', note: 'schematicPrototyping' };
  else if (pinsUnverified) schematic = { id: 'schematic', level: 'partial', note: support.schematic === 'none' ? 'schematicBlockPinsUnverified' : 'schematicPinsUnverified' };
  else if (support.schematic === 'datasheet') schematic = { id: 'schematic', level: 'full', note: 'schematicDatasheet' };
  else if (support.schematic === 'generic') schematic = { id: 'schematic', level: 'full', note: 'schematicGeneric' };
  else if (support.schematic === 'unverified') schematic = { id: 'schematic', level: 'partial', note: 'schematicUnverified' };
  else schematic = { id: 'schematic', level: 'partial', note: 'schematicBlock' };

  let pcb: CapabilityInfo;
  if (support.pcb === 'verified') pcb = pinsUnverified ? { id: 'pcb', level: 'partial', note: 'pcbPinsUnverified' } : { id: 'pcb', level: 'full', note: 'pcbVerified' };
  else if (support.pcb === 'compatible') pcb = { id: 'pcb', level: 'partial', note: 'pcbCompatible' };
  else if (support.pcb === 'unverified') pcb = { id: 'pcb', level: 'partial', note: 'pcbUnverified' };
  else if (prototyping) pcb = { id: 'pcb', level: 'none', note: 'pcbPrototyping' };
  else pcb = { id: 'pcb', level: 'none', note: 'pcbNone' };

  return [model3d, simulation, schematic, pcb];
}

/** True when the component can be used for the capability at all (validated or with a restriction). */
export function hasCapability(support: ComponentSupport | undefined, role: LibraryRole, id: CapabilityId, context: CapabilityContext = {}): boolean {
  return describeCapabilities(support, role, context).some((entry) => entry.id === id && entry.level !== 'none');
}
