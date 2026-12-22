/** Karakter ekranları, rakam göstergeleri ve tuş takımı: LiquidCrystal, LiquidCrystal_I2C, TM1637, LedControl, SevSeg, Keypad. */

import { boardOf } from '../board.ts';
import type { SketchLibrary, Values } from '../runtime.ts';

/** HD44780 komutlarını üreten ortak sınıf; baytın hatta nasıl gittiğini alt sınıf belirler. */
const CHARACTER_LCD: SketchLibrary = {
  headers: ['notreda_character_lcd.h'],
  source: `
#define LCD_5x8DOTS 0x00
#define LCD_5x10DOTS 0x04

class __CharacterLcd : public Print {
public:
  uint8_t __display;
  uint8_t __entry;
  uint8_t __lines;
  uint8_t __offsets[4];
  virtual void __send(int value, int data) {}
  void command(uint8_t value) { __send(value, 0); }
  size_t write(uint8_t value) { __send(value, 1); return 1; }
  void __configure(int columns, int lines) {
    __lines = lines;
    __offsets[0] = 0x00;
    __offsets[1] = 0x40;
    __offsets[2] = columns;
    __offsets[3] = 0x40 + columns;
    __display = 0x04;
    __entry = 0x02;
  }
  void __ready() {
    command(0x08 | __display);
    clear();
    command(0x04 | __entry);
  }
  void clear() { command(0x01); delayMicroseconds(2000); }
  void home() { command(0x02); delayMicroseconds(2000); }
  void setCursor(int column, int row) {
    if (row >= __lines) row = __lines - 1;
    if (row < 0) row = 0;
    if (row > 3) row = 3;
    command(0x80 | (column + __offsets[row]));
  }
  void setRowOffsets(int a, int b, int c, int d) { __offsets[0] = a; __offsets[1] = b; __offsets[2] = c; __offsets[3] = d; }
  void __show(int bit, bool on) {
    if (on) __display |= bit; else __display &= ~bit;
    command(0x08 | __display);
  }
  void display() { __show(4, true); }
  void noDisplay() { __show(4, false); }
  void cursor() { __show(2, true); }
  void noCursor() { __show(2, false); }
  void blink() { __show(1, true); }
  void noBlink() { __show(1, false); }
  void cursor_on() { cursor(); }
  void cursor_off() { noCursor(); }
  void blink_on() { blink(); }
  void blink_off() { noBlink(); }
  void scrollDisplayLeft() { command(0x18); }
  void scrollDisplayRight() { command(0x1C); }
  void __mode(int bit, bool on) {
    if (on) __entry |= bit; else __entry &= ~bit;
    command(0x04 | __entry);
  }
  void leftToRight() { __mode(2, true); }
  void rightToLeft() { __mode(2, false); }
  void autoscroll() { __mode(1, true); }
  void noAutoscroll() { __mode(1, false); }
  void createChar(int slot, const uint8_t* rows) {
    command(0x40 | ((slot & 7) << 3));
    for (int i = 0; i < 8; i++) write(rows[i]);
  }
};
`,
};

