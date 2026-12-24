/**
 * End-to-end: the unified shell with the four real modules — Turkish interface, the five
 * workspaces, the component library with its 1793 real components (103 of the core library,
 * 1690 of the expansion package), capability indicators, settings and the module manager.
 */
import { after, before, test } from 'node:test';
import { appVersion, assert, byId, chooseMenu, closeApp, createProject, createUserDataDir, launchApp, removeDir, screenshot, text, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('starts in Turkish and activates the four modules of the product', async () => {
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'tr');
  assert.match(await page.locator(byId('welcome-screen')).innerText(), /Yeni Proje/);
  await createProject(page, 'Kabuk Denemesi');
  await waitForModules(page);
  assert.equal(await text(page, 'status-modules'), 'Modüller 4/4');
  const modules = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.registry.list().map((record) => ({ id: record.id, status: record.status, version: record.version })));
  assert.deepEqual(modules.map((record) => `${record.id}:${record.status}`).sort(), ['@notreda/components:active', '@notreda/engine3d:active', '@notreda/pcb-schematic:active', '@notreda/simulation:active']);
  for (const record of modules) assert.match(record.version, /^\d+\.\d+\.\d+/, `${record.id} reports its version`);
  await screenshot(page, 'urun-00-bos-proje');
});

test('offers the five workspaces and every one of them is available', async () => {
  const labels = await page.locator('[data-testid^="tab-"]').allInnerTexts();
  assert.deepEqual(labels.map((label) => label.trim()), ['3D Tasarım', 'Şematik', 'Simülasyon', 'PCB Tasarımı', '3D PCB']);
  const expectations = { schematic: 'eda-schematic', simulation: 'sim-workbench', pcb: 'eda-pcb', pcb3d: 'eda-pcb3d' };
  for (const [workspace, marker] of Object.entries(expectations)) {
    await page.click(byId(`tab-${workspace}`));
    await page.waitForSelector(byId(marker), { timeout: 30_000 });
    const surface = page.locator(byId(`surface-${workspace}`));
    assert.equal(await surface.getAttribute('data-available'), 'true', `${workspace} is available`);
    assert.equal(await page.locator(byId('surface-open-modules')).count(), 0, 'no "module missing" state is shown');
    assert.equal(await text(page, 'status-workspace'), `Çalışma alanı: ${{ schematic: 'Şematik', simulation: 'Simülasyon', pcb: 'PCB Tasarımı', pcb3d: '3D PCB' }[workspace]}`);
  }
  // The editor workspaces bring their own side panels: those of the shell are folded there.
  await page.click(byId('tab-schematic'));
  assert.equal(await page.locator(byId('left-panel')).count(), 0);
  assert.equal(await page.locator(byId('left-rail')).count(), 1);
  // Ctrl+1 … Ctrl+5 switch the workspaces.
  await page.keyboard.press('Control+1');
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  assert.equal(await page.locator(byId('left-panel')).count(), 1, 'the component panel is back in the 3D workspace');
  assert.equal(await page.getAttribute(byId('toolbar-sim-start'), 'aria-disabled'), 'false');
});

