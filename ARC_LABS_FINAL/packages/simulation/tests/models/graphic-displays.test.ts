import { describe, expect, it } from 'vitest';

import type { ScreenImage } from '../../src/shared/types.ts';
import { bench } from '../helpers/bench.ts';
import { I2C, dc, problems, r, serialOf, stateOf, uno, visualOf } from '../helpers/parts.ts';

const SPI = { D13: 'sck', D11: 'mosi', D10: 'cs', D9: 'dc', D8: 'res' };

type Run = Parameters<typeof visualOf>[0];

const screenOf = (run: Run, id = 'U2'): ScreenImage => {
  const screen = visualOf(run, id).screen;
  if (screen === undefined) throw new Error(`${id}: ekran görüntüsü yok`);
  return screen;
};
const bytesOf = (screen: ScreenImage): Uint8Array => Uint8Array.from(atob(screen.data), (char) => char.charCodeAt(0));

/** Tek renkli ekranda yanan pikseller, "x,y" biçiminde. */
function litPixels(screen: ScreenImage): string[] {
  const bytes = bytesOf(screen);
  const lit: string[] = [];
  for (let index = 0; index < screen.width * screen.height; index++) {
    const on = screen.format === 'mono' ? ((bytes[index >> 3] as number) >> (7 - (index & 7))) & 1 : (bytes[index] as number) > 127;
    if (on) lit.push(`${index % screen.width},${Math.floor(index / screen.width)}`);
  }
  return lit;
}

/** 'rle' biçimli görüntüyü RGB565 dizisine açar. */
function colors(screen: ScreenImage): Uint16Array {
  expect(screen.format).toBe('rle');
  const bytes = bytesOf(screen);
  const pixels = new Uint16Array(screen.width * screen.height);
  let at = 0;
  for (let index = 0; index < bytes.length; index += 3) {
    const color = ((bytes[index + 1] as number) << 8) | (bytes[index + 2] as number);
    pixels.fill(color, at, at + (bytes[index] as number) + 1);
    at += (bytes[index] as number) + 1;
  }
  expect(at).toBe(pixels.length);
  return pixels;
}
const colorAt = (screen: ScreenImage, x: number, y: number): number => colors(screen)[y * screen.width + x] as number;

/* ------------------------------------------------------------------ */

const OLED_I2C = `
#include <Wire.h>
void command(byte value) { Wire.beginTransmission(0x3C); Wire.write((byte)0x00); Wire.write(value); Wire.endTransmission(); }
void data(byte value) { Wire.beginTransmission(0x3C); Wire.write((byte)0x40); Wire.write(value); Wire.endTransmission(); }`;

const oled = (model: string, body: string, params: Record<string, string | number> = {}, extra = OLED_I2C) =>
  bench({
    V1: dc('vcc', 5),
    U1: uno(`${extra}\nvoid setup() { Serial.begin(115200); Wire.begin(); Wire.setClock(400000);\n${body} }\nvoid loop() {}`, I2C),
    U2: [model, { gnd: '0', vcc: 'vcc', scl: 'scl', sda: 'sda' }, params],
  });

