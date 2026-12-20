/**
 * Host side of the simulation boundary. The core never computes electrical
 * values: it builds a request from the connectivity model, hands it to the
 * simulation module and displays what the module reports.
 */
import { buildSimulationRequest } from '../../core/simulation/buildRequest';
import { validateAgainstSchema } from '../../core/validation/jsonSchemaValidator';
import { CAPABILITIES } from '../../integration/capabilities';
import type { SimulationObserver, SimulationSession } from '../../integration/moduleApis';
import { schemaFor } from '../../shared/contract/schemas';
import type { SimulationResult } from '../../shared/contract/types';
import { i18n, libraryResolver, log, registry, session } from './services';
import { reportDiagnostic, simulationStore, uiStore, type SimulationStatus } from './stores';

const MAX_RESULTS = 20;
let active: SimulationSession | null = null;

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

function acceptResult(result: SimulationResult): void {
  // Results are untrusted module output: only contract-conformant data reaches the interface.
  const verdict = validateAgainstSchema(schemaFor('SimulationResult'), result, { maxIssues: 5 });
  if (!verdict.valid) {
    registry.reportFault('@notreda/simulation', 'onResult', new Error(`Result violates the contract: ${verdict.issues[0]?.path ?? ''} ${verdict.issues[0]?.message ?? ''}`));
    return;
  }
  simulationStore.setState((state) => ({ results: [...state.results.slice(-(MAX_RESULTS - 1)), result] }));
  for (const diagnostic of result.diagnostics) {
    reportDiagnostic(diagnostic.severity, 'simulation', diagnostic.message, diagnostic.code);
  }
  const statusLabel = i18n.tx(`diagnostics.status${result.status.charAt(0).toUpperCase()}${result.status.slice(1)}`);
  reportDiagnostic(result.status === 'failed' ? 'error' : 'info', 'simulation', i18n.t('messages.simulationFinished', { status: statusLabel }));
}

export const simulationController = {
  isAvailable: (): boolean => registry.hasCapability(CAPABILITIES.simulationRun),

  start(): void {
    const document = session.getDocument();
    if (!document || !simulationController.isAvailable()) return;
    const status = simulationStore.getState().status;
    if (status === 'paused') {
      guarded('resume');
      return;
    }
    if (status === 'running') return;

    const { request, unresolvedDefinitionIds } = buildSimulationRequest(document, libraryResolver);
    if (unresolvedDefinitionIds.length > 0) {
      reportDiagnostic('warning', 'simulation', i18n.t('messages.simulationUnresolved', { count: unresolvedDefinitionIds.length }), unresolvedDefinitionIds.join(', '));
    }
    const observer: SimulationObserver = {
      onStateChange: (state) => setStatus(state),
      onResult: (result) => acceptResult(result),
      onError: (error) => {
        active = null;
        setStatus('failed');
        reportDiagnostic('error', 'simulation', i18n.t('messages.simulationError', { reason: String(error?.message ?? error) }), String(error?.code ?? ''));
      },
    };
    const started = registry.call('@notreda/simulation', 'start', (api) => api.start(request, observer));
    if (!started.ok || !started.value) {
      setStatus('failed');
      return;
    }
    active = started.value;
    setStatus('running');
    reportDiagnostic('info', 'simulation', i18n.t('messages.simulationStarted', { analysis: i18n.tx(`analyses.${request.analysis.type}`) }));
    uiStore.setState({ bottomTab: 'simulation' });
    log('info', 'simulation', `Started ${request.analysis.type} (${request.circuit.components.length} components, ${request.circuit.nets.length} nets)`);
  },

  pause(): void {
    if (simulationStore.getState().status === 'running') guarded('pause');
  },

  stop(): void {
    const status = simulationStore.getState().status;
    if (status !== 'running' && status !== 'paused') return;
    guarded('stop');
    active = null;
    if (simulationStore.getState().status === 'running' || simulationStore.getState().status === 'paused') setStatus('stopped');
  },
};
