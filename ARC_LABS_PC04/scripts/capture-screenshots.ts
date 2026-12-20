/**
 * Sınama uygulamasının uçtan uca (gerçek tarayıcı) denetimi ve GERÇEK ekran görüntüleri.
 *
 * Yerel önizleme sunucusunu (vite preview, yalnızca 127.0.0.1) başlatır, kurulu
 * Chrome/Edge tarayıcısını başsız kipte açar ve Chrome DevTools Protocol ile her
 * senaryoyu çalıştırır: örnek seçilir, simülasyon Web Worker içinde yürür, sonuç
 * beklenir, ekran görüntüsü alınır. Görüntüler uydurma değildir; bu betik
 * çalıştırılmadan oluşmaz.
 *
 * Kullanım: npm run build:preview && node scripts/capture-screenshots.ts
 * Ortam: CHROME_PATH (isteğe bağlı), NOTREDA_TMP (geçici tarayıcı profili klasörü).
 * Çıktı: docs/screenshots/*.png, reports/preview-e2e.json
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const DEBUG_PORT = 9333;

interface Scenario {
  name: string;
  query: string;
  /** Sonuç beklendikten sonra sayfada çalıştırılacak ek adımlar (JS ifadesi) ve bekleme koşulları. */
  steps?: { run: string; until: string }[];
}

const CLICK = (text: string): string => `Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`;
const HAS_RESULT = `document.querySelector('[data-testid="result-status"]') !== null`;
const METER_READY = `!document.querySelector('[data-testid="multimeter-display"]').textContent.includes('—')`;

const SCENARIOS: Scenario[] = [
  { name: 'onizleme-dc-led', query: '?ornek=led-resistor&otomatik=1', steps: [{ run: CLICK('Ölç'), until: METER_READY }] },
  { name: 'onizleme-rc-yukleme', query: '?ornek=rc-charging&otomatik=1', steps: [{ run: CLICK('Ölç'), until: METER_READY }] },
  { name: 'onizleme-rlc-bode', query: '?ornek=rlc-resonance&otomatik=1' },
  { name: 'onizleme-dc-tarama', query: '?ornek=transistor-switch&otomatik=1' },
  { name: 'onizleme-sayisal', query: '?ornek=digital-flip-flop&otomatik=1' },
  { name: 'onizleme-ne555', query: '?ornek=ne555-astable&otomatik=1' },
  { name: 'onizleme-arduino-uno', query: '?ornek=arduino-uno-led&otomatik=1' },
  {
    name: 'onizleme-spice-netlist',
    query: '',
    steps: [
      { run: CLICK('Netlist içe aktar'), until: `document.querySelector('[data-testid="circuit-title"]').textContent.length > 0` },
      { run: CLICK('Başlat'), until: HAS_RESULT },
    ],
  },
];

function findBrowser(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  for (const candidate of candidates) {
    if (candidate !== undefined && existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome/Edge bulunamadı. CHROME_PATH ortam değişkenini ayarlayın.');
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface CdpMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
}

/** En küçük Chrome DevTools Protocol istemcisi (Node yerleşik WebSocket). */
class Cdp {
  private readonly socket: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve(value: Record<string, unknown>): void; reject(error: Error): void }>();
  readonly errors: string[] = [];

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as CdpMessage;
      if (message.id !== undefined) {
        const entry = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (entry === undefined) return;
        if (message.error !== undefined) entry.reject(new Error(message.error.message));
        else entry.resolve(message.result ?? {});
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params?.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
        this.errors.push(details?.exception?.description ?? details?.text ?? 'bilinmeyen istisna');
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
        const args = (message.params.args as { value?: unknown; description?: string }[] | undefined) ?? [];
        this.errors.push(args.map((arg) => String(arg.value ?? arg.description ?? '')).join(' '));
      }
    });
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => resolve(new Cdp(socket)));
      socket.addEventListener('error', () => reject(new Error(`CDP bağlantısı kurulamadı: ${url}`)));
    });
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression: string): Promise<unknown> {
    const response = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    const result = response.result as { value?: unknown } | undefined;
    if (response.exceptionDetails !== undefined) throw new Error(`Sayfa ifadesi hata verdi: ${expression}`);
    return result?.value;
  }

  async waitFor(expression: string, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        if ((await this.evaluate(expression)) === true) return true;
      } catch {
        // Sayfa henüz hazır değil: yeniden dene.
      }
      await sleep(100);
    }
    return false;
  }

  close(): void {
    this.socket.close();
  }
}

