/**
 * Arduino çekirdeği: kart profilinden C++ önsözünü ve yerli işlevleri üretir.
 *
 * Bacak adları, seri kapılar ve kesme numaraları karttan karta değişir; geri kalan her şey ortaktır.
 * Yeni bir çekirdek işlevi eklemek için `PRELUDE` içine bildirimini, `NATIVES` içine karşılığını yazın.
 */

import { boardOf, INPUT, INPUT_PULLUP, OUTPUT, until } from './board.ts';
import type { BoardPin, SketchBoard } from './board.ts';
import type { SketchTarget } from './compile.ts';
import { printable } from './core.ts';
import { librariesFor } from './libraries/index.ts';
import type { BoardProfile } from './profiles.ts';
import { after, co, Pending, SketchFault } from './runtime.ts';
import type { Native, SketchLibrary, Values, Wait } from './runtime.ts';
import type { SerialLine } from './serial.ts';
import type { Machine } from './vm.ts';

const US = 1_000_000;
const MS = 1_000_000_000;

/* ------------------------------------------------------------------ */
/* Önsöz                                                                */
/* ------------------------------------------------------------------ */

const PRINTED = ['unsigned char', 'int', 'unsigned int', 'long', 'unsigned long', 'long long', 'unsigned long long'];

const PRELUDE = `
#define SERIAL_8N1 0x06
#define DEFAULT 0
#define EXTERNAL -1
#define AR_DEFAULT 0
#define AR_EXTERNAL -1
#define NOT_AN_INTERRUPT -1

void pinMode(int pin, int mode);
void digitalWrite(int pin, int value);
int digitalRead(int pin);
void digitalToggle(int pin) { digitalWrite(pin, !digitalRead(pin)); }
int analogRead(int pin);
void analogWrite(int pin, int value);
void analogReference(int choice);
void analogReadResolution(int bits);
void analogWriteResolution(int bits);
void analogWriteRange(unsigned long range);
void analogWriteFreq(unsigned long hz);
void analogWriteFrequency(unsigned long hz);
void analogWriteFrequency(int pin, unsigned long hz);
unsigned long millis();
unsigned long micros();
void delay(unsigned long ms);
void __restart();
void delayMicroseconds(unsigned int us);
void _delay_ms(double ms);
void _delay_us(double us);
void yield();
unsigned long pulseIn(int pin, int level, unsigned long timeout = 1000000UL);
unsigned long pulseInLong(int pin, int level, unsigned long timeout = 1000000UL);
void tone(int pin, unsigned int hz, unsigned long ms = 0);
void noTone(int pin);
int digitalPinToInterrupt(int pin);
void attachInterrupt(int number, void (*handler)(), int mode);
void detachInterrupt(int number);
void interrupts();
void noInterrupts();
void sei();
void cli();
String __text(any value, int format);

void shiftOut(int data, int clock, int order, int value) {
  for (int i = 0; i < 8; i++) {
    digitalWrite(data, order == LSBFIRST ? (value >> i) & 1 : (value >> (7 - i)) & 1);
    digitalWrite(clock, HIGH);
    digitalWrite(clock, LOW);
  }
}

uint8_t shiftIn(int data, int clock, int order) {
  uint8_t value = 0;
  for (int i = 0; i < 8; i++) {
    digitalWrite(clock, HIGH);
    if (digitalRead(data)) value |= order == LSBFIRST ? 1 << i : 0x80 >> i;
    digitalWrite(clock, LOW);
  }
  return value;
}

class IPAddress {
public:
  uint8_t __part[4];
  IPAddress() { for (int i = 0; i < 4; i++) __part[i] = 0; }
  IPAddress(int a, int b, int c, int d) { __part[0] = a; __part[1] = b; __part[2] = c; __part[3] = d; }
  uint8_t operator[](int index) { return __part[index]; }
  String toString() const { return String(__part[0]) + "." + String(__part[1]) + "." + String(__part[2]) + "." + String(__part[3]); }
  void __parse(const String& text) {
    int part = 0;
    int value = 0;
    for (unsigned int i = 0; i <= text.length(); i++) {
      char c = i < text.length() ? text[i] : '.';
      if (c == '.') { if (part < 4) __part[part++] = value; value = 0; }
      else value = value * 10 + c - '0';
    }
  }
};

class Print {
public:
  virtual size_t write(uint8_t value) { return 0; }
  virtual size_t __put(const String& text) {
    for (unsigned int i = 0; i < text.length(); i++) write((uint8_t)text[i]);
    return text.length();
  }
  size_t write(int value) { return write((uint8_t)value); }
  size_t write(const char* text) { return __put(String(text)); }
  size_t write(const uint8_t* data, size_t count) {
    for (size_t i = 0; i < count; i++) write((uint8_t)data[i]);
    return count;
  }
  size_t write(const char* data, size_t count) {
    for (size_t i = 0; i < count; i++) write((uint8_t)data[i]);
    return count;
  }
  size_t print(const String& text) { return __put(text); }
  size_t print(const char* text) { return __put(String(text)); }
  size_t print(char value) { return __put(String(value)); }
  size_t print(double value, int digits = 2) { return __put(__text(value, digits)); }
  size_t print(const IPAddress& address) { return __put(address.toString()); }
  size_t println(const IPAddress& address) { return __put(address.toString() + "\\r\\n"); }
  size_t println() { return __put("\\r\\n"); }
  size_t println(const String& text) { return __put(text + "\\r\\n"); }
  size_t println(const char* text) { return __put(String(text) + "\\r\\n"); }
  size_t println(char value) { return __put(String(value) + "\\r\\n"); }
  size_t println(double value, int digits = 2) { return __put(__text(value, digits) + "\\r\\n"); }
${PRINTED.map((type) => `  size_t print(${type} value, int base = DEC) { return __put(__text(value, base)); }
  size_t println(${type} value, int base = DEC) { return __put(__text(value, base) + "\\r\\n"); }`).join('\n')}
  virtual void flush() {}
  virtual int availableForWrite() { return 0; }
};

class Stream : public Print {
public:
  unsigned long __timeout;
  Stream() { __timeout = 1000; }
  virtual int available() { return 0; }
  virtual int read() { return -1; }
  virtual int peek() { return -1; }
  void setTimeout(unsigned long ms) { __timeout = ms; }
  unsigned long getTimeout() { return __timeout; }
  int __timedRead() {
    unsigned long start = millis();
    do {
      if (available() > 0) return read();
    } while (millis() - start < __timeout);
    return -1;
  }
  int __timedPeek() {
    unsigned long start = millis();
    do {
      if (available() > 0) return peek();
    } while (millis() - start < __timeout);
    return -1;
  }
  int __nextNumber(bool fraction) {
    while (true) {
      int c = __timedPeek();
      if (c < 0 || c == '-' || (c >= '0' && c <= '9') || (fraction && c == '.')) return c;
      read();
    }
  }
  long parseInt() {
    int c = __nextNumber(false);
    if (c < 0) return 0;
    bool negative = false;
    long value = 0;
    do {
      if (c == '-') negative = true;
      else value = value * 10 + c - '0';
      read();
      c = __timedPeek();
    } while (c >= '0' && c <= '9');
    return negative ? -value : value;
  }
  float parseFloat() {
    int c = __nextNumber(true);
    if (c < 0) return 0;
    bool negative = false;
    bool fraction = false;
    float value = 0;
    float scale = 1;
    do {
      if (c == '-') negative = true;
      else if (c == '.') fraction = true;
      else if (fraction) {
        scale *= 0.1;
        value += scale * (c - '0');
      } else value = value * 10 + c - '0';
      read();
      c = __timedPeek();
    } while ((c >= '0' && c <= '9') || (c == '.' && !fraction));
    return negative ? -value : value;
  }
  String readString() {
    String text;
    int c = __timedRead();
    while (c >= 0) {
      text += (char)c;
      c = __timedRead();
    }
    return text;
  }
  String readStringUntil(char end) {
    String text;
    int c = __timedRead();
    while (c >= 0 && (char)c != end) {
      text += (char)c;
      c = __timedRead();
    }
    return text;
  }
  size_t readBytes(char* buffer, size_t count) {
    size_t n = 0;
    while (n < count) {
      int c = __timedRead();
      if (c < 0) break;
      buffer[n++] = (char)c;
    }
    return n;
  }
  size_t readBytes(uint8_t* buffer, size_t count) {
    size_t n = 0;
    while (n < count) {
      int c = __timedRead();
      if (c < 0) break;
      buffer[n++] = (uint8_t)c;
    }
    return n;
  }
  size_t readBytesUntil(char end, char* buffer, size_t count) {
    size_t n = 0;
    while (n < count) {
      int c = __timedRead();
      if (c < 0 || (char)c == end) break;
      buffer[n++] = (char)c;
    }
    return n;
  }
  bool find(const char* target) {
    size_t matched = 0;
    size_t wanted = strlen(target);
    while (matched < wanted) {
      int c = __timedRead();
      if (c < 0) return false;
      if ((char)c == target[matched]) matched++;
      else matched = (char)c == target[0] ? 1 : 0;
    }
    return true;
  }
};

handle __serial(int index);
handle __softSerial(int rx, int tx);
void __serialBegin(handle line, unsigned long baud, int config, int rx, int tx);
void __serialEnd(handle line);
int __serialAvailable(handle line);
int __serialRead(handle line);
int __serialPeek(handle line);
void __serialFlush(handle line);
int __serialFree(handle line);
int __serialPut(handle line, const String& text);

class HardwareSerial : public Stream {
public:
  handle __line;
  HardwareSerial(int index) { __line = __serial(index); }
  HardwareSerial(int rx, int tx) { __line = __softSerial(rx, tx); }
  void begin(unsigned long baud, int config = SERIAL_8N1, int rx = -1, int tx = -1) { __serialBegin(__line, baud, config, rx, tx); }
  void end() { __serialEnd(__line); }
  int available() { return __serialAvailable(__line); }
  int read() { return __serialRead(__line); }
  int peek() { return __serialPeek(__line); }
  void flush() { __serialFlush(__line); }
  int availableForWrite() { return __serialFree(__line); }
  size_t write(uint8_t value) { return __put(String((char)value)); }
  size_t __put(const String& text) { return __serialPut(__line, text); }
  operator bool() { return true; }
};
`;

