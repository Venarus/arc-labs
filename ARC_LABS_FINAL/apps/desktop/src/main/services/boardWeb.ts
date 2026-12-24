/**
 * The web pages of the boards on the bench. A page is shown in a frame under `arcweb://board/…`; every request
 * of that frame comes here, is handed to the window, answered by the simulated board and given back. Nothing
 * of it touches a network: the scheme exists only inside of the application.
 *
 * The page is a program of the user (or of a project file from somewhere), so it lives apart from the
 * application: another origin, a sandboxed frame, and a policy that lets it reach nothing but its board.
 */
import type { BoardWebAnswer, BoardWebRequest } from '@notreda/core/src/shared/ipc';

export const BOARD_SCHEME = 'arcweb';
export const BOARD_HOST = 'board';

const TIMEOUT_MS = 25_000;
const BODY_LIMIT = 64 * 1024;
const REDIRECTS = 4;

const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  `connect-src ${BOARD_SCHEME}://${BOARD_HOST}`,
  `form-action ${BOARD_SCHEME}://${BOARD_HOST}`,
  "base-uri 'none'",
].join('; ');

export class BoardWeb {
  private nextId = 1;
  private readonly waiting = new Map<number, (answer: BoardWebAnswer | null) => void>();

  /** `ask` hands a request to the window; false when there is none. */
  constructor(
    private readonly ask: (request: BoardWebRequest) => boolean,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  /** The board answered. An answer to a request that nobody waits for any more is dropped. */
  answer(payload: unknown): void {
    const answer = payload as Partial<BoardWebAnswer> | null;
    if (typeof answer !== 'object' || answer === null || typeof answer.id !== 'number') return;
    const { status, type, body, location } = answer;
    this.waiting.get(answer.id)?.({
      id: answer.id,
      status: typeof status === 'number' && Number.isInteger(status) ? status : 0,
      type: typeof type === 'string' ? type.replace(/[^\w/;=+.\- ]/g, '').slice(0, 120) : 'text/plain',
      body: typeof body === 'string' ? body : '',
      ...(typeof location === 'string' ? { location } : {}),
    });
  }

  private request(method: string, path: string, body: string, type: string): Promise<BoardWebAnswer | null> {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), this.timeoutMs);
      const finish = (answer: BoardWebAnswer | null): void => {
        clearTimeout(timer);
        this.waiting.delete(id);
        resolve(answer);
      };
      this.waiting.set(id, finish);
      if (!this.ask({ id, method, path, ...(body === '' ? {} : { body, type }) })) finish(null);
    });
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.host !== BOARD_HOST) return this.page(404, 'text/plain', 'Not found');
    const body = ['GET', 'HEAD'].includes(request.method) ? '' : Buffer.from(await request.arrayBuffer()).toString('latin1').slice(0, BODY_LIMIT);
    let answer = await this.request(request.method, `${url.pathname}${url.search}`, body, request.headers.get('content-type')?.split(';')[0] ?? '');
    for (let hop = 0; hop < REDIRECTS && answer?.location !== undefined && answer.status >= 300 && answer.status < 400; hop += 1) {
      const next = new URL(answer.location, url);
      // Another address is not on this board.
      if (next.host !== BOARD_HOST && !/^192\.168\./.test(next.host)) break;
      answer = await this.request('GET', `${next.pathname}${next.search}`, '', '');
    }
    if (!answer || answer.status === 0) return this.page(504, 'text/html; charset=utf-8', unreachable(answer?.body ?? ''));
    return this.page(answer.status < 200 || answer.status > 599 ? 502 : answer.status, answer.type, answer.body);
  }

  private page(status: number, type: string, body: string): Response {
    // The board sends bytes; every character of the text is one of them.
    const bytes = Uint8Array.from(body, (character) => character.charCodeAt(0) & 0xff);
    const empty = status === 204 || status === 304;
    return new Response(empty ? null : bytes, {
      status,
      headers: { 'Content-Type': /charset/i.test(type) || !type.startsWith('text/') ? type : `${type}; charset=utf-8`, 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  }
}

function unreachable(reason: string): string {
  const why = reason === 'no-server' ? 'Kartta çalışan bir web sunucusu yok. / The board runs no web server.' : reason === 'no-network' ? 'Kart ağa bağlı değil. / The board is not on the network.' : 'Kart yanıt vermedi. / The board did not answer.';
  const encoded = new TextEncoder().encode(`<!doctype html><meta charset="utf-8"><body style="font:15px system-ui;padding:24px;color:#555"><p>${why}</p></body>`);
  return String.fromCharCode(...encoded);
}
