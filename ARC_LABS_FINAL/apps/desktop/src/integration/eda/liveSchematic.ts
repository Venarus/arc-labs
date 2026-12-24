/**
 * The running circuit on the schematic: the newest result of the simulation in the form the drawing shows,
 * the probes stored in the project, and the clicks on buttons and switches as edits of the project.
 */
import { edgeCurrents } from '@notreda/core/src/core/simulation/wireCurrents';
import { pinKey } from '@notreda/pcb-schematic';
import type { SchematicSimulation, SchematicSimulationState } from '@notreda/pcb-schematic/react';
import { actions, dispatchSafely } from '../../renderer/app/actions';
import { resolveDefinition, session } from '../../renderer/app/services';
import { simulationStore } from '../../renderer/app/stores';
import { operableParts, type OperablePart } from '../simulation/operable';
import { activityOf } from '../simulation/screens/pictures';
import { PROBE_LIMIT, readSimulationSettings, SIMULATION_EXTENSION_KEY, type ProbeSetting } from '../simulation/settings';
import { visualsStore } from '../simulation/visuals';

const last = (values: readonly number[]): number => values[values.length - 1] ?? 0;

const statusOf = (status: ReturnType<typeof simulationStore.getState>['status']): SchematicSimulationState['status'] =>
  status === 'unavailable' || status === 'running' || status === 'paused' || status === 'failed' ? status : 'ready';

function storeProbes(change: (probes: readonly ProbeSetting[]) => ProbeSetting[]): void {
  const document = session.getDocument();
  if (!document) return;
  const settings = readSimulationSettings(document);
  dispatchSafely(() => session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: { ...settings, probes: change(settings.probes) } }, { label: 'simulation/settings' }));
}

export function createLiveSchematic(): SchematicSimulation {
  let cached: SchematicSimulationState | null = null;
  let inputs: readonly unknown[] = [];

  const operables = (): Map<string, OperablePart> => {
    const document = session.getDocument();
    return new Map(document ? operableParts(document, resolveDefinition).map((part) => [part.componentId, part]) : []);
  };
  const setPart = (part: OperablePart, value: boolean): void => {
    dispatchSafely(() => session.dispatch({ type: 'component/set-parameter', componentId: part.componentId, parameterId: part.parameterId, value }, { coalesceKey: `simulation-control:${part.componentId}:${part.parameterId}` }));
  };

  return {
    subscribe(listener) {
      const stops = [simulationStore.subscribe(listener), visualsStore.subscribe(listener), session.subscribe(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    },
    getState() {
      const simulation = simulationStore.getState();
      const { time } = visualsStore.getState();
      const document = session.getDocument();
      const result = simulation.outdated ? null : (simulation.results[simulation.results.length - 1] ?? null);
      const current = [simulation.status, result, time, document];
      if (cached && current.every((value, index) => value === inputs[index])) return cached;
      inputs = current;
      const busy = simulation.status === 'running' || simulation.status === 'paused';
      const failed = result?.status === 'failed' ? result.diagnostics.find((entry) => entry.severity === 'error')?.message : undefined;
      const parts = operables();
      cached = {
        status: statusOf(simulation.status),
        time: busy ? time : null,
        message: failed ?? null,
        probes: readSimulationSettings(document).probes,
        live:
          result && result.status !== 'failed'
            ? {
                running: simulation.status === 'running',
                voltages: new Map(result.netVoltages.map((entry) => [entry.netId, last(entry.values)])),
                currents: new Map(result.pinCurrents.map((entry) => [pinKey(entry.pin.componentId, entry.pin.pinId), last(entry.values)])),
                lamps: new Map(
                  (result.componentStates ?? []).flatMap((state) => {
                    const activity = activityOf(state.quantities);
                    return activity?.kind === 'light' ? [[state.componentId, { color: activity.color, level: activity.level }] as const] : [];
                  }),
                ),
                operable: new Map([...parts].map(([id, part]) => [id, { mode: part.mode, active: part.active }])),
                divide: edgeCurrents,
              }
            : null,
      };
      return cached;
    },
    run() {
      // On the drawing a circuit is operated while it runs, as on the bench: it runs live, whatever analysis was chosen before.
      const document = session.getDocument();
      if (document && simulationStore.getState().status !== 'paused' && document.settings.simulation.analysis !== 'interactive') {
        dispatchSafely(() => session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } }));
      }
      actions.startSimulation();
    },
    pause: actions.pauseSimulation,
    stop: actions.stopSimulation,
    operate(componentId, down) {
      const part = operables().get(componentId);
      if (!part) return;
      if (part.mode === 'hold') setPart(part, down);
      else if (down) setPart(part, !part.active);
    },
    addProbe(kind, pin) {
      storeProbes((probes) => (probes.length >= PROBE_LIMIT || probes.some((probe) => probe.kind === kind && probe.pin.componentId === pin.componentId && probe.pin.pinId === pin.pinId) ? [...probes] : [...probes, { id: `probe-${crypto.randomUUID()}`, kind, pin }]));
    },
    removeProbe(probeId) {
      storeProbes((probes) => probes.filter((probe) => probe.id !== probeId));
    },
  };
}
