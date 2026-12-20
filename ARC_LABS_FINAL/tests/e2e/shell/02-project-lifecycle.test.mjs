/**
 * End-to-end: project creation from a sample, context-sensitive properties,
 * undo/redo, atomic saving, loading, recent projects, corrupted files,
 * unsaved-changes guard, validation, export and import.
 */
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  appVersion,
  assert,
  byId,
  chooseMenu,
  closeApp,
  commitField,
  createUserDataDir,
  hook,
  launchApp,
  openSample,
  removeDir,
  screenshot,
  startSecondInstance,
  stubDialogs,
  text,
} from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = path.join(userDataDir, 'projeler');
const projectFile = path.join(workDir, 'led-devresi.arclabs');

const fieldValue = (testId) => page.inputValue(byId(testId));
const selectComponent = (reference) => page.click(byId(`outline-component-${reference}`));
const waitSaved = () => page.waitForSelector(`${byId('status-save')}[data-state="saved"]`);

before(async () => {
  fs.mkdirSync(workDir, { recursive: true });
  ({ app, page, consoleErrors } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('opens a sample circuit and shows only properties relevant to the selection', async () => {
  await openSample(page, 'led-resistor');
  assert.equal(await text(page, 'status-project'), 'LED ve Akım Sınırlama Direnci');
  for (const id of ['outline-component-V1', 'outline-component-R1', 'outline-component-D1', 'outline-net-VCC', 'outline-net-NET1', 'outline-net-GND', 'outline-wire-wire_1']) {
    assert.equal(await page.locator(byId(id)).count(), 1, `${id} is listed`);
  }
  const panel = page.locator(byId('properties-panel'));
  assert.equal(await panel.getAttribute('data-selection'), 'none');
  assert.equal(await fieldValue('prop-project-name'), 'LED ve Akım Sınırlama Direnci');
  assert.equal(await text(page, 'prop-count-components'), '3');
  assert.equal(await text(page, 'prop-project-file'), 'Henüz kaydedilmedi');

  await selectComponent('R1');
  assert.equal(await panel.getAttribute('data-selection'), 'component');
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · R1');
  assert.equal(await text(page, 'prop-type'), 'Direnç');
  assert.equal(await fieldValue('prop-param-resistance'), '330 Ω');
  assert.equal(await fieldValue('prop-param-powerRating'), '250 mW');
  assert.equal(await fieldValue('prop-position-x'), '0');
  const sections = await panel.locator('.nl-section__header h3').allInnerTexts();
  assert.deepEqual(sections, ['GENEL', 'ELEKTRİKSEL PARAMETRELER', 'KONUM', 'DÖNÜŞ', 'PİNLER', 'BAĞLANTILAR']);
  const pins = await page.locator(`${byId('prop-pins')} tbody tr`).allInnerTexts();
  assert.deepEqual(pins.map((row) => row.replace(/\s+/g, ' ').trim()), ['1 Pasif VCC', '2 Pasif NET1']);
  assert.equal(await page.locator(`${byId('prop-connections')} li`).count(), 2);
  await screenshot(page, '10-ornek-devre-bilesen-ozellikleri');

  await page.click(byId('outline-wire-wire_1'));
  assert.equal(await panel.getAttribute('data-selection'), 'wire');
  assert.deepEqual(await panel.locator('.nl-section__header h3').allInnerTexts(), ['GENEL', 'UÇLAR']);
  assert.equal(await fieldValue('prop-wire-color'), '#B03A2E');

  await page.click(byId('outline-net-GND'));
  assert.equal(await panel.getAttribute('data-selection'), 'net');
  assert.equal(await fieldValue('prop-net-name'), 'GND');
  assert.equal(await page.locator(`${byId('prop-net-pins')} li`).count(), 2);
  // The position marker of the selected component can also be picked in the reference grid.
  await page.keyboard.press('Escape');
  assert.equal(await panel.getAttribute('data-selection'), 'none');
});

test('edits parameters, position and names as undoable commands', async () => {
  await selectComponent('R1');
  await commitField(page, 'prop-param-resistance', '4k7');
  assert.equal(await fieldValue('prop-param-resistance'), '4,7 kΩ');
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved');
  assert.equal(await page.locator('.nl-titlebar__dirty').count(), 1);
  assert.match(await page.getAttribute(byId('toolbar-undo'), 'data-tip'), /Geri Al: Parametreyi değiştir/);

  await page.click(byId('toolbar-undo'));
  assert.equal(await fieldValue('prop-param-resistance'), '330 Ω');
  assert.equal(await page.getAttribute(byId('toolbar-redo'), 'aria-disabled'), 'false');
  assert.equal(await page.locator('.nl-titlebar__dirty').count(), 0, 'undoing back to the loaded state is clean again');
  await page.click(byId('toolbar-redo'));
  assert.equal(await fieldValue('prop-param-resistance'), '4,7 kΩ');
  await page.keyboard.press('Control+z');
  assert.equal(await fieldValue('prop-param-resistance'), '330 Ω');
  await page.keyboard.press('Control+y');
  assert.equal(await fieldValue('prop-param-resistance'), '4,7 kΩ');

  await commitField(page, 'prop-position-x', '12,7');
  await commitField(page, 'prop-rotation-y', '90');
  assert.equal(await fieldValue('prop-position-x'), '12,7');
  assert.equal(await fieldValue('prop-rotation-y'), '90');

  // Invalid input is rejected, marked and never reaches the document.
  await commitField(page, 'prop-param-resistance', 'yüksek');
  assert.equal(await page.getAttribute(byId('prop-param-resistance'), 'aria-invalid'), 'true');
  await page.click(byId('prop-param-resistance'));
  await page.keyboard.press('Escape');
  assert.equal(await fieldValue('prop-param-resistance'), '4,7 kΩ');
  await commitField(page, 'prop-reference', '1R');
  assert.equal(await page.getAttribute(byId('prop-reference'), 'aria-invalid'), 'true');
  assert.equal(await page.locator(byId('outline-component-R1')).count(), 1);
  await commitField(page, 'prop-reference', 'R10');
  assert.equal(await page.locator(byId('outline-component-R10')).count(), 1);
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · R10');

  await selectComponent('D1');
  await page.selectOption(byId('prop-param-color'), 'green');
  assert.equal(await fieldValue('prop-param-color'), 'green');
  const document = await hook(page, () => window.__NOTREDA_TEST_HOOK__.session.getDocument());
  assert.equal(document.components[1].parameters.resistance, 4700);
  assert.deepEqual(document.components[1].transform, { position: { x: 12.7, y: 0, z: 0 }, rotation: { x: 0, y: 90, z: 0 } });
  assert.equal(document.components[2].parameters.color, 'green');
  assert.deepEqual(await hook(page, () => window.__NOTREDA_TEST_HOOK__.session.getHistoryDepth()), { undo: 5, redo: 0 });
});

test('saves with "Farklı Kaydet" atomically and keeps a backup on the next save', async () => {
  await stubDialogs(app, { save: projectFile });
  await chooseMenu(page, 'file', 'save-as');
  await waitSaved();
  assert.match(await text(page, 'status-save'), /^Kaydedildi \d{2}:\d{2}$/);
  assert.equal(await page.locator('.nl-titlebar__dirty').count(), 0);
  const raw = fs.readFileSync(projectFile);
  assert.notEqual(raw.subarray(0, 3).toString('hex'), 'efbbbf', 'no byte order mark');
  const saved = JSON.parse(raw.toString('utf8'));
  assert.equal(saved.schemaVersion, '1.0.0');
  assert.deepEqual(Object.keys(saved), ['schemaVersion', 'id', 'name', 'metadata', 'settings', 'definitions', 'components', 'nets', 'wires', 'schematic', 'pcb']);
  assert.equal(saved.components[1].reference, 'R10');
  assert.equal(saved.components[1].parameters.resistance, 4700);
  assert.equal(saved.metadata.generator.version, appVersion);
  assert.ok(!raw.toString('utf8').includes(userDataDir), 'the file contains no absolute path');
  assert.deepEqual(fs.readdirSync(workDir), ['led-devresi.arclabs'], 'no temporary or backup file after the first save');

  await page.keyboard.press('Escape');
  assert.equal(await text(page, 'prop-project-file'), projectFile);
  await page.click(byId('outline-net-NET1'));
  await commitField(page, 'prop-net-name', 'LED_ANOT');
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved');
  await page.keyboard.press('Control+s');
  await waitSaved();
  assert.deepEqual(fs.readdirSync(workDir).sort(), ['led-devresi.arclabs', 'led-devresi.arclabs.bak']);
  assert.equal(JSON.parse(fs.readFileSync(projectFile, 'utf8')).nets[1].name, 'LED_ANOT');
  assert.equal(JSON.parse(fs.readFileSync(`${projectFile}.bak`, 'utf8')).nets[1].name, 'NET1');
});

test('lists the saved project under recent projects and reloads it unchanged', async () => {
  await chooseMenu(page, 'file', 'close');
  await page.waitForSelector(byId('welcome-screen'));
  const recent = page.locator(`${byId('welcome-recent-list')} li`);
  assert.equal(await recent.count(), 1);
  const entry = await recent.first().innerText();
  assert.ok(entry.includes('LED ve Akım Sınırlama Direnci') && entry.includes(projectFile));
  await screenshot(page, '11-karsilama-son-projeler');
  await recent.first().locator('.nl-welcome__row').click();
  await page.waitForSelector(byId('workspace'));
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'saved');
  await selectComponent('R10');
  assert.equal(await fieldValue('prop-param-resistance'), '4,7 kΩ');
  assert.equal(await fieldValue('prop-position-x'), '12,7');
  assert.equal(await page.locator(byId('outline-net-LED_ANOT')).count(), 1);
  assert.equal(await page.getAttribute(byId('toolbar-undo'), 'aria-disabled'), 'true', 'history starts empty after loading');
});

test('refuses corrupted or unsupported files without modifying them', async () => {
  const valid = fs.readFileSync(projectFile, 'utf8');
  const project = JSON.parse(valid);
  const cases = [
    ['kesik.arclabs', valid.slice(0, Math.floor(valid.length / 2)), 'Proje dosyası okunamıyor', 'PROJECT_PARSE_ERROR'],
    ['ikili.arclabs', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x9f, 0x92]), 'Proje dosyası okunamıyor', 'PROJECT_PARSE_ERROR'],
    ['sema.arclabs', JSON.stringify({ ...project, components: 5 }), 'Arc Labs proje şemasına uymuyor', 'PROJECT_SCHEMA_INVALID'],
    ['gelecek.arclabs', JSON.stringify({ ...project, schemaVersion: '9.0.0' }), 'desteklenmeyen bir şema sürümüyle', 'PROJECT_VERSION_UNSUPPORTED'],
    ['yinelenen.arclabs', JSON.stringify({ ...project, components: [...project.components, project.components[0]] }), 'yinelenen kimlikler', 'PROJECT_INTEGRITY_ERROR'],
    ['baska.arclabs', JSON.stringify({ hello: 'world' }), 'şema sürümü bulunamadı', 'PROJECT_VERSION_MISSING'],
  ];
  for (const [name, content, message, code] of cases) {
    const file = path.join(workDir, name);
    fs.writeFileSync(file, content);
    const before = fs.readFileSync(file);
    await stubDialogs(app, { open: file });
    await chooseMenu(page, 'file', 'open');
    await page.waitForSelector(byId('dialog-error'));
    assert.ok((await text(page, 'error-message')).includes(message), `${name}: Turkish explanation`);
    assert.ok((await page.locator(byId('error-details')).textContent()).includes(code), `${name}: error code ${code}`);
    if (name === 'sema.arclabs') {
      await page.click('.nl-details summary');
      assert.match(await page.locator(byId('error-details')).innerText(), /\/components: Expected array/);
      await screenshot(page, '12-bozuk-dosya-hata-penceresi');
    }
    await page.click(byId('error-close'));
    assert.ok(fs.readFileSync(file).equals(before), `${name}: file is byte-for-byte unchanged`);
    assert.equal(await text(page, 'status-project'), 'LED ve Akım Sınırlama Direnci', `${name}: the open project is still there`);
    fs.rmSync(file);
  }
  // A missing file from the recent list is reported, not silently ignored.
  await stubDialogs(app, { open: path.join(workDir, 'yok.arclabs') });
  await chooseMenu(page, 'file', 'open');
  await page.waitForSelector(byId('dialog-error'));
  assert.match(await text(page, 'error-message'), /Dosya bulunamadı/);
  await page.click(byId('error-close'));
});

