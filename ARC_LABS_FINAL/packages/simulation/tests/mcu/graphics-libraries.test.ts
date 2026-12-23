import { describe, expect, it } from 'vitest';

import type { ScreenImage } from '../../src/shared/types.ts';
import { bench } from '../helpers/bench.ts';
import { I2C, dc, problems, serialOf, stateOf, uno, visualOf } from '../helpers/parts.ts';
import { lines } from '../sketch/language.ts';

const SPI = { D13: 'sck', D11: 'mosi', D10: 'cs', D9: 'dc', D8: 'res' };

type Run = Parameters<typeof visualOf>[0];

const screenOf = (run: Run, id = 'U2'): ScreenImage => {
  const screen = visualOf(run, id).screen;
  if (screen === undefined) throw new Error(`${id}: ekran görüntüsü yok`);
  return screen;
};
const bytesOf = (screen: ScreenImage): Uint8Array => Uint8Array.from(atob(screen.data), (char) => char.charCodeAt(0));

/** Tek renkli ekranın bir bölümü, satır satır "#." metni olarak. */
function area(screen: ScreenImage, x: number, y: number, width: number, height: number): string[] {
  const bytes = bytesOf(screen);
  return Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_unused, column) => {
      const index = (y + row) * screen.width + x + column;
      const on = screen.format === 'mono' ? ((bytes[index >> 3] as number) >> (7 - (index & 7))) & 1 : Number((bytes[index] as number) > 127);
      return on === 1 ? '#' : '.';
    }).join(''),
  );
}

/** 'rle' biçimli renkli görüntüde bir pikselin RGB565 değeri. */
function colorAt(screen: ScreenImage, x: number, y: number): number {
  expect(screen.format).toBe('rle');
  const bytes = bytesOf(screen);
  let left = y * screen.width + x;
  for (let index = 0; index < bytes.length; index += 3) {
    left -= (bytes[index] as number) + 1;
    if (left < 0) return ((bytes[index + 1] as number) << 8) | (bytes[index + 2] as number);
  }
  throw new Error('görüntü eksik');
}

/** Adafruit_GFX'in 5×7 yazı tipindeki A harfi. */
const LETTER_A = ['..#..', '.#.#.', '#...#', '#...#', '#####', '#...#', '#...#'];

describe('OLED kitaplıkları', () => {
  const start = (header: string, declaration: string, begin: string, body: string) => `
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <${header}>
${declaration}
void setup() { Serial.begin(115200); ${begin}
${body} }
void loop() {}`;

  const oled = (model: string, sketch: string) =>
    bench({ V1: dc('vcc', 5), U1: uno(sketch, I2C), U2: [model, { gnd: '0', vcc: 'vcc', scl: 'scl', sda: 'sda' }] }).tran(0.12);

  it('Adafruit_SSD1306: yazı, çizgi ve dolu dikdörtgen doğru piksellere düşer', () => {
    const run = oled(
      'oled-ssd1306',
      start(
        'Adafruit_SSD1306.h',
        'Adafruit_SSD1306 display(128, 64, &Wire, -1);',
        'if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) Serial.println("yok");',
        `display.clearDisplay();
         display.setTextSize(1);
         display.setTextColor(SSD1306_WHITE);
         display.setCursor(0, 0);
         display.print("A");
         display.fillRect(120, 60, 8, 4, SSD1306_WHITE);
         display.drawFastVLine(64, 20, 10, SSD1306_WHITE);
         display.display();
         Serial.println(display.width());`,
      ),
    );
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['128']);
    const screen = screenOf(run);
    expect(area(screen, 0, 0, 5, 7)).toEqual(LETTER_A);
    expect(area(screen, 119, 59, 9, 5)).toEqual(['.........', '.########', '.########', '.########', '.########']);
    expect(stateOf(run, 'U2')).toMatchObject({ displayOn: true, litPixels: 16 + 32 + 10 });
  });

  it('Adafruit_SH1106G aynı çizimi 132 sütunluk belleğe kaydırarak yazar', () => {
    const run = oled(
      'oled-sh1106',
      start(
        'Adafruit_SH110X.h',
        'Adafruit_SH1106G display = Adafruit_SH1106G(128, 64, &Wire, -1);',
        'display.begin(0x3C, true);',
        `display.clearDisplay();
         display.setTextColor(SH110X_WHITE);
         display.setCursor(0, 0);
         display.print("A");
         display.display();`,
      ),
    );
    expect(problems(run)).toEqual([]);
    expect(area(screenOf(run), 0, 0, 5, 7)).toEqual(LETTER_A);
  });

  it('Adafruit_PCD8544: beş telli bağlantıyla yazı yazar', () => {
    const run = bench({
      V1: dc('vcc', 3.3),
      V5: dc('v5', 5),
      U1: uno(
        `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_PCD8544.h>
Adafruit_PCD8544 display = Adafruit_PCD8544(13, 11, 9, 10, 8);
void setup() { display.begin(); display.setContrast(60); display.clearDisplay(); display.setTextColor(BLACK); display.setCursor(0, 0); display.print("A"); display.display(); }
void loop() {}`,
        SPI,
      ),
      U2: ['lcd-pcd8544', { gnd: '0', vcc: 'vcc', clk: 'sck', din: 'mosi', dc: 'dc', ce: 'cs', rst: 'res' }],
    }).tran(0.12);
    expect(problems(run)).toEqual([]);
    expect(area(screenOf(run), 0, 0, 5, 7)).toEqual(LETTER_A);
  });

  it('OLED kitaplığıyla birlikte: BLACK son eklenen başlığınkidir, LCD yazısı yine koyudur', () => {
    const run = bench({
      V1: dc('vcc', 3.3),
      V5: dc('v5', 5),
      U1: uno(
        `#include <SPI.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_PCD8544.h>
Adafruit_PCD8544 display = Adafruit_PCD8544(9, 10, 8);
void setup() { display.begin(); display.setContrast(60); display.clearDisplay(); display.setTextColor(BLACK); display.setCursor(0, 0); display.print("A"); display.display(); }
void loop() {}`,
        SPI,
      ),
      U2: ['lcd-pcd8544', { gnd: '0', vcc: 'vcc', clk: 'sck', din: 'mosi', dc: 'dc', ce: 'cs', rst: 'res' }],
    }).tran(0.12);
    expect(problems(run)).toEqual([]);
    expect(area(screenOf(run), 0, 0, 5, 7)).toEqual(LETTER_A);
  });
});

