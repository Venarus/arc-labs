/**
 * Writes what the 3D view shows to the application log once it has settled: how many components
 * carry their model, how much geometry is drawn and which graphics adapter draws it.
 *
 * The line answers the first questions of every support case ("did the models load?", "is the
 * software renderer in use?") without anyone having to look at the screen. It stays in the local
 * log file; nothing is sent anywhere.
 */
import type { Engine3D } from '@notreda/engine3d';
import { log } from './services';

const POLL_MS = 1000;
/** The numbers of the scene must stay the same for this many polls before they are reported. */
const SETTLED_POLLS = 2;
/** A view that stays unmounted this long has been closed; the observation ends. */
const UNMOUNTED_POLLS = 30;

/** Name of the graphics adapter behind the canvas of the view, as the browser engine reports it. */
function graphicsAdapter(): string {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewport"] canvas');
  try {
    // Asking for the context type that is already in use returns that same context.
    const gl = canvas?.getContext('webgl2') ?? null;
    if (!gl) return 'unknown';
    // The plain RENDERER string is a generic name; the adapter is named by this extension.
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const name: unknown = gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return typeof name === 'string' && name.length > 0 ? name : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function logSceneDiagnostics(engine: Engine3D): void {
  let previous = '';
  let unchanged = 0;
  let reported = '';
  let unmounted = 0;
  const timer = window.setInterval(() => {
    let stats: ReturnType<Engine3D['getStats']>;
    try {
      stats = engine.getStats();
    } catch {
      window.clearInterval(timer);
      return;
    }
    const { scene, assets, render } = stats;
    // A view that is not mounted (any more) has nothing to report.
    if (!render) {
      unmounted += 1;
      if (previous !== '' || unmounted >= UNMOUNTED_POLLS) window.clearInterval(timer);
      return;
    }
    unmounted = 0;
    const key = `${scene.instances}/${scene.instancesWithAsset}/${scene.wires}/${assets.assets}`;
    unchanged = key === previous ? unchanged + 1 : 0;
    previous = key;
    if (scene.instances === 0 || unchanged < SETTLED_POLLS || key === reported) return;
    reported = key;
    log(
      'info',
      'engine3d',
      `Scene: ${scene.instances} components (${scene.instancesWithAsset} with model), ${scene.wires} wires, ` +
        `${assets.assets} models loaded (${Math.round(assets.bytes / 1024)} kB), ` +
        `${scene.componentTriangles + scene.wireTriangles} triangles, ${render.drawCalls} draw calls, ` +
        `${render.width}x${render.height} @${render.pixelRatio}, quality ${render.quality}, graphics: ${graphicsAdapter()}`,
    );
  }, POLL_MS);
}
