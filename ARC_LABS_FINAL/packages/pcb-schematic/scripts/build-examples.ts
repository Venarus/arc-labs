/**
 * Builds the example projects into /examples.
 *
 *   npm run examples
 *
 * For every example the script checks, and refuses to write the example when
 * a check fails:
 *   - the derived nets equal the intended connectivity of the definition,
 *   - the electrical rule check reports no errors,
 *   - the autorouter routed every connection it was asked to route,
 *   - the design rule check reports no errors and no unrouted connection,
 *   - every exported Gerber / drill file passes the built-in structural check
 *     AND is re-read by the independent `gerber-parser` package,
 *   - `pcb-stackup` (another independent implementation) renders the files to
 *     a board of exactly the outline size,
 *   - silkscreen stays inside the board outline.
 * The numbers written into the example folders are the measured results.
 *
 * `buildExampleArtifacts` returns the files of one example without touching the
 * disk; tests/examples.test.ts uses it to prove that the committed /examples
 * folder is exactly what this script generates.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasStaleZones } from '../src/copper-zones/zoneFill';
import type { ManufacturingPackage } from '../src/export/manufacturing';
import { isSafeRelativeName } from '../src/export/paths';
import { generateNetlist } from '../src/netlist/netlist';
import { boardBounds } from '../src/pcb/model';
import { layerStrokes } from '../src/pcb/silk';
import { serializeProject } from '../src/shared/validate';
import { compareNets, EXAMPLES, type ExampleDefinition } from './examples/definitions';

const require = createRequire(import.meta.url);
const gerberParser = require('gerber-parser') as (options: { filetype: 'gerber' | 'drill' }) => {
  on(event: 'warning', listener: (warning: { message: string; line: number }) => void): void;
  parseSync(text: string): Array<{ type: string; op?: string }>;
};

const pcbStackup = require('pcb-stackup') as (layers: Array<{ filename: string; gerber: string }>) => Promise<{
  top: { width: number; height: number; units: string };
  bottom: { width: number; height: number; units: string };
  layers: Array<{ filename: string; type: string | null; side: string | null }>;
}>;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// A zip archive stores local times. The examples are built with the time zone they were first built in,
// so that they come out the same, byte for byte, on every computer.
process.env.TZ = 'Europe/Istanbul';
const OUT = join(ROOT, 'examples');
export const EXAMPLE_CREATION_DATE = '2026-12-02T00:00:00Z';

export interface ExampleArtifact {
  /** Path relative to the example folder, with forward slashes. */
  path: string;
  content: string | Uint8Array;
}

export interface ExampleArtifacts {
  files: ExampleArtifact[];
  summary: Record<string, unknown>;
}

export interface StackupCheck {
  renderer: string;
  units: string;
  widthMm: number;
  heightMm: number;
  expectedWidthMm: number;
  expectedHeightMm: number;
  /** Layer type / side that the renderer derived from every file name. */
  layers: Array<{ file: string; type: string | null; side: string | null }>;
  ok: boolean;
}

/** Renders the fabrication files with pcb-stackup and compares the board size with the document. */
async function independentStackup(pack: ManufacturingPackage): Promise<StackupCheck> {
  const fabrication = pack.files.filter((file) => file.kind === 'gerber' || file.kind === 'drill');
  const stackup = await pcbStackup(fabrication.map((file) => ({ filename: file.name, gerber: file.content })));
  const scale = stackup.top.units === 'in' ? 25.4 : 1;
  const widthMm = Number((stackup.top.width * scale).toFixed(4));
  const heightMm = Number((stackup.top.height * scale).toFixed(4));
  const { widthMm: expectedWidthMm, heightMm: expectedHeightMm } = pack.report.board;
  const layers = stackup.layers.map((layer) => ({ file: layer.filename, type: layer.type, side: layer.side }));
  const ok =
    Math.abs(widthMm - expectedWidthMm) < 0.001 &&
    Math.abs(heightMm - expectedHeightMm) < 0.001 &&
    layers.length === fabrication.length &&
    layers.every((layer) => layer.type !== null);
  return { renderer: 'pcb-stackup 4.2.8', units: stackup.top.units, widthMm, heightMm, expectedWidthMm, expectedHeightMm, layers, ok };
}

