/**
 * Sanal ağ: WiFi olan kartların bağlandığı kablosuz ağ, kartın kendi web sunucusuna gelen istekler, kartın dışarıya
 * gönderdiği istekleri yanıtlayan birkaç sanal site ve bir MQTT aracısı. Hiçbir veri bilgisayardan dışarı çıkmaz.
 *
 * Uygulamadan karta `webRequest` (satır satır JSON istekler) ve `airwaves` (ağ açık mı, kullanıcının yazdığı
 * yanıtlar, yayımlanacak MQTT iletisi) durum alanları gelir; kart kendi yanını `network` alanında JSON olarak verir.
 */

import type { SketchBoard } from './board.ts';

const MS = 1e9;
/** Ağa bağlanma ve bir istek–yanıt süresi. */
const JOIN_MS = 1200;
const ROUND_TRIP_MS = 120;
const LOG_LIMIT = 40;
const KEPT_RESPONSES = 12;
const KEPT_POINTS = 200;
const BODY_LIMIT = 64 * 1024;

export interface WebRequest {
  readonly id: number;
  readonly method: string;
  /** Yol ve sorgu: `/led?on=1`. */
  readonly path: string;
  readonly body?: string;
  readonly type?: string;
}

export interface WebReply {
  readonly id: number;
  readonly status: number;
  readonly type: string;
  readonly body: string;
  readonly location?: string;
}

/**
 * Ağda olanlar; sözcükleri uygulama kendi dilinde yazar.
 * Kablosuz ağ: join, joined, lost, left, ap, ap-off · karta gelen: request, reply · kartın gönderdiği: sent,
 * unknown (adres sanal internette yok), offline (ağ yokken) · MQTT: broker, subscribe, publish, message.
 */
export type NetworkEvent = 'join' | 'joined' | 'lost' | 'left' | 'ap' | 'ap-off' | 'request' | 'reply' | 'sent' | 'unknown' | 'offline' | 'broker' | 'subscribe' | 'publish' | 'message';

export interface NetworkLine {
  /** Simülasyon zamanı (s). */
  readonly time: number;
  readonly event: NetworkEvent;
  readonly text: string;
}

/** Kartın ağdaki yüzü; uygulama bunu gösterir. */
export interface NetworkReport {
  readonly mode: 'off' | 'station' | 'access-point' | 'both';
  readonly ssid: string;
  /** Tarayıcıya yazılacak adresler: ağdan aldığı ve kendi kurduğu ağdaki. */
  readonly ip: string | null;
  readonly apIp: string | null;
  readonly connected: boolean;
  readonly ports: readonly number[];
  readonly replies: readonly WebReply[];
  readonly log: readonly NetworkLine[];
  /** ThingSpeak'e gönderilen alanlar. */
  readonly points: readonly { time: number; fields: Record<string, number> }[];
  readonly mqtt: { connected: boolean; topics: readonly string[] };
}

export interface Airwaves {
  /** Yönlendirici açık mı; kapalıyken kart bağlanamaz. */
  readonly online?: boolean;
  /** Kullanıcının tanımladığı siteler: adresin başı → yanıt. */
  readonly answers?: readonly { url: string; body: string }[];
  readonly publish?: { topic: string; text: string };
}

/** TCP bağlantısı: sunucuya gelen istek ya da programın dışarıya açtığı bağlantı. */
export class Connection {
  input = '';
  output = '';
  open = true;
  readonly request: WebRequest | null;
  readonly host: string;
  readonly port: number;
  /** Dışarıya giden bağlantıda yanıtın hazır olacağı an (ps). */
  readyAt = 0;

  constructor(request: WebRequest | null, host = '', port = 80) {
    this.request = request;
    this.host = host;
    this.port = port;
  }
}

