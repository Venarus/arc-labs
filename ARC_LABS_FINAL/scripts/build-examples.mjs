#!/usr/bin/env node
/**
 * Builds the example projects of `examples/` with the application itself.
 *
 * Every example is made the way a user makes it: the application is started (test build,
 * off-screen), the components are taken from the library panel and put down with the mouse,
 * wires are drawn with the wire tool, values are typed into the properties panel, and the
 * project is saved through the save dialog. Nothing is written into the files by hand, so an
 * example cannot contain anything the application would not produce itself. The sketches of the
 * examples with a program are ordinary files in `examples/sketches`; they are typed into the code
 * editor. The picture on the welcome screen (`examples/previews`) is taken from the finished bench,
 * with the simulation running where the example has something to show.
 *
 *   node scripts/build-examples.mjs            all examples
 *   node scripts/build-examples.mjs led-buton  one example
 *
 * The examples are copied to the samples of the application by `npm run assets:sync`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  byId,
  closeApp,
  commitField,
  createProject,
  createUserDataDir,
  drawWire,
  launchApp,
  middle,
  pinPage,
  placeFromLibrary,
  removeDir,
  settleCamera,
  stubDialogs,
  waitForModules,
} from '../tests/e2e/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplesDir = path.join(root, 'examples');
const selected = process.argv.slice(2);

/** Selects a component in the project outline and types a parameter value. */
async function setParameter(page, reference, parameterId, value) {
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-component-${reference}`));
  await commitField(page, `prop-param-${parameterId}`, value);
  await page.click(byId('left-tab-library'));
}

/** Picks one of the colours an LED offers ("2fbf4a") in the properties panel. */
async function chooseColour(page, reference, colour) {
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-component-${reference}`));
  await page.click(byId(`prop-param-color-${colour}`));
  await page.click(byId('left-tab-library'));
}

/** A new project with a half-size breadboard in the middle of the bench, seen from above. */
async function bench(page, name, description, { zoomOut = 2 } = {}) {
  await createProject(page, name);
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.evaluate((text) => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/set-description', description: text }), description);
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  for (let step = 0; step < zoomOut; step += 1) await page.click(byId('view-zoom-out'));
  await settleCamera(page);
}

/** A point beside the breadboard, given in millimetres relative to hole a1 (x to the right, y towards the user). */
async function beside(page, dx, dy) {
  const origin = await pinPage(page, 'BB1.a1');
  const next = await pinPage(page, 'BB1.a2');
  const millimetre = (next.x - origin.x) / 2.54;
  return { x: origin.x + dx * millimetre, y: origin.y + dy * millimetre };
}

/** A point of the bench in millimetres from the centre of the half-size breadboard (z towards the user). */
const onBench = (page, x, z) => beside(page, x + 36.83, z - 13.97);

/** Zooms out until every given point of the bench is inside the view and clear of its tool columns. */
async function makeRoom(page, corners) {
  for (let step = 0; step < 14; step += 1) {
    const viewport = await page.locator(byId('viewport')).boundingBox();
    const points = [];
    for (const [x, z] of corners) points.push(await onBench(page, x, z));
    const inside = points.every(
      (point) => point.x > viewport.x + 70 && point.x < viewport.x + viewport.width - 30 && point.y > viewport.y + 60 && point.y < viewport.y + viewport.height - 30,
    );
    if (inside) return;
    await page.click(byId('view-zoom-out'));
    await settleCamera(page);
  }
  throw new Error('the bench does not fit into the view');
}

/** Puts a part down and returns the reference the project gave it. */
async function put(page, definitionId, point, options) {
  await placeFromLibrary(page, definitionId, point, options);
  return page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.at(-1).reference);
}

/** Draws every wire of a table [from, to]. */
async function wireUp(page, table) {
  for (const [from, to] of table) await drawWire(page, from, to);
}

