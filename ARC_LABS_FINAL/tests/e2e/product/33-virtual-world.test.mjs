/**
 * End-to-end: the world around the circuit.
 *
 *  - an obstacle put on the bench is measured by the distance sensor, dragged with the mouse, and the running
 *    program reacts: the buzzer sounds; undo takes the drag back; the Controls panel says who sets the value;
 *  - a lamp and the light of the room;
 *  - the ready robot is built, runs its program and follows the line on the track;
 *  - the running circuit is filmed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, openSample, removeDir, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

const benchReady = async () => {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
};
const tool = async (id) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  await page.waitForSelector(byId(`card-${id}`));
};
const parameter = (reference, id) =>
  page.evaluate(([name, key]) => window.__NOTREDA_TEST_HOOK__.session.getState().document.components.find((part) => part.reference === name)?.parameters[key], [reference, id]);
const world = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getState().document.extensions['@notreda/world']);
const data = (id) => page.locator(byId(id)).evaluate((element) => ({ ...element.dataset }));

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 }, view: 'simple' }));
  await openSample(page, 'park-sensoru');
  await benchReady();
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('A sensor measures the obstacle on the bench, and the program reacts while it is dragged', { timeout: 180_000 }, async () => {
  assert.equal(await parameter('A1', 'distance'), 0.5);
  await tool('world');
  await page.click(byId('world-add-box'));
  assert.equal((await data('world')).active, 'true');
  const placed = await parameter('A1', 'distance');
  assert.ok(placed < 0.2, `the box stands ${placed} m before the sensor`);
  await page.click(byId('toolbar-sim-start'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'running', undefined, { timeout: 60_000 });
  await page.waitForSelector(byId('layer-sound'), { timeout: 60_000 });
  // The program sounds the buzzer for something this close.
  await page.waitForFunction(
    () => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const buzzer = hook.session.getState().document.components.find((part) => part.reference === 'BZ1');
      return hook.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === buzzer.id)?.quantities.buzzerActive === true;
    },
    undefined,
    { timeout: 60_000 },
  );

  // The middle of the box in the picture, and a drag away from the sensor.
  const [box] = (await world()).props;
  const grip = await page.evaluate(({ x, z }) => window.__NOTREDA_ENGINE_PROBE__.worldPage({ x, y: 60, z }), box);
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x - 30, grip.y + 30, { steps: 6 });
  await page.mouse.move(grip.x - 70, grip.y + 70, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = (await world()).props[0];
  assert.ok(Math.hypot(moved.x - box.x, moved.z - box.z) > 20, 'the box follows the mouse');
  assert.equal(moved.y, 0);
  const after = await parameter('A1', 'distance');
  assert.notEqual(after, placed);
  // One drag is one step.
  await page.keyboard.press('Control+z');
  await page.waitForFunction((x) => window.__NOTREDA_TEST_HOOK__.session.getState().document.extensions['@notreda/world'].props[0].x === x, box.x);
  assert.equal(await parameter('A1', 'distance'), placed);
});

test('The surroundings set the value in the Controls panel; the room gets dark; everything can be taken away', { timeout: 60_000 }, async () => {
  await page.click(byId('world-add-lamp'));
  await page.locator(byId('world-light')).fill('10');
  assert.ok((await world()).light < 20);
  await page.click(byId('tab-simulation'));
  await page.click(byId('sim-tab-controls'));
  await page.waitForSelector(`${byId('sim-controls')} [data-control="A1.distance"][data-driven="world"]`);
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(byId('card-world'));
  await page.click(byId('world-remove-lamp'));
  await page.click(byId('world-remove-box'));
  assert.equal((await world()).props.length, 0);
  assert.equal(await parameter('A1', 'distance'), 4, 'nothing is in front of the sensor');
  await page.click(byId('world-active'));
  assert.equal((await world()).active, false);
  await page.click(byId('card-world-close'));
});

test('The running circuit is filmed', { timeout: 120_000 }, async () => {
  await tool('video');
  await page.click(byId('video-record'));
  await page.waitForFunction((id) => Number(document.querySelector(id)?.dataset.bytes) > 0, byId('video'), { timeout: 90_000 });
  const file = path.join(userDataDir, 'devre.webm');
  await stubDialogs(app, { save: file });
  await page.click(byId('video-save'));
  await page.waitForSelector(byId('video-message'));
  const film = readFileSync(file);
  assert.equal(film.subarray(0, 4).toString('hex'), '1a45dfa3', 'a WebM file');
  assert.ok(film.length > 100_000);
  await page.click(byId('card-video-close'));
  await page.click(byId('toolbar-sim-stop'));
});

test('The line follower is built and drives on the track', { timeout: 180_000 }, async () => {
  await tool('robot');
  await page.waitForSelector(byId('robot-empty'));
  await page.click(byId('robot-build-line'));
  const discard = page.locator(byId('unsaved-discard'));
  await discard.waitFor({ timeout: 10_000 });
  await discard.click();
  await page.waitForSelector(byId('robot'), { timeout: 30_000 });
  await page.click(byId('robot-run'));
  await page.waitForFunction((id) => Number(document.querySelector(id)?.dataset.distance) > 400, byId('robot'), { timeout: 120_000 });
  const state = await data('robot');
  assert.equal(state.lost, 'false');
  assert.equal(state.track, 'oval');
  await page.click(byId('robot-view-chase'));
  await page.click(byId('robot-stop'));
  await page.click(byId('robot-reset'));
  assert.equal((await data('robot')).distance, '0');
  await page.selectOption(byId('robot-track'), 'maze');
  assert.equal((await data('robot')).track, 'maze');
  assert.deepEqual(consoleErrors, []);
});
