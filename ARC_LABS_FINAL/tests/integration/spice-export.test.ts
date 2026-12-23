/**
 * The circuit of the project written as a SPICE3 netlist (File > Export). The text comes from
 * the generator of the simulation engine; the tests read it back with the engine's own SPICE
 * importer and compare the solution of the netlist with the solution of the project.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSpiceNetlist } from '@notreda/simulation';
import { describe, expect, it } from 'vitest';
import { planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { defaultSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { writeSpiceNetlist } from '../../apps/desktop/src/integration/simulation/spiceExport';
import { buildReferenceCircuit } from '../support/circuits';
import { Lab, simulate } from '../support/lab';
import { UNMODELLED_PART, workspaceRoot } from '../support/library';

const OPTIONS = { title: 'Referans Devre', appVersion: '0.0.0-test' };

/** Voltage of a node in a result of the engine. */
function nodeVoltage(result: { nodeVoltages?: Record<string, number> }, node: string): number {
  if (node === '0') return 0;
  const value = result.nodeVoltages?.[node];
  if (value === undefined) throw new Error(`The netlist has no node "${node}" (${Object.keys(result.nodeVoltages ?? {}).join(', ')})`);
  return value;
}

describe('SPICE netlist of the project', () => {
  it('names elements and nodes by the references and nets of the project, in plain ASCII', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    const plan = planRun(lab.request({ type: 'dc-operating-point' }), defaultSimulationSettings());
    const netlist = writeSpiceNetlist(plan, OPTIONS);

    expect(netlist.complete).toBe(true);
    expect(netlist.notes).toEqual([]);
    expect(/^[\n\x20-\x7e]*$/.test(netlist.text)).toBe(true);
    const lines = netlist.text.split('\n');
    expect(lines[0]).toBe('* Referans Devre - Arc Labs 0.0.0-test');
    // The battery with its internal resistance, the closed contact, the resistor, the LED with its model.
    expect(lines.some((line) => /^vBT1 \S+ \S+ DC 9$/i.test(line))).toBe(true);
    expect(lines.some((line) => /^rBT1_rs \S+ \S+ 1\.7$/i.test(line))).toBe(true);
    expect(lines.some((line) => /^rSW1 \S+ \S+ 0\.1$/i.test(line))).toBe(true);
    expect(lines.some((line) => /^rR1 \S+ \S+ 330$/i.test(line))).toBe(true);
    expect(lines.some((line) => /^dD1 \S+ \S+ d_d1$/i.test(line))).toBe(true);
    expect(lines.some((line) => /^\.model d_d1 D\(is=\S+ n=2 /i.test(line))).toBe(true);
    expect(lines).toContain('.op');
    expect(lines.at(-2)).toBe('.end');
    // The breadboard is a conductor of the bench: it is in no line of the netlist.
    expect(netlist.text).not.toMatch(/BB1/i);
    // Every net of the project is a node; the negative terminal of the battery is the reference.
    expect([...netlist.nodeNames.keys()].sort()).toEqual(lab.project.nets.map((net) => net.id).sort());
    expect(netlist.nodeNames.get(lab.netOf('BT1.neg')?.id ?? '')).toBe('0');
    expect(netlist.componentNames.get(lab.component('R1').id)).toBe('R1');
  });

  it('describes the same circuit: read back by the SPICE importer it has the solution of the project', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    const direct = await simulate(lab);
    const netlist = writeSpiceNetlist(planRun(lab.request({ type: 'dc-operating-point' }), defaultSimulationSettings()), OPTIONS);

    const reread = await runSpiceNetlist(netlist.text);
    expect(reread.import.ok, reread.import.diagnostics.map((entry) => entry.message).join(' | ')).toBe(true);
    expect(reread.results).toHaveLength(1);
    const solved = reread.results[0];
    expect(solved?.status).toBe('completed');
    for (const net of lab.project.nets) {
      const node = netlist.nodeNames.get(net.id) ?? '';
      const fromProject = direct.result.netVoltages.find((entry) => entry.netId === net.id)?.values[0] ?? Number.NaN;
      expect(nodeVoltage(solved as never, node), `${net.name} (node ${node})`).toBeCloseTo(fromProject, 9);
    }
  });

  it('writes the analysis chosen in the project and says what SPICE cannot express', async () => {
    const lab = await Lab.create('RC ve bilinmeyen parça', { unmodelled: true });
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 1e-4 } });
    lab.add(UNMODELLED_PART);
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', 'C1.pos');
    lab.wire('C1.neg', 'BT1.neg');
    const settings = defaultSimulationSettings();
    settings.analysis.transient = { stopTime: 5, timeStep: 0.01, start: 'zero-state' };

    const transient = writeSpiceNetlist(planRun(lab.request({ type: 'transient', stopTime: 5, timeStep: 0.01 }), settings), { title: 'RC Şarj Devresi', appVersion: '0.9.0' });
    // The title is written without Turkish marks; the transient starts from the discharged state.
    expect(transient.text.split('\n')[0]).toBe('* RC Sarj Devresi - Arc Labs 0.9.0');
    expect(transient.text).toMatch(/^\.tran 0\.01 5 0 \S+ uic$/m);
    expect(transient.text).toMatch(/^cC1 \S+ \S+ 0\.0001( ic=0)?$/im);
    // The part without a simulation model is named, in the result and in the file.
    expect(transient.complete).toBe(false);
    expect(transient.notes.some((note) => note.startsWith('U1: simülasyon modeli yok'))).toBe(true);
    expect(transient.text).toMatch(/^\* Not: U1: simulasyon modeli yok/m);

    // DC sweep of the battery; a live run has no SPICE equivalent and becomes an operating point.
    settings.analysis.dcSweep = { sourceComponentId: lab.component('BT1').id, start: 0, stop: 9, step: 1 };
    const sweep = writeSpiceNetlist(planRun(lab.request({ type: 'dc-operating-point' }), settings, 'dc-sweep'), OPTIONS);
    expect(sweep.text).toMatch(/^\.dc vBT1 0 9 1$/im);
    const live = writeSpiceNetlist(planRun(lab.request({ type: 'interactive', timeStep: 1e-4 }), settings), OPTIONS);
    expect(live.text).toMatch(/^\.op$/m);
    expect(live.notes.some((note) => note.startsWith('Canlı analizin SPICE karşılığı yoktur'))).toBe(true);
  });

  it('names a board or a chip once, not every element it is made of', async () => {
    const lab = await Lab.create('Kart ve sensör');
    lab.add('board-arduino-uno-r3', { reference: 'A1' });
    lab.add('sensor-dht22', { reference: 'U1' });
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.wire('A1.5v', 'U1.vdd');
    lab.wire('A1.gnd', 'U1.gnd');
    lab.wire('A1.d2', 'U1.data');
    lab.wire('A1.5v', 'R1.1');
    lab.wire('R1.2', 'A1.d2');
    const netlist = writeSpiceNetlist(planRun(lab.request({ type: 'dc-operating-point' }), defaultSimulationSettings()), OPTIONS);

    expect(netlist.complete).toBe(false);
    expect(netlist.notes).toEqual([
      'A1, U1: kart, çip ve sayısal parçaların SPICE karşılığı yoktur; netliste yalnızca bacaklarındaki direnç ve kaynaklar yazıldı.',
    ]);
    // What SPICE can express is in the file: the pull-up resistor between the supply and the data line.
    expect(netlist.text).toMatch(/^rR1 \S+ \S+ 10000$/im);
  });

  it('is accepted by ngspice, which computes the voltages of the project from it', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    const direct = await simulate(lab);
    const netlist = writeSpiceNetlist(planRun(lab.request({ type: 'dc-operating-point' }), defaultSimulationSettings()), OPTIONS);

    // ngspice 45 (the WebAssembly build of the simulation package's reference tests; a development
    // dependency that is not part of the product) in a process of its own, with tight tolerances.
    const tight = netlist.text.replace(/\.end\s*$/, '.options reltol=1e-9 vntol=1e-11 abstol=1e-15 gmin=1e-12\n.end\n');
    const directory = mkdtempSync(path.join(os.tmpdir(), 'notreda-ngspice-'));
    let outcome: { available: boolean; results: Record<string, { ok: boolean; messages: string[]; vectors: Record<string, { real: number[] }> }> };
    try {
      writeFileSync(path.join(directory, 'in.json'), JSON.stringify({ circuit: tight }), 'utf8');
      const simulationPackage = path.join(workspaceRoot, 'packages', 'simulation');
      const run = spawnSync(process.execPath, [path.join(simulationPackage, 'tests', 'helpers', 'ngspice-runner.ts'), path.join(directory, 'in.json'), path.join(directory, 'out.json')], {
        cwd: simulationPackage,
        timeout: 120_000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, NODE_OPTIONS: '' },
      });
      expect(run.status, `${run.stderr}${run.stdout}`).toBe(0);
      outcome = JSON.parse(readFileSync(path.join(directory, 'out.json'), 'utf8')) as typeof outcome;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    // Without the reference simulator nothing was compared: that is a failure, not a pass.
    expect(outcome.available, 'ngspice (eecircuit-engine) is installed with the workspace').toBe(true);
    const solved = outcome.results.circuit;
    expect(solved?.ok, `${(solved?.messages ?? []).join(' | ')}\n${tight}`).toBe(true);

    let compared = 0;
    for (const net of lab.project.nets) {
      const node = netlist.nodeNames.get(net.id) ?? '';
      if (node === '0') continue;
      const fromProject = direct.result.netVoltages.find((entry) => entry.netId === net.id)?.values[0] ?? Number.NaN;
      const fromNgspice = solved?.vectors[`v(${node.toLowerCase()})`]?.real[0];
      expect(fromNgspice, `ngspice reports v(${node}): ${Object.keys(solved?.vectors ?? {}).join(', ')}`).toBeDefined();
      expect(Math.abs((fromNgspice as number) - fromProject) / Math.abs(fromProject), `${net.name}: ngspice ${fromNgspice} V, project ${fromProject} V`).toBeLessThan(1e-6);
      compared += 1;
    }
    expect(compared).toBe(3);
  }, 150_000);
});
