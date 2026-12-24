/** Working together: the encrypted line between two windows, and projects that end up the same whatever comes when. */
import { createConnection } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectSession } from '@notreda/core/src/core/project/projectSession';
import { createEmptyProject } from '@notreda/core/src/core/project/factory';
import type { Project } from '@notreda/shared';
import type { CollabEvent } from '@notreda/core/src/shared/ipc';
import { applyPatch, diffProject, fingerprint } from '../../src/integration/collab/patch';
import { GuestSync, HostSync, type Desk, type Message } from '../../src/integration/collab/sync';
import { CollabService, cleanCode, ownAddresses, readAddress } from '../../src/main/services/collab';

/* ------------------------------------------------------------------ */
/* The line                                                            */
/* ------------------------------------------------------------------ */

describe('the line between two windows', () => {
  const services: CollabService[] = [];
  const make = (): { service: CollabService; events: CollabEvent[] } => {
    const events: CollabEvent[] = [];
    const service = new CollabService((event) => events.push(event), 0, '127.0.0.1');
    services.push(service);
    return { service, events };
  };
  const until = async (ready: () => boolean): Promise<void> => {
    for (let waited = 0; waited < 400 && !ready(); waited += 1) await new Promise((done) => setTimeout(done, 10));
    expect(ready()).toBe(true);
  };
  afterEach(() => {
    for (const service of services.splice(0)) service.leave();
  });
  const here = (addresses: readonly string[]): string => addresses.find((address) => address.startsWith('127.0.0.1')) as string;

  it('carries messages both ways, to one and to all', async () => {
    const host = make();
    const [first, second] = [make(), make()];
    const { code, addresses } = await host.service.open();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    await first.service.join(here(addresses), `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`);
    await second.service.join(here(addresses), code);
    await until(() => host.events.length === 2);
    first.service.send('ışık açıldı ✓');
    await until(() => host.events.some((event) => event.kind === 'message' && event.text === 'ışık açıldı ✓' && event.from === 1));
    const large = 'x'.repeat(3_000_000);
    host.service.send(large);
    host.service.send('yalnız 2', 2);
    host.service.send('1 dışında', null, 1);
    await until(() => second.events.length === 3);
    expect(second.events.map((event) => (event.kind === 'message' ? event.text.slice(0, 9) : event.kind))).toEqual(['xxxxxxxxx', 'yalnız 2', '1 dışında']);
    expect(first.events).toHaveLength(1);
    second.service.leave();
    await until(() => host.events.some((event) => event.kind === 'left' && event.from === 2));
    host.service.leave();
    await until(() => first.events.some((event) => event.kind === 'closed'));
  }, 20_000);

  it('lets nobody in without the code, and shuts out who guesses', async () => {
    const host = make();
    const { code, addresses } = await host.service.open();
    const address = here(addresses);
    for (let guess = 0; guess < 5; guess += 1) await expect(make().service.join(address, 'AAAA2222')).rejects.toMatchObject({ code: 'code' });
    // The right code does not help either now.
    await expect(make().service.join(address, code)).rejects.toMatchObject({ code: 'full' });
    expect(host.events).toEqual([]);
  }, 20_000);

  it('hangs up on somebody who talks another language', async () => {
    const host = make();
    const { addresses } = await host.service.open();
    const target = readAddress(here(addresses)) as { host: string; port: number };
    const closed = new Promise<void>((done) => {
      const socket = createConnection(target, () => socket.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n'));
      socket.on('data', () => undefined);
      socket.on('error', () => undefined);
      socket.on('close', () => done());
    });
    await closed;
    expect(host.events).toEqual([]);
  }, 20_000);

  it('reads addresses, and knows its own', () => {
    expect(readAddress('192.168.1.5')).toEqual({ host: '192.168.1.5', port: 47610 });
    expect(readAddress(' 10.0.0.2:5000 ')).toEqual({ host: '10.0.0.2', port: 5000 });
    for (const wrong of ['', 'a b', '1.2.3.4:99999', '../x', 'http://x/']) expect(readAddress(wrong), wrong).toBeNull();
    expect(cleanCode('ab3d-ef gh')).toBe('AB3DEFGH');
    expect(ownAddresses({ lan: [{ address: '10.1.1.1', family: 'IPv4', internal: false }, { address: '192.168.0.4', family: 'IPv4', internal: false }, { address: '169.254.3.4', family: 'IPv4', internal: false }], lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] } as never)).toEqual(['192.168.0.4', '10.1.1.1']);
  });
});

