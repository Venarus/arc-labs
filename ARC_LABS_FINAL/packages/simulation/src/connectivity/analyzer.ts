/**
 * Elektriksel bağlantı analizi.
 *
 * Bağlantı YALNIZCA açık elektriksel meta veriden türetilir:
 *  - ağ (Net) üyelikleri,
 *  - kablo (Wire) uçları (bileşen kimliği + bacak kimliği),
 *  - bileşen içi bağlantı grupları (breadboard şeritleri, güç rayları, atlama teli).
 * Geometri, konum veya görsel kesişim hiçbir zaman kullanılmaz.
 */

import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { Id, Net, PinReference, Wire } from '../shared/types.ts';
import { UnionFind } from './unionFind.ts';

export interface ConnectivityComponent {
  id: Id;
  /** Geçerli bacak kimlikleri (kanonik). */
  pinIds: readonly string[];
  /** Bacak adını (kimlik veya takma ad) kanonik bacak kimliğine çevirir. */
  resolvePin(name: string): string | undefined;
  /** Kalıcı iç bağlantı grupları (kanonik bacak kimlikleri). */
  internalGroups: readonly (readonly string[])[];
  /**
   * Bileşen bacaklarını tek bir devrede birleştiriyor mu (elektriksel modeli olan bileşenler).
   * Bağlantı elemanları (breadboard, tel) ve modellenmeyen bileşenler için false.
   */
  couplesPins: boolean;
  /** Bacakları toprak referansı mı. */
  isGround: boolean;
  /** Enerji kaynağı uçları [artı, eksi] (kanonik bacak kimlikleri). */
  sourceTerminals?: readonly [string, string];
  /**
   * Bağlanması gerekmeyen bacaklar (kanonik kimlikler): "bağlantı yok" işaretli bacaklar ve modelin
   * tanımladığı ama parçada bulunmayan uçlar. Açık kaldıklarında "bağlanmamış bacak" olarak
   * bildirilmezler.
   */
  optionalPinIds?: ReadonlySet<string>;
  /**
   * Olağan kullanımda boş bırakılabilen uçlar (kanonik kimlikler): reosta bağlantısında
   * potansiyometrenin bir ucu, değiştirmeli anahtarın kullanılmayan kontağı, ölçü aletinin
   * kullanılmayan girişi. Bileşen en az iki ayrı düğüme bağlıyken açık kalmaları bildirilmez;
   * bileşenden akım geçemiyorsa (tek ucu bağlıysa) öteki açık uçlarla birlikte bildirilirler.
   */
  dispensablePinIds?: ReadonlySet<string>;
}

export interface ConnectivityInput {
  components: readonly ConnectivityComponent[];
  nets: readonly Net[];
  wires: readonly Wire[];
  /** Açıkça toprak olarak işaretlenen ağ kimlikleri. */
  groundNetIds: readonly Id[];
  groundPolicy: 'auto' | 'require';
}

export interface ElectricalNode {
  index: number;
  /** Kararlı düğüm kimliği: bildirilen ağ kimliği veya `node:<bileşen>.<bacak>`. */
  id: string;
  name: string;
  /** Düğüme bağlı tüm bacaklar (bağlantı elemanları dahil). */
  pins: PinReference[];
  /** Elektriksel modeli olan bileşenlere ait bacak sayısı. */
  electricalPinCount: number;
  netIds: Id[];
  isGround: boolean;
  island: number;
}

export interface CircuitIsland {
  index: number;
  nodeIndices: number[];
  componentIds: Id[];
  /** Referans (0 V) düğümleri. */
  referenceNodes: number[];
  hasExplicitGround: boolean;
  hasSource: boolean;
}

export interface ConnectivityResult {
  nodes: ElectricalNode[];
  islands: CircuitIsland[];
  /** Devreye bağlı olmadığı için simülasyona alınmayan bileşenler. */
  disconnectedComponentIds: Set<Id>;
  /** Kanonik (bileşen, bacak) -> düğüm indeksi; düğümü olmayan bacak için undefined. */
  nodeOfPin(componentId: Id, pinId: string): number | undefined;
}