async function main(): Promise<void> {
  if (!existsSync(join(ROOT, 'dist-preview', 'index.html'))) throw new Error('Önce "npm run build:preview" çalıştırılmalı (dist-preview yok).');
  mkdirSync(SHOTS, { recursive: true });
  const server = await preview({ root: ROOT, preview: { host: '127.0.0.1', port: 4173, strictPort: false } });
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address !== null ? address.port : 4173;
  const base = `http://127.0.0.1:${port}/`;
  const profile = join(process.env.NOTREDA_TMP ?? tmpdir(), 'notreda-preview-profile');
  const browserPath = findBrowser();
  const browser = spawn(
    browserPath,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' },
  );
  const report: Record<string, unknown>[] = [];
  let failed = 0;
  try {
    let version: { Browser?: string } | null = null;
    for (let attempt = 0; attempt < 100 && version === null; attempt++) {
      try {
        version = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()) as { Browser?: string };
      } catch {
        await sleep(200);
      }
    }
    if (version === null) throw new Error('Tarayıcı hata ayıklama bağlantı noktası açılmadı.');
    for (const scenario of SCENARIOS) {
      const target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?about:blank`, { method: 'PUT' })).json()) as { id: string; webSocketDebuggerUrl: string };
      const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
      const started = Date.now();
      try {
        await cdp.send('Runtime.enable');
        await cdp.send('Page.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
        await cdp.send('Page.navigate', { url: base + scenario.query });
        let ok = await cdp.waitFor(`document.querySelector('[data-testid="start"]') !== null`, 20_000);
        if (ok && scenario.query.includes('otomatik=1')) ok = await cdp.waitFor(HAS_RESULT, 60_000);
        for (const step of scenario.steps ?? []) {
          if (!ok) break;
          await cdp.evaluate(step.run);
          ok = await cdp.waitFor(step.until, 60_000);
        }
        await sleep(300);
        const facts = (await cdp.evaluate(`({
          title: document.querySelector('[data-testid="circuit-title"]')?.textContent ?? null,
          status: document.querySelector('[data-testid="result-status"]')?.textContent ?? null,
          multimeter: document.querySelector('[data-testid="multimeter-display"]')?.textContent ?? null,
          checksPassed: document.querySelectorAll('td.ok').length,
          checksFailed: document.querySelectorAll('td.bad').length,
          plots: document.querySelectorAll('figure.plot svg').length,
          performance: document.querySelector('[data-testid="performance"]')?.textContent ?? null,
          height: document.documentElement.scrollHeight,
        })`)) as { title: string | null; status: string | null; multimeter: string | null; checksPassed: number; checksFailed: number; plots: number; performance: string | null; height: number };
        const shot = await cdp.send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 1500, height: Math.min(6000, Math.max(600, facts.height)), scale: 1 },
        });
        const file = join(SHOTS, `${scenario.name}.png`);
        writeFileSync(file, Buffer.from(String(shot.data), 'base64'));
        const passed = ok && facts.status === 'Tamamlandı' && facts.checksFailed === 0 && cdp.errors.length === 0;
        if (!passed) failed += 1;
        report.push({
          scenario: scenario.name,
          url: scenario.query === '' ? '(varsayılan)' : scenario.query,
          passed,
          title: facts.title,
          status: facts.status,
          multimeter: facts.multimeter,
          checksPassed: facts.checksPassed,
          checksFailed: facts.checksFailed,
          plots: facts.plots,
          pageErrors: cdp.errors,
          screenshot: `docs/screenshots/${scenario.name}.png`,
          durationMs: Date.now() - started,
        });
        console.log(`${passed ? 'GEÇTİ' : 'KALDI'} ${scenario.name.padEnd(26)} durum=${facts.status ?? '—'} denetim=${facts.checksPassed}/${facts.checksPassed + facts.checksFailed} grafik=${facts.plots} multimetre=${facts.multimeter ?? '—'} ${cdp.errors.length > 0 ? `hatalar=${cdp.errors.join(' | ')}` : ''}`);
      } finally {
        cdp.close();
        await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/close/${target.id}`).catch(() => undefined);
      }
    }
    mkdirSync(join(ROOT, 'reports'), { recursive: true });
    writeFileSync(
      join(ROOT, 'reports', 'preview-e2e.json'),
      `${JSON.stringify({ generatedBy: 'scripts/capture-screenshots.ts', browser: version.Browser ?? 'bilinmiyor', scenarios: report, passed: report.length - failed, failed }, null, 2)}\n`,
      'utf8',
    );
    console.log(`${report.length - failed}/${report.length} senaryo geçti (${version.Browser ?? ''}).`);
  } finally {
    browser.kill();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    await sleep(500);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  if (failed > 0) process.exitCode = 1;
}

await main();
