/**
 * Seri haberleşme modülleri. Uno programı modülle SoftwareSerial (D10 alma, D11 gönderme) üzerinden
 * konuşur; modülün öteki ucu uygulamadaki seri konsoldur.
 */
import { describe, expect, it } from 'vitest';
import { bench, type BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, serialOf, stateOf, uno, visualOf } from '../helpers/parts.ts';

type Values = Record<string, number | boolean | string>;

const PORT = '#include <SoftwareSerial.h>\nSoftwareSerial port(10, 11);\n';
const BRIDGE = 'void loop() { while (port.available()) Serial.write(port.read()); }';
const LINES = { D10: 'dan', D11: 'giden' };

/** Modülün gönderme ucu "dan", alma ucu "giden" ağındadır. */
const module = (model: string, pins: Record<string, string>, params: Values = {}): BenchPart =>
  [model, { vcc: 'vcc', gnd: '0', ...pins }, params];

const typed = (time: number, text: string, componentId = 'U2') => ({ time, componentId, state: { serialInput: text } });
const console_ = (run: Parameters<typeof stateOf>[0], id = 'U2'): string => String(stateOf(run, id).serialOutput ?? '');

describe('Bluetooth seri modülleri (hc-05, hc-06)', () => {
  it('hc-05 bağlıyken iki yönde saydam aktarır, STATE ucu yüksektir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); port.println("merhaba"); }\n${BRIDGE}`, LINES),
      U2: module('hc-05', { rxd: 'giden', txd: 'dan', state: 'bagli' }),
      R1: r('bagli', '0', 1e4),
    }).tran(0.08, { events: [typed(0.03, 'evet\r\n')] });
    expect(problems(run)).toEqual([]);
    expect(console_(run)).toBe('merhaba\r\n');
    expect(serialOf(run)).toEqual(['evet']);
    expect(run.at('v(bagli)', 0.05)).toBeGreaterThan(3);
  });

  it('hc-05 bağlantı yokken veri taşımaz', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); port.println("merhaba"); }\n${BRIDGE}`, LINES),
      U2: module('hc-05', { rxd: 'giden', txd: 'dan', state: 'bagli' }, { linked: false }),
      R1: r('vcc', 'bagli', 1e5),
    }).tran(0.06, { events: [typed(0.03, 'evet\r\n')] });
    expect(console_(run)).toBe('');
    expect(serialOf(run)).toEqual([]);
    expect(run.at('v(bagli)', 0.05)).toBeLessThan(0.4);
  });

  it('hc-05 EN yüksekken 38400 bit/s AT kipinde açılır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(38400); port.print("AT\\r\\n"); delay(20); port.print("AT+NAME=ARC\\r\\n"); delay(20); port.print("AT+NAME?\\r\\n"); }\n${BRIDGE}`, LINES),
      U2: module('hc-05', { rxd: 'giden', txd: 'dan', en: 'vcc' }),
    }).tran(0.1);
    expect(serialOf(run)).toEqual(['OK', 'OK', '+NAME:ARC', 'OK']);
    expect(stateOf(run, 'U2')).toMatchObject({ commandMode: true, name: 'ARC' });
  });

  it('hc-06 AT komutunu yarım saniyelik sessizlikten sonra işler', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); port.print("AT+VERSION"); }\n${BRIDGE}`, LINES),
      U2: module('hc-06', { rxd: 'giden', txd: 'dan' }, { linked: false }),
    }).tran(0.6);
    expect(serialOf(run)).toEqual(['OKlinvorV1.8']);
  });
});

describe('USB - seri dönüştürücü (ftdi-basic)', () => {
  it('kartı USB’den besler, terminal metnini iki yönde taşır', () => {
    const run = bench({
      U1: uno('void setup() { Serial.begin(9600); Serial.println("hazir"); }\nvoid loop() { if (Serial.available()) { char c = Serial.read(); Serial.write(c + 1); } }', { D0: 'gelen', D1: 'giden' }),
      U2: ['ftdi-basic', { gnd: '0', vcc: 'vcc', rxd: 'giden', txd: 'gelen', dtr: 'dtr' }, { baudRate: 9600 }],
      R1: r('vcc', '0', 100),
    }).tran(0.05, { events: [typed(0.02, 'A')] });
    expect(problems(run)).toEqual([]);
    expect(console_(run)).toBe('hazir\r\nB');
    expect(run.at('v(vcc)', 0.04)).toBeCloseTo(5, 1);
    expect(run.at('v(dtr)', 0.04)).toBeLessThan(0.4);
  });
});

describe('ZigBee modülü (xbee)', () => {
  const pair = (panId: number) => bench({
    V1: dc('vcc', 3.3),
    U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); delay(5); port.print("gel"); }\n${BRIDGE}`, { D10: 'dan', D11: 'giden' }),
    U2: module('xbee', { din: 'giden', dout: 'dan' }),
    U3: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); }\nvoid loop() { while (port.available()) { char c = port.read(); Serial.write(c); port.write(c - 32); } }`, { D10: 'dan2', D11: 'giden2' }),
    U4: module('xbee', { din: 'giden2', dout: 'dan2' }, { panId }),
  }).tran(0.09);

  it('aynı ağdaki iki modül birbirine bayt taşır', () => {
    const run = pair(0x3332);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U3').join('')).toBe('gel');
    expect(serialOf(run, 'U1').join('')).toBe('GEL');
  });

  it('ağ kimliği farklı modül duymaz', () => {
    expect(serialOf(pair(0x1234), 'U3').join('')).toBe('');
  });
});

describe('GSM modülü (sim800l)', () => {
  const START = `${PORT}