/** Yalnızca ESP32 çekirdeğinde bulunan işlevler. */
const ESP32_PRELUDE = `
enum { ADC_0db, ADC_2_5db, ADC_6db, ADC_11db };
double ledcSetup(int channel, double hz, int bits);
void ledcAttachPin(int pin, int channel);
void ledcDetachPin(int pin);
bool ledcAttach(int pin, unsigned long hz, int bits);
bool ledcAttachChannel(int pin, unsigned long hz, int bits, int channel);
void ledcDetach(int pin);
void ledcWrite(int channel, unsigned long duty);
unsigned long ledcRead(int channel);
double ledcReadFreq(int channel);
double ledcWriteTone(int channel, double hz);
void dacWrite(int pin, int value);
unsigned long analogReadMilliVolts(int pin);
void analogSetAttenuation(int attenuation);
void analogSetPinAttenuation(int pin, int attenuation) { analogSetAttenuation(attenuation); }
int64_t esp_timer_get_time() { return micros(); }
void vTaskDelay(unsigned long ms) { delay(ms); }
#define portTICK_PERIOD_MS 1
#define pdMS_TO_TICKS(ms) (ms)
class EspClass {
public:
  uint32_t getCpuFreqMHz() { return F_CPU / 1000000; }
  uint32_t getFreeHeap() { return 280000; }
  uint32_t getHeapSize() { return 320000; }
  uint32_t getFlashChipSize() { return 4194304; }
  uint32_t getChipRevision() { return 3; }
  uint64_t getEfuseMac() { return 0x0000A1C2D3E4F5ULL; }
  uint32_t getCycleCount() { return micros() * (F_CPU / 1000000); }
  const char* getChipModel() { return "ESP32-D0WDQ6"; }
  void restart() { __restart(); }
};
EspClass ESP;
`;

