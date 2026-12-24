/** The service that may use the internet (only when switched on), and the code explainer that never does. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { explainLines, overview, type ExplainContext, type Level } from '../../src/integration/assistant/explain';
import { AssistantError, AssistantService, checkBaseUrl, type KeyVault } from '../../src/main/services/assistant';

const KEY = 'sk-test-123456';
const vault = (works = true): KeyVault => ({
  isEncryptionAvailable: () => works,
  encryptString: (text) => Buffer.from([...text].reverse().join('')),
  decryptString: (data) => [...data.toString()].reverse().join(''),
});

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
}

describe('AssistantService', () => {
  let folder: string;
  let file: string;
  let calls: Call[];
  let reply: { status: number; body: unknown } | Error;
  const request = (async (url: string, init: any) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    if (reply instanceof Error) throw reply;
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
  const service = (works = true): AssistantService => new AssistantService(file, vault(works), request);
  const codeOf = async (work: Promise<unknown>): Promise<string> => work.then(() => 'answered', (error: unknown) => (error as AssistantError).code);

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'arc-assistant-'));
    file = path.join(folder, 'assistant.json');
    calls = [];
    reply = { status: 200, body: { choices: [{ message: { content: 'Merhaba' } }] } };
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('is off at first and asks nobody anything', async () => {
    const assistant = service();
    expect(assistant.state()).toMatchObject({ enabled: false, provider: 'local', hasKey: false });
    expect(await codeOf(assistant.ask({ system: '', text: 'x' }))).toBe('off');
    expect(await codeOf(assistant.models())).toBe('off');
    expect(calls).toEqual([]);
  });

  it('goes only over encrypted connections, or to this computer', () => {
    expect(checkBaseUrl('https://example.com/api/')).toBe('https://example.com/api');
    expect(checkBaseUrl('http://127.0.0.1:11434')).toBe('http://127.0.0.1:11434');
    expect(checkBaseUrl('http://localhost:1234/')).toBe('http://localhost:1234');
    for (const wrong of ['http://example.com', 'http://127.0.0.1.example.com', 'file:///C:/x', 'https://a:b@example.com', 'ftp://127.0.0.1', '', 'x']) expect(checkBaseUrl(wrong), wrong).toBeNull();
  });

  it('keeps the key encrypted, never tells it, and forgets it with the address', async () => {
    const assistant = service();
    const state = await assistant.save({ enabled: true, provider: 'openai', baseUrl: '', model: 'some-model', key: KEY });
    expect(state).toEqual({ enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com', model: 'some-model', hasKey: true, keepsKey: true });
    expect(readFileSync(file, 'utf8')).not.toContain(KEY);
    expect(JSON.stringify(service().state())).not.toContain(KEY);
    expect(service().state().hasKey).toBe(true);
    const moved = await assistant.save({ enabled: true, provider: 'other', baseUrl: 'https://example.com', model: 'm' });
    expect(moved.hasKey).toBe(false);
  });

  it('keeps the key in memory only when the computer cannot encrypt', async () => {
    const assistant = service(false);
    expect((await assistant.save({ enabled: true, provider: 'openai', baseUrl: '', model: 'm', key: KEY })).hasKey).toBe(true);
    expect(readFileSync(file, 'utf8')).not.toContain(KEY);
    expect(service(false).state().hasKey).toBe(false);
  });

  it('speaks the protocol of OpenAI and of local programs', async () => {
    const assistant = service();
    await assistant.save({ enabled: true, provider: 'local', baseUrl: 'http://127.0.0.1:11434', model: 'llama' });
    expect(await assistant.ask({ system: 'S', text: 'T', image: { type: 'image/jpeg', data: 'QUJD' } })).toBe('Merhaba');
    expect(calls[0]).toMatchObject({ url: 'http://127.0.0.1:11434/v1/chat/completions', method: 'POST', body: { model: 'llama', messages: [{ role: 'system', content: 'S' }, { role: 'user', content: [{ type: 'text', text: 'T' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }] }] } });
    expect(calls[0]?.headers.authorization).toBeUndefined();
    reply = { status: 200, body: { data: [{ id: 'llama' }, { id: 'qwen' }, {}] } };
    expect(await assistant.models()).toEqual(['llama', 'qwen']);
  });

  it('speaks the protocol of Anthropic', async () => {
    const assistant = service();
    await assistant.save({ enabled: true, provider: 'anthropic', baseUrl: 'https://evil.example', model: 'claude', key: KEY });
    reply = { status: 200, body: { content: [{ type: 'text', text: 'Selam' }] } };
    expect(await assistant.ask({ system: 'S', text: 'T' })).toBe('Selam');
    expect(calls[0]).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, body: { model: 'claude', system: 'S', messages: [{ role: 'user', content: [{ type: 'text', text: 'T' }] }] } });
  });

  it('says why there is no answer', async () => {
    const assistant = service();
    await assistant.save({ enabled: true, provider: 'openai', baseUrl: '', model: 'm' });
    expect(await codeOf(assistant.ask({ system: '', text: 'x' }))).toBe('key');
    expect(calls).toEqual([]);
    await assistant.save({ enabled: true, provider: 'openai', baseUrl: '', model: '', key: KEY });
    expect(await codeOf(assistant.ask({ system: '', text: 'x' }))).toBe('incomplete');
    await assistant.save({ enabled: true, provider: 'openai', baseUrl: '', model: 'm' });
    const cases: [typeof reply, string][] = [
      [{ status: 401, body: { error: { message: 'bad key' } } }, 'key'],
      [{ status: 429, body: {} }, 'busy'],
      [{ status: 404, body: { error: { message: 'no such model' } } }, 'refused'],
      [{ status: 200, body: 'not json' }, 'refused'],
      [{ status: 200, body: { choices: [{ message: { content: ' ' } }] } }, 'empty'],
      [new TypeError('fetch failed'), 'unreachable'],
    ];
    for (const [answer, code] of cases) {
      reply = answer;
      expect(await codeOf(assistant.ask({ system: '', text: 'x' })), code).toBe(code);
    }
    expect(await codeOf(assistant.ask({ system: '', text: 'x', image: { type: 'image/svg+xml', data: 'QUJD' } }))).toBe('refused');
    expect(await codeOf(assistant.save({ enabled: true, provider: 'other', baseUrl: 'http://example.com', model: 'm' }))).toBe('address');
  });
});

describe('the code explainer', () => {
  const context = (language: 'tr' | 'en'): ExplainContext => ({ language, partsAt: (pin) => ({ '9': 'D1 LED', A0: 'R1 Potansiyometre' })[pin] ?? '' });
  const lineOf = (source: string, line: number, level: Level = 'normal', language: 'tr' | 'en' = 'tr'): string => explainLines(source, line, line, level, context(language))[0]?.text ?? '';
  const SKETCH = `// Lamba
const int LED = 9;
#define POT A0
void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  int value = analogRead(POT);
  if (value > 512) {
    digitalWrite(LED, HIGH);
  } else {
    digitalWrite(LED, LOW);
  }
  for (int i = 0; i < 3; i++) {
    delay(1500);
  }
  Serial.println(value);
}`;

  it('names pins by the parts that are wired to them, also through constants', () => {
    expect(lineOf(SKETCH, 5)).toMatch(/9 numaralı bacak \(D1 LED\) çıkış olur/);
    expect(lineOf(SKETCH, 11, 'simple')).toMatch(/D1 LED\) açılır/);
    expect(lineOf(SKETCH, 9)).toMatch(/R1 Potansiyometre/);
    expect(lineOf(SKETCH, 13, 'simple', 'en')).toMatch(/pin 9 \(D1 LED\) is switched off/i);
  });

  it('reads conditions, loops and times', () => {
    expect(lineOf(SKETCH, 10, 'simple')).toMatch(/value, 512 değerinden büyükse/);
    expect(lineOf(SKETCH, 15, 'simple')).toMatch(/3 kez/);
    expect(lineOf(SKETCH, 16, 'simple')).toMatch(/1,5 saniye/);
    expect(lineOf(SKETCH, 16, 'simple', 'en')).toMatch(/1.5 seconds/);
  });

  it('says more at a deeper level, and something about every line with code', () => {
    const lengths = (['simple', 'normal', 'deep'] as const).map((level) => explainLines(SKETCH, 1, 99, level, context('tr')).reduce((sum, entry) => sum + entry.text.length, 0));
    expect(lengths[2]).toBeGreaterThan(lengths[1] as number);
    expect(lengths[1]).toBeGreaterThan(lengths[0] as number);
    const lines = explainLines(SKETCH, 1, 99, 'normal', context('en')).map((entry) => entry.line);
    expect(lines).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 15, 16, 18]));
    for (const { text } of explainLines(SKETCH, 1, 99, 'deep', context('en'))) expect(text).not.toMatch(/undefined|\{[ab]\}|NaN/);
  });

  it('sums up what a program reads and drives', () => {
    expect(overview(SKETCH, context('tr'))).toMatch(/Okuduğu: .*Potansiyometre.*Çalıştırdığı: .*LED/);
  });

  it('knows MicroPython', () => {
    const source = `from machine import Pin, PWM
import time
led = Pin(9, Pin.OUT)
while True:
    led.value(1)
    time.sleep(0.5)
    led.toggle()
    print("tamam")
`;
    expect(overview(source, context('tr'))).toMatch(/MicroPython/);
    expect(lineOf(source, 3)).toMatch(/D1 LED/);
    expect(lineOf(source, 6, 'simple')).toMatch(/0[,.]5|500/);
    for (const { text } of explainLines(source, 1, 99, 'deep', context('tr'))) expect(text).not.toMatch(/undefined|NaN/);
  });
});
