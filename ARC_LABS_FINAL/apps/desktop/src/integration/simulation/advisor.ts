/**
 * "What is wrong with my circuit?" - the mistakes beginners make, found in the drawn circuit and in the
 * newest result, each with the reason in plain words and, where that is possible, the edit that puts it right.
 *
 * Pure: it reads a project and returns findings; the edits are ordinary commands of the core, so a fix is
 * one undo step. A finding is only offered with a fix when the fix, applied to a copy, removes the finding.
 */
import { applyCommand, type ProjectCommand } from '@notreda/core/src/core/project/commands';
import { createComponentInstance } from '@notreda/core/src/core/project/factory';
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, PinReference, Project, SimulationResult } from '@notreda/shared';
import { nextE12 } from './benchEffects';
import type { BurntPart } from './damage';
import { readSimulationSettings } from './settings';

export type FindingCode =
  | 'no-source'
  | 'short-circuit'
  | 'led-reversed'
  | 'led-no-resistor'
  | 'capacitor-reversed'
  | 'no-common-ground'
  | 'part-bridged'
  | 'part-unconnected'
  | 'pin-open'
  | 'supply-missing'
  | 'rail-dead'
  | 'overload'
  | 'program-pin'
  | 'program-missing';

export type FindingFix = { kind: 'commands'; commands: ProjectCommand[] } | { kind: 'connect'; from: PinReference; to: PinReference };

export interface Finding {
  code: FindingCode;
  severity: 'error' | 'warning' | 'hint';
  /** The parts it is about; the first one is shown when the finding is clicked. */
  componentIds: string[];
  title: string;
  text: string;
  fix?: FindingFix & { label: string };
}

export interface AdvisorInput {
  project: Project;
  resolve(definitionId: string): ComponentDefinition | undefined;
  /** Newest result of the circuit as it is now. */
  result?: SimulationResult | null;
  burnt?: ReadonlyMap<string, BurntPart>;
  /** Arduino pins a board uses in its program ("d13", "a0") and the board has no part on. */
  programPins?: ReadonlyMap<string, readonly string[]>;
  /** Boards without a program. */
  boardsWithoutProgram?: readonly string[];
  locale: 'tr' | 'en';
}

interface Part {
  component: ComponentInstance;
  definition: ComponentDefinition;
  modelId: string | null;
  /** Net of every connected pin. */
  nets: Map<string, string>;
}

const isCarrier = (part: Part): boolean => part.definition.category === 'breadboards' || part.definition.category === 'wires';
const isLed = (part: Part): boolean => part.modelId === 'led';
const isBattery = (part: Part): boolean => part.definition.category === 'power-sources' || (part.modelId !== null && /^battery|generator|power-supply|source/.test(part.modelId));
const isBoard = (part: Part): boolean => part.definition.category === 'microcontrollers';
const isResistive = (part: Part): boolean => part.modelId !== null && /resistor|potentiometer|thermistor|photoresistor|inductor|motor|lamp|buzzer|relay/.test(part.modelId);
const isIsolator = (part: Part): boolean => part.modelId !== null && /relay|optocoupler|isolat|transformer/.test(part.modelId);
const isRegulator = (part: Part): boolean => part.modelId !== null && /regulator|78xx|79xx|lm317|ldo|buck|boost|charger/.test(part.modelId);
const isSwitch = (part: Part): boolean => part.modelId !== null && /switch|button/.test(part.modelId);
const isPolarized = (part: Part): boolean => part.modelId === 'capacitor' && part.definition.pins.some((pin) => /anode|pos|\+/i.test(`${pin.id}${pin.name}`));

/** Rails of the circuit: nets held by a source, with their level against the ground of that source. */
type Rail = 'plus' | 'minus' | 'signal';

class Circuit {
  readonly parts: Part[];
  readonly byId: Map<string, Part>;
  readonly rails = new Map<string, Rail>();
  /** A built-in instrument feeds the circuit. */
  fed = false;
  private readonly partsOfNet = new Map<string, Part[]>();

