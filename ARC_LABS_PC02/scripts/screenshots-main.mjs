// @ts-check
/**
 * Captures real screenshots of the running standalone preview into docs/screenshots.
 *
 *   npm run build:preview && npm run screenshots
 *
 * The script drives the actual application (Electron + WebGL) through the automation hooks
 * and real mouse input. Nothing is composed or retouched.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';
import {
  createAppWindow,
  evaluate,
  prepareApp,
  PROJECT_ROOT,
  registerAppScheme,
  waitForAutomation,
} from '../src/preview/electron/appShell.mjs';

const OUTPUT_DIR = join(PROJECT_ROOT, 'docs', 'screenshots');
const API = 'window.__NOTREDA_AUTOMATION__';

registerAppScheme();

/** @param {import('electron').BrowserWindow} window */
async function frames(window, count = 4) {
  await evaluate(
    window,
    `new Promise((resolve) => { let left = ${count}; const step = () => { left -= 1; if (left <= 0) { resolve(true); } else { requestAnimationFrame(step); } }; requestAnimationFrame(step); })`,
  );
}

/**
 * @param {import('electron').BrowserWindow} window
 * @param {string} name
 */
async function capture(window, name) {
  await frames(window, 6);
  // The viewport renders on demand and the status bar states a frame rate only while frames
  // are drawn. Wait until the picture is at rest, so that what the status bar shows does not
  // depend on the timing of this script, and give the status bar (refreshed twice a second)
  // time to follow.
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const framesInLastSecond = await evaluate(window, `${API}.describe().stats.render.fps`);
    if (framesInLastSecond === 0) {
      break;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  await new Promise((done) => setTimeout(done, 650));
  const image = await window.webContents.capturePage();
  const file = join(OUTPUT_DIR, name);
  await writeFile(file, image.toPNG());
  console.log(`saved ${file} (${image.getSize().width} x ${image.getSize().height})`);
}

/**
 * @param {import('electron').BrowserWindow} window
 * @param {{ x: number, y: number }} point
 * @param {'mouseMove' | 'mouseDown' | 'mouseUp'} type
 */
function mouse(window, point, type) {
  window.webContents.sendInputEvent({
    type,
    x: Math.round(point.x),
    y: Math.round(point.y),
    button: 'left',
    clickCount: type === 'mouseMove' ? 0 : 1,
  });
}

/**
 * @param {import('electron').BrowserWindow} window
 * @param {{ x: number, y: number }} point
 */
async function click(window, point) {
  mouse(window, point, 'mouseMove');
  await frames(window, 2);
  mouse(window, point, 'mouseDown');
  mouse(window, point, 'mouseUp');
  await frames(window, 2);
}

async function main() {
  await prepareApp();
  await mkdir(OUTPUT_DIR, { recursive: true });
  const window = createAppWindow({ width: 1600, height: 940, query: 'automation=1', preload: null, ignoreRealMouse: true });
  await waitForAutomation(window);
  await frames(window, 10);

  // 1. Demo circuit in the default perspective view.
  await capture(window, '01-calisma-alani-ornek-devre.png');

  // 2. Selected component with its properties.
  const resistor = await evaluate(window, `${API}.findComponent('R1')`);
  const resistorPoint = await evaluate(window, `${API}.componentToClient(${JSON.stringify(resistor)})`);
  await click(window, resistorPoint);
  await capture(window, '02-bilesen-secimi.png');

  // 3. Wire tool: a wire under construction with a routing point and a highlighted target.
  const board = await evaluate(window, `${API}.findComponent('BB1')`);
  await evaluate(window, `(${API}, window.__NOTREDA_AUTOMATION__ && document.querySelector('[data-notreda-viewport]').focus(), true)`);
  const wireTool = await evaluate(
    window,
    `(() => { const button = Array.from(document.querySelectorAll('.notreda-toolbar--edit button')).find((entry) => entry.textContent.includes('Kablo')); button.click(); return ${API}.describe().tool; })()`,
  );
  console.log('tool:', wireTool);
  const startHole = await evaluate(window, `${API}.pinToClient(${JSON.stringify(board)}, 'A20')`);
  await click(window, startHole);
  const routePoint = await evaluate(window, `${API}.worldToClient({ x: -20, y: 18, z: 66 })`);
  await click(window, routePoint);
  const targetHole = await evaluate(window, `${API}.pinToClient(${JSON.stringify(board)}, 'A45')`);
  mouse(window, targetHole, 'mouseMove');
  await capture(window, '03-kablo-baglama.png');
  await click(window, targetHole);

  // 4. The finished wire selected, with its editing handles.
  await capture(window, '04-kablo-duzenleme.png');

  // 5. Top view, orthographic.
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.notreda-toolbar--edit button')).find((entry) => entry.textContent.includes('Seç')).click(); return true; })()`);
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.notreda-toolbar--navigation button')).find((entry) => entry.textContent.trim() === 'Üst').click(); return true; })()`);
  await new Promise((done) => setTimeout(done, 500));
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.notreda-toolbar--navigation button')).find((entry) => entry.textContent.trim() === 'Ortografik').click(); return true; })()`);
  await capture(window, '05-ust-gorunum-ortografik.png');

  // 6. Isometric view.
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.notreda-toolbar--navigation button')).find((entry) => entry.textContent.trim() === 'İzo').click(); return true; })()`);
  await new Promise((done) => setTimeout(done, 500));
  await capture(window, '06-izometrik.png');

  // 7. Placing a component: the preview is seated in the holes under the pointer.
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.notreda-toolbar--navigation button')).find((entry) => entry.textContent.trim() === 'Perspektif').click(); return true; })()`);
  await evaluate(window, `${API}.describe() && document.querySelector('[aria-label="Kamerayı Sıfırla"]').click()`);
  await new Promise((done) => setTimeout(done, 600));
  await evaluate(window, `(() => { Array.from(document.querySelectorAll('.preview-palette__item')).find((entry) => entry.textContent.includes('Yeşil')).click(); return true; })()`);
  const ledAnode = await evaluate(window, `${API}.pinToClient(${JSON.stringify(board)}, 'D52')`);
  const ledCathode = await evaluate(window, `${API}.pinToClient(${JSON.stringify(board)}, 'D53')`);
  const ledTarget = { x: (ledAnode.x + ledCathode.x) / 2, y: (ledAnode.y + ledCathode.y) / 2 };
  mouse(window, { x: ledTarget.x + 40, y: ledTarget.y + 30 }, 'mouseMove');
  await frames(window, 3);
  mouse(window, ledTarget, 'mouseMove');
  await capture(window, '07-bilesen-yerlestirme.png');
  await click(window, ledTarget);

  // 8. Externally supplied visual state on the new LED (manual test of the simulation display).
  await evaluate(window, `(() => { const summary = document.querySelector('.preview-visual-test summary'); summary.click(); return true; })()`);
  await evaluate(
    window,
    `(() => { const input = document.querySelector('.preview-visual-test input[type="range"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
  );
  mouse(window, { x: ledTarget.x + 260, y: ledTarget.y + 200 }, 'mouseMove');
  await capture(window, '08-gorsel-durum-testi.png');

  // 9. The same scene with the "Düşük" quality preset.
  await evaluate(window, `(() => { const select = document.querySelector('.preview-topbar select'); select.value = 'low'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await capture(window, '09-dusuk-kalite.png');

  console.log(JSON.stringify(await evaluate(window, `${API}.describe()`), null, 2));
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});
