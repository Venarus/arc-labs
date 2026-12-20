#!/usr/bin/env node
/**
 * Component development inventory.
 *
 * Writes one record per library component (core library + expansion packages) to
 *   inventory/COMPONENT_INVENTORY.json   every field, pins with positions and contact sizes
 *   inventory/COMPONENT_INVENTORY.csv    one row per component, for spreadsheets
 *   inventory/DATASHEET_REFERENCES.csv   every document a definition or a review cites
 *   inventory/INVENTORY_SUMMARY.md       counts, status distribution, gap lists
 *
 * Sources (nothing here is typed in by hand except the review ledger):
 *   - the component definitions (packages/components/assets/metadata, expansions/<pkg>/metadata)
 *   - COMPONENT_SUPPORT_MATRIX.json (generated from the bindings and the module libraries)
 *   - inventory/component-reviews.json: the per-component reviews of the development programme,
 *     each with the documents it checked and what it verified
 *
 * The development status is DERIVED from evidence by the rules in `deriveStatus` (documented in
 * inventory/README.md). A component never reaches a level because it exists in the library.
 *
 *   node scripts/generate-inventory.mjs           write the files
 *   node scripts/generate-inventory.mjs --check   fail when the files are not up to date
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'inventory');
const check = process.argv.includes('--check');

const STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'MODEL_CREATED', 'ELECTRICAL_MODEL_CREATED', 'INTEGRATION_TESTED', 'DATASHEET_VERIFIED', 'COMPLETE'];

/* ------------------------------------------------------------------ inputs */

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const matrix = readJson(join(root, 'COMPONENT_SUPPORT_MATRIX.json'));
const reviewLedger = existsSync(join(out, 'component-reviews.json')) ? readJson(join(out, 'component-reviews.json')) : { reviews: [] };
const reviews = new Map();
for (const review of reviewLedger.reviews) {
  if (reviews.has(review.componentId)) throw new Error(`component-reviews.json: two reviews for ${review.componentId}; merge them`);
  reviews.set(review.componentId, review);
}