  constructor(
    readonly project: Project,
    readonly resolve: AdvisorInput['resolve'],
  ) {
    const netOf = new Map<string, string>();
    for (const net of project.nets) for (const pin of net.pins) netOf.set(`${pin.componentId}\u0000${pin.pinId}`, net.id);
    this.parts = project.components.flatMap((component): Part[] => {
      const definition = resolve(component.definitionId);
      if (!definition) return [];
      const simulation = readSimulationExtension(definition);
      const nets = new Map<string, string>();
      for (const pin of definition.pins) {
        const net = netOf.get(`${component.id}\u0000${pin.id}`);
        if (net !== undefined) nets.set(pin.id, net);
      }
      return [{ component, definition, modelId: simulation?.kind === 'model' ? simulation.modelId : null, nets }];
    });
    this.byId = new Map(this.parts.map((part) => [part.component.id, part]));
    for (const part of this.parts) {
      if (isCarrier(part)) continue;
      for (const net of new Set(part.nets.values())) {
        const known = this.partsOfNet.get(net);
        if (known) known.push(part);
        else this.partsOfNet.set(net, [part]);
      }
    }
    // The built-in instruments feed the circuit without standing on the bench.
    const { functionGenerator, powerSupply } = readSimulationSettings(project).instruments;
    for (const instrument of [functionGenerator, powerSupply]) {
      if (!instrument.enabled) continue;
      this.fed = true;
      const at = (pin: PinReference | null): string | undefined => (pin ? netOf.get(`${pin.componentId}\u0000${pin.pinId}`) : undefined);
      const [plus, minus] = [at(instrument.positive), at(instrument.negative)];
      if (plus !== undefined) this.rails.set(plus, 'plus');
      if (minus !== undefined) this.rails.set(minus, 'minus');
    }
    for (const part of this.parts) {
      if (!isBattery(part) && !isBoard(part)) continue;
      for (const pin of part.definition.pins) {
        const net = part.nets.get(pin.id);
        if (net === undefined) continue;
        const rail = this.railOf(part, pin.id);
        if (rail && this.rails.get(net) !== 'plus' && this.rails.get(net) !== 'minus') this.rails.set(net, rail);
      }
    }
  }

  railOf(part: Part, pinId: string): Rail | null {
    const pin = part.definition.pins.find((candidate) => candidate.id === pinId);
    if (!pin) return null;
    if (pin.electricalType === 'ground' || /^(neg|minus|gnd)/i.test(pin.id)) return 'minus';
    if (pin.electricalType === 'power-out' || /^(pos|plus)/i.test(pin.id)) return 'plus';
    return isBoard(part) && /bidirectional|output|tri-state|analog/.test(pin.electricalType) ? 'signal' : null;
  }

  on(net: string): readonly Part[] {
    return this.partsOfNet.get(net) ?? [];
  }

  /** Rails that are reached from a net over the given kind of parts, without passing another rail or the part itself. */
  reach(net: string, through: (part: Part) => boolean, without: Part): Set<Rail> {
    const found = new Set<Rail>();
    const seen = new Set([net]);
    const open = [net];
    for (const current of open) {
      const rail = this.rails.get(current);
      if (rail) {
        found.add(rail);
        continue;
      }
      for (const part of this.on(current)) {
        if (part === without || !through(part)) continue;
        for (const next of part.nets.values()) {
          if (!seen.has(next)) {
            seen.add(next);
            open.push(next);
          }
        }
      }
    }
    return found;
  }
}

/** Turns a part with two leads round: its leads change places on the bench and in the circuit. */
export function flipPart(project: Project, componentId: string, definition: ComponentDefinition): ProjectCommand[] | null {
  const component = project.components.find((entry) => entry.id === componentId);
  const [first, second] = definition.pins;
  if (!component || !first || !second || definition.pins.length !== 2) return null;
  const { rotation, position } = component.transform;
  // The leads change places when the part turns by half about the middle between them.
  const middle = { x: ((first.position?.x ?? 0) + (second.position?.x ?? 0)) / 2, z: ((first.position?.z ?? 0) + (second.position?.z ?? 0)) / 2 };
  const angle = (rotation.y * Math.PI) / 180;
  const shift = { x: 2 * (middle.x * Math.cos(angle) + middle.z * Math.sin(angle)), z: 2 * (-middle.x * Math.sin(angle) + middle.z * Math.cos(angle)) };
  const commands: ProjectCommand[] = [
    { type: 'component/set-transform', componentId, transform: { position: { x: position.x + shift.x, y: position.y, z: position.z + shift.z }, rotation: { ...rotation, y: (rotation.y + 180) % 360 } } },
  ];
  const swap = (pin: PinReference): PinReference => (pin.componentId === componentId ? { componentId, pinId: pin.pinId === first.id ? second.id : first.id } : pin);
  const wires = project.wires.filter((wire) => wire.from.componentId === componentId || wire.to.componentId === componentId);
  for (const wire of wires) commands.push({ type: 'connectivity/remove-wire', wireId: wire.id });
  for (const wire of wires) commands.push({ type: 'connectivity/connect', from: swap(wire.from), to: swap(wire.to), kind: wire.kind, ...(wire.color ? { color: wire.color } : {}) });
  return commands;
}