describe('Renkli ekran kitaplıkları', () => {
  const color = (model: string, header: string, declaration: string, begin: string, body: string, extra: Record<string, string> = {}, seconds = 0.6) => {
    const run = bench({
      V1: dc('vcc', 3.3),
      V5: dc('v5', 5),
      U1: uno(
        `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <${header}>
${declaration}
void setup() { Serial.begin(115200); ${begin}
${body} }
void loop() {}`,
        SPI,
      ),
      U2: [model, { gnd: '0', vcc: 'vcc', sck: 'sck', mosi: 'mosi', res: 'res', dc: 'dc', ...extra }],
    }).tran(seconds);
    expect(problems(run)).toEqual([]);
    return run;
  };

  it('Adafruit_ST7735: zemin, daire ve yön', () => {
    const run = color(
      'tft-st7735-128x160',
      'Adafruit_ST7735.h',
      'Adafruit_ST7735 tft = Adafruit_ST7735(10, 9, 8);',
      'tft.initR(INITR_BLACKTAB);',
      `tft.fillScreen(ST77XX_BLUE);
       tft.fillCircle(64, 80, 10, ST77XX_RED);
       tft.drawPixel(0, 0, ST77XX_WHITE);
       Serial.println(tft.width()); tft.setRotation(1); Serial.println(tft.width());`,
      { cs: 'cs', led: 'vcc' },
    );
    const screen = screenOf(run);
    expect([colorAt(screen, 0, 0), colorAt(screen, 1, 1), colorAt(screen, 64, 80), colorAt(screen, 127, 159)]).toEqual([0xffff, 0x001f, 0xf800, 0x001f]);
    expect(serialOf(run)).toEqual(['128', '160']);
  });

  it('Adafruit_ST7789 240×240: seçim ucu olmayan modülde de renkler doğrudur', () => {
    const run = color(
      'tft-st7789-240x240',
      'Adafruit_ST7789.h',
      'Adafruit_ST7789 tft = Adafruit_ST7789(-1, 9, 8);',
      'tft.init(240, 240, SPI_MODE3);',
      'tft.fillScreen(ST77XX_BLACK); tft.fillRect(0, 0, 20, 10, ST77XX_YELLOW); tft.drawPixel(239, 239, ST77XX_GREEN);',
    );
    const screen = screenOf(run);
    expect([colorAt(screen, 0, 0), colorAt(screen, 19, 9), colorAt(screen, 20, 9), colorAt(screen, 239, 239)]).toEqual([0xffe0, 0xffe0, 0x0000, 0x07e0]);
  });

  it('Adafruit_ILI9341 ve ILI9488: yatay yönde ekran genişler, köşe pikselleri yerindedir', () => {
    const landscape = (model: string, header: string, name: string) =>
      color(
        model,
        header,
        `${name} tft = ${name}(10, 9, 8);`,
        'tft.begin(); tft.setRotation(1);',
        'tft.fillScreen(0x0000); tft.drawPixel(0, 0, 0xF800); Serial.println(tft.width());',
        { cs: 'cs', led: 'vcc' },
        1.2,
      );
    const small = landscape('tft-ili9341', 'Adafruit_ILI9341.h', 'Adafruit_ILI9341');
    expect(serialOf(small)).toEqual(['320']);
    expect(colorAt(screenOf(small), 239, 0)).toBe(0xf800);
    const large = landscape('tft-ili9488', 'ILI9488.h', 'ILI9488');
    expect(serialOf(large)).toEqual(['480']);
  });
});