const STATUS_TEXT: Readonly<Record<number, string>> = { 200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found', 500: 'Internal Server Error' };

/** İsteğin sunucuda okunan ham biçimi. */
export function rawRequest(request: WebRequest, host: string): string {
  const body = request.body ?? '';
  const lines = [`${request.method} ${request.path} HTTP/1.1`, `Host: ${host}`, 'Connection: keep-alive', 'User-Agent: ArcLabs', 'Accept: */*'];
  if (body !== '') lines.push(`Content-Type: ${request.type ?? 'application/x-www-form-urlencoded'}`, `Content-Length: ${body.length}`);
  return `${lines.join('\r\n')}\r\n\r\n${body}`;
}

/** Programın elle yazdığı HTTP yanıtını ayırır; başlık satırı yoksa bütün metin gövdedir. */
export function parseReply(id: number, text: string): WebReply {
  const match = /^HTTP\/1\.[01] (\d{3})[^\r\n]*\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(text);
  if (match === null) return { id, status: 200, type: 'text/plain', body: text.slice(0, BODY_LIMIT) };
  const head = match[2] as string;
  const header = (name: string): string | undefined => new RegExp(`^${name}:\\s*(.*?)\\s*$`, 'im').exec(head)?.[1];
  const location = header('Location');
  return { id, status: Number(match[1]), type: header('Content-Type') ?? 'text/html', body: (match[3] as string).slice(0, BODY_LIMIT), ...(location === undefined ? {} : { location }) };
}

interface Answer {
  status: number;
  type: string;
  body: string;
}

/** Yüzde kodlaması; bozuk dizge olduğu gibi kalır. Kartta metin bayt dizesidir (UTF-8). */
export function decodeUrl(text: string): string {
  return text.replace(/\+/g, ' ').replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

export function parseQuery(query: string): [string, string][] {
  return query
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const at = part.indexOf('=');
      return at < 0 ? [decodeUrl(part), ''] : [decodeUrl(part.slice(0, at)), decodeUrl(part.slice(at + 1))];
    });
}

const START = Date.UTC(2025, 0, 1, 9, 0, 0);

export class VirtualNetwork {
  private readonly board: SketchBoard;
  private air: Airwaves = {};
  private ssid = '';
  private apSsid = '';
  private joinsAt = Number.POSITIVE_INFINITY;
  private readonly ports = new Set<number>();
  private readonly incoming: WebRequest[] = [];
  private readonly replies: WebReply[] = [];
  private readonly log: NetworkLine[] = [];
  private readonly points: { time: number; fields: Record<string, number> }[] = [];
  private readonly topics = new Set<string>();
  private readonly mail: { topic: string; text: string }[] = [];
  private broker = false;
  private entries = 0;
  private version = 0;
  private shown = -1;
  private text = '';
  private wasConnected = false;

  constructor(board: SketchBoard) {
    this.board = board;
  }

  static of(board: SketchBoard): VirtualNetwork {
    let network = board.extras.get('network') as VirtualNetwork | undefined;
    if (network === undefined) {
      network = new VirtualNetwork(board);
      network.take('', board.air);
      board.extras.set('network', network);
    }
    return network;
  }

  private note(event: NetworkEvent, text = ''): void {
    this.log.push({ time: this.board.vm.time / 1e12, event, text: text.slice(0, 400) });
    if (this.log.length > LOG_LIMIT) this.log.shift();
    this.version++;
  }

  /* ------------------------------ uygulamadan gelenler ------------------------------ */

  /** Kartın her adımında çağrılır. */
  take(requests: string, airwaves: string): void {
    if (airwaves !== '') {
      try {
        const { publish, ...air } = JSON.parse(airwaves) as Airwaves;
        this.air = air;
        this.connected();
        if (publish !== undefined && this.broker) {
          this.note('message', `${publish.topic}: ${publish.text}`);
          if (this.subscribed(publish.topic)) this.mail.push(publish);
        }
        this.version++;
      } catch {
        // Bozuk girdi yok sayılır.
      }
    }
    for (const line of requests.split('\n')) {
      if (line.trim() === '') continue;
      try {
        const request = JSON.parse(line) as WebRequest;
        this.note('request', `${request.method} ${request.path}`);
        if (this.reachable()) this.incoming.push(request);
        else this.reply({ id: request.id, status: 0, type: 'text/plain', body: this.ports.size === 0 ? 'no-server' : 'no-network' });
      } catch {
        // Bozuk girdi yok sayılır.
      }
    }
  }

  private reachable(): boolean {
    return this.ports.size > 0 && (this.apSsid !== '' || this.connected());
  }

  /* ------------------------------ kablosuz ağ ------------------------------ */

  join(ssid: string): number {
    this.ssid = ssid;
    this.joinsAt = this.board.vm.time + JOIN_MS * MS;
    this.wasConnected = false;
    this.note('join', ssid);
    // Kart, bağlantı kurulduğu anda durumunu yeniden bildirir.
    this.board.later(this.joinsAt, () => {
      this.connected();
      this.board.touch();
    });
    return 0;
  }

  connected(): boolean {
    const now = this.ssid !== '' && this.air.online !== false && this.board.vm.time >= this.joinsAt;
    if (now !== this.wasConnected) {
      this.wasConnected = now;
      this.note(now ? 'joined' : 'lost', now ? this.ip() : '');
      if (!now) this.broker = false;
    }
    return now;
  }

