/**
 * The live ("Canlı") simulation: a run without an end that follows real time, takes over
 * changes while it runs and reports the state of the circuit at every moment.
 *
 * The circuits are built with the real library and the core, planned with the application's own
 * run plan and executed by the real engine — in this thread instead of the worker, with the
 * same messages the worker exchanges (start, progress, state change, cancel).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SimulationResult } from '@notreda/shared';
import { toEngineDefinition } from '@notreda/engine3d/core';
import { createSimulationEngine, type SimulationProgress } from '@notreda/simulation';
import { LIVE_RUN_SECONDS } from '../../apps/desktop/src/integration/simulation/circuitTranslator';
import { toContractResult, toLiveResult } from '../../apps/desktop/src/integration/simulation/resultTranslator';
import { liveUpdateFor, planRun, type RunPlan } from '../../apps/desktop/src/integration/simulation/runPlan';
import { defaultSimulationSettings, type SimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { buildReferenceCircuit } from '../support/circuits';
import { Lab } from '../support/lab';
import { workspaceRoot } from '../support/library';

const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };

interface LiveRun {
  plan: RunPlan;
  /** States reported so far, newest last. */
  states: SimulationResult[];
  /** Resolves with the first reported state that satisfies the condition. */
  waitFor(condition: (state: SimulationResult) => boolean, timeoutMs?: number): Promise<SimulationResult>;
  /** Hands the changed values of the project to the running simulation, as the application does. */
  follow(): void;
  /** Stops the run and returns its final result in the form of the contract. */
  stop(): Promise<SimulationResult>;
}

/** Starts the live run of a lab circuit the way the simulation service of the application does. */
function startLive(lab: Lab, settings: SimulationSettings): LiveRun {
  let plan = planRun(lab.request({ type: 'interactive', timeStep: settings.analysis.interactive.timeStep }), settings);
  const engine = createSimulationEngine({ locale: 'tr' });
  const loaded = engine.loadProject(plan.circuit.project);
  if (!loaded.ok) throw new Error(loaded.diagnostics.map((diagnostic) => diagnostic.message).join(' | '));
  const handle = engine.start(plan.circuit.request);
  const startedAt = new Date().toISOString();
  const states: SimulationResult[] = [];
  const waiting: { condition: (state: SimulationResult) => boolean; resolve: (state: SimulationResult) => void }[] = [];
  handle.onProgress((progress: SimulationProgress) => {
    const live = toLiveResult(progress, plan.request, plan.circuit, startedAt);
    if (!live) return;
    states.push(live);
    for (const entry of [...waiting]) {
      if (!entry.condition(live)) continue;
      waiting.splice(waiting.indexOf(entry), 1);
      entry.resolve(live);
    }
  });
  let finished = false;
  const final = handle.result.then((native) => {
    finished = true;
    return toContractResult(native, plan.request, plan.circuit);
  });
  return {
    get plan() {
      return plan;
    },
    states,
    waitFor(condition, timeoutMs = 20_000) {
      return new Promise<SimulationResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          void final.then((result) =>
            reject(new Error(`No reported state satisfied the condition within ${timeoutMs} ms (${states.length} states, finished: ${finished}, diagnostics: ${result.diagnostics.map((entry) => entry.code).join(',')})`)),
          );
          if (!finished) reject(new Error(`No reported state satisfied the condition within ${timeoutMs} ms (${states.length} states, last t = ${states.at(-1)?.sweep?.values[0]})`));
        }, timeoutMs);
        waiting.push({
          condition,
          resolve: (state) => {
            clearTimeout(timer);
            resolve(state);
          },
        });
      });
    },
    follow() {
      const update = liveUpdateFor(plan.request.circuit.components, lab.project.components, plan.circuit);
      if (update.kind !== 'state') throw new Error('The change needs a new netlist');
      for (const entry of update.updates) handle.setComponentState(entry.componentId, entry.state);
      plan = planRun(lab.request(plan.request.analysis), settings);
    },
    async stop() {
      handle.cancel();
      const result = await final;
      engine.dispose();
      return result;
    },
  };
}

const timeOf = (state: SimulationResult): number => state.sweep?.values[0] ?? 0;

function currentInto(lab: Lab, state: SimulationResult, pin: string): number {
  const reference = lab.pin(pin);
  const entry = state.pinCurrents.find((candidate) => candidate.pin.componentId === reference.componentId && candidate.pin.pinId === reference.pinId);
  if (!entry) throw new Error(`The state has no current for ${pin}`);
  return entry.values[0] ?? Number.NaN;
}

