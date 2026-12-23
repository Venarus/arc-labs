/**
 * A laboratory bench for tests: builds circuits the way the application does — real library
 * definitions, the core's project session and its commands — and runs them through the real
 * simulation engine with the application's own translators.
 *
 * Nothing is mocked. The only difference to the running application is that the engine is
 * called in this thread instead of in a worker.
 */
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import { createComponentInstance, createEmptyProject } from '@notreda/core/src/core/project/factory';
import { findNetForPin } from '@notreda/core/src/core/project/connectivity';
import { ProjectSession } from '@notreda/core/src/core/project/projectSession';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { schemaFor } from '@notreda/shared';
import type {
  ComponentInstance,
  Net,
  ParameterValue,
  PinReference,
  Project,
  SimulationAnalysis,
  SimulationRequest,
  SimulationResult,
  Vec3,
  WireKind,
} from '@notreda/shared';
import { createSimulationEngine, type SimulationResult as EngineResult } from '@notreda/simulation';
import { isBlocked, translateCircuit, type TranslatedCircuit, type TranslateOptions } from '../../apps/desktop/src/integration/simulation/circuitTranslator';
import { createDiagnosticTranslator, failedResult, toContractResult } from '../../apps/desktop/src/integration/simulation/resultTranslator';
import { loadFullLibrary, loadLibrary, withUnmodelledPart, type TestLibrary } from './library';

/** A pin written as "R1.1" (reference designator, dot, pin ID) or as a pin reference. */
export type PinSpec = string | PinReference;

export interface AddOptions {
  reference?: string;
  parameters?: Record<string, ParameterValue>;
  position?: Vec3;
  /** Heading in degrees (rotation about the vertical axis and, for a tilted part, the others). */
  rotation?: Vec3;
}

export class Lab {
  readonly session: ProjectSession;

  private constructor(
    readonly library: TestLibrary,
    name: string,
  ) {
    this.session = new ProjectSession({ context: () => ({ resolver: library.resolver }) });
    this.session.load(createEmptyProject({ name, appVersion: '0.0.0-test' }));
  }

  /**
   * A bench with the core library, or with the expansion packages as well; `unmodelled` adds the
   * part `UNMODELLED_PART`, which has pins and a 3D model but nothing the simulation can compute.
   */
  static async create(name = 'Test devresi', options: { expansions?: boolean; unmodelled?: boolean } = {}): Promise<Lab> {
    const library = await (options.expansions ? loadFullLibrary() : loadLibrary());
    return new Lab(options.unmodelled ? withUnmodelledPart(library) : library, name);
  }

  /** An empty bench with the same library. */
  fresh(name = 'Test devresi'): Lab {
    return new Lab(this.library, name);
  }

  get project(): Project {
    const document = this.session.getDocument();
    if (!document) throw new Error('No project is open');
    return document;
  }

  /** Adds a component of the library; its definition is embedded in the project like in the application. */
  add(definitionId: string, options: AddOptions = {}): ComponentInstance {
    const definition = this.library.get(definitionId);
    const instance = createComponentInstance(this.project, definition, {
      position: options.position ?? { x: this.project.components.length * 30, y: 0, z: 0 },
      rotation: options.rotation ?? { x: 0, y: 0, z: 0 },
    });
    if (options.reference) instance.reference = options.reference;
    this.session.dispatch({ type: 'component/add', component: instance, definition });
    for (const [parameterId, value] of Object.entries(options.parameters ?? {})) {
      this.session.dispatch({ type: 'component/set-parameter', componentId: instance.id, parameterId, value });
    }
    return this.component(instance.reference);
  }

  component(reference: string): ComponentInstance {
    const component = this.project.components.find((candidate) => candidate.reference === reference || candidate.id === reference);
    if (!component) throw new Error(`No component "${reference}" in the project`);
    return component;
  }

  pin(spec: PinSpec): PinReference {
    if (typeof spec !== 'string') return spec;
    const separator = spec.indexOf('.');
    if (separator <= 0) throw new Error(`Pin "${spec}" must be written as "reference.pin"`);
    return { componentId: this.component(spec.slice(0, separator)).id, pinId: spec.slice(separator + 1) };
  }

  /** A flexible wire between two pins (what the wire tool of the 3D workspace creates). */
  wire(from: PinSpec, to: PinSpec, kind: WireKind = 'jumper'): void {
    this.session.dispatch({ type: 'connectivity/connect', from: this.pin(from), to: this.pin(to), kind });
  }

