/** Veri yolu, bellek ve zamanlayıcı kitaplıkları: Wire, SPI, EEPROM, SoftwareSerial, TimerOne, MsTimer2, Ticker. */

import { boardOf } from '../board.ts';
import type { Repeater, SketchBoard } from '../board.ts';
import { deserialize, serialize } from '../core.ts';
import type { BoardProfile } from '../profiles.ts';
import { after, SketchFault } from '../runtime.ts';
import type { SketchLibrary, Values } from '../runtime.ts';
import type { SpiBus, WireBus } from '../wires.ts';

const US = 1_000_000;
/** ATmega'da bir EEPROM baytının yazılma süresi. */
const EEPROM_WRITE = 3_300_000_000;

/* ------------------------------------------------------------------ */
/* Wire                                                                 */
/* ------------------------------------------------------------------ */

const WIRE = `
handle __wire(int index);
void __wireBegin(handle bus, int sda, int scl);
void __wirePins(handle bus, int sda, int scl);
void __wireClock(handle bus, unsigned long hz);
int __wireWrite(handle bus, int address, const String& bytes, bool stop);
String __wireRead(handle bus, int address, int count, bool stop);
void __wireListen(handle bus, int address);
void __wireHandlers(handle bus, void (*receive)(int), void (*request)());
String __wireTake(handle bus);
void __wireReply(handle bus, const String& bytes);

class TwoWire : public Stream {
public:
  handle __bus;
  String __sent;
  String __got;
  unsigned int __at;
  int __address;
  bool __sending;
  TwoWire(int index) { __bus = __wire(index); __at = 0; __address = 0; __sending = false; }
  void begin() { __wireBegin(__bus, -1, -1); }
  void begin(int address) { __wireListen(__bus, address); }
  void begin(int sda, int scl, unsigned long hz = 0) { __wireBegin(__bus, sda, scl); setClock(hz); }
  void end() {}
  void setSDA(int pin) { __wirePins(__bus, pin, -1); }
  void setSCL(int pin) { __wirePins(__bus, -1, pin); }
  void setPins(int sda, int scl) { __wirePins(__bus, sda, scl); }
  void setClock(unsigned long hz) { __wireClock(__bus, hz); }
  void beginTransmission(int address) { __address = address; __sent = ""; __sending = true; }
  size_t write(uint8_t value) { return __put(String((char)value)); }
  size_t __put(const String& bytes) {
    if (__sending) __sent += bytes;
    else __wireReply(__bus, bytes);
    return bytes.length();
  }
  uint8_t endTransmission(bool stop = true) { __sending = false; return __wireWrite(__bus, __address, __sent, stop); }
  uint8_t requestFrom(int address, int count, bool stop = true) {
    __got = __wireRead(__bus, address, count, stop);
    __at = 0;
    return __got.length();
  }
  int available() {
    if (__at >= __got.length()) {
      __got = __wireTake(__bus);
      __at = 0;
    }
    return __got.length() - __at;
  }
  int read() { return available() > 0 ? (uint8_t)__got[__at++] : -1; }
  int peek() { return available() > 0 ? (uint8_t)__got[__at] : -1; }
  void onReceive(void (*handler)(int)) { __wireHandlers(__bus, handler, NULL); }
  void onRequest(void (*handler)()) { __wireHandlers(__bus, NULL, handler); }
};
`;

const wireOf = (values: Values): WireBus => values[0] as WireBus;