  /** WiFi.status(): 0 boşta, 1 ağ bulunamadı, 3 bağlı, 6 bağlı değil. */
  status(): number {
    if (this.ssid === '') return 0;
    if (this.connected()) return 3;
    return this.air.online === false && this.board.vm.time >= this.joinsAt ? 1 : 6;
  }

  ip(): string {
    return '192.168.1.42';
  }

  leave(): number {
    if (this.ssid !== '') this.note('left');
    this.ssid = '';
    this.joinsAt = Number.POSITIVE_INFINITY;
    this.wasConnected = false;
    this.broker = false;
    return 1;
  }

  name(): string {
    return this.ssid;
  }

  openAccessPoint(ssid: string): number {
    this.apSsid = ssid;
    this.note(ssid === '' ? 'ap-off' : 'ap', ssid);
    return 1;
  }

  /* ------------------------------ sunucu ------------------------------ */

  serve(port: number): number {
    this.ports.add(port);
    this.version++;
    return 0;
  }

  close(port: number): number {
    this.ports.delete(port);
    this.version++;
    return 0;
  }

  /** Sıradaki isteği verir; yoksa null. */
  next(): WebRequest | null {
    return this.incoming.shift() ?? null;
  }

  get waiting(): number {
    return this.incoming.length;
  }

  reply(answer: WebReply): number {
    this.replies.push({ ...answer, body: answer.body.slice(0, BODY_LIMIT) });
    if (this.replies.length > KEPT_RESPONSES) this.replies.shift();
    if (answer.status > 0) this.note('reply', `${answer.status} ${STATUS_TEXT[answer.status] ?? ''} · ${answer.body.length} B`);
    this.board.touch();
    return 0;
  }

  /** Ham bağlantı kapandı: programın yazdıkları yanıttır. */
  finish(connection: Connection): number {
    if (!connection.open) return 0;
    connection.open = false;
    if (connection.request !== null) this.reply(parseReply(connection.request.id, connection.output));
    return 0;
  }

  /* ------------------------------ dışarıya istek ------------------------------ */

  /** İsteği sanal internette yanıtlar; ulaşılamayan adres için null. */
  fetch(method: string, url: string, body: string): Answer | null {
    if (!this.connected()) {
      this.note('offline', `${method} ${url}`);
      return null;
    }
    const answer = this.answer(method, url, body);
    this.note(answer === null ? 'unknown' : 'sent', `${method} ${url}${answer === null ? '' : ` → ${answer.status} · ${answer.body.length} B`}`);
    return answer;
  }

  private answer(method: string, url: string, body: string): Answer | null {
    const own = (this.air.answers ?? []).find((entry) => entry.url !== '' && url.startsWith(entry.url));
    if (own !== undefined) return { status: 200, type: own.body.trimStart().startsWith('{') || own.body.trimStart().startsWith('[') ? 'application/json' : 'text/html', body: own.body };
    const match = /^(https?):\/\/([^/:?]+)(?::\d+)?([^?]*)(?:\?(.*))?$/i.exec(url);
    if (match === null) return null;
    const [host, path, query] = [(match[2] as string).toLowerCase(), match[3] || '/', match[4] ?? ''];
    const json = (value: unknown): Answer => ({ status: 200, type: 'application/json', body: JSON.stringify(value) });
    const moment = new Date(START + this.board.vm.time / 1e9);
    if (host === 'example.com' || host === 'www.example.com') return { status: 200, type: 'text/html', body: '<!doctype html><html><head><title>Example Domain</title></head><body><h1>Example Domain</h1></body></html>' };
    if (host === 'api.thingspeak.com' && path === '/update') {
      const given = new Map([...parseQuery(query), ...(body.trimStart().startsWith('{') ? Object.entries(safeJson(body)).map(([key, value]): [string, string] => [key, String(value)]) : parseQuery(body))]);
      if (!given.get('api_key')) return { status: 400, type: 'text/plain', body: '0' };
      const fields: Record<string, number> = {};
      for (const [key, value] of given) if (/^field[1-8]$/.test(key) && Number.isFinite(Number(value))) fields[key] = Number(value);
      this.points.push({ time: this.board.vm.time / 1e12, fields });
      if (this.points.length > KEPT_POINTS) this.points.shift();
      this.entries += 1;
      return { status: 200, type: 'text/plain', body: String(this.entries) };
    }
    if (host === 'httpbin.org') return json({ args: Object.fromEntries(parseQuery(query)), data: body, method, url });
    if (host === 'worldtimeapi.org') return json({ timezone: path.split('/').slice(3).join('/') || 'Europe/Istanbul', datetime: `${new Date(moment.getTime() + 3 * 3600e3).toISOString().slice(0, 19)}+03:00`, unixtime: Math.floor(moment.getTime() / 1000), utc_offset: '+03:00' });
    if (host === 'api.openweathermap.org') {
      const city = new Map(parseQuery(query)).get('q')?.split(',')[0] ?? 'Istanbul';
      return json({ name: city, weather: [{ main: 'Clouds', description: 'parçalı bulutlu' }], main: { temp: 18.4, humidity: 62, pressure: 1014 }, wind: { speed: 3.1 } });
    }
    return null;
  }