function quantity(lab: Lab, state: SimulationResult, reference: string, name: string): number | string | boolean | undefined {
  const component = lab.component(reference);
  return state.componentStates?.find((entry) => entry.componentId === component.id)?.quantities[name];
}

/** An Arduino Uno beside a breadboard: D13 through 220 Ω and a red LED to ground. */
async function arduinoWithLed(name: string): Promise<Lab> {
  const lab = await Lab.create(name);
  lab.add('breadboard-half-400');
  lab.add('board-arduino-uno-r3');
  lab.add('resistor-axial', { parameters: { resistance: 220 } });
  lab.add('led-5mm');
  lab.wire('A1.d13', 'BB1.a4');
  lab.wire('A1.gnd', 'BB1.e9');
  lab.plug('R1.1', 'BB1.d4');
  lab.plug('R1.2', 'BB1.d8');
  lab.plug('D1.anode', 'BB1.b8');
  lab.plug('D1.cathode', 'BB1.b9');
  return lab;
}

const blinkProgram = (): { name: string; hex: string } => ({ name: 'blink-1hz.hex', hex: readFileSync(path.join(workspaceRoot, 'examples', 'firmware', 'blink-1hz.hex'), 'utf8') });

describe('live simulation', () => {
  it('runs with the default settings: the limits of batch runs do not end it', () => {
    const settings = defaultSimulationSettings();
    const request = planRun(
      {
        schemaVersion: '1.0.0',
        id: 'sim_live',
        projectId: 'prj_live',
        createdAt: new Date(0).toISOString(),
        analysis: { type: 'interactive', timeStep: settings.analysis.interactive.timeStep },
        circuit: { components: [], nets: [], definitions: [] },
      },
      settings,
    ).circuit.request;
    expect(request.analysis).toMatchObject({ type: 'transient', stopTime: LIVE_RUN_SECONDS, timeStep: 1e-4, storage: 'ring', realTimeFactor: 1 });
    const steps = LIVE_RUN_SECONDS / settings.analysis.interactive.timeStep;
    expect(request.limits?.maxTimeSteps).toBeGreaterThan(steps);
    // An Arduino at 16 MHz executes 5.76e10 cycles in the hour a live run covers.
    expect(request.limits?.maxMcuCycles).toBeGreaterThan(LIVE_RUN_SECONDS * 20e6);
    // ... and is woken 50 000 times per second of circuit time.
    expect(request.limits?.maxDigitalEvents).toBeGreaterThan(LIVE_RUN_SECONDS * 1e6);
  });

  it('follows a button that is pressed and released while the simulation runs', async () => {
    const lab = await buildReferenceCircuit('Canlı referans devre');
    const settings = defaultSimulationSettings();
    const run = startLive(lab, settings);
    try {
      // Button released: no current, the LED is dark.
      const open = await run.waitFor((state) => timeOf(state) > 0.05);
      expect(Math.abs(currentInto(lab, open, 'D1.anode'))).toBeLessThan(1e-6);
      expect(Number(quantity(lab, open, 'D1', 'brightness'))).toBeLessThan(1e-4);

      // Pressed in the project: the running simulation takes the value over without a restart.
      lab.setParameter('SW1', 'pressed', true);
      run.follow();
      const pressedAt = timeOf(run.states.at(-1) as SimulationResult);
      const closed = await run.waitFor((state) => timeOf(state) > pressedAt + 0.05 && quantity(lab, state, 'SW1', 'closed') === true);
      const expected = diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED);
      expect(relativeError(currentInto(lab, closed, 'D1.anode'), expected)).toBeLessThan(1e-3);
      expect(Number(quantity(lab, closed, 'D1', 'brightness'))).toBeCloseTo(Math.min(1, expected / 0.02), 3);

      lab.setParameter('SW1', 'pressed', false);
      run.follow();
      const releasedAt = timeOf(run.states.at(-1) as SimulationResult);
      const reopened = await run.waitFor((state) => timeOf(state) > releasedAt + 0.05 && quantity(lab, state, 'SW1', 'closed') === false);
      expect(Math.abs(currentInto(lab, reopened, 'D1.anode'))).toBeLessThan(1e-6);

      // Simulated time follows real time (factor 1): never ahead of the clock.
      const last = run.states.at(-1) as SimulationResult;
      const wallSeconds = (Date.parse(last.finishedAt) - Date.parse(last.startedAt)) / 1000;
      expect(timeOf(last)).toBeLessThanOrEqual(wallSeconds + 0.1);
    } finally {
      const final = await run.stop();
      // Stopped by the user: cancelled, and nothing about a limit.
      expect(final.status).toBe('cancelled');
      expect(final.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('LIMIT_EXCEEDED');
    }
  }, 60_000);

  it('runs the Arduino example program: the LED on D13 changes every half second of circuit time', async () => {
    const lab = await arduinoWithLed('Canlı Arduino');

    const settings = defaultSimulationSettings();
    settings.firmware[lab.component('A1').id] = blinkProgram();
    // In step with real time, as the application runs it: the engine reports a state every 100 ms,
    // which is then every 0.1 s of circuit time. Run as fast as the computer allows, a fast computer
    // covers a quarter of a second between two reports and too few states fall into a half period.
    settings.analysis.interactive.realTimeFactor = 1;
    const run = startLive(lab, settings);
    const started = Date.now();
    try {
      await run.waitFor((state) => timeOf(state) >= 1.6, 120_000);
    } finally {
      const final = await run.stop();
      expect(final.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    }
    const wallSeconds = (Date.now() - started) / 1000;
    const reached = timeOf(run.states.at(-1) as SimulationResult);
    // In step with real time: never ahead of the clock, and not far behind it on this computer.
    console.info(`live Arduino: ${reached.toFixed(2)} s of circuit time in ${wallSeconds.toFixed(2)} s (${(reached / wallSeconds).toFixed(2)}x real time), ${run.states.length} reported states`);
    expect(reached).toBeLessThanOrEqual(wallSeconds + 0.1);

    // The program sets D13 HIGH at the start and toggles it every 7 995 170 cycles (0.4997 s).
    const half = 7_995_170 / 16_000_000;
    const margin = 0.02;
    const windows = [
      { from: margin, to: half - margin, lit: true },
      { from: half + margin, to: 2 * half - margin, lit: false },
      { from: 2 * half + margin, to: 3 * half - margin, lit: true },
    ];
    for (const window of windows) {
      const inside = run.states.filter((state) => timeOf(state) > window.from && timeOf(state) < window.to);
      expect(inside.length, `states between ${window.from.toFixed(2)} s and ${window.to.toFixed(2)} s`).toBeGreaterThanOrEqual(2);
      for (const state of inside) {
        const brightness = Number(quantity(lab, state, 'D1', 'brightness'));
        expect(brightness > 0.5, `t = ${timeOf(state).toFixed(4)} s, brightness ${brightness}`).toBe(window.lit);
      }
    }
  }, 180_000);

  it('measures how fast this computer can run the Arduino example (recorded for the performance report)', async () => {
    const lab = await arduinoWithLed('Canlı Arduino: en yüksek hız');
    const settings = defaultSimulationSettings();
    settings.firmware[lab.component('A1').id] = blinkProgram();
    // As fast as the computer allows: the speed factor is far above what the engine reaches.
    settings.analysis.interactive.realTimeFactor = 1000;
    const run = startLive(lab, settings);
    const started = Date.now();
    let reached = 0;
    try {
      reached = timeOf(await run.waitFor((state) => timeOf(state) >= 2, 120_000));
    } finally {
      const final = await run.stop();
      expect(final.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    }
    const wallSeconds = (Date.now() - started) / 1000;
    const speed = reached / wallSeconds;
    console.info(`live Arduino, unthrottled: ${reached.toFixed(2)} s of circuit time in ${wallSeconds.toFixed(2)} s (${speed.toFixed(2)}x real time)`);
    // The program did run: the LED was seen lit and dark.
    const brightness = run.states.map((state) => Number(quantity(lab, state, 'D1', 'brightness')));
    expect(brightness.some((value) => value > 0.5)).toBe(true);
    expect(brightness.some((value) => value < 1e-4)).toBe(true);
    expect(speed).toBeGreaterThan(0);
    mkdirSync(path.join(workspaceRoot, 'tests', 'results'), { recursive: true });
    writeFileSync(
      path.join(workspaceRoot, 'tests', 'results', 'live-simulation-speed.json'),
      `${JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          circuit: 'Arduino Uno (ATmega328P, 16 MHz, blink-1hz) + 220 Ω + LED',
          computer: `${os.cpus()[0]?.model.trim() ?? '?'} (${os.cpus().length} logical cores)`,
          node: process.version,
          circuitSeconds: Number(reached.toFixed(4)),
          wallSeconds: Number(wallSeconds.toFixed(3)),
          timesRealTime: Number(speed.toFixed(2)),
          note: 'Measured while the other integration tests run in parallel processes: a lower bound for a quiet computer.',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }, 180_000);

  it('the reset button of the board holds the program while it is pressed and starts it from the beginning when it is let go', async () => {
    const lab = await arduinoWithLed('Canlı Arduino: sıfırlama düğmesi');
    // The button of the model is a control of the 3D view: a momentary one, bound to this parameter.
    const board = lab.library.definitions.get('board-arduino-uno-r3');
    if (!board) throw new Error('The library has no Arduino Uno');
    const control = toEngineDefinition(board).controls?.find((entry) => entry.property === 'resetPressed');
    expect(control).toMatchObject({ node: 'PART__button_reset', action: 'momentary' });

    const settings = defaultSimulationSettings();
    settings.firmware[lab.component('A1').id] = blinkProgram();
    const run = startLive(lab, settings);
    // The program sets D13 HIGH at its start and toggles it every 7 995 170 cycles (0.4997 s).
    const half = 7_995_170 / 16_000_000;
    const margin = 0.02;
    const lit = (state: SimulationResult): boolean => Number(quantity(lab, state, 'D1', 'brightness')) > 0.5;
    const inReset = (state: SimulationResult): boolean => quantity(lab, state, 'A1', 'inReset') === true;
    try {
      // The program runs: the LED is lit in the first half period. The states the run reported in
      // that time are read from its record, so the check does not depend on how fast this computer
      // runs the simulation at the moment (a busy computer reports fewer states per circuit second).
      await run.waitFor((state) => timeOf(state) > 0.3);
      const firstHalf = run.states.filter((state) => timeOf(state) > 0.05 && timeOf(state) < half - margin);
      expect(firstHalf.length).toBeGreaterThanOrEqual(1);
      for (const state of firstHalf) {
        expect(lit(state), `t = ${timeOf(state).toFixed(4)} s`).toBe(true);
        expect(inReset(state), `t = ${timeOf(state).toFixed(4)} s`).toBe(false);
      }

      // Pressed: the running simulation takes the value over (no new netlist, `follow` would throw).
      lab.setParameter('A1', 'resetPressed', true);
      run.follow();
      const held = await run.waitFor(inReset);
      // Held for more than a whole period of the program (2 × 0.4997 s): whatever the phase was when
      // the button went down, a program that kept running would have lit the LED for half of that
      // time. The pin is an input during reset, so the LED stays dark all the time.
      const stillHeld = await run.waitFor((state) => timeOf(state) > timeOf(held) + 2 * half + 0.1);
      const during = run.states.filter((state) => timeOf(state) >= timeOf(held) && timeOf(state) <= timeOf(stillHeld));
      expect(during.length).toBeGreaterThanOrEqual(8);
      expect(timeOf(during.at(-1) as SimulationResult) - timeOf(during[0] as SimulationResult), 'the hold covers a whole period of the program').toBeGreaterThan(2 * half);
      for (const state of during) {
        expect(inReset(state), `t = ${timeOf(state).toFixed(4)} s`).toBe(true);
        expect(Number(quantity(lab, state, 'D1', 'brightness')), `t = ${timeOf(state).toFixed(4)} s`).toBeLessThan(1e-4);
        expect(quantity(lab, state, 'A1', 'running')).toBe(false);
      }

      // Let go: the program starts with its first instruction. The release happened between the last
      // state that was still in reset and the first one that was not; the LED is lit for half a
      // period from that moment and dark for the next half - whatever the phase was before.
      lab.setParameter('A1', 'resetPressed', false);
      run.follow();
      const released = await run.waitFor((state) => !inReset(state));
      const lastHeld = run.states.filter((state) => inReset(state)).at(-1) as SimulationResult;
      const end = await run.waitFor((state) => timeOf(state) > timeOf(released) + 2 * half);
      const windows = [
        { from: timeOf(released) + margin, to: timeOf(lastHeld) + half - margin, lit: true },
        { from: timeOf(released) + half + margin, to: timeOf(lastHeld) + 2 * half - margin, lit: false },
      ];
      for (const window of windows) {
        const inside = run.states.filter((state) => timeOf(state) > window.from && timeOf(state) < window.to);
        expect(inside.length, `states between ${window.from.toFixed(2)} s and ${window.to.toFixed(2)} s`).toBeGreaterThanOrEqual(2);
        for (const state of inside) {
          expect(lit(state), `t = ${timeOf(state).toFixed(4)} s, ${(timeOf(state) - timeOf(released)).toFixed(4)} s after the release`).toBe(window.lit);
          expect(inReset(state)).toBe(false);
        }
      }
      // One run from the first state to the last: the circuit time never went back to zero.
      const times = run.states.map(timeOf);
      expect(times.every((time, index) => index === 0 || time > (times[index - 1] as number))).toBe(true);
      expect(timeOf(end)).toBeGreaterThan(timeOf(stillHeld) + 2 * half);
    } finally {
      const final = await run.stop();
      expect(final.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    }
  }, 120_000);
});
