import { afterEach, describe, expect, it } from 'vitest';
import type { CoreSimulationResult } from '../../src/integration/core/hostTypes';
import { frameFromCoreSimulationResult, SIMULATION_MODULE_ID } from '../../src/integration/core/simulationAdapter';
import { validateSimulationFrame } from '../../src/integration/simulation';
import { buildBlinkCircuit, createWorkspace } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';
import { expectContractValid } from './contractSchema';

/**
 * A `SimulationResult` of the shared contract, shown by the engine. The engine computes
 * nothing: every number in these tests is supplied by the test, the way the simulation module
 * would supply it.
 */

let workspace: Workspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

function result(overrides: Partial<CoreSimulationResult> = {}): CoreSimulationResult {
  return {
    schemaVersion: '1.0.0',
    requestId: 'sim_1',
    status: 'completed',
    analysisType: 'transient',
    startedAt: '2026-12-02T09:00:00.000Z',
    finishedAt: '2026-12-02T09:00:01.000Z',
    sweep: { quantity: 'time', unit: 's', values: [0, 0.5, 1] },
    netVoltages: [
      { netId: 'net_a', values: [0, 2.5, 5] },
      { netId: 'net_b', values: [0, 0, 0] },
    ],
    pinCurrents: [{ pin: { componentId: 'cmp_led', pinId: 'A' }, values: [0, 0.007, 0.0153] }],
    componentStates: [
      { componentId: 'cmp_led', quantities: { brightness: 0.75, color: '#ff2a1f', luminance: 120, lit: true, note: 'ok' } },
      { componentId: 'cmp_sw', quantities: { closed: true, angleDeg: 12.5, energized: false } },
      { componentId: 'cmp_lcd', quantities: { displayText: 'Merhaba\nDünya' } },
    ],
    diagnostics: [
      { severity: 'warning', code: 'OVERCURRENT', message: 'LED akımı sınırın üzerinde', componentId: 'cmp_led' },
      { severity: 'info', code: 'NOTE', message: 'Topraklanmamış ağ', netId: 'net_b' },
    ],
    ...overrides,
  };
}

describe('simulation result of the contract -> what the engine displays', () => {
  it('starts from a result that is valid for the contract', () => {
    expectContractValid('SimulationResult', result());
  });

  it('passes named quantities on: known ones as states, the rest as channels for visual bindings', () => {
    const frame = frameFromCoreSimulationResult(result());
    expect(frame?.source).toBe(SIMULATION_MODULE_ID);
    expect(frame?.componentStates).toEqual({
      cmp_led: { brightness: 0.75, color: '#ff2a1f', channels: { luminance: 120, lit: 1 } },
      cmp_sw: { closed: true, angleDeg: 12.5, energized: false },
      cmp_lcd: { displayText: ['Merhaba', 'Dünya'] },
    });
    expect(validateSimulationFrame(frame)).toEqual([]);
  });

  it('shows diagnostics as warnings at the component, pin or net they name', () => {
    const frame = frameFromCoreSimulationResult(result());
    expect(frame?.warnings).toEqual([
      { id: 'diagnostic-1', severity: 'warning', message: 'LED akımı sınırın üzerinde', componentId: 'cmp_led' },
      { id: 'diagnostic-2', severity: 'info', message: 'Topraklanmamış ağ', netId: 'net_b' },
    ]);
  });

  it('takes the time of the last sample, or of the requested one', () => {
    expect(frameFromCoreSimulationResult(result())?.time).toBe(1);
    expect(frameFromCoreSimulationResult(result(), { sampleIndex: 1 })?.time).toBe(0.5);
    expect(frameFromCoreSimulationResult(result(), { sampleIndex: 99 })?.time).toBe(1);
    const sweep = result({ sweep: { quantity: 'frequency', unit: 'Hz', values: [10, 100] } });
    expect(frameFromCoreSimulationResult(sweep)?.time).toBeUndefined();
  });

  it('labels nets and pins with measured values only when asked to', () => {
    expect(frameFromCoreSimulationResult(result())?.measurements).toBeUndefined();
    const frame = frameFromCoreSimulationResult(result(), { netVoltages: true, pinCurrents: true, sampleIndex: 1, source: 'spice' });
    expect(frame?.source).toBe('spice');
    expect(frame?.measurements).toEqual([
      { id: 'voltage-net_a', quantity: 'voltage', value: 2.5, unit: 'V', netId: 'net_a' },
      { id: 'voltage-net_b', quantity: 'voltage', value: 0, unit: 'V', netId: 'net_b' },
      { id: 'current-cmp_led.A', quantity: 'current', value: 0.007, unit: 'A', pin: { componentId: 'cmp_led', pinId: 'A' } },
    ]);
    expect(validateSimulationFrame(frame)).toEqual([]);
  });

  it('shows nothing of a simulation that failed or was cancelled', () => {
    expect(frameFromCoreSimulationResult(result({ status: 'failed' }))).toBeNull();
    expect(frameFromCoreSimulationResult(result({ status: 'cancelled' }))).toBeNull();
  });

  it('leaves out quantities it cannot show instead of guessing', () => {
    const frame = frameFromCoreSimulationResult(
      result({
        componentStates: [
          {
            componentId: 'cmp_led',
            quantities: { brightness: 'bright', color: 'red', closed: 1, energized: 'yes', angleDeg: true, weird: Number.NaN, text: 'x' },
          },
        ],
        netVoltages: [{ netId: 'net_a', values: [] }],
        diagnostics: [{ severity: 'error', code: 'LONG', message: 'x'.repeat(500) }],
      }),
      { netVoltages: true },
    );
    // "angleDeg: true" is not an angle. It is not a state; nothing is made up for it.
    expect(frame?.componentStates).toEqual({ cmp_led: {} });
    expect(frame?.measurements).toBeUndefined();
    expect(frame?.warnings?.[0]?.message).toHaveLength(240);
    expect(validateSimulationFrame(frame)).toEqual([]);
  });

  it('drives the display of a real engine: LED brightness on, and off again', () => {
    workspace = createWorkspace();
    const circuit = buildBlinkCircuit(workspace);
    const frame = frameFromCoreSimulationResult(
      result({
        componentStates: [{ componentId: circuit.led, quantities: { brightness: 0.75 } }],
        diagnostics: [{ severity: 'warning', code: 'OVERCURRENT', message: 'Akım yüksek', componentId: circuit.led }],
        netVoltages: [],
        pinCurrents: [],
      }),
    );
    expect(frame).not.toBeNull();
    workspace.engine.applySimulationState(frame as NonNullable<typeof frame>);
    expect(workspace.engine.getSimulationStatus()).toMatchObject({
      available: true,
      source: SIMULATION_MODULE_ID,
      time: 1,
      componentCount: 1,
      warningCount: 1,
    });
    workspace.engine.clearSimulationState();
    expect(workspace.engine.getSimulationStatus().available).toBe(false);
  });
});
