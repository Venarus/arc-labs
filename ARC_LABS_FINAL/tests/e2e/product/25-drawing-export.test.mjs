/**
 * End-to-end: vector drawings of the schematic and of the board (File menu, command palette).
 *
 * The example "led-buton" is opened. Its schematic is exported as SVG and as PDF, its board as a
 * 1:1 PDF with chosen layers, as a mirrored black-and-white SVG and as a print of the bottom copper
 * on a page of the size of the board. Every file is opened again: an SVG with the XML parser of the
 * browser engine and drawn on a canvas, a PDF with the reader of tests/e2e/pdf.mjs (pages, paper
 * size, embedded fonts, vector operators, text).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, createUserDataDir, launchApp, openSample, removeDir, screenshot, stubDialogs, waitForModules } from '../harness.mjs';
import { mmToPt, pathOperatorCount, ptToMm, readPdf } from '../pdf.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-drawing-'));
const PARTS = ['SW1', 'R1', 'D1', 'BT1'];

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
  removeDir(workDir);
});

async function openExport(kind) {
  await chooseMenu(page, 'file', `export-drawing-${kind}`);
  await page.waitForSelector(byId('dialog-drawing-export'));
  await page.waitForSelector(`${byId('drawing-preview')}:not([data-pages="0"])`);
}

/** Waits until the preview shows the drawing for the options now chosen. */
async function summaryMatches(pattern) {
  await page.waitForFunction(
    ({ selector, source }) => new RegExp(source).test(document.querySelector(selector)?.textContent ?? ''),
    { selector: byId('drawing-summary'), source: pattern.source },
  );
}

async function exportTo(file) {
  await stubDialogs(app, { save: file });
  await page.click(byId('drawing-export'));
  await page.waitForSelector(byId('dialog-drawing-export'), { state: 'detached', timeout: 60_000 });
  for (let attempt = 0; attempt < 100 && !fs.existsSync(file); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(fs.existsSync(file), `${file} was written`);
  // NOTREDA_E2E_KEEP_DRAWINGS=<folder> keeps the exported drawings for inspection.
  const keep = process.env.NOTREDA_E2E_KEEP_DRAWINGS;
  if (keep && path.isAbsolute(keep)) {
    fs.mkdirSync(keep, { recursive: true });
    fs.copyFileSync(file, path.join(keep, path.basename(file)));
  }
  return fs.readFileSync(file);
}

/** Opens an SVG in the page: parsed by the XML parser of the engine and drawn on a canvas. */
function reopenSvg(svg) {
  return page.evaluate(async (source) => {
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
    const root = parsed.documentElement;
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('the SVG could not be drawn'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = Math.round((1000 * image.naturalHeight) / image.naturalWidth);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    let coloured = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blue] = [pixels[index], pixels[index + 1], pixels[index + 2]];
      if (red < 200 || green < 200 || blue < 200) ink += 1;
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 40) coloured += 1;
    }
    return {
      parserError: parsed.getElementsByTagName('parsererror').length > 0,
      name: root.nodeName,
      width: root.getAttribute('width'),
      height: root.getAttribute('height'),
      viewBox: root.getAttribute('viewBox'),
      texts: [...parsed.getElementsByTagName('text')].map((node) => node.textContent),
      layers: [...parsed.querySelectorAll('g[data-layer]')].map((group) => group.getAttribute('data-layer')),
      outline: parsed.querySelector('g[data-layer="outline"] path')?.getAttribute('d') ?? null,
      ink,
      coloured,
    };
  }, svg.toString('utf8'));
}

const messages = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.map((entry) => entry.text));

/** Puts a switch of the dialog into the given state. */
async function setSwitch(id, on) {
  const control = page.locator(byId(id));
  if ((await control.getAttribute('aria-checked')) !== String(on)) await control.click();
}
const near = (actual, expected, tolerance) => Math.abs(actual - expected) <= tolerance;

