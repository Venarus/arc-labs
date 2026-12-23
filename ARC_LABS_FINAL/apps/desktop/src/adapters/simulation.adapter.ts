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
import { SimulationService } from '../integration/simulation/service';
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
    // The screens of the 3D view show the pictures of the run.
    active.store.subscribe(() => {
      const { visuals } = active.store.getState();
      if (visualsStore.getState().visuals !== visuals) visualsStore.setState({ visuals });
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
    visualsStore.setState({ visuals: {} });
  },
};

export default adapter;