const ESP8266_PRELUDE = `
class EspClass {
public:
  uint8_t getCpuFreqMHz() { return F_CPU / 1000000; }
  uint32_t getFreeHeap() { return 45000; }
  uint32_t getChipId() { return 0x00D3E4F5; }
  uint32_t getFlashChipSize() { return 4194304; }
  void restart() { __restart(); }
  void wdtFeed() {}
};
EspClass ESP;
`;

/** Pico C/C++ SDK'sının temel bacak işlevleri. */
const PICO_PRELUDE = `
#define GPIO_IN 0
#define GPIO_OUT 1
void gpio_init(int pin) { pinMode(pin, INPUT); }
void gpio_set_dir(int pin, bool out) { pinMode(pin, out ? OUTPUT : INPUT); }
void gpio_put(int pin, bool value) { digitalWrite(pin, value); }
bool gpio_get(int pin) { return digitalRead(pin); }
void gpio_pull_up(int pin) { pinMode(pin, INPUT_PULLUP); }
void gpio_pull_down(int pin) { pinMode(pin, INPUT_PULLDOWN); }
void sleep_ms(uint32_t ms) { delay(ms); }
void sleep_us(uint64_t us) { delayMicroseconds(us); }
void stdio_init_all() {}
class RP2040 {
public:
  int f_cpu() { return F_CPU; }
  int getFreeHeap() { return 190000; }
  int getTotalHeap() { return 200000; }
  uint32_t getCycleCount() { return micros() * (F_CPU / 1000000); }
  void reboot() { __restart(); }
  void restart() { __restart(); }
};
RP2040 rp2040;
`;

