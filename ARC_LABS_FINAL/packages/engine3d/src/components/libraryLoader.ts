import { describeUnsafePath, relativeDirectory, resolveAssetUrl } from '../assets/pathSafety';
import type { ComponentDefinition } from '../shared/contract';
import { EngineError, hasErrors, issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { validateComponentDefinition } from './definitionValidation';

/**
 * Loader for a folder of component definition files described by a manifest.
 *
 * LOCAL FORMAT of PC 2: it is used for the temporary engineering test assets under
 * `assets/test`. The final component library format is owned by @notreda/components (PC 3);
 * the engine itself only needs validated `ComponentDefinition` objects, wherever they come
 * from.
 *
 * Manifest (JSON):
 *   { "formatVersion": "1.0.0", "name": "...", "temporary": true,
 *     "definitions": ["definitions/resistor-axial.json", ...] }
 * Definition paths are relative to the manifest's folder.
 */

export interface ComponentLibraryManifest {
  formatVersion: string;
  name: string;
  temporary?: boolean;
  definitions: string[];
}

export interface LibraryLoadOptions {
  /** Base location (URL or folder-like string) that relative paths are resolved against. */
  baseUrl: string;
  /** Relative path of the manifest file below `baseUrl`. */
  manifestPath: string;
  /** Custom text loader (tests, Electron IPC). Defaults to `fetch`. */
  fetchText?: (url: string, relativePath: string) => Promise<string>;
}

export interface LibraryLoadResult {
  manifest: ComponentLibraryManifest;
  definitions: ComponentDefinition[];
  rejected: Array<{ path: string; issues: ValidationIssue[] }>;
}

const MAX_DEFINITIONS = 2000;
const MAX_TEXT_BYTES = 16 * 1024 * 1024;

async function defaultFetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new EngineError('ASSET_LOAD_FAILED', { uri: url, reason: `http-${response.status}` });
  }
  return response.text();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Loads and validates every definition listed in a library manifest. */
export async function loadComponentLibrary(options: LibraryLoadOptions): Promise<LibraryLoadResult> {
  const fetchText = options.fetchText ?? defaultFetchText;
  const manifestProblem = describeUnsafePath(options.manifestPath);
  if (manifestProblem !== null) {
    throw new EngineError('ASSET_PATH_UNSAFE', { path: String(options.manifestPath).slice(0, 120), reason: manifestProblem });
  }

  const readJson = async (relativePath: string): Promise<unknown> => {
    const text = await fetchText(resolveAssetUrl(options.baseUrl, relativePath), relativePath);
    if (typeof text !== 'string' || text.length > MAX_TEXT_BYTES) {
      throw new EngineError('ASSET_LOAD_FAILED', { uri: relativePath, reason: 'file-too-large' });
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new EngineError('ASSET_LOAD_FAILED', { uri: relativePath, reason: 'json-syntax' });
    }
  };

  const manifest = await readJson(options.manifestPath);
  if (
    !isRecord(manifest) ||
    typeof manifest.formatVersion !== 'string' ||
    typeof manifest.name !== 'string' ||
    !Array.isArray(manifest.definitions) ||
    manifest.definitions.length > MAX_DEFINITIONS
  ) {
    throw new EngineError('ASSET_LOAD_FAILED', { uri: options.manifestPath, reason: 'invalid-manifest' });
  }
  if (manifest.formatVersion.split('.')[0] !== '1') {
    throw new EngineError('ASSET_FORMAT_UNSUPPORTED', {
      uri: options.manifestPath,
      format: manifest.formatVersion,
      reason: 'manifest-version',
    });
  }

  const folder = relativeDirectory(options.manifestPath);
  const definitions: ComponentDefinition[] = [];
  const rejected: LibraryLoadResult['rejected'] = [];
  await Promise.all(
    manifest.definitions.map(async (entry, order) => {
      const path = `${folder}${String(entry)}`;
      const pathProblem = typeof entry === 'string' ? describeUnsafePath(path) : 'not-a-string';
      if (pathProblem !== null) {
        rejected.push({ path, issues: [issue('ASSET_PATH_UNSAFE', { path: path.slice(0, 120), reason: pathProblem })] });
        return;
      }
      try {
        const document = await readJson(path);
        const issues = validateComponentDefinition(document);
        if (hasErrors(issues)) {
          rejected.push({ path, issues });
          return;
        }
        definitions[order] = document as ComponentDefinition;
      } catch (error) {
        const failure =
          error instanceof EngineError
            ? issue(error.code, error.params)
            : issue('ASSET_LOAD_FAILED', { uri: path, reason: 'read-failed' });
        rejected.push({ path, issues: [failure] });
      }
    }),
  );

  return {
    manifest: manifest as unknown as ComponentLibraryManifest,
    definitions: definitions.filter((definition) => definition !== undefined),
    rejected,
  };
}