/** Puts a resistor into a jumper wire: it stands free beside the board, one new wire on each side. */
function resistorInWire(project: Project, wireId: string, ohms: number, definition: ComponentDefinition, near: ComponentInstance): ProjectCommand[] | null {
  const wire = project.wires.find((entry) => entry.id === wireId);
  const [a, b] = definition.pins;
  if (!wire || !a || !b) return null;
  // In front of everything that stands on the bench, so that it collides with nothing.
  const front = Math.max(...project.components.map((component) => component.transform.position.z), near.transform.position.z);
  const component = createComponentInstance(project, definition, { position: { x: near.transform.position.x, y: 0, z: front + 45 }, rotation: { x: 0, y: 0, z: 0 } });
  component.parameters = { ...component.parameters, resistance: ohms };
  return [
    { type: 'component/add', component, definition },
    { type: 'connectivity/remove-wire', wireId },
    { type: 'connectivity/connect', from: wire.from, to: { componentId: component.id, pinId: a.id }, kind: 'jumper', ...(wire.color ? { color: wire.color } : {}) },
    { type: 'connectivity/connect', from: { componentId: component.id, pinId: b.id }, to: wire.to, kind: 'jumper', ...(wire.color ? { color: wire.color } : {}) },
  ];
}

/** The findings of a circuit, the most important first. */
export function examineCircuit(input: AdvisorInput): Finding[] {
  return [...findings(input, true)].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
}

const ORDER: readonly Finding['severity'][] = ['error', 'warning', 'hint'];
/** An LED carries this much without a second thought (A); the resistor offered keeps it below. */
const LED_CURRENT = 0.015;