test('the schematic is exported as an SVG drawing that opens and draws again', async () => {
  await openExport('schematic');
  await summaryMatches(/^1 sayfa · A4 yatay · ölçek /);
  await screenshot(page, 'urun-56-cizim-disa-aktarma-sema');
  await page.selectOption(byId('drawing-format'), 'svg');
  const file = path.join(workDir, 'sema.svg');
  const svg = await exportTo(file);
  assert.match(svg.toString('utf8'), /^<\?xml version="1\.0" encoding="UTF-8"/);
  const reopened = await reopenSvg(svg);
  assert.equal(reopened.parserError, false);
  assert.equal(reopened.name, 'svg');
  assert.deepEqual([reopened.width, reopened.height, reopened.viewBox], ['297mm', '210mm', '0 0 5940 4200']);
  for (const reference of PARTS) assert.ok(reopened.texts.includes(reference), `${reference} in ${reopened.texts.join(', ')}`);
  assert.ok(reopened.texts.includes('Buton ile LED'));
  assert.ok(reopened.texts.includes('Sayfa 1/1'));
  assert.ok(reopened.ink > 2000, `${reopened.ink} drawn pixels`);
  assert.ok((await messages()).includes(`Çizim kaydedildi: ${file}`));
});

test('the schematic is exported as a black-and-white PDF: one A4 page, embedded fonts, vectors and text', async () => {
  await openExport('schematic');
  await page.selectOption(byId('drawing-format'), 'pdf');
  await page.selectOption(byId('drawing-color'), 'monochrome');
  const pdf = readPdf(await exportTo(path.join(workDir, 'sema.pdf')));
  assert.equal(pdf.pages.length, 1);
  const [x0, y0, width, height] = pdf.pages[0].mediaBox;
  assert.deepEqual([x0, y0], [0, 0]);
  assert.ok(near(width, mmToPt(297), 1) && near(height, mmToPt(210), 1), `${width} × ${height} pt`);
  assert.ok(pdf.fonts.length > 0 && pdf.fonts.every((font) => font.embedded), JSON.stringify(pdf.fonts));
  assert.equal(pdf.pages[0].images, 0, 'drawn with vectors, not as a picture');
  assert.ok(pathOperatorCount(pdf.pages[0]) > 100);
  const lines = pdf.pages[0].text.split('\n');
  for (const reference of PARTS) assert.ok(lines.includes(reference), `${reference} in the PDF text`);
  assert.ok(lines.includes('Buton ile LED'));
  assert.ok(lines.includes('A4 yatay'));
  assert.ok(lines.some((line) => /^Ölçek \d/.test(line)));
});

test('the board is exported 1:1 as a PDF with the chosen layers and the drill table of the board', async () => {
  await openExport('pcb');
  await page.selectOption(byId('drawing-format'), 'pdf');
  await page.selectOption(byId('drawing-scale'), '1');
  await page.uncheck(byId('drawing-layer-top_silk'));
  await page.check(byId('drawing-layer-top_mask'));
  await summaryMatches(/ölçek 1:1$/);
  await screenshot(page, 'urun-57-cizim-disa-aktarma-kart');
  const description = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.registry.getApi('@notreda/pcb-schematic').describeDrawing());
  assert.ok(description.board, 'the example has a board outline');
  const pdf = readPdf(await exportTo(path.join(workDir, 'kart.pdf')));
  assert.equal(pdf.pages.length, 1);
  assert.equal(pdf.pages[0].images, 0);
  const lines = pdf.pages[0].text.split('\n');
  const size = `${String(description.board.width).replace('.', ',')} × ${String(description.board.height).replace('.', ',')} mm`;
  assert.ok(lines.includes(`Kart çizimi — Üstten görünüm · ${size}`), lines.join(' | '));
  assert.ok(lines.includes('Katmanlar: Üst Bakır, Alt Bakır, Üst Lehim Maskesi, Kart Sınırı'), lines.join(' | '));
  assert.ok(lines.includes('Ölçek 1:1'));
  assert.ok(lines.includes('20 mm'), 'scale bar of 20 mm');
  assert.ok(lines.includes('Delik tablosu'));
  const total = lines.indexOf('Toplam');
  assert.ok(total > 0);
  assert.equal(Number(lines[total + 1]), description.holes);
  // Measured in the file itself: the outline is as wide and as high as the board, the scale bar is 2 × 10 mm long.
  const shapes = pdf.pages[0].shapes;
  const outline = shapes.filter((shape) => shape.stroke && !shape.fill && near(ptToMm(shape.width), description.board.width, 0.02) && near(ptToMm(shape.height), description.board.height, 0.02));
  assert.equal(outline.length, 1, `one outline of ${size} among ${shapes.length} paths`);
  const bar = shapes.filter((shape) => shape.fill && !shape.stroke && near(ptToMm(shape.width), 10, 0.02) && near(ptToMm(shape.height), 1.2, 0.02));
  assert.equal(bar.length, 2, 'the two halves of the scale bar');
  assert.ok(near(ptToMm(Math.abs(bar[0].x - bar[1].x)), 10, 0.02), 'side by side');
});