test('opens files with dangling references and lists every problem in Turkish', async () => {
  const project = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  project.wires.push({ id: 'wire_ghost', netId: 'net_gnd', kind: 'jumper', from: { componentId: 'cmp_missing', pinId: 'p1' }, to: { componentId: 'cmp_v1', pinId: 'neg' } });
  project.components.push({ ...project.components[0], id: 'cmp_orphan', reference: 'X1', definitionId: 'unknown.part', parameters: {} });
  const file = path.join(workDir, 'eksik-basvuru.arclabs');
  fs.writeFileSync(file, JSON.stringify(project));
  await stubDialogs(app, { open: file });
  await chooseMenu(page, 'file', 'open');
  await page.waitForSelector(byId('outline-component-X1'));
  await page.click(byId('bottom-tab-errors'));
  const errors = await page.locator(byId('bottom-body')).innerText();
  assert.match(errors, /Bağlantı, projede bulunmayan bir bileşene başvuruyor: cmp_missing/);
  await page.click(byId('bottom-tab-warnings'));
  assert.match(await page.locator(byId('bottom-body')).innerText(), /X1: bileşen tanımı bulunamadı \(unknown\.part\)/);
  await page.click(byId('outline-component-X1'));
  assert.match(await text(page, 'prop-unresolved'), /Bileşen tanımı bulunamadı/);
  assert.equal(await text(page, 'prop-type'), '—');
  await page.click(byId('bottom-toggle'));
});