/** Kartın adlandırılmış bacakları ve seri kapıları. */
function namesOf(profile: BoardProfile): string {
  const names: Record<string, number> = {};
  if (profile.led >= 0) names.LED_BUILTIN = profile.led;
  if (profile.spi !== null) [names.SS, names.MOSI, names.MISO, names.SCK] = profile.spi as [number, number, number, number];
  const bus = profile.i2c[0];
  if (bus !== undefined) [names.SDA, names.SCL] = bus as [number, number];
  Object.assign(names, profile.names);
  names.NUM_DIGITAL_PINS = Math.max(...profile.pins.map((pin) => pin.number)) + 1;
  names.NUM_ANALOG_INPUTS = profile.analog.length;
  const lines = [`enum { ${Object.entries(names).map(([name, value]) => `${name} = ${value}`).join(', ')} };`];
  for (const [name, volts] of Object.entries(profile.family.references ?? {})) lines.push(`#define ${name} ${Math.round(volts * 1000)}`);
  return lines.join('\n');
}

function preludeOf(profile: BoardProfile): string {
  const { defines } = profile.family;
  const extra = defines.ESP32 !== undefined ? ESP32_PRELUDE : defines.ESP8266 !== undefined ? ESP8266_PRELUDE : defines.ARDUINO_ARCH_RP2040 !== undefined ? PICO_PRELUDE : '';
  const ports = profile.uarts.map((uart, index) => `HardwareSerial ${uart.name}(${index});`);
  return [namesOf(profile), PRELUDE, extra, ...ports].join('\n');
}

/* ------------------------------------------------------------------ */
/* Yerli işlevler                                                       */
/* ------------------------------------------------------------------ */

const sleep = (vm: Machine, ps: number): unknown => {
  if (ps <= 100 * US) {
    vm.time += Math.max(0, ps);
    return 0;
  }
  return new Pending(until(vm.time + ps), () => 0);
};

/** pulseIn: darbenin başlamasını ve bitmesini bekler. */
function* measurePulse(board: SketchBoard, number: number, level: number, span: number): Generator<Wait, number, boolean> {
  const { vm } = board;
  const pin = board.pin(number);
  const deadline = vm.time + span;
  const idle = level === 0 ? 1 : 0;
  yield { until: vm.time };
  if (!pin.connected) {
    yield { until: deadline };
    return 0;
  }
  if (!(yield { until: deadline, pin: number, level: idle })) return 0;
  if (!(yield { until: deadline, pin: number, level: 1 - idle })) return 0;
  const start = vm.time;
  if (!(yield { until: deadline, pin: number, level: idle })) return 0;
  return Math.max(1, Math.round((vm.time - start) / US));
}