interface IndependentCheck {
  file: string;
  parser: string;
  commands: number;
  flashes: number;
  draws: number;
  warnings: string[];
  ok: boolean;
}

/** Re-reads a generated file with gerber-parser (an independent implementation). */
function independentParse(pack: ManufacturingPackage): IndependentCheck[] {
  const checks: IndependentCheck[] = [];
  for (const file of pack.files) {
    if (file.kind !== 'gerber' && file.kind !== 'drill') {
      continue;
    }
    const warnings: string[] = [];
    let commands: Array<{ type: string; op?: string }> = [];
    let ok = true;
    try {
      const parser = gerberParser({ filetype: file.kind === 'drill' ? 'drill' : 'gerber' });
      parser.on('warning', (warning) => {
        // gerber-parser 4 predates Gerber X2 and reports the attribute blocks it skips; that is expected.
        if (!/%T[FAOD]|was not recognized and was ignored|zero suppression missing/.test(warning.message)) {
          warnings.push(`line ${warning.line}: ${warning.message}`);
        }
      });
      commands = parser.parseSync(file.content);
    } catch (error) {
      ok = false;
      warnings.push(error instanceof Error ? error.message : String(error));
    }
    const flashes = commands.filter((command) => command.type === 'op' && command.op === 'flash').length;
    const draws = commands.filter((command) => command.type === 'op' && command.op === 'int').length;
    const finished = commands.some((command) => command.type === 'done');
    checks.push({ file: file.name, parser: 'gerber-parser 4.2.7', commands: commands.length, flashes, draws, warnings, ok: ok && finished && warnings.length === 0 });
  }
  return checks;
}

