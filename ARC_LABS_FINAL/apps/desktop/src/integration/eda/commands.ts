/**
 * An edit made in the schematic or PCB editor -> commands of the core.
 *
 * The editors never change anything themselves: in controlled mode an edit arrives as a command
 * on their project form. It is applied to the projection with the editors' own reducer, and the
 * difference between the two project states is expressed in commands of the core:
 *
 *   editors                                  core
 *   ---------------------------------------  -------------------------------------------------
 *   component added (symbol placed)          component/add, parked beside the 3D circuit and
 *                                            marked "placement unresolved"
 *   component removed                        component/remove
 *   reference, parameters, value text        component/update, component/set-parameter
 *   footprint, pad map, PCB policy           component/set-extension
 *   two groups of pins joined                connectivity/connect, kind "logical" — a connection
 *                                            the 3D workspace has no wire for yet
 *   pins separated                           connectivity/remove-wire for the logical wires that
 *                                            joined them. A connection that exists physically
 *                                            (jumper wire, breadboard strip) is NOT undone from
 *                                            the schematic: the edit is refused.
 *   net renamed, ground or supply symbol     net/update
 *   schematic / PCB document changed         schematic/replace, pcb/replace
 *
 * Before anything is dispatched, the commands are applied to a copy of the core document and
 * the result is projected back: only when it shows the components and the connectivity the
 * editor asked for is the edit accepted. Electrical correctness comes before the drawing.
 */
import { electricalPinOf } from '@notreda/components';
import { applyCommand as applyCoreCommand, type ProjectCommand } from '@notreda/core/src/core/project/commands';
import { nextNetName } from '@notreda/core/src/core/project/connectivity';
import { createComponentInstance } from '@notreda/core/src/core/project/factory';
import { applyCommand as applyEdaCommand, type EditCommand, type Net as EdaNet, type Project as EdaProject } from '@notreda/pcb-schematic';
import type { ComponentDefinition, ComponentInstance, ParameterValue, PinReference, Project } from '@notreda/shared';
import { EDA_MODULE_ID, parseValue, valueText, type EdaPart } from './library';
import { readInstanceData, toPcbEnvelope, toSchematicEnvelope, type InstanceData, type Projection, type Projector } from './projection';
import { physicalGroups } from './unresolved';

export type RefusalCode = 'PHYSICAL_CONNECTION' | 'UNKNOWN_COMPONENT_TYPE' | 'INVALID_EDIT' | 'CONNECTIVITY_MISMATCH' | 'NET_NAME_TAKEN';

export interface Refusal {
  code: RefusalCode;
  /** Message for the user (Turkish). */
  message: string;
  details?: string;
}

export type Translation = { ok: true; command: ProjectCommand | null; nextCore: Project } | { ok: false; refusal: Refusal };

export interface TranslateContext {
  resolve(definitionId: string): ComponentDefinition | undefined;
  /** Projects a core document the way the editors will see it (no completion of the drawing). */
  projector: Projector;
}

const REFERENCE = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const AUTOMATIC_NAME = /^NET\d+$/;
const EDITOR_AUTOMATIC_NAME = /^N\$\d+$/;
const pinId = (pin: { componentId: string; pinId: string }): string => `${pin.componentId}\u0000${pin.pinId}`;

function partitionOf(nets: readonly EdaNet[]): string[] {
  return nets
    .filter((net) => net.pins.length >= 2)
    .map((net) => net.pins.map(pinId).sort().join('\u0001'))
    .sort();
}

/**
 * Pins the edit attached a schematic wire to. When the edit joins two groups of pins, the
 * connection is recorded between these pins — the ones the user drew it to — and not between
 * arbitrary members of the two groups.
 */
function pinsWiredBy(before: EdaProject, after: EdaProject): Set<string> {
  const known = new Map<string, EdaProject['schematic']['sheets'][number]['wires'][number]>();
  for (const sheet of before.schematic.sheets) for (const wire of sheet.wires) known.set(`${sheet.id}\u0000${wire.id}`, wire);
  const wired = new Set<string>();
  for (const sheet of after.schematic.sheets) {
    for (const wire of sheet.wires) {
      const previous = known.get(`${sheet.id}\u0000${wire.id}`);
      for (const which of ['start', 'end'] as const) {
        const end = wire[which];
        if (end.kind !== 'pin') continue;
        const old = previous?.[which];
        if (old && old.kind === 'pin' && old.componentId === end.componentId && old.pinId === end.pinId) continue;
        wired.add(pinId(end));
      }
    }
  }
  return wired;
}

