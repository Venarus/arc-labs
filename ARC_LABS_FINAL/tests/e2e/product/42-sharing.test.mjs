/**
 * End-to-end: a circuit goes to others - as a link, through the gallery, and live to a second window on the same
 * bench. The gallery is read from a file in place of GitHub; the two windows talk over the network of this computer.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, openSample, removeDir, startSecondInstance, waitForModules } from '../harness.mjs';

const folders = [createUserDataDir(), createUserDataDir()];
const gallery = path.join(folders[0], 'gallery.json');
const size = { width: 1440, height: 900 };
let host;
let guest;
let link;

before(async () => {
  writeFileSync(gallery, '[]');
  host = await launchApp({ userDataDir: folders[0], size, view: 'simple', env: { NOTREDA_E2E_GALLERY: gallery } });
});

after(async () => {
  for (const window of [host, guest]) if (window) await closeApp(window.app);
  for (const folder of folders) removeDir(folder);
});

const project = (page) => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const tool = async (page, id) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  await page.waitForSelector(byId(`card-${id}`));
};
/** Opening something else asks about the unsaved circuit; the test does not keep it. */
const openedAfter = async (page, action, ready) => {
  await action();
  const discard = page.locator(byId('unsaved-discard'));
  await Promise.race([discard.waitFor({ timeout: 15_000 }).then(() => discard.click()), page.waitForFunction(ready, undefined, { timeout: 15_000 })]).catch(() => undefined);
  await page.waitForFunction(ready, undefined, { timeout: 15_000 });
};
const parts = (document) => document.components.map((component) => [component.reference, component.definitionId, component.parameters, component.transform]);

test('a link holds the whole circuit and opens it again', async () => {
  const { page } = host;
  await waitForModules(page);
  await openSample(page, 'led-buton');
  const before = await project(page);
  // The clipboard of the computer is left alone: what would be copied is looked at instead.
  await page.evaluate(() => {
    document.execCommand = (command) => {
      if (command === 'copy') window.copied = document.activeElement.value;
      return command === 'copy';
    };
  });
  await tool(page, 'share');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="share"]').dataset.length) > 100);
  await page.click(byId('share-web'));
  link = await page.evaluate(() => window.copied);
  assert.match(link, /^https:\/\/venarus\.github\.io\/arc-labs\/#devre=1[\w-]{100,}$/);
  await page.fill(byId('share-paste'), 'Merhaba, devre burada: https://example.com/');
  await page.click(byId('share-open'));
  await page.waitForSelector(byId('share-wrong'));
  await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/rename', name: 'Eski' }));
  await page.fill(byId('share-paste'), `Şuna bak: ${link} nasıl?`);
  await openedAfter(page, () => page.click(byId('share-open')), () => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === 'Buton ile LED');
  const again = await project(page);
  assert.deepEqual(parts(again), parts(before));
  assert.equal(again.nets.length, before.nets.length);
  assert.equal(await page.locator(byId('card-share')).count(), 0, 'the circuit is in sight');
});

test('a link of the application opens in the window that is there', async () => {
  const { page } = host;
  await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/rename', name: 'Eski' }));
  const address = `arclabs://devre/${link.split('=')[1]}`;
  await openedAfter(
    page,
    async () => assert.equal(await startSecondInstance({ userDataDir: folders[0], args: [address] }), 0),
    () => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === 'Buton ile LED',
  );
});

