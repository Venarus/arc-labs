/**
 * Keeps the projects of several windows the same. The one that invited is the host: it puts all changes into one
 * order and hands them on; a guest sees its own changes at once and lets them be confirmed. When a guest finds that
 * its project differs - the host refused something, a message went another way - it asks for the whole project.
 *
 * Nothing here knows of networks or stores, so that the tests can delay and mix the messages.
 */
import type { Project } from '@notreda/shared';
import { applyPatch, diffProject, fingerprint, type Patch } from './patch';

export type Message =
  | { t: 'project'; project: Project; seq: number }
  | { t: 'patch'; patch: Patch; seq: number; by: number }
  | { t: 'change'; patch: Patch; mark: number }
  | { t: 'accepted'; mark: number; seq: number }
  | { t: 'sum'; sum: string; seq: number }
  | { t: 'ask' }
  | { t: 'who'; people: readonly Person[]; you: number }
  | { t: 'me'; name: string; selection: string | null };

export interface Person {
  id: number;
  name: string;
  /** The component this person has chosen. */
  selection: string | null;
}

export interface Desk {
  /** The project as it is now; null when none is open. */
  read(): Project | null;
  /** Takes over a change of somebody else into every step of undo, and `now` (or the same) into the project. */
  merge(change: (project: Project) => Project, now?: (project: Project) => Project): void;
  /** Replaces the project. */
  load(project: Project): void;
  /** May this project be kept? A host refuses what does not hold together. */
  valid(project: Project): boolean;
}

export type Send = (message: Message, to?: number, except?: number) => void;

export class HostSync {
  private known: Project | null;
  private seq = 0;

  constructor(
    private readonly desk: Desk,
    private readonly send: Send,
  ) {
    this.known = desk.read();
  }

  welcome(guest: number): void {
    this.publish();
    if (this.known) this.send({ t: 'project', project: this.known, seq: this.seq }, guest);
  }

  /** Own changes since the last call go to everybody. */
  publish(): void {
    const now = this.desk.read();
    if (!now || now === this.known) return;
    if (!this.known || now.id !== this.known.id) {
      this.known = now;
      this.seq += 1;
      this.send({ t: 'project', project: now, seq: this.seq });
      return;
    }
    const patch = diffProject(this.known, now);
    this.known = now;
    if (!patch) return;
    this.seq += 1;
    this.send({ t: 'patch', patch, seq: this.seq, by: 0 });
  }

  take(from: number, message: Message): void {
    if (message.t === 'ask') this.welcome(from);
    if (message.t !== 'change') return;
    // What happened here first is in the order first.
    this.publish();
    const now = this.known;
    if (!now) return;
    let next: Project | null = null;
    try {
      next = applyPatch(now, message.patch);
      if (!this.desk.valid(next)) next = null;
    } catch {
      next = null;
    }
    if (!next) {
      this.send({ t: 'project', project: now, seq: this.seq }, from);
      return;
    }
    this.desk.merge((project) => applyPatch(project, message.patch));
    this.known = this.desk.read();
    this.seq += 1;
    this.send({ t: 'patch', patch: message.patch, seq: this.seq, by: from }, undefined, from);
    this.send({ t: 'accepted', mark: message.mark, seq: this.seq }, from);
  }

  /** Now and then: guests compare. */
  check(): void {
    this.publish();
    if (this.known) this.send({ t: 'sum', sum: fingerprint(this.known), seq: this.seq });
  }
}

export class GuestSync {
  private known: Project | null = null;
  private pending: { mark: number; patch: Patch }[] = [];
  private mark = 0;
  private seq = 0;

  constructor(
    private readonly desk: Desk,
    private readonly send: Send,
  ) {}

  /** The project of the host; null until it is there. */
  get projectId(): string | null {
    return this.known?.id ?? null;
  }

  private fits(change: (project: Project) => Project): boolean {
    try {
      return this.known !== null && this.desk.valid(change(this.known));
    } catch {
      return false;
    }
  }

  publish(): void {
    const now = this.desk.read();
    if (!this.known || !now || now === this.known) return;
    // The user opened something else: that is not the shared bench any more.
    if (now.id !== this.known.id) return;
    const patch = diffProject(this.known, now);
    this.known = now;
    if (!patch) return;
    this.mark += 1;
    this.pending.push({ mark: this.mark, patch });
    this.send({ t: 'change', patch, mark: this.mark });
  }

  take(message: Message): void {
    switch (message.t) {
      case 'project':
        this.pending = [];
        this.seq = message.seq;
        this.desk.load(message.project);
        this.known = this.desk.read();
        break;
      case 'patch': {
        if (!this.known || this.desk.read()?.id !== this.known.id) return;
        this.publish();
        this.seq = message.seq;
        // What was changed here meanwhile comes later in the order of the host, and so it is put on top again.
        const theirs = (project: Project): Project => applyPatch(project, message.patch);
        const rebased = (project: Project): Project => this.pending.reduce((next, entry) => applyPatch(next, entry.patch), theirs(project));
        if (!this.known || !this.fits(rebased)) {
          this.send({ t: 'ask' });
          return;
        }
        this.desk.merge(theirs, rebased);
        this.known = this.desk.read();
        break;
      }
      case 'accepted':
        this.pending = this.pending.filter((entry) => entry.mark > message.mark);
        this.seq = message.seq;
        break;
      case 'sum':
        this.publish();
        if (this.known && this.pending.length === 0 && message.seq === this.seq && fingerprint(this.known) !== message.sum) this.send({ t: 'ask' });
        break;
      default:
    }
  }
}