/** Types the sketch of `examples/sketches` into the code panel of the board and chooses the live analysis. */
async function program(page, file) {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.click(byId('sim-tab-mcu'));
  await page.click(byId('sim-code-empty'));
  await page.fill(byId('sim-code-editor'), fs.readFileSync(path.join(examplesDir, 'sketches', file), 'utf8'));
  await page.waitForTimeout(600);
  await page.selectOption(byId('sim-analysis-type'), 'interactive');
  await page.click(byId('tab-design3d'));
}

/** Changes a parameter the way the controls do, for the picture only (the file is saved already). */
const turn = (page, reference, parameterId, value) =>
  page.evaluate(
    ([name, parameter, next]) => {
      const { session } = window.__NOTREDA_TEST_HOOK__;
      const component = session.getDocument().components.find((entry) => entry.reference === name);
      session.dispatch({ type: 'component/set-parameter', componentId: component.id, parameterId: parameter, value: next });
    },
    [reference, parameterId, value],
  );

/** Waits until the live run has simulated this many seconds. */
const simulated = (page, seconds) =>
  page.waitForFunction(
    (wanted) => {
      const { results, live } = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
      return live && (results.at(-1)?.sweep?.values.at(-1) ?? 0) >= wanted;
    },
    seconds,
    { timeout: 180_000 },
  );

const PREVIEW = { width: 720, height: 450 };

/** The picture of the welcome screen: the bench without the tools around it. */
async function takePreview(page, example) {
  // Escape gives up the selection, so that no frame is drawn around a part.
  await page.keyboard.press('Escape');
  if (example.show) {
    await example.show(page);
    await page.click(byId('tab-design3d'));
    await settleCamera(page);
  }
  for (let step = 0; step < (example.closer ?? 1); step += 1) {
    await page.click(byId('view-zoom-in'));
    await settleCamera(page);
  }
  await page.mouse.move(2, 2);
  await page.evaluate(() => {
    for (const child of document.querySelector('[data-testid="viewport"]').children) {
      if (!child.classList.contains('nl-viewport__surface')) child.style.visibility = 'hidden';
    }
  });
  await page.waitForTimeout(400);
  const box = await page.locator(byId('viewport')).boundingBox();
  const width = Math.min(box.width, (box.height * PREVIEW.width) / PREVIEW.height);
  const height = (width * PREVIEW.height) / PREVIEW.width;
  const clip = { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
  const picture = (await page.screenshot({ clip })).toString('base64');
  const jpeg = await page.evaluate(
    async ([source, size]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), size);
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, size.width, size.height);
      return canvas.toDataURL('image/jpeg', 0.86).split(',')[1];
    },
    [picture, PREVIEW],
  );
  fs.mkdirSync(path.join(examplesDir, 'previews'), { recursive: true });
  fs.writeFileSync(path.join(examplesDir, 'previews', `${example.id}.jpg`), Buffer.from(jpeg, 'base64'));
}

const between = async (page, first, second) => middle(await pinPage(page, `BB1.${first}`), await pinPage(page, `BB1.${second}`));

