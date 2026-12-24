/** Working together: joins the project of this window with those of the others (see integration/collab). */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { CollabInvitation, SharingProblem } from '@notreda/core/src/shared/ipc';
import { validateProjectDocument } from '@notreda/core/src/core/validation/projectValidator';
import type { Project } from '@notreda/shared';
import { GuestSync, HostSync, type Desk, type Message, type Person } from '../../../integration/collab/sync';
import { bridge, libraryResolver, session } from '../../app/services';
import { uiStore } from '../../app/stores';
import { projectController } from '../../app/projectController';
import { SharingTrouble, unwrapShared } from './shareLive';

export interface CollabState {
  role: 'host' | 'guest' | null;
  busy: boolean;
  invitation: CollabInvitation | null;
  people: readonly Person[];
  /** The number of this window among them. */
  own: number;
  problem: SharingProblem | null;
  /** The other side has ended it. */
  ended: boolean;
  name: string;
}

const NAME_KEY = 'arc-labs.collab-name';
export const collabStore = createStore<CollabState>({ role: null, busy: false, invitation: null, people: [], own: 0, problem: null, ended: false, name: globalThis.localStorage?.getItem(NAME_KEY) ?? '' });

const PUBLISH_MS = 60;
const CHECK_MS = 4000;

let host: HostSync | null = null;
let guest: GuestSync | null = null;
let me: { name: string; selection: string | null } = { name: '', selection: null };
const people = new Map<number, Person>();
let timer: ReturnType<typeof setTimeout> | null = null;
let checking: ReturnType<typeof setInterval> | null = null;
let offs: (() => void)[] = [];
/** The bench of the host is being put into this window: not something the user opened. */
let loading = false;

const desk: Desk = {
  read: session.getDocument,
  merge: (change, now) => void session.merge(change, now),
  load: (project) => {
    // The project of the host takes the place of the one before; it stays unsaved here until it is saved.
    if (session.getDocument()?.id === project.id) {
      session.merge(() => project);
      return;
    }
    loading = true;
    try {
      projectController.adoptShared(project);
    } finally {
      loading = false;
    }
  },
  // Found by the same rules a project file is opened with.
  valid: (project: Project) => validateProjectDocument(project, libraryResolver).loadable,
};

const send = (message: Message, to?: number, except?: number): void => bridge.collab.send(JSON.stringify(message), to, except);

function read(text: string): Message | null {
  try {
    const value = JSON.parse(text) as Message;
    return typeof value === 'object' && value !== null && typeof value.t === 'string' ? value : null;
  } catch {
    return null;
  }
}

function tellPeople(): void {
  const list = [{ id: 0, ...me }, ...people.values()];
  collabStore.setState({ people: list, own: 0 });
  // Each guest learns which of them it is.
  for (const id of people.keys()) send({ t: 'who', people: list, you: id }, id);
}

function publishSoon(): void {
  // Somebody who opens another circuit has left the shared bench.
  if (guest?.projectId && !loading && session.getDocument()?.id !== guest.projectId) {
    leaveTogether();
    return;
  }
  timer ??= setTimeout(() => {
    timer = null;
    host?.publish();
    guest?.publish();
  }, PUBLISH_MS);
}

function watch(): void {
  offs.push(session.subscribe(publishSoon));
  let last = uiStore.getState().selection;
  offs.push(
    uiStore.subscribe(() => {
      const { selection } = uiStore.getState();
      if (selection === last) return;
      last = selection;
      me = { ...me, selection: selection?.kind === 'component' ? selection.id : null };
      if (host) tellPeople();
      else send({ t: 'me', ...me });
    }),
  );
}

function end(state: Partial<CollabState> = {}): void {
  for (const off of offs) off();
  offs = [];
  if (timer) clearTimeout(timer);
  if (checking) clearInterval(checking);
  timer = null;
  checking = null;
  host = null;
  guest = null;
  people.clear();
  collabStore.setState({ role: null, busy: false, invitation: null, people: [], ...state });
}

function listen(): void {
  offs.push(
    bridge.collab.onEvent((event) => {
      if (event.kind === 'closed') return end({ ended: true });
      if (host) {
        if (event.kind === 'joined') {
          people.set(event.from, { id: event.from, name: '', selection: null });
          host.welcome(event.from);
          tellPeople();
        } else if (event.kind === 'left') {
          people.delete(event.from);
          tellPeople();
        } else if (event.kind === 'message') {
          const message = read(event.text);
          if (message?.t === 'me') {
            people.set(event.from, { id: event.from, name: String(message.name).slice(0, 40), selection: typeof message.selection === 'string' ? message.selection : null });
            tellPeople();
          } else if (message) host.take(event.from, message);
        }
      } else if (event.kind === 'message') {
        const message = read(event.text);
        if (message?.t === 'who') collabStore.setState({ people: message.people, own: message.you });
        else if (message?.t === 'project' && !validateProjectDocument(message.project, libraryResolver).loadable) leaveTogether();
        else if (message) guest?.take(message);
      }
    }),
  );
}

function begin(name: string): void {
  globalThis.localStorage?.setItem(NAME_KEY, name);
  me = { name: name.trim().slice(0, 40), selection: null };
  collabStore.setState({ busy: true, problem: null, ended: false, name });
}

const fail = (error: unknown): void => end({ problem: error instanceof SharingTrouble ? error.problem : 'refused' });

export async function openTogether(name: string): Promise<void> {
  if (collabStore.getState().busy || collabStore.getState().role) return;
  begin(name);
  try {
    listen();
    host = new HostSync(desk, send);
    const invitation = unwrapShared(await bridge.collab.open());
    collabStore.setState({ role: 'host', busy: false, invitation });
    watch();
    tellPeople();
    checking = setInterval(() => host?.check(), CHECK_MS);
  } catch (error) {
    fail(error);
  }
}

export async function joinTogether(name: string, address: string, code: string): Promise<void> {
  if (collabStore.getState().busy || collabStore.getState().role) return;
  // Unsaved work of one's own is asked for before the bench of somebody else takes its place.
  if (!(await projectController.confirmDiscardChanges())) return;
  begin(name);
  try {
    listen();
    guest = new GuestSync(desk, send);
    unwrapShared(await bridge.collab.join(address, code));
    collabStore.setState({ role: 'guest', busy: false });
    send({ t: 'me', ...me });
    watch();
  } catch (error) {
    fail(error);
  }
}

export function leaveTogether(): void {
  bridge.collab.leave();
  end();
}
