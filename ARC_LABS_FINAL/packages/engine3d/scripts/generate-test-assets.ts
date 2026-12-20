/**
 * Generates the temporary engineering test assets:
 *   assets/test/models/*.glb          original procedural models (metres, glTF 2.0 binary)
 *   assets/test/definitions/*.json    component definitions (pins, connection groups, bounds)
 *   assets/test/manifest.json         library manifest
 *
 * Run with: npm run assets:generate
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_FORMAT_VERSION, buildTestAsset } from '../src/assets/procedural/exportTestAssets';
import { createTestAssets } from '../src/assets/procedural/testAssets';
import { validateComponentDefinition } from '../src/components/definitionValidation';
import { hasErrors } from '../src/shared/errors';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const assetsRoot = join(projectRoot, 'assets');
const libraryFolder = 'test';

interface SummaryRow {
  definitionId: string;
  model: string;
  bytes: number;
  trianglesLod0: number;
  trianglesLod1: number;
  pins: number;
  connectionGroups: number;
}

export async function main(): Promise<void> {
  const assets = createTestAssets();
  const definitionPaths: string[] = [];
  const summary: SummaryRow[] = [];

  for (const asset of assets) {
    const definition = asset.definition;
    const issues = validateComponentDefinition(definition);
    if (hasErrors(issues)) {
      throw new Error(`Test asset definition ${definition.id} is invalid: ${JSON.stringify(issues, null, 2)}`);
    }

    const built = buildTestAsset(asset);
    const modelPath = join(assetsRoot, ...built.uri.split('/'));
    await mkdir(dirname(modelPath), { recursive: true });
    await writeFile(modelPath, built.glb);

    const fileName = `${definition.id.replace(/^notreda\.test\./, '')}.json`;
    const definitionRelative = `definitions/${fileName}`;
    const definitionPath = join(assetsRoot, libraryFolder, 'definitions', fileName);
    await mkdir(dirname(definitionPath), { recursive: true });
    await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`, 'utf8');
    definitionPaths.push(definitionRelative);

    summary.push({
      definitionId: definition.id,
      model: built.uri,
      bytes: built.glb.byteLength,
      trianglesLod0: built.triangles.lod0,
      trianglesLod1: built.triangles.lod1,
      pins: definition.pins.length,
      connectionGroups: definition.connectionGroups?.length ?? 0,
    });
  }

  const manifest = {
    formatVersion: ASSET_FORMAT_VERSION,
    name: 'NOTREDA Labs engine3d - geçici mühendislik test varlıkları (temporary engineering test assets)',
    temporary: true,
    notice:
      'Original procedural models created by PC 2 for standalone engine tests. Not part of the final component library (PC 3).',
    definitions: definitionPaths,
  };
  await writeFile(join(assetsRoot, libraryFolder, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await writeFile(
    join(assetsRoot, libraryFolder, 'asset-summary.json'),
    `${JSON.stringify({ generatedBy: 'scripts/generate-test-assets.ts', assets: summary }, null, 2)}\n`,
    'utf8',
  );

  console.table(summary);
  console.log(`Generated ${summary.length} test assets in ${join(assetsRoot, libraryFolder)}`);
}
