/**
 * @notreda/engine3d inside the application: the interactive 3D laboratory.
 *
 * The package brings its own module object for this host (`@notreda/engine3d/core`); it reads
 * the project through the module context and changes it only by dispatching commands. Models
 * are the validated GLB files of the component library, served from the application's asset
 * folder.
 */
import { createEngine3DModule } from '@notreda/engine3d/core';
import type { NotredaModule } from '@notreda/core/src/integration/moduleTypes';
import { installEngineProbe } from '../renderer/app/e2eProbe';
import { logSceneDiagnostics } from '../renderer/app/engineDiagnostics';

const adapter: NotredaModule<'@notreda/engine3d'> = createEngine3DModule({
  // The quality of a view comes from the application settings (Düşük / Orta / Yüksek).
  quality: 'medium',
  // Library assets carry their own metadata convention, which the engine verifies on load:
  // definition ID, units, and the position of every pin anchor against the definition.
  assetValidation: 'lenient',
  onViewportCreated: (engine) => {
    logSceneDiagnostics(engine);
    // Test builds only: lets the end-to-end tests aim the real mouse at pins and bench positions.
    if (__NOTREDA_E2E__) installEngineProbe(engine);
  },
});

export default adapter;