void ask(const char *line) { port.print(line); port.print('\\r'); delay(60); while (port.available()) Serial.write(port.read()); }
void setup() { Serial.begin(115200); port.begin(9600); delay(20); ask("ATE0");`;

  it('sinyal gücünü verir, SMS gönderir', () => {
    const run = bench({
      V1: dc('vcc', 4),
      U1: uno(`${START} ask("AT+CSQ"); ask("AT+CMGF=1"); ask("AT+CMGS=\\"+905551112233\\""); port.print("sicaklik 24"); port.write(26); delay(60); while (port.available()) Serial.write(port.read()); }\nvoid loop() {}`, LINES),
      U2: module('sim800l', { rxd: 'giden', txd: 'dan' }, { signalQuality: 17 }),
    }).tran(0.5);
    expect(problems(run)).toEqual([]);
    const answers = serialOf(run).join('|');
    expect(answers).toContain('+CSQ: 17,0|OK');
    expect(answers).toContain('+CMGS: 1|OK');
    expect(console_(run)).toBe('[SMS → +905551112233] sicaklik 24\n');
    expect(stateOf(run, 'U2').messagesSent).toBe(1);
  });

  it('konsola yazılan metin SMS olarak gelir; gelen aramada RING yazar', () => {
    const run = bench({
      V1: dc('vcc', 4),
      U1: uno(`${START} ask("AT+CNMI=2,2,0,0,0"); }\n${BRIDGE}`, LINES),
      U2: module('sim800l', { rxd: 'giden', txd: 'dan', ring: 'zil' }),
      R1: r('vcc', 'zil', 1e5),
    }).tran(0.5, { events: [typed(0.2, 'LED AC'), { time: 0.35, componentId: 'U2', state: { incomingCall: true } }] });
    const answers = serialOf(run);
    expect(answers).toContain('+CMT: "+905550000000","","25/01/01,12:00:00+12"');
    expect(answers).toContain('LED AC');
    expect(answers).toContain('RING');
    expect(run.at('v(zil)', 0.45)).toBeLessThan(0.4);
  });
});

describe('GPS modülü (neo-6m)', () => {
  const receiver = (params: Values) => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${PORT}void setup() { Serial.begin(115200); port.begin(9600); }\n${BRIDGE}`, LINES),
      U2: module('neo-6m', { rx: 'giden', tx: 'dan' }, params),
    }).tran(0.5);
    expect(problems(run)).toEqual([]);
    return serialOf(run);
  };

  it('NMEA cümleleri doğru sağlamayla konumu taşır', () => {
    const sentences = receiver({ latitude: -33.5, longitude: 151.25, altitude: 58, speed: 18.52, course: 90, satellites: 9 });
    expect(sentences).toHaveLength(5);
    for (const sentence of sentences) {
      const [, body = '', sum = ''] = /^\$(.*)\*([0-9A-F]{2})$/.exec(sentence) ?? [];
      expect([...body].reduce((total, character) => total ^ character.charCodeAt(0), 0)).toBe(Number.parseInt(sum, 16));
    }
    const minimum = (sentences[0] as string).split(',');
    expect(minimum.slice(1, 10)).toEqual(['120000.00', 'A', '3330.00000', 'S', '15115.00000', 'E', '10.000', '90.00', '010125']);
    expect((sentences[2] as string).split(',').slice(6, 10)).toEqual(['1', '09', '1.01', '58.0']);
  });

  it('yeterli uydu yoksa konum alanları boştur', () => {
    const [minimum = ''] = receiver({ satellites: 2 });
    expect(minimum.split(',').slice(2, 7)).toEqual(['V', '', '', '', '']);
  });
});