const LIQUID_CRYSTAL: SketchLibrary = {
  headers: ['LiquidCrystal.h'],
  source: `
#include <notreda_character_lcd.h>

class LiquidCrystal : public __CharacterLcd {
public:
  int __rs;
  int __rw;
  int __en;
  int __data[8];
  int __count;
  LiquidCrystal(int rs, int en, int d4, int d5, int d6, int d7) { __wire4(rs, -1, en, d4, d5, d6, d7); }
  LiquidCrystal(int rs, int rw, int en, int d4, int d5, int d6, int d7) { __wire4(rs, rw, en, d4, d5, d6, d7); }
  LiquidCrystal(int rs, int en, int d0, int d1, int d2, int d3, int d4, int d5, int d6, int d7) { __wire8(rs, -1, en, d0, d1, d2, d3, d4, d5, d6, d7); }
  LiquidCrystal(int rs, int rw, int en, int d0, int d1, int d2, int d3, int d4, int d5, int d6, int d7) { __wire8(rs, rw, en, d0, d1, d2, d3, d4, d5, d6, d7); }
  void __wire4(int rs, int rw, int en, int a, int b, int c, int d) {
    __rs = rs; __rw = rw; __en = en; __count = 4;
    __data[0] = a; __data[1] = b; __data[2] = c; __data[3] = d;
    __configure(16, 1);
  }
  void __wire8(int rs, int rw, int en, int a, int b, int c, int d, int e, int f, int g, int h) {
    __wire4(rs, rw, en, a, b, c, d);
    __count = 8;
    __data[4] = e; __data[5] = f; __data[6] = g; __data[7] = h;
  }
  void begin(int columns, int lines, int dots = LCD_5x8DOTS) {
    __configure(columns, lines);
    pinMode(__rs, OUTPUT);
    if (__rw >= 0) { pinMode(__rw, OUTPUT); digitalWrite(__rw, LOW); }
    pinMode(__en, OUTPUT);
    for (int i = 0; i < __count; i++) pinMode(__data[i], OUTPUT);
    delay(50);
    digitalWrite(__rs, LOW);
    digitalWrite(__en, LOW);
    int function = (__count == 8 ? 0x30 : 0x20) | (lines > 1 ? 0x08 : 0) | dots;
    if (__count == 4) {
      __put4(3);
      delayMicroseconds(4500);
      __put4(3);
      delayMicroseconds(4500);
      __put4(3);
      delayMicroseconds(150);
      __put4(2);
    } else {
      command(function);
      delayMicroseconds(4500);
      command(function);
      delayMicroseconds(150);
      command(function);
    }
    command(function);
    __ready();
  }
  void __pulse() {
    digitalWrite(__en, LOW);
    delayMicroseconds(1);
    digitalWrite(__en, HIGH);
    delayMicroseconds(1);
    digitalWrite(__en, LOW);
    delayMicroseconds(100);
  }
  void __put4(int value) {
    for (int i = 0; i < 4; i++) digitalWrite(__data[i], (value >> i) & 1);
    __pulse();
  }
  void __send(int value, int data) {
    digitalWrite(__rs, data);
    if (__rw >= 0) digitalWrite(__rw, LOW);
    if (__count == 8) {
      for (int i = 0; i < 8; i++) digitalWrite(__data[i], (value >> i) & 1);
      __pulse();
    } else {
      __put4(value >> 4);
      __put4(value & 15);
    }
  }
};
`,
};

const LIQUID_CRYSTAL_I2C: SketchLibrary = {
  headers: ['LiquidCrystal_I2C.h', 'LiquidCrystal_PCF8574.h'],
  source: `
#include <Wire.h>
#include <notreda_character_lcd.h>
#define POSITIVE 0
#define NEGATIVE 1

class LiquidCrystal_I2C : public __CharacterLcd {
public:
  int __address;
  int __columns;
  int __light;
  LiquidCrystal_I2C(int address, int columns = 16, int rows = 2, int dots = 0) {
    __address = address;
    __columns = columns;
    __light = 0;
    __configure(columns, rows);
  }
  LiquidCrystal_I2C(int address, int en, int rw, int rs, int d4, int d5, int d6, int d7, int light, int polarity) {
    __address = address;
    __columns = 16;
    __light = 0;
    __configure(16, 2);
  }
  void begin(int columns, int rows, int dots = 0) {
    __columns = columns;
    __configure(columns, rows);
    init();
    backlight();
  }
  void begin() { init(); }
  void init() {
    Wire.begin();
    delay(50);
    __expander(__light);
    delay(10);
    __nibble(0x30);
    delayMicroseconds(4500);
    __nibble(0x30);
    delayMicroseconds(4500);
    __nibble(0x30);
    delayMicroseconds(150);
    __nibble(0x20);
    command(0x20 | (__lines > 1 ? 0x08 : 0));
    __ready();
    home();
  }
  void backlight() { __light = 0x08; __expander(0); }
  void noBacklight() { __light = 0; __expander(0); }
  void setBacklight(int level) { if (level) backlight(); else noBacklight(); }
  void __expander(int value) {
    Wire.beginTransmission(__address);
    Wire.write(value | __light);
    Wire.endTransmission();
  }
  void __nibble(int value) {
    __expander(value);
    __expander(value | 0x04);
    delayMicroseconds(1);
    __expander(value & ~0x04);
    delayMicroseconds(50);
  }
  void __send(int value, int data) {
    __nibble((value & 0xF0) | data);
    __nibble(((value << 4) & 0xF0) | data);
  }
};
typedef LiquidCrystal_I2C LiquidCrystal_PCF8574;
`,
};