const pulse: Native = (vm, [pin, level, timeout]) => co(measurePulse(boardOf(vm), pin, level, timeout * US));

/** ESP32 LEDC kanalları (eski ve yeni arayüz). */
interface Ledc {
  readonly channels: Map<number, { hz: number; bits: number; pins: Set<number>; duty: number }>;
  readonly pins: Map<number, number>;
}

function ledcOf(board: SketchBoard): Ledc {
  let ledc = board.extras.get('ledc') as Ledc | undefined;
  if (ledc === undefined) {
    ledc = { channels: new Map(), pins: new Map() };
    board.extras.set('ledc', ledc);
  }
  return ledc;
}

function ledcChannel(board: SketchBoard, channel: number) {
  const { channels } = ledcOf(board);
  let entry = channels.get(channel);
  if (entry === undefined) {
    entry = { hz: 5000, bits: 8, pins: new Set(), duty: 0 };
    channels.set(channel, entry);
  }
  return entry;
}

/** ledcWrite'ın ilk değeri yeni arayüzde bacak, eskisinde kanaldır; bağlı bacaklara bakılarak ayrılır. */
function ledcTarget(board: SketchBoard, number: number) {
  const { channels, pins } = ledcOf(board);
  const own = channels.get(1000 + number);
  if (own !== undefined) return own;
  const direct = channels.get(number);
  if (direct !== undefined) return direct;
  const channel = pins.get(number);
  const entry = channel === undefined ? undefined : channels.get(channel);
  if (entry === undefined) throw new SketchFault(`ledcWrite: ${number} numaralı kanal ya da bacak ledcAttach ile hazırlanmamış.`);
  return entry;
}

function ledcApply(board: SketchBoard, entry: { hz: number; bits: number; pins: Set<number>; duty: number }): unknown {
  let result: unknown = 0;
  for (const pin of entry.pins) result = after(result, () => board.analogWrite(pin, entry.duty, entry.bits, entry.hz));
  return result;
}

const attachLedc = (vm: Machine, pin: number, hz: number, bits: number, channel: number): unknown => {
  const board = boardOf(vm);
  return board.commit(() => {
    const entry = ledcChannel(board, channel);
    entry.hz = hz;
    entry.bits = bits;
    entry.pins.add(pin);
    ledcOf(board).pins.set(pin, channel);
    return after(board.pinMode(pin, OUTPUT), () => 1);
  });
};

/** Dikdörtgen dalga: AVR'de aynı anda tek bir bacakta ton çalınır. */
const tone: Native = (vm, [number, hz, ms]) => {
  const board = boardOf(vm);
  const pin = board.pin(number);
  if (hz <= 0) return board.stopWave(pin);
  return board.commit(() => {
    const playing = board.extras.get('tone') as BoardPin | undefined;
    if (board.family.avr && playing !== undefined && playing !== pin && playing.wave !== null) return 0;
    board.extras.set('tone', pin);
    const period = Math.round(1e12 / hz);
    return board.wave(pin, period, Math.round(period / 2), ms > 0 ? vm.time + ms * MS : Number.POSITIVE_INFINITY);
  });
};

/* Kapı yazmaçları: PINx, DDRx, PORTx. */
const REGISTER_KINDS = ['PIN', 'DDR', 'PORT'];
const STATUS_REGISTER = 1000;

function readPort(board: SketchBoard, id: number): unknown {
  const pins = board.port(Math.floor(id / 3));
  const kind = id % 3;
  const bits = (value: (pin: BoardPin) => boolean): number =>
    pins.reduce((sum, pin, bit) => (pin !== null && value(pin) ? sum | (1 << bit) : sum), 0);
  if (kind === 1) return bits((pin) => pin.mode === OUTPUT);
  if (kind === 2) return bits((pin) => pin.latch);
  return board.observe(pins.filter((pin) => pin !== null), () => bits((pin) => board.level(pin.number) === 1));
}

