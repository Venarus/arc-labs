/**
 * End-to-end: the assistant. A sentence becomes a running circuit without any network, the code explainer names the
 * lines of the program, and a language model - here a small server on this computer that speaks the protocol of
 * OpenAI - is asked only after it was switched on; what it answers is checked, and a photo becomes a circuit.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, removeDir, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
let server;
let address;
const asked = [];
const answers = [];
const userDataDir = createUserDataDir();

const BLINK = {
  understood: true,
  summary: 'LED saniyede bir yanıp söner.',
  notes: ['Direncin rengi fotoğrafta seçilemedi; 220 ohm alındı.'],
  name: 'Yanıp sönen LED',
  parts: [
    { ref: 'A1', id: 'board-arduino-uno-r3' },
    { ref: 'R1', id: 'resistor-axial', values: { resistance: 220 } },
    { ref: 'D1', id: 'led-5mm' },
  ],
  nets: { GND: ['A1.GND', 'D1.cathode'], LED: ['R1.2', 'D1.anode'], D13: ['A1.D13', 'R1.1'] },
  code: 'void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(300);\n  digitalWrite(13, LOW);\n  delay(300);\n}\n',
};

before(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      asked.push({ url: request.url, body: body ? JSON.parse(body) : null });
      response.setHeader('content-type', 'application/json');
      if (request.url === '/v1/models') response.end(JSON.stringify({ data: [{ id: 'deneme-modeli' }] }));
      else response.end(JSON.stringify({ choices: [{ message: { content: answers.shift() ?? '' } }] }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${server.address().port}`;
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 }, view: 'simple' }));
});

after(async () => {
  if (app) await closeApp(app);
  server?.close();
  removeDir(userDataDir);
});

const openTool = async (id) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  await page.waitForSelector(byId(`card-${id}`));
};
/** The open circuit was never saved: the question that comes up is answered. */
const leaveUnsaved = async () => {
  const discard = page.locator(byId('unsaved-discard'));
  await discard.waitFor({ timeout: 5_000 }).then(() => discard.click(), () => undefined);
};
const text = (id) => page.locator(byId(id)).innerText();
const brightness = (minimum) =>
  page.waitForFunction(
    (least) => {
      const { session, stores } = window.__NOTREDA_TEST_HOOK__;
      const led = session.getDocument().components.find((part) => part.reference.startsWith('D'));
      return (stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === led?.id)?.quantities.brightness ?? 0) > least;
    },
    minimum,
    { timeout: 60_000 },
  );

test('the start page builds a circuit from one line', async () => {
  await waitForModules(page);
  await page.fill(byId('welcome-wish'), 'televizyon');
  await page.press(byId('welcome-wish'), 'Enter');
  assert.match(await text('welcome-wish-lost'), /anlayamadım/);
  await page.fill(byId('welcome-wish'), 'butona basınca LED yansın');
  await page.click(byId('welcome-wish-build'));
  await page.waitForSelector(`${byId('proposal')}[data-built="true"]`, { timeout: 30_000 });
  const parts = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.map((part) => part.definitionId));
  assert.ok(parts.includes('button-tactile-6mm') && parts.includes('led-5mm'), parts.join());
});

test('a sentence becomes a circuit that runs, without the internet', async () => {
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.fill(byId('describe-sentence'), 'bana mutluluk ver');
  await page.click(byId('describe-make'));
  assert.match(await text('describe-message'), /Ne ölçüleceğini/);

  await page.fill(byId('describe-sentence'), 'karanlıkta yanan lamba yap');
  await page.press(byId('describe-sentence'), 'Enter');
  assert.match(await text('proposal-summary'), /Işık .* LED/);
  assert.equal(await page.getAttribute(byId('proposal'), 'data-offline'), 'true');
  await page.click(byId('proposal-build'));
  await leaveUnsaved();
  await page.waitForSelector(`${byId('proposal')}[data-built="true"]`);
  const parts = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.map((part) => part.definitionId));
  assert.ok(parts.includes('photoresistor-gl5528') && parts.includes('board-arduino-uno-r3') && parts.includes('led-5mm'), parts.join());
  // Darkness: the light on the LDR of the opened circuit is taken away, then it is run.
  await page.evaluate(() => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    const sensor = session.getDocument().components.find((part) => part.definitionId === 'photoresistor-gl5528');
    session.dispatch({ type: 'component/set-parameter', componentId: sensor.id, parameterId: 'illuminance', value: 1 });
  });
  await page.click(byId('proposal-run'));
  await brightness(0.05);
  assert.deepEqual(asked, []);
});