/** TM1637: iki telli, adres kullanmayan hat; pinler yalnız sıfıra çekilir, bir'i direnç yapar. */
const TM1637: SketchLibrary = {
  headers: ['TM1637Display.h'],
  source: `
#define SEG_A 0b00000001
#define SEG_B 0b00000010
#define SEG_C 0b00000100
#define SEG_D 0b00001000
#define SEG_E 0b00010000
#define SEG_F 0b00100000
#define SEG_G 0b01000000
#define SEG_DP 0b10000000

class TM1637Display {
public:
  int __clk;
  int __dio;
  int __wait;
  int __level;
  TM1637Display(int clk, int dio, unsigned int bitDelay = 100) {
    __clk = clk;
    __dio = dio;
    __wait = bitDelay;
    __level = 0;
    pinMode(clk, INPUT_PULLUP);
    pinMode(dio, INPUT_PULLUP);
    digitalWrite(clk, LOW);
    digitalWrite(dio, LOW);
  }
  void __line(int pin, bool high) {
    if (high) pinMode(pin, INPUT_PULLUP);
    else { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); }
  }
  void bitDelay() { delayMicroseconds(__wait); }
  void start() { __line(__dio, false); bitDelay(); }
  void stop() {
    __line(__dio, false);
    bitDelay();
    __line(__clk, true);
    bitDelay();
    __line(__dio, true);
    bitDelay();
  }
  bool writeByte(uint8_t value) {
    for (int i = 0; i < 8; i++) {
      __line(__clk, false);
      bitDelay();
      __line(__dio, (value >> i) & 1);
      bitDelay();
      __line(__clk, true);
      bitDelay();
    }
    __line(__clk, false);
    __line(__dio, true);
    bitDelay();
    __line(__clk, true);
    bitDelay();
    bool ack = digitalRead(__dio);
    if (!ack) __line(__dio, false);
    bitDelay();
    __line(__clk, false);
    bitDelay();
    return ack;
  }
  void setBrightness(int level, bool on = true) { __level = (level & 7) | (on ? 8 : 0); }
  void setSegments(const uint8_t* segments, int length = 4, int position = 0) {
    start();
    writeByte(0x40);
    stop();
    start();
    writeByte(0xC0 + (position & 3));
    for (int i = 0; i < length; i++) writeByte(segments[i]);
    stop();
    start();
    writeByte(0x80 + (__level & 15));
    stop();
  }
  void clear() { uint8_t none[4] = { 0, 0, 0, 0 }; setSegments(none); }
  uint8_t encodeDigit(int digit) {
    static const uint8_t shapes[16] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F, 0x77, 0x7C, 0x39, 0x5E, 0x79, 0x71 };
    return shapes[digit & 15];
  }
  void showDots(uint8_t dots, uint8_t* digits) {
    for (int i = 0; i < 4; i++) { digits[i] |= dots & 0x80; dots <<= 1; }
  }
  void __number(int base, unsigned int number, bool negative, uint8_t dots, bool zeros, int length, int position) {
    uint8_t digits[4];
    if (number == 0 && !zeros) {
      for (int i = 0; i < length - 1; i++) digits[i] = 0;
      digits[length - 1] = encodeDigit(0);
    } else {
      for (int i = length - 1; i >= 0; i--) {
        int digit = number % base;
        if (digit == 0 && number == 0 && !zeros) {
          digits[i] = 0;
          if (negative) { digits[i] = SEG_G; negative = false; }
        } else digits[i] = encodeDigit(digit);
        number /= base;
      }
      if (negative) digits[0] = SEG_G;
    }
    if (dots != 0) {
      for (int i = 0; i < length; i++) { digits[i] |= dots & 0x80; dots <<= 1; }
    }
    setSegments(digits, length, position);
  }
  void showNumberDecEx(int number, uint8_t dots = 0, bool zeros = false, int length = 4, int position = 0) {
    __number(10, number < 0 ? -number : number, number < 0, dots, zeros, length, position);
  }
  void showNumberDec(int number, bool zeros = false, int length = 4, int position = 0) { showNumberDecEx(number, 0, zeros, length, position); }
  void showNumberHexEx(uint16_t number, uint8_t dots = 0, bool zeros = false, int length = 4, int position = 0) {
    __number(16, number, false, dots, zeros, length, position);
  }
};
`,
};

