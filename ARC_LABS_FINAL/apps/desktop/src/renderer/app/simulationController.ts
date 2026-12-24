/**
 * Host side of the simulation boundary. The core never computes electrical
 * values: it builds a request from the connectivity model, hands it to the
 * simulation module and displays what the module reports.
 *
 * A result is shown only for the circuit it was computed for: as soon as a
 * component value or a connection changes, the results on display are marked
 * outdated and the 3D view returns to its neutral look.
 */
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { CAPABILITIES } from '@notreda/core/src/integration/capabilities';
import type { SimulationObserver, SimulationSession } from '@notreda/core/src/integration/moduleApis';
import { schemaFor } from '@notreda/shared';
import type { SimulationResult } from '@notreda/shared';
import { isOperated } from '../../integration/simulation/operable';
import { createSignatureTracker } from '../../integration/simulation/signature';
import { i18n, libraryResolver, log, registry, resolveDefinition, session } from './services';
import { recordRun } from './simulationHistory';
import { isSimpleView, markDiagnostics, reportDiagnostic, simulationStore, uiStore, type SimulationStatus } from './stores';

const MAX_RESULTS = 20;
/** Diagnostics of one run are reported once, however often a live simulation repeats them. */
const MAX_REPORTED_DIAGNOSTICS = 200;

let active: SimulationSession | null = null;
const reported = new Set<string>();
const signatureOf = createSignatureTracker();
let resultSignature = '';

const setStatus = (status: SimulationStatus): void => simulationStore.setState({ status });

function guarded(operation: 'pause' | 'resume' | 'stop'): void {
  const current = active;
  if (!current) return;
  try {
    current[operation]();
  } catch (error) {
    registry.reportFault('@notreda/simulation', operation, error);
  }
}

function acceptResult(result: SimulationResult, source: SimulationSession | null): void {
  // Results are untrusted module output: only contract-conformant data reaches the interface.
  const verdict = validateAgainstSchema(schemaFor('SimulationResult'), result, { maxIssues: 5 });
  if (!verdict.valid) {
    registry.reportFault('@notreda/simulation', 'onResult', new Error(`Result violates the contract: ${verdict.issues[0]?.path ?? ''} ${verdict.issues[0]?.message ?? ''}`));
    return;
  }
  // A simulation that is still running reports successive states of the same run.
  let live = false;
  try {
    const state = source?.getState();
    live = state === 'running' || state === 'paused';
  } catch (error) {
    registry.reportFault('@notreda/simulation', 'getState', error);
  }
  resultSignature = signatureOf(session.getDocument());
  simulationStore.setState((state) => {
    const previous = state.results[state.results.length - 1];
    const results = previous && previous.requestId === result.requestId ? [...state.results.slice(0, -1), result] : [...state.results.slice(-(MAX_RESULTS - 1)), result];
    return { results, outdated: false, live };
  });
  for (const diagnostic of result.diagnostics) {
    const key = `${diagnostic.severity}|${diagnostic.code}|${diagnostic.message}`;
    if (reported.has(key) || reported.size >= MAX_REPORTED_DIAGNOSTICS) continue;
    reported.add(key);
    reportDiagnostic(diagnostic.severity, 'simulation', diagnostic.message, diagnostic.code);
  }
  if (live) return;
  // A run that ended is kept in the history of the project (a summary, not its waveforms).
  recordRun(result);
  if (result.status === 'failed') {
    // The reason is the first error of the run; the errors themselves are listed above this line.
    const reason = result.diagnostics.find((diagnostic) => diagnostic.severity === 'error')?.message;
    reportDiagnostic('error', 'simulation', reason ? i18n.t('messages.simulationFailed', { reason }) : i18n.t('messages.simulationFailedNoReason'));
    return;
  }
  reportDiagnostic('info', 'simulation', i18n.t(result.status === 'cancelled' ? 'messages.simulationCancelled' : 'messages.simulationFinished'));
}