describe('OLED denetleyicileri', () => {
  it('SSD1306: sayfa kipinde bir bayt, sütunun sekiz satırına yazılır', () => {
    const run = oled(
      'oled-ssd1306',
      `const byte start[] = { 0x8D, 0x14, 0xA1, 0xC8, 0xAF, 0xB2, 0x05, 0x10 };
       for (byte k = 0; k < sizeof(start); k++) command(start[k]);
       data(0x81);`,
    ).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(litPixels(screenOf(run))).toEqual(['5,16', '5,23']);
    expect(stateOf(run, 'U2')).toMatchObject({ displayOn: true, litPixels: 2 });
  });

  it('SSD1306: pencere ve yatay adresleme, yön ve ters görüntü', () => {
    const body = (flip: string, invert: string) => `
       const byte start[] = { 0x8D, 0x14, ${flip}, ${invert}, 0x20, 0x00, 0x21, 126, 127, 0x22, 1, 2, 0xAF };
       for (byte k = 0; k < sizeof(start); k++) command(start[k]);
       data(0x01); data(0x02); data(0x04); data(0x08);`;
    const upright = oled('oled-ssd1306', body('0xA1, 0xC8', '0xA6')).tran(5e-3);
    expect(litPixels(screenOf(upright))).toEqual(['126,8', '127,9', '126,18', '127,19']);
    const turned = oled('oled-ssd1306', body('0xA0, 0xC0', '0xA6')).tran(5e-3);
    expect(litPixels(screenOf(turned)).sort()).toEqual(['0,44', '0,54', '1,45', '1,55']);
    const inverted = oled('oled-ssd1306', body('0xA1, 0xC8', '0xA7')).tran(5e-3);
    expect(litPixels(screenOf(inverted))).toHaveLength(128 * 64 - 4);
  });

  it('SSD1306: doldurma pompası açılmazsa ekran karanlık kalır', () => {
    const run = oled('oled-ssd1306', 'command(0xA5); command(0xAF);').tran(3e-3);
    expect(litPixels(screenOf(run))).toEqual([]);
    expect(screenOf(run).brightness).toBe(0);
  });

  it('128×32 cam: 64 satırlık COM ayarıyla satırların yarısı kaybolur', () => {
    const body = (pins: string) => `
       const byte start[] = { 0x8D, 0x14, 0xA1, 0xC8, 0xA8, 31, 0xDA, ${pins}, 0xAF, 0xB0, 0x00, 0x10 };
       for (byte k = 0; k < sizeof(start); k++) command(start[k]);
       data(0xFF);`;
    expect(litPixels(screenOf(oled('oled-ssd1306-128x32', body('0x02')).tran(4e-3)))).toHaveLength(8);
    expect(litPixels(screenOf(oled('oled-ssd1306-128x32', body('0x12')).tran(4e-3)))).toEqual(['0,0', '0,1', '0,2', '0,3']);
  });

  it('SH1106: 132 sütunluk belleğin 2. sütunu camın solundadır', () => {
    const run = oled('oled-sh1106', 'command(0xA1); command(0xC8); command(0xAF); command(0xB0); command(0x02); command(0x10); data(0x01);').tran(3e-3);
    expect(litPixels(screenOf(run))).toEqual(['0,0']);
  });

  it('adres lehim köprüsüyle değişir; yanlış adres onaylanmaz', () => {
    const probe = 'for (byte a = 0x3C; a <= 0x3D; a++) { Wire.beginTransmission(a); Serial.println(Wire.endTransmission()); }';
    expect(serialOf(oled('oled-ssd1306', probe, { i2cAddress: '0x3D' }).tran(3e-3))).toEqual(['2', '0']);
  });

  it('besleme akımı yanan piksel sayısıyla artar', () => {
    const run = oled('oled-ssd1306', 'command(0x8D); command(0x14); command(0x81); command(0xFF); command(0xAF); delay(20); command(0xA5);').tran(50e-3);
    const amps = (time: number) => run.at('i(V1)', time);
    expect(Math.abs(amps(48e-3)) - Math.abs(amps(18e-3))).toBeCloseTo(25e-3, 3);
  });

  it('SPI modülü: D/C ucu veriyi komuttan ayırır, sıfırlama ekranı kapatır', () => {
    const sketch = (after: string) => `
#include <SPI.h>
void send(byte value, bool data) { digitalWrite(9, data); digitalWrite(10, LOW); SPI.transfer(value); digitalWrite(10, HIGH); }
void setup() { for (byte pin = 8; pin <= 10; pin++) { pinMode(pin, OUTPUT); digitalWrite(pin, HIGH); } SPI.begin();
  digitalWrite(8, LOW); delay(1); digitalWrite(8, HIGH);
  const byte start[] = { 0x8D, 0x14, 0xA1, 0xC8, 0xAF, 0xB7, 0x0F, 0x17 };
  for (byte k = 0; k < sizeof(start); k++) send(start[k], false);
  send(0x80, true); ${after} }
void loop() {}`;
    const run = (after: string) =>
      bench({
        V1: dc('vcc', 5),
        U1: uno(sketch(after), SPI),
        U2: ['oled-ssd1306-spi', { gnd: '0', vcc: 'vcc', sck: 'sck', mosi: 'mosi', res: 'res', dc: 'dc', cs: 'cs' }],
      }).tran(4e-3);
    const written = run('');
    expect(problems(written)).toEqual([]);
    expect(litPixels(screenOf(written))).toEqual(['127,63']);
    expect(stateOf(run('digitalWrite(8, LOW);'), 'U2')).toMatchObject({ displayOn: false });
  });
});

/* ------------------------------------------------------------------ */

