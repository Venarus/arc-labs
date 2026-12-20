/**
 * End-to-end: application startup, Turkish interface, workspace navigation,
 * collapsible panels, missing-module behaviour, settings and help.
 */
import { after, before, test } from 'node:test';
import { appVersion, assert, byId, chooseMenu, closeApp, commitField, createProject, createUserDataDir, launchApp, removeDir, screenshot, text } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('starts on the Turkish welcome screen', async () => {
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'tr');
  assert.equal(await page.title(), 'Arc Labs');
  const body = await page.locator(byId('welcome-screen')).innerText();
  for (const label of ['Yeni Proje', 'Proje Aç', 'SON PROJELER', 'ÖRNEK DEVRELER', 'Ayarlar', 'Yardım', 'ARC']) {
    assert.ok(body.includes(label), `welcome screen shows "${label}"`);
  }
  assert.equal(await text(page, 'welcome-no-recent'), 'Henüz açılmış bir proje yok.');
  assert.equal(await page.locator(`${byId('welcome-sample-list')} li`).count(), 2);
  // All four external modules are reported as not installed - nothing is faked.
  const modules = await page.locator('.nl-welcome__modules li').allInnerTexts();
  assert.equal(modules.length, 4);
  for (const line of modules) assert.match(line, /Yüklü değil/);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.fonts.check('12px "Inter Variable"')), 'bundled UI font is loaded');
  await screenshot(page, '01-karsilama-ekrani');
});

test('creates a new project and shows the engineering workspace', async () => {
  await page.click(byId('welcome-new'));
  await page.waitForSelector(byId('dialog-new-project'));
  assert.equal(await page.inputValue(byId('dialog-project-name')), 'Yeni Proje');
  await screenshot(page, '02-yeni-proje-penceresi');
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('dialog-new-project'), { state: 'detached' });

  await createProject(page, 'Güç Kaynağı Denemesi');
  assert.equal(await text(page, 'titlebar-title'), 'Güç Kaynağı Denemesi');
  assert.equal(await text(page, 'status-project'), 'Güç Kaynağı Denemesi');
  assert.match(await text(page, 'status-save'), /Henüz kaydedilmedi/);
  assert.equal(await page.evaluate(() => document.title), 'Arc Labs');
  await page.waitForFunction(async () => true);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), 'Güç Kaynağı Denemesi — Arc Labs');
  await screenshot(page, '03-calisma-alani-bos-proje');
});

test('offers the compact Turkish menu bar', async () => {
  const labels = await page.locator('.nl-menubar__button').allInnerTexts();
  assert.deepEqual(labels, ['Dosya', 'Düzenle', 'Görünüm', 'Araçlar', 'Yardım']);
  await page.click(byId('menu-file'));
  const entries = await page.locator('.nl-menu .nl-menu__label').allInnerTexts();
  for (const label of ['Yeni Proje…', 'Proje Aç…', 'Kaydet', 'Farklı Kaydet…', 'İçe Aktar…', 'Projeyi Kapat', 'Ayarlar…', 'Çıkış']) {
    assert.ok(entries.includes(label), `Dosya menu contains "${label}"`);
  }
  await screenshot(page, '04-dosya-menusu');
  // Keyboard navigation: arrow keys move between menus, Escape closes.
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.nl-menu').getAttribute('aria-label'), 'Düzenle');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.nl-menu').count(), 0);
});

test('provides labelled toolbar controls and keeps simulation controls disabled', async () => {
  const labels = {
    'toolbar-save': 'Kaydet',
    'toolbar-undo': 'Geri Al',
    'toolbar-redo': 'Yinele',
    'toolbar-sim-start': 'Başlat',
    'toolbar-sim-pause': 'Duraklat',
    'toolbar-sim-stop': 'Durdur',
  };
  for (const [id, label] of Object.entries(labels)) assert.equal(await text(page, id), label);
  for (const id of ['toolbar-sim-start', 'toolbar-sim-pause', 'toolbar-sim-stop']) {
    assert.equal(await page.getAttribute(byId(id), 'aria-disabled'), 'true', `${id} is disabled without a simulation module`);
    assert.equal(await page.getAttribute(byId(id), 'data-tip'), 'Simülasyon modülü yüklü değil');
  }
  // Playwright itself refuses to click the control because it is disabled; a forced DOM click must change nothing.
  await page.locator(byId('toolbar-sim-start')).dispatchEvent('click');
  assert.match(await text(page, 'status-simulation'), /Simülasyon: Kullanılamıyor/);
  // Nothing to undo in a fresh project.
  assert.equal(await page.getAttribute(byId('toolbar-undo'), 'aria-disabled'), 'true');
  assert.equal(await page.getAttribute(byId('toolbar-redo'), 'aria-disabled'), 'true');
});

