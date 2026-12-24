/** The way of a page request: frame → main process → window → board and back. */
import { describe, expect, it, vi } from 'vitest';
import type { BoardWebRequest } from '@notreda/core/src/shared/ipc';
import { absorbNetworks, airwavesOf, clearNetworks, fieldCourses, fromBytes, networkStore, NETWORK_EXTENSION, pathOf, readAnswers, toBytes } from '../../src/integration/network/network';
import { BoardWeb } from '../../src/main/services/boardWeb';

const answering = (answer: (request: BoardWebRequest) => Record<string, unknown> | null, timeoutMs = 1000): { web: BoardWeb; seen: BoardWebRequest[] } => {
  const seen: BoardWebRequest[] = [];
  const web: BoardWeb = new BoardWeb((request) => {
    seen.push(request);
    const reply = answer(request);
    if (reply) queueMicrotask(() => web.answer({ id: request.id, status: 200, type: 'text/html', body: '', ...reply }));
    return true;
  }, timeoutMs);
  return { web, seen };
};

describe('pages of a simulated board', () => {
  it('passes path, query and body on and gives the reply with a policy that reaches nothing else', async () => {
    const { web, seen } = answering(() => ({ body: toBytes('<h1>Açık</h1>') }));
    const response = await web.handle(new Request('arcweb://board/ayar?p=1', { method: 'POST', body: '{"ad":"ışık"}', headers: { 'Content-Type': 'application/json; charset=utf-8' } }));
    expect(seen).toEqual([{ id: 1, method: 'POST', path: '/ayar?p=1', body: toBytes('{"ad":"ışık"}'), type: 'application/json' }]);
    expect(await response.text()).toBe('<h1>Açık</h1>');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    const policy = response.headers.get('Content-Security-Policy') ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain('connect-src arcweb://board');
    expect(policy).not.toMatch(/https?:/);
  });

  it('follows a redirect on the board, but not to another address', async () => {
    const { web, seen } = answering((request) => (request.path === '/' ? { body: 'home' } : { status: 302, location: request.path === '/away' ? 'https://example.com/' : 'http://192.168.1.42/' }));
    expect(await (await web.handle(new Request('arcweb://board/set'))).text()).toBe('home');
    expect(seen.map((request) => request.path)).toEqual(['/set', '/']);
    const away = await web.handle(new Request('arcweb://board/away'));
    expect(away.status).toBe(302);
    expect(away.headers.get('Location')).toBeNull();
  });

  it('says why nothing came back', async () => {
    const { web } = answering(() => ({ status: 0, body: 'no-server' }));
    const refused = await web.handle(new Request('arcweb://board/'));
    expect([refused.status, await refused.text()]).toEqual([504, expect.stringContaining('web sunucusu yok')]);
    const silent = answering(() => null, 20);
    expect((await silent.web.handle(new Request('arcweb://board/'))).status).toBe(504);
    const windowless = new BoardWeb(() => false);
    expect((await windowless.handle(new Request('arcweb://board/'))).status).toBe(504);
    expect((await web.handle(new Request('arcweb://other/'))).status).toBe(404);
  });

  it('takes no answer it did not ask for, and no strange header', async () => {
    const { web } = answering(() => ({ type: 'text/html\r\nSet-Cookie: a=b', status: 200.5 }));
    web.answer(null);
    web.answer({ id: 99, status: 200, type: 'text/html', body: '' });
    expect((await web.handle(new Request('arcweb://board/'))).status).toBe(504);
  });
});

describe('state of the virtual network', () => {
  it('reads a report once and forgets it with the run', () => {
    const report = JSON.stringify({ mode: 'station', ssid: 'x', ip: null, apIp: null, connected: false, ports: [80], replies: [], log: [], points: [], mqtt: { connected: false, topics: [] } });
    const listener = vi.fn();
    const stop = networkStore.subscribe(listener);
    absorbNetworks({ a: { state: { network: report } }, b: { state: { on: true } }, c: {} });
    absorbNetworks({ a: { state: { network: report } } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(Object.keys(networkStore.getState().boards)).toEqual(['a']);
    clearNetworks();
    expect(networkStore.getState().boards).toEqual({});
    absorbNetworks({ a: { state: { network: report } } });
    expect(networkStore.getState().boards.a?.ports).toEqual([80]);
    clearNetworks();
    stop();
  });

  it('text crosses the wire as UTF-8 bytes', () => {
    expect(fromBytes(toBytes('ışık 25 °C'))).toBe('ışık 25 °C');
    expect(fromBytes('\u00ff\u00fe')).toBe('\u00ff\u00fe');
    expect(JSON.parse(airwavesOf({ online: false, answers: [{ url: 'http://a/', body: 'ş' }, { url: '', body: 'x' }] }, { topic: 'ev', text: '1' }))).toEqual({ online: false, answers: [{ url: 'http://a/', body: toBytes('ş') }], publish: { topic: 'ev', text: '1' } });
  });

  it('own sites come from the project, whatever is in there', () => {
    const project = (value: unknown) => ({ extensions: { [NETWORK_EXTENSION]: value } }) as never;
    expect(readAnswers(null)).toEqual([]);
    expect(readAnswers(project({ answers: 'x' }))).toEqual([]);
    expect(readAnswers(project({ answers: [{ url: 'http://a', body: 'b', more: 1 }, 5, { url: 1 }] }))).toEqual([{ url: 'http://a', body: 'b' }]);
  });

  it('every way to write an address gives the path', () => {
    expect(['/led?on=1', 'led?on=1', 'http://192.168.1.42/led?on=1', '192.168.1.42/led?on=1'].map(pathOf)).toEqual(Array(4).fill('/led?on=1'));
    expect(['', '/', '192.168.1.42', 'http://192.168.1.42'].map(pathOf)).toEqual(Array(4).fill('/'));
  });

  it('the fields sent to ThingSpeak become courses', () => {
    expect(fieldCourses([{ time: 1, fields: { field2: 5, field1: 1 } }, { time: 2, fields: { field1: 2 } }])).toEqual([{ field: 'field1', x: [1, 2], y: [1, 2] }, { field: 'field2', x: [1], y: [5] }]);
  });
});
