#!/usr/bin/env node
/**
 * Computes COMPONENT_SUPPORT_MATRIX.json: for every component of the library - the core library
 * and every expansion package - what each module of the application really offers for it.
 *
 *   node scripts/generate-support-matrix.mjs            writes the file
 *   node scripts/generate-support-matrix.mjs --check    fails when the file is out of date
 *
 * Nothing in the matrix is typed in by hand. The script loads the built packages and asks them:
 *
 *   3D model     the library's own validation record of the GLB and its pin anchors
 *   simulation   the capability the model registry of @notreda/simulation declares for the
 *                bound model ("validated-full", "validated-simplified", "experimental");
 *                a model the registry lists as "not-implemented" counts as no support
 *   schematic    the verification status of the bound symbol in @notreda/pcb-schematic
 *   interaction  what the 3D view offers beyond a still model, read from the same definition the
 *                application gives to the 3D engine: parts the user operates with the pointer
 *                (buttons, knobs, switch sliders), a screen the application draws from simulation
 *                results, lights and moving parts the simulation drives. A part of the model that
 *                moves but has no parameter behind it is listed as not operable
 *   PCB          "verified" only when the bound footprint is a verified land pattern AND the
 *                binding says it is the package of exactly this part; a land pattern an expansion
 *                package generated from its models is "unverified"
 *
 * The bindings of the core library come from its table, those of an expansion package from its
 * bindings.json; both are checked against the registries of the modules in the same way. An
 * expansion package brings no simulation bindings: its parts are bound to the model of their
 * family (packages/components/src/expansions/families.ts). Such an entry names the family and
 * says that the values of the part come from a package whose technical data is not verified.
 *
 * Run `npm run build:packages` first. The application reads the result from
 * assets/catalog/ (copied there by `npm run assets:sync`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindingOf, ComponentLibrary, contractCategory, engineExtension, EXPANSION_FILES } from '@notreda/components';
import { createNodeFsLoader, loadExpansionPackages } from '@notreda/components/node';
import { createDefaultFootprintLibrary, createDefaultSymbolLibrary } from '@notreda/pcb-schematic';
import { createDefaultRegistry } from '@notreda/simulation';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'COMPONENT_SUPPORT_MATRIX.json');
const check = process.argv.includes('--check');

const componentsRoot = path.join(root, 'packages/components');
const library = new ComponentLibrary({ loader: createNodeFsLoader(componentsRoot) });
const catalog = await library.load();
const models = createDefaultRegistry();
const symbols = createDefaultSymbolLibrary();
const footprints = createDefaultFootprintLibrary();

const SIMULATION_READY = new Set(['validated-full', 'validated-simplified', 'experimental']);
/** Screen types the application draws from simulation results (apps/desktop/src/integration/simulation/displays.ts). */
const DRAWN_SCREENS = new Set(['multimeter', 'oscilloscope', 'function-generator', 'instrument-readout', 'character-lcd', 'graphic-oled', 'picture']);

/** Every component with the package it belongs to and the binding that package gives it. */
const entries = catalog.components.map((entry) => ({ entry, packageId: catalog.packageId, binding: bindingOf(entry.id), packageFootprints: null, family: null }));
const packages = [{ packageId: catalog.packageId, name: catalog.package, version: catalog.catalogVersion, components: catalog.components.length }];
for (const expansion of await loadExpansionPackages(componentsRoot, { models: (modelId) => models.get(modelId) })) {
  const document = await library.registerPackage(EXPANSION_FILES.catalog, expansion.loader);
  packages.push({ packageId: document.packageId, name: document.package, version: document.catalogVersion, components: document.components.length, folder: expansion.folder });
  for (const entry of document.components) {
    entries.push({ entry, packageId: document.packageId, binding: expansion.bindings.get(entry.id), packageFootprints: expansion.footprints, family: expansion.families.get(entry.id) ?? null, partData: expansion.partData?.get(entry.id) ?? null });
  }
}