describe('Adreslenebilir LED kitaplıkları', () => {
  const strip = (sketch: string, seconds = 6e-3) =>
    bench({
      V1: dc('vcc', 5),
      U1: uno(sketch, { D6: 'data' }),
      U2: ['ws2812b', { vdd: 'vcc', vss: '0', din: 'data', dout: 'next' }],
      U3: ['ws2812b', { vdd: 'vcc', vss: '0', din: 'next', dout: 'end' }],
    }).tran(seconds);
  const shade = (run: Run, id: string) => {
    const { red, green, blue } = stateOf(run, id) as Record<string, number>;
    return [red, green, blue];
  };

  it('Adafruit_NeoPixel: renkler zincirdeki sırayla yerine ulaşır, parlaklık ölçeklenir', () => {
    const sketch = (after: string) => `
#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(2, 6, NEO_GRB + NEO_KHZ800);
void setup() { strip.begin(); ${after} strip.setPixelColor(0, strip.Color(255, 0, 0)); strip.setPixelColor(1, 0, 128, 255); strip.show(); }
void loop() {}`;
    const full = strip(sketch(''));
    expect(problems(full)).toEqual([]);
    expect(shade(full, 'U2')).toEqual([255, 0, 0]);
    expect(shade(full, 'U3')).toEqual([0, 128, 255]);
    const dim = strip(sketch('strip.setBrightness(127);'));
    expect(shade(dim, 'U2')).toEqual([127, 0, 0]);
  });

  it('FastLED: addLeds<WS2812B, 6, GRB> biçimi, hazır renkler ve parlaklık', () => {
    const run = strip(`
#include <FastLED.h>
#define NUM_LEDS 2
CRGB leds[NUM_LEDS];
void setup() { FastLED.addLeds<WS2812B, 6, GRB>(leds, NUM_LEDS); FastLED.setBrightness(255); leds[0] = CRGB::Red; leds[1] = CRGB(0, 0, 255); leds[1] |= CRGB(16, 0, 0); FastLED.show(); }
void loop() {}`);
    expect(problems(run)).toEqual([]);
    expect(shade(run, 'U2')).toEqual([255, 0, 0]);
    expect(shade(run, 'U3')).toEqual([16, 0, 255]);
  });

  it('FastLED saatli zincir türleri için ne yapılacağını söyler', () => {
    const run = strip('#include <FastLED.h>\nCRGB leds[2];\nvoid setup() { FastLED.addLeds<APA102, 11, 13, BGR>(leds, 2); }\nvoid loop() {}');
    expect(problems(run)).toEqual(['MCU_SKETCH_FAULT']);
    expect(String(stateOf(run, 'U1').programError)).toMatch(/APA102/);
  });
});

it('bileşik atama işleçleri sınıflar için tanımlanabilir', () => {
  const bits = `struct Bits { int v; Bits& operator|=(int m) { v |= m; return *this; } Bits& operator&=(int m) { v &= m; return *this; } Bits& operator%=(int m) { v %= m; return *this; } };`;
  expect(lines('Bits b; b.v = 9; b |= 6; b &= 13; b %= 10; out(b.v);', bits)).toEqual(['3']);
});