test('the board seen from below is exported as a mirrored black-and-white SVG at the true size', async () => {
  await openExport('pcb');
  await page.selectOption(byId('drawing-format'), 'svg');
  await page.selectOption(byId('drawing-color'), 'monochrome');
  await page.selectOption(byId('drawing-scale'), '1');
  await page.click(byId('drawing-mirror'));
  for (const layer of ['top_copper', 'top_silk', 'top_mask']) await page.uncheck(byId(`drawing-layer-${layer}`));
  await page.check(byId('drawing-layer-bottom_copper'));
  await page.check(byId('drawing-layer-outline'));
  await summaryMatches(/ölçek 1:1$/);
  const description = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.registry.getApi('@notreda/pcb-schematic').describeDrawing());
  const reopened = await reopenSvg(await exportTo(path.join(workDir, 'kart-alt.svg')));
  assert.equal(reopened.parserError, false);
  assert.deepEqual(reopened.layers, ['board', 'bottom_copper', 'pads', 'outline']);
  assert.ok(reopened.texts.some((entry) => entry.includes('Alttan görünüm (aynalı)')));
  assert.equal(reopened.coloured, 0, 'black and white only');
  // 1:1: the outline is as wide and as high as the board (20 SVG units per millimetre).
  const points = [...reopened.outline.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])]);
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  assert.ok(near(Math.max(...xs) - Math.min(...xs), description.board.width * 20, 0.5), `${Math.max(...xs) - Math.min(...xs)}`);
  assert.ok(near(Math.max(...ys) - Math.min(...ys), description.board.height * 20, 0.5));
});