const TFT = `
#include <SPI.h>
void command(byte value) { digitalWrite(9, LOW); digitalWrite(10, LOW); SPI.transfer(value); digitalWrite(10, HIGH); }
void data(byte value) { digitalWrite(9, HIGH); digitalWrite(10, LOW); SPI.transfer(value); digitalWrite(10, HIGH); }
void window(int x0, int y0, int x1, int y1) {
  command(0x2A); data(x0 >> 8); data(x0); data(x1 >> 8); data(x1);
  command(0x2B); data(y0 >> 8); data(y0); data(y1 >> 8); data(y1);
  command(0x2C); }
void color(unsigned int value) { data(value >> 8); data(value); }
void begin(byte orientation, byte depth) { SPI.begin(); SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  for (byte pin = 8; pin <= 10; pin++) { pinMode(pin, OUTPUT); digitalWrite(pin, HIGH); }
  command(0x11); command(0x3A); data(depth); command(0x36); data(orientation); command(0x29); }`;

const TFT_PINS: Record<string, Record<string, string>> = {
  'tft-st7735-80x160': { cs: 'cs' },
  'tft-st7735-128x160': { cs: 'cs', led: 'vcc' },
  'tft-st7789-240x240': {},
  'tft-ili9341': { cs: 'cs', led: 'vcc' },
  'tft-ili9488': { cs: 'cs', led: 'vcc' },
};

const tft = (model: string, body: string, seconds = 4e-3) => {
  const run = bench({
    V1: dc('vcc', 3.3),
    V5: dc('v5', 5),
    U1: uno(`${TFT}\nvoid setup() { ${body} }\nvoid loop() {}`, SPI),
    U2: [model, { gnd: '0', vcc: 'vcc', sck: 'sck', mosi: 'mosi', res: 'res', dc: 'dc', ...TFT_PINS[model] }],
  }).tran(seconds);
  expect(problems(run)).toEqual([]);
  return screenOf(run);
};

