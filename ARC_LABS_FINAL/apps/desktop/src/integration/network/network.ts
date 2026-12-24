/**
 * The virtual network of the boards with WiFi: what they report about it, the conditions of the air and the
 * requests of the page that is open. Nothing here reaches a real network.
 *
 * Text goes to and from a board as it does on the wire: one character per byte, in UTF-8.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { Project } from '@notreda/shared';
import type { Airwaves, NetworkReport } from '@notreda/simulation';

export const NETWORK_EXTENSION = '@notreda/network';

/** A site of the virtual internet the user wrote: every address that begins with `url` gets `body`. */
export interface OwnAnswer {
  url: string;
  body: string;
}

export const MAX_ANSWERS = 12;
const URL_LIMIT = 200;
const BODY_LIMIT = 8000;

export interface NetworkState {
  /** What the boards of the live run said last. */
  boards: Readonly<Record<string, NetworkReport>>;
  /** The router is switched on. */
  online: boolean;
  answers: readonly OwnAnswer[];
}

export const networkStore = createStore<NetworkState>({ boards: {}, online: true, answers: [] });

/** The way to the running simulation: the adapter of the engine puts itself here. False: no live run has the board. */
export const networkPort: { transmit(componentId: string, state: { webRequest: string } | { airwaves: string }): boolean } = { transmit: () => false };

export const toBytes = (text: string): string => Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');

/** Text of a board; bytes that are no UTF-8 stay visible as they are. */
export function fromBytes(bytes: string): string {
  if (!/[\u0080-\u00ff]/.test(bytes)) return bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes, (character) => character.charCodeAt(0) & 0xff));
  } catch {
    return bytes;
  }
}

/** The conditions a board is told at the start of a run and whenever they change. */
export function airwavesOf(state: Pick<NetworkState, 'online' | 'answers'>, publish?: Airwaves['publish']): string {
  const air: Airwaves = {
    online: state.online,
    answers: state.answers.filter((answer) => answer.url !== '').map(({ url, body }) => ({ url: toBytes(url), body: toBytes(body) })),
    ...(publish ? { publish: { topic: toBytes(publish.topic), text: toBytes(publish.text) } } : {}),
  };
  return JSON.stringify(air);
}

/** Takes in what the boards of a live run reported. */
export function absorbNetworks(components: Readonly<Record<string, { state?: Record<string, unknown> }>> | undefined): void {
  if (!components) return;
  const { boards } = networkStore.getState();
  let next: Record<string, NetworkReport> | null = null;
  for (const [componentId, { state }] of Object.entries(components)) {
    const text = state?.network;
    if (typeof text !== 'string' || text === reported.get(componentId)) continue;
    reported.set(componentId, text);
    next ??= { ...boards };
    next[componentId] = JSON.parse(text) as NetworkReport;
  }
  if (next) networkStore.setState({ boards: next });
}

/** The text a board sent last: a report that did not change is not read again. */
const reported = new Map<string, string>();

export function clearNetworks(): void {
  reported.clear();
  if (Object.keys(networkStore.getState().boards).length > 0) networkStore.setState({ boards: {} });
}

/** The own sites of a project; anything that does not have the expected form is left out. */
export function readAnswers(project: Project | null): readonly OwnAnswer[] {
  const extension = project?.extensions?.[NETWORK_EXTENSION] as { answers?: unknown } | undefined;
  if (!Array.isArray(extension?.answers)) return [];
  return extension.answers
    .filter((entry): entry is OwnAnswer => typeof entry === 'object' && entry !== null && typeof entry.url === 'string' && typeof entry.body === 'string')
    .slice(0, MAX_ANSWERS)
    .map(({ url, body }) => ({ url: url.slice(0, URL_LIMIT), body: body.slice(0, BODY_LIMIT) }));
}

/** The path a typed address stands for: `192.168.1.42/led?on=1` and `/led?on=1` are the same page. */
export function pathOf(address: string): string {
  const path = address.trim().replace(/^https?:\/\//i, '').replace(/^[^/?]*/, (host) => (host === '' || host.includes('.') || host.includes(':') ? '' : `/${host}`));
  return path.startsWith('/') ? path : `/${path}`;
}

/** Courses of the fields a program sent to ThingSpeak. */
export function fieldCourses(points: NetworkReport['points']): readonly { field: string; x: number[]; y: number[] }[] {
  const courses = new Map<string, { field: string; x: number[]; y: number[] }>();
  for (const { time, fields } of points) {
    for (const [field, value] of Object.entries(fields)) {
      let course = courses.get(field);
      if (!course) courses.set(field, (course = { field, x: [], y: [] }));
      course.x.push(time);
      course.y.push(value);
    }
  }
  return [...courses.values()].sort((a, b) => a.field.localeCompare(b.field));
}