  /** Ham istemci bağlantısı: istek tamamlanınca yanıt hazırlanır. */
  pump(connection: Connection): void {
    if (connection.request !== null || connection.output === '') return;
    const head = connection.output.indexOf('\r\n\r\n');
    if (head < 0) return;
    const text = connection.output;
    const length = Number(/^Content-Length:\s*(\d+)/im.exec(text.slice(0, head))?.[1] ?? 0);
    if (text.length < head + 4 + length) return;
    const [method = 'GET', path = '/'] = (text.split('\r\n')[0] as string).split(' ');
    connection.output = '';
    const answer = this.fetch(method, `${connection.port === 443 ? 'https' : 'http'}://${connection.host}${path}`, text.slice(head + 4, head + 4 + length)) ?? { status: 404, type: 'text/plain', body: '' };
    connection.input += `HTTP/1.1 ${answer.status} ${STATUS_TEXT[answer.status] ?? ''}\r\nContent-Type: ${answer.type}\r\nContent-Length: ${answer.body.length}\r\nConnection: close\r\n\r\n${answer.body}`;
    connection.readyAt = this.board.vm.time + ROUND_TRIP_MS * MS;
  }

  readonly roundTrip = ROUND_TRIP_MS * MS;

  /* ------------------------------ MQTT ------------------------------ */

  connectBroker(client: string, host: string): number {
    if (!this.connected()) return 0;
    this.broker = true;
    this.topics.clear();
    this.note('broker', `${client} → ${host}`);
    return 1;
  }

  brokerConnected(): boolean {
    return this.connected() && this.broker;
  }

  disconnectBroker(): number {
    this.broker = false;
    this.version++;
    return 0;
  }

  subscribe(topic: string): number {
    if (!this.brokerConnected()) return 0;
    this.topics.add(topic);
    this.note('subscribe', topic);
    return 1;
  }

  unsubscribe(topic: string): number {
    this.version++;
    return this.topics.delete(topic) ? 1 : 0;
  }

  publish(topic: string, text: string): number {
    if (!this.brokerConnected()) return 0;
    this.note('publish', `${topic}: ${text}`);
    // Aracı iletiyi abonelere, gönderene de, dağıtır.
    if (this.subscribed(topic)) this.mail.push({ topic, text });
    return 1;
  }

  letter(): { topic: string; text: string } | null {
    return this.mail.shift() ?? null;
  }

  private subscribed(topic: string): boolean {
    return [...this.topics].some((filter) => topicMatches(filter, topic));
  }

  /* ------------------------------ sonuç ------------------------------ */

  report(): string {
    this.connected();
    if (this.shown !== this.version) {
      this.shown = this.version;
      const station = this.ssid !== '';
      const report: NetworkReport = {
        mode: station && this.apSsid !== '' ? 'both' : station ? 'station' : this.apSsid !== '' ? 'access-point' : 'off',
        ssid: station ? this.ssid : this.apSsid,
        ip: this.wasConnected ? this.ip() : null,
        apIp: this.apSsid === '' ? null : '192.168.4.1',
        connected: this.wasConnected,
        ports: [...this.ports],
        replies: this.replies,
        log: this.log,
        points: this.points,
        mqtt: { connected: this.broker, topics: [...this.topics] },
      };
      this.text = JSON.stringify(report);
    }
    return this.text;
  }
}

function safeJson(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** MQTT konu süzgeci: `+` bir düzeyi, `#` kalanın tümünü tutar. */
export function topicMatches(filter: string, topic: string): boolean {
  const [wanted, given] = [filter.split('/'), topic.split('/')];
  for (let index = 0; index < wanted.length; index++) {
    if (wanted[index] === '#') return true;
    if (index >= given.length || (wanted[index] !== '+' && wanted[index] !== given[index])) return false;
  }
  return wanted.length === given.length;
}
