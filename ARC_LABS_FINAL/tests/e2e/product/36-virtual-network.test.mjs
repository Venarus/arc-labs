/**
 * End-to-end: the virtual network. A ready circuit is opened and started, the web page of its board is used like
 * in a browser and the LED on the bench follows; then the cloud and MQTT circuits, and a router that is off.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, openSample, removeDir, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const network = () => page.locator(byId('network'));
const boardPage = () => page.frames().find((frame) => frame.url().startsWith('arcweb:'));

/** Opens one of the ready circuits and starts it. */
async function begin(circuit) {
  if ((await page.locator(byId('network-run')).count()) === 0) await page.click(byId('toolbar-sim-stop'));
  await page.waitForSelector(byId(`network-build-${circuit}`));
  await page.click(byId(`network-build-${circuit}`));
  const discard = page.locator(byId('unsaved-discard'));
  const isOpen = (name) => window.__NOTREDA_TEST_HOOK__.session.getDocument().name.includes(name);
  const name = { web: 'Web Sayfas', cloud: 'Buluta', mqtt: 'MQTT' }[circuit];
  await page.waitForFunction((wanted) => document.querySelector('[data-testid="unsaved-discard"]') || window.__NOTREDA_TEST_HOOK__.session.getDocument().name.includes(wanted), name);
  if (await discard.count()) await discard.click();
  await page.waitForFunction(isOpen, name);
  await page.waitForSelector(byId('network-run'));
  await page.waitForTimeout(600);
  await page.click(byId('network-run'));
  await page.waitForSelector(`${byId('network')}[data-connected="true"]`, { timeout: 30_000 });
}

test('the lamp is switched on the web page of the ESP32', async () => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId('tool-entry-network'));
  await begin('web');
  assert.equal(await network().getAttribute('data-ip'), '192.168.1.42');
  await page.waitForSelector(byId('network-page'));
  await page.waitForFunction(() => document.querySelector('[data-testid="network-log"]')?.textContent.includes('/state'), undefined, { timeout: 15_000 });
  assert.match(await boardPage().locator('#state').textContent(), /sönük|…/);
  await boardPage().click('#on');
  await boardPage().waitForSelector('.lamba.on');
  assert.equal(await boardPage().locator('#state').textContent(), 'yanıyor');
  // The LED on the bench is the one the page switched.
  await page.waitForFunction(() => {
    const { session, stores } = window.__NOTREDA_TEST_HOOK__;
    const led = session.getDocument().components.find((component) => component.reference === 'D1');
    return (stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === led.id)?.quantities.brightness ?? 0) > 0.05;
  });
});

test('the page lives apart from the application', async () => {
  const reach = await boardPage().evaluate(async () => {
    const tried = {};
    try {
      tried.parent = window.parent.document.title;
    } catch (error) {
      tried.parent = error.name;
    }
    tried.bridge = typeof window.notreda;
    tried.internet = await fetch('https://example.com/').then(() => 'reached', (error) => error.name);
    return tried;
  });
  assert.deepEqual(reach, { parent: 'SecurityError', bridge: 'undefined', internet: 'TypeError' });
});

test('an address the program does not know, and a router that is switched off', async () => {
  await page.fill(byId('network-path'), '/yok');
  await page.click(byId('network-open'));
  await page.waitForFunction(() => document.querySelector('[data-testid="network-log"]')?.textContent.includes('404'));
  await page.click(byId('network-online'));
  await page.waitForSelector(`${byId('network')}[data-connected="false"]`);
  assert.match(await page.locator(byId('network-state')).textContent(), /bulunamadı/);
  await page.click(byId('network-online'));
  await page.waitForSelector(`${byId('network')}[data-connected="true"]`);
});

test('measurements arrive at the cloud and are drawn', async () => {
  await begin('cloud');
  await page.waitForSelector(byId('network-plot'), { timeout: 20_000 });
  assert.match(await network().textContent(), /field1:/);
});

test('a message over MQTT switches the lamp', async () => {
  await begin('mqtt');
  await page.waitForFunction(() => document.querySelector('[data-testid="network-topics"]')?.textContent.includes('ev/salon/lamba'), undefined, { timeout: 15_000 });
  assert.equal(await page.inputValue(byId('network-topic')), 'ev/salon/lamba');
  await page.click(byId('network-publish'));
  await page.waitForFunction(() => document.querySelector('[data-testid="network-log"]')?.textContent.includes('ev/salon/durum: yaniyor'));
  await page.fill(byId('network-message'), '0');
  await page.click(byId('network-publish'));
  await page.waitForFunction(() => document.querySelector('[data-testid="network-log"]')?.textContent.includes('ev/salon/durum: sonuk'));
});

test('a site of the user is saved with the project', async () => {
  await page.locator(`${byId('network')} details summary`).click();
  await page.click(byId('network-add-site'));
  await page.fill(byId('network-site-0'), 'http://okul.test/');
  const saved = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().extensions['@notreda/network']);
  assert.equal(saved.answers[0].url, 'http://okul.test/');
  // Only what these tests provoked: the request to the internet and the page that does not exist.
  assert.deepEqual(consoleErrors.filter((entry) => !/example\.com|status of 404/.test(entry)), []);
});
