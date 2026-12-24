/**
 * End-to-end: coding with blocks. The ready circuit is opened, blocks are dragged from the palette into the program
 * and into gaps, thrown away again and undone; the board runs what they stand for, and code that was changed by
 * hand is not overwritten without asking.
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

const code = () => page.locator(byId('blocks-code')).innerText();
const count = async () => Number(await page.locator(byId('blocks')).getAttribute('data-count'));
const sketch = () =>
  page.evaluate(() => {
    const { sketches } = window.__NOTREDA_TEST_HOOK__.session.getDocument().extensions['@notreda/simulation'];
    return Object.values(sketches)[0].source;
  });

/** Drags a block by its left end to a point of another element. */
async function drag(from, to, dx = 20, dy = 10) {
  await from.scrollIntoViewIfNeeded();
  const [start, goal] = [await from.boundingBox(), await to.boundingBox()];
  await page.mouse.move(start.x + 5, start.y + 10);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 40, { steps: 3 });
  await page.mouse.move(goal.x + dx, goal.y + dy, { steps: 6 });
  await page.mouse.up();
}

test('a ready circuit begins with blocks for its parts', async () => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId('tool-entry-blocks'));
  await page.click(byId('blocks-ready'));
  const discard = page.locator(byId('unsaved-discard'));
  await Promise.race([discard.waitFor().then(() => discard.click()), page.waitForSelector(byId('blocks'))]);
  await page.waitForSelector(byId('blocks'));
  assert.equal(await page.locator(byId('blocks')).getAttribute('data-problems'), '0');
  const text = await code();
  for (const line of ['pinMode(2, INPUT_PULLUP);', 'if (digitalRead(2) == LOW) {', 'digitalWrite(9, HIGH);']) assert.ok(text.includes(line), line);
  // What is shown is what is on the board.
  assert.equal((await sketch()).trim(), text.replaceAll('\u200b', '').trim());
});

test('blocks are dragged into the program and into gaps', async () => {
  await page.click(byId('blocks-category-control'));
  await drag(page.locator(byId('sample-repeat')), page.locator(byId('blocks-setup')).locator('.nl-steps'));
  await page.waitForSelector(`${byId('blocks-setup')} ${byId('block-repeat')}`);
  await page.click(byId('blocks-category-pins'));
  await drag(page.locator(byId('sample-toggle')), page.locator(`${byId('block-repeat')} .nl-steps`));
  await page.waitForSelector(`${byId('block-repeat')} ${byId('block-toggle')}`);
  await drag(page.locator(byId('sample-analog')), page.locator(`${byId('blocks-setup')} ${byId('gap-repeat-times')}`), 8);
  await page.waitForSelector(`${byId('block-repeat')} ${byId('block-analog')}`);
  assert.match(await code(), /for \(int i = analogRead\(A0\); i > 0; i--\) \{\s+digitalWrite\(9, !digitalRead\(9\)\);/);
  // A test does not fit into a number.
  const before = await code();
  await drag(page.locator(byId('sample-pressed')), page.locator(`${byId('block-repeat')} ${byId('block-analog')}`));
  assert.equal(await code(), before);
});

test('typing into a gap is one step to undo, throwing away another', async () => {
  await page.click(byId('blocks-category-time'));
  await drag(page.locator(byId('sample-wait')), page.locator(byId('blocks-loop')).locator('.nl-steps').first(), 20, 4);
  const gap = page.locator(`${byId('blocks-loop')} ${byId('gap-wait-ms')}`);
  await gap.fill('250');
  assert.match(await code(), /delay\(250\);/);
  const blocks = await count();
  await drag(page.locator(byId('block-repeat')), page.locator(byId('blocks-palette')), 60, 200);
  await page.waitForFunction((expected) => Number(document.querySelector('[data-testid="blocks"]').dataset.count) === expected, blocks - 3);
  await page.click(byId('toolbar-undo'));
  await page.waitForSelector(byId('block-repeat'));
  assert.equal(await count(), blocks);
  await page.locator(byId('block-repeat')).click({ position: { x: 3, y: 12 } });
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => !document.querySelector('[data-testid="blocks-setup"] [data-testid="block-repeat"]'));
  // The key belonged to the blocks: no part has left the bench.
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.filter((part) => part.reference.startsWith('D')).length), 1);
});

test('an empty test says what is missing', async () => {
  await page.click(byId('blocks-category-control'));
  await page.locator(byId('sample-while')).click({ position: { x: 3, y: 10 } });
  await page.waitForSelector(`${byId('blocks')}[data-problems="1"]`);
  assert.match(await page.locator('.nl-block__problem').textContent(), /Koşul boş/);
  await page.keyboard.press('Delete');
  await page.waitForSelector(`${byId('blocks')}[data-problems="0"]`);
});

test('the board runs the blocks and writes on the serial monitor; a change is loaded', async () => {
  await page.click(byId('blocks-category-screen'));
  await page.locator(byId('sample-print')).click({ position: { x: 3, y: 10 } });
  await page.click(byId('blocks-run'));
  await page.click(byId('blocks-tab-serial'));
  await page.waitForFunction(() => document.querySelector('[data-testid="blocks-serial"]')?.textContent.includes('Merhaba'), undefined, { timeout: 60_000 });
  await page.fill(`${byId('blocks-loop')} ${byId('gap-print-text')}`, 'Selam');
  await page.click(byId('blocks-load'));
  await page.waitForFunction(() => document.querySelector('[data-testid="blocks-serial"]')?.textContent.includes('Selam'), undefined, { timeout: 30_000 });
  await page.click(byId('blocks-stop'));
});

test('code changed by hand is kept until the user decides for the blocks', async () => {
  await page.click(byId('blocks-tab-code'));
  await page.click(byId('blocks-open-code'));
  const editor = page.locator(`${byId('sim-workbench')} textarea`).first();
  await editor.waitFor();
  await editor.press('Control+End');
  await editor.pressSequentially('// elle');
  await page.click(byId('tab-design3d'));
  await page.click(byId('toolbar-tools'));
  await page.click(byId('tool-entry-blocks'));
  await page.waitForSelector(byId('blocks-restore'));
  assert.match(await sketch(), /\/\/ elle/);
  await page.click(byId('blocks-restore'));
  await page.waitForFunction(() => !document.querySelector('[data-testid="blocks-restore"]'));
  assert.doesNotMatch(await sketch(), /\/\/ elle/);
  assert.deepEqual(consoleErrors, []);
});
