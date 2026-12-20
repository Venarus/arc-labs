/**
 * The committed /examples folder is exactly what `npm run examples` generates:
 * every example is rebuilt from its definition (through the same checks as the
 * generator: intended netlist, ERC, routing, DRC, export verification,
 * gerber-parser and pcb-stackup) and compared with the files on disk.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildExampleArtifacts, exampleIndexFiles, type ExampleArtifacts } from '../scripts/build-examples';
import { compareNets, EXAMPLES } from '../scripts/examples/definitions';
import type { Project } from '../src/shared/types';
import { readJson, ROOT } from './helpers';

const EXAMPLES_DIR = join(ROOT, 'examples');

/** Requirement of the specification -> example that covers it. */
const REQUIRED: Record<string, string> = {
  'Basic LED and resistor circuit': 'led-resistor',
  'Voltage divider': 'voltage-divider',
  'RC low-pass filter': 'rc-low-pass',
  'Push-button LED circuit': 'push-button-led',
  'Transistor switching circuit': 'transistor-switch',
  'NE555 oscillator': 'ne555-oscillator',
  'Operational amplifier circuit': 'op-amp-amplifier',
  'Simple digital logic circuit': 'digital-logic-latch',
  'Arduino-compatible connection board': 'arduino-nano-board',
  'Two-layer PCB example': 'two-layer-regulator',
  'Four-layer PCB example': 'four-layer-oscillator',
};

function listFiles(directory: string, prefix = ''): string[] {
  const result: string[] = [];
  for (const name of readdirSync(directory).sort()) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      result.push(...listFiles(path, `${prefix}${name}/`));
    } else {
      result.push(`${prefix}${name}`);
    }
  }
  return result;
}

const built = new Map<string, Promise<ExampleArtifacts>>();
function build(id: string): Promise<ExampleArtifacts> {
  let pending = built.get(id);
  if (!pending) {
    const definition = EXAMPLES.find((example) => example.id === id);
    if (!definition) {
      throw new Error(`unknown example ${id}`);
    }
    pending = buildExampleArtifacts(definition);
    built.set(id, pending);
  }
  return pending;
}