const EXAMPLES = [
  {
    id: 'led-buton',
    name: { tr: 'Buton ile LED', en: 'LED with Push Button' },
    description: {
      tr: '9 V pil, buton, 470 Ω direnç ve kırmızı LED breadboard üzerinde. Şematiği ve yönlendirilmiş PCB’si hazırdır.',
      en: '9 V battery, push button, 470 Ω resistor and red LED on a breadboard. Comes with its schematic and a routed PCB.',
    },
    async build(page) {
      await bench(page, 'Buton ile LED', '9 V pil, buton, 470 Ω direnç ve kırmızı LED. Simülasyonda butona basın: LED yaklaşık 15 mA ile yanar.');
      // The placement tool turns the button by a quarter turn itself, so that it straddles the centre channel.
      await placeFromLibrary(page, 'button-tactile-6mm', await between(page, 'e2', 'f4'));
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'led-5mm', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a2');
      await drawWire(page, 'BT1.neg', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '470');

      // The board, with the steps the PCB workspace offers one after the other: the recommended
      // footprint for the battery (it is wired to the board through a screw terminal), transfer,
      // automatic placement, automatic routing. Nothing is dragged.
      const eda = byId('eda-pcb');
      await page.click(byId('tab-pcb'));
      await page.waitForSelector(`${eda} .nl-workspace`, { timeout: 30_000 });
      await page.click(`${eda} ${byId('eda-transfer-decisions')} ${byId('eda-decisions-apply')}`);
      await page.waitForFunction(
        () => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').extensions?.['@notreda/pcb-schematic']?.footprintId === 'screw_terminal_1x02_p5.08',
      );
      await page.click(`${eda} ${byId('eda-transfer')} ${byId('eda-transfer-apply')}`);
      await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 4);
      await page.click(`${eda} ${byId('eda-place')} ${byId('eda-place-apply')}`);
      await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 0, undefined, { timeout: 15_000 });
      await page.click(`${eda} ${byId('autoroute-start')}`);
      await page.waitForFunction(() => new Set(window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.map((trace) => trace.netId)).size === 4, undefined, { timeout: 60_000 });
      await page.waitForFunction(() => /Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="unrouted-count"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
      await page.click(byId('tab-design3d'));
    },
    async show(page) {
      await turn(page, 'SW1', 'pressed', true);
      await page.click(byId('toolbar-sim-start'));
      await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 60_000 });
    },
  },
  {
    id: 'gerilim-bolucu',
    name: { tr: 'Gerilim Bölücü', en: 'Voltage Divider' },
    description: {
      tr: '9 V pil ve iki direnç (10 kΩ, 4,7 kΩ): orta uçta yaklaşık 2,88 V. Multimetre ile ölçmek için uygundur.',
      en: '9 V battery and two resistors (10 kΩ, 4.7 kΩ): about 2.88 V at the tap. Suited for the multimeter.',
    },
    async build(page) {
      await bench(page, 'Gerilim Bölücü', '9 V pil, 10 kΩ ve 4,7 kΩ. R2 üzerindeki gerilim 9 V · 4,7 / (10 + 4,7) ≈ 2,88 V olmalıdır.');
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'b8', 'b12'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a4');
      await drawWire(page, 'BT1.neg', 'BB1.e12');
      await setParameter(page, 'R1', 'resistance', '10k');
      await setParameter(page, 'R2', 'resistance', '4.7k');
    },
  },
  {
    id: 'rc-sarj',
    name: { tr: 'RC Şarj Devresi', en: 'RC Charging Circuit' },
    description: {
      tr: '10 kΩ direnç üzerinden dolan 100 µF kondansatör (τ = 1 s). Geçici durum analizi ve osiloskop için hazırlanmıştır.',
      en: 'A 100 µF capacitor charged through 10 kΩ (τ = 1 s). Prepared for the transient analysis and the oscilloscope.',
    },
    async build(page) {
      await bench(page, 'RC Şarj Devresi', '10 kΩ ve 100 µF: zaman sabiti 1 s. Geçici durum analizi boş kondansatörle başlar; C1 üzerindeki gerilim 9 V · (1 − e^(−t/τ)) eğrisini izler.');
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'capacitor-electrolytic-radial', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a4');
      await drawWire(page, 'BT1.neg', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '10k');
      // Five time constants from the discharged state, the capacitor on channel 1 of the oscilloscope.
      await page.click(byId('tab-simulation'));
      await page.waitForSelector(byId('sim-workbench'));
      await page.selectOption(byId('sim-analysis-type'), 'transient');
      await commitField(page, 'sim-transient-stop', '5');
      await commitField(page, 'sim-transient-step', '0.01');
      await page.selectOption(byId('sim-transient-start'), 'zero-state');
      await page.click(byId('sim-tab-oscilloscope'));
      const enabled = page.locator(byId('sim-scope-ch1-enabled'));
      if ((await enabled.getAttribute('aria-checked')) !== 'true') await enabled.click();
      await page.selectOption(byId('sim-scope-ch1-component'), { label: 'C1' });
      await page.selectOption(byId('sim-scope-ch1-pin'), 'pos');
      await page.click(byId('tab-design3d'));
    },
  },
  {
    id: 'arduino-blink',
    name: { tr: 'Arduino ile Yanıp Sönen LED', en: 'Blinking LED with Arduino' },
    description: {
      tr: 'Arduino Uno R3, D13 pininde 220 Ω direnç ve LED. Kart, saniyede bir yanıp sönen örnek programı çalıştırır.',
      en: 'Arduino Uno R3 with a 220 Ω resistor and an LED on pin D13. The board runs the example program that blinks once per second.',
    },
    async build(page) {
      await bench(page, 'Arduino ile Yanıp Sönen LED', 'Arduino Uno R3 (ATmega328P, 16 MHz) D13 pinini yarım saniyede bir tersler. Etkileşimli simülasyonu başlatın: LED saniyede bir yanıp söner.', { zoomOut: 3 });
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'led-5mm', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'board-arduino-uno-r3', await beside(page, -60, -10));
      await page.click(byId('view-zoom-fit'));
      await settleCamera(page);
      await drawWire(page, 'A1.d13', 'BB1.a4');
      await drawWire(page, 'A1.gnd', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '220');
      await page.click(byId('tab-simulation'));
      await page.waitForSelector(byId('sim-workbench'));
      await page.click(byId('sim-tab-mcu'));
      // A compiled program instead of a sketch: the section for HEX files is folded while the board has none.
      await page.click(byId('sim-code-aside-firmware'));
      await page.selectOption(byId('sim-mcu-example-A1'), 'blink-1hz');
      await page.waitForFunction(() => document.querySelector('[data-testid="sim-mcu"] [data-board="A1"]')?.getAttribute('data-firmware') === 'blink-1hz.hex');
      await page.selectOption(byId('sim-analysis-type'), 'interactive');
      await page.click(byId('tab-design3d'));
    },
    async show(page) {
      await page.click(byId('toolbar-sim-start'));
      await simulated(page, 0.2);
      await page.click(byId('toolbar-sim-pause'));
    },
  },
  {
    id: 'park-sensoru',
    size: { width: 1920, height: 1080 },
    closer: 3,
    name: { tr: 'Park Sensörü', en: 'Parking Sensor' },
    description: {
      tr: 'HC-SR04 uzaklığı ölçer, dört haneli gösterge santimetreyi yazar; yaklaştıkça yeşilden kırmızıya geçilir ve buzzer sıklaşır.',
      en: 'An HC-SR04 measures the distance, a four-digit display shows it in centimetres; closer turns green into red and the beeps faster.',
    },
    async build(page) {
      await bench(page, 'Park Sensörü', 'HC-SR04 ile uzaklık ölçümü. Simülasyonu başlatın ve Kontroller sekmesinden engel mesafesini kaydırın: gösterge, üç LED ve buzzer değişir.', { zoomOut: 0 });
      // Three LEDs in the upper half, each with its resistor in the row in front of it.
      for (const column of [13, 19, 25]) {
        await placeFromLibrary(page, 'resistor-axial', await between(page, `g${column}`, `g${column + 4}`));
        await placeFromLibrary(page, 'led-5mm', await between(page, `i${column + 4}`, `i${column + 5}`));
      }
      const buzzer = await put(page, 'buzzer-piezo-passive', await between(page, 'e24', 'e26'));
      // The sensor looks at the user over the edge of the breadboard: its pins sit in the first row.
      const pins = await between(page, 'a12', 'a15');
      const unit = (await pinPage(page, 'BB1.a2')).x - (await pinPage(page, 'BB1.a1')).x;
      const sensor = await put(page, 'sensor-hc-sr04', { x: pins.x, y: pins.y + unit / 2 });
      await makeRoom(page, [[-138, -75], [48, 40]]);
      const board = await put(page, 'board-arduino-uno-r3', await onBench(page, -97, 5));
      const display = await put(page, 'ntc.dmr.tm1637-4-digit-display', await onBench(page, -97, -56));
      await wireUp(page, [
        [`${board}.5v`, 'BB1.bp1'],
        [`${board}.gnd`, 'BB1.tn1'],
        ['BB1.bp3', 'BB1.tp3'],
        ['BB1.tn25', 'BB1.bn25'],
        [`${display}.p3`, 'BB1.tp1'],
        [`${display}.p4`, 'BB1.tn2'],
        [`${display}.p1`, `${board}.d2`],
        [`${display}.p2`, `${board}.d3`],
        ['BB1.b12', 'BB1.tp10'],
        ['BB1.b13', `${board}.d9`],
        ['BB1.b14', `${board}.d10`],
        ['BB1.b15', 'BB1.tn12'],
        [`${board}.d4`, 'BB1.j13'],
        [`${board}.d5`, 'BB1.j19'],
        [`${board}.d6`, 'BB1.j25'],
        ['BB1.j18', 'BB1.tn14'],
        ['BB1.j24', 'BB1.tn19'],
        ['BB1.j30', 'BB1.tn24'],
        [`${board}.d8`, 'BB1.b24'],
        ['BB1.b26', 'BB1.bn23'],
      ]);
      for (const reference of ['R1', 'R2', 'R3']) await setParameter(page, reference, 'resistance', '330');
      await chooseColour(page, 'D1', '2fbf4a');
      await chooseColour(page, 'D2', 'f2c31f');
      this.parts = { sensor, buzzer };
      await program(page, 'park-sensoru.ino');
    },
    async show(page) {
      await turn(page, this.parts.sensor, 'distance', 0.42);
      await page.click(byId('toolbar-sim-start'));
      await simulated(page, 0.4);
    },
  },
  {
    id: 'akilli-istasyon',
    size: { width: 1920, height: 1080 },
    closer: 2,
    name: { tr: 'Akıllı İstasyon', en: 'Smart Station' },
    description: {
      tr: 'DHT22, OLED ekran, 12 LED’li halka, servo, potansiyometre, buton ve buzzer tek kartta. Sıcaklığı kaydırın, ekranı ve halkayı canlı izleyin.',
      en: 'DHT22, OLED display, 12-LED ring, servo, potentiometer, button and buzzer on one board. Move the temperature and watch the display and the ring live.',
    },
    async build(page) {
      await bench(page, 'Akıllı İstasyon', 'Sıcaklık ve nem OLED ekranda, sıcaklık LED halkasında görünür; potansiyometre servoyu çevirir, buton buzzerı öttürür. Kontroller sekmesindeki değerleri çalışırken değiştirin.', { zoomOut: 0 });
      const button = await put(page, 'button-tactile-6mm', await between(page, 'e2', 'f4'));
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd8', 'd12'));
      await placeFromLibrary(page, 'led-5mm', await between(page, 'b12', 'b13'));
      const buzzer = await put(page, 'buzzer-piezo-passive', await between(page, 'g8', 'g10'));
      // The pins of the potentiometer are 3.5 mm in front of its middle.
      const wiper = await pinPage(page, 'BB1.c18');
      const pitch = (await pinPage(page, 'BB1.a2')).x - (await pinPage(page, 'BB1.a1')).x;
      const knob = await put(page, 'potentiometer-rotary-9mm', { x: wiper.x, y: wiper.y - (3.5 / 2.54) * pitch });
      const climate = await put(page, 'sensor-dht22', await between(page, 'h23', 'h26'));
      await makeRoom(page, [[-138, -48], [118, 72]]);
      const board = await put(page, 'board-arduino-uno-r3', await onBench(page, -97, 4));
      const display = await put(page, 'display-oled-ssd1306', await onBench(page, -12, 40));
      const ring = await put(page, 'ntc.dmr.ws2812b-led-ring-12', await onBench(page, 78, 44));
      const servo = await put(page, 'motor-servo-sg90', await onBench(page, 84, -18), { rotate: 2 });
      await wireUp(page, [
        [`${board}.5v`, 'BB1.bp1'],
        [`${board}.gnd`, 'BB1.tn1'],
        ['BB1.bp25', 'BB1.tp25'],
        ['BB1.tn25', 'BB1.bn25'],
        [`${board}.d3`, 'BB1.a2'],
        ['BB1.a4', 'BB1.bn3'],
        [`${board}.d13`, 'BB1.a8'],
        ['BB1.a13', 'BB1.bn11'],
        [`${board}.d8`, 'BB1.j8'],
        ['BB1.j10', 'BB1.tn8'],
        // Ground on the left and 5 V on the right: turned clockwise, the value grows.
        ['BB1.a17', 'BB1.bn14'],
        ['BB1.a18', `${board}.a0`],
        ['BB1.a19', 'BB1.bp16'],
        ['BB1.j23', 'BB1.tp19'],
        ['BB1.j24', `${board}.d2`],
        ['BB1.j26', 'BB1.tn21'],
        [`${display}.gnd`, 'BB1.bn8'],
        [`${display}.vcc`, 'BB1.bp9'],
        [`${display}.scl`, `${board}.a5`],
        [`${display}.sda`, `${board}.a4`],
        [`${ring}.p1`, 'BB1.bp23'],
        [`${ring}.p2`, 'BB1.bn23'],
        [`${ring}.p3`, `${board}.d6`],
        [`${servo}.vcc`, 'BB1.tp24'],
        [`${servo}.gnd`, 'BB1.tn24'],
        [`${servo}.signal`, `${board}.d9`],
      ]);
      await setParameter(page, 'R1', 'resistance', '330');
      this.parts = { button, buzzer, knob, climate };
      await program(page, 'akilli-istasyon.ino');
    },
    async show(page) {
      await turn(page, this.parts.climate, 'temperature', 31.5);
      await page.click(byId('toolbar-sim-start'));
      await simulated(page, 0.9);
    },
  },
];

