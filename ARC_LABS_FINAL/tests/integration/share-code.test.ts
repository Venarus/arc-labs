/** A circuit travels as a text: small, unchanged in what it does, and refused when it is anything else. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { appLink, codeIn, packProject, unpackProject, webLink } from '@notreda/core/src/core/project/shareCode';
import { loadProjectFromText } from '@notreda/core/src/core/project/serialization';
import type { Project } from '@notreda/shared';
import { definitionOf } from '../../apps/desktop/src/integration/ownParts/definition';
import { templateOf } from '../../apps/desktop/src/integration/ownParts/spec';
import { assembleCircuit } from '../../apps/desktop/src/integration/build/assemble';
import { loadFullLibrary, workspaceRoot, type TestLibrary } from '../support/library';

const SAMPLES = path.join(workspaceRoot, 'apps/desktop/assets/samples');
let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});

/** What a circuit is, whatever its identifiers are called. */
function shapeOf(project: Project): unknown {
  const reference = new Map(project.components.map((component) => [component.id, component.reference]));
  const pin = (entry: { componentId: string; pinId: string }): string => `${reference.get(entry.componentId)}.${entry.pinId}`;
  const net = new Map(project.nets.map((entry) => [entry.id, entry.name]));
  const settings = project.extensions?.['@notreda/simulation'] as { sketches?: Record<string, { source: string }> } | undefined;
  return {
    name: project.name,
    settings: project.settings,
    parts: project.components.map((component) => [component.reference, component.definitionId, component.parameters, component.transform.position]),
    nets: project.nets.map((entry) => [entry.name, entry.class, entry.pins.map(pin).sort()]),
    wires: project.wires.map((entry) => [net.get(entry.netId), pin(entry.from), pin(entry.to), entry.kind, entry.color]),
    programs: Object.entries(settings?.sketches ?? {}).map(([id, sketch]) => [reference.get(id), sketch.source]),
    symbols: project.schematic.sheets.flatMap((sheet) => sheet.symbols.map((symbol) => [reference.get(symbol.componentId), symbol.position])),
  };
}

const rounded = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, entry: unknown) => (typeof entry === 'number' ? Number(entry.toPrecision(9)) : entry)));

describe('a shared circuit', () => {
  it.each(readdirSync(SAMPLES).filter((file) => file.endsWith('.arclabs')))('%s arrives as it was sent', async (file) => {
    const { project } = loadProjectFromText(readFileSync(path.join(SAMPLES, file), 'utf8'));
    const code = await packProject(project, library.resolver);
    const { project: received, report } = await unpackProject(code, library.resolver);
    expect(report.integrityIssues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(rounded(shapeOf(received))).toEqual(rounded(shapeOf(project)));
    expect(received.id).not.toBe(project.id);
    // A link of a small circuit fits into a message.
    expect(code.length, file).toBeLessThan(24_000);
  });

  it('takes parts of the user along', async () => {
    const own = definitionOf(templateOf('analog-sensor', 'tr'));
    const { project } = assembleCircuit({ name: 'Kendi', parts: [{ reference: 'B1', definitionId: 'battery-9v' }, { reference: 'X1', definitionId: own.id }], nets: { V: ['B1.pos', 'X1.p1'], G: ['B1.neg', 'X1.p2'] } }, { appVersion: '0.0.0', resolve: (id) => (id === own.id ? own : library.resolver(id)) });
    const { project: received } = await unpackProject(await packProject(project, library.resolver), library.resolver);
    expect(received.definitions?.find((definition) => definition.id === own.id)).toEqual(JSON.parse(JSON.stringify(own)));
  });

  it('is found in links, messages and broken lines', async () => {
    const code = `1${'aB3-_'.repeat(20)}`;
    expect(codeIn(webLink(code))).toBe(code);
    expect(codeIn(`Şuna bak: ${appLink(code)} nasıl?`)).toBe(code);
    expect(codeIn(`${code.slice(0, 40)}\r\n ${code.slice(40)}`)).toBe(code);
    for (const nothing of ['', 'merhaba', 'https://example.com/#devre=', '2' + code]) expect(codeIn(nothing), nothing).toBeNull();
  });

  it('refuses what is not a circuit', async () => {
    const codeOf = (text: string): Promise<string> => unpackProject(text, library.resolver).then(() => 'opened', (error: unknown) => (error as { code: string }).code);
    expect(await codeOf('1abc')).toBe('PROJECT_PARSE_ERROR');
    expect(await codeOf(`1${'A'.repeat(200)}`)).toBe('PROJECT_PARSE_ERROR');
    const pack = async (value: string): Promise<string> => {
      const stream = new Blob([value]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return `1${Buffer.from(await new Response(stream).arrayBuffer()).toString('base64url')}`;
    };
    expect(await codeOf(await pack('{"components":[],"name":"x"}'))).toMatch(/^PROJECT_/);
    expect(await codeOf(await pack('{"__proto__":{"x":1},"components":[]}'))).toBe('PROJECT_PARSE_ERROR');
    // A small text that unpacks into a very large one is stopped on the way.
    expect(await codeOf(await pack(`{"components":[],"name":"${'a'.repeat(20_000_000)}"}`))).toBe('FILE_TOO_LARGE');
  });
});