function silkInsideBoard(example: ExampleDefinition, project: Parameters<typeof layerStrokes>[0], footprints: Parameters<typeof layerStrokes>[1]): string[] {
  const bounds = boardBounds(project.pcb);
  if (!bounds) {
    return ['no board outline'];
  }
  const problems: string[] = [];
  for (const side of ['top', 'bottom'] as const) {
    for (const stroke of layerStrokes(project, footprints, 'silk', side)) {
      const xs = [stroke.x1, stroke.x2];
      const ys = [stroke.y1, stroke.y2];
      if (Math.min(...xs) < bounds.minX || Math.max(...xs) > bounds.maxX || Math.min(...ys) < bounds.minY || Math.max(...ys) > bounds.maxY) {
        problems.push(`${example.id}: ${side} silkscreen leaves the board at (${stroke.x1.toFixed(2)}, ${stroke.y1.toFixed(2)})`);
        break;
      }
    }
  }
  return problems;
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Builds one example, runs every check and returns its files. Throws when a check fails. */
export async function buildExampleArtifacts(example: ExampleDefinition): Promise<ExampleArtifacts> {
  const { builder, routing, manual } = await example.build();
  const project = builder.project;
  const problems: string[] = [...compareNets(builder, example.expectedNets)];
  const erc = builder.erc();
  if (erc.errorCount > 0) {
    problems.push(`ERC reports ${erc.errorCount} errors`);
  }
  for (const result of routing) {
    if (result.status !== 'complete' && result.status !== 'nothing_to_route') {
      problems.push(`autorouter finished with status "${result.status}" (${result.stats.failedCount} failed)`);
    }
  }
  if (hasStaleZones(project, builder.footprints, builder.symbols)) {
    problems.push('zone fills are stale');
  }
  const drc = builder.drc();
  if (drc.errorCount > 0 || drc.unroutedCount > 0) {
    problems.push(`DRC reports ${drc.errorCount} errors and ${drc.unroutedCount} unrouted connections`);
  }
  const pack = builder.export({ creationDate: EXAMPLE_CREATION_DATE, zip: true });
  if (!pack.report.validation.allFilesPassed) {
    problems.push('built-in export verification failed');
  }
  const independent = independentParse(pack);
  for (const check of independent) {
    if (!check.ok) {
      problems.push(`independent parser rejected ${check.file}: ${check.warnings.join('; ')}`);
    }
  }
  const stackup = await independentStackup(pack);
  if (!stackup.ok) {
    problems.push(
      `pcb-stackup renders a ${stackup.widthMm} x ${stackup.heightMm} mm board instead of ${stackup.expectedWidthMm} x ${stackup.expectedHeightMm} mm, or could not identify a layer`,
    );
  }
  problems.push(...silkInsideBoard(example, project, builder.footprints));
  if (problems.length > 0) {
    throw new Error(`Example "${example.id}" failed its checks:\n  - ${problems.join('\n  - ')}`);
  }

  const files: ExampleArtifact[] = [];
  const add = (path: string, content: string | Uint8Array): void => {
    files.push({ path, content });
  };
  add('project.json', `${serializeProject(project)}\n`);
  add('netlist.json', jsonText(generateNetlist(project, builder.symbols, 'full')));
  add('erc.json', jsonText(erc));
  add('drc.json', jsonText(drc));
  const routingSummary = {
    unroutedConnections: drc.unroutedCount,
    manualTracks: manual.tracks,
    manualVias: manual.vias,
    tracks: project.pcb.tracks.length,
    vias: project.pcb.vias.length,
    zones: project.pcb.zones.map((zone) => ({ net: project.nets.find((net) => net.id === zone.netId)?.name ?? null, layer: zone.layer, islands: zone.fill?.polygons.length ?? 0 })),
    autorouter: routing.map((result) => ({
      status: result.status,
      connections: result.stats.connections,
      routed: result.stats.routedCount,
      failed: result.stats.failedCount,
      vias: result.stats.viaCount,
      totalLengthMm: Number(result.stats.totalLengthMm.toFixed(3)),
      gridMm: result.stats.gridMm,
    })),
  };
  add('routing.json', jsonText(routingSummary));
  for (const file of pack.files) {
    if (!isSafeRelativeName(file.name)) {
      throw new Error(`Unsafe export file name: ${file.name}`);
    }
    add(`manufacturing/${file.name}`, file.content);
  }
  if (pack.zip) {
    if (!isSafeRelativeName(pack.zipName)) {
      throw new Error(`Unsafe archive name: ${pack.zipName}`);
    }
    add(`manufacturing/${pack.zipName}`, pack.zip);
  }
  add('manufacturing/independent-validation.json', jsonText({ files: independent, stackup }));

  const unverified = pack.report.footprints.unverified;
  const readme = [
    `# ${example.title.en}`,
    '',
    `Turkish title: **${example.title.tr}**`,
    '',
    example.description,
    '',
    'Generated by `npm run examples` from `scripts/examples/definitions.ts`. Do not edit the files by hand; change the definition and regenerate.',
    '',
    '## Contents',
    '',
    '| File | Content |',
    '| --- | --- |',
    '| `project.json` | Complete project: components, nets, schematic document, PCB document |',
    '| `netlist.json` | Structured netlist (purpose "full") |',
    '| `erc.json` | Electrical rule check result |',
    '| `drc.json` | Design rule check result |',
    '| `routing.json` | Routing status and autorouter statistics |',
    '| `manufacturing/` | Gerber X2, Excellon/XNC, BOM, pick-and-place, export report, ZIP |',
    '| `manufacturing/independent-validation.json` | Result of re-reading every Gerber / drill file with `gerber-parser` and of rendering the set with `pcb-stackup` |',
    '',
    '## Measured status',
    '',
    '| Check | Result |',
    '| --- | --- |',
    `| Components / nets | ${project.components.length} / ${project.nets.length} |`,
    `| Intended netlist | matches (${Object.keys(example.expectedNets).length} nets compared pin by pin) |`,
    `| ERC | ${erc.errorCount} errors, ${erc.warningCount} warnings |`,
    `| Copper layers | ${project.pcb.stackup.copperLayers.length} (${project.pcb.stackup.copperLayers.join(', ')}) |`,
    `| Board | ${pack.report.board.widthMm} × ${pack.report.board.heightMm} mm, ${pack.report.board.thicknessMm} mm thick |`,
    `| Routing | ${project.pcb.tracks.length} track segments, ${project.pcb.vias.length} vias, ${project.pcb.zones.length} zones, ${drc.unroutedCount} unrouted connections |`,
    `| Autorouter | ${routing.map((result) => `${result.status}: ${result.stats.routedCount}/${result.stats.connections} connections`).join('; ')} |`,
    `| DRC | ${drc.errorCount} errors, ${drc.warningCount} warnings |`,
    `| Export files | ${pack.files.length} files, built-in structural check: ${pack.report.validation.allFilesPassed ? 'all passed' : 'FAILED'} |`,
    `| Independent parse | ${independent.filter((check) => check.ok).length}/${independent.length} Gerber / drill files accepted by gerber-parser |`,
    `| Independent render | pcb-stackup: ${stackup.widthMm} × ${stackup.heightMm} mm board from ${stackup.layers.length} identified layers (expected ${stackup.expectedWidthMm} × ${stackup.expectedHeightMm} mm) |`,
    `| Export report status | \`${pack.report.status}\`${pack.report.blockers.length > 0 ? ` – ${pack.report.blockers.join(' ')}` : ''} |`,
    `| Unverified footprints | ${unverified.length > 0 ? unverified.join(', ') : 'none'} |`,
    '',
    '## Limitations',
    '',
    ...[
      ...example.limitations,
      'The export files were checked structurally and re-read by an independent parser. They were NOT sent to or validated by a PCB manufacturer.',
      'Passing ERC and DRC is not a guarantee that the circuit works or that the board can be manufactured.',
      'Component values are plausible teaching values; the circuit was not simulated or built.',
    ].map((line) => `- ${line}`),
    '',
  ].join('\n');
  add('README.md', readme);

  const summary = {
    id: example.id,
    title: example.title,
    components: project.components.length,
    nets: project.nets.length,
    copperLayers: project.pcb.stackup.copperLayers.length,
    ercErrors: erc.errorCount,
    ercWarnings: erc.warningCount,
    drcErrors: drc.errorCount,
    drcWarnings: drc.warningCount,
    unrouted: drc.unroutedCount,
    tracks: project.pcb.tracks.length,
    vias: project.pcb.vias.length,
    zones: project.pcb.zones.length,
    exportFiles: pack.files.length,
    exportStatus: pack.report.status,
    independentParse: `${independent.filter((check) => check.ok).length}/${independent.length}`,
    independentRender: `${stackup.widthMm} x ${stackup.heightMm} mm`,
    unverifiedFootprints: unverified,
  };
  return { files, summary };
}

/** Index and summary files of the /examples folder. */
export function exampleIndexFiles(summaries: Array<Record<string, unknown>>): ExampleArtifact[] {
  return [
    { path: 'index.json', content: jsonText(EXAMPLES.map((example) => ({ id: example.id, title: example.title }))) },
    { path: 'summary.json', content: jsonText(summaries) },
  ];
}

function writeArtifact(directory: string, artifact: ExampleArtifact): void {
  const target = join(directory, ...artifact.path.split('/'));
  mkdirSync(dirname(target), { recursive: true });
  if (typeof artifact.content === 'string') {
    writeFileSync(target, artifact.content, 'utf8');
  } else {
    writeFileSync(target, artifact.content);
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const summary: Array<Record<string, unknown>> = [];
  for (const example of EXAMPLES) {
    const built = await buildExampleArtifacts(example);
    const directory = join(OUT, example.id);
    rmSync(directory, { recursive: true, force: true });
    for (const artifact of built.files) {
      writeArtifact(directory, artifact);
    }
    const row = built.summary;
    summary.push(row);
    console.log(`ok  ${example.id}: ERC ${String(row.ercErrors)}E/${String(row.ercWarnings)}W, DRC ${String(row.drcErrors)}E/${String(row.drcWarnings)}W, unrouted ${String(row.unrouted)}, export ${String(row.exportStatus)}, independent parse ${String(row.independentParse)}`);
  }
  for (const artifact of exampleIndexFiles(summary)) {
    writeArtifact(OUT, artifact);
  }
  console.log(`\n${summary.length} examples written to examples/`);
}

// Only run when executed directly (the tests import buildExampleArtifacts).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
