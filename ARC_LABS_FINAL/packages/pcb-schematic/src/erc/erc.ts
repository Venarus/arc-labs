/**
 * Electrical rule check (ERC).
 *
 * Works on the shared connectivity model (project.nets + component pin types)
 * and uses the schematic only to locate problems and to detect drawing-level
 * mistakes. A clean result means "no rule in this list was violated" – it is
 * NOT a guarantee that the circuit is correct or safe to build.
 */
import { analyzeSchematic } from '../connectivity/schematicConnectivity';
import { deriveNets } from '../connectivity/netDerivation';
import { pointSegmentClosest } from '../geometry/shapes';
import { translate, type MessageParams } from '../locales';
import { indexSheet, resolveWireEnd, wirePolyline } from '../schematic/model';
import { hashString, pinKey, pinRefKey, stableStringify } from '../shared/ids';
import type {
  ComponentDefinition,
  ComponentInstance,
  Id,
  Net,
  PinDefinition,
  PinReference,
  Project,
  Vec2,
} from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

export type Severity = 'error' | 'warning';

export type ErcRuleId =
  | 'ERC_UNSUPPORTED_COMPONENT'
  | 'ERC_MISSING_SYMBOL'
  | 'ERC_MISSING_UNIT'
  | 'ERC_DUPLICATE_REFERENCE'
  | 'ERC_UNANNOTATED_REFERENCE'
  | 'ERC_INVALID_REFERENCE'
  | 'ERC_UNCONNECTED_PIN'
  | 'ERC_MISSING_POWER'
  | 'ERC_MISSING_GROUND'
  | 'ERC_SINGLE_PIN_NET'
  | 'ERC_NO_CONNECT_CONNECTED'
  | 'ERC_OUTPUT_CONFLICT'
  | 'ERC_POWER_NOT_DRIVEN'
  | 'ERC_NO_GROUND_NET'
  | 'ERC_FLOATING_INPUT'
  | 'ERC_INVALID_LABEL'
  | 'ERC_NET_NAME_CONFLICT'
  | 'ERC_DANGLING_WIRE'
  | 'ERC_INCONSISTENT_CONNECTIVITY'
  | 'ERC_MISSING_FOOTPRINT'
  | 'ERC_UNKNOWN_FOOTPRINT'
  | 'ERC_FOOTPRINT_PIN_MISMATCH'
  | 'ERC_VISUAL_OVERLAP';

export const ERC_RULES: Record<ErcRuleId, { severity: Severity; messageKey: string }> = {
  ERC_UNSUPPORTED_COMPONENT: { severity: 'error', messageKey: 'erc.unsupportedComponent' },
  ERC_MISSING_SYMBOL: { severity: 'warning', messageKey: 'erc.missingSymbol' },
  ERC_MISSING_UNIT: { severity: 'warning', messageKey: 'erc.missingUnit' },
  ERC_DUPLICATE_REFERENCE: { severity: 'error', messageKey: 'erc.duplicateReference' },
  ERC_UNANNOTATED_REFERENCE: { severity: 'warning', messageKey: 'erc.unannotatedReference' },
  ERC_INVALID_REFERENCE: { severity: 'error', messageKey: 'erc.invalidReference' },
  ERC_UNCONNECTED_PIN: { severity: 'error', messageKey: 'erc.unconnectedPin' },
  ERC_MISSING_POWER: { severity: 'error', messageKey: 'erc.missingPower' },
  ERC_MISSING_GROUND: { severity: 'error', messageKey: 'erc.missingGround' },
  ERC_SINGLE_PIN_NET: { severity: 'warning', messageKey: 'erc.singlePinNet' },
  ERC_NO_CONNECT_CONNECTED: { severity: 'warning', messageKey: 'erc.noConnectConnected' },
  ERC_OUTPUT_CONFLICT: { severity: 'error', messageKey: 'erc.outputConflict' },
  ERC_POWER_NOT_DRIVEN: { severity: 'warning', messageKey: 'erc.powerNotDriven' },
  ERC_NO_GROUND_NET: { severity: 'warning', messageKey: 'erc.noGroundNet' },
  ERC_FLOATING_INPUT: { severity: 'warning', messageKey: 'erc.floatingInput' },
  ERC_INVALID_LABEL: { severity: 'error', messageKey: 'erc.invalidLabel' },
  ERC_NET_NAME_CONFLICT: { severity: 'warning', messageKey: 'erc.netNameConflict' },
  ERC_DANGLING_WIRE: { severity: 'warning', messageKey: 'erc.danglingWire' },
  ERC_INCONSISTENT_CONNECTIVITY: { severity: 'error', messageKey: 'erc.inconsistentConnectivity' },
  ERC_MISSING_FOOTPRINT: { severity: 'warning', messageKey: 'erc.missingFootprint' },
  ERC_UNKNOWN_FOOTPRINT: { severity: 'error', messageKey: 'erc.unknownFootprint' },
  ERC_FOOTPRINT_PIN_MISMATCH: { severity: 'error', messageKey: 'erc.footprintPinMismatch' },
  ERC_VISUAL_OVERLAP: { severity: 'warning', messageKey: 'erc.visualOverlap' },
};