test('navigates between the five workspaces and marks missing modules honestly', async () => {
  const tabs = await page.locator('.nl-tabs__tab').allInnerTexts();
  assert.deepEqual(tabs.map((label) => label.trim()), ['3D Tasarım', 'Şematik', 'Simülasyon', 'PCB Tasarımı', '3D PCB']);
  const expectations = {
    schematic: ['Şematik', 'Şematik düzenleyici kullanılamıyor', '@notreda/pcb-schematic'],
    simulation: ['Simülasyon', 'Simülasyon çalışma alanı kullanılamıyor', '@notreda/simulation'],
    pcb: ['PCB Tasarımı', 'PCB düzenleyici kullanılamıyor', '@notreda/pcb-schematic'],
    pcb3d: ['3D PCB', '3D PCB görünümü kullanılamıyor', '@notreda/pcb-schematic'],
  };
  for (const [id, [label, title, module]] of Object.entries(expectations)) {
    await page.click(byId(`tab-${id}`));
    assert.equal(await page.getAttribute(byId(`tab-${id}`), 'aria-selected'), 'true');
    assert.equal(await page.getAttribute(byId('workspace-center'), 'data-workspace'), id);
    assert.equal(await text(page, 'status-workspace'), `Çalışma alanı: ${label}`);
    const surface = page.locator(byId(`surface-${id}`));
    assert.equal(await surface.getAttribute('data-available'), 'false');
    const content = await surface.innerText();
    assert.ok(content.includes(title), `${id}: shows "${title}"`);
    assert.ok(content.includes(module), `${id}: names the required module`);
    if (id === 'schematic') await screenshot(page, '05-sematik-modul-yok');
  }
  // Keyboard shortcut back to the 3D workspace.
  await page.keyboard.press('Control+1');
  assert.equal(await page.getAttribute(byId('tab-design3d'), 'aria-selected'), 'true');
  assert.equal(await page.getAttribute(byId('viewport'), 'data-engine'), 'unavailable');
  assert.match(await text(page, 'engine-notice'), /3D motoru yüklü değil/);
});

test('shows the organized component library without inventing components', async () => {
  const categories = await page.locator(`${byId('library-categories')} > li`).allInnerTexts();
  assert.deepEqual(
    categories.map((label) => label.trim()),
    ['Temel Bileşenler', 'Dirençler', 'Kondansatörler', 'Diyotlar', 'Transistörler', 'Entegre Devreler', 'Mikrodenetleyiciler', 'Sensörler', 'Motorlar', 'Ekranlar', 'Güç Kaynakları', 'Breadboard', 'Kablolar', 'Ölçüm Cihazları'],
  );
  assert.match(await text(page, 'library-unavailable'), /Bileşen kütüphanesi yüklü değil/);
  assert.equal(await page.getAttribute(byId('library-search'), 'placeholder'), 'Bileşen ara…');
  assert.equal(await page.locator('.nl-libitem').count(), 0);
  await page.click(byId('category-resistors'));
  assert.match(await page.locator(`${byId('library-categories')} > li`).nth(1).innerText(), /Bu kategoride bileşen yok/);
  await page.click(byId('category-resistors'));
});