test('lists the 1793 real components with search, categories and capability indicators', async () => {
  const library = await page.evaluate(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.library.getState();
    const fromExpansion = (definition) => (definition.assets.model ?? '').startsWith('expansions/');
    return {
      count: state.definitions.length,
      rejected: state.rejected,
      withModel: state.definitions.filter((definition) => /\.glb$/.test(definition.assets.model ?? '')).length,
      core: state.definitions.filter((definition) => !fromExpansion(definition)).length,
      expansion: state.definitions.filter(fromExpansion).length,
    };
  });
  // The core library and, loaded in the background after it, the expansion package.
  assert.deepEqual(library, { count: 1793, rejected: 0, withModel: 1793, core: 103, expansion: 1690 });
  const packages = await page.evaluate(() => {
    const catalog = window.__NOTREDA_TEST_HOOK__.stores.libraryCatalog.getState().current;
    return { state: catalog.expansions, packages: catalog.packages.map((entry) => `${entry.packageId}:${entry.components}`), landPatterns: catalog.footprints.size };
  });
  assert.deepEqual(packages, { state: 'loaded', packages: ['notreda.component-0.1.0:1690'], landPatterns: 389 });
  const counts = await page.locator(`${byId('library-categories')} > li > .nl-category__header .nl-count`).allInnerTexts();
  assert.equal(counts.length, 14);
  assert.equal(counts.map(Number).reduce((sum, value) => sum + value, 0), 1793);

  // Search in Turkish.
  await page.fill(byId('library-search'), 'direnç');
  const found = await page.locator('[data-testid^="library-item-"]').count();
  assert.ok(found >= 5, `the search for "direnç" finds resistors (${found})`);
  assert.match(await text(page, 'library-result-count'), /\d+ bileşen/);
  assert.equal(await page.locator(byId('library-item-resistor-axial')).count(), 1);

  // Every component says what it can be used for.
  const badges = await page.locator(`${byId('library-caps-resistor-axial')} .nl-cap`).evaluateAll((nodes) => nodes.map((node) => `${node.textContent}:${node.dataset.level}`));
  assert.deepEqual(badges, ['3D:full', 'SİM:full', 'ŞEMA:full', 'PCB:full']);
  await page.fill(byId('library-search'), 'dht11');
  const sensor = await page.locator(`${byId('library-caps-sensor-dht11')} .nl-cap`).evaluateAll((nodes) => nodes.map((node) => `${node.textContent}:${node.dataset.level}`));
  assert.equal(sensor[0], '3D:full');
  assert.equal(sensor[1], 'SİM:full');
  // A breadboard joins what is plugged into it and computes nothing of its own; it says so.
  await page.fill(byId('library-search'), 'breadboard-half-400');
  const bench = await page.locator(`${byId('library-caps-breadboard-half-400')} .nl-cap`).evaluateAll((nodes) => nodes.map((node) => `${node.textContent}:${node.dataset.level}`));
  assert.deepEqual(bench, ['3D:full', 'SİM:partial', 'ŞEMA:none', 'PCB:none']);

  // The detail card: the 3D model to turn with the mouse, the description, parameters and capabilities in words.
  await page.fill(byId('library-search'), 'led-5mm');
  await page.click(byId('library-details-led-5mm'));
  const detail = await page.locator(byId('library-detail-led-5mm')).innerText();
  assert.match(detail, /Simülasyon\s+doğrulanmış, basitleştirilmiş model/);
  // The land pattern of the 5 mm LED was compared with the drawing of a manufacturer.
  assert.match(detail, /PCB\s+doğrulanmış ayak izi/);
  assert.match(detail, /PARAMETRELER/i);
  // The preview is the GLB model of the library itself, drawn in the card.
  const preview = `${byId('library-detail-led-5mm')} ${byId('library-preview-3d')}`;
  await page.waitForSelector(`${preview}[data-state="ready"]`, { timeout: 30_000 });
  const canvas = page.locator(`${preview} canvas`);
  assert.ok(Number(await canvas.getAttribute('data-triangles')) > 100, 'the model of the LED is drawn');
  assert.equal(await canvas.getAttribute('aria-label'), '3D önizleme: Standart LED (5 mm)');
  const firstView = await canvas.screenshot();
  // Dragging turns the model: what the card shows changes.
  const area = await canvas.boundingBox();
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width / 2 + 45, area.y + area.height / 2 + 6, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction((selector) => Number(document.querySelector(selector)?.dataset.yaw) < -1, `${preview} canvas`);
  await page.waitForTimeout(150);
  const turned = await canvas.screenshot();
  assert.notEqual(Buffer.compare(firstView, turned), 0, 'the picture of the model changed with the rotation');
  // The wheel zooms; a double click returns to the first view.
  await page.mouse.wheel(0, -240);
  await page.waitForFunction((selector) => Number(document.querySelector(selector)?.dataset.zoom) < 1, `${preview} canvas`);
  await canvas.dblclick();
  await page.waitForFunction((selector) => Number(document.querySelector(selector)?.dataset.zoom) === 1 && Number(document.querySelector(selector)?.dataset.yaw) > -1, `${preview} canvas`);
  await page.waitForTimeout(150);
  await screenshot(page, 'urun-13-kutuphane-ayrinti');
  // Turning the preview is no edit: nothing was added to the project.
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length), 0);
  // The LED sits on its own verified land pattern: the card has no remark to add.
  assert.equal(await page.locator(byId('library-notes-led-5mm')).count(), 0);
  await page.click(byId('library-details-led-5mm'));
  // A land pattern nobody compared with such a drawing says so in words (the 12 mm buzzer).
  await page.fill(byId('library-search'), 'buzzer-active');
  await page.click(byId('library-details-buzzer-active'));
  assert.match(await page.locator(byId('library-detail-buzzer-active')).innerText(), /PCB\s+ayak izi var, ölçüleri doğrulanmadı/);
  await page.click(byId('library-details-buzzer-active'));
  // A part on the land pattern of a compatible package says what the difference is (the LDR on the 2.54 mm disc pattern).
  await page.fill(byId('library-search'), 'photoresistor-gl5528');
  await page.click(byId('library-details-photoresistor-gl5528'));
  assert.match(await page.locator(byId('library-detail-photoresistor-gl5528')).innerText(), /PCB\s+uyumlu ayak izi \(tam eşleşme değil\)/);
  assert.match(await text(page, 'library-notes-photoresistor-gl5528'), /Bacaklar 2,54 mm aralığa bükülerek takılır/);
  await page.click(byId('library-details-photoresistor-gl5528'));
  await page.fill(byId('library-search'), '');

  // Filter by use: every component takes part in a simulation. Core library: 95 models and 8
  // conductors. Expansion package: 1577 parts with a model, 113 conductors (connectors, headers,
  // terminal blocks). 1745 have a footprint: 67 of the core library, 1678 of the package.
  await page.click(byId('library-filter-simulation'));
  assert.equal(await text(page, 'library-result-count'), '1793 bileşen');
  await page.click(byId('library-filter-pcb'));
  assert.equal(await text(page, 'library-result-count'), '1745 bileşen');
  // A long result is shown a page at a time: no category renders more than its first page of rows.
  const rendered = await page.locator('[data-testid^="library-row-"]').count();
  assert.ok(rendered > 100 && rendered <= 14 * 60, `the first pages of the result are rendered (${rendered} rows)`);
  await page.click(byId('library-filter-all'));

  // Favourites are remembered in the settings.
  await page.fill(byId('library-search'), 'ne555');
  await page.locator(`${byId('library-item-ic-ne555-dip8')} .nl-libitem__favorite`).click();
  await page.fill(byId('library-search'), '');
  await page.click(byId('library-favorites'));
  assert.equal(await page.locator('[data-testid^="library-item-"]').count(), 1);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.favorites.join()), 'ic-ne555-dip8');
  await page.click(byId('library-favorites'));
});