export interface CheckObjectRef {
  kind: string;
  id: Id;
  sheetId?: Id;
  pinId?: string;
}

export interface ErcViolation {
  /** Stable identifier of this finding (same finding -> same id between runs). */
  id: string;
  ruleId: ErcRuleId;
  severity: Severity;
  /** Localised, ready to display. */
  message: string;
  messageKey: string;
  params: MessageParams;
  objects: CheckObjectRef[];
  location?: { sheetId: Id; x: number; y: number };
}

export interface ErcResult {
  violations: ErcViolation[];
  errorCount: number;
  warningCount: number;
  /** Always present so no UI can present a clean result as a guarantee. */
  disclaimer: string;
}

/** Minimal footprint lookup the ERC needs (implemented by FootprintLibrary). */
export interface ErcFootprintSource {
  has(footprintId: string): boolean;
  padNumbers(footprintId: string): string[] | undefined;
}

export interface ErcOptions {
  locale?: string;
  footprints?: ErcFootprintSource;
  disabledRules?: readonly ErcRuleId[];
  /** Identifier generator is only needed to compare connectivity; ids it creates are discarded. */
  maxViolations?: number;
}

const SOURCE_CATEGORIES = new Set(['source', 'connector', 'mcu_board', 'regulator']);
const GROUND_PIN = /^(?:[ADP]?GND\d*|VSS|VEE|DGND|AGND)$/i;
const LABEL_NAME = /^[^\s{}\\"']{1,64}$/u;
const DRIVERS = new Set(['output', 'power_out', 'tri_state', 'bidirectional', 'passive', 'open_collector', 'open_emitter', 'unspecified']);

interface PinInfo {
  component: ComponentInstance;
  definition: ComponentDefinition;
  pin: PinDefinition;
}

export function runErc(project: Project, library: SymbolLibrary, options: ErcOptions = {}): ErcResult {
  const locale = options.locale ?? 'tr';
  const disabled = new Set(options.disabledRules ?? []);
  const violations: ErcViolation[] = [];
  const limit = options.maxViolations ?? 5000;

  const report = (
    ruleId: ErcRuleId,
    params: MessageParams,
    objects: CheckObjectRef[],
    location?: { sheetId: Id; x: number; y: number },
    severity?: Severity,
    messageKey?: string,
  ): void => {
    if (disabled.has(ruleId) || violations.length >= limit) {
      return;
    }
    const rule = ERC_RULES[ruleId];
    const key = messageKey ?? rule.messageKey;
    const violation: ErcViolation = {
      id: `${ruleId}:${hashString(stableStringify({ key, objects, params }))}`,
      ruleId,
      severity: severity ?? rule.severity,
      message: translate(key, params, locale),
      messageKey: key,
      params,
      objects,
    };
    if (location) {
      violation.location = location;
    }
    violations.push(violation);
  };

  // --- lookups ---------------------------------------------------------------
  const pinInfo = new Map<string, PinInfo>();
  const definitions = new Map<Id, ComponentDefinition>();
  const componentsById = new Map<Id, ComponentInstance>();
  for (const component of project.components) {
    componentsById.set(component.id, component);
    const definition = library.getComponentDefinition(component.definitionId);
    if (!definition) {
      report('ERC_UNSUPPORTED_COMPONENT', { reference: component.reference, definition: component.definitionId }, [
        { kind: 'component', id: component.id },
      ]);
      continue;
    }
    definitions.set(component.id, definition);
    for (const pin of definition.pins) {
      pinInfo.set(pinKey(component.id, pin.id), { component, definition, pin });
    }
  }
  const connectivity = analyzeSchematic(project, library);
  const pinLocation = new Map<string, { sheetId: Id; x: number; y: number }>();
  const sheetIndexes = project.schematic.sheets.map((sheet) => ({ sheet, index: indexSheet(sheet, library) }));
  for (const { sheet, index } of sheetIndexes) {
    for (const [key, placed] of index.pins) {
      pinLocation.set(key, { sheetId: sheet.id, x: placed.x, y: placed.y });
    }
  }
  const pinObject = (ref: PinReference): CheckObjectRef => {
    const location = pinLocation.get(pinRefKey(ref));
    const object: CheckObjectRef = { kind: 'pin', id: ref.componentId, pinId: ref.pinId };
    if (location) {
      object.sheetId = location.sheetId;
    }
    return object;
  };
  const describePin = (ref: PinReference): string => {
    const info = pinInfo.get(pinRefKey(ref));
    return info ? `${info.component.reference}.${info.pin.name || info.pin.id}` : `${ref.componentId}.${ref.pinId}`;
  };

  // --- components, symbols, references ---------------------------------------
  const symbolUnits = new Map<Id, Set<number>>();
  for (const { sheet } of sheetIndexes) {
    for (const symbol of sheet.symbols) {
      const definition = library.getSymbol(symbol.symbolId);
      if (!componentsById.has(symbol.componentId)) {
        report('ERC_INVALID_REFERENCE', { detail: translate('erc.detail.symbolWithoutComponent', {}, locale) }, [
          { kind: 'symbol', id: symbol.id, sheetId: sheet.id },
        ], { sheetId: sheet.id, x: symbol.x, y: symbol.y });
        continue;
      }
      if (!definition || !definition.units[symbol.unit]) {
        report(
          'ERC_MISSING_SYMBOL',
          { reference: componentsById.get(symbol.componentId)?.reference ?? '?', symbol: symbol.symbolId },
          [{ kind: 'symbol', id: symbol.id, sheetId: sheet.id }],
          { sheetId: sheet.id, x: symbol.x, y: symbol.y },
          'error',
          'erc.unknownSymbol',
        );
        continue;
      }
      const units = symbolUnits.get(symbol.componentId) ?? new Set<number>();
      units.add(symbol.unit);
      symbolUnits.set(symbol.componentId, units);
    }
  }
  const byReference = new Map<string, ComponentInstance[]>();
  for (const component of project.components) {
    const definition = definitions.get(component.id);
    if (!definition || definition.role === 'prototyping') {
      continue;
    }
    const reference = component.reference.trim();
    if (reference === '' || reference.endsWith('?')) {
      report('ERC_UNANNOTATED_REFERENCE', { reference: reference || '?' }, [{ kind: 'component', id: component.id }]);
    } else {
      const list = byReference.get(reference.toUpperCase()) ?? [];
      list.push(component);
      byReference.set(reference.toUpperCase(), list);
    }
    const symbol = library.symbolForDefinition(definition.id);
    const placedUnits = symbolUnits.get(component.id);
    if (!placedUnits) {
      if (symbol) {
        report('ERC_MISSING_SYMBOL', { reference: component.reference }, [{ kind: 'component', id: component.id }]);
      } else {
        report('ERC_MISSING_SYMBOL', { reference: component.reference }, [{ kind: 'component', id: component.id }], undefined, 'warning', 'erc.noSymbolDefinition');
      }
    } else if (symbol && placedUnits.size < symbol.units.length) {
      symbol.units.forEach((unit, unitIndex) => {
        if (placedUnits.has(unitIndex)) {
          return;
        }
        const needsPower = unit.pins.some((pin) => pin.electricalType === 'power_in' && pin.required !== false);
        report(
          'ERC_MISSING_UNIT',
          { reference: component.reference, unit: unit.name || String(unitIndex + 1) },
          [{ kind: 'component', id: component.id }],
          undefined,
          needsPower ? 'error' : 'warning',
          needsPower ? 'erc.missingPowerUnit' : 'erc.missingUnit',
        );
      });
    }
  }
  for (const [reference, list] of byReference) {
    if (list.length > 1) {
      const first = list[0] as ComponentInstance;
      const location = pinLocationOfComponent(first.id, sheetIndexes);
      report(
        'ERC_DUPLICATE_REFERENCE',
        { reference, count: list.length },
        list.map((component) => ({ kind: 'component', id: component.id })),
        location,
      );
    }
  }

  // --- invalid references -----------------------------------------------------
  for (const invalid of connectivity.invalidReferences) {
    const sheetEntry = sheetIndexes.find((entry) => entry.sheet.id === invalid.sheetId);
    const wire = sheetEntry?.index.wires.get(invalid.wireId);
    const other = wire && sheetEntry ? resolveWireEnd(sheetEntry.index, invalid.end === 'start' ? wire.end : wire.start) : null;
    report(
      'ERC_INVALID_REFERENCE',
      { detail: translate(`erc.detail.${invalid.reason}`, {}, locale) },
      [{ kind: 'wire', id: invalid.wireId, sheetId: invalid.sheetId }],
      other ? { sheetId: invalid.sheetId, x: other.x, y: other.y } : undefined,
    );
  }
  for (const net of project.nets) {
    for (const pin of net.pins) {
      const component = componentsById.get(pin.componentId);
      const definition = definitions.get(pin.componentId);
      if (!component) {
        report('ERC_INVALID_REFERENCE', { detail: translate('erc.detail.netUnknownComponent', { net: net.name }, locale) }, [
          { kind: 'net', id: net.id },
        ]);
      } else if (definition && definition.pins.length > 0 && !pinInfo.has(pinRefKey(pin))) {
        report(
          'ERC_INVALID_REFERENCE',
          { detail: translate('erc.detail.netUnknownPin', { net: net.name, reference: component.reference, pin: pin.pinId }, locale) },
          [{ kind: 'net', id: net.id }, { kind: 'component', id: component.id }],
        );
      }
    }
  }

  // --- net membership ---------------------------------------------------------
  const netOfPin = new Map<string, Net>();
  for (const net of project.nets) {
    for (const pin of net.pins) {
      netOfPin.set(pinRefKey(pin), net);
    }
  }
  const noConnect = new Set<string>();
  for (const { sheet } of sheetIndexes) {
    for (const marker of sheet.noConnects) {
      noConnect.add(pinKey(marker.componentId, marker.pinId));
    }
  }

  // Real pins of a net (prototyping infrastructure does not count as a load or driver).
  const realPins = (net: Net): PinInfo[] => {
    const result: PinInfo[] = [];
    for (const pin of net.pins) {
      const info = pinInfo.get(pinRefKey(pin));
      if (info && info.definition.role !== 'prototyping') {
        result.push(info);
      }
    }
    return result;
  };

  // --- unconnected pins -------------------------------------------------------
  for (const [key, info] of pinInfo) {
    if (info.definition.role === 'prototyping') {
      continue;
    }
    const ref: PinReference = { componentId: info.component.id, pinId: info.pin.id };
    const net = netOfPin.get(key);
    const marked = noConnect.has(key) || info.pin.electricalType === 'no_connect';
    const drawn = connectivity.placedPins.has(key);
    if (net && realPins(net).length > 1) {
      if (marked) {
        report('ERC_NO_CONNECT_CONNECTED', { pin: describePin(ref), net: net.name }, [pinObject(ref)], pinLocation.get(key));
      }
      continue;
    }
    if (marked || info.pin.required === false) {
      continue;
    }
    if (!drawn && !net) {
      continue; // the unit is not placed; reported once by ERC_MISSING_UNIT / ERC_MISSING_SYMBOL
    }
    if (net) {
      report('ERC_SINGLE_PIN_NET', { pin: describePin(ref), net: net.name }, [pinObject(ref), { kind: 'net', id: net.id }], pinLocation.get(key));
      continue;
    }
    const type = info.pin.electricalType;
    if (type === 'power_in') {
      const ground = GROUND_PIN.test(info.pin.id) || GROUND_PIN.test(info.pin.name);
      report(ground ? 'ERC_MISSING_GROUND' : 'ERC_MISSING_POWER', { pin: describePin(ref) }, [pinObject(ref)], pinLocation.get(key));
    } else {
      const severe = type === 'input' || type === 'passive';
      report('ERC_UNCONNECTED_PIN', { pin: describePin(ref) }, [pinObject(ref)], pinLocation.get(key), severe ? 'error' : 'warning');
    }
  }

  // --- per-net electrical rules -------------------------------------------------
  let hasGroundNet = false;
  let needsGround = false;
  for (const info of pinInfo.values()) {
    if (info.definition.role !== 'prototyping' && (info.pin.electricalType === 'power_in' || info.definition.category === 'source')) {
      needsGround = true;
      break;
    }
  }
  for (const net of project.nets) {
    if (net.kind === 'ground') {
      hasGroundNet = true;
    }
    const pins = realPins(net);
    const refOf = (info: PinInfo): PinReference => ({ componentId: info.component.id, pinId: info.pin.id });
    const ofType = (type: string): PinInfo[] => pins.filter((info) => info.pin.electricalType === type);
    const outputs = ofType('output');
    const powerOutputs = ofType('power_out');
    // A supply pin on a net that nothing can power (also when it is the only pin of the net).
    const powerInputs = ofType('power_in');
    if (powerInputs.length > 0 && powerOutputs.length === 0 && !pins.some((info) => SOURCE_CATEGORIES.has(info.definition.category))) {
      const target = powerInputs[0] as PinInfo;
      report(
        'ERC_POWER_NOT_DRIVEN',
        { net: net.name, pins: powerInputs.map((info) => describePin(refOf(info))).join(', ') },
        [{ kind: 'net', id: net.id }, ...powerInputs.map((info) => pinObject(refOf(info)))],
        pinLocation.get(pinKey(target.component.id, target.pin.id)),
      );
    }
    if (pins.length < 2) {
      continue;
    }
    const strong = [...outputs, ...powerOutputs];
    const first = pins[0] as PinInfo;
    const location = pinLocation.get(pinKey(first.component.id, first.pin.id));
    if (strong.length >= 2) {
      const worst = strong[0] as PinInfo;
      report(
        'ERC_OUTPUT_CONFLICT',
        { net: net.name, pins: strong.map((info) => describePin(refOf(info))).join(', ') },
        [{ kind: 'net', id: net.id }, ...strong.map((info) => pinObject(refOf(info)))],
        pinLocation.get(pinKey(worst.component.id, worst.pin.id)) ?? location,
      );
    } else if (outputs.length === 1 && ofType('open_collector').length + ofType('open_emitter').length > 0) {
      const mixed = [...outputs, ...ofType('open_collector'), ...ofType('open_emitter')];
      report(
        'ERC_OUTPUT_CONFLICT',
        { net: net.name, pins: mixed.map((info) => describePin(refOf(info))).join(', ') },
        [{ kind: 'net', id: net.id }, ...mixed.map((info) => pinObject(refOf(info)))],
        location,
        'warning',
        'erc.outputOpenCollector',
      );
    }
    const inputs = ofType('input');
    const driven = pins.some((info) => DRIVERS.has(info.pin.electricalType));
    if (inputs.length > 0 && !driven) {
      const target = inputs[0] as PinInfo;
      report(
        'ERC_FLOATING_INPUT',
        { net: net.name, pins: inputs.map((info) => describePin(refOf(info))).join(', ') },
        [{ kind: 'net', id: net.id }, ...inputs.map((info) => pinObject(refOf(info)))],
        pinLocation.get(pinKey(target.component.id, target.pin.id)) ?? location,
      );
    }
  }
  if (needsGround && !hasGroundNet && project.components.length > 0) {
    report('ERC_NO_GROUND_NET', {}, []);
  }

  // --- labels, wires ------------------------------------------------------------
  for (const { sheet } of sheetIndexes) {
    for (const label of sheet.labels) {
      if (!LABEL_NAME.test(label.name)) {
        report('ERC_INVALID_LABEL', { name: label.name }, [{ kind: 'label', id: label.id, sheetId: sheet.id }], {
          sheetId: sheet.id,
          x: label.x,
          y: label.y,
        });
      }
    }
    for (const port of sheet.powerPorts) {
      if (!LABEL_NAME.test(port.netName)) {
        report('ERC_INVALID_LABEL', { name: port.netName }, [{ kind: 'port', id: port.id, sheetId: sheet.id }], {
          sheetId: sheet.id,
          x: port.x,
          y: port.y,
        });
      }
    }
  }
  for (const label of connectivity.detachedLabels) {
    const sheet = project.schematic.sheets.find((entry) => entry.id === label.sheetId);
    const item = sheet?.labels.find((entry) => entry.id === label.id);
    report(
      'ERC_INVALID_LABEL',
      { name: label.name },
      [{ kind: 'label', id: label.id, sheetId: label.sheetId }],
      item ? { sheetId: label.sheetId, x: item.x, y: item.y } : undefined,
      'warning',
      'erc.detachedLabel',
    );
  }
  for (const port of connectivity.detachedPorts) {
    const sheet = project.schematic.sheets.find((entry) => entry.id === port.sheetId);
    const item = sheet?.powerPorts.find((entry) => entry.id === port.id);
    report(
      'ERC_INVALID_LABEL',
      { name: port.netName },
      [{ kind: 'port', id: port.id, sheetId: port.sheetId }],
      item ? { sheetId: port.sheetId, x: item.x, y: item.y } : undefined,
      'warning',
      'erc.detachedPort',
    );
  }
  for (const group of connectivity.groups) {
    for (const free of group.freeEnds) {
      report('ERC_DANGLING_WIRE', {}, [{ kind: 'wire', id: free.wireId, sheetId: free.sheetId }], {
        sheetId: free.sheetId,
        x: free.x,
        y: free.y,
      });
    }
  }

  // --- schematic vs. authoritative nets ------------------------------------------
  let counter = 0;
  const derived = deriveNets(project, library, () => {
    counter += 1;
    return `erc-temp-net-${counter}`;
  });
  for (const conflict of derived.nameConflicts) {
    report('ERC_NET_NAME_CONFLICT', { names: conflict.names.join(', '), chosen: conflict.chosen }, [{ kind: 'net', id: conflict.netId }]);
  }
  if (derived.changed) {
    const signature = (nets: readonly Net[]): Map<string, string> => {
      const map = new Map<string, string>();
      for (const net of nets) {
        for (const pin of net.pins) {
          map.set(pinRefKey(pin), net.pins.map((entry) => pinRefKey(entry)).sort().join('|'));
        }
      }
      return map;
    };
    const expected = signature(derived.nets);
    const actual = signature(project.nets);
    const reported = new Set<string>();
    for (const key of new Set([...expected.keys(), ...actual.keys()])) {
      if (expected.get(key) === actual.get(key)) {
        continue;
      }
      const info = pinInfo.get(key);
      const net = netOfPin.get(key);
      const marker = net?.id ?? key;
      if (reported.has(marker)) {
        continue;
      }
      reported.add(marker);
      const objects: CheckObjectRef[] = [];
      if (net) {
        objects.push({ kind: 'net', id: net.id });
      }
      if (info) {
        objects.push(pinObject({ componentId: info.component.id, pinId: info.pin.id }));
      }
      report(
        'ERC_INCONSISTENT_CONNECTIVITY',
        { net: net?.name ?? '-', pin: info ? describePin({ componentId: info.component.id, pinId: info.pin.id }) : key },
        objects,
        pinLocation.get(key),
      );
    }
  }

  // --- footprints -----------------------------------------------------------------
  for (const component of project.components) {
    const definition = definitions.get(component.id);
    if (!definition || definition.role === 'prototyping' || component.pcbPolicy === 'exclude') {
      continue;
    }
    const location = pinLocationOfComponent(component.id, sheetIndexes);
    if (!component.footprintId) {
      const key = definition.role === 'virtual' || (definition.footprintIds ?? []).length === 0 ? 'erc.noFootprintOption' : 'erc.missingFootprint';
      report('ERC_MISSING_FOOTPRINT', { reference: component.reference }, [{ kind: 'component', id: component.id }], location, 'warning', key);
      continue;
    }
    if (!options.footprints) {
      continue;
    }
    if (!options.footprints.has(component.footprintId)) {
      report('ERC_UNKNOWN_FOOTPRINT', { reference: component.reference, footprint: component.footprintId }, [
        { kind: 'component', id: component.id },
      ], location);
      continue;
    }
    const pads = new Set(options.footprints.padNumbers(component.footprintId) ?? []);
    const mapped = new Set(Object.values(component.padMap ?? {}));
    const missing = definition.pins
      .filter((pin) => pin.electricalType !== 'no_connect' && netOfPin.has(pinKey(component.id, pin.id)))
      .filter((pin) => !pads.has(pin.number) && !mapped.has(pin.id));
    if (missing.length > 0) {
      report(
        'ERC_FOOTPRINT_PIN_MISMATCH',
        { reference: component.reference, footprint: component.footprintId, pins: missing.map((pin) => pin.name || pin.id).join(', ') },
        [{ kind: 'component', id: component.id }],
        location,
      );
    }
  }

  // --- things that LOOK connected but are not -------------------------------------
  for (const { sheet, index } of sheetIndexes) {
    const wireGroup = new Map<Id, number>();
    for (const group of connectivity.groups) {
      for (const wire of group.wires) {
        if (wire.sheetId === sheet.id) {
          wireGroup.set(wire.id, group.index);
        }
      }
    }
    const byPosition = new Map<string, string[]>();
    for (const [key, placed] of index.pins) {
      const positionKey = `${placed.x};${placed.y}`;
      const list = byPosition.get(positionKey) ?? [];
      list.push(key);
      byPosition.set(positionKey, list);
    }
    for (const keys of byPosition.values()) {
      if (keys.length < 2) {
        continue;
      }
      const groups = new Set(keys.map((key) => connectivity.groupOfPin.get(key) ?? -1 - keys.indexOf(key)));
      if (groups.size > 1) {
        const firstKey = keys[0] as string;
        const placed = index.pins.get(firstKey);
        report(
          'ERC_VISUAL_OVERLAP',
          { detail: translate('erc.detail.pinOnPin', {}, locale) },
          keys.map((key) => {
            const info = pinInfo.get(key);
            return { kind: 'pin', id: info?.component.id ?? key, pinId: info?.pin.id ?? '', sheetId: sheet.id };
          }),
          placed ? { sheetId: sheet.id, x: placed.x, y: placed.y } : undefined,
        );
      }
    }
    const segments: Array<{ wireId: Id; a: Vec2; b: Vec2; group: number }> = [];
    for (const wire of sheet.wires) {
      const polyline = wirePolyline(index, wire);
      if (!polyline) {
        continue;
      }
      for (let segment = 0; segment + 1 < polyline.length; segment += 1) {
        segments.push({
          wireId: wire.id,
          a: polyline[segment] as Vec2,
          b: polyline[segment + 1] as Vec2,
          group: wireGroup.get(wire.id) ?? -1,
        });
      }
    }
    const touches = (point: Vec2, segment: { a: Vec2; b: Vec2 }): boolean =>
      point.x >= Math.min(segment.a.x, segment.b.x) - 1e-6 &&
      point.x <= Math.max(segment.a.x, segment.b.x) + 1e-6 &&
      point.y >= Math.min(segment.a.y, segment.b.y) - 1e-6 &&
      point.y <= Math.max(segment.a.y, segment.b.y) + 1e-6 &&
      pointSegmentClosest(point.x, point.y, segment.a.x, segment.a.y, segment.b.x, segment.b.y).distSq < 1e-10;
    for (const [key, placed] of index.pins) {
      const group = connectivity.groupOfPin.get(key);
      for (const segment of segments) {
        if (segment.group !== group && touches(placed, segment)) {
          const info = pinInfo.get(key);
          report(
            'ERC_VISUAL_OVERLAP',
            { detail: translate('erc.detail.pinOnWire', { pin: info ? `${info.component.reference}.${info.pin.name || info.pin.id}` : key }, locale) },
            [
              { kind: 'pin', id: info?.component.id ?? key, pinId: info?.pin.id ?? '', sheetId: sheet.id },
              { kind: 'wire', id: segment.wireId, sheetId: sheet.id },
            ],
            { sheetId: sheet.id, x: placed.x, y: placed.y },
          );
          break;
        }
      }
    }
    for (const group of connectivity.groups) {
      for (const free of group.freeEnds) {
        if (free.sheetId !== sheet.id) {
          continue;
        }
        for (const segment of segments) {
          if (segment.wireId !== free.wireId && segment.group !== group.index && touches(free, segment)) {
            report(
              'ERC_VISUAL_OVERLAP',
              { detail: translate('erc.detail.wireEndOnWire', {}, locale) },
              [
                { kind: 'wire', id: free.wireId, sheetId: sheet.id },
                { kind: 'wire', id: segment.wireId, sheetId: sheet.id },
              ],
              { sheetId: sheet.id, x: free.x, y: free.y },
            );
            break;
          }
        }
      }
    }
  }

  violations.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'error' ? -1 : 1;
    }
    return a.ruleId === b.ruleId ? (a.id < b.id ? -1 : 1) : a.ruleId < b.ruleId ? -1 : 1;
  });
  return {
    violations,
    errorCount: violations.filter((violation) => violation.severity === 'error').length,
    warningCount: violations.filter((violation) => violation.severity === 'warning').length,
    disclaimer: translate('erc.disclaimer', {}, locale),
  };
}

function pinLocationOfComponent(
  componentId: Id,
  sheetIndexes: ReadonlyArray<{ sheet: { id: Id; symbols: ReadonlyArray<{ componentId: Id; x: number; y: number }> } }>,
): { sheetId: Id; x: number; y: number } | undefined {
  for (const { sheet } of sheetIndexes) {
    const symbol = sheet.symbols.find((entry) => entry.componentId === componentId);
    if (symbol) {
      return { sheetId: sheet.id, x: symbol.x, y: symbol.y };
    }
  }
  return undefined;
}