/* ------------------------------------------------------------------ */
/* The projects                                                        */
/* ------------------------------------------------------------------ */

const component = (id: string, x: number): Project['components'][number] => ({ id, definitionId: 'part', reference: id.toUpperCase(), transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, parameters: {} });
const start = (): Project => ({ ...createEmptyProject({ name: 'Ortak', appVersion: '0' }), components: [component('a', 0), component('b', 1)], nets: [], wires: [] });

describe('changes', () => {
  it('name only what is different, and give the same project', () => {
    const before = start();
    const after: Project = { ...before, name: 'Yeni', components: [before.components[0] as Project['components'][number], component('c', 5)], extensions: { x: { y: 1 } } };
    const patch = diffProject(before, after);
    expect(patch).toEqual({ components: { '#': { b: 0, c: [component('c', 5)] } }, name: ['Yeni'], extensions: { x: [{ y: 1 }] } });
    expect(fingerprint(applyPatch(before, patch!))).toBe(fingerprint(after));
    expect(diffProject(before, before)).toBeNull();
    expect(diffProject(before, structuredClone(before))).toBeNull();
    expect(diffProject(after, before)?.extensions).toEqual({ x: 0 });
    const turned = structuredClone(before) as unknown as { components: { transform: { position: { x: number } } }[] };
    (turned.components[1] as (typeof turned.components)[number]).transform.position.x = 7;
    expect(diffProject(before, turned as unknown as Project)).toEqual({ components: { '#': { b: { transform: { position: { x: [7] } } } } } });
  });

  it('leave no wire that leads nowhere', () => {
    const wired: Project = { ...start(), nets: [{ id: 'n', name: 'N', class: 'signal', pins: [{ componentId: 'a', pinId: '1' }, { componentId: 'b', pinId: '1' }] }], wires: [{ id: 'w', netId: 'n', kind: 'jumper', from: { componentId: 'a', pinId: '1' }, to: { componentId: 'b', pinId: '1' } }] };
    const next = applyPatch(wired, { components: { '#': { b: 0 } } });
    expect(next.wires).toEqual([]);
    expect(next.nets[0]?.pins).toEqual([{ componentId: 'a', pinId: '1' }]);
  });

  it('of two people go together, down to the value of one part and the pins of one net', () => {
    const before: Project = { ...start(), nets: [{ id: 'gnd', name: 'GND', class: 'ground', pins: [{ componentId: 'a', pinId: '1' }] }] };
    const changed = (parameters: object, pin: string): Project => ({
      ...before,
      components: before.components.map((entry) => (entry.id === 'a' ? { ...entry, parameters: { ...entry.parameters, ...parameters } } : entry)),
      nets: before.nets.map((net) => ({ ...net, pins: [...net.pins, { componentId: 'b', pinId: pin }] })),
    });
    const mine = diffProject(before, changed({ resistance: 100 }, '1'))!;
    const yours = diffProject(before, changed({ tolerance: 1 }, '2'))!;
    const both = [applyPatch(applyPatch(before, mine), yours), applyPatch(applyPatch(before, yours), mine)] as const;
    expect(both[0].components[0]?.parameters).toEqual({ resistance: 100, tolerance: 1 });
    expect(both[0].nets[0]?.pins).toHaveLength(3);
    expect(fingerprint(both[0])).toBe(fingerprint(both[1]));
  });

  it('to something that was deleted meanwhile come too late', () => {
    const change = diffProject(start(), { ...start(), components: [component('a', 0), component('b', 9)] })!;
    expect(applyPatch({ ...start(), components: [component('a', 0)] }, change).components.map((entry) => entry.id)).toEqual(['a']);
  });

  it('cannot smuggle in anything else', () => {
    const next = applyPatch(start(), JSON.parse('{"extensions":{"__proto__":{"kötü":[1]},"x":{"y":[1]}},"id":["başka"]}'));
    expect(next.id).not.toBe('başka');
    expect(({} as Record<string, unknown>)['kötü']).toBeUndefined();
    expect(next.extensions).toEqual({ x: { y: 1 } });
  });
});

