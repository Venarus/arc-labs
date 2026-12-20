/**
 * Import/export infrastructure. The core ships neutral data formats; modules
 * (for example PCB manufacturing exports from PC 5) register additional
 * formats at runtime through their module context.
 */
import type { LocalizedText, Project } from '@notreda/shared';
import { AppError } from '../../shared/result';
import { createId } from '../ids';
import { buildConnectivityIndex } from './connectivity';
import { chainResolvers, embeddedDefinitionResolver, type DefinitionResolver } from './definitions';
import { loadProjectFromText, serializeProject, type LoadedProject } from './serialization';

export interface ExchangeContext {
  appVersion: string;
  resolver?: DefinitionResolver;
  now?: Date;
}

export interface ExportFormat {
  id: string;
  label: LocalizedText;
  /** File extension without the dot. */
  extension: string;
  /** Who registered the format: `core` or a module id. */
  source: string;
  /** The content of the file. A format that needs time (a module that loads its exporter first) returns a promise. */
  export(project: Project, context: ExchangeContext): string | Uint8Array | Promise<string | Uint8Array>;
}

export interface ImportFormat {
  id: string;
  label: LocalizedText;
  extensions: string[];
  source: string;
  /** Returns a validated project. Implementations must not trust the input. */
  import(text: string, context: ExchangeContext): LoadedProject;
}

export class ExchangeRegistry {
  private readonly exporters = new Map<string, ExportFormat>();
  private readonly importers = new Map<string, ImportFormat>();

  registerExporter(format: ExportFormat): void {
    if (this.exporters.has(format.id)) throw new AppError('INVALID_ARGUMENT', `Export format "${format.id}" is already registered`);
    this.exporters.set(format.id, format);
  }

  registerImporter(format: ImportFormat): void {
    if (this.importers.has(format.id)) throw new AppError('INVALID_ARGUMENT', `Import format "${format.id}" is already registered`);
    this.importers.set(format.id, format);
  }

  /** Removes every format contributed by one source (used when a module is deactivated). */
  unregisterSource(source: string): void {
    for (const [id, format] of this.exporters) if (format.source === source) this.exporters.delete(id);
    for (const [id, format] of this.importers) if (format.source === source) this.importers.delete(id);
  }

  listExporters(): ExportFormat[] {
    return [...this.exporters.values()];
  }

  listImporters(): ImportFormat[] {
    return [...this.importers.values()];
  }

  getExporter(id: string): ExportFormat | undefined {
    return this.exporters.get(id);
  }

  findImporterForExtension(extension: string): ImportFormat | undefined {
    const normalized = extension.replace(/^\./, '').toLowerCase();
    return this.listImporters().find((format) => format.extensions.includes(normalized));
  }
}

function csvCell(value: string): string {
  return /[",\r\n;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Neutral netlist: components and nets addressed by reference designators and pin ids. */
export function buildNetlist(project: Project): Record<string, unknown> {
  const index = buildConnectivityIndex(project);
  return {
    format: 'notreda.netlist',
    version: '1.0.0',
    project: { id: project.id, name: project.name },
    components: project.components.map((component) => ({
      reference: component.reference,
      id: component.id,
      definitionId: component.definitionId,
      parameters: component.parameters,
    })),
    nets: project.nets.map((net) => ({
      id: net.id,
      name: net.name,
      class: net.class,
      pins: net.pins.map((pin) => ({
        reference: index.componentById.get(pin.componentId)?.reference ?? null,
        componentId: pin.componentId,
        pinId: pin.pinId,
      })),
    })),
  };
}

/** Bill of materials as RFC 4180 CSV (UTF-8 with BOM so spreadsheets detect the encoding). */
export function buildBillOfMaterialsCsv(project: Project, resolver?: DefinitionResolver): string {
  const resolve = chainResolvers(embeddedDefinitionResolver(project), resolver);
  const rows = [['Referans', 'Tanım Kimliği', 'Ad', 'Üretici', 'Parça Numarası', 'Parametreler']];
  const sorted = [...project.components].sort((a, b) => a.reference.localeCompare(b.reference, 'tr', { numeric: true }));
  for (const component of sorted) {
    const definition = resolve(component.definitionId);
    const parameters = Object.entries(component.parameters)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(' ');
    rows.push([
      component.reference,
      component.definitionId,
      definition?.name.tr ?? '',
      definition?.manufacturer ?? '',
      definition?.partNumber ?? '',
      parameters,
    ]);
  }
  return `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Turns a loaded document into an independent copy with a new project id. */
export function asImportedCopy(loaded: LoadedProject): LoadedProject {
  return { ...loaded, project: { ...loaded.project, id: createId('prj') } };
}

/** Registry with the formats provided by the core application. */
export function createDefaultExchangeRegistry(): ExchangeRegistry {
  const registry = new ExchangeRegistry();
  registry.registerExporter({
    id: 'notreda-json',
    label: { tr: 'Proje verisi (JSON)', en: 'Project data (JSON)' },
    extension: 'json',
    source: 'core',
    export: (project, context) => serializeProject(project, { appVersion: context.appVersion, ...(context.now ? { now: context.now } : {}) }),
  });
  registry.registerExporter({
    id: 'netlist-json',
    label: { tr: 'Bağlantı listesi (JSON)', en: 'Netlist (JSON)' },
    extension: 'json',
    source: 'core',
    export: (project) => `${JSON.stringify(buildNetlist(project), null, 2)}\n`,
  });
  registry.registerExporter({
    id: 'bom-csv',
    label: { tr: 'Malzeme listesi (CSV)', en: 'Bill of materials (CSV)' },
    extension: 'csv',
    source: 'core',
    export: (project, context) => buildBillOfMaterialsCsv(project, context.resolver),
  });
  registry.registerImporter({
    id: 'notreda-json',
    label: { tr: 'Arc Labs proje verisi', en: 'Arc Labs project data' },
    extensions: ['json', 'arclabs', 'notreda'],
    source: 'core',
    import: (text, context) => asImportedCopy(loadProjectFromText(text, context.resolver ? { resolver: context.resolver } : {})),
  });
  return registry;
}