test('files the parts of the expansion package under groups and says that their data is not verified', async () => {
  // "Entegre Devreler": the 15 parts of the core library directly, the 700 of the package under 48 groups.
  await page.click(byId('category-integrated-circuits'));
  const groups = page.locator(`${byId('library-groups-integrated-circuits')} > li`);
  assert.equal(await groups.count(), 48);
  const groupLabels = await page.locator(`${byId('library-groups-integrated-circuits')} > li > button > span:not(.nl-count)`).allInnerTexts();
  assert.deepEqual(groupLabels, [...groupLabels].sort((a, b) => a.localeCompare(b, 'tr')), 'the groups are listed by name');
  for (const label of ['İşlemsel Yükselteçler', 'Lojik Kapılar', 'Doğrusal Regülatörler', 'Zamanlayıcılar', 'Sayısal Zamanlayıcılar']) assert.ok(groupLabels.includes(label), `the group "${label}" exists`);
  assert.equal(await page.locator(byId('library-item-ic-ne555-dip8')).count(), 1, 'the parts of the core library stay directly under the category');
  assert.equal(await page.locator('[data-testid^="library-item-ntc."]').count(), 0, 'no part of the package is rendered before its group is opened');

  // A group opens with its first page; the rest follows on request.
  const opamps = byId('library-group-integrated-circuits-operational-amplifiers');
  assert.match(await page.locator(opamps).innerText(), /İşlemsel Yükselteçler\s*119/);
  await page.click(opamps);
  assert.equal(await page.locator('[data-testid^="library-item-ntc.ana."]').count(), 60);
  assert.equal((await page.locator(byId('library-more')).innerText()).trim(), 'Daha fazla göster (59)');
  await page.click(byId('library-more'));
  assert.equal(await page.locator('[data-testid^="library-item-ntc.ana."]').count(), 119);
  assert.equal(await page.locator(byId('library-more')).count(), 0);
  // The same amplifier in two packages: the rows have the same name and say which package they are.
  assert.equal((await page.locator(byId('library-package-ntc.ana.lm358.soic-8')).innerText()).trim(), 'SOIC-8');
  assert.equal((await page.locator(byId('library-package-ntc.ana.lm358.tssop-8')).innerText()).trim(), 'TSSOP-8');
  await page.locator(byId('library-item-ntc.ana.lm358.soic-8')).scrollIntoViewIfNeeded();
  // The pictures of the rows in view are loaded (they are fetched as the rows come into view).
  await page.waitForFunction(() => {
    const panel = document.querySelector('[data-testid="left-panel"]').getBoundingClientRect();
    const visible = [...document.querySelectorAll('[data-testid^="library-row-ntc.ana."] img')].filter((image) => {
      const box = image.getBoundingClientRect();
      return box.bottom > panel.top && box.top < panel.bottom;
    });
    return visible.length > 5 && visible.every((image) => image.complete && image.naturalWidth > 0);
  });
  await screenshot(page, 'urun-15-genisleme-gruplari');
  await page.click(opamps);
  await page.click(byId('category-integrated-circuits'));

  // The search covers both libraries: type number, Turkish group name, manufacturer.
  await page.fill(byId('library-search'), 'lm358');
  assert.equal(await page.locator(byId('library-item-ic-lm358-dip8')).count(), 1);
  assert.equal(await page.locator(byId('library-item-ntc.ana.lm358.soic-8')).count(), 1);
  await page.fill(byId('library-search'), 'işlemsel yükselteç');
  const found = Number((await text(page, 'library-result-count')).replace(/\D+/g, ''));
  assert.ok(found >= 119, `the Turkish group name finds the operational amplifiers (${found})`);
  await page.fill(byId('library-search'), 'stm32');
  assert.ok((await page.locator('[data-testid^="library-item-ntc.mcu.stm32"]').count()) >= 3);
  // A microcontroller of the package runs sketches; that its data is not verified is said here too.
  const controller = await page.locator(`${byId('library-caps-ntc.mcu.stm32-black-pill')} .nl-cap`).evaluateAll((nodes) => nodes.map((node) => `${node.textContent}:${node.dataset.level}`));
  assert.equal(controller[1], 'SİM:partial');

  // A part of the package: a 3D model that matches its metadata, the simulation model of its family
  // fed with values that are not verified, and a symbol and a footprint that are usable but not
  // presented as verified - the data of the package has not been reviewed.
  await page.fill(byId('library-search'), 'ntc.ana.lm358.soic-8');
  const badges = await page.locator(`${byId('library-caps-ntc.ana.lm358.soic-8')} .nl-cap`).evaluateAll((nodes) => nodes.map((node) => `${node.textContent}:${node.dataset.level}`));
  assert.deepEqual(badges, ['3D:full', 'SİM:partial', 'ŞEMA:partial', 'PCB:partial']);
  // Its picture is the WebP rendering the package brings.
  const picture = page.locator(`${byId('library-row-ntc.ana.lm358.soic-8')} img`);
  await page.waitForFunction((selector) => document.querySelector(selector)?.complete === true, `${byId('library-row-ntc.ana.lm358.soic-8')} img`);
  assert.deepEqual(await picture.evaluate((image) => [image.naturalWidth, image.naturalHeight, /\.webp$/.test(new URL(image.src).pathname)]), [256, 256, true]);

  await page.click(byId('library-details-ntc.ana.lm358.soic-8'));
  const detail = await page.locator(byId('library-detail-ntc.ana.lm358.soic-8')).innerText();
  assert.match(detail, /3D model\s+model üst verisiyle tutarlı \(ölçüler ve pin konumları otomatik denetlendi\); ölçüler üretici belgesiyle doğrulanmadı/);
  assert.match(detail, /Simülasyon\s+ailesinin doğrulanmış modeliyle benzetilir; parçanın kendi değerleri üretici belgesiyle doğrulanmadı/);
  assert.match(detail, /Şematik\s+pin listesinden üretilen blok sembol; bacak işlevleri üretici belgesiyle doğrulanmadı/);
  assert.match(detail, /PCB\s+kılıfın doğrulanmış ayak izi; bacak işlevleri üretici belgesiyle doğrulanmadı/);
  assert.match(detail, /TEKNİK DEĞERLER/i);
  assert.match(await text(page, 'library-unverified-ntc.ana.lm358.soic-8'), /bacak işlevleri, ölçüleri ve teknik değerleri üretici belgesiyle doğrulanmamıştır/);
  // The preview draws the GLB model of the package.
  const preview = `${byId('library-detail-ntc.ana.lm358.soic-8')} ${byId('library-preview-3d')}`;
  await page.waitForSelector(`${preview}[data-state="ready"]`, { timeout: 30_000 });
  assert.ok(Number(await page.locator(`${preview} canvas`).getAttribute('data-triangles')) > 100, 'the model of the SOIC package is drawn');
  await page.waitForTimeout(200);
  await screenshot(page, 'urun-16-genisleme-ayrinti');
  // A part of the core library carries no such note.
  await page.click(byId('library-details-ntc.ana.lm358.soic-8'));
  await page.fill(byId('library-search'), 'ic-lm358-dip8');
  await page.click(byId('library-details-ic-lm358-dip8'));
  assert.equal(await page.locator(byId('library-unverified-ic-lm358-dip8')).count(), 0);
  await page.click(byId('library-details-ic-lm358-dip8'));
  await page.fill(byId('library-search'), '');
});