describe('Renkli TFT denetleyicileri', () => {
  const RED = 0xf800;
  const BLUE = 0x001f;

  it('ST7735 128×160: dik yönde ilk piksel sol üsttedir, renkler doğrudur', () => {
    const screen = tft('tft-st7735-128x160', 'begin(0xC0, 0x05); window(0, 0, 1, 1); color(0xF800); color(0x07E0); color(0x001F); color(0xFFFF);');
    expect([colorAt(screen, 0, 0), colorAt(screen, 1, 0), colorAt(screen, 0, 1), colorAt(screen, 1, 1)]).toEqual([RED, 0x07e0, BLUE, 0xffff]);
    expect(screen).toMatchObject({ width: 128, height: 160 });
  });

  it('ST7735 80×160: bellek kayması, BGR sırası ve ters renk ister', () => {
    const screen = tft('tft-st7735-80x160', 'begin(0xC8, 0x05); command(0x21); window(26, 1, 26, 1); color(0xF800);');
    expect(colorAt(screen, 0, 0)).toBe(RED);
    const wrong = tft('tft-st7735-80x160', 'begin(0xC0, 0x05); window(26, 1, 26, 1); color(0xF800);');
    expect(colorAt(wrong, 0, 0)).toBe(BLUE ^ 0xffff);
  });

  it('ST7789 240×240: seçim ucu yoktur, dik yönde 80 satır kayar', () => {
    const screen = tft('tft-st7789-240x240', 'begin(0xC0, 0x55); command(0x21); window(0, 80, 0, 80); color(0xF800); window(239, 319, 239, 319); color(0x001F);');
    expect(colorAt(screen, 0, 0)).toBe(RED);
    expect(colorAt(screen, 239, 239)).toBe(BLUE);
  });

  it('ILI9341: yan yatırılan görüntü ve pencere içinde satır atlama', () => {
    const screen = tft('tft-ili9341', 'begin(0x28, 0x55); window(10, 20, 11, 21); color(0xF800); color(0x001F); color(0x07E0); color(0xFFFF);');
    // Yatay görüntünün x ekseni camda aşağı, y ekseni sola gider.
    expect([colorAt(screen, 219, 10), colorAt(screen, 219, 11), colorAt(screen, 218, 10), colorAt(screen, 218, 11)]).toEqual([RED, BLUE, 0x07e0, 0xffff]);
  });

  it('ILI9341: 18 bit renk ve dikey kaydırma', () => {
    const screen = tft(
      'tft-ili9341',
      `begin(0x48, 0x66); window(0, 5, 0, 5); data(0xFC); data(0); data(0);
       command(0x33); data(0); data(0); data(1); data(0x40); data(0); data(0); command(0x37); data(0); data(2);`,
    );
    expect(colorAt(screen, 0, 3)).toBe(RED);
    expect(colorAt(screen, 0, 5)).toBe(0);
  });

  it('ILI9488: seri hatta piksel üç bayttır; 16 bit ayarı renkleri bozar', () => {
    const good = tft('tft-ili9488', 'begin(0x48, 0x66); window(0, 0, 1, 0); data(0xFC); data(0); data(0); data(0); data(0); data(0xFC);');
    expect([colorAt(good, 0, 0), colorAt(good, 1, 0)]).toEqual([RED, BLUE]);
    const wrong = tft('tft-ili9488', 'begin(0x48, 0x55); window(0, 0, 2, 0); color(0xF800); color(0xF800); color(0xF800);');
    expect(colorAt(wrong, 0, 0)).not.toBe(RED);
  });

  it('uyku ve kapalı kipte görüntü yoktur; tekrar açılınca bellek korunur', () => {
    const hidden = tft('tft-st7735-128x160', 'begin(0xC0, 0x05); window(0, 0, 0, 0); color(0xF800); command(0x28);');
    expect(new Set(colors(hidden))).toEqual(new Set([0]));
    const back = tft('tft-st7735-128x160', 'begin(0xC0, 0x05); window(0, 0, 0, 0); color(0xF800); command(0x28); command(0x29);');
    expect(colorAt(back, 0, 0)).toBe(RED);
  });

  it('arka aydınlatma: boştaki BLK yanar, toprağa çekilince söner, PWM ortalaması görünür', () => {
    const light = (blk: Record<string, string>, extra = {}) =>
      bench({ V1: dc('vcc', 3.3), U2: ['tft-st7789-240x240', { gnd: '0', vcc: 'vcc', sck: '0', mosi: '0', res: 'vcc', dc: '0', ...blk }], ...extra }).tran(100e-3);
    expect(screenOf(light({})).brightness).toBeCloseTo(1, 2);
    expect(screenOf(light({ blk: '0' })).brightness).toBeCloseTo(0, 2);
    const dimmed = light({ blk: 'pwm' }, { V2: ['dc-voltage-source', { pos: 'pwm', neg: '0' }, { waveform: 'pulse', low: 0, high: 3.3, width: 0.25e-3, period: 1e-3, riseTime: 1e-6, fallTime: 1e-6 }] });
    expect(screenOf(dimmed).brightness).toBeGreaterThan(0.18);
    expect(screenOf(dimmed).brightness).toBeLessThan(0.32);
  });

  it('LED ucu anot olan kartta akım, seri dirençle sınırlanır', () => {
    const run = bench({
      V1: dc('vcc', 3.3),
      V5: dc('v5', 5),
      R1: r('v5', 'led', 100),
      U2: ['tft-st7735-128x160', { gnd: '0', vcc: 'vcc', sck: '0', mosi: '0', res: 'vcc', dc: '0', cs: 'vcc', led: 'led' }],
    }).tran(80e-3);
    const amps = (5 - run.at('v(led)', 70e-3)) / 100;
    expect(amps).toBeGreaterThan(15e-3);
    expect(amps).toBeLessThan(21e-3);
    expect(screenOf(run).brightness).toBeCloseTo(amps / 40e-3, 1);
  });
});