test('collapses and restores every panel; diagnostics stay collapsed by default', async () => {
  const bottom = page.locator(byId('bottom-panel'));
  assert.equal(await bottom.getAttribute('data-open'), 'false');
  assert.equal(await page.locator(byId('bottom-body')).count(), 0);
  const tabs = await page.locator('.nl-bottom__tab').allInnerTexts();
  // "Geçmiş" is the simulation history of the project (kept in the profile, shown with or without the simulation module).
  assert.deepEqual(tabs.map((label) => label.replace(/\s*\d+$/, '').trim()), ['Mesajlar', 'Hatalar', 'Uyarılar', 'Simülasyon Sonuçları', 'Geçmiş']);

  await page.click(byId('bottom-tab-messages'));
  assert.equal(await bottom.getAttribute('data-open'), 'true');
  const messages = await page.locator(byId('bottom-body')).innerText();
  assert.match(messages, /Proje oluşturuldu: Güç Kaynağı Denemesi/);
  assert.match(messages, /Uygulama başlatıldı \(pencere \d+ ms içinde hazır\)/);
  await page.click(byId('bottom-tab-simulation'));
  assert.match(await page.locator(byId('bottom-body')).innerText(), /Simülasyon modülü yüklü olmadığından sonuç üretilemez/);
  // A project that was never simulated has an empty history, and the panel says so.
  await page.click(byId('bottom-tab-history'));
  await page.waitForSelector(byId('history-empty'));
  assert.match(await page.locator(byId('bottom-body')).innerText(), /Bu projede henüz kayıtlı simülasyon yok/);
  await page.click(byId('bottom-tab-simulation'));
  await screenshot(page, '06-tanilama-paneli-acik');
  await page.click(byId('bottom-toggle'));
  assert.equal(await bottom.getAttribute('data-open'), 'false');
  await page.keyboard.press('Control+j');
  assert.equal(await bottom.getAttribute('data-open'), 'true');
  await page.keyboard.press('Control+j');

  const centerWidth = () => page.locator(byId('workspace-center')).evaluate((node) => node.getBoundingClientRect().width);
  const initial = await centerWidth();
  await page.click(byId('left-collapse'));
  await page.waitForSelector(byId('left-rail'));
  assert.equal(await page.locator(byId('left-panel')).count(), 0);
  const withoutLeft = await centerWidth();
  assert.ok(withoutLeft > initial + 200, 'collapsing the component panel gives its width to the workspace');
  await page.click(byId('right-collapse'));
  await page.waitForSelector(byId('right-rail'));
  assert.ok((await centerWidth()) > withoutLeft + 200);
  await page.click(byId('left-expand'));
  await page.keyboard.press('Control+Alt+b');
  await page.waitForSelector(byId('right-panel'));
  await page.waitForSelector(byId('left-panel'));
  assert.equal(Math.round(await centerWidth()), Math.round(initial));
});