function findings(input: AdvisorInput, withFixes: boolean): Finding[] {
  const { project, resolve, locale } = input;
  const say = (turkish: string, english: string): string => (locale === 'en' ? english : turkish);
  const circuit = new Circuit(project, resolve);
  const list: Finding[] = [];
  const active = circuit.parts.filter((part) => !isCarrier(part));
  if (active.length === 0) return list;
  const name = (part: Part): string => part.component.reference;
  const sources = active.filter((part) => isBattery(part) || isBoard(part));

  /** Offers an edit only when it makes the finding go away on a copy of the project. */
  const proven = (code: FindingCode, componentId: string, commands: ProjectCommand[] | null, label: string): Finding['fix'] => {
    if (!withFixes || !commands) return undefined;
    try {
      const copy = commands.reduce((state, command) => applyCommand(state, command, { resolver: resolve }), project);
      const left = findings({ ...input, project: copy, result: null }, false).some((finding) => finding.code === code && finding.componentIds.includes(componentId));
      return left ? undefined : { kind: 'commands', commands, label };
    } catch {
      return undefined;
    }
  };

  // A circuit that is only measured (the resistance of a part, a continuity test) needs no source.
  const measured = active.some((part) => part.definition.category === 'instruments');
  if (sources.length === 0 && !circuit.fed && !measured) {
    list.push({
      code: 'no-source',
      severity: 'error',
      componentIds: [],
      title: say('Devrede güç kaynağı yok', 'The circuit has no source'),
      text: say('Pil, güç kaynağı ya da bir kart ekleyin; onsuz hiçbir akım akmaz.', 'Add a battery, a supply or a board; without one no current flows.'),
    });
  }

  for (const part of sources) {
    const plus = new Set<string>();
    const minus = new Set<string>();
    for (const [pinId, net] of part.nets) {
      const rail = circuit.railOf(part, pinId);
      if (rail === 'plus') plus.add(net);
      else if (rail === 'minus') minus.add(net);
    }
    const joined = [...plus].find((net) => minus.has(net));
    if (joined === undefined) continue;
    // Which wire joins the two is tried out, the newest one first: it is most likely the one that was drawn by mistake.
    const wires = project.wires.filter((wire) => wire.netId === joined && wire.kind !== 'contact').reverse();
    let fix: Finding['fix'];
    for (const wire of wires.slice(0, 24)) {
      fix = proven('short-circuit', part.component.id, [{ type: 'connectivity/remove-wire', wireId: wire.id }], say('Kabloyu çıkar', 'Take the wire out'));
      if (fix) break;
    }
    list.push({
      code: 'short-circuit',
      severity: 'error',
      componentIds: [part.component.id],
      title: say(`${name(part)} kısa devre`, `${name(part)} is short-circuited`),
      text: say('Artı ile eksi doğrudan birbirine bağlı. Gerçekte kablo ısınır, pil zarar görür. İkisini birleştiren kabloyu çıkarın.', 'Plus and minus are joined directly. In reality the wire heats up and the battery is damaged. Take out the wire that joins them.'),
      ...(fix ? { fix } : {}),
    });
  }

  for (const part of active) {
    if (part.definition.pins.length !== 2) continue;
    const [first, second] = part.definition.pins.map((pin) => part.nets.get(pin.id));
    if (first !== undefined && first === second && !isBattery(part)) {
      list.push({
        code: 'part-bridged',
        severity: 'error',
        componentIds: [part.component.id],
        title: say(`${name(part)} iki ucu aynı yerde`, `Both ends of ${name(part)} are in the same place`),
        text: say('İki bacağı aynı breadboard şeridinde ya da aynı bağlantıda; akım parçanın içinden geçmez. Bacakları farklı sütunlara takın.', 'Both leads sit in the same strip or connection, so no current passes through the part. Put its leads into different columns.'),
      });
    }
  }

  const always = (part: Part): boolean => isResistive(part) || isSwitch(part);
  for (const part of active) {
    if (!isLed(part) && !isPolarized(part)) continue;
    const positivePin = part.definition.pins.find((pin) => /anode|pos|\+/i.test(`${pin.id}${pin.name}`));
    const negativePin = part.definition.pins.find((pin) => pin !== positivePin);
    const plusNet = positivePin && part.nets.get(positivePin.id);
    const minusNet = negativePin && part.nets.get(negativePin.id);
    if (!plusNet || !minusNet || plusNet === minusNet) continue;
    const atPlus = circuit.reach(plusNet, always, part);
    const atMinus = circuit.reach(minusNet, always, part);
    const reversed = atPlus.has('minus') && !atPlus.has('plus') && !atPlus.has('signal') && (atMinus.has('plus') || atMinus.has('signal')) && !atMinus.has('minus');
    if (reversed) {
      const code = isLed(part) ? 'led-reversed' : 'capacitor-reversed';
      list.push({
        code,
        severity: 'error',
        componentIds: [part.component.id],
        title: isLed(part) ? say(`${name(part)} ters takılmış`, `${name(part)} is the wrong way round`) : say(`${name(part)} kutupları ters`, `${name(part)} has its poles swapped`),
        text: isLed(part)
          ? say('Uzun bacak (anot) artı tarafa, kısa bacak (katot) eksi tarafa gelmeli. Bu hâliyle akım geçmez, LED yanmaz.', 'The long lead (anode) belongs on the plus side, the short one (cathode) on the minus side. As it is no current flows and the LED stays dark.')
          : say('Elektrolitik kondansatörün artı ucu yüksek gerilim tarafına gelmeli; ters takılan gerçekte patlayabilir.', 'The plus lead of an electrolytic capacitor belongs on the higher voltage; the other way round it can burst.'),
        fix: proven(code, part.component.id, flipPart(project, part.component.id, part.definition), say('Ters çevir', 'Turn it round')),
      });
    }
    if (!isLed(part)) continue;
    // Both ends reach a rail over wires and switches alone: nothing limits the current.
    const bareA = circuit.reach(plusNet, isSwitch, part);
    const bareB = circuit.reach(minusNet, isSwitch, part);
    if (bareA.size > 0 && bareB.size > 0) {
      const resistor = resolve('resistor-axial');
      const volts = sourceVoltage(circuit);
      const drop = typeof part.component.parameters.forwardVoltage === 'number' ? part.component.parameters.forwardVoltage : 2;
      const ohms = nextE12(Math.max(100, (volts - drop) / LED_CURRENT));
      let fix: Finding['fix'];
      if (resistor && withFixes) {
        const wires = project.wires.filter((wire) => wire.kind !== 'contact' && (wire.netId === plusNet || wire.netId === minusNet));
        for (const wire of wires) {
          fix = proven('led-no-resistor', part.component.id, resistorInWire(project, wire.id, ohms, resistor, part.component), say(`${ohms} Ω direnç ekle`, `Add a ${ohms} Ω resistor`));
          if (fix) break;
        }
      }
      list.push({
        code: 'led-no-resistor',
        severity: 'error',
        componentIds: [part.component.id],
        title: say(`${name(part)} önünde direnç yok`, `${name(part)} has no resistor`),
        text: say(`LED akımı kendisi sınırlamaz; ${formatNumber(volts, locale)} V’ta saniyeler içinde yanar. Seri bir direnç bağlayın (burada ${ohms} Ω uygundur).`, `An LED does not limit its current; at ${formatNumber(volts, locale)} V it burns within seconds. Put a resistor in series (${ohms} Ω fits here).`),
        ...(fix ? { fix } : {}),
      });
    }
  }

  // Sources that work together need one common zero.
  const grounds = sources.flatMap((part) => {
    const pin = part.definition.pins.find((candidate) => circuit.railOf(part, candidate.id) === 'minus' && part.nets.has(candidate.id)) ?? part.definition.pins.find((candidate) => circuit.railOf(part, candidate.id) === 'minus');
    return pin && part.nets.size > 0 ? [{ part, pin: { componentId: part.component.id, pinId: pin.id }, net: part.nets.get(pin.id) }] : [];
  });
  // Sources that share a pole belong together: the same zero, or batteries in series.
  const family = new Map(grounds.map(({ part }) => [part, part]));
  const eldest = (part: Part): Part => {
    const parent = family.get(part) ?? part;
    return parent === part ? part : eldest(parent);
  };
  for (const a of grounds) {
    for (const b of grounds) {
      if (a.part === b.part) continue;
      const together = [...a.part.nets].some(([pinId, net]) => circuit.on(net).includes(b.part) && (circuit.railOf(a.part, pinId) === 'minus' || (isBattery(a.part) && isBattery(b.part))));
      if (together) family.set(eldest(a.part), eldest(b.part));
    }
  }
  const [reference, ...others] = grounds;
  if (reference) {
    for (const other of others) {
      if (eldest(other.part) === eldest(reference.part)) continue;
      // Parts that isolate are there to keep the two apart; sources without a part in common are two circuits.
      const shared = active.some((part) => part !== other.part && part !== reference.part && !isIsolator(part) && [...part.nets.values()].some((net) => circuit.on(net).includes(other.part)) && [...part.nets.values()].some((net) => circuit.on(net).includes(reference.part)));
      if (!shared) continue;
      list.push({
        code: 'no-common-ground',
        severity: 'error',
        componentIds: [other.part.component.id, reference.part.component.id],
        title: say(`${name(other.part)} ile ${name(reference.part)} toprakları ayrı`, `${name(other.part)} and ${name(reference.part)} have no common ground`),
        text: say('İki kaynağın eksi uçları birleşmezse aralarında akım dolaşamaz ve sinyaller anlaşılmaz. GND’leri birbirine bağlayın.', 'Unless the minus sides of both sources are joined, no current returns and signals mean nothing. Connect the grounds.'),
        fix: { kind: 'connect', from: other.pin, to: reference.pin, label: say('GND’leri bağla', 'Connect the grounds') },
      });
    }
  }

  for (const part of active) {
    const connected = part.nets.size;
    const passive = part.definition.pins.length <= 4;
    if (connected === 0) {
      list.push({
        code: 'part-unconnected',
        severity: 'warning',
        componentIds: [part.component.id],
        title: say(`${name(part)} hiçbir yere bağlı değil`, `${name(part)} is not connected`),
        text: say('Bacaklarını breadboard’a takın ya da kabloyla bağlayın.', 'Put its leads into the breadboard or connect them with wires.'),
      });
      continue;
    }
    // A lead whose net holds nothing else goes nowhere.
    const lonely = part.definition.pins.filter((pin) => {
      const net = part.nets.get(pin.id);
      return net === undefined ? passive && !isBoard(part) : circuit.on(net).length < 2 && passive;
    });
    if (passive && !isBoard(part) && lonely.length > 0 && lonely.length < part.definition.pins.length && !sharesInside(part)) {
      list.push({
        code: 'pin-open',
        severity: 'warning',
        componentIds: [part.component.id],
        title: say(`${name(part)}: ${lonely.map((pin) => pin.name).join(', ')} boşta`, `${name(part)}: ${lonely.map((pin) => pin.name).join(', ')} open`),
        text: say('Bu bacağın bulunduğu şeritte başka hiçbir şey yok; devre burada kopuk.', 'Nothing else is on the strip of this lead; the circuit is interrupted here.'),
      });
    }
  }

  // A chip or module needs both supply pins on a rail.
  const plusPin = sources.flatMap((part) => part.definition.pins.filter((pin) => circuit.railOf(part, pin.id) === 'plus' && (!isBoard(part) || /5v/i.test(`${pin.id}${pin.name}`))).map((pin) => ({ componentId: part.component.id, pinId: pin.id })))[0];
  const minusPin = grounds[0]?.pin;
  for (const part of active) {
    // A regulator makes a supply; what stands at its pins is what the circuit is about.
    if (isBoard(part) || isBattery(part) || isRegulator(part) || part.nets.size === 0) continue;
    const needs = part.definition.pins.filter((pin) => pin.electricalType === 'power-in' || (pin.electricalType === 'ground' && part.definition.pins.some((other) => other.electricalType === 'power-in')));
    const missing = needs.filter((pin) => {
      const net = part.nets.get(pin.id);
      return net === undefined || circuit.reach(net, always, part).size === 0;
    });
    const pin = missing[0];
    if (!pin) continue;
    const target = pin.electricalType === 'ground' ? minusPin : plusPin;
    list.push({
      code: 'supply-missing',
      severity: 'error',
      componentIds: [part.component.id],
      title: say(`${name(part)} beslenmiyor`, `${name(part)} has no supply`),
      text: say(`${missing.map((entry) => entry.name).join(', ')} bacağı kaynağa bağlı değil; parça çalışmaz.`, `${missing.map((entry) => entry.name).join(', ')} is not connected to a source; the part does not work.`),
      ...(target ? { fix: { kind: 'connect' as const, from: { componentId: part.component.id, pinId: pin.id }, to: target, label: say(`${pin.name} bağla`, `Connect ${pin.name}`) } } : {}),
    });
  }

  for (const [componentId, part] of input.burnt ?? []) {
    const known = circuit.byId.get(componentId);
    if (!known || list.some((finding) => finding.componentIds.includes(componentId) && finding.severity === 'error')) continue;
    list.push({
      code: 'overload',
      severity: 'error',
      componentIds: [componentId],
      title: say(`${name(known)} yandı`, `${name(known)} burnt`),
      text: say(`Kaldırabileceğinin ${formatNumber(part.value / part.limit, locale)} katını taşıdı. Akımı sınırlayın ya da daha güçlü bir parça seçin.`, `It carried ${formatNumber(part.value / part.limit, locale)} times what it may. Limit the current or choose a stronger part.`),
    });
  }

  for (const componentId of input.boardsWithoutProgram ?? []) {
    const part = circuit.byId.get(componentId);
    if (!part) continue;
    list.push({
      code: 'program-missing',
      severity: 'warning',
      componentIds: [componentId],
      title: say(`${name(part)} üzerinde program yok`, `${name(part)} has no program`),
      text: say('Kart ne yapacağını bilmiyor. Simülasyon › Kod sekmesinde “Devreme göre kod oluştur” ile başlayın.', 'The board does not know what to do. Start with “Create code from my circuit” in Simulation › Code.'),
    });
  }
  for (const [componentId, pins] of input.programPins ?? []) {
    const part = circuit.byId.get(componentId);
    const idle = pins.filter((pinId) => {
      const net = part?.nets.get(pinId);
      return net === undefined || circuit.on(net).length < 2;
    });
    if (!part || idle.length === 0) continue;
    const names = idle.map((pinId) => pinId.toUpperCase()).join(', ');
    list.push({
      code: 'program-pin',
      severity: 'warning',
      componentIds: [componentId],
      title: say(`Programdaki ${names} boşta`, `${names} of the program is open`),
      text: say('Program bu bacağı kullanıyor ama karta orada hiçbir şey bağlı değil. Kabloyu ya da programdaki numarayı değiştirin.', 'The program uses this pin but nothing is connected to it. Move the wire or change the number in the program.'),
    });
  }
  return list;
}

/** Four-legged buttons and the like: pins that are one inside the part are not open. */
const sharesInside = (part: Part): boolean => (part.definition.internalConnections?.length ?? 0) > 0;

const formatNumber = (value: number, locale: 'tr' | 'en'): string => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'tr-TR', { maximumFractionDigits: 1 }).format(value);

/** The highest voltage a source of the circuit offers. */
function sourceVoltage(circuit: Circuit): number {
  let highest = 0;
  for (const part of circuit.parts) {
    if (isBattery(part)) {
      const value = part.component.parameters.voltage ?? part.definition.parameters.find((parameter) => parameter.id === 'voltage')?.default;
      if (typeof value === 'number') highest = Math.max(highest, value);
    } else if (isBoard(part)) highest = Math.max(highest, 5);
  }
  return highest || 5;
}
