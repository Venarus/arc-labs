/**
 * Karma sinyal katmanı girişi.
 *
 * Desteklenen ve otomatik testlerle doğrulanan kapsam (tests/mixed/mixed.test.ts):
 *  - sayısal çıkış → analog (seviye, çıkış direnci, sonlu geçiş süresi, üç durum),
 *  - analog → sayısal giriş (besleme oranlı eşikler, histerezis, geçiş anı konumlama),
 *  - saat / olay eşzamanlaması (analog adım sayısal olay zamanını aşmaz),
 *  - besleme gerilimi izleme (beslenmeyen tümdevre çıkışları yüksek empedans).
 * Sınırlamalar: MIXED sınırlamaları için NUMERICAL_METHODS.md ve COMPONENT_COMPATIBILITY.md.
 */

import { compileProject } from '../netlist/builder.ts';
import type { CompileOptions, CompiledCircuit } from '../netlist/builder.ts';
import type { Project } from '../shared/types.ts';
import { MixedSignalLayer } from './layer.ts';

export { MixedSignalLayer } from './layer.ts';
export type { MixedSignalOptions } from './layer.ts';
export { AnalogSenseBridge, DigitalAnchor, DigitalInputBridge, DigitalOutputBridge, PowerDomain } from './bridges.ts';

export interface MixedCompilation {
  compiled: CompiledCircuit;
  /** Sayısal bileşen yoksa `layer.componentCount` sıfırdır ve katman etkisizdir. */
  layer: MixedSignalLayer;
}

/**
 * Projeyi analog devreye derler; sayısal modelli bileşenler karma sinyal
 * katmanı üzerinden köprülenir.
 */
export function compileMixedProject(project: Project, options: Omit<CompileOptions, 'mixedFactory'>): MixedCompilation {
  const layer = new MixedSignalLayer({ limits: options.limits, diagnostics: options.diagnostics });
  const compiled = compileProject(project, { ...options, mixedFactory: (circuit) => layer.bind(circuit) });
  return { compiled, layer };
}
