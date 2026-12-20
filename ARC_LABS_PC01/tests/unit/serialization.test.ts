import { describe, expect, it } from 'vitest';
import { asImportedCopy, buildBillOfMaterialsCsv, buildNetlist, createDefaultExchangeRegistry } from '../../src/core/project/exchange';
import { createEmptyProject } from '../../src/core/project/factory';
import {
  loadProjectFromText,
  loadProjectFromValue,
  migrateToCurrent,
  safeJsonParse,
  serializeProject,
  type ProjectMigration,
} from '../../src/core/project/serialization';
import { buildSimulationRequest } from '../../src/core/simulation/buildRequest';
import { validateAgainstSchema } from '../../src/core/validation/jsonSchemaValidator';
import { validateProjectDocument, validateProjectIntegrity } from '../../src/core/validation/projectValidator';
import { schemaFor } from '../../src/shared/contract/schemas';
import type { Project } from '../../src/shared/contract/types';
import { AppError, type AppErrorCode } from '../../src/shared/result';
import { exampleProject } from './helpers';

const options = { appVersion: '0.1.0', now: new Date('2026-12-02T10:00:00.000Z') };

function codeOf(run: () => unknown): AppErrorCode | 'no error' {
  try {
    run();
    return 'no error';
  } catch (error) {
    return error instanceof AppError ? error.code : 'UNKNOWN';
  }
}

