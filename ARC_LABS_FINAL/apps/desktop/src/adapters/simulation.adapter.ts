/**
 * @notreda/simulation inside the application: electrical simulation and the virtual laboratory.
 *
 * The engine keeps its own project form, pin names and model library. The adapter hands it the
 * circuit of the application through a validated translation (integration/simulation), runs it
 * in the engine's worker and returns what the engine computed as a `SimulationResult` of the
 * shared contract. The workspace with analysis settings, plots and instruments is part of the
 * application and lives next to the translation layer.
 *
 * Nothing is computed here or in the interface: every voltage, current, brightness and reading
 * comes from the engine.
 */
import type { NotredaModule } from '@notreda/core/src/integration/moduleTypes';
import { CONTRACT_VERSION, type SimulationAnalysisType } from '@notreda/shared';
import simulationPackage from '@notreda/simulation/package.json';
import { networkPort } from '../integration/network/network';
import { SimulationService } from '../integration/simulation/service';
import { observeStrain } from '../integration/simulation/damage';
import { setFrameDisplay } from '../integration/simulation/recorder';
import { serialStore } from '../integration/simulation/serialStore';
import { openSpiceNetlist } from '../integration/simulation/spiceImport';
import { companionStore } from '../integration/simulation/companion';
import { visualsStore } from '../integration/simulation/visuals';
import { browserWorkers } from '../integration/simulation/workers';
import { reportDiagnostic } from '../renderer/app/stores';

const SUPPORTED_ANALYSES: readonly SimulationAnalysisType[] = ['dc-operating-point', 'transient', 'ac-sweep', 'dc-sweep', 'interactive'];

let service: SimulationService | null = null;

const adapter: NotredaModule<'@notreda/simulation'> = {
  manifest: {
    id: '@notreda/simulation',
    version: simulationPackage.version,
    contractVersion: CONTRACT_VERSION,
    displayName: { tr: 'Simülasyon Motoru', en: 'Simulation Engine' },
    capabilities: ['simulation.run', 'simulation.analog', 'simulation.digital', 'simulation.microcontroller', 'simulation.instruments', 'simulation.workbench'],
  },
  activate(context) {
    const active = new SimulationService(context, browserWorkers);
    service = active;
    setFrameDisplay((frame) => active.display(frame));
    networkPort.transmit = (componentId, state) => active.transmit(componentId, state);
    let restarts = companionStore.getState().run;
    companionStore.subscribe(() => {
      const { companion, run } = companionStore.getState();
      active.setCompanion(companion);
      if (run !== restarts) active.reload();
      restarts = run;
    });
    // The screens of the 3D view show the pictures of the run.
    active.store.subscribe(() => {
      const { visuals, strain, simulatedTime: time, analysisType, status, serial } = active.store.getState();
      if (serialStore.getState().logs !== serial) serialStore.setState({ logs: serial });
      const shown = visualsStore.getState();
      if (shown.strain !== strain && Object.keys(strain).length > 0) {
        // Parts burn over the time of a live run; the state of an operating point is one that lasts.
        if (analysisType === 'interactive') {
          if (status === 'running') observeStrain(strain, time);
        } else if (analysisType === 'dc-operating-point') observeStrain(strain, null);
      }
      if (shown.visuals !== visuals || shown.strain !== strain || shown.time !== time) visualsStore.setState({ visuals, strain, time });
    });
    // File > Export: the circuit as the engine solves it, as a SPICE3 netlist. The generator of
    // the engine is loaded when the format is first used.
    context.exchange.registerExporter({
      id: 'spice-netlist',
      label: { tr: 'SPICE netlist (.cir)', en: 'SPICE netlist (.cir)' },
      extension: 'cir',
      export: async (project) => {
        const { writeSpiceNetlist } = await import('../integration/simulation/spiceExport');
        const netlist = writeSpiceNetlist(active.planFor(project), { title: project.name, appVersion: context.host.version });
        // What the file does not contain is said in the application too, not only in the file.
        for (const note of netlist.notes) reportDiagnostic('warning', 'module', `SPICE netlist: ${note}`);
        return netlist.text;
      },
    });
    // File > Import: a SPICE netlist becomes a circuit on the bench.
    context.exchange.registerImporter({
      id: 'spice-netlist',
      label: { tr: 'SPICE netlist (.cir, .net, .sp)', en: 'SPICE netlist (.cir, .net, .sp)' },
      extensions: ['cir', 'net', 'sp', 'spice'],
      import: (text, { appVersion, resolver }) => {
        const opened = openSpiceNetlist(text, { appVersion, resolve: (id) => resolver?.(id), locale: context.locale.getLanguage() === 'en' ? 'en' : 'tr' });
        for (const note of opened.notes) reportDiagnostic('warning', 'module', `SPICE: ${note}`);
        return opened;
      },
    });
    return {
      getSupportedAnalyses: () => SUPPORTED_ANALYSES,
      start: (request, observer) => active.start(request, observer),
      // The workspace is loaded when it is first opened.
      createWorkbench: async (container) => {
        const { mountWorkbench } = await import('../integration/simulation/workbench/Workbench');
        return mountWorkbench(container, active);
      },
    };
  },
  deactivate() {
    service?.dispose();
    service = null;
    setFrameDisplay(null);
    visualsStore.setState({ visuals: {}, strain: {}, time: null });
  },
};

export default adapter;