const NATURAL = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Half of the larger side of a component seen from above: how far it reaches from its origin, however it is turned. */
const reachOf = (definition: ComponentDefinition | undefined): number => (definition ? Math.max(definition.dimensions.width, definition.dimensions.depth) / 2 : 0);

/** Free space between the bench and a component that waits beside it, and between two that wait. */
const PARKING_GAP = 15;

/**
 * Where components that were added in the schematic wait: on the bench, to the right of the right
 * edge of everything that is there (a breadboard reaches far beyond its origin).
 */
function parkingPosition(project: Project, resolve: (definitionId: string) => ComponentDefinition | undefined): { edge: number; z: number } {
  let edge = -Infinity;
  let minZ = Infinity;
  for (const component of project.components) {
    edge = Math.max(edge, component.transform.position.x + reachOf(resolve(component.definitionId)));
    minZ = Math.min(minZ, component.transform.position.z);
  }
  if (!Number.isFinite(edge)) return { edge: -PARKING_GAP, z: 0 };
  return { edge, z: Math.round(Number.isFinite(minZ) ? minZ : 0) };
}

function instanceDataCommand(component: ComponentInstance, data: InstanceData): ProjectCommand {
  return { type: 'component/set-extension', componentId: component.id, key: EDA_MODULE_ID, value: Object.keys(data).length > 0 ? data : undefined };
}