const GROVE_TM1637: SketchLibrary = {
  headers: ['TM1637.h'],
  source: `
#include <TM1637Display.h>
#define ON 1
#define OFF 0
#define BRIGHT_DARKEST 0
#define BRIGHT_TYPICAL 2
#define BRIGHTEST 7
#define POINT_ON 1
#define POINT_OFF 0

class TM1637 {
public:
  TM1637Display __panel;
  uint8_t __shape[4];
  bool __point;
  TM1637(int clk, int dio) : __panel(clk, dio, 5) { __point = false; for (int i = 0; i < 4; i++) __shape[i] = 0; }
  void init() { clearDisplay(); }
  void begin() { init(); }
  void set(int brightness = BRIGHT_TYPICAL, int data = 0x40, int address = 0xC0) { __panel.setBrightness(brightness); }
  void setBrightness(int brightness) { set(brightness); }
  void point(bool on) { __point = on; }
  uint8_t coding(int digit) {
    uint8_t shape = digit == 0x7F ? 0 : digit == '-' ? SEG_G : __panel.encodeDigit(digit);
    return shape | (__point ? 0x80 : 0);
  }
  void display(int8_t* digits) { for (int i = 0; i < 4; i++) __shape[i] = coding(digits[i]); __panel.setSegments(__shape); }
  void display(int position, int digit) { __shape[position & 3] = coding(digit); __panel.setSegments(__shape); }
  void clearDisplay() { for (int i = 0; i < 4; i++) __shape[i] = 0; __panel.setBrightness(BRIGHT_TYPICAL); __panel.setSegments(__shape); }
};
`,
};

/** MAX7219 sürücüsü: modül tanınıyorsa bayt düzeyinde, aksi halde gerçek pinlerle gönderilir. */
const LED_CONTROL: SketchLibrary = {
  headers: ['LedControl.h', 'LedController.hpp'],
  source: `
bool __ledDirect(int data, int clock, int select, const String& bytes);

class LedControl {
public:
  int __data;
  int __clock;
  int __select;
  int __count;
  uint8_t __status[64];
  LedControl(int data, int clock, int select, int count = 1) {
    __data = data;
    __clock = clock;
    __select = select;
    __count = count < 1 ? 1 : count > 8 ? 8 : count;
    pinMode(data, OUTPUT);
    pinMode(clock, OUTPUT);
    pinMode(select, OUTPUT);
    digitalWrite(select, HIGH);
    for (int i = 0; i < 64; i++) __status[i] = 0;
    for (int i = 0; i < __count; i++) {
      __send(i, 15, 0);
      setScanLimit(i, 7);
      __send(i, 9, 0);
      clearDisplay(i);
      shutdown(i, true);
    }
  }
  int getDeviceCount() { return __count; }
  void __send(int device, int address, int value) {
    String bytes;
    for (int i = __count - 1; i >= 0; i--) {
      bytes += (char)(i == device ? address : 0);
      bytes += (char)(i == device ? value : 0);
    }
    if (__ledDirect(__data, __clock, __select, bytes)) return;
    digitalWrite(__select, LOW);
    for (unsigned int i = 0; i < bytes.length(); i++) shiftOut(__data, __clock, MSBFIRST, (uint8_t)bytes[i]);
    digitalWrite(__select, HIGH);
  }
  void shutdown(int device, bool off) { __send(device, 12, off ? 0 : 1); }
  void setScanLimit(int device, int limit) { __send(device, 11, limit); }
  void setIntensity(int device, int level) { __send(device, 10, level); }
  void clearDisplay(int device) {
    for (int i = 0; i < 8; i++) { __status[device * 8 + i] = 0; __send(device, i + 1, 0); }
  }
  void setLed(int device, int row, int column, bool on) {
    uint8_t mask = 0x80 >> column;
    if (on) __status[device * 8 + row] |= mask; else __status[device * 8 + row] &= ~mask;
    __send(device, row + 1, __status[device * 8 + row]);
  }
  void setRow(int device, int row, uint8_t value) { __status[device * 8 + row] = value; __send(device, row + 1, value); }
  void setColumn(int device, int column, uint8_t value) { for (int row = 0; row < 8; row++) setLed(device, row, column, (value >> (7 - row)) & 1); }
  void setDigit(int device, int digit, uint8_t value, bool point) {
    static const uint8_t shapes[16] = { 0x7E, 0x30, 0x6D, 0x79, 0x33, 0x5B, 0x5F, 0x70, 0x7F, 0x7B, 0x77, 0x1F, 0x0D, 0x3D, 0x4F, 0x47 };
    setRow(device, digit, shapes[value & 15] | (point ? 0x80 : 0));
  }
  void setChar(int device, int digit, char value, bool point) {
    uint8_t shape = 0;
    if (value >= '0' && value <= '9') { setDigit(device, digit, value - '0', point); return; }
    switch (value) {
      case 'a': case 'A': shape = 0x77; break;
      case 'b': case 'B': shape = 0x1F; break;
      case 'c': shape = 0x0D; break;
      case 'C': shape = 0x4E; break;
      case 'd': case 'D': shape = 0x3D; break;
      case 'e': case 'E': shape = 0x4F; break;
      case 'f': case 'F': shape = 0x47; break;
      case 'h': case 'H': shape = 0x37; break;
      case 'l': case 'L': shape = 0x0E; break;
      case 'n': case 'N': shape = 0x15; break;
      case 'o': case 'O': shape = 0x1D; break;
      case 'p': case 'P': shape = 0x67; break;
      case 'r': case 'R': shape = 0x05; break;
      case 't': case 'T': shape = 0x0F; break;
      case 'u': case 'U': shape = 0x3E; break;
      case '-': shape = 0x01; break;
      case '_': shape = 0x08; break;
      case '.': case ',': shape = 0x80; break;
    }
    setRow(device, digit, shape | (point ? 0x80 : 0));
  }
};
`,
  natives: {
    __ledDirect: (vm, [data, clock, select, bytes]: Values) => {
      const board = boardOf(vm);
      const payload = Uint8Array.from(bytes as string, (character) => character.charCodeAt(0));
      return board.sendDirect(board.pin(clock), board.pin(data), board.pin(select), null, payload, true, 1_000_000);
    },
  },
};