function writePort(board: SketchBoard, id: number, value: number): unknown {
  const kind = id % 3;
  let result: unknown = 0;
  board.port(Math.floor(id / 3)).forEach((pin, bit) => {
    if (pin === null) return;
    const on = ((value >> bit) & 1) === 1;
    result = after(result, () => {
      if (kind === 0) return on ? board.put(pin, !pin.latch) : 0;
      if (kind === 2) return board.put(pin, on);
      if (on === (pin.mode === OUTPUT)) return 0;
      return board.drive(pin, on ? OUTPUT : pin.latch ? INPUT_PULLUP : INPUT, pin.latch);
    });
  });
  return after(result, () => 0);
}

const line = (values: Values): SerialLine => values[0] as SerialLine;

const NATIVES: Readonly<Record<string, Native>> = {
  pinMode: (vm, [pin, mode]) => boardOf(vm).pinMode(pin, mode),
  digitalWrite: (vm, [pin, value]) => boardOf(vm).digitalWrite(pin, value),
  digitalRead: (vm, [pin]) => boardOf(vm).digitalRead(pin),
  analogRead: (vm, [pin]) => boardOf(vm).analogRead(pin),
  analogWrite: (vm, [pin, value]) => boardOf(vm).analogWrite(pin, value),
  analogReference: (vm, [choice]) => boardOf(vm).setReference(choice),
  analogReadResolution: (vm, [bits]) => boardOf(vm).setReadBits(bits),
  analogWriteResolution: (vm, [bits]) => boardOf(vm).setPwm({ bits }),
  analogWriteRange: (vm, [range]) => boardOf(vm).setPwm({ bits: Math.log2(range + 1) }),
  analogWriteFreq: (vm, [hz]) => boardOf(vm).setPwm({ hz }),
  analogWriteFrequency: (vm, [first, hz]) => boardOf(vm).setPwm(hz === undefined ? { hz: first } : { pin: first, hz }),
  millis: (vm) => Math.floor((vm.time - vm.epoch) / MS) % 4294967296,
  micros: (vm) => {
    const us = Math.floor((vm.time - vm.epoch) / US);
    return (boardOf(vm).family.avr ? us - (us % 4) : us) % 4294967296;
  },
  delay: (vm, [ms]) => new Pending(until(vm.time + ms * MS), () => 0),
  delayMicroseconds: (vm, [us]) => sleep(vm, us * US),
  _delay_ms: (vm, [ms]) => sleep(vm, ms * MS),
  _delay_us: (vm, [us]) => sleep(vm, us * US),
  yield: () => 0,
  pulseIn: pulse,
  pulseInLong: pulse,
  tone,
  noTone: (vm, [pin]) => boardOf(vm).stopWave(boardOf(vm).pin(pin)),
  digitalPinToInterrupt: (vm, [pin]) => {
    const { interrupts } = boardOf(vm).profile;
    return interrupts.length === 0 ? pin : interrupts.indexOf(pin);
  },
  attachInterrupt: (vm, [number, handler, mode]) => {
    const board = boardOf(vm);
    return board.listen(board.interruptPin(number), mode, (at) => {
      board.invoke(handler, [], at);
    });
  },
  detachInterrupt: (vm, [number]) => boardOf(vm).listen(boardOf(vm).interruptPin(number), 0, null),
  interrupts: (vm) => boardOf(vm).mask(false),
  noInterrupts: (vm) => boardOf(vm).mask(true),
  sei: (vm) => boardOf(vm).mask(false),
  cli: (vm) => boardOf(vm).mask(true),
  __text: (vm, [value, format], site) => printable(vm, value, site.types[0], format),

  serialEventPending: (vm) => ((boardOf(vm).lines[0]?.available() ?? 0) > 0 ? 1 : 0),
  endOfLoop: () => 0,
  readRegister: (vm, [id]) => (id === STATUS_REGISTER ? (vm.masked ? 0 : 0x80) : readPort(boardOf(vm), id)),
  writeRegister: (vm, [value, id]) => (id === STATUS_REGISTER ? boardOf(vm).mask((value & 0x80) === 0) : writePort(boardOf(vm), id, value)),

  __serial: (vm, [index]) => {
    const port = boardOf(vm).lines[index];
    if (port === undefined) throw new SketchFault(`Bu kartta ${index} numaralı seri kapı yok.`);
    return port;
  },
  __softSerial: (vm, [rx, tx]) => boardOf(vm).softSerial(rx, tx),
  __serialBegin: (_vm, values) => {
    const [, baud, config, rx, tx] = values;
    if (config !== 6) throw new SketchFault('Seri kapı yalnızca SERIAL_8N1 biçiminde açılabilir.');
    return line(values).begin(baud, rx, tx);
  },
  __serialEnd: (_vm, values) => line(values).end(),
  __serialAvailable: (_vm, values) => line(values).available(),
  __serialRead: (_vm, values) => line(values).read(),
  __serialPeek: (_vm, values) => line(values).peek(),
  __serialFlush: (_vm, values) => line(values).flush(),
  __serialFree: (_vm, values) => line(values).free(),
  __serialPut: (_vm, values) => after(line(values).put(values[1]), () => (values[1] as string).length),

  ledcSetup: (vm, [channel, hz, bits]) => boardOf(vm).commit(() => {
    const entry = ledcChannel(boardOf(vm), channel);
    entry.hz = hz;
    entry.bits = bits;
    return hz;
  }),
  ledcAttachPin: (vm, [pin, channel]) => {
    const entry = ledcChannel(boardOf(vm), channel);
    return after(attachLedc(vm, pin, entry.hz, entry.bits, channel), () => ledcApply(boardOf(vm), entry));
  },
  ledcAttach: (vm, [pin, hz, bits]) => attachLedc(vm, pin, hz, bits, 1000 + pin),
  ledcAttachChannel: (vm, [pin, hz, bits, channel]) => attachLedc(vm, pin, hz, bits, channel),
  ledcDetachPin: (vm, [pin]) => detachLedc(vm, pin),
  ledcDetach: (vm, [pin]) => detachLedc(vm, pin),
  ledcWrite: (vm, [channel, duty]) => boardOf(vm).commit(() => {
    const entry = ledcTarget(boardOf(vm), channel);
    entry.duty = duty;
    return ledcApply(boardOf(vm), entry);
  }),
  ledcRead: (vm, [channel]) => ledcTarget(boardOf(vm), channel).duty,
  ledcReadFreq: (vm, [channel]) => ledcTarget(boardOf(vm), channel).hz,
  // Kart kendini sıfırlar: program o an durur, kısa bir süre sonra baştan başlar.
  __restart: (vm) => {
    const board = boardOf(vm);
    board.later(vm.time + 5e9, () => board.reset());
    return new Pending({ until: Number.POSITIVE_INFINITY }, () => 0);
  },
  ledcWriteTone: (vm, [channel, hz]) => boardOf(vm).commit(() => {
    const entry = ledcTarget(boardOf(vm), channel);
    if (hz > 0) entry.hz = hz;
    entry.duty = hz > 0 ? 2 ** (entry.bits - 1) : 0;
    return after(ledcApply(boardOf(vm), entry), () => hz);
  }),
  dacWrite: (vm, [pin, value]) => {
    if (!boardOf(vm).profile.dac.includes(pin)) throw new SketchFault(`dacWrite: ${pin} numaralı bacakta analog çıkış yok (${boardOf(vm).profile.dac.join(', ') || 'bu kartta hiç yok'}).`);
    return boardOf(vm).analogWrite(pin, value, 8);
  },
  analogReadMilliVolts: (vm, [number]) => {
    const board = boardOf(vm);
    return after(board.analogRead(number), () => Math.max(0, Math.round(1000 * (board.volts(board.analogPin(number)) || 0))));
  },
  analogSetAttenuation: (vm, [choice]) => boardOf(vm).setReference([1100, 1500, 2200, 0][choice] ?? 0),
};