test('the explainer names the lines of the program and the parts at its pins', async () => {
  await openTool('explain');
  assert.match(await text('explain-overview'), /LED/);
  const lines = await page.locator('.nl-explain__lines > li').count();
  const pinMode = page.locator('.nl-explain__lines > li', { hasText: 'pinMode' }).first();
  assert.match(await pinMode.locator('p').innerText(), /çalıştıracak/);
  await page.click(byId('explain-deep'));
  assert.match(await pinMode.locator('p').innerText(), /40 mA/);
  await pinMode.locator('button').click();
  assert.equal(await page.locator('.nl-explain__lines > li > p').count(), 1);
  assert.ok(lines > 5);
  await page.click(byId('explain-all'));
  assert.ok((await page.locator('.nl-explain__lines > li > p').count()) > 5);
});

test('the photo tool says what it needs, and the model is asked only once it is switched on', async () => {
  await openTool('photo');
  assert.match(await text('photo-need'), /dil modeli/);
  await page.setInputFiles(byId('photo-file'), { name: 'devre.png', mimeType: 'image/png', buffer: await page.locator(byId('viewport')).screenshot() });
  await page.waitForSelector(byId('photo-picture'));
  assert.equal(await page.locator(byId('photo-read')).count(), 0);

  await page.click(byId('model-enabled'));
  await page.fill(byId('model-address'), 'http://example.com');
  await page.fill(byId('model-name'), 'x');
  await page.click(byId('model-save'));
  await page.waitForSelector(byId('model-message'));
  assert.match(await text('model-message'), /https/);
  await page.fill(byId('model-address'), address);
  await page.click(byId('model-names'));
  await page.waitForFunction(() => /1 model bulundu/.test(document.querySelector('[data-testid="model-message"]')?.textContent ?? ''));
  await page.fill(byId('model-name'), 'deneme-modeli');
  await page.click(byId('model-save'));
  await page.waitForSelector(byId('photo-read'));
  assert.deepEqual(asked.map((entry) => entry.url), ['/v1/models']);
});

test('a wrong answer goes back once, the corrected circuit is built from the photo', async () => {
  asked.length = 0;
  answers.push(JSON.stringify({ ...BLINK, nets: { ...BLINK.nets, LED: ['R1.2', 'D1.plus'] } }), `İşte devre:\n\`\`\`json\n${JSON.stringify(BLINK)}\n\`\`\``);
  await page.click(byId('photo-read'));
  await page.waitForSelector(byId('proposal'));
  assert.equal(asked.length, 2);
  assert.match(asked[0].body.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  assert.match(asked[1].body.messages[1].content[0].text, /no pin "plus"/);
  assert.match(await text('proposal-notes'), /220 ohm/);
  assert.equal(await page.getAttribute(byId('proposal'), 'data-offline'), 'false');
  await page.click(byId('toolbar-sim-stop'));
  await page.click(byId('proposal-build'));
  await leaveUnsaved();
  await page.waitForSelector(`${byId('proposal')}[data-built="true"]`);
  await page.click(byId('proposal-run'));
  await brightness(0.05);
});

test('the key and the address stay in the profile of the user, and nothing is asked when switched off', async () => {
  const stored = JSON.parse(readFileSync(path.join(userDataDir, 'assistant.json'), 'utf8'));
  assert.equal(stored.baseUrl, address);
  await page.click(byId('model-enabled'));
  await page.waitForFunction(() => document.querySelector('[data-testid="model-state"]')?.textContent === 'kapalı');
  await openTool('describe');
  assert.equal(await page.locator(byId('describe-ask')).count(), 0);
  assert.deepEqual(consoleErrors, []);
});