describe('versioned project serialization', () => {
  it('round-trips a project without loss', () => {
    const project = exampleProject();
    const text = serializeProject(project, options);
    const loaded = loadProjectFromText(text);
    expect(loaded.report.integrityIssues).toEqual([]);
    expect(loaded.migratedFrom).toBeUndefined();
    expect({ ...loaded.project, metadata: undefined }).toEqual({ ...project, metadata: undefined });
    expect(loaded.project.metadata).toMatchObject({ createdAt: project.metadata?.createdAt, modifiedAt: '2026-12-02T10:00:00.000Z', generator: { name: 'NOTREDA Labs', version: '0.1.0' } });
  });

  it('is deterministic, UTF-8 friendly and uses a fixed key order', () => {
    const project = exampleProject();
    const first = serializeProject(project, options);
    expect(serializeProject(JSON.parse(JSON.stringify(project)) as Project, options)).toBe(first);
    expect(first.endsWith('}\n')).toBe(true);
    expect(first.includes('\r')).toBe(false);
    expect(first.charCodeAt(0)).not.toBe(0xfeff);
    expect(first).toContain('Akım Sınırlama Direnci');
    expect(Object.keys(JSON.parse(first) as object)).toEqual(['schemaVersion', 'id', 'name', 'metadata', 'settings', 'definitions', 'components', 'nets', 'wires', 'schematic', 'pcb']);
  });

  it('contains no absolute paths or machine-specific data', () => {
    const text = serializeProject(exampleProject(), options);
    expect(text).not.toMatch(/[A-Za-z]:\\\\|\/Users\/|\/home\//);
  });

  it('accepts a byte order mark and rejects prototype keys', () => {
    const text = serializeProject(exampleProject(), options);
    expect(loadProjectFromText(`\ufeff${text}`).project.id).toBe('prj_sample_led_resistor');
    expect(codeOf(() => safeJsonParse('{"a": {"__proto__": {"polluted": true}}}'))).toBe('PROJECT_PARSE_ERROR');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([
    ['truncated JSON', '{"schemaVersion": "1.0.0", "id": ', 'PROJECT_PARSE_ERROR'],
    ['binary garbage', '\u0000\u0001\u0002PK\u0003\u0004', 'PROJECT_PARSE_ERROR'],
    ['empty file', '', 'PROJECT_PARSE_ERROR'],
    ['array root', '[1, 2, 3]', 'PROJECT_NOT_AN_OBJECT'],
    ['scalar root', '"text"', 'PROJECT_NOT_AN_OBJECT'],
    ['missing version', '{"id": "x"}', 'PROJECT_VERSION_MISSING'],
    ['malformed version', '{"schemaVersion": "latest"}', 'PROJECT_VERSION_MISSING'],
    ['newer minor version', '{"schemaVersion": "1.1.0"}', 'PROJECT_VERSION_UNSUPPORTED'],
    ['newer major version', '{"schemaVersion": "2.0.0"}', 'PROJECT_VERSION_UNSUPPORTED'],
    ['older version without migration', '{"schemaVersion": "0.9.0"}', 'PROJECT_VERSION_UNSUPPORTED'],
    ['schema violation', '{"schemaVersion": "1.0.0", "id": "x", "name": "y"}', 'PROJECT_SCHEMA_INVALID'],
  ])('rejects %s with a specific error code', (_label, text, expected) => {
    expect(codeOf(() => loadProjectFromText(text))).toBe(expected);
  });

  it('lists schema violations with JSON pointers', () => {
    const project = exampleProject() as unknown as Record<string, unknown>;
    try {
      loadProjectFromValue({ ...project, wires: [{ id: 'w', netId: 'net_vcc' }] });
      throw new Error('expected a rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('PROJECT_SCHEMA_INVALID');
      expect((error as AppError).details?.some((line) => line.startsWith('/wires/0'))).toBe(true);
    }
  });

  it('refuses documents with duplicate identifiers', () => {
    const project = exampleProject();
    const duplicated = { ...project, components: [...project.components, project.components[0]] };
    expect(codeOf(() => loadProjectFromValue(duplicated))).toBe('PROJECT_INTEGRITY_ERROR');
  });

  it('opens documents with dangling references and reports them', () => {
    const project = exampleProject();
    const dangling = {
      ...project,
      wires: [...project.wires, { id: 'wire_x', netId: 'net_missing', kind: 'jumper', from: { componentId: 'ghost', pinId: 'p1' }, to: { componentId: 'cmp_r1', pinId: 'zz' } }],
      nets: [...project.nets, { id: 'net_dup', name: 'GND', class: 'ground', pins: [{ componentId: 'cmp_v1', pinId: 'neg' }] }],
    };
    const loaded = loadProjectFromValue(dangling);
    const codes = loaded.report.integrityIssues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['WIRE_UNKNOWN_NET', 'WIRE_UNKNOWN_COMPONENT', 'WIRE_UNKNOWN_PIN', 'PIN_IN_MULTIPLE_NETS', 'DUPLICATE_NET_NAME']));
    expect(loaded.report.loadable).toBe(true);
    expect(loaded.report.errorCount).toBeGreaterThanOrEqual(4);
  });

  it('migrates older documents through a chain of migrations', () => {
    const migrations: ProjectMigration[] = [
      { from: '0.8.0', to: '0.9.0', migrate: (document) => ({ ...document, name: document.title, title: undefined }) },
      { from: '0.9.0', to: '1.0.0', migrate: (document) => ({ ...document, wires: document.wires ?? [] }) },
    ];
    const { title: _title, ...current } = { ...exampleProject(), title: 'x' } as Record<string, unknown>;
    const legacy = { ...current, schemaVersion: '0.8.0', title: 'Eski proje', name: undefined, wires: undefined, nets: [] };
    const outcome = migrateToCurrent(legacy, migrations);
    expect(outcome.migratedFrom).toBe('0.8.0');
    expect(outcome.document).toMatchObject({ schemaVersion: '1.0.0', name: 'Eski proje', wires: [] });
    const loaded = loadProjectFromValue(legacy, { migrations });
    expect(loaded.migratedFrom).toBe('0.8.0');
    expect(loaded.project.name).toBe('Eski proje');
    expect(migrateToCurrent(exampleProject() as unknown as Record<string, unknown>).migratedFrom).toBeUndefined();
  });

  it('detects forbidden keys in in-memory documents', () => {
    const project = exampleProject() as Project & { extensions?: Record<string, unknown> };
    const tainted = { ...project, extensions: Object.defineProperty({}, '__proto__', { value: { x: 1 }, enumerable: true }) as Record<string, unknown> };
    const issues = validateProjectIntegrity(tainted);
    expect(issues.some((issue) => issue.code === 'FORBIDDEN_KEY')).toBe(true);
    expect(validateProjectDocument(tainted).loadable).toBe(false);
  });
});

describe('import / export infrastructure', () => {
  it('exports a neutral netlist that mirrors the connectivity model', () => {
    const netlist = buildNetlist(exampleProject()) as { components: { reference: string }[]; nets: { name: string; pins: { reference: string; pinId: string }[] }[] };
    expect(netlist.components.map((component) => component.reference)).toEqual(['V1', 'R1', 'D1']);
    expect(netlist.nets.find((net) => net.name === 'GND')?.pins).toEqual([
      expect.objectContaining({ reference: 'D1', pinId: 'cathode' }),
      expect.objectContaining({ reference: 'V1', pinId: 'neg' }),
    ]);
  });

  it('exports a bill of materials as CSV', () => {
    const csv = buildBillOfMaterialsCsv(exampleProject());
    const lines = csv.replace('\ufeff', '').trim().split('\r\n');
    expect(lines[0]).toBe('Referans,Tanım Kimliği,Ad,Üretici,Parça Numarası,Parametreler');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('D1,sample.led,LED');
    expect(lines[2]).toContain('resistance=330');
  });

  it('registers formats per source and imports copies with a new project id', () => {
    const registry = createDefaultExchangeRegistry();
    expect(registry.listExporters().map((format) => format.id)).toEqual(['notreda-json', 'netlist-json', 'bom-csv']);
    registry.registerExporter({ id: 'gerber', label: { tr: 'Gerber' }, extension: 'zip', source: '@notreda/pcb-schematic', export: () => new Uint8Array([1, 2, 3]) });
    expect(() => registry.registerExporter({ id: 'gerber', label: { tr: 'Gerber' }, extension: 'zip', source: 'x', export: () => '' })).toThrow(AppError);
    registry.unregisterSource('@notreda/pcb-schematic');
    expect(registry.getExporter('gerber')).toBeUndefined();

    const text = registry.getExporter('notreda-json')!.export(exampleProject(), options) as string;
    const imported = registry.findImporterForExtension('.JSON')!.import(text, options);
    expect(imported.project.id).not.toBe('prj_sample_led_resistor');
    expect(imported.project.components).toHaveLength(3);
    expect(asImportedCopy(imported).project.id).not.toBe(imported.project.id);
    expect(codeOf(() => registry.findImporterForExtension('json')!.import('{"nope": true}', options))).toBe('PROJECT_VERSION_MISSING');
  });

  it('builds schema-valid simulation requests from the connectivity model', () => {
    const project = exampleProject();
    const { request, unresolvedDefinitionIds } = buildSimulationRequest(project, undefined, undefined, options.now);
    expect(unresolvedDefinitionIds).toEqual([]);
    expect(request.groundNetId).toBe('net_gnd');
    expect(request.circuit.definitions.map((definition) => definition.id).sort()).toEqual(['sample.dc-voltage-source', 'sample.led', 'sample.resistor']);
    expect(validateAgainstSchema(schemaFor('SimulationRequest'), JSON.parse(JSON.stringify(request))).issues).toEqual([]);

    const withoutDefinitions = { ...project, definitions: [] };
    expect(buildSimulationRequest(withoutDefinitions).unresolvedDefinitionIds).toHaveLength(3);
    const empty = createEmptyProject({ name: 'Boş', appVersion: '0.1.0' });
    expect(buildSimulationRequest(empty).request.groundNetId).toBeUndefined();
  });
});
