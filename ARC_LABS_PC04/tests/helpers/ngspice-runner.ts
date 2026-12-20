/**
 * ngspice referans çalıştırıcısı (ayrı Node süreci).
 *
 * eecircuit-engine (ngspice WebAssembly) test çalıştırıcısının alt süreçlerinde
 * standart giriş beklerken takıldığı için karşılaştırma netlistleri bu betikle,
 * bağımsız bir süreçte çalıştırılır:
 *
 *   node tests/helpers/ngspice-runner.ts <girdi.json> <çıktı.json>
 *
 * girdi: { [ad]: netlist metni }
 * çıktı: { available, results: { [ad]: { ok, messages, vectors: { [vektör]: { real, imag? } } } } }
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createNgspiceBackend } from '../../src/spice/backend.ts';
import type { SpiceBackendResult } from '../../src/spice/backend.ts';

const [inputPath, outputPath] = process.argv.slice(2);
if (inputPath === undefined || outputPath === undefined) {
  console.error('kullanım: node ngspice-runner.ts <girdi.json> <çıktı.json>');
  process.exit(64);
}
const netlists = JSON.parse(readFileSync(inputPath, 'utf8')) as Record<string, string>;
const backend = await createNgspiceBackend();
const results: Record<string, { ok: boolean; messages: string[]; vectors: Record<string, { real: number[]; imag?: number[] }> }> = {};
if (backend !== null) {
  for (const [name, netlist] of Object.entries(netlists)) {
    // ngspice hata verdiğinde eecircuit-engine sözü hiç sonuçlanmayabilir: zaman aşımıyla korunur.
    const run = await Promise.race([
      backend.run(netlist),
      new Promise<SpiceBackendResult>((resolve) =>
        setTimeout(() => resolve({ ok: false, vectors: new Map(), messages: ['ngspice 30 s içinde sonuç döndürmedi (netlist hatası olabilir)'] }), 30_000),
      ),
    ]);
    const vectors: Record<string, { real: number[]; imag?: number[] }> = {};
    for (const [vectorName, vector] of run.vectors) {
      vectors[vectorName] = { real: Array.from(vector.real) };
      if (vector.imag !== undefined) (vectors[vectorName] as { imag?: number[] }).imag = Array.from(vector.imag);
    }
    results[name] = { ok: run.ok, messages: run.messages, vectors };
  }
}
writeFileSync(outputPath, JSON.stringify({ available: backend !== null, backend: backend?.name ?? null, results }), 'utf8');
process.exit(0);
