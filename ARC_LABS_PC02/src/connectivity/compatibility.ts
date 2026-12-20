import type { PinContactKind, PinDefinition } from '../shared/contract';

/**
 * Mechanical compatibility rules between pin contact styles.
 *
 * These rules only decide what may physically be plugged or attached. They never create an
 * electrical connection on their own: connectivity changes only through explicit commands.
 */

const PLUG_KINDS: ReadonlySet<PinContactKind> = new Set<PinContactKind>(['lead', 'male-pin']);
const SOCKET_KINDS: ReadonlySet<PinContactKind> = new Set<PinContactKind>([
  'breadboard-hole',
  'female-socket',
]);

/** Which plug styles can be seated in which socket styles. */
const SEAT_TABLE: Readonly<Record<string, ReadonlySet<PinContactKind>>> = {
  lead: new Set<PinContactKind>(['breadboard-hole', 'female-socket']),
  'male-pin': new Set<PinContactKind>(['breadboard-hole', 'female-socket']),
};

const DEFAULT_CAPACITY: Readonly<Record<PinContactKind, number>> = {
  'breadboard-hole': 1,
  'female-socket': 1,
  'male-pin': 1,
  lead: 3,
  pad: 4,
  'screw-terminal': 2,
};

export function isPlugContact(kind: PinContactKind): boolean {
  return PLUG_KINDS.has(kind);
}

export function isSocketContact(kind: PinContactKind): boolean {
  return SOCKET_KINDS.has(kind);
}

/** True when a pin of contact style `plug` can be seated in a pin of contact style `socket`. */
export function canSeat(plug: PinContactKind, socket: PinContactKind): boolean {
  return SEAT_TABLE[plug]?.has(socket) ?? false;
}

/** Maximum number of simultaneous connections of a pin (seated pins + wire ends). */
export function pinCapacity(pin: Pick<PinDefinition, 'contact' | 'capacity'>): number {
  if (typeof pin.capacity === 'number' && pin.capacity >= 0) {
    return pin.capacity;
  }
  return DEFAULT_CAPACITY[pin.contact];
}

/** Visual style of a jumper wire end attached to a pin of the given contact style. */
export type WireEndStyle = 'male' | 'female' | 'clip';

export function wireEndStyleFor(kind: PinContactKind | null): WireEndStyle {
  if (kind === null) {
    return 'male';
  }
  if (isSocketContact(kind)) {
    return 'male';
  }
  if (kind === 'male-pin') {
    return 'female';
  }
  return 'clip';
}

export const PIN_CONTACT_KINDS: readonly PinContactKind[] = [
  'lead',
  'male-pin',
  'female-socket',
  'breadboard-hole',
  'pad',
  'screw-terminal',
];