const componentsRoot = join(root, 'packages', 'components');
const definitionSources = [];
// Asset paths of a definition are relative to its library folder: packages/components for the
// core library ("assets/models/x.glb", "blender/source/x.blend"), expansions/<pkg> for a package.
for (const file of readdirSync(join(componentsRoot, 'assets', 'metadata')).filter((name) => name.endsWith('.json')).sort()) {
  definitionSources.push({ library: 'core', folder: componentsRoot, path: join(componentsRoot, 'assets', 'metadata', file) });
}
const expansionsRoot = join(componentsRoot, 'expansions');
for (const pkg of readdirSync(expansionsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()) {
  const metadata = join(expansionsRoot, pkg, 'metadata');
  if (!existsSync(metadata)) continue;
  for (const file of readdirSync(metadata).filter((name) => name.endsWith('.json')).sort()) {
    definitionSources.push({ library: `expansion:${pkg}`, folder: join(expansionsRoot, pkg), path: join(metadata, file) });
  }
}

const matrixById = new Map(matrix.components.map((entry) => [entry.id, entry]));
for (const review of reviews.values()) {
  if (!matrixById.has(review.componentId)) throw new Error(`component-reviews.json names an unknown component: ${review.componentId}`);
}

/* ------------------------------------------------------------------ test coverage by construction */

/**
 * Automated suites that iterate over components. Only suites that visit EVERY component of the
 * set named here are listed; the condition reproduces the set from the matrix.
 */
const SUITES = [
  { id: 'components/assets', file: 'packages/components/tests', applies: (c) => c.package === 'notreda.core-library', what: 'GLB, metadata and pin anchors of every core model' },
  { id: 'int/shading-seams', file: 'tests/integration/shading-seams.test.ts', applies: () => true, what: 'every library model through the 3D shading pipeline' },
  { id: 'int/eda-library', file: 'tests/integration/eda-library.test.ts', applies: (c) => c.package === 'notreda.core-library' && c.role === 'part', what: 'symbol and footprint of every core part' },
  { id: 'int/simulation-bindings', file: 'tests/integration/simulation-bindings.test.ts', applies: (c) => c.package === 'notreda.core-library' && c.support.simulation !== 'none', what: 'simulation binding of every bound core component' },
  { id: 'acc/model-placement', file: 'tests/accuracy/model-placement.test.ts', applies: (c) => c.package === 'notreda.core-library' && c.support.pcb !== 'none' && c.role === 'part', what: 'model pins on footprint pads (core)' },
  { id: 'int/expansion-library', file: 'tests/integration/expansion-library.test.ts', applies: (c) => c.package !== 'notreda.core-library', what: 'every expansion definition against the shared contract' },
  { id: 'int/expansion-3d', file: 'tests/integration/expansion-3d.test.ts', applies: (c) => c.package !== 'notreda.core-library', what: 'every expansion model through the asset pipeline; breadboard seating of compatible parts' },
  { id: 'int/expansion-eda', file: 'tests/integration/expansion-eda.test.ts', applies: (c) => c.package !== 'notreda.core-library' && c.role === 'part', what: 'symbol, footprint, board transfer and 3D PCB of every expansion part' },
  { id: 'int/expansion-simulation', file: 'tests/integration/expansion-simulation*.test.ts', applies: (c) => c.package !== 'notreda.core-library', what: 'family binding, reference circuit of its family, or reported as unsupported' },
  { id: 'int/interactive-parts', file: 'tests/integration/interactive-parts.test.ts', applies: (c) => c.interaction?.status === 'interactive' || c.interaction?.status === 'animated', what: 'operable controls and simulation-driven visuals' },
];

/* ------------------------------------------------------------------ helpers */

const round = (value, digits = 3) => (typeof value === 'number' ? Number(value.toFixed(digits)) : value);
const vector = (values) => (Array.isArray(values) ? values.map((value) => round(value, 3)) : null);

/** Parts that have no electrical function: an electrical model is not applicable. */
function hasNoElectricalFunction(definition, entry) {
  const group = definition.classification?.group?.id ?? '';
  return entry.support.simulation === 'none' && ['heat-sinks', 'soldering-equipment'].includes(group);
}

/** Uses of a cited document that concern electrical data (not only geometry). */
const ELECTRICAL_USES = new Set(['ratings', 'characteristics', 'current-rating', 'electrical-groups', 'rail-continuity', 'pin-functions', 'contact-functions', 'trimmer-functions', 'led-wiring', 'pin-nets', 'interface']);

/**
 * How far the electrical data of a definition was compared with documents:
 *  verified          a manufacturer document was read for its electrical data (datasheet-read)
 *  cross-checked     only compared with secondary sources (web-crosscheck)
 *  engineering-knowledge   neither
 *  pending-review    expansion package data, marked by the package itself as not reviewed
 */
function technicalDataOf(definition, expansion) {
  if (expansion) return definition.extensions?.source?.technicalVerification === 'pending_review' ? 'pending-review' : 'unverified';
  const references = definition.references ?? [];
  if (references.some((reference) => reference.verification === 'datasheet-read' && (reference.usedFor ?? []).some((use) => ELECTRICAL_USES.has(use)))) return 'verified';
  if (references.some((reference) => reference.verification === 'web-crosscheck')) return 'cross-checked';
  return 'engineering-knowledge';
}

function referencesOf(definition, review) {
  const list = [];
  for (const reference of definition.references ?? []) {
    list.push({ title: reference.title ?? null, publisher: reference.publisher ?? null, url: reference.url ?? null, usedFor: reference.usedFor ?? [], verification: reference.verification ?? null, origin: 'definition' });
  }
  for (const source of review?.sources ?? []) {
    list.push({ title: source.title, publisher: source.publisher ?? null, url: source.url ?? null, usedFor: source.usedFor ?? [], verification: 'datasheet-read', revision: source.revision ?? null, origin: 'review' });
  }
  return list;
}

/**
 * Development status from evidence. Each level requires the previous one.
 *
 *  MODEL_CREATED             a GLB model exists and passed the automated geometry/anchor validation
 *  ELECTRICAL_MODEL_CREATED  the part has electrical behaviour in the simulator (validated, family or
 *                            experimental model, or connectivity for pure conductors) - or it has
 *                            no electrical function at all (documented as not applicable)
 *  INTEGRATION_TESTED        it is usable in every workspace it belongs to (schematic symbol and PCB
 *                            footprint unless it is prototyping-only) and automated suites exercise it
 *  DATASHEET_VERIFIED        pin mapping AND the electrical data the simulator uses were compared with
 *                            manufacturer documents (definition: datasheet-read; or a programme review)
 *  COMPLETE                  additionally: dimensions verified, simulation model validated (not
 *                            experimental, not unverified family data), verified symbol and footprint
 *                            where they apply, and operable/animated where the part has controls or
 *                            moving parts
 *
 * IN_PROGRESS marks a component under active review in the programme that has not yet reached the
 * level its review targets. NOT_STARTED is used only for a component without a validated model.
 */
function deriveStatus(record, entry, definition, review) {
  const reasons = [];
  const gaps = [];
  if (record.model3d.status !== 'validated') {
    gaps.push('3D model missing or not validated');
    return { status: review ? 'IN_PROGRESS' : 'NOT_STARTED', reasons, gaps };
  }
  let status = 'MODEL_CREATED';
  reasons.push('validated GLB model');

  const electricalNa = record.electrical.status === 'not-applicable';
  const electricalOk = electricalNa || ['validated-full', 'validated-simplified', 'experimental', 'connectivity'].includes(record.electrical.status);
  if (!electricalOk) {
    gaps.push(record.electrical.status === 'none' ? 'no simulation model (open circuit in simulation)' : `simulation: ${record.electrical.status}`);
    return finish(status);
  }
  status = 'ELECTRICAL_MODEL_CREATED';
  reasons.push(electricalNa ? 'no electrical function (model not applicable)' : `simulation ${record.electrical.status}${record.electrical.origin ? ` (${record.electrical.origin})` : ''}`);

  const prototyping = entry.role === 'prototyping';
  const schematicOk = prototyping || record.schematic.status !== 'none';
  const pcbOk = prototyping || record.pcb.status !== 'none';
  if (!schematicOk) gaps.push('no schematic symbol');
  if (!pcbOk) gaps.push('no PCB footprint');
  if (record.tests.length === 0) gaps.push('no automated suite covers it');
  if (!schematicOk || !pcbOk || record.tests.length === 0) return finish(status);
  status = 'INTEGRATION_TESTED';
  reasons.push('symbol/footprint available where applicable; covered by automated suites');

  const pinVerified = record.datasheet.pinMapping === 'datasheet-read' || record.datasheet.pinMapping === 'by-construction' || review?.verified?.pinMapping === true;
  const dataVerified = (record.datasheet.technicalData === 'verified') || review?.verified?.electricalData === true;
  if (!pinVerified) gaps.push(`pin mapping not compared with a manufacturer document (${record.datasheet.pinMapping})`);
  if (!dataVerified) gaps.push(`electrical data not verified (${record.datasheet.technicalData})`);
  if (!pinVerified || !dataVerified) return finish(status);
  status = 'DATASHEET_VERIFIED';
  reasons.push('pin mapping and electrical data compared with manufacturer documents');

  const dimensionsOk = ['datasheet-read', 'web-crosscheck'].includes(record.physical.dimensionVerification) || review?.verified?.dimensions === true;
  const simulationOk = electricalNa || record.electrical.status === 'connectivity' || (['validated-full', 'validated-simplified'].includes(record.electrical.status) && (record.electrical.partData !== 'unverified' || review?.verified?.electricalData === true));
  const symbolOk = prototyping || record.schematic.status === 'datasheet' || record.schematic.status === 'not-applicable';
  const footprintOk = prototyping || record.pcb.status === 'verified' || (record.pcb.status === 'compatible' && record.pcb.offBoard === true);
  const needsInteraction = record.interaction.expected !== null;
  const interactionOk = !needsInteraction || record.interaction.status !== 'static';
  if (!dimensionsOk) gaps.push(`dimensions ${record.physical.dimensionVerification}`);
  if (!simulationOk) gaps.push('simulation model not validated with verified part data');
  if (!symbolOk) gaps.push(`schematic symbol ${record.schematic.status} (not datasheet-verified)`);
  if (!footprintOk) gaps.push(`footprint ${record.pcb.status}`);
  if (!interactionOk) gaps.push(`${record.interaction.expected} but static in 3D`);
  if (dimensionsOk && simulationOk && symbolOk && footprintOk && interactionOk) {
    status = 'COMPLETE';
    reasons.push('dimensions, model, symbol, footprint and interaction verified');
  }
  return finish(status);

  function finish(level) {
    if (review && review.targetStatus && STATUSES.indexOf(level) < STATUSES.indexOf(review.targetStatus)) {
      return { status: 'IN_PROGRESS', reachedLevel: level, reasons, gaps };
    }
    return { status: level, reachedLevel: level, reasons, gaps };
  }
}

/** What a component of this kind is expected to do in the 3D view, or null. */
function expectedInteraction(definition, entry) {
  const group = definition.classification?.group?.id ?? '';
  const text = `${definition.names?.en ?? ''} ${group} ${definition.category ?? ''}`.toLowerCase();
  if (/push.?button|tactile|toggle|slide switch|rocker|dip.?switch|rotary encoder|potentiometer|trimmer|trimpot|joystick|keypad/.test(text) && entry.role === 'part') return 'operable control';
  if (/servo|dc motor|gear motor|stepper motor|vibration motor|fan\b/.test(text)) return 'moving part driven by the simulation';
  if (/\bled\b|light.emitting|seven.segment|7-segment|lcd|oled|display/.test(text) && !/driver|controller/.test(text)) return 'light or screen driven by the simulation';
  return null;
}

/* ------------------------------------------------------------------ records */

const records = [];
for (const source of definitionSources) {
  const definition = readJson(source.path);
  const entry = matrixById.get(definition.id);
  if (entry === undefined) throw new Error(`${definition.id} is not in COMPONENT_SUPPORT_MATRIX.json; run npm run matrix`);
  const review = reviews.get(definition.id);
  const expansion = source.library.startsWith('expansion:');
  const blend = definition.assets?.blendSource ? join(source.folder, definition.assets.blendSource) : null;
  const pinMapping = expansion ? 'requires-validation' : definition.validation?.pinMappingSource ?? 'unknown';
  const technicalData = technicalDataOf(definition, expansion);

  const electricalNa = entry.support.simulation === 'none' && hasNoElectricalFunction(definition, entry);
  const record = {
    id: definition.id,
    library: source.library,
    name: definition.names,
    category: entry.category,
    group: definition.classification?.group?.id ?? definition.category ?? null,
    manufacturer: definition.variant?.manufacturer ?? null,
    partNumber: definition.variant?.partNumber ?? null,
    physicalPackage: definition.variant?.package ?? definition.pcb?.packageName ?? null,
    mounting: {
      type: definition.mounting?.type ?? null,
      breadboardCompatible: definition.mounting?.breadboardCompatible === true,
      straddlesCentreChannel: definition.mounting?.placement?.straddlesCentreChannel ?? null,
      pinPitchMm: definition.mounting?.pinPitchMm ?? null,
      rowSpacingMm: definition.mounting?.rowSpacingMm ?? null,
    },
    physical: {
      sizeMm: definition.physical?.size ? { x: round(definition.physical.size.x), y: round(definition.physical.size.y), z: round(definition.physical.size.z) } : null,
      dimensionSource: definition.physical?.dimensionSource ?? null,
      dimensionVerification: definition.physical?.dimensionVerification ?? 'unknown',
    },
    pinCount: definition.pins.length,
    pins: definition.pins.map((pin) => {
      const point = pin.connectionPoints?.[0];
      return {
        id: pin.id,
        number: pin.number ?? null,
        name: pin.name,
        function: pin.displayName?.en ?? pin.displayName?.tr ?? pin.name,
        electricalType: pin.electricalType ?? null,
        positionMm: vector(point?.position),
        direction: vector(point?.direction),
        connector: point?.connector ?? null,
        contact: point?.contact ? { shape: point.contact.shape ?? null, sizeMm: vector(point.contact.sizeMm), lengthMm: round(point.contact.lengthMm ?? null) } : null,
      };
    }),
    internalConnections: definition.internalConnections ?? [],
    model3d: {
      status: entry.support.model3d,
      file: definition.assets?.model ?? null,
      triangles: entry.model3d?.triangles ?? null,
      pinAnchors: entry.model3d?.pinMapping ?? null,
    },
    blenderSource: { status: blend && existsSync(blend) ? 'present' : 'absent', path: blend && existsSync(blend) ? relative(root, blend).replaceAll('\\', '/') : null },
    electrical: {
      status: electricalNa ? 'not-applicable' : entry.support.simulation,
      modelId: entry.simulation?.modelId ?? null,
      origin: entry.simulation?.origin ?? null,
      family: entry.simulation?.family ?? null,
      partData: entry.simulation?.partData ?? null,
    },
    // A part without a bound symbol is drawn with a block symbol generated from its pins
    // (KNOWN_LIMITATIONS §2, §4); prototyping parts are not drawn in the schematic at all.
    schematic: { status: entry.role === 'prototyping' ? 'not-applicable' : entry.support.schematic === 'none' ? 'generated-block' : entry.support.schematic, symbolId: entry.schematic?.symbolId ?? null },
    pcb: { status: entry.role === 'prototyping' ? 'not-applicable' : entry.support.pcb, footprintId: entry.pcb?.footprintId ?? null, match: entry.pcb?.match ?? null, origin: entry.pcb?.origin ?? null, offBoard: entry.support.pcb === 'compatible' },
    interaction: { status: entry.interaction?.status ?? 'static', controls: entry.interaction?.controls?.length ?? 0, expected: expectedInteraction(definition, entry) },
    datasheet: { pinMapping, technicalData, references: referencesOf(definition, review) },
    tests: SUITES.filter((suite) => suite.applies(entry)).map((suite) => suite.id),
    review: review ? { date: review.date, scope: review.scope, verified: review.verified, targetStatus: review.targetStatus ?? null, notes: review.notes ?? null } : null,
  };
  const derived = deriveStatus(record, entry, definition, review);
  record.status = derived.status;
  record.reachedLevel = derived.reachedLevel;
  record.statusReasons = derived.reasons;
  record.gaps = derived.gaps;
  records.push(record);
}

records.sort((a, b) => (a.library === b.library ? a.id.localeCompare(b.id) : a.library === 'core' ? -1 : b.library === 'core' ? 1 : a.library.localeCompare(b.library)));
if (records.length !== matrix.components.length) throw new Error(`inventory has ${records.length} records, the matrix ${matrix.components.length}`);

/* ------------------------------------------------------------------ outputs */

const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : Array.isArray(value) ? value.join('; ') : String(value);
  return /[",\n;]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const CSV_COLUMNS = [
  ['id', (r) => r.id],
  ['library', (r) => r.library],
  ['status', (r) => r.status],
  ['name_en', (r) => r.name?.en ?? ''],
  ['name_tr', (r) => r.name?.tr ?? ''],
  ['category', (r) => r.category],
  ['group', (r) => r.group],
  ['manufacturer', (r) => r.manufacturer],
  ['part_number', (r) => r.partNumber],
  ['package', (r) => r.physicalPackage],
  ['mounting', (r) => r.mounting.type],
  ['breadboard_compatible', (r) => r.mounting.breadboardCompatible],
  ['pin_count', (r) => r.pinCount],
  ['pins', (r) => r.pins.map((pin) => `${pin.number ?? pin.id}:${pin.name}`)],
  ['size_mm', (r) => (r.physical.sizeMm ? `${r.physical.sizeMm.x}x${r.physical.sizeMm.y}x${r.physical.sizeMm.z}` : '')],
  ['dimension_verification', (r) => r.physical.dimensionVerification],
  ['model3d', (r) => r.model3d.status],
  ['blender_source', (r) => r.blenderSource.status],
  ['simulation', (r) => r.electrical.status],
  ['simulation_model', (r) => r.electrical.modelId],
  ['simulation_origin', (r) => r.electrical.origin],
  ['part_data', (r) => r.electrical.partData],
  ['schematic', (r) => r.schematic.status],
  ['pcb', (r) => r.pcb.status],
  ['footprint', (r) => r.pcb.footprintId],
  ['interaction', (r) => r.interaction.status],
  ['pin_mapping_verification', (r) => r.datasheet.pinMapping],
  ['technical_data', (r) => r.datasheet.technicalData],
  ['tests', (r) => r.tests],
  ['gaps', (r) => r.gaps],
];
const csv = [CSV_COLUMNS.map(([name]) => name).join(','), ...records.map((record) => CSV_COLUMNS.map(([, get]) => csvCell(get(record))).join(','))].join('\n') + '\n';

const referenceRows = [];
for (const record of records) {
  for (const reference of record.datasheet.references) {
    referenceRows.push([record.id, reference.origin, reference.publisher, reference.title, reference.url, reference.revision ?? '', reference.verification, reference.usedFor].map(csvCell).join(','));
  }
}
const referencesCsv = ['component_id,origin,publisher,title,url,revision,verification,used_for', ...referenceRows].join('\n') + '\n';

const count = (predicate) => records.filter(predicate).length;
const byStatus = Object.fromEntries(STATUSES.map((status) => [status, count((record) => record.status === status)]));
const libraryNames = [...new Set(records.map((record) => record.library))];
const table = (rows) => rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
const gapCounts = new Map();
for (const record of records) for (const gap of record.gaps) {
  const key = gap.replace(/\(.*\)$/, '').trim();
  gapCounts.set(key, (gapCounts.get(key) ?? 0) + 1);
}
const reviewed = records.filter((record) => record.review);

const summary = `# Component development inventory

Generated by \`npm run inventory\` (\`scripts/generate-inventory.mjs\`) from the component definitions,
\`COMPONENT_SUPPORT_MATRIX.json\` and the review ledger \`inventory/component-reviews.json\`. Do not edit by hand.
Status rules: \`inventory/README.md\`. Full records: \`COMPONENT_INVENTORY.json\` (pins with positions and
contact sizes), \`COMPONENT_INVENTORY.csv\`; cited documents: \`DATASHEET_REFERENCES.csv\`.

## Status distribution (${records.length} components)

${table([['Status', ...libraryNames, 'Total'], ['---', ...libraryNames.map(() => '---:'), '---:'], ...STATUSES.map((status) => [status, ...libraryNames.map((library) => String(count((record) => record.library === library && record.status === status))), String(byStatus[status])])])}

## Capabilities

${table([
  ['Capability', 'Value', 'Components'],
  ['---', '---', '---:'],
  ...['validated', 'available', 'none'].map((value) => ['3D model', value, String(count((record) => record.model3d.status === value))]).filter((row) => row[2] !== '0'),
  ...['present', 'absent'].map((value) => ['Blender source (.blend)', value, String(count((record) => record.blenderSource.status === value))]),
  ...[...new Set(records.map((record) => record.electrical.status))].sort().map((value) => ['Simulation', value, String(count((record) => record.electrical.status === value))]),
  ['Simulation', 'family model with unverified part data', String(count((record) => record.electrical.partData === 'unverified'))],
  ...[...new Set(records.map((record) => record.schematic.status))].sort().map((value) => ['Schematic symbol', value, String(count((record) => record.schematic.status === value))]),
  ...[...new Set(records.map((record) => record.pcb.status))].sort().map((value) => ['PCB footprint', value, String(count((record) => record.pcb.status === value))]),
  ...[...new Set(records.map((record) => record.interaction.status))].sort().map((value) => ['3D interaction', value, String(count((record) => record.interaction.status === value))]),
  ['Breadboard', 'compatible', String(count((record) => record.mounting.breadboardCompatible))],
  ...[...new Set(records.map((record) => record.physical.dimensionVerification))].sort().map((value) => ['Dimensions', value, String(count((record) => record.physical.dimensionVerification === value))]),
  ...[...new Set(records.map((record) => record.datasheet.pinMapping))].sort().map((value) => ['Pin mapping', value, String(count((record) => record.datasheet.pinMapping === value))]),
])}

## Most frequent gaps (what keeps components from the next level)

${table([['Gap', 'Components'], ['---', '---:'], ...[...gapCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([gap, n]) => [gap, String(n)])])}

## Components reviewed in the development programme (${reviewed.length})

${reviewed.length === 0 ? 'None yet.' : table([['Component', 'Date', 'Scope', 'Status', 'Remaining gaps'], ['---', '---', '---', '---', '---'], ...reviewed.map((record) => [record.id, record.review.date, record.review.scope.join(', '), record.status, record.gaps.join('; ') || '—'])])}

## Components without a simulation model (${count((record) => record.electrical.status === 'none')})

${table([['Group', 'Components'], ['---', '---:'], ...[...Object.entries(records.filter((record) => record.electrical.status === 'none').reduce((acc, record) => ({ ...acc, [record.group ?? '?']: (acc[record.group ?? '?'] ?? 0) + 1 }), {}))].sort((a, b) => b[1] - a[1]).map(([group, n]) => [group, String(n)])])}
`;

const outputs = new Map([
  ['COMPONENT_INVENTORY.json', `${JSON.stringify({ schemaVersion: '1.0.0', generatedBy: 'scripts/generate-inventory.mjs', statuses: STATUSES, suites: SUITES.map(({ id, file, what }) => ({ id, file, what })), summary: { components: records.length, byStatus }, components: records }, null, 1)}\n`],
  ['COMPONENT_INVENTORY.csv', csv],
  ['DATASHEET_REFERENCES.csv', referencesCsv],
  ['INVENTORY_SUMMARY.md', summary],
]);

let stale = 0;
mkdirSync(out, { recursive: true });
for (const [name, content] of outputs) {
  const path = join(out, name);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (current === content) continue;
  if (check) {
    console.error(`[inventory] ${name} is not up to date`);
    stale++;
  } else {
    writeFileSync(path, content);
  }
}
if (check && stale > 0) process.exit(1);
console.log(`[inventory] ${records.length} components: ${STATUSES.map((status) => `${status} ${byStatus[status]}`).join(', ')}${check ? ' (up to date)' : ''}`);