describe('Dokunmatik yüzey (XPT2046)', () => {
  const sketch = `
#include <SPI.h>
int read(byte control) { SPI.transfer(control); return SPI.transfer16(0) >> 3; }
void setup() { Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); pinMode(2, INPUT); SPI.begin(); delay(2);
  SPI.beginTransaction(SPISettings(2000000, MSBFIRST, SPI_MODE0));
  digitalWrite(10, LOW); int x = read(0xD0); int y = read(0x90); int z1 = read(0xB0); int z2 = read(0xC0); digitalWrite(10, HIGH);
  Serial.println(digitalRead(2)); Serial.println(x); Serial.println(y); Serial.println(z1 + 4095 - z2); }
void loop() {}`;
  const run = (state: Record<string, boolean | number>) =>
    bench({
      V1: dc('vcc', 3.3),
      V5: dc('v5', 5),
      U1: uno(sketch, { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs', D2: 'irq' }),
      R1: r('vcc', 'irq', 10e3),
      U2: ['tft-ili9341', { vcc: 'vcc', gnd: '0', cs: 'vcc', res: 'vcc', dc: '0', mosi: '0', sck: '0', led: 'vcc', t_clk: 'sck', t_cs: 'cs', t_din: 'mosi', t_do: 'miso', t_irq: 'irq' }, {}, state],
    }).tran(6e-3);

  it('dokunulan yer 12 bit okunur, kesme ucu alçalır', () => {
    const touched = run({ touched: true, touchX: 25, touchY: 75 });
    expect(problems(touched)).toEqual([]);
    expect(serialOf(touched).map(Number)).toEqual([0, 1100, 2900, 2795]);
  });

  it('dokunulmuyorken basınç sıfırdır', () => {
    const idle = serialOf(run({})).map(Number);
    expect([idle[0], idle[3]]).toEqual([1, 0]);
  });
});

describe('Nokia 5110 (PCD8544)', () => {
  const pcd = (body: string, contrast = '0xBF') => {
    const run = bench({
      V1: dc('vcc', 3.3),
      U1: uno(
        `
#include <SPI.h>
void command(byte value) { digitalWrite(9, LOW); digitalWrite(10, LOW); SPI.transfer(value); digitalWrite(10, HIGH); }
void data(byte value) { digitalWrite(9, HIGH); digitalWrite(10, LOW); SPI.transfer(value); digitalWrite(10, HIGH); }
void setup() { SPI.begin(); for (byte pin = 8; pin <= 10; pin++) { pinMode(pin, OUTPUT); digitalWrite(pin, HIGH); }
  digitalWrite(8, LOW); delay(1); digitalWrite(8, HIGH);
  command(0x21); command(${contrast}); command(0x14); ${body} }
void loop() {}`,
        SPI,
      ),
      U2: ['lcd-pcd8544', { res: 'res', cs: 'cs', dc: 'dc', mosi: 'mosi', sck: 'sck', vcc: 'vcc', bl: '0', gnd: '0' }],
    }).tran(4e-3);
    expect(problems(run)).toEqual([]);
    return screenOf(run);
  };

  it('yatay ve dikey adresleme', () => {
    expect(litPixels(pcd('command(0x20); command(0x0C); command(0x80 | 83); command(0x41); data(0x01); data(0x80);'))).toEqual(['83,8', '0,23']);
    expect(litPixels(pcd('command(0x22); command(0x0C); command(0x80); command(0x45); data(0x80); data(0x01);'))).toEqual(['1,0', '0,47']);
  });

  it('ters görüntü ve karşıtlık', () => {
    const inverse = pcd('command(0x20); command(0x0D); command(0x80); command(0x40); data(0x01);');
    expect(litPixels(inverse)).toHaveLength(84 * 48 - 1);
    expect(litPixels(pcd('command(0x20); command(0x09);', '0x90'))).toEqual([]);
    expect(litPixels(pcd('command(0x20); command(0x0C);', '0xF0'))).toHaveLength(84 * 48);
  });
});

describe('Karakter LCD sırt kartı', () => {
  const lines = Object.fromEntries(['vss', 'vdd', 'v0', 'rs', 'rw', 'e', 'd4', 'd5', 'd6', 'd7', 'a', 'k'].map((pin) => [pin, `lcd_${pin}`]));
  const run = (body: string, params: Record<string, number | string> = {}) =>
    bench({
      V1: dc('vcc', 5),
      U1: uno(`#include <Wire.h>\n#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 20, 4);\nvoid setup() { lcd.init(); ${body} }\nvoid loop() {}`, I2C),
      U2: ['lcd-i2c-backpack', { gnd: '0', vcc: 'vcc', sda: 'sda', scl: 'scl', ...lines }, params],
      U3: ['lcd-1602', lines, { columns: 20, rows: 4 }],
    }).tran(1.6);

  it('LiquidCrystal_I2C ile dört satıra yazar, arka ışığı yakar', () => {
    const shown = run('lcd.backlight(); lcd.setCursor(2, 3); lcd.print("Merhaba");');
    expect(problems(shown)).toEqual([]);
    expect(String(stateOf(shown, 'U3').displayText)).toContain('  Merhaba');
    expect(stateOf(shown, 'U2')).toMatchObject({ backlightOn: true });
    expect(shown.at('v(lcd_a)', 1.5) - shown.at('v(lcd_k)', 1.5)).toBeGreaterThan(2.5);
  });

  it('arka ışık kapanınca katot bırakılır', () => {
    const dark = run('lcd.noBacklight();');
    expect(dark.at('v(lcd_k)', 1.5)).toBeGreaterThan(1.5);
  });
});
