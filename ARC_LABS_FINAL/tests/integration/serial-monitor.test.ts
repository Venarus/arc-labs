/**
 * The serial monitor of the simulation workspace with the simulation service the application
 * runs: an Arduino Uno R3 with the example program "serial-echo" in a live simulation. What the
 * board writes reaches the log of the run; what the user sends reaches the board, which answers;
 * a change of the circuit restarts the run and the log says so.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SimulationAnalysis } from '@notreda/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeSerialInput, serialLines, type SerialLog } from '../../apps/desktop/src/integration/simulation/serialLog';
import { SimulationService } from '../../apps/desktop/src/integration/simulation/service';
import { readSimulationSettings, SIMULATION_EXTENSION_KEY } from '../../apps/desktop/src/integration/simulation/settings';
import { Lab } from '../support/lab';
import { workspaceRoot } from '../support/library';
import { contextFor, loopbackTransport, start } from '../support/serviceHarness';

const LIVE: SimulationAnalysis = { type: 'interactive', timeStep: 1e-4, realTimeFactor: 1 };
/** The first line the program writes (its source: examples/firmware/serial-echo.asm). */
const GREETING = 'Yankı hazır. Yazılan geri gelir (a-z -> A-Z).';
/** UTF-8 bytes of the greeting and its CR LF. */
const GREETING_BYTES = new TextEncoder().encode(GREETING).length + 2;

async function echoBench(): Promise<Lab> {
  const lab = await Lab.create('Seri yankı');
  lab.add('board-arduino-uno-r3');
  lab.add('resistor-axial', { parameters: { resistance: 1000 } });
  lab.wire('A1.d13', 'R1.1');
  lab.wire('R1.2', 'A1.gnd');
  const settings = readSimulationSettings(lab.project);
  const hex = readFileSync(path.join(workspaceRoot, 'examples', 'firmware', 'serial-echo.hex'), 'utf8');
  // The run takes its parameters from the project, as in the application: 60 ms of transient
  // analysis are enough for the greeting (50 bytes at 9615 bit/s ≈ 52 ms).
  lab.session.dispatch({
    type: 'extensions/set',
    key: SIMULATION_EXTENSION_KEY,
    value: {
      ...settings,
      analysis: { ...settings.analysis, transient: { ...settings.analysis.transient, stopTime: 0.06, timeStep: 1e-4 } },
      firmware: { [lab.component('A1').id]: { name: 'serial-echo.hex', hex } },
    },
  });
  return lab;
}

function waitFor(service: SimulationService, condition: () => boolean, what: () => string, timeoutMs = 20_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`Timed out: ${what()}`));
    }, timeoutMs);
    const check = (): void => {
      if (!condition()) return;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = service.store.subscribe(check);
    check();
  });
}

const textOf = (log: SerialLog | undefined): string[] => (log ? serialLines(log.entries).map((line) => `${line.kind}:${line.text}`) : []);

describe('serial monitor with the simulation service', () => {
  const services: SimulationService[] = [];
  afterEach(() => {
    for (const service of services.splice(0)) service.dispose();
  });

  it('receives what the board writes, sends text to it and shows its answer', async () => {
    const lab = await echoBench();
    const board = lab.component('A1').id;
    const service = new SimulationService(contextFor(lab), loopbackTransport(1).workers);
    services.push(service);
    const log = (): SerialLog | undefined => service.store.getState().serial[board];

    // Nothing can be sent before a live run exists.
    expect(service.sendSerial(board, 'x')).toBe(false);

    const run = start(service, lab, LIVE);
    expect(GREETING_BYTES).toBe(50);
    await waitFor(service, () => (log()?.received ?? 0) >= GREETING_BYTES, () => `received ${log()?.received}: ${JSON.stringify(textOf(log()))}`);
    expect(textOf(log())).toEqual([`rx:${GREETING}`]);
    expect(log()?.port?.receiver).toBe(true);
    expect(log()?.port?.format).toBe('8N1');
    expect(log()?.port?.baud).toBeCloseTo(16e6 / (16 * 104), 6);

    // A line in UTF-8 with a line feed: ASCII letters come back as capitals, "ş" unchanged.
    const bytes = encodeSerialInput('merhaba ş', 'lf');
    expect(service.sendSerial(board, bytes)).toBe(true);
    const before = log()?.received ?? 0;
    await waitFor(service, () => (log()?.received ?? 0) >= before + bytes.length, () => `received ${log()?.received}: ${JSON.stringify(textOf(log()))}`);
    expect(textOf(log()).slice(1)).toEqual(['tx:merhaba ş', 'rx:MERHABA ş']);
    expect(log()?.sent).toBe(bytes.length);
    expect(log()?.lost).toBe(0);

    // A board that is not part of the run cannot be sent to.
    expect(service.sendSerial('not-a-component', 'x')).toBe(false);

    // Clearing empties the view; the board's earlier output does not come back.
    service.clearSerial(board);
    expect(log()?.entries).toEqual([]);
    expect(service.sendSerial(board, 'k')).toBe(true);
    await waitFor(service, () => textOf(log()).includes('rx:K'), () => JSON.stringify(textOf(log())));
    expect(textOf(log())).toEqual(['tx:k', 'rx:K']);

    // A change of the circuit restarts the live run: the log marks it and the greeting comes again.
    lab.setParameter('R1', 'resistance', 2200);
    lab.wire('A1.d12', 'R1.1');
    await waitFor(service, () => textOf(log()).filter((line) => line.startsWith('rx:Yankı')).length === 1 && textOf(log()).includes('note:restart'), () => JSON.stringify(textOf(log())));

    run.session.stop();
    await run.waitForState('stopped');
    // The log stays for reading after the run.
    expect(service.store.getState().serial[board]?.entries.length).toBeGreaterThan(0);
    expect(service.sendSerial(board, 'x')).toBe(false);
    expect(run.errors).toEqual([]);
  }, 60_000);

  it('a bounded run (transient) shows what the board wrote until its end', async () => {
    const lab = await echoBench();
    const board = lab.component('A1').id;
    const service = new SimulationService(contextFor(lab), loopbackTransport(1).workers);
    services.push(service);
    const run = start(service, lab, { type: 'transient', stopTime: 0.06, timeStep: 1e-4 });
    await run.waitForState('completed', 60_000);
    const log = service.store.getState().serial[board];
    expect(textOf(log)).toEqual([`rx:${GREETING}`]);
    expect(log?.received).toBe(GREETING_BYTES);
    // A new run starts with an empty log.
    const second = start(service, lab, { type: 'dc-operating-point' });
    expect(service.store.getState().serial).toEqual({});
    await second.waitForState('completed', 60_000);
  }, 120_000);
});