function wire(profile: BoardProfile): SketchLibrary {
  const count = Math.max(1, profile.i2c.length);
  const names = Array.from({ length: count }, (_, index) => `TwoWire Wire${index === 0 ? '' : index}(${index});`);
  return {
    headers: ['Wire.h'],
    source: `${WIRE}\n${names.join('\n')}\n`,
    natives: {
      __wire: (vm, [index]) => boardOf(vm).wires[index] ?? boardOf(vm).wires[0],
      __wireBegin: (_vm, values) => wireOf(values).begin(values[1], values[2]),
      __wirePins: (_vm, values) => wireOf(values).setPins(values[1], values[2]),
      __wireClock: (_vm, values) => wireOf(values).setClock(values[1]),
      __wireWrite: (_vm, values) => wireOf(values).write(values[1], values[2], values[3] !== 0),
      __wireRead: (_vm, values) => wireOf(values).read(values[1], values[2], values[3] !== 0),
      __wireListen: (_vm, values) => wireOf(values).listen(values[1]),
      __wireHandlers: (_vm, values) => wireOf(values).handlers(values[1], values[2]),
      __wireTake: (_vm, values) => wireOf(values).take(),
      __wireReply: (_vm, values) => wireOf(values).reply(values[1]),
    },
  };
}

/* ------------------------------------------------------------------ */
/* SPI                                                                  */
/* ------------------------------------------------------------------ */

const spiOf = (values: Values): SpiBus => values[0] as SpiBus;

const SPI: SketchLibrary = {
  headers: ['SPI.h'],
  source: `
#define SPI_MODE0 0
#define SPI_MODE1 1
#define SPI_MODE2 2
#define SPI_MODE3 3
#define SPI_CLOCK_DIV2 2
#define SPI_CLOCK_DIV4 4
#define SPI_CLOCK_DIV8 8
#define SPI_CLOCK_DIV16 16
#define SPI_CLOCK_DIV32 32
#define SPI_CLOCK_DIV64 64
#define SPI_CLOCK_DIV128 128
#define SPI_HAS_TRANSACTION 1

handle __spi();
void __spiPins(handle bus, int sck, int miso, int mosi, int ss);
void __spiBegin(handle bus);
void __spiEnd(handle bus);
void __spiConfigure(handle bus, unsigned long hz, bool msbFirst, int mode);
int __spiByte(handle bus, int value);
String __spiBytes(handle bus, const String& bytes);

class SPISettings {
public:
  unsigned long __hz;
  int __order;
  int __mode;
  SPISettings(unsigned long hz = 4000000, int order = MSBFIRST, int mode = SPI_MODE0) { __hz = hz; __order = order; __mode = mode; }
};

class SPIClass {
public:
  handle __bus;
  SPISettings __now;
  SPIClass() { __bus = __spi(); }
  void __apply() { __spiConfigure(__bus, __now.__hz, __now.__order == MSBFIRST, __now.__mode); }
  void begin(int sck = -1, int miso = -1, int mosi = -1, int ss = -1) { __spiPins(__bus, sck, miso, mosi, ss); __spiBegin(__bus); }
  void end() { __spiEnd(__bus); }
  void setSCK(int pin) { __spiPins(__bus, pin, -1, -1, -1); }
  void setTX(int pin) { __spiPins(__bus, -1, -1, pin, -1); }
  void setRX(int pin) { __spiPins(__bus, -1, pin, -1, -1); }
  void setMOSI(int pin) { setTX(pin); }
  void setMISO(int pin) { setRX(pin); }
  void beginTransaction(SPISettings settings) { __now = settings; __apply(); }
  void endTransaction() {}
  void setBitOrder(int order) { __now.__order = order; __apply(); }
  void setDataMode(int mode) { __now.__mode = mode; __apply(); }
  void setClockDivider(int divider) { __now.__hz = F_CPU / divider; __apply(); }
  void setFrequency(unsigned long hz) { __now.__hz = hz; __apply(); }
  uint8_t transfer(uint8_t value) { return __spiByte(__bus, value); }
  uint16_t transfer16(uint16_t value) {
    uint16_t high = __spiByte(__bus, value >> 8);
    return (high << 8) | __spiByte(__bus, value & 0xFF);
  }
  void transfer(uint8_t* buffer, size_t count) {
    for (size_t i = 0; i < count; i++) buffer[i] = __spiByte(__bus, buffer[i]);
  }
};

SPIClass SPI;
`,
  natives: {
    __spi: (vm) => boardOf(vm).spi,
    __spiPins: (_vm, values) => spiOf(values).setPins(values[4], values[3], values[2], values[1]),
    __spiBegin: (_vm, values) => spiOf(values).begin(),
    __spiEnd: (_vm, values) => spiOf(values).end(),
    __spiConfigure: (_vm, values) => spiOf(values).configure(values[1], values[2] !== 0, values[3]),
    __spiByte: (_vm, values) => after(spiOf(values).transfer(String.fromCharCode(values[1] & 0xff)), (made) => (made as string).charCodeAt(0)),
    __spiBytes: (_vm, values) => spiOf(values).transfer(values[1]),
  },
};