describe('undo while somebody else works', () => {
  it('takes back the own step and keeps the others', () => {
    const session = new ProjectSession();
    session.load(start());
    session.dispatch({ type: 'project/rename', name: 'Benim adım' });
    session.merge((project) => applyPatch(project, { components: { '#': { c: [component('c', 3)] } } }));
    session.undo();
    expect(session.getDocument()?.name).toBe('Ortak');
    expect(session.getDocument()?.components.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    session.redo();
    expect(session.getDocument()?.name).toBe('Benim adım');
    expect(session.getDocument()?.components).toHaveLength(3);
  });

  it('gives back one value of a part whose other value was changed by somebody else', () => {
    const session = new ProjectSession();
    session.load(start());
    session.dispatch({ type: 'component/set-parameter', componentId: 'a', parameterId: 'resistance', value: 100 });
    session.merge((project) => applyPatch(project, { components: { '#': { a: { parameters: { tolerance: [1] } } } } }));
    expect(session.getDocument()?.components[0]?.parameters).toEqual({ resistance: 100, tolerance: 1 });
    session.undo();
    expect(session.getDocument()?.components[0]?.parameters).toEqual({ tolerance: 1 });
  });
});

/** A repeatable sequence of numbers between 0 and 1. */
const random = (seed: number) => (): number => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

describe('three windows on one bench', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('end with the same project, however late the messages come (%i)', (seed) => {
    const next = random(seed);
    const sessions = [new ProjectSession(), new ProjectSession(), new ProjectSession()];
    const desk = (session: ProjectSession): Desk => ({ read: session.getDocument, merge: (change, now) => void session.merge(change, now), load: (project) => session.load(project), valid: (project) => project.components.length < 40 });
    // One queue for each direction of each line: messages are late, but they do not overtake each other.
    const toGuest: [Message[], Message[]] = [[], []];
    const toHost: [Message[], Message[]] = [[], []];
    sessions[0]?.load(start());
    const host = new HostSync(desk(sessions[0] as ProjectSession), (message, to, except) => {
      for (const id of [1, 2] as const) if (to === undefined ? id !== except : id === to) toGuest[id - 1]?.push(structuredClone(message));
    });
    const guests = [1, 2].map((id) => new GuestSync(desk(sessions[id] as ProjectSession), (message) => toHost[id - 1]?.push(structuredClone(message))));
    host.welcome(1);
    host.welcome(2);
    const deliver = (): void => {
      const line = Math.floor(next() * 4);
      if (line < 2) {
        const message = toGuest[line]?.shift();
        if (message) guests[line]?.take(message);
      } else {
        const message = toHost[line - 2]?.shift();
        if (message) host.take(line - 1, message);
      }
    };
    const publish = (who: number): void => (who === 0 ? host.publish() : guests[who - 1]?.publish());
    let made = 0;
    for (let step = 0; step < 600; step += 1) {
      const who = Math.floor(next() * 3);
      const session = sessions[who] as ProjectSession;
      const project = session.getDocument();
      if (project && next() < 0.45) {
        const pick = project.components[Math.floor(next() * project.components.length)];
        const kind = next();
        if (kind < 0.3) session.merge((current) => ({ ...current, components: [...current.components, component(`p${who}x${(made += 1)}`, step)] }));
        else if (kind < 0.45 && pick) session.dispatch({ type: 'component/remove', componentId: pick.id });
        else if (kind < 0.85 && pick) session.dispatch({ type: 'component/set-transform', componentId: pick.id, transform: { position: { x: step, y: 0, z: who }, rotation: { x: 0, y: 0, z: 0 } } });
        else if (kind < 0.95) session.dispatch({ type: 'project/rename', name: `Ad ${step}` });
        else session.undo();
        publish(who);
      }
      if (next() < 0.6) deliver();
    }
    for (let round = 0; round < 6; round += 1) {
      host.check();
      for (let turn = 0; turn < 4000 && [...toGuest, ...toHost].some((queue) => queue.length > 0); turn += 1) deliver();
    }
    const sums = sessions.map((session) => fingerprint(session.getDocument() as Project));
    expect(sums[1]).toBe(sums[0]);
    expect(sums[2]).toBe(sums[0]);
    expect(sessions[0]?.getDocument()?.components.length).toBeGreaterThan(0);
  });
});
