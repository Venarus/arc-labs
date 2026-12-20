/**
 * SPICE arka uç katmanı.
 *
 *  - `runSpiceNetlist`: içe aktarılan netlisti YERLEŞİK motorla çalıştırır
 *    (harici bağımlılık yok; varsayılan yol).
 *  - `SpiceBackend`: harici bir SPICE çekirdeği için belgelenmiş arayüz.
 *  - `createNgspiceBackend`: isteğe bağlı `eecircuit-engine` paketi (ngspice'in
 *    WebAssembly derlemesi) kuruluysa onu bu arayüzle sarar. Paket çalışma
 *    zamanı bağımlılığı DEĞİLDİR; yalnızca referans karşılaştırma testlerinde
 *    kullanılır. Kurulu değilse null döner (SPICE_BACKEND_UNAVAILABLE).
 *
 * Harici arka uca yalnızca bu modülün ürettiği veya ayrıştırıcıdan geçmiş
 * netlistler verilmelidir; `.control` blokları ayrıştırıcıda reddedilir.
 */

import { SimulationEngine } from '../engine/engine.ts';
import type { SimulationEngineOptions } from '../engine/engine.ts';
import type { SimulationResult } from '../shared/types.ts';
import { importSpiceNetlist } from './importer.ts';
import type { SpiceImportOptions, SpiceImportResult } from './importer.ts';

export interface SpiceVector {
  /** Küçük harfli SPICE vektör adı: "v(out)", "i(v1)", "time", "frequency". */
  name: string;
  real: Float64Array;
  /** Yalnızca AC analizinde. */
  imag?: Float64Array;
}

export interface SpiceBackendResult {
  ok: boolean;
  vectors: Map<string, SpiceVector>;
  /** Arka ucun bildirdiği hata / uyarı metinleri. */
  messages: string[];
}

export interface SpiceBackend {
  readonly name: string;
  /** Tek analiz yönergesi içeren netlisti çalıştırır. */
  run(netlist: string): Promise<SpiceBackendResult>;
  dispose?(): void;
}

export interface SpiceRunResult {
  import: SpiceImportResult;
  /** Netlistteki her analiz için bir sonuç (içe aktarma başarısızsa boş). */
  results: SimulationResult[];
}

/** SPICE netlistini içe aktarır ve analizlerini yerleşik motorla çalıştırır. */
export async function runSpiceNetlist(text: string, options: SpiceImportOptions & { engine?: SimulationEngineOptions } = {}): Promise<SpiceRunResult> {
  const imported = importSpiceNetlist(text, options);
  if (!imported.ok || imported.project === null) return { import: imported, results: [] };
  const engine = new SimulationEngine(options.engine ?? {});
  try {
    engine.loadProject(imported.project);
    const results: SimulationResult[] = [];
    for (const request of imported.requests) results.push(await engine.run(request));
    return { import: imported, results };
  } finally {
    engine.dispose();
  }
}

interface EecircuitSimulation {
  start(): Promise<void>;
  setNetList(text: string): void;
  runSim(): Promise<unknown>;
  getError?(): string[];
}

/**
 * ngspice (WebAssembly) arka ucu. `eecircuit-engine` paketi çözümlenemezse null döner.
 * Paket adı değişken üzerinden verilir: paketleyiciler onu uygulama paketine dahil etmez.
 */
export async function createNgspiceBackend(): Promise<SpiceBackend | null> {
  const specifier = 'eecircuit-engine';
  let simulation: EecircuitSimulation;
  try {
    const module = (await import(/* @vite-ignore */ specifier)) as { Simulation: new () => EecircuitSimulation };
    simulation = new module.Simulation();
    await simulation.start();
  } catch {
    return null;
  }
  return {
    name: 'ngspice (eecircuit-engine, WebAssembly)',
    async run(netlist: string): Promise<SpiceBackendResult> {
      const vectors = new Map<string, SpiceVector>();
      const messages: string[] = [];
      try {
        simulation.setNetList(netlist);
        const output = (await simulation.runSim()) as { data?: { name: string; values: unknown[] }[] } | null;
        for (const entry of output?.data ?? []) {
          const count = entry.values.length;
          const real = new Float64Array(count);
          let imag: Float64Array | undefined;
          for (let i = 0; i < count; i++) {
            const value = entry.values[i];
            if (typeof value === 'number') real[i] = value;
            else if (typeof value === 'object' && value !== null) {
              const complex = value as { real?: number; img?: number; imag?: number };
              real[i] = complex.real ?? Number.NaN;
              imag ??= new Float64Array(count);
              imag[i] = complex.img ?? complex.imag ?? 0;
            }
          }
          const vector: SpiceVector = { name: entry.name.toLowerCase(), real };
          if (imag !== undefined) vector.imag = imag;
          vectors.set(vector.name, vector);
        }
        for (const message of simulation.getError?.() ?? []) messages.push(message);
      } catch (error) {
        messages.push(error instanceof Error ? error.message : String(error));
        return { ok: false, vectors, messages };
      }
      return { ok: vectors.size > 0, vectors, messages };
    },
  };
}