const SEV_SEG: SketchLibrary = {
  headers: ['SevSeg.h'],
  source: `
#define COMMON_CATHODE 0
#define COMMON_ANODE 1
#define N_TRANSISTORS 2
#define P_TRANSISTORS 3
#define NP_COMMON_CATHODE 1
#define NP_COMMON_ANODE 0

class SevSeg {
public:
  int __digits;
  uint8_t __digitPins[8];
  uint8_t __segmentPins[8];
  uint8_t __shape[8];
  bool __digitOn;
  bool __segmentOn;
  bool __segmentResistors;
  bool __zeros;
  int __segments;
  int __current;
  int __onTime;
  unsigned long __last;
  bool __lit;
  SevSeg() { __digits = 0; __segments = 8; __current = 0; __onTime = 2000; __last = 0; __lit = false; for (int i = 0; i < 8; i++) __shape[i] = 0; }
  void begin(int kind, int digits, const uint8_t* digitPins, const uint8_t* segmentPins, bool segmentResistors = false,
             bool updateWithDelays = false, bool leadingZeros = false, bool noDecimalPoint = false) {
    __digits = digits > 8 ? 8 : digits;
    __segments = noDecimalPoint ? 7 : 8;
    __segmentResistors = segmentResistors;
    __zeros = leadingZeros;
    __digitOn = kind == COMMON_ANODE || kind == N_TRANSISTORS;
    __segmentOn = kind == COMMON_CATHODE || kind == N_TRANSISTORS;
    for (int i = 0; i < __digits; i++) { __digitPins[i] = digitPins[i]; pinMode(digitPins[i], OUTPUT); digitalWrite(digitPins[i], !__digitOn); }
    for (int i = 0; i < __segments; i++) { __segmentPins[i] = segmentPins[i]; pinMode(segmentPins[i], OUTPUT); digitalWrite(segmentPins[i], !__segmentOn); }
  }
  void setBrightness(int level) { __onTime = map(constrain(level, -200, 200), -200, 200, 100, 4000); }
  void refreshDisplay() {
    if (__digits == 0 || micros() - __last < (unsigned long)__onTime) return;
    __last = micros();
    digitalWrite(__digitPins[__current], !__digitOn);
    __current = (__current + 1) % __digits;
    for (int i = 0; i < __segments; i++) digitalWrite(__segmentPins[i], ((__shape[__current] >> i) & 1) ? __segmentOn : !__segmentOn);
    digitalWrite(__digitPins[__current], __digitOn);
  }
  void setSegments(const uint8_t* shapes) { for (int i = 0; i < __digits; i++) __shape[i] = shapes[i]; }
  void blank() {
    for (int i = 0; i < __digits; i++) { __shape[i] = 0; digitalWrite(__digitPins[i], !__digitOn); }
  }
  uint8_t __letter(char value) {
    static const uint8_t digits[10] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F };
    static const uint8_t letters[26] = { 0x77, 0x7C, 0x39, 0x5E, 0x79, 0x71, 0x3D, 0x76, 0x30, 0x0E, 0x76, 0x38, 0x15, 0x54, 0x3F, 0x73, 0x67, 0x50, 0x6D, 0x78, 0x3E, 0x1C, 0x2A, 0x76, 0x6E, 0x5B };
    if (value >= '0' && value <= '9') return digits[value - '0'];
    if (value >= 'a' && value <= 'z') return letters[value - 'a'];
    if (value >= 'A' && value <= 'Z') return letters[value - 'A'];
    if (value == '-') return 0x40;
    if (value == '_') return 0x08;
    return 0;
  }
  void setChars(const char* message) {
    int at = 0;
    for (int i = 0; i < __digits; i++) {
      __shape[i] = 0;
      if (message[at] == 0) continue;
      if (message[at] == '.') { __shape[i] = 0x80; at++; continue; }
      __shape[i] = __letter(message[at++]);
      if (message[at] == '.') { __shape[i] |= 0x80; at++; }
    }
  }
  void setNumber(long number, int places = -1, bool hex = false) {
    bool negative = number < 0;
    unsigned long rest = negative ? -number : number;
    int base = hex ? 16 : 10;
    for (int i = __digits - 1; i >= 0; i--) {
      int index = __digits - 1 - i;
      if (rest > 0 || index == 0 || index <= places || __zeros) {
        int digit = rest % base;
        __shape[i] = __letter(digit < 10 ? '0' + digit : 'a' + digit - 10);
        rest /= base;
      } else if (negative) { __shape[i] = 0x40; negative = false; }
      else __shape[i] = 0;
      if (places >= 0 && index == places) __shape[i] |= 0x80;
    }
  }
  void setNumber(int number, int places = -1, bool hex = false) { setNumber((long)number, places, hex); }
  void setNumberF(float number, int places = -1, bool hex = false) {
    float scale = 1;
    for (int i = 0; i < places; i++) scale *= 10;
    setNumber((long)round(number * scale), places, hex);
  }
  void setNumber(float number, int places = -1, bool hex = false) { setNumberF(number, places, hex); }
};
`,
};