test('keeps the 3D workspace dominant and offers camera, selection and fullscreen controls', async () => {
  const layout = await page.evaluate(() => {
    const rect = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    const canvas = document.querySelector('[data-testid="reference-grid"]');
    return {
      window: { width: window.innerWidth, height: window.innerHeight },
      center: rect('workspace-center'),
      left: rect('left-panel'),
      right: rect('right-panel'),
      canvas: { width: canvas.width, height: canvas.height },
    };
  });
  assert.ok(layout.center.width > layout.left.width + layout.right.width, 'the workspace is wider than both panels together');
  assert.ok(layout.center.width * layout.center.height > 0.5 * layout.window.width * layout.window.height, 'the workspace covers more than half of the window');
  assert.ok(layout.canvas.width > 0 && layout.canvas.height > 0);

  for (const id of ['tool-select', 'tool-move', 'tool-rotate', 'tool-wire', 'tool-pan', 'tool-orbit', 'view-isometric', 'view-top', 'view-front', 'view-right', 'view-zoom-in', 'view-zoom-out', 'view-zoom-fit', 'view-grid', 'view-fullscreen']) {
    assert.equal(await page.locator(byId(id)).count(), 1, `${id} exists`);
  }
  // Manipulation tools need the 3D engine and say so; selection works without it.
  assert.equal(await page.getAttribute(byId('tool-select'), 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute(byId('tool-move'), 'aria-disabled'), 'true');
  assert.match(await page.getAttribute(byId('tool-move'), 'data-tip'), /3D motoru gerekir/);

  const pixels = () => page.locator(byId('reference-grid')).evaluate((canvas) => canvas.toDataURL().length);
  const isometric = await pixels();
  await page.click(byId('view-top'));
  assert.equal(await page.getAttribute(byId('view-top'), 'aria-pressed'), 'true');
  await page.waitForFunction((previous) => document.querySelector('[data-testid="reference-grid"]').toDataURL().length !== previous, isometric);
  const top = await pixels();
  await page.click(byId('view-zoom-in'));
  await page.waitForFunction((previous) => document.querySelector('[data-testid="reference-grid"]').toDataURL().length !== previous, top);
  await page.click(byId('view-grid'));
  assert.equal(await page.getAttribute(byId('view-grid'), 'aria-pressed'), 'false');
  await page.click(byId('view-grid'));
  await page.click(byId('view-isometric'));

  await page.click(byId('view-fullscreen'));
  await page.waitForSelector(`${byId('workspace')}[data-fullscreen="true"]`);
  assert.equal(await page.locator('.nl-toolbar').count(), 0);
  assert.equal(await page.locator(byId('statusbar')).count(), 0);
  assert.equal(await page.locator('.nl-titlebar').count(), 0);
  const full = await page.locator(byId('workspace-center')).evaluate((node) => node.getBoundingClientRect());
  assert.equal(Math.round(full.width), layout.window.width);
  assert.equal(Math.round(full.height), layout.window.height);
  await screenshot(page, '07-tam-ekran-calisma-alani');
  await page.keyboard.press('Escape');
  await page.waitForSelector(`${byId('workspace')}[data-fullscreen="false"]`);
});

test('reports real status information only', async () => {
  assert.equal(await text(page, 'status-modules'), 'Modüller 0/4');
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Kullanılamıyor');
  // Memory and CPU come from the operating system; no FPS is shown because no engine reports one.
  await page.waitForSelector(byId('status-memory'), { timeout: 15_000 });
  assert.match(await text(page, 'status-memory'), /^Bellek \d+([.,]\d)? (MB|GB)$/);
  assert.match(await text(page, 'status-cpu'), /^CPU %\d+([.,]\d)?$/);
  assert.equal(await page.locator(byId('status-fps')).count(), 0);
  const metrics = await page.evaluate(() => window.notreda.app.getMetrics());
  assert.ok(metrics.ok && metrics.value.memoryBytes > 50 * 1024 * 1024 && metrics.value.processCount >= 2);
});

test('opens settings, switches the interface language and persists the choice', async () => {
  await chooseMenu(page, 'file', 'settings');
  await page.waitForSelector(byId('dialog-settings'));
  const settingsText = await page.locator(byId('dialog-settings')).innerText();
  for (const label of ['Arayüz dili', 'Otomatik kaydetme', 'Donanım hızlandırma (GPU)', 'GİZLİLİK', 'Telemetri']) {
    assert.ok(settingsText.includes(label), `settings show "${label}"`);
  }
  await screenshot(page, '08-ayarlar');
  await page.selectOption(byId('settings-language'), 'en');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.deepEqual(await page.locator('.nl-menubar__button').allInnerTexts(), ['File', 'Edit', 'View', 'Tools', 'Help']);
  assert.equal(await text(page, 'toolbar-sim-start'), 'Start');
  const stored = await page.evaluate(() => window.notreda.settings.get());
  assert.equal(stored.value.language, 'en');
  await page.selectOption(byId('settings-language'), 'tr');
  await page.waitForFunction(() => document.documentElement.lang === 'tr');
  assert.deepEqual(await page.locator('.nl-menubar__button').allInnerTexts(), ['Dosya', 'Düzenle', 'Görünüm', 'Araçlar', 'Yardım']);
  // Invalid numbers are rejected in the field instead of being silently "fixed".
  await commitField(page, 'settings-autosave-interval', '3');
  assert.equal(await page.getAttribute(byId('settings-autosave-interval'), 'aria-invalid'), 'true');
  assert.equal((await page.evaluate(() => window.notreda.settings.get())).value.autosave.intervalSeconds, 60);
  await commitField(page, 'settings-autosave-interval', '45');
  assert.equal(await page.getAttribute(byId('settings-autosave-interval'), 'aria-invalid'), 'false');
  assert.equal((await page.evaluate(() => window.notreda.settings.get())).value.autosave.intervalSeconds, 45);
  await page.click(byId('settings-close'));
});

test('shows help, shortcuts, module manager and about with real version data', async () => {
  await page.keyboard.press('F1');
  await page.waitForSelector(byId('dialog-help'));
  assert.match(await page.locator(byId('dialog-help')).innerText(), /Başlarken[\s\S]*Çalışma alanları[\s\S]*Klavye kısayolları/);
  await page.keyboard.press('Escape');

  await chooseMenu(page, 'tools', 'modules');
  await page.waitForSelector(byId('dialog-modules'));
  const statuses = await page.locator(`${byId('dialog-modules')} ${byId('module-status')}`).allInnerTexts();
  assert.deepEqual(statuses, ['Yüklü değil', 'Yüklü değil', 'Yüklü değil', 'Yüklü değil']);
  await screenshot(page, '09-modul-yoneticisi');
  await page.keyboard.press('Escape');

  await chooseMenu(page, 'help', 'about');
  await page.waitForSelector(byId('dialog-about'));
  assert.equal(await text(page, 'about-version'), appVersion);
  assert.match(await text(page, 'about-startup'), /^\d[\d.]* ms$/);
  const about = await page.locator(byId('dialog-about')).innerText();
  assert.match(about, /Electron\s+45\./);
  assert.match(about, /Chromium\s+156\./);
  await page.keyboard.press('Escape');

  await chooseMenu(page, 'help', 'licenses');
  await page.waitForSelector(byId('dialog-licenses'));
  await page.waitForSelector(`${byId('licenses-text')}, ${byId('licenses-missing')}`);
  await page.keyboard.press('Escape');
});

test('finishes without console errors', () => {
  assert.deepEqual(consoleErrors, []);
});