/** Translates one edit of the editors. `before` is the project the editors hold: the projection of `core`, with the drawing completed. */
export function translateEdit(core: Project, before: EdaProject, projection: Projection, command: EditCommand, context: TranslateContext): Translation {
  let after: EdaProject;
  try {
    after = applyEdaCommand(before, command).project;
  } catch (error) {
    return { ok: false, refusal: { code: 'INVALID_EDIT', message: 'Düzenleme uygulanamadı.', details: error instanceof Error ? error.message : String(error) } };
  }
  const commands: ProjectCommand[] = [];
  const beforeComponents = new Map(before.components.map((component) => [component.id, component]));
  const afterComponents = new Map(after.components.map((component) => [component.id, component]));
  const coreComponents = new Map(core.components.map((component) => [component.id, component]));
  const partOf = new Map<string, EdaPart>(projection.parts);
  const addedIds = new Set<string>();

  // Components -------------------------------------------------------------------------------
  const parking = parkingPosition(core, context.resolve);
  let parkingEdge = parking.edge;
  for (const component of after.components) {
    if (beforeComponents.has(component.id)) continue;
    const definition = context.resolve(component.definitionId);
    if (!definition) {
      return { ok: false, refusal: { code: 'UNKNOWN_COMPONENT_TYPE', message: `“${component.definitionId}” bileşen kütüphanesinde yok; şemaya eklenemez.` } };
    }
    if (!REFERENCE.test(component.reference)) {
      return { ok: false, refusal: { code: 'INVALID_EDIT', message: `“${component.reference}” geçerli bir referans adı değil.` } };
    }
    const reach = reachOf(definition);
    const instance = createComponentInstance(core, definition, { position: { x: Math.round(parkingEdge + PARKING_GAP + reach), y: 0, z: parking.z }, rotation: { x: 0, y: 0, z: 0 } });
    parkingEdge = instance.transform.position.x + reach;
    const parameters = { ...instance.parameters };
    for (const [parameterId, value] of Object.entries(component.parameters ?? {})) {
      if (definition.parameters.some((parameter) => parameter.id === parameterId)) parameters[parameterId] = value;
    }
    // The component exists in the circuit, but nobody has put it on the bench yet.
    const data: InstanceData = { placement: 'unresolved' };
    if (component.pcbPolicy) data.pcbPolicy = component.pcbPolicy;
    commands.push({ type: 'component/add', definition, component: { ...instance, id: component.id, reference: component.reference, parameters, extensions: { [EDA_MODULE_ID]: data } } });
    addedIds.add(component.id);
    const part = context.projector.partFor(definition);
    partOf.set(component.id, part);
  }
  for (const component of before.components) {
    if (!afterComponents.has(component.id) && coreComponents.has(component.id)) commands.push({ type: 'component/remove', componentId: component.id });
  }
  for (const component of after.components) {
    const previous = beforeComponents.get(component.id);
    const source = coreComponents.get(component.id);
    if (!previous || !source || previous === component) continue;
    const part = partOf.get(component.id);
    if (component.reference !== previous.reference) {
      if (!REFERENCE.test(component.reference)) return { ok: false, refusal: { code: 'INVALID_EDIT', message: `“${component.reference}” geçerli bir referans adı değil.` } };
      commands.push({ type: 'component/update', componentId: component.id, patch: { reference: component.reference } });
    }
    for (const [parameterId, value] of Object.entries(component.parameters ?? {})) {
      if (previous.parameters?.[parameterId] !== value && part?.core.parameters.some((parameter) => parameter.id === parameterId)) {
        commands.push({ type: 'component/set-parameter', componentId: component.id, parameterId, value: value as ParameterValue });
      }
    }
    const data: InstanceData = { ...readInstanceData(source) };
    let dataChanged = false;
    if (component.value !== previous.value && part) {
      // The value text of a resistor, capacitor, coil or battery is its parameter; other parts keep the text.
      const parsed = part.valueParameter !== null ? parseValue(component.value) : Number.NaN;
      if (part.valueParameter !== null && Number.isFinite(parsed)) {
        commands.push({ type: 'component/set-parameter', componentId: component.id, parameterId: part.valueParameter, value: parsed });
      } else if (part.valueParameter !== null) {
        return { ok: false, refusal: { code: 'INVALID_EDIT', message: `“${component.value}” bir değer olarak okunamadı (örnek: 4,7k veya 100n).` } };
      } else {
        if (component.value === valueText(part, source.parameters)) delete data.value;
        else data.value = component.value;
        dataChanged = true;
      }
    }
    if ((component.footprintId ?? null) !== (previous.footprintId ?? null)) {
      const assigned = component.footprintId ?? null;
      if (assigned === (part?.definition.defaultFootprintId ?? null)) delete data.footprintId;
      else data.footprintId = assigned;
      dataChanged = true;
    }
    if (JSON.stringify(component.padMap ?? null) !== JSON.stringify(previous.padMap ?? null)) {
      if (component.padMap && Object.keys(component.padMap).length > 0) data.padMap = component.padMap;
      else delete data.padMap;
      dataChanged = true;
    }
    if (component.pcbPolicy !== previous.pcbPolicy) {
      if (component.pcbPolicy) data.pcbPolicy = component.pcbPolicy;
      else delete data.pcbPolicy;
      dataChanged = true;
    }
    if (dataChanged) commands.push(instanceDataCommand(source, data));
  }

  // Connectivity -----------------------------------------------------------------------------
  const removedIds = new Set(before.components.filter((component) => !afterComponents.has(component.id)).map((component) => component.id));
  if (after.nets !== before.nets) {
    const beforeNetOf = new Map<string, EdaNet>();
    for (const net of before.nets) for (const pin of net.pins) beforeNetOf.set(pinId(pin), net);
    const afterNetOf = new Map<string, EdaNet>();
    for (const net of after.nets) for (const pin of net.pins) afterNetOf.set(pinId(pin), net);

    // Separations first: pins of one net that the edit no longer joins.
    const groupOf = physicalGroups(core, context.resolve);
    const labelOfGroup = new Map<string, string>();
    const corePin = (pin: { componentId: string; pinId: string }): PinReference => ({ componentId: pin.componentId, pinId: pin.pinId });
    const labelOf = (pin: { componentId: string; pinId: string }): string => afterNetOf.get(pinId(pin))?.id ?? `\u0000single:${pinId(pin)}`;
    for (const net of before.nets) {
      const pins = net.pins.filter((pin) => !removedIds.has(pin.componentId));
      const labels = new Set(pins.map(labelOf));
      if (labels.size <= 1) continue;
      // What is joined physically cannot be separated by drawing.
      for (const pin of pins) {
        const group = groupOf(corePin(pin));
        const label = labelOf(pin);
        const known = labelOfGroup.get(group);
        if (known !== undefined && known !== label) {
          const names = pins
            .filter((candidate) => groupOf(corePin(candidate)) === group)
            .map((candidate) => `${coreComponents.get(candidate.componentId)?.reference ?? '?'}.${candidate.pinId}`)
            .join(', ');
          return {
            ok: false,
            refusal: {
              code: 'PHYSICAL_CONNECTION',
              message:
                'Bu bağlantı 3D çalışma alanında fiziksel olarak kurulu (kablo veya breadboard). Şemadan kaldırılamaz: önce 3D Tasarım’da kabloyu sökün ya da bileşeni yerinden çıkarın. Çizimi değiştirmek için önce yeni hattı çizip sonra eskisini silebilirsiniz.',
              details: `${net.name}: ${names}`,
            },
          };
        }
        labelOfGroup.set(group, label);
      }
      // Logical wires between pins that now belong to different nets are what the schematic had declared.
      const labelOfCorePin = (pin: PinReference): string | undefined => labelOfGroup.get(groupOf(pin));
      for (const wire of core.wires) {
        if (wire.kind !== 'logical' || wire.netId !== net.id) continue;
        const from = labelOfCorePin(wire.from);
        const to = labelOfCorePin(wire.to);
        if (from !== undefined && to !== undefined && from !== to) commands.push({ type: 'connectivity/remove-wire', wireId: wire.id });
      }
    }

    // Joins: groups of pins the edit puts on one net. Every group is represented by one of its
    // pins: the one the new wire was drawn to, otherwise the first by reference and pin name —
    // never by the order of identifiers, which differs from project to project.
    const wired = pinsWiredBy(before, after);
    const nameOf = (pin: { componentId: string; pinId: string }): string => `${afterComponents.get(pin.componentId)?.reference ?? pin.componentId}.${pin.pinId}`;
    const preferred = (a: { componentId: string; pinId: string }, b: { componentId: string; pinId: string }): number =>
      Number(wired.has(pinId(b))) - Number(wired.has(pinId(a))) || NATURAL.compare(nameOf(a), nameOf(b));
    for (const net of after.nets) {
      const clusters = new Map<string, { componentId: string; pinId: string }>();
      for (const pin of net.pins) {
        const previous = addedIds.has(pin.componentId) ? undefined : beforeNetOf.get(pinId(pin));
        const cluster = previous ? `net:${previous.id}` : `pin:${pinId(pin)}`;
        const known = clusters.get(cluster);
        if (!known || preferred(pin, known) < 0) clusters.set(cluster, pin);
      }
      // Groups that were nets before come first, so that an existing net is the one that grows.
      const ordered = [...clusters.entries()].sort(([clusterA, pinA], [clusterB, pinB]) => Number(clusterB.startsWith('net:')) - Number(clusterA.startsWith('net:')) || NATURAL.compare(nameOf(pinA), nameOf(pinB)));
      const anchors = ordered.map(([, pin]) => pin);
      const first = anchors[0];
      if (!first) continue;
      const fresh = ![...clusters.keys()].some((cluster) => cluster.startsWith('net:'));
      anchors.slice(1).forEach((anchor, index) => {
        commands.push({
          type: 'connectivity/connect',
          from: corePin(first),
          to: corePin(anchor),
          kind: 'logical',
          // A net that did not exist keeps the identifier the editor gave it (and a name the user chose).
          ...(fresh && index === 0 && !core.nets.some((candidate) => candidate.id === net.id)
            ? { netId: net.id, ...(net.nameSource !== undefined && net.nameSource !== 'auto' ? { netName: net.name } : {}) }
            : {}),
        });
      });
    }
  }

  // Documents --------------------------------------------------------------------------------
  let next: Project;
  try {
    next = commands.length > 0 ? applyCoreCommand(core, { type: 'batch', label: 'eda', commands }, { resolver: context.resolve }) : core;
  } catch (error) {
    return { ok: false, refusal: { code: 'INVALID_EDIT', message: 'Düzenleme proje kurallarına uymuyor.', details: error instanceof Error ? error.message : String(error) } };
  }

  // Names and classes of nets, once the nets exist under their final identifiers.
  if (after.nets !== before.nets) {
    const naming: ProjectCommand[] = [];
    const used = new Set(next.nets.map((net) => net.name));
    const beforeById = new Map(before.nets.map((net) => [net.id, net]));
    for (const net of after.nets) {
      const anchor = net.pins[0];
      if (!anchor) continue;
      const owner = next.nets.find((candidate) => candidate.pins.some((pin) => pin.componentId === anchor.componentId && electricalOf(partOf.get(anchor.componentId), pin.pinId) === anchor.pinId));
      if (!owner) continue;
      const previous = beforeById.get(net.id);
      const patch: { name?: string; class?: 'signal' | 'power' | 'ground' } = {};
      // A name is taken over when the edit changed it (a label, a ground or supply symbol, the properties panel).
      let wanted: string | undefined;
      if (previous) wanted = previous.name !== net.name ? net.name : undefined;
      else if (net.nameSource !== undefined && net.nameSource !== 'auto') wanted = net.name;
      // An automatic name of the editors ("N$3") becomes an automatic name of the project.
      if (wanted !== undefined && EDITOR_AUTOMATIC_NAME.test(wanted)) wanted = AUTOMATIC_NAME.test(owner.name) ? undefined : nextNetName(next.nets);
      if (wanted !== undefined && wanted !== owner.name && wanted.trim() !== '' && wanted.length <= 64) {
        // The name of another net: a label that carried it would say something about this net that is
        // not true (the two nets are not connected). The edit is refused instead of being taken half.
        if (used.has(wanted)) {
          return {
            ok: false,
            refusal: {
              code: 'NET_NAME_TAKEN',
              message: `“${wanted}” adı başka bir ağa ait; “${owner.name}” ağına bu ad verilemez. İki ağı birleştirmek için aralarına bağlantı çizin, yalnızca adlandırmak için kullanılmayan bir ad seçin.`,
            },
          };
        }
        patch.name = wanted;
        used.add(wanted);
      }
      const kind = net.kind ?? 'signal';
      const changedKind = previous ? (previous.kind ?? 'signal') !== kind : kind !== 'signal';
      if (changedKind && kind !== owner.class) patch.class = kind;
      if (patch.name !== undefined || patch.class !== undefined) naming.push({ type: 'net/update', netId: owner.id, patch });
    }
    if (naming.length > 0) {
      commands.push(...naming);
      next = applyCoreCommand(next, { type: 'batch', label: 'eda', commands: naming }, { resolver: context.resolve });
    }
  }

  const componentIds = new Set(next.components.map((component) => component.id));
  const netIds = new Set(next.nets.map((net) => net.id));
  // A document is stored when the edit changed it. The schematic then includes what was
  // completed automatically for connections made in the 3D workspace.
  if (after.schematic !== before.schematic) {
    commands.push({ type: 'schematic/replace', schematic: toSchematicEnvelope(after.schematic, next.schematic, componentIds) });
  }
  if (after.pcb !== before.pcb) {
    commands.push({ type: 'pcb/replace', pcb: toPcbEnvelope(after.pcb, next.pcb, componentIds, netIds) });
  }
  if (commands.length === 0) return { ok: true, command: null, nextCore: core };

  const label = command.type === 'batch' && command.label ? command.label : command.type;
  const batch: ProjectCommand = { type: 'batch', label, commands };
  let nextCore: Project;
  try {
    nextCore = applyCoreCommand(core, batch, { resolver: context.resolve });
  } catch (error) {
    return { ok: false, refusal: { code: 'INVALID_EDIT', message: 'Düzenleme proje kurallarına uymuyor.', details: error instanceof Error ? error.message : String(error) } };
  }

  // The proof: what the core now holds is what the editor asked for.
  const check = context.projector.project(nextCore).project;
  const expectedIds = after.components.map((component) => component.id).sort();
  const actualIds = check.components.map((component) => component.id).sort();
  const sameComponents = expectedIds.length === actualIds.length && expectedIds.every((id, index) => id === actualIds[index]);
  const expectedNets = partitionOf(after.nets);
  const actualNets = partitionOf(check.nets);
  const sameNets = expectedNets.length === actualNets.length && expectedNets.every((entry, index) => entry === actualNets[index]);
  if (!sameComponents || !sameNets) {
    return {
      ok: false,
      refusal: {
        code: 'CONNECTIVITY_MISMATCH',
        message: 'Bu düzenleme, devrenin 3D çalışma alanındaki bağlantılarıyla çelişiyor ve uygulanmadı.',
        details: `components ${sameComponents ? 'ok' : 'differ'}, nets ${sameNets ? 'ok' : `expected ${expectedNets.length}, got ${actualNets.length}`}`,
      },
    };
  }
  return { ok: true, command: batch, nextCore };
}

function electricalOf(part: EdaPart | undefined, contractPinId: string): string {
  if (!part) return contractPinId;
  const electrical = electricalPinOf(part.core, contractPinId);
  return part.drawnPinOf.get(electrical) ?? electrical;
}