test('asks before discarding unsaved changes - on close and on window close', async () => {
  await page.click(byId('outline-component-V1'));
  await commitField(page, 'prop-param-voltage', '5');
  assert.equal(await fieldValue('prop-param-voltage'), '5 V');
  await chooseMenu(page, 'file', 'close');
  await page.waitForSelector(byId('dialog-unsaved'));
  assert.match(await page.locator(byId('dialog-unsaved')).innerText(), /“LED ve Akım Sınırlama Direnci” projesindeki değişiklikler kaydedilsin mi\?/);
  await page.click(byId('unsaved-cancel'));
  assert.equal(await page.locator(byId('workspace')).count(), 1);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.waitForSelector(byId('dialog-unsaved'));
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, 'the window stays open while work is unsaved');
  await page.click(byId('unsaved-cancel'));

  await chooseMenu(page, 'file', 'close');
  await page.click(byId('unsaved-discard'));
  await page.waitForSelector(byId('welcome-screen'));
});

test('validates in a background worker, exports and imports', async () => {
  await page.locator(`${byId('welcome-recent-list')} li .nl-welcome__row`).filter({ hasText: 'led-devresi.arclabs' }).click();
  await page.waitForSelector(byId('workspace'));
  await chooseMenu(page, 'tools', 'validate');
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="true"]`);
  await page.waitForFunction(() => document.querySelector('[data-testid="bottom-body"]')?.textContent?.includes('Proje doğrulandı: sorun bulunamadı.'));

  const netlistFile = path.join(workDir, 'baglantilar.json');
  await stubDialogs(app, { save: netlistFile });
  await chooseMenu(page, 'file', 'export-netlist-json');
  await page.waitForFunction(() => document.querySelector('[data-testid="bottom-body"]')?.textContent?.includes('Dışa aktarıldı'));
  const netlist = JSON.parse(fs.readFileSync(netlistFile, 'utf8'));
  assert.equal(netlist.format, 'notreda.netlist');
  assert.deepEqual(netlist.nets.map((net) => net.name), ['VCC', 'LED_ANOT', 'GND']);

  const bomFile = path.join(workDir, 'malzeme.csv');
  await stubDialogs(app, { save: bomFile });
  await chooseMenu(page, 'file', 'export-bom-csv');
  await page.waitForFunction((count) => (document.querySelector('[data-testid="bottom-body"]')?.textContent?.match(/Dışa aktarıldı/g) ?? []).length >= count, 2);
  assert.match(fs.readFileSync(bomFile, 'utf8'), /^\ufeffReferans,Tanım Kimliği,Ad/);

  const copyFile = path.join(workDir, 'kopya.json');
  await stubDialogs(app, { save: copyFile });
  await chooseMenu(page, 'file', 'export-notreda-json');
  await page.waitForFunction((count) => (document.querySelector('[data-testid="bottom-body"]')?.textContent?.match(/Dışa aktarıldı/g) ?? []).length >= count, 3);
  const originalId = await hook(page, () => window.__NOTREDA_TEST_HOOK__.session.getDocument().id);

  await stubDialogs(app, { open: copyFile });
  await chooseMenu(page, 'file', 'import');
  await page.waitForFunction((previous) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.id !== previous, originalId);
  assert.equal(await text(page, 'status-project'), 'LED ve Akım Sınırlama Direnci');
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved', 'an imported copy has no file yet');
  await page.keyboard.press('Escape');
  assert.equal(await text(page, 'prop-project-file'), 'Henüz kaydedilmedi');
});

test('opens a project passed on the command line and hands files over to the running instance', async () => {
  // Two saved projects, created with the application's own serializer.
  const first = path.join(workDir, 'birinci.arclabs');
  const second = path.join(workDir, 'ikinci.arclabs');
  const template = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  fs.writeFileSync(first, JSON.stringify({ ...template, id: 'prj_first', name: 'Birinci Proje' }));
  fs.writeFileSync(second, JSON.stringify({ ...template, id: 'prj_second', name: 'İkinci Proje' }));

  const associationData = createUserDataDir();
  // File association: the operating system starts the application with the file as argument.
  const instance = await launchApp({ shellOnly: true, userDataDir: associationData, args: [first], screen: 'workspace' });
  try {
    assert.equal(await text(instance.page, 'status-project'), 'Birinci Proje');
    assert.equal(await instance.page.getAttribute(byId('status-save'), 'data-state'), 'saved');

    // A second start does not open a second window: it passes its file to the running instance and exits.
    const exitCode = await startSecondInstance({ shellOnly: true, userDataDir: associationData, args: [second] });
    assert.equal(exitCode, 0);
    await instance.page.waitForFunction(() => document.querySelector('[data-testid="status-project"]')?.textContent === 'İkinci Proje');
    assert.equal(await instance.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);

    // Arguments that are not existing project files are ignored.
    await startSecondInstance({ shellOnly: true, userDataDir: associationData, args: [path.join(workDir, 'yok.arclabs'), '--some-switch', 'C:\\Windows\\win.ini'] });
    await instance.page.waitForTimeout(400);
    assert.equal(await text(instance.page, 'status-project'), 'İkinci Proje');
    assert.equal(await instance.page.locator(byId('dialog-error')).count(), 0);
  } finally {
    await closeApp(instance.app);
    removeDir(associationData);
  }
});

test('finishes without console errors', () => {
  assert.deepEqual(consoleErrors, []);
});