test('the bottom copper is printed on a page of the size of the board, without a title block; a scale that does not fit is said in the dialog', async () => {
  await openExport('pcb');
  await page.selectOption(byId('drawing-format'), 'pdf');
  await page.selectOption(byId('drawing-color'), 'monochrome');
  await page.selectOption(byId('drawing-paper'), 'auto');
  await page.selectOption(byId('drawing-scale'), '1');
  await page.selectOption(byId('drawing-margin'), '5');
  await setSwitch('drawing-title-block', false);
  await setSwitch('drawing-mirror', true);
  await setSwitch('drawing-drill-table', false);
  await setSwitch('drawing-pad-numbers', false);
  const layers = await page.locator(`${byId('drawing-layers')} input`).evaluateAll((inputs) => inputs.map((input) => input.dataset.testid));
  for (const layer of layers) {
    if (layer === 'drawing-layer-bottom_copper' || layer === 'drawing-layer-outline') await page.check(byId(layer));
    else await page.uncheck(byId(layer));
  }
  await summaryMatches(/^1 sayfa · Çizime göre · ölçek 1:1$/);
  // A small page is a page too: nothing is refused, nothing is reduced.
  assert.equal(await page.locator(byId('drawing-error')).count(), 0);
  assert.equal(await page.locator(byId('drawing-warning')).count(), 0);
  await screenshot(page, 'urun-62-cizim-alt-bakir-baski');
  // The drawing the dialog shows, asked from the module with the same choices: its page is the page of the file.
  const { description, drawn } = await page.evaluate(() => {
    const api = window.__NOTREDA_TEST_HOOK__.registry.getApi('@notreda/pcb-schematic');
    const drawing = api.exportDrawing({ kind: 'pcb', paper: 'auto', orientation: 'landscape', margin: 5, scale: 1, colorMode: 'monochrome', titleBlock: false, layers: ['bottom_copper', 'outline'], mirror: true, drillTable: false, padNumbers: false });
    return { description: api.describeDrawing(), drawn: { width: drawing.pages[0].width, height: drawing.pages[0].height, scale: drawing.pages[0].scale, warnings: drawing.warnings } };
  });
  assert.deepEqual([drawn.scale, drawn.warnings], [1, []]);
  // A page of its own: the board, the frame around it and the margins (5 mm + 3 mm on every side), far smaller than A4.
  assert.ok(drawn.width >= description.board.width + 16 && drawn.width < 150 && drawn.height >= description.board.height + 16 && drawn.height < 150, `${drawn.width} × ${drawn.height} mm`);
  const pdf = readPdf(await exportTo(path.join(workDir, 'alt-bakir.pdf')));
  assert.equal(pdf.pages.length, 1);
  assert.equal(pdf.pages[0].images, 0);
  // The browser engine gives the paper whole points (1/72 inch): at most half a point (0,18 mm) off the page of the drawing.
  const [, , paperWidth, paperHeight] = pdf.pages[0].mediaBox;
  assert.ok(Number.isInteger(paperWidth) && Number.isInteger(paperHeight), `${paperWidth} × ${paperHeight} pt`);
  assert.ok(near(paperWidth, mmToPt(drawn.width), 0.5) && near(paperHeight, mmToPt(drawn.height), 0.5), `${ptToMm(paperWidth)} × ${ptToMm(paperHeight)} mm for ${drawn.width} × ${drawn.height} mm`);
  // The drawing itself is not scaled with the paper: measured in the file, the outline is the board and the frame keeps its 5 mm.
  const shapes = pdf.pages[0].shapes;
  const outline = shapes.filter((shape) => shape.stroke && !shape.fill && near(ptToMm(shape.width), description.board.width, 0.02) && near(ptToMm(shape.height), description.board.height, 0.02));
  assert.equal(outline.length, 1, `one outline of ${description.board.width} × ${description.board.height} mm among ${shapes.length} paths`);
  const frame = shapes.filter((shape) => shape.stroke && !shape.fill && near(ptToMm(shape.width), drawn.width - 10, 0.02) && near(ptToMm(shape.height), drawn.height - 10, 0.02));
  assert.equal(frame.length, 1, 'the frame');
  assert.ok(near(ptToMm(frame[0].x), 5, 0.02) && near(ptToMm(paperHeight - frame[0].y - frame[0].height), 5, 0.02), 'the frame starts 5 mm from the left and from the top edge');
  const lines = pdf.pages[0].text.split('\n');
  assert.ok(!lines.includes('Buton ile LED'), 'no title block');
  assert.ok(lines.includes('20 mm'), 'the scale bar stays');

  // A scale that does not fit the paper is reduced, and the dialog says so before anything is written.
  await openExport('pcb');
  await page.selectOption(byId('drawing-paper'), 'A4');
  await page.selectOption(byId('drawing-scale'), '10');
  await page.waitForSelector(byId('drawing-warning'));
  assert.match(await page.locator(byId('drawing-warning')).innerText(), /^10:1 ölçeğinde çizim kâğıda sığmıyor; .+ ölçeğinde çizildi\.$/);
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('dialog-drawing-export'), { state: 'detached' });
});

test('the palette offers the drawings; a drawing without layers is refused with a reason', async () => {
  await page.keyboard.press('Control+k');
  await page.waitForSelector(byId('command-palette'));
  await page.keyboard.type('pdf çizim');
  const offered = await page.locator(`${byId('command-palette-list')} [role="option"]`).evaluateAll((items) => items.map((item) => item.dataset.command));
  assert.ok(offered.includes('file.export-drawing:schematic') && offered.includes('file.export-drawing:pcb'), offered.join(', '));
  await page.click(`${byId('command-palette-list')} [data-command="file.export-drawing:pcb"]`);
  await page.waitForSelector(byId('dialog-drawing-export'));
  await page.waitForSelector(`${byId('drawing-preview')}:not([data-pages="0"])`);
  const checked = await page.locator(`${byId('drawing-layers')} input:checked`).evaluateAll((inputs) => inputs.map((input) => input.dataset.testid));
  for (const layer of checked) await page.uncheck(byId(layer));
  await page.waitForSelector(byId('drawing-error'));
  assert.equal(await page.locator(byId('drawing-error')).innerText(), 'Çizilecek katman seçilmedi.');
  assert.equal(await page.locator(byId('drawing-export')).isDisabled(), true);
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('dialog-drawing-export'), { state: 'detached' });
  // Five drawings were exported: the project itself was only read.
  assert.deepEqual(await page.evaluate(() => ({ dirty: window.__NOTREDA_TEST_HOOK__.session.getState().dirty, canUndo: window.__NOTREDA_TEST_HOOK__.session.getState().canUndo })), { dirty: false, canUndo: false });
  assert.deepEqual(consoleErrors, []);
});