describe('MP3 modülü (dfplayer-mini)', () => {
  const COMMAND = `${PORT}
void command(byte code, unsigned int value) {
  byte frame[10] = { 0x7E, 0xFF, 6, code, 0, (byte)(value >> 8), (byte)value, 0, 0, 0xEF };
  unsigned int sum = 0;
  for (int i = 1; i < 7; i++) sum += frame[i];
  sum = -sum;
  frame[7] = sum >> 8;
  frame[8] = sum & 255;
  port.write(frame, 10);
}`;
  const speaker = (body: string, time: number) => bench({
    V1: dc('vcc', 4),
    U1: uno(`${COMMAND}\nvoid setup() { Serial.begin(115200); port.begin(9600); ${body} }\nvoid loop() { while (port.available()) { Serial.println(port.read(), HEX); } }`, LINES),
    U2: module('dfplayer-mini', { rx: 'giden', tx: 'dan', spk1: 'h1', spk2: 'h2', busy: 'mesgul' }, { trackCount: 5, trackDuration: 0.1 }),
    RL: r('h1', 'h2', 8),
    RB: r('mesgul', '0', 1e5),
  }).tran(time);

  it('parçayı çalarken BUSY alçaktır ve hoparlöre parçanın tonunu sürer', () => {
    const run = speaker('command(0x06, 30); command(0x03, 1);', 0.08);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U2')).toMatchObject({ state: 'playing', track: 1, volume: 30 });
    expect(visualOf(run, 'U2').buzzerFrequency).toBeCloseTo(440, 6);
    expect(run.at('v(mesgul)', 0.07)).toBeLessThan(0.4);
    const samples = Array.from({ length: 200 }, (_, index) => {
      const time = 0.05 + index * 1e-4;
      return run.at('v(h1)', time) - run.at('v(h2)', time);
    });
    const crossings = samples.filter((value, index) => index > 0 && value >= 0 && (samples[index - 1] as number) < 0).length;
    // 20 ms içinde 440 Hz: 8,8 tur
    expect(crossings).toBeGreaterThanOrEqual(8);
    expect(crossings).toBeLessThanOrEqual(9);
    expect(Math.max(...samples)).toBeGreaterThan(2);
  });

  it('parça bitince 0x3D bildirir ve BUSY yükselir', () => {
    const run = speaker('command(0x03, 3);', 0.17);
    const bytes = serialOf(run);
    expect(bytes.slice(0, 7)).toEqual(['7E', 'FF', '6', '3D', '0', '0', '3']);
    expect(run.at('v(mesgul)', 0.16)).toBeGreaterThan(2.5);
  });

  it('olmayan parça hata yanıtı verir', () => {
    const run = speaker('command(0x03, 9);', 0.06);
    expect(serialOf(run)[3]).toBe('40');
    expect(stateOf(run, 'U2').playing).toBe(false);
  });
});