const components = [];
for (const { entry, packageId, binding, packageFootprints, family, partData } of entries) {
  const definition = await library.getDefinition(entry.id);

  const model3d = {
    status: definition.capabilities.visualModel !== 'available' ? 'none' : definition.validation.status === 'validated' ? 'validated' : 'available',
    pinMapping: definition.validation.pinMappingSource,
    dimensions: definition.physical.dimensionVerification,
    triangles: definition.modelStats.triangles,
  };

  let simulation = { status: 'none' };
  if (binding?.simulation?.kind === 'connectivity') {
    simulation = { status: 'connectivity', ...(family ? { origin: 'family', family } : {}) };
  } else if (binding?.simulation?.kind === 'model') {
    const model = models.get(binding.simulation.modelId);
    if (!model) throw new Error(`${entry.id}: the simulation model "${binding.simulation.modelId}" does not exist`);
    simulation = {
      status: SIMULATION_READY.has(model.capability) ? model.capability : 'none',
      modelId: model.modelId,
      domain: model.domain,
      simulatedParameters: Object.keys(binding.simulation.parameters ?? {}).sort(),
      environmentInputs: Object.keys(binding.simulation.environment ?? {}).sort(),
      // A family binding: the model is that of the family, the values are those of an unverified package -
      // unless a part-specific rule took the model's values from the manufacturer's datasheet.
      ...(family ? { origin: 'family', family, partData: partData === 'datasheet' ? 'datasheet' : 'unverified' } : {}),
      ...(binding.simulation.note ? { note: binding.simulation.note } : {}),
    };
  }

  let schematic = { status: 'none' };
  if (binding?.schematic) {
    const symbol = symbols.getSymbol(binding.schematic.symbolId);
    if (!symbol) throw new Error(`${entry.id}: the schematic symbol "${binding.schematic.symbolId}" does not exist`);
    schematic = {
      status: symbol.verification?.status === 'datasheet' ? 'datasheet' : symbol.verification?.status === 'generic' ? 'generic' : 'unverified',
      symbolId: symbol.id,
      ...(binding.schematic.note ? { note: binding.schematic.note } : {}),
    };
  }

  let pcb = { status: 'none' };
  if (binding?.pcb) {
    const builtin = footprints.get(binding.pcb.footprintId);
    const footprint = builtin ?? packageFootprints?.get(binding.pcb.footprintId);
    if (!footprint) throw new Error(`${entry.id}: the footprint "${binding.pcb.footprintId}" does not exist`);
    const verified = footprint.verification?.status === 'verified';
    pcb = {
      status: !verified ? 'unverified' : binding.pcb.match === 'exact' ? 'verified' : 'compatible',
      footprintId: footprint.id,
      match: binding.pcb.match,
      landPattern: verified ? 'verified' : 'unverified',
      // A land pattern the package generated from its 3D models, not one of the editors' library.
      ...(builtin ? {} : { origin: 'generated' }),
      ...(binding.pcb.note ? { note: binding.pcb.note } : {}),
    };
  }

  // What the 3D view does with the model beyond showing it, from the definition the engine receives.
  const engine = engineExtension(definition);
  const bindings = engine.visualBindings ?? [];
  const simulated = SIMULATION_READY.has(simulation.status);
  const controls = (engine.controls ?? []).map((control) => ({ parameter: control.property, action: control.action, part: control.node }));
  const operable = new Set(controls.map((control) => control.part));
  // Parts of the model that are separate and movable but that nothing in the application operates:
  // the reset button of a board without a model of the reset, the free end of a flying lead.
  // Parts the circuit moves (the horn of a servo, the shaft of a motor) are no controls and are not counted here.
  const notOperable =
    definition.category === 'output'
      ? []
      : definition.interactiveParts.filter((part) => !operable.has(part.node) && part.kind !== 'free-end' && part.kind !== 'rotary-continuous').map((part) => part.node);
  const screenType = typeof definition.extensions.display?.type === 'string' ? definition.extensions.display.type : null;
  const screen = screenType === null ? null : { type: screenType, drawn: DRAWN_SCREENS.has(screenType) && simulated };
  const lights = bindings.filter((binding) => binding.kind === 'emissive').length;
  const movingParts = new Set(bindings.filter((binding) => binding.kind === 'translate' || binding.kind === 'rotate').map((binding) => binding.node)).size;
  const interaction = {
    status: controls.length > 0 || screen?.drawn ? 'interactive' : simulated && (lights > 0 || movingParts > 0) ? 'animated' : 'static',
    controls,
    ...(screen ? { screen } : {}),
    lights: simulated ? lights : 0,
    movingParts: simulated || controls.length > 0 ? movingParts : 0,
    ...(notOperable.length > 0 ? { notOperable: [...new Set(notOperable)] } : {}),
  };

  components.push({
    id: entry.id,
    package: packageId,
    name: definition.names,
    category: contractCategory(definition),
    libraryCategory: definition.category,
    role: binding?.role ?? 'part',
    support: { model3d: model3d.status, simulation: simulation.status, schematic: schematic.status, pcb: pcb.status, ...(simulation.partData === 'datasheet' ? { simulationData: 'datasheet' } : {}) },
    model3d,
    simulation,
    schematic,
    pcb,
    interaction,
  });
}