const chosen = EXAMPLES.filter((example) => selected.length === 0 || selected.includes(example.id));
if (chosen.length === 0) {
  console.error(`No example matches ${JSON.stringify(selected)}. Known: ${EXAMPLES.map((example) => example.id).join(', ')}`);
  process.exit(1);
}
fs.mkdirSync(examplesDir, { recursive: true });

const built = [];
for (const example of chosen) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: example.size ?? { width: 1440, height: 900 } });
  try {
    await example.build(page);
    await page.click(byId('view-isometric'));
    await settleCamera(page);
    await page.click(byId('view-zoom-fit'));
    await settleCamera(page);
    const file = path.join(examplesDir, `${example.id}.arclabs`);
    await stubDialogs(app, { save: file });
    await page.keyboard.press('Control+Shift+s');
    await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.getAttribute('data-state') === 'saved', undefined, { timeout: 30_000 });
    // Saving over the example of an earlier build leaves the application's backup copy behind; the folder holds examples only.
    fs.rmSync(`${file}.bak`, { force: true });
    await page.screenshot({ path: path.join(root, 'docs', 'screenshots', `ornek-${example.id}.png`) });
    const errors = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.filter((entry) => entry.severity === 'error').map((entry) => entry.text));
    if (errors.length > 0 || consoleErrors.length > 0) throw new Error(`${example.id}: ${[...errors, ...consoleErrors].join(' | ')}`);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    built.push({ id: example.id, file: `${example.id}.arclabs`, name: example.name, description: example.description, componentCount: saved.components.length });
    await takePreview(page, example);
    console.log(`built ${example.id}: ${saved.components.length} components, ${saved.wires.length} connections, ${saved.nets.length} nets`);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

// The index lists every example that exists, in the order of this file.
const indexFile = path.join(examplesDir, 'index.json');
const previous = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')).samples : [];
const entries = EXAMPLES.map((example) => built.find((entry) => entry.id === example.id) ?? previous.find((entry) => entry.id === example.id)).filter(Boolean);
fs.writeFileSync(indexFile, `${JSON.stringify({ version: 1, samples: entries }, null, 2)}\n`, 'utf8');
console.log(`examples/index.json: ${entries.length} example(s)`);