  /** A lead seated in a breadboard hole or a socket (what placement on a breadboard creates). */
  plug(pin: PinSpec, hole: PinSpec): void {
    this.wire(pin, hole, 'contact');
  }

  setParameter(reference: string, parameterId: string, value: ParameterValue): void {
    this.session.dispatch({ type: 'component/set-parameter', componentId: this.component(reference).id, parameterId, value });
  }

  netOf(spec: PinSpec): Net | undefined {
    return findNetForPin(this.project, this.pin(spec), this.library.resolver);
  }

  sameNet(a: PinSpec, b: PinSpec): boolean {
    const netA = this.netOf(a);
    return netA !== undefined && netA.id === this.netOf(b)?.id;
  }

  request(analysis?: SimulationAnalysis): SimulationRequest {
    return buildSimulationRequest(this.project, this.library.resolver, analysis).request;
  }
}

export interface LabRun {
  lab: Lab;
  request: SimulationRequest;
  circuit: TranslatedCircuit;
  /** Result of the engine, as the instruments of the workbench receive it. */
  native: EngineResult | null;
  /** Result in the form of the shared contract, as the 3D view and the panels receive it. */
  result: SimulationResult;
  /** Voltage of the net a pin is on, relative to the engine's reference node. */
  voltage(pin: PinSpec, index?: number): number;
  /** Voltage between two pins (independent of the choice of the reference node). */
  voltageBetween(positive: PinSpec, negative: PinSpec, index?: number): number;
  /** Current into a pin of a component. */
  current(pin: PinSpec, index?: number): number;
  series(pin: PinSpec): number[];
  quantities(reference: string): Record<string, number | string | boolean>;
  codes(): string[];
}

function pick(values: readonly number[], index: number | undefined): number {
  const value = index === undefined ? values[values.length - 1] : values[index];
  if (value === undefined) throw new Error('The result has no value at this index');
  return value;
}

/** Runs the circuit of the lab through translator -> engine -> result translator. */
export async function simulate(lab: Lab, analysis?: SimulationAnalysis, options: TranslateOptions = {}): Promise<LabRun> {
  const request = lab.request(analysis);
  const circuit = translateCircuit(request, options);
  const engine = createSimulationEngine({ locale: 'tr' });
  let native: EngineResult | null = null;
  let result: SimulationResult;
  try {
    const loaded = engine.loadProject(circuit.project);
    if (isBlocked(circuit)) {
      // The service does not send such a request to the engine: the notes say what is missing.
      result = failedResult(request, [...circuit.notes], new Date());
    } else if (!loaded.ok) {
      result = failedResult(request, [...circuit.notes, ...loaded.diagnostics.map(createDiagnosticTranslator(request, circuit))], new Date());
    } else {
      native = await engine.run(circuit.request);
      result = toContractResult(native, request, circuit);
    }
  } finally {
    engine.dispose();
  }

  // What the application does with every result before it shows it.
  const verdict = validateAgainstSchema(schemaFor('SimulationResult'), JSON.parse(JSON.stringify(result)), { maxIssues: 5 });
  if (!verdict.valid) {
    throw new Error(`The result violates the shared contract: ${verdict.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
  }

  const netValues = (pin: PinSpec): readonly number[] => {
    const net = lab.netOf(pin);
    if (!net) throw new Error(`Pin ${JSON.stringify(pin)} is not connected`);
    const entry = result.netVoltages.find((candidate) => candidate.netId === net.id);
    if (!entry) throw new Error(`The result has no voltage for net "${net.name}" (${JSON.stringify(pin)})`);
    return entry.values;
  };
  const currentValues = (spec: PinSpec): readonly number[] => {
    const pin = lab.pin(spec);
    const entry = result.pinCurrents.find((candidate) => candidate.pin.componentId === pin.componentId && candidate.pin.pinId === pin.pinId);
    if (!entry) throw new Error(`The result has no current for pin ${JSON.stringify(spec)}`);
    return entry.values;
  };

  return {
    lab,
    request,
    circuit,
    native,
    result,
    voltage: (pin, index) => pick(netValues(pin), index),
    voltageBetween: (positive, negative, index) => pick(netValues(positive), index) - pick(netValues(negative), index),
    current: (pin, index) => pick(currentValues(pin), index),
    series: (pin) => [...netValues(pin)],
    quantities: (reference) => {
      const component = lab.component(reference);
      return result.componentStates?.find((state) => state.componentId === component.id)?.quantities ?? {};
    },
    codes: () => result.diagnostics.map((diagnostic) => diagnostic.code),
  };
}