test('circuits of the gallery are listed and opened as copies', async () => {
  const { page } = host;
  await tool(page, 'gallery');
  await page.click(byId('gallery-fetch'));
  await page.waitForSelector(`${byId('gallery')}[data-count="0"]`);
  const code = link.split('=')[1];
  const entry = (number, title, body) => ({ number, title: `[Devre] ${title}`, body: `### Ne yapıyor?\n\n${body}\n\n### Devre kodu\n\n${code}`, user: { login: 'ayse' }, created_at: '2026-12-01T08:00:00Z', reactions: { total_count: 2 } });
  writeFileSync(gallery, JSON.stringify([entry(12, 'Kapı zili', 'Düğmeye basınca yanar.'), entry(9, 'İkinci', 'Aynı devre.'), { number: 3, title: 'Soru', body: 'Devre yok' }]));
  await page.click(byId('gallery-fetch'));
  await page.waitForSelector(`${byId('gallery')}[data-count="2"]`);
  assert.match(await page.locator(byId('gallery-12')).innerText(), /Kapı zili[\s\S]*Düğmeye basınca yanar\.[\s\S]*ayse/);
  // One's own: the form opens in the browser, which the test build leaves out.
  await page.click(`${byId('gallery-mine')} summary`);
  await page.fill(byId('gallery-title'), 'Benim devrem');
  await page.click(byId('gallery-submit'));
  await page.waitForSelector(byId('gallery-sent'));
  await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/rename', name: 'Eski' }));
  await openedAfter(page, () => page.click(byId('gallery-open-12')), () => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === 'Buton ile LED');
});

test('two windows build on one bench', async () => {
  const { page } = host;
  await tool(page, 'collab');
  await page.fill(byId('collab-name'), 'Ayşe');
  await page.click(byId('collab-open'));
  await page.waitForSelector(`${byId('collab')}[data-role="host"]`);
  const code = (await page.locator(byId('collab-own-code')).innerText()).trim();
  assert.match(code, /^[A-Z2-9]{4} [A-Z2-9]{4}$/);

  guest = await launchApp({ userDataDir: folders[1], size, view: 'simple' });
  const second = guest.page;
  await second.click(byId('welcome-tool-collab'));
  await second.fill(byId('collab-name'), 'Mehmet');
  await second.fill(byId('collab-address'), '127.0.0.1');
  await second.fill(byId('collab-code'), 'AAAA 2222');
  await second.click(byId('collab-join'));
  await second.waitForSelector(`${byId('collab-problem')}[data-problem="code"]`);
  await second.fill(byId('collab-code'), code.toLowerCase());
  await second.click(byId('collab-join'));
  await second.waitForSelector(byId('workspace'));
  await second.waitForSelector(`${byId('collab-people')}[data-count="2"]`);
  assert.deepEqual(await project(second), await project(page));
  assert.match(await page.locator(byId('collab-person-1')).innerText(), /Mehmet/);

  // Each sees what the other does, and undo takes back only one's own.
  const change = (at, reference, parameterId, value) =>
    at.evaluate(
      ([wanted, parameter, next]) => {
        const { session } = window.__NOTREDA_TEST_HOOK__;
        const component = session.getDocument().components.find((entry) => entry.reference === wanted);
        session.dispatch({ type: 'component/set-parameter', componentId: component.id, parameterId: parameter, value: next });
      },
      [reference, parameterId, value],
    );
  const until = (at, reference, parameterId, value) =>
    at.waitForFunction(([wanted, parameter, next]) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((entry) => entry.reference === wanted)?.parameters[parameter] === next, [reference, parameterId, value]);
  await change(second, 'R1', 'resistance', 1000);
  await until(page, 'R1', 'resistance', 1000);
  await change(page, 'R1', 'tolerance', 1);
  await until(second, 'R1', 'tolerance', 1);
  await second.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.undo());
  await until(page, 'R1', 'resistance', 470);
  assert.equal((await project(second)).components.find((component) => component.reference === 'R1').parameters.tolerance, 1);

  // Who has chosen what.
  await second.evaluate(() => {
    const { session, stores } = window.__NOTREDA_TEST_HOOK__;
    stores.ui.setState({ selection: { kind: 'component', id: session.getDocument().components.find((entry) => entry.reference === 'R1').id } });
  });
  await page.waitForFunction(() => /R1/.test(document.querySelector('[data-testid="collab-person-1"]')?.textContent ?? ''));
  await page.waitForTimeout(500);
  assert.deepEqual(await project(second), await project(page));

  await page.click(byId('collab-leave'));
  await second.waitForSelector(byId('collab-ended'));
  assert.equal((await project(second)).components.length, (await project(page)).components.length, 'the copy stays');
  assert.deepEqual([...host.consoleErrors, ...guest.consoleErrors], []);
});
