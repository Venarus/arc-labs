/**
 * Proje anlık görüntüsü kurucu: örnek devreler, testler ve entegrasyon
 * denemeleri için paylaşılan `Project` biçiminde veri üretir.
 *
 * Bu sınıf yetkili proje durumunu TUTMAZ; yalnızca tek seferlik bir anlık
 * görüntü üretir. Yetkili durum PC 1 çekirdeğine aittir.
 */

import { SCHEMA_VERSION } from '../shared/types.ts';
import type {
  ComponentDefinition,
  ComponentInstance,
  Id,
  Net,
  ParameterMap,
  PinReference,
  Project,
  ProjectSettings,
  Wire,
} from '../shared/types.ts';

/** "R1.a" biçimindeki kısa bacak gösterimini ayrıştırır (son noktadan bölünür). */
export function parsePinShorthand(text: string): PinReference {
  const separator = text.lastIndexOf('.');
  if (separator <= 0 || separator === text.length - 1) {
    throw new Error(`Geçersiz bacak gösterimi: "${text}" ("bileşen.bacak" bekleniyor).`);
  }
  return { componentId: text.slice(0, separator), pinId: text.slice(separator + 1) };
}

function toPin(reference: string | PinReference): PinReference {
  return typeof reference === 'string' ? parsePinShorthand(reference) : reference;
}

export class ProjectBuilder {
  private readonly id: Id;
  private readonly name: string;
  private readonly components: ComponentInstance[] = [];
  private readonly nets = new Map<Id, Net>();
  private readonly wires: Wire[] = [];
  private readonly definitions: ComponentDefinition[] = [];
  private settings: ProjectSettings = {};
  private revision: number | string = 1;
  private wireCounter = 0;

  constructor(id: Id, name: string = id) {
    this.id = id;
    this.name = name;
  }

  /** Bileşen örneği ekler. */
  add(id: Id, definitionId: Id, parameters: ParameterMap = {}, state?: ParameterMap): this {
    const instance: ComponentInstance = { id, definitionId, reference: id, parameters: { ...parameters } };
    if (state !== undefined) instance.state = { ...state };
    this.components.push(instance);
    return this;
  }

  /** Bacakları bir ağda birleştirir (ağ yoksa oluşturur). */
  connect(netId: Id, pins: (string | PinReference)[], options: { name?: string; role?: Net['role'] } = {}): this {
    let net = this.nets.get(netId);
    if (net === undefined) {
      net = { id: netId, pins: [] };
      this.nets.set(netId, net);
    }
    if (options.name !== undefined) net.name = options.name;
    if (options.role !== undefined) net.role = options.role;
    for (const reference of pins) net.pins.push(toPin(reference));
    return this;
  }

  /** İki bacak arasına kablo ekler. */
  wire(from: string | PinReference, to: string | PinReference, id?: Id, netId?: Id): this {
    this.wireCounter += 1;
    const wire: Wire = { id: id ?? `W${this.wireCounter}`, from: toPin(from), to: toPin(to) };
    if (netId !== undefined) wire.netId = netId;
    this.wires.push(wire);
    return this;
  }

  /** Toprak bileşeni ekleyip verilen bacakları toprağa bağlar. */
  ground(pins: (string | PinReference)[], groundId: Id = 'GND', netId: Id = 'gnd'): this {
    if (!this.components.some((component) => component.id === groundId)) {
      this.add(groundId, 'ground');
    }
    return this.connect(netId, [`${groundId}.gnd`, ...pins], { role: 'ground' });
  }

  define(definition: ComponentDefinition): this {
    this.definitions.push(definition);
    return this;
  }

  withSettings(settings: ProjectSettings): this {
    this.settings = { ...this.settings, ...settings };
    return this;
  }

  withRevision(revision: number | string): this {
    this.revision = revision;
    return this;
  }

  build(): Project {
    const project: Project = {
      schemaVersion: SCHEMA_VERSION,
      id: this.id,
      name: this.name,
      revision: this.revision,
      components: this.components.map((component) => ({
        ...component,
        parameters: { ...(component.parameters ?? {}) },
        ...(component.state !== undefined ? { state: { ...component.state } } : {}),
      })),
      nets: Array.from(this.nets.values()).map((net) => ({ ...net, pins: net.pins.map((pin) => ({ ...pin })) })),
      wires: this.wires.map((wire) => ({ ...wire, from: { ...wire.from }, to: { ...wire.to } })),
      schematic: null,
      pcb: null,
      settings: { ...this.settings },
    };
    if (this.definitions.length > 0) project.definitions = this.definitions.map((definition) => ({ ...definition }));
    return project;
  }
}