/* ------------------------------------------------------------------ */
/* EEPROM                                                               */
/* ------------------------------------------------------------------ */

function cell(board: SketchBoard, address: number): number {
  const { length } = board.eeprom;
  if (length === 0) throw new SketchFault('Bu denetleyicinin EEPROM belleği yok.');
  return ((address % length) + length) % length;
}

/** Değişen baytları yazar; AVR'de her bayt 3,3 ms sürer. */
function store(board: SketchBoard, address: number, bytes: readonly number[], always: boolean): unknown {
  return board.commit(() => {
    bytes.forEach((byte, index) => {
      const at = cell(board, address + index);
      if (!always && board.eeprom[at] === byte) return;
      board.eeprom[at] = byte;
      if (board.family.avr) board.vm.time += EEPROM_WRITE;
    });
    return 0;
  });
}

const EEPROM: SketchLibrary = {
  headers: ['EEPROM.h'],
  source: `
class EEPROMClass {
public:
  uint8_t read(int address);
  void write(int address, uint8_t value);
  void update(int address, uint8_t value);
  int length();
  void get(int address, any& value);
  void put(int address, any& value);
  uint8_t operator[](int address) { return read(address); }
  bool begin(int size = 512) { return true; }
  bool commit() { return true; }
  void end() {}
};

EEPROMClass EEPROM;
`,
  natives: {
    'EEPROMClass::read': (vm, [, address]) => boardOf(vm).eeprom[cell(boardOf(vm), address)],
    'EEPROMClass::write': (vm, [, address, value]) => store(boardOf(vm), address, [value & 0xff], true),
    'EEPROMClass::update': (vm, [, address, value]) => store(boardOf(vm), address, [value & 0xff], false),
    'EEPROMClass::length': (vm) => boardOf(vm).eeprom.length,
    'EEPROMClass::get': (vm, [, address, value], site) => {
      const board = boardOf(vm);
      const type = site.types[2] as (typeof site.types)[number];
      const { length } = serialize(vm, value, type);
      deserialize(vm, value, type, Array.from({ length }, (_, index) => board.eeprom[cell(board, address + index)] as number));
      return 0;
    },
    'EEPROMClass::put': (vm, [, address, value], site) =>
      store(boardOf(vm), address, serialize(vm, value, site.types[2] as (typeof site.types)[number]), false),
  },
};

const SOFTWARE_SERIAL: SketchLibrary = {
  headers: ['SoftwareSerial.h'],
  source: `
class SoftwareSerial : public HardwareSerial {
public:
  SoftwareSerial(int rx, int tx, bool inverted = false) : HardwareSerial(rx, tx) {}
  bool listen() { return true; }
  bool isListening() { return true; }
  bool overflow() { return false; }
};
`,
};

/* ------------------------------------------------------------------ */
/* Düzenli çağrılar                                                     */
/* ------------------------------------------------------------------ */

interface Ticking {
  repeater: Repeater | null;
}

function stopTicking(board: SketchBoard, ticking: Ticking): number {
  if (ticking.repeater !== null) board.holdInterrupts(-1);
  if (ticking.repeater !== null) ticking.repeater.active = false;
  ticking.repeater = null;
  return 0;
}

