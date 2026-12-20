import { loadComponentLibrary } from '../../components/libraryLoader';
import type { LibraryLoadOptions } from '../../components/libraryLoader';
import { ENGINE_VERSION } from '../../shared/version';
import { CONTRACT_VERSION } from './contract/version';
import { toCoreDefinition } from './definitions';
import type { CoreComponentDefinition, CoreComponentLibraryModule, CoreModuleContext } from './hostTypes';

/**
 * TEMPORARY - the engineering test assets of this package as a component library module.
 *
 * The component library of NOTREDA Labs is `@notreda/components` (PC 3). Until it is connected
 * the core application has no component to place, and the 3D engine cannot be tried inside
 * it. This module fills that gap for integration trials only: it offers the nine procedural
 * test components of the engine (two LEDs, a resistor, a capacitor, a push button, three
 * breadboards and a generic microcontroller board) to the core in the form of the shared
 * contract. Their names end in "(test)".
 *
 * It is not installed by default and it is not a stand-in for PC 3's work: remove the adapter
 * file that uses it as soon as the real library is there. Both cannot be registered at once -
 * the core accepts one module per module ID.
 *
 * Requires the folder `assets/test` of this package (manifest, definitions, models) to be
 * copied to `module-assets/test` of the core application.
 */

export interface TestLibraryOptions {
  /** Path of the library manifest below the host's asset root. Defaults to "test/manifest.json". */
  manifestPath?: string;
  /** Custom loader for the manifest and the definition files. Defaults to `fetch`. */
  fetchText?: LibraryLoadOptions['fetchText'];
}

export function createTestLibraryModule(options: TestLibraryOptions = {}): CoreComponentLibraryModule {
  return {
    manifest: {
      id: '@notreda/components',
      version: ENGINE_VERSION,
      contractVersion: CONTRACT_VERSION,
      displayName: {
        tr: 'Geçici test bileşenleri (3D motoru)',
        en: 'Temporary test components (3D engine)',
      },
      capabilities: ['components.library', 'components.models'],
    },

    async activate(context: CoreModuleContext) {
      // The host maps relative asset paths to URLs; the manifest and the definition files are
      // read through the same mapping as the models.
      const probe = context.assets.resolveUrl('x');
      const baseUrl = probe.slice(0, -1);
      const loadOptions: LibraryLoadOptions = {
        baseUrl,
        manifestPath: options.manifestPath ?? 'test/manifest.json',
      };
      if (options.fetchText) {
        loadOptions.fetchText = options.fetchText;
      }
      const library = await loadComponentLibrary(loadOptions);
      for (const rejected of library.rejected) {
        context.diagnostics.report({
          severity: 'warning',
          message: `Test bileşeni okunamadı: ${rejected.path}`,
          details: rejected.issues.map((entry) => entry.code).join(', '),
        });
      }
      const definitions: CoreComponentDefinition[] = library.definitions.map((definition) => toCoreDefinition(definition));
      context.logger.info(`Temporary test library: ${definitions.length} definitions`);
      return { listDefinitions: () => definitions };
    },

    deactivate(): void {
      // Nothing is held.
    },
  };
}