const count = (predicate) => components.filter(predicate).length;
const tally = (select) => {
  const result = {};
  for (const component of components) result[select(component)] = (result[select(component)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(result).sort());
};
/** The same figures for the components of one package (or of all, without a package). */
const figures = (list) => ({
  components: list.length,
  model3dValidated: list.filter((component) => component.support.model3d === 'validated').length,
  simulationSupported: list.filter((component) => SIMULATION_READY.has(component.support.simulation)).length,
  simulationConnectivityOnly: list.filter((component) => component.support.simulation === 'connectivity').length,
  simulationFamilyModels: list.filter((component) => component.simulation.origin === 'family' && SIMULATION_READY.has(component.support.simulation)).length,
  schematicSymbols: list.filter((component) => component.support.schematic !== 'none').length,
  schematicBlockSymbols: list.filter((component) => component.support.schematic === 'none' && component.role === 'part').length,
  pcbFootprints: list.filter((component) => component.support.pcb !== 'none').length,
  pcbFootprintsVerified: list.filter((component) => component.support.pcb === 'verified').length,
  pcbFootprintsGenerated: list.filter((component) => component.pcb.origin === 'generated').length,
  parts: list.filter((component) => component.role === 'part').length,
  prototyping: list.filter((component) => component.role === 'prototyping').length,
  pinMappingRequiresValidation: list.filter((component) => component.model3d.pinMapping === 'requires-validation').length,
});
const summary = {
  components: components.length,
  packages: packages.map((entry) => ({ ...entry, ...figures(components.filter((component) => component.package === entry.packageId)) })),
  model3dValidated: count((component) => component.support.model3d === 'validated'),
  simulationSupported: count((component) => ['validated-full', 'validated-simplified', 'experimental'].includes(component.support.simulation)),
  simulationValidated: count((component) => ['validated-full', 'validated-simplified'].includes(component.support.simulation)),
  simulationConnectivityOnly: count((component) => component.support.simulation === 'connectivity'),
  // Parts simulated by the model of their family, with the values of a package whose data is not verified.
  simulationFamilyModels: count((component) => component.simulation.origin === 'family' && SIMULATION_READY.has(component.support.simulation)),
  simulationByFamily: Object.fromEntries(
    Object.entries(
      components.reduce((result, component) => {
        if (component.simulation.family) result[component.simulation.family] = (result[component.simulation.family] ?? 0) + 1;
        return result;
      }, {}),
    ).sort(),
  ),
  schematicSymbols: count((component) => component.support.schematic !== 'none'),
  schematicBlockSymbols: count((component) => component.support.schematic === 'none' && component.role === 'part'),
  pcbFootprints: count((component) => component.support.pcb !== 'none'),
  pcbFootprintsVerified: count((component) => component.support.pcb === 'verified'),
  pcbFootprintsGenerated: count((component) => component.pcb.origin === 'generated'),
  byModel3d: tally((component) => component.support.model3d),
  bySimulation: tally((component) => component.support.simulation),
  bySchematic: tally((component) => component.support.schematic),
  byPcb: tally((component) => component.support.pcb),
  byInteraction: tally((component) => component.interaction.status),
  operableControls: components.reduce((total, component) => total + component.interaction.controls.length, 0),
  screensDrawn: count((component) => component.interaction.screen?.drawn === true),
  screensNotDrawn: count((component) => component.interaction.screen !== undefined && component.interaction.screen.drawn !== true),
  librariesOfTheModules: {
    simulationModels: models.list().length,
    simulationModelsReady: models.list().filter((model) => SIMULATION_READY.has(model.capability)).length,
    schematicSymbols: symbols.listSymbols().length,
    pcbFootprints: footprints.list().length,
    pcbFootprintsVerified: footprints.list().filter((footprint) => footprint.verification?.status === 'verified').length,
  },
};

const text = `${JSON.stringify(
  {
    schemaVersion: '1.0.0',
    generatedBy: 'scripts/generate-support-matrix.mjs',
    legend: {
      model3d: { validated: 'GLB geometry and pin anchors match the metadata (automated check of the library)', available: 'model present, not validated', none: 'no model' },
      simulation: {
        'validated-full': 'model validated against analytic results',
        'validated-simplified': 'simplified educational model, validated within its stated limits',
        experimental: 'model present, not validated',
        connectivity: 'pure conductor: internal connections only, no behaviour',
        none: 'not simulated: treated as an open circuit, with a warning',
        origin: '"family": the binding was derived from the family of the part (expansion packages); the capability is that of the family model',
        partData: '"unverified": the values the model receives (gain, on-resistance, output voltage ...) come from a package whose technical data has not been compared with the makers\' documents; "datasheet": a part-specific rule took the model\'s values from the manufacturer\'s datasheet (the binding note names the document and says whether the pin table was compared)',
      },
      schematic: { datasheet: 'pin numbers compared with the manufacturer document', generic: 'generic symbol without manufacturer-specific pins', unverified: 'pin mapping not re-checked', none: 'no symbol' },
      interaction: {
        interactive: 'parts of the model are operated with the pointer in the 3D view, or its screen shows simulation results',
        animated: 'lights or moving parts follow the simulation; nothing is operated by hand',
        static: 'a still model: nothing moves, lights up or is operated',
        'screen.drawn': 'false: the model has a screen but the application has no model of what it would show (the screen stays dark)',
        notOperable: 'separate parts of the model without a parameter behind them (they cannot be pressed or turned)',
      },
      pcb: {
        verified: 'verified land pattern of exactly this package',
        compatible: 'verified land pattern of a compatible package, difference stated',
        unverified: 'land pattern not verified against a manufacturer drawing',
        none: 'no footprint: the part cannot be placed on a board',
      },
    },
    summary,
    components,
  },
  null,
  2,
)}\n`;

if (check) {
  const current = existsSync(output) ? readFileSync(output, 'utf8') : null;
  if (current !== text) {
    console.error('[matrix] COMPONENT_SUPPORT_MATRIX.json is out of date. Run "npm run matrix".');
    process.exit(1);
  }
  console.log('[matrix] COMPONENT_SUPPORT_MATRIX.json is up to date');
} else {
  writeFileSync(output, text, 'utf8');
  console.log(`[matrix] ${components.length} components: ${JSON.stringify({ ...summary, librariesOfTheModules: undefined, byModel3d: undefined })}`);
}
