import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { asImportedCopy } from '@notreda/core/src/core/project/exchange';
import { loadProjectFromText, type LoadedProject } from '@notreda/core/src/core/project/serialization';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { contractDefinitions, ID_PATTERN, JSON_SCHEMA_DIALECT, type JsonSchema } from '@notreda/shared';
import type { LocalizedText } from '@notreda/shared';
import type { SampleInfo } from '@notreda/core/src/shared/ipc';
import { AppError } from '@notreda/core/src/shared/result';
import { readTextFileLimited } from './projectFileService';
import { resolveExistingInside } from './safePath';

interface SampleIndexEntry {
  id: string;
  file: string;
  name: LocalizedText;
  description: LocalizedText;
  componentCount: number;
}

const indexSchema: JsonSchema = {
  $schema: JSON_SCHEMA_DIALECT,
  type: 'object',
  properties: {
    version: { const: 1 },
    samples: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          file: { type: 'string', pattern: '^[A-Za-z0-9_][A-Za-z0-9_.-]*\\.arclabs$' },
          name: { $ref: '#/$defs/LocalizedText' },
          description: { $ref: '#/$defs/LocalizedText' },
          componentCount: { type: 'integer', minimum: 0 },
        },
        required: ['id', 'file', 'name', 'description', 'componentCount'],
        additionalProperties: false,
      },
    },
  },
  required: ['version', 'samples'],
  additionalProperties: false,
  $defs: { LocalizedText: contractDefinitions.LocalizedText as JsonSchema },
};

/** Read-only sample projects shipped with the application (`assets/samples`). */
export class SampleStore {
  private index: SampleIndexEntry[] | null = null;

  constructor(private readonly directory: string) {}

  private async load(): Promise<SampleIndexEntry[]> {
    if (this.index) return this.index;
    try {
      const parsed: unknown = JSON.parse(await readFile(path.join(this.directory, 'index.json'), 'utf8'));
      this.index = validateAgainstSchema(indexSchema, parsed).valid ? (parsed as { samples: SampleIndexEntry[] }).samples : [];
    } catch {
      this.index = [];
    }
    return this.index;
  }

  async list(): Promise<SampleInfo[]> {
    const entries = await this.load();
    return entries.map(({ id, name, description, componentCount }) => ({ id, name, description, componentCount }));
  }

  /** Opens a sample as an independent, unsaved copy with a fresh project id. */
  async open(id: string): Promise<LoadedProject> {
    const entry = (await this.load()).find((candidate) => candidate.id === id);
    if (!entry) throw new AppError('SAMPLE_NOT_FOUND', `Unknown sample "${id}"`);
    const filePath = await resolveExistingInside(this.directory, entry.file);
    if (!filePath) throw new AppError('SAMPLE_NOT_FOUND', `Sample file for "${id}" is missing`);
    const { text } = await readTextFileLimited(filePath);
    return asImportedCopy(loadProjectFromText(text));
  }
}