const TICKING: NonNullable<SketchLibrary['natives']> = {
  __ticking: () => ({ repeater: null }) satisfies Ticking,
  __tickingStart: (vm, [ticking, us, run, repeat]) => {
    const board = boardOf(vm);
    const own = ticking as Ticking;
    return board.commit(() => {
      stopTicking(board, own);
      const repeater: Repeater = { period: Math.max(1, us) * US, active: true };
      own.repeater = repeater;
      board.holdInterrupts(1);
      board.every(repeater, (at) => {
        if (repeat === 0) stopTicking(board, own);
        board.invoke(run, [], at);
      });
      return 0;
    });
  },
  __tickingStop: (vm, [ticking]) => boardOf(vm).commit(() => stopTicking(boardOf(vm), ticking as Ticking)),
  __tickingActive: (_vm, [ticking]) => ((ticking as Ticking).repeater === null ? 0 : 1),
  __pulses: (vm, [pin, period, high]) => boardOf(vm).wave(boardOf(vm).pin(pin), Math.round(period * US), Math.round(high * US)),
  __pulsesStop: (vm, [pin]) => boardOf(vm).stopWave(boardOf(vm).pin(pin)),
};

const TICKING_SOURCE = `
handle __ticking();
void __tickingStart(handle ticking, double us, void (*run)(), bool repeat);
void __tickingStop(handle ticking);
bool __tickingActive(handle ticking);
void __pulses(int pin, double period, double high);
void __pulsesStop(int pin);
`;

const TICKING_BASE: SketchLibrary = { headers: ['notreda_ticking.h'], source: TICKING_SOURCE, natives: TICKING };

const TIMER_ONE: SketchLibrary = {
  headers: ['TimerOne.h'],
  source: `
#include <notreda_ticking.h>
class TimerOne {
public:
  handle __own;
  unsigned long __us;
  void (*__run)();
  TimerOne() { __own = __ticking(); __us = 1000000; __run = NULL; }
  void initialize(unsigned long us = 1000000) { __us = us; }
  void setPeriod(unsigned long us) { __us = us; if (__run != NULL) start(); }
  void attachInterrupt(void (*run)(), unsigned long us = 0) { if (us > 0) __us = us; __run = run; start(); }
  void detachInterrupt() { __run = NULL; __tickingStop(__own); }
  void start() { if (__run != NULL) __tickingStart(__own, __us, __run, true); }
  void restart() { start(); }
  void resume() { start(); }
  void stop() { __tickingStop(__own); }
  void pwm(int pin, unsigned int duty, unsigned long us = 0) { if (us > 0) __us = us; __pulses(pin, __us, (double)__us * duty / 1024.0); }
  void setPwmDuty(int pin, unsigned int duty) { __pulses(pin, __us, (double)__us * duty / 1024.0); }
  void disablePwm(int pin) { __pulsesStop(pin); }
};

TimerOne Timer1;
`,
};

const MS_TIMER: SketchLibrary = {
  headers: ['MsTimer2.h'],
  source: `
#include <notreda_ticking.h>
namespace MsTimer2 {
  handle __own = __ticking();
  unsigned long __ms = 1000;
  void (*__run)() = NULL;
  void set(unsigned long ms, void (*run)()) { __ms = ms; __run = run; }
  void start() { __tickingStart(__own, __ms * 1000.0, __run, true); }
  void stop() { __tickingStop(__own); }
}
`,
};

const TICKER: SketchLibrary = {
  headers: ['Ticker.h'],
  source: `
#include <notreda_ticking.h>
class Ticker {
public:
  handle __own;
  Ticker() { __own = __ticking(); }
  void attach(double seconds, void (*run)()) { __tickingStart(__own, seconds * 1e6, run, true); }
  void attach_ms(unsigned long ms, void (*run)()) { __tickingStart(__own, ms * 1000.0, run, true); }
  void once(double seconds, void (*run)()) { __tickingStart(__own, seconds * 1e6, run, false); }
  void once_ms(unsigned long ms, void (*run)()) { __tickingStart(__own, ms * 1000.0, run, false); }
  void detach() { __tickingStop(__own); }
  bool active() { return __tickingActive(__own); }
};
`,
};

export function busLibraries(profile: BoardProfile): SketchLibrary[] {
  return [wire(profile), SPI, EEPROM, SOFTWARE_SERIAL, TICKING_BASE, TIMER_ONE, MS_TIMER, TICKER];
}