function detachLedc(vm: Machine, pin: number): unknown {
  const board = boardOf(vm);
  return board.commit(() => {
    const ledc = ledcOf(board);
    for (const entry of ledc.channels.values()) entry.pins.delete(pin);
    ledc.pins.delete(pin);
    return board.pinMode(pin, INPUT);
  });
}

/* ------------------------------------------------------------------ */
/* Hedef                                                                */
/* ------------------------------------------------------------------ */

/** Benzetimde olmayan çevre birimi yazmaçları için yol gösteren açıklamalar. */
const REGISTER_HINTS: readonly (readonly [RegExp, string])[] = [
  [/^(TCCR|OCR|ICR|TCNT|TIMSK|TIFR|GTCCR|ASSR)/, 'Zamanlayıcı yazmaçları yerine analogWrite, tone ya da TimerOne / MsTimer2 kitaplığını kullanın.'],
  [/^(ADMUX|ADCSR|ADC[LHW]?$|DIDR|ADSC$|ADEN$|REFS\d)/, 'ADC yazmaçları yerine analogRead ve analogReference kullanın.'],
  [/^(UBRR|UCSR|UDR)/, 'USART yazmaçları yerine Serial kullanın.'],
  [/^(SPCR|SPSR|SPDR)/, 'SPI yazmaçları yerine SPI kitaplığını kullanın.'],
  [/^TW(BR|CR|SR|DR|AR)/, 'TWI yazmaçları yerine Wire kitaplığını kullanın.'],
  [/^(EICR|EIMSK|PCICR|PCMSK)/, 'Kesme yazmaçları yerine attachInterrupt kullanın.'],
  [/^(WDT|MCUSR|SMCR)/, 'Bekçi köpeği ve uyku kipleri benzetimde yok.'],
];