// Results follow the circuit: a changed value or connection makes them outdated.
session.subscribe(() => {
  const document = session.getDocument();
  const state = simulationStore.getState();
  if (!document) {
    resultSignature = signatureOf(null);
    if (state.results.length > 0 || state.outdated) simulationStore.setState({ results: [], outdated: false, live: false });
    return;
  }
  if (state.results.length === 0 || state.outdated) return;
  // A running simulation is kept in step with the project by the simulation module itself.
  if (state.status === 'running' || state.status === 'paused') return;
  if (signatureOf(document) !== resultSignature) simulationStore.setState({ outdated: true });
});

export const simulationController = {
  isAvailable: (): boolean => registry.hasCapability(CAPABILITIES.simulationRun),

  start(): void {
    let document = session.getDocument();
    if (!document || !simulationController.isAvailable()) return;
    const status = simulationStore.getState().status;
    if (status === 'paused') {
      guarded('resume');
      return;
    }
    // "Running" without a session is a state left behind by a run that ended while it was being
    // started; it must never lock the simulation until the application is restarted.
    if (status === 'running' && active !== null) return;

    // An operating point is a single moment: a button pressed afterwards would light nothing. The simple view,
    // where no analysis is chosen by hand, runs a circuit with something to operate live.
    if (isSimpleView() && document.settings.simulation.analysis === 'dc-operating-point' && isOperated(document, resolveDefinition)) {
      session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } }, { derived: true });
      document = session.getDocument() ?? document;
    }

    markDiagnostics('runMark');
    const { request, unresolvedDefinitionIds } = buildSimulationRequest(document, libraryResolver);
    if (unresolvedDefinitionIds.length > 0) {
      reportDiagnostic('warning', 'simulation', i18n.t('messages.simulationUnresolved', { count: unresolvedDefinitionIds.length }), unresolvedDefinitionIds.join(', '));
    }
    reported.clear();
    let own: SimulationSession | null = null;
    // A module may report the end of a run before `start` has returned its session (a request
    // that fails at once). That end is final: the run must not be shown as running afterwards.
    let ended = false;
    const current = (): boolean => (own === null ? !ended : active === own);
    const observer: SimulationObserver = {
      onStateChange: (state) => {
        if (!current()) return;
        setStatus(state);
        if (state !== 'running' && state !== 'paused') {
          ended = true;
          active = null;
          simulationStore.setState({ live: false });
        }
      },
      onResult: (result) => {
        if (current()) acceptResult(result, own);
      },
      onError: (error) => {
        if (!current()) return;
        ended = true;
        active = null;
        simulationStore.setState({ status: 'failed', live: false });
        reportDiagnostic('error', 'simulation', i18n.t('messages.simulationError', { reason: String(error?.message ?? error) }), String(error?.code ?? ''));
      },
    };
    const started = registry.call('@notreda/simulation', 'start', (api) => api.start(request, observer));
    if (!started.ok || !started.value) {
      setStatus('failed');
      return;
    }
    own = started.value;
    if (ended) {
      // The run ended while it was being started; its state and its reason are already shown.
      log('warn', 'simulation', 'The run ended while it was being started');
      return;
    }
    active = own;
    setStatus('running');
    // Named by the analysis chosen in the project: the request cannot describe a DC sweep (the
    // simulation module completes it from its own settings).
    const chosen = document.settings.simulation.analysis;
    reportDiagnostic('info', 'simulation', i18n.t('messages.simulationStarted', { analysis: i18n.tx(`analyses.${chosen}`) }));
    uiStore.setState({ bottomTab: 'simulation' });
    log('info', 'simulation', `Started ${chosen} (${request.circuit.components.length} components, ${request.circuit.nets.length} nets)`);
  },

  pause(): void {
    if (simulationStore.getState().status === 'running') guarded('pause');
  },

  stop(): void {
    const status = simulationStore.getState().status;
    if (status !== 'running' && status !== 'paused') return;
    guarded('stop');
    // The module reports the final state (and what was recorded up to here) when its worker has stopped.
    simulationStore.setState({ live: false });
  },
};