test('changes graphics quality and language in the settings and keeps them', async () => {
  await page.keyboard.press('Control+,');
  await page.waitForSelector(byId('dialog-settings'));
  const options = await page.locator(`${byId('settings-quality')} option`).allInnerTexts();
  assert.deepEqual(options, ['Düşük', 'Orta', 'Yüksek']);
  await page.selectOption(byId('settings-quality'), 'high');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.viewport.quality === 'high');
  await page.selectOption(byId('settings-quality'), 'low');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.viewport.quality === 'low');
  assert.equal(await page.getAttribute(byId('viewport'), 'data-engine'), 'ready', 'the 3D view keeps running when the quality changes');
  await page.selectOption(byId('settings-quality'), 'medium');

  await page.selectOption(byId('settings-language'), 'en');
  await page.waitForFunction(() => document.querySelector('[data-testid="tab-design3d"]')?.textContent?.includes('3D Design'));
  await page.selectOption(byId('settings-language'), 'tr');
  await page.waitForFunction(() => document.querySelector('[data-testid="tab-design3d"]')?.textContent?.includes('3D Tasarım'));
  await page.click(byId('settings-close'));
});

test('shows the modules with their real versions and the application version', async () => {
  await chooseMenu(page, 'tools', 'modules');
  await page.waitForSelector(byId('dialog-modules'));
  const statuses = await page.locator(`${byId('dialog-modules')} ${byId('module-status')}`).allInnerTexts();
  assert.deepEqual(statuses, ['Etkin', 'Etkin', 'Etkin', 'Etkin']);
  const dialog = await page.locator(byId('dialog-modules')).innerText();
  for (const name of ['@notreda/engine3d', '@notreda/components', '@notreda/simulation', '@notreda/pcb-schematic']) assert.ok(dialog.includes(name), `${name} is listed`);
  await screenshot(page, 'urun-14-modul-yoneticisi');
  await page.keyboard.press('Escape');

  // The built-in help describes the workflow of the product, not only the shell.
  await page.keyboard.press('F1');
  await page.waitForSelector(byId('dialog-help'));
  const help = await page.locator(byId('dialog-help')).innerText();
  for (const topic of ['3D tezgâh', 'Simülasyon ve ölçü aletleri', 'Şematik', 'PCB ve üretim dosyaları']) assert.ok(help.includes(topic), `the help has the topic "${topic}"`);
  await screenshot(page, 'urun-30-yardim');
  await page.keyboard.press('Escape');

  await chooseMenu(page, 'help', 'about');
  await page.waitForSelector(byId('dialog-about'));
  assert.equal(await text(page, 'about-version'), appVersion);
  await page.keyboard.press('Escape');
  assert.deepEqual(consoleErrors, []);
});