/** Sınıf ve nesne adı → eklenmesi gereken başlık. */
function headerIndex(libraries: readonly SketchLibrary[]): ReadonlyMap<string, string> {
  const index = new Map<string, string>();
  for (const library of libraries) {
    const header = library.headers[0] as string;
    for (const match of library.source.matchAll(/^class (\w+)|^(\w+) (\w+)(?:\([^)]*\))?;$/gm)) {
      const name = match[1] ?? match[3];
      if (name !== undefined && !index.has(name)) index.set(name, header);
    }
  }
  return index;
}

const targets = new Map<string, SketchTarget>();

/** Kart için derleme hedefi (kart başına bir kez kurulur). */
export function sketchTarget(profile: BoardProfile): SketchTarget {
  const known = targets.get(profile.id);
  if (known !== undefined) return known;
  const { family } = profile;
  const letters = Object.keys(profile.ports);
  const libraries = librariesFor(profile);
  const headers = headerIndex(libraries);
  const target: SketchTarget = {
    id: profile.id,
    arch: family.arch,
    defines: { ...family.defines, F_CPU: `${family.clock}UL`, ARDUINO: '10819' },
    prelude: preludeOf(profile),
    natives: NATIVES,
    libraries,
    register(name) {
      if (!family.avr) return -1;
      if (name === 'SREG') return STATUS_REGISTER;
      const match = /^(PIN|DDR|PORT)([A-L])$/.exec(name);
      if (match === null) return -1;
      const port = letters.indexOf(match[2] as string);
      return port < 0 ? -1 : port * 3 + REGISTER_KINDS.indexOf(match[1] as string);
    },
    hint(name) {
      const header = headers.get(name);
      if (header !== undefined) return `Kodun başına #include <${header}> ekleyin.`;
      const pin = /^D(\d+)$/.exec(name);
      if (pin !== null) return `Bu kartta bacaklar yalnızca numarayla yazılır: ${pin[1]}.`;
      if (/^A\d+$/.test(name)) return profile.analog.length === 0 ? 'Bu denetleyicinin analog girişi yok.' : `Bu kartın analog girişleri A0–A${profile.analog.length - 1}.`;
      if (name === 'LED_BUILTIN') return 'Bu denetleyicide yerleşik LED yok; LED bağladığınız bacağın numarasını yazın.';
      if (/^Serial\d*$/.test(name)) {
        return profile.uarts.length === 0
          ? 'Bu denetleyicinin seri kapısı yok; SoftwareSerial kullanılabilir.'
          : `Bu karttaki seri kapılar: ${profile.uarts.map((uart) => uart.name).join(', ')}.`;
      }
      return REGISTER_HINTS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
    },
  };
  targets.set(profile.id, target);
  return target;
}