const KEY_SEPARATOR = '\u001f';

export function pinKey(componentId: Id, pinId: string): string {
  return `${componentId}${KEY_SEPARATOR}${pinId}`;
}

function formatPin(pin: PinReference): string {
  return `${pin.componentId}.${pin.pinId}`;
}

function isPinReference(value: unknown): value is PinReference {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.componentId === 'string' && typeof candidate.pinId === 'string';
}

export function analyzeConnectivity(input: ConnectivityInput, diagnostics: DiagnosticCollector): ConnectivityResult {
  const componentById = new Map<Id, ConnectivityComponent>();
  for (const component of input.components) {
    if (componentById.has(component.id)) {
      diagnostics.add('CONN_DUPLICATE_ID', {
        params: { kind: 'bileşen', id: component.id },
        componentIds: [component.id],
        dedupeKey: `dup-component|${component.id}`,
      });
      continue;
    }
    componentById.set(component.id, component);
  }

  const unionFind = new UnionFind(256);
  const indexOfKey = new Map<string, number>();
  const pinOfIndex: PinReference[] = [];
  const ensure = (componentId: Id, pinId: string): number => {
    const key = pinKey(componentId, pinId);
    let index = indexOfKey.get(key);
    if (index === undefined) {
      index = unionFind.add();
      indexOfKey.set(key, index);
      pinOfIndex.push({ componentId, pinId });
    }
    return index;
  };

  /** Bacak başvurusunu doğrular; geçerliyse birleşim indeksini döndürür. */
  const resolveReference = (reference: unknown, owner: string, wireId?: Id, end?: string): number | undefined => {
    if (!isPinReference(reference)) {
      if (wireId !== undefined) {
        diagnostics.add('CONN_BROKEN_WIRE', {
          params: { wireId, end: end ?? '?' },
          dedupeKey: `broken|${wireId}|${end}`,
        });
      } else {
        diagnostics.add('CONN_NET_INCONSISTENT', {
          params: { detail: `${owner} geçersiz bir bacak başvurusu içeriyor.` },
          dedupeKey: `badref|${owner}`,
        });
      }
      return undefined;
    }
    const component = componentById.get(reference.componentId);
    if (!component) {
      diagnostics.add('CONN_UNKNOWN_COMPONENT', {
        params: { componentId: reference.componentId, owner },
        componentIds: [reference.componentId],
        dedupeKey: `unknown|${reference.componentId}|${owner}`,
      });
      if (wireId !== undefined) {
        diagnostics.add('CONN_BROKEN_WIRE', {
          params: { wireId, end: end ?? '?' },
          dedupeKey: `broken|${wireId}|${end}`,
        });
      }
      return undefined;
    }
    const canonical = component.resolvePin(reference.pinId);
    if (canonical === undefined) {
      const preview = component.pinIds.slice(0, 16).join(', ');
      diagnostics.add('CONN_INVALID_PIN', {
        params: {
          componentId: reference.componentId,
          pinId: reference.pinId,
          validPins: component.pinIds.length > 16 ? `${preview}, …` : preview,
        },
        componentIds: [reference.componentId],
        pins: [{ componentId: reference.componentId, pinId: reference.pinId }],
      });
      if (wireId !== undefined) {
        diagnostics.add('CONN_BROKEN_WIRE', {
          params: { wireId, end: end ?? '?' },
          dedupeKey: `broken|${wireId}|${end}`,
        });
      }
      return undefined;
    }
    return ensure(component.id, canonical);
  };

  // 1) Elektriksel bileşen bacaklarını ve iç bağlantı gruplarını kaydet.
  for (const component of componentById.values()) {
    const seenPins = new Set<string>();
    for (const pinId of component.pinIds) {
      if (seenPins.has(pinId)) {
        diagnostics.add('CONN_DUPLICATE_ID', {
          params: { kind: 'bacak', id: `${component.id}.${pinId}` },
          componentIds: [component.id],
          dedupeKey: `dup-pin|${component.id}|${pinId}`,
        });
      }
      seenPins.add(pinId);
    }
    if (component.couplesPins || component.isGround) {
      for (const pinId of component.pinIds) ensure(component.id, pinId);
    }
    for (const group of component.internalGroups) {
      let first = -1;
      for (const pinId of group) {
        if (!seenPins.has(pinId)) continue;
        const index = ensure(component.id, pinId);
        if (first < 0) first = index;
        else unionFind.union(first, index);
      }
    }
  }

  // 2) Ağlar
  const netById = new Map<Id, Net>();
  const netsOfPin = new Map<number, Id[]>();
  for (const net of input.nets) {
    if (netById.has(net.id)) {
      diagnostics.add('CONN_DUPLICATE_ID', {
        params: { kind: 'ağ', id: net.id },
        netIds: [net.id],
        dedupeKey: `dup-net|${net.id}`,
      });
      continue;
    }
    netById.set(net.id, net);
    let first = -1;
    const pins = Array.isArray(net.pins) ? net.pins : [];
    for (const reference of pins) {
      const index = resolveReference(reference, `"${net.id}" ağı`);
      if (index === undefined) continue;
      const memberships = netsOfPin.get(index);
      if (memberships === undefined) netsOfPin.set(index, [net.id]);
      else if (!memberships.includes(net.id)) memberships.push(net.id);
      if (first < 0) first = index;
      else unionFind.union(first, index);
    }
  }

  // Aynı bacak birden fazla ağda bildirilmişse tutarsızlık.
  for (const [index, memberships] of netsOfPin) {
    if (memberships.length > 1) {
      const pin = pinOfIndex[index] as PinReference;
      diagnostics.add('CONN_NET_INCONSISTENT', {
        params: { detail: `"${formatPin(pin)}" bacağı birden fazla ağda tanımlı (${memberships.join(', ')}).` },
        pins: [pin],
        netIds: [...memberships],
        componentIds: [pin.componentId],
      });
    }
  }

  // 3) Kablolar
  const wireIds = new Set<Id>();
  const netRootBeforeWires = new Map<Id, number>();
  for (const [index, memberships] of netsOfPin) {
    for (const netId of memberships) {
      if (!netRootBeforeWires.has(netId)) netRootBeforeWires.set(netId, index);
    }
  }
  for (const wire of input.wires) {
    if (wireIds.has(wire.id)) {
      diagnostics.add('CONN_DUPLICATE_ID', {
        params: { kind: 'kablo', id: wire.id },
        dedupeKey: `dup-wire|${wire.id}`,
      });
      continue;
    }
    wireIds.add(wire.id);
    const from = resolveReference(wire.from, `"${wire.id}" kablosu`, wire.id, 'başlangıç');
    const to = resolveReference(wire.to, `"${wire.id}" kablosu`, wire.id, 'bitiş');
    if (wire.netId !== undefined && !netById.has(wire.netId)) {
      diagnostics.add('CONN_NET_INCONSISTENT', {
        params: { detail: `"${wire.id}" kablosu tanımlı olmayan "${wire.netId}" ağına işaret ediyor.` },
        netIds: [wire.netId],
        dedupeKey: `wire-net|${wire.id}`,
      });
    }
    if (from === undefined || to === undefined) continue;

    // Kablonun bağladığı uçlar farklı bildirilmiş ağlara aitse tutarsızlık (birleştirilerek devam edilir).
    const fromNets = netsOfPin.get(from) ?? [];
    const toNets = netsOfPin.get(to) ?? [];
    if (fromNets.length > 0 && toNets.length > 0 && !fromNets.some((id) => toNets.includes(id))) {
      diagnostics.add('CONN_NET_INCONSISTENT', {
        params: {
          detail: `"${wire.id}" kablosu farklı ağlara ait bacakları birleştiriyor (${fromNets.join(', ')} ↔ ${toNets.join(', ')}).`,
        },
        netIds: [...fromNets, ...toNets],
        pins: [pinOfIndex[from] as PinReference, pinOfIndex[to] as PinReference],
        dedupeKey: `wire-merge|${wire.id}`,
      });
    }
    if (wire.netId !== undefined && netById.has(wire.netId)) {
      const declared = [...fromNets, ...toNets];
      if (declared.length > 0 && !declared.includes(wire.netId)) {
        diagnostics.add('CONN_NET_INCONSISTENT', {
          params: {
            detail: `"${wire.id}" kablosu "${wire.netId}" ağına atanmış ama uçları ${declared.join(', ')} ağında.`,
          },
          netIds: [wire.netId, ...declared],
          dedupeKey: `wire-net-mismatch|${wire.id}`,
        });
      }
      // Kablo, uçlarını bildirdiği ağa katar.
      const anchor = netRootBeforeWires.get(wire.netId);
      if (anchor !== undefined) unionFind.union(anchor, from);
      else netRootBeforeWires.set(wire.netId, from);
      for (const index of [from, to]) {
        const memberships = netsOfPin.get(index);
        if (memberships === undefined) netsOfPin.set(index, [wire.netId]);
        else if (!memberships.includes(wire.netId)) memberships.push(wire.netId);
      }
    }
    unionFind.union(from, to);
  }

  // 4) Düğümleri oluştur: yalnızca elektriksel/toprak bacağı içeren gruplar düğümdür.
  const groundNetIds = new Set<Id>(input.groundNetIds);
  for (const net of netById.values()) {
    if (net.role === 'ground') groundNetIds.add(net.id);
  }
  interface Group {
    pins: PinReference[];
    electrical: number;
    netIds: Set<Id>;
    isGround: boolean;
  }
  const groups = new Map<number, Group>();
  for (let index = 0; index < unionFind.length; index++) {
    const root = unionFind.find(index);
    let group = groups.get(root);
    if (group === undefined) {
      group = { pins: [], electrical: 0, netIds: new Set<Id>(), isGround: false };
      groups.set(root, group);
    }
    const pin = pinOfIndex[index] as PinReference;
    group.pins.push(pin);
    const component = componentById.get(pin.componentId) as ConnectivityComponent;
    if (component.couplesPins) group.electrical++;
    if (component.isGround) group.isGround = true;
    for (const netId of netsOfPin.get(index) ?? []) {
      group.netIds.add(netId);
      if (groundNetIds.has(netId)) group.isGround = true;
    }
  }

  const nodes: ElectricalNode[] = [];
  const nodeOfRoot = new Map<number, number>();
  const sortedRoots = Array.from(groups.keys()).sort((a, b) => a - b);
  const usedIds = new Set<string>();
  for (const root of sortedRoots) {
    const group = groups.get(root) as Group;
    if (group.electrical === 0 && !group.isGround) continue;
    const netIds = Array.from(group.netIds).sort();
    group.pins.sort((a, b) => (formatPin(a) < formatPin(b) ? -1 : formatPin(a) > formatPin(b) ? 1 : 0));
    let id: string;
    let name: string;
    if (netIds.length > 0) {
      id = netIds[0] as string;
      name = netById.get(id)?.name ?? id;
    } else {
      // Kararlı kimlik: elektriksel bileşen bacakları arasından sözlük sırasına göre ilki.
      const anchor =
        group.pins.find((pin) => (componentById.get(pin.componentId) as ConnectivityComponent).couplesPins) ??
        (group.pins[0] as PinReference);
      id = `node:${formatPin(anchor)}`;
      name = formatPin(anchor);
    }
    if (usedIds.has(id)) id = `${id}#${nodes.length}`;
    usedIds.add(id);
    nodeOfRoot.set(root, nodes.length);
    nodes.push({
      index: nodes.length,
      id,
      name,
      pins: group.pins,
      electricalPinCount: group.electrical,
      netIds,
      isGround: group.isGround,
      island: -1,
    });
  }

  const nodeOfPin = (componentId: Id, pinId: string): number | undefined => {
    const index = indexOfKey.get(pinKey(componentId, pinId));
    if (index === undefined) return undefined;
    return nodeOfRoot.get(unionFind.find(index));
  };

  // 5) Bağımsız devreler (adalar): elektriksel bileşenler bacak düğümlerini aynı adada birleştirir.
  const islandUnion = new UnionFind(Math.max(1, nodes.length));
  for (let i = 0; i < nodes.length; i++) islandUnion.add();
  const couplingComponents = Array.from(componentById.values()).filter((component) => component.couplesPins);
  const nodesOfComponent = new Map<Id, number[]>();
  for (const component of couplingComponents) {
    const list: number[] = [];
    for (const pinId of component.pinIds) {
      const node = nodeOfPin(component.id, pinId);
      if (node !== undefined) list.push(node);
    }
    nodesOfComponent.set(component.id, list);
    for (let i = 1; i < list.length; i++) islandUnion.union(list[0] as number, list[i] as number);
  }

  const islandOfRoot = new Map<number, CircuitIsland>();
  const islands: CircuitIsland[] = [];
  for (const node of nodes) {
    const root = islandUnion.find(node.index);
    let island = islandOfRoot.get(root);
    if (island === undefined) {
      island = {
        index: islands.length,
        nodeIndices: [],
        componentIds: [],
        referenceNodes: [],
        hasExplicitGround: false,
        hasSource: false,
      };
      islandOfRoot.set(root, island);
      islands.push(island);
    }
    node.island = island.index;
    island.nodeIndices.push(node.index);
    if (node.isGround) {
      island.hasExplicitGround = true;
      island.referenceNodes.push(node.index);
    }
  }
  for (const component of couplingComponents) {
    const list = nodesOfComponent.get(component.id) as number[];
    if (list.length === 0) continue;
    const island = islands[(nodes[list[0] as number] as ElectricalNode).island] as CircuitIsland;
    island.componentIds.push(component.id);
    if (component.sourceTerminals) island.hasSource = true;
  }

  // 6) Devreye bağlı olmayan bileşenler ve bağlanmamış bacaklar
  const disconnected = new Set<Id>();
  for (const island of islands) {
    if (island.componentIds.length !== 1) continue;
    const componentId = island.componentIds[0] as Id;
    const list = nodesOfComponent.get(componentId) as number[];
    const isolated = list.every((nodeIndex) => {
      const node = nodes[nodeIndex] as ElectricalNode;
      return node.electricalPinCount <= list.filter((n) => n === nodeIndex).length && !node.isGround;
    });
    const distinct = new Set(list).size;
    if (isolated && distinct === list.length) {
      disconnected.add(componentId);
      diagnostics.add('CONN_DISCONNECTED_COMPONENT', {
        params: { componentId },
        componentIds: [componentId],
      });
    }
  }

  for (const component of couplingComponents) {
    if (disconnected.has(component.id)) continue;
    const list = nodesOfComponent.get(component.id) as number[];
    // Bağlanmamış bacaklar bileşen başına TEK bilgi kaydında toplanır (çok bacaklı kartlarda
    // tanılama listesinin dolmasını önler); etkilenen tüm bacaklar `pins` alanındadır.
    const open: string[] = [];
    const connectedNodes = new Set<number>();
    for (let i = 0; i < component.pinIds.length; i++) {
      const nodeIndex = list[i];
      if (nodeIndex === undefined) continue;
      const node = nodes[nodeIndex] as ElectricalNode;
      const pinId = component.pinIds[i] as string;
      // Bağlanması gerekmeyen bir bacağın açık kalması bildirilecek bir durum değildir.
      if (component.optionalPinIds?.has(pinId)) continue;
      if (node.electricalPinCount === 1 && !node.isGround) open.push(pinId);
      else connectedNodes.add(nodeIndex);
    }
    // Boş bırakılabilen uçlar, bileşen iki ayrı düğüm arasında akım taşıyabildiği sürece bildirilmez
    // (reosta, aç-kapa olarak kullanılan değiştirmeli anahtar, ölçü aletinin kullanılmayan girişi).
    const dispensable = component.dispensablePinIds;
    const unconnected = dispensable !== undefined && connectedNodes.size >= 2 ? open.filter((pinId) => !dispensable.has(pinId)) : open;
    if (unconnected.length > 0) {
      const shown = unconnected.slice(0, 8).join(', ');
      diagnostics.add('CONN_UNCONNECTED_PIN', {
        params: {
          componentId: component.id,
          pinId: unconnected.length > 8 ? `${shown}, … (+${unconnected.length - 8})` : shown,
          count: unconnected.length,
        },
        componentIds: [component.id],
        pins: unconnected.map((pinId) => ({ componentId: component.id, pinId })),
      });
    }
    if (component.pinIds.length >= 2 && list.length === component.pinIds.length && new Set(list).size === 1) {
      if (component.sourceTerminals) {
        diagnostics.add('ELEC_SHORT_CIRCUIT', {
          params: { componentId: component.id },
          componentIds: [component.id],
          netIds: [(nodes[list[0] as number] as ElectricalNode).id],
        });
      } else {
        diagnostics.add('CONN_SELF_SHORTED', {
          params: { componentId: component.id },
          componentIds: [component.id],
        });
      }
    } else if (component.sourceTerminals) {
      const positive = nodeOfPin(component.id, component.sourceTerminals[0]);
      const negative = nodeOfPin(component.id, component.sourceTerminals[1]);
      if (positive !== undefined && positive === negative) {
        diagnostics.add('ELEC_SHORT_CIRCUIT', {
          params: { componentId: component.id },
          componentIds: [component.id],
          netIds: [(nodes[positive] as ElectricalNode).id],
        });
      }
    }
  }

  // 7) Referans (toprak) seçimi
  let activeIslands = 0;
  for (const island of islands) {
    const active = island.componentIds.some((id) => !disconnected.has(id));
    if (active && island.componentIds.length > 1) activeIslands++;
    if (island.hasExplicitGround) continue;
    if (!active) {
      if (island.nodeIndices.length > 0) island.referenceNodes.push(island.nodeIndices[0] as number);
      continue;
    }
    // Otomatik referans: adadaki (kimliğe göre sıralı) ilk kaynağın eksi ucu, yoksa en çok bağlantılı düğüm.
    let reference = -1;
    const sources = island.componentIds
      .map((id) => componentById.get(id) as ConnectivityComponent)
      .filter((component) => component.sourceTerminals !== undefined)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const source of sources) {
      const negative = nodeOfPin(source.id, (source.sourceTerminals as readonly [string, string])[1]);
      if (negative !== undefined) {
        reference = negative;
        break;
      }
    }
    if (reference < 0) {
      let best = -1;
      for (const nodeIndex of island.nodeIndices) {
        const count = (nodes[nodeIndex] as ElectricalNode).electricalPinCount;
        if (count > best) {
          best = count;
          reference = nodeIndex;
        }
      }
    }
    if (reference < 0) continue;
    island.referenceNodes.push(reference);
    if (island.hasSource) {
      const node = nodes[reference] as ElectricalNode;
      if (input.groundPolicy === 'require') {
        diagnostics.add('CONN_NO_GROUND_REQUIRED', {
          params: { node: node.name },
          componentIds: island.componentIds.slice(0, 20),
          dedupeKey: `no-ground|${island.index}`,
        });
      } else {
        diagnostics.add('CONN_NO_GROUND', {
          params: { node: node.name },
          netIds: [node.id],
          componentIds: island.componentIds.slice(0, 20),
          dedupeKey: `no-ground|${island.index}`,
        });
      }
    }
  }
  if (activeIslands > 1) {
    diagnostics.add('CONN_MULTIPLE_CIRCUITS', { params: { count: activeIslands } });
  }

  return { nodes, islands, disconnectedComponentIds: disconnected, nodeOfPin };
}