describe('example projects', () => {
  it('cover every example the specification asks for', () => {
    expect(EXAMPLES.map((example) => example.id).sort()).toEqual(Object.values(REQUIRED).sort());
    expect(readJson<Array<{ id: string }>>('examples/index.json').map((entry) => entry.id)).toEqual(EXAMPLES.map((example) => example.id));
    const folders = readdirSync(EXAMPLES_DIR).filter((name) => statSync(join(EXAMPLES_DIR, name)).isDirectory());
    expect(folders.sort()).toEqual(Object.values(REQUIRED).sort());
  });

  for (const example of EXAMPLES) {
    it(
      `${example.id}: the committed files are reproduced exactly by the generator`,
      async () => {
        const artifacts = await build(example.id);
        const directory = join(EXAMPLES_DIR, example.id);
        expect(listFiles(directory)).toEqual(artifacts.files.map((artifact) => artifact.path).sort());
        for (const artifact of artifacts.files) {
          const onDisk = readFileSync(join(directory, ...artifact.path.split('/')));
          if (typeof artifact.content === 'string') {
            expect(onDisk.toString('utf8'), artifact.path).toBe(artifact.content);
          } else {
            expect(onDisk.equals(Buffer.from(artifact.content)), artifact.path).toBe(true);
          }
        }
      },
      180_000,
    );
  }

  it('have the documented content: schematic, connectivity, footprints, PCB, checks, exports, limitations', async () => {
    const summaries: Array<Record<string, unknown>> = [];
    for (const example of EXAMPLES) {
      const artifacts = await build(example.id);
      summaries.push(artifacts.summary);
      const directory = join(EXAMPLES_DIR, example.id);
      const project = readJson<Project>(`examples/${example.id}/project.json`);
      // Schematic document and electrical connectivity.
      expect(project.schematic.sheets[0]!.symbols.length, example.id).toBeGreaterThanOrEqual(project.components.length);
      expect(project.schematic.sheets[0]!.wires.length, example.id).toBeGreaterThan(0);
      expect(project.nets, example.id).toHaveLength(Object.keys(example.expectedNets).length);
      // Assigned footprints and a PCB document with every component placed.
      expect(project.components.every((component) => typeof component.footprintId === 'string' && component.footprintId !== ''), example.id).toBe(true);
      expect(project.pcb.footprints.map((footprint) => footprint.componentId).sort(), example.id).toEqual(project.components.map((component) => component.id).sort());
      expect(project.pcb.board.outline.length, example.id).toBeGreaterThanOrEqual(4);
      // Check results and routing status.
      const erc = readJson<{ errorCount: number; warningCount: number }>(`examples/${example.id}/erc.json`);
      const drc = readJson<{ errorCount: number; unroutedCount: number; disclaimer: string }>(`examples/${example.id}/drc.json`);
      const routing = readJson<{ unroutedConnections: number; tracks: number; autorouter: Array<{ status: string; routed: number; connections: number }> }>(
        `examples/${example.id}/routing.json`,
      );
      expect(erc.errorCount, example.id).toBe(0);
      expect(drc.errorCount, example.id).toBe(0);
      expect(drc.unroutedCount, example.id).toBe(0);
      expect(drc.disclaimer.length, example.id).toBeGreaterThan(20);
      expect(routing.unroutedConnections, example.id).toBe(0);
      expect(routing.tracks, example.id).toBe(project.pcb.tracks.length);
      for (const run of routing.autorouter) {
        expect(run.status, example.id).toBe('complete');
        expect(run.routed, example.id).toBe(run.connections);
      }
      // Manufacturing files and the report that explains their status.
      const manufacturing = readdirSync(join(directory, 'manufacturing'));
      const layerCount = project.pcb.stackup.copperLayers.length;
      for (const extension of ['.GTL', '.GBL', '.GTS', '.GBS', '.GTO', '.GBO', '.GKO', '-PTH.DRL', '-BOM.csv', '-PickPlace.csv', '-rapor.txt', '-report.json', '-uretim.zip']) {
        expect(manufacturing.some((name) => name.endsWith(extension)), `${example.id} ${extension}`).toBe(true);
      }
      expect(manufacturing.filter((name) => /\.G[23]$/.test(name)), example.id).toHaveLength(layerCount === 4 ? 2 : 0);
      const reportName = manufacturing.find((name) => name.endsWith('-report.json'))!;
      const report = readJson<{ status: string; blockers: string[]; footprints: { unverified: string[] }; unsupported: string[]; validation: { allFilesPassed: boolean } }>(
        `examples/${example.id}/manufacturing/${reportName}`,
      );
      expect(report.validation.allFilesPassed, example.id).toBe(true);
      // No example is labelled as reviewed, and unverified footprints always block.
      expect(report.status, example.id).not.toBe('reviewed_by_user');
      expect(report.status === 'blocked', example.id).toBe(report.footprints.unverified.length > 0);
      if (layerCount === 4) {
        expect(report.unsupported.join(' '), example.id).toMatch(/deneysel/i);
      }
      // Documented limitations.
      const readme = readFileSync(join(directory, 'README.md'), 'utf8');
      expect(readme, example.id).toContain('## Limitations');
      expect(readme, example.id).toContain('NOT sent to or validated by a PCB manufacturer');
      for (const limitation of example.limitations) {
        expect(readme, example.id).toContain(limitation);
      }
    }
    const [index, summary] = exampleIndexFiles(summaries);
    expect(readFileSync(join(EXAMPLES_DIR, 'index.json'), 'utf8')).toBe(index!.content);
    expect(readFileSync(join(EXAMPLES_DIR, 'summary.json'), 'utf8')).toBe(summary!.content);
  }, 300_000);

  it('contain no machine specific paths', () => {
    for (const path of listFiles(EXAMPLES_DIR)) {
      if (path.endsWith('.zip')) {
        continue;
      }
      const content = readFileSync(join(EXAMPLES_DIR, ...path.split('/')), 'utf8');
      expect(/[A-Za-z]:[\\/]|\\Users\\|\/home\/|file:\/\//.test(content), path).toBe(false);
    }
    expect(existsSync(join(EXAMPLES_DIR, 'index.json'))).toBe(true);
  });

  it('are compared with an intended netlist that really detects differences', async () => {
    const definition = EXAMPLES.find((example) => example.id === 'ne555-oscillator')!;
    const { builder } = await definition.build();
    expect(compareNets(builder, definition.expectedNets)).toEqual([]);
    // Swap two pins of the timer in the expectation: both affected nets must be reported.
    const wrong: Record<string, string[]> = JSON.parse(JSON.stringify(definition.expectedNets));
    const [first, second] = Object.keys(wrong).filter((key) => wrong[key]!.some((pin) => pin.startsWith('U1.')));
    const firstPin = wrong[first!]!.findIndex((pin) => pin.startsWith('U1.'));
    const secondPin = wrong[second!]!.findIndex((pin) => pin.startsWith('U1.'));
    [wrong[first!]![firstPin], wrong[second!]![secondPin]] = [wrong[second!]![secondPin]!, wrong[first!]![firstPin]!];
    const problems = compareNets(builder, wrong);
    expect(problems.filter((problem) => problem.startsWith('expected net'))).toHaveLength(2);
    expect(problems.filter((problem) => problem.startsWith('unexpected net'))).toHaveLength(2);
    // A missing net and a wrong name are reported as well.
    const missing = { ...definition.expectedNets };
    delete missing[Object.keys(missing)[0]!];
    expect(compareNets(builder, missing).some((problem) => problem.startsWith('unexpected net'))).toBe(true);
    const named = Object.keys(definition.expectedNets).find((key) => !key.startsWith('#'))!;
    const renamed: Record<string, string[]> = { ...definition.expectedNets, WRONG_NAME: definition.expectedNets[named]! };
    delete renamed[named];
    expect(compareNets(builder, renamed).some((problem) => problem.includes('instead of "WRONG_NAME"'))).toBe(true);
  }, 120_000);
});
