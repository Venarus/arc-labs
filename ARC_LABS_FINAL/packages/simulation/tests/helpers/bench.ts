/**
 * Kısa devre yazımı: her parça tek satırdır ve bacakları doğrudan ağ adlarına bağlanır.
 *
 *   const circuit = bench({
 *     V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
 *     R1: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 1000 }],
 *     U1: ['tl431', { ref: 'out', cathode: 'out', anode: '0' }],
 *   });
 *   circuit.dc().v('out');
 *
 * `0` adlı ağ topraktır (sonuçlarda da `0` diye okunur).
 */

import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import type { ParameterMap, Project, TransientAnalysisSpec } from '../../src/shared/types.ts';
import { solveDc, solveTransient } from './harness.ts';
import type { AnalysisOptions, DcSolution, SolveOptions, TransientSolution } from './harness.ts';

export type BenchPart = [
  definitionId: string,
  pins: Record<string, string>,
  parameters?: ParameterMap,
  state?: ParameterMap,
];

/** `tran()` sonucu: `at`, `wave`, `time` ve çıktı. */
export type BenchRun = TransientSolution;

export interface Bench {
  readonly project: Project;
  dc(options?: SolveOptions): DcSolution;
  tran(
    stopTime: number,
    spec?: Partial<Omit<TransientAnalysisSpec, 'type' | 'stopTime'>>,
    options?: AnalysisOptions,
  ): TransientSolution;
}

export function bench(parts: Record<string, BenchPart>): Bench {
  const builder = new ProjectBuilder('bench');
  const nets = new Map<string, string[]>();
  for (const [id, [definitionId, pins, parameters, state]] of Object.entries(parts)) {
    builder.add(id, definitionId, parameters ?? {}, state ?? {});
    for (const [pin, net] of Object.entries(pins)) {
      const members = nets.get(net) ?? [];
      members.push(`${id}.${pin}`);
      nets.set(net, members);
    }
  }
  for (const [net, pins] of nets) {
    if (net === '0') builder.ground(pins, 'GND', '0');
    else builder.connect(net, pins);
  }
  const project = builder.build();
  return {
    project,
    dc: (options) => solveDc(project, options),
    tran: (stopTime, spec = {}, options) => solveTransient(project, { ...spec, stopTime }, options),
  };
}