const KEYPAD: SketchLibrary = {
  headers: ['Keypad.h'],
  source: `
#define makeKeymap(x) ((char*)x)
#define OPEN 0
#define CLOSED 1
#define NO_KEY 0
#define LIST_MAX 10
enum KeyState { IDLE, PRESSED, HOLD, RELEASED };

class Key {
public:
  char kchar;
  int kcode;
  KeyState kstate;
  bool stateChanged;
  Key() { kchar = 0; kcode = -1; kstate = IDLE; stateChanged = false; }
};

class Keypad {
public:
  const char* __map;
  uint8_t __rows[8];
  uint8_t __columns[8];
  int __rowCount;
  int __columnCount;
  unsigned int __debounce;
  unsigned int __hold;
  unsigned long __scanned;
  unsigned long __held;
  bool __single;
  void (*__listener)(char);
  Key key[LIST_MAX];
  Keypad(char* keymap, const uint8_t* rows, const uint8_t* columns, int rowCount, int columnCount) {
    __map = keymap;
    __rowCount = rowCount;
    __columnCount = columnCount;
    for (int i = 0; i < rowCount && i < 8; i++) __rows[i] = rows[i];
    for (int i = 0; i < columnCount && i < 8; i++) __columns[i] = columns[i];
    __debounce = 10;
    __hold = 500;
    __scanned = 0;
    __held = 0;
    __single = false;
    __listener = NULL;
  }
  void begin(char* keymap) { __map = keymap; }
  char getKey() {
    __single = true;
    bool changed = getKeys();
    __single = false;
    return changed && key[0].stateChanged && key[0].kstate == PRESSED ? key[0].kchar : NO_KEY;
  }
  bool getKeys() {
    if (__scanned != 0 && millis() - __scanned <= __debounce) return false;
    __scanned = millis();
    unsigned long down[8];
    for (int r = 0; r < __rowCount; r++) { pinMode(__rows[r], INPUT_PULLUP); down[r] = 0; }
    for (int c = 0; c < __columnCount; c++) {
      pinMode(__columns[c], OUTPUT);
      digitalWrite(__columns[c], LOW);
      for (int r = 0; r < __rowCount; r++) if (digitalRead(__rows[r]) == LOW) down[r] |= 1UL << c;
      digitalWrite(__columns[c], HIGH);
      pinMode(__columns[c], INPUT);
    }
    bool moved = false;
    for (int i = 0; i < LIST_MAX; i++) {
      if (key[i].kstate == IDLE && key[i].kcode >= 0) { key[i].kchar = NO_KEY; key[i].kcode = -1; key[i].stateChanged = false; }
    }
    for (int r = 0; r < __rowCount; r++) {
      for (int c = 0; c < __columnCount; c++) {
        bool pressed = (down[r] >> c) & 1;
        int code = r * __columnCount + c;
        int slot = -1;
        for (int i = 0; i < LIST_MAX; i++) if (key[i].kcode == code) slot = i;
        if (slot < 0 && pressed) {
          for (int i = LIST_MAX - 1; i >= 0; i--) if (key[i].kcode < 0) slot = i;
          if (slot >= 0) { key[slot].kchar = __map[code]; key[slot].kcode = code; key[slot].kstate = IDLE; }
        }
        if (slot >= 0) __next(slot, pressed);
      }
    }
    for (int i = 0; i < LIST_MAX; i++) if (key[i].stateChanged) moved = true;
    return moved;
  }
  void __next(int i, bool pressed) {
    key[i].stateChanged = false;
    if (key[i].kstate == IDLE) { if (pressed) { __turn(i, PRESSED); __held = millis(); } }
    else if (key[i].kstate == PRESSED) { if (millis() - __held > __hold) __turn(i, HOLD); else if (!pressed) __turn(i, RELEASED); }
    else if (key[i].kstate == HOLD) { if (!pressed) __turn(i, RELEASED); }
    else __turn(i, IDLE);
  }
  void __turn(int i, KeyState state) {
    key[i].kstate = state;
    key[i].stateChanged = true;
    if (__listener != NULL && (i == 0 || !__single)) __listener(key[i].kchar);
  }
  bool isPressed(char wanted) {
    for (int i = 0; i < LIST_MAX; i++) if (key[i].kchar == wanted && key[i].kstate == PRESSED && key[i].stateChanged) return true;
    return false;
  }
  int findInList(char wanted) { for (int i = 0; i < LIST_MAX; i++) if (key[i].kchar == wanted) return i; return -1; }
  char waitForKey() {
    char got = NO_KEY;
    while (got == NO_KEY) { got = getKey(); if (got == NO_KEY) delay(1); }
    return got;
  }
  KeyState getState() { return key[0].kstate; }
  bool keyStateChanged() { return key[0].stateChanged; }
  int numKeys() { int n = 0; for (int i = 0; i < LIST_MAX; i++) if (key[i].kcode >= 0) n++; return n; }
  void setDebounceTime(unsigned int ms) { __debounce = ms < 1 ? 1 : ms; }
  void setHoldTime(unsigned int ms) { __hold = ms; }
  void addEventListener(void (*listener)(char)) { __listener = listener; }
};
`,
};

export const CHARACTER_LIBRARIES: SketchLibrary[] = [
  CHARACTER_LCD, LIQUID_CRYSTAL, LIQUID_CRYSTAL_I2C, TM1637, GROVE_TM1637, LED_CONTROL, SEV_SEG, KEYPAD,
];
