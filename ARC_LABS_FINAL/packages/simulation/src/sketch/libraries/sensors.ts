/**
 * Zamanlamaya duyarlı algılayıcı ve giriş kitaplıkları: DHT, DHTesp, OneWire, DallasTemperature, HX711,
 * NewPing, Ultrasonic, IRremote, Encoder, Bounce2, ezButton.
 *
 * Tek telli hatların mikrosaniyelik zamanlaması burada üretilir: her basamak "devrenin o ana gelmesini
 * bekle, hattı sür ya da oku" biçimindedir. Karşıdaki parça gerçek bacağı üzerinden yanıt verir; hatta
 * parça yoksa ya da çekme direnci unutulmuşsa okuma gerçekte olduğu gibi başarısız olur.
 */

import { INPUT, INPUT_PULLUP, OUTPUT, boardOf, until } from '../board.ts';
import type { BoardPin, SketchBoard } from '../board.ts';
import { co } from '../runtime.ts';
import type { SketchLibrary, Wait } from '../runtime.ts';

const US = 1_000_000;

type Work<T> = Generator<Wait, T, boolean>;

function assign(board: SketchBoard, pin: BoardPin, mode: number, latch: boolean): void {
  board.commit(() => {
    board.assign(pin, mode, latch);
    return 0;
  });
}

/** Zamanı ilerletir ve devrenin o ana gelmesini bekler. */
function* elapse(board: SketchBoard, us: number): Work<void> {
  board.vm.time += Math.round(us * US);
  yield until(board.vm.time);
}

/* ------------------------------------------------------------------ */
/* DHT                                                                  */
/* ------------------------------------------------------------------ */

/** Başlat işaretini verip 40 biti okur: 5 baytlık dizge, yanıt yoksa boş dizge. */
export function* dhtFrame(board: SketchBoard, number: number, startUs: number): Work<string> {
  const { vm } = board;
  const pin = board.pin(number);
  yield until(vm.time);
  if (!pin.connected) return '';
  assign(board, pin, OUTPUT, false);
  yield* elapse(board, startUs);
  assign(board, pin, INPUT_PULLUP, false);
  yield* elapse(board, 5);
  const within = (us: number, level: number): Wait => ({ until: vm.time + us * US, pin: number, level });
  // Algılayıcının yanıtı: 80 µs düşük, 80 µs yüksek; ardından ilk bitin düşük bölümü.
  if (!(yield within(200, 0))) return '';
  if (!(yield within(200, 1))) return '';
  if (!(yield within(200, 0))) return '';
  const bytes = [0, 0, 0, 0, 0];
  for (let bit = 0; bit < 40; bit++) {
    if (!(yield within(120, 1))) return '';
    const start = vm.time;
    if (!(yield within(150, 0))) return '';
    const index = bit >> 3;
    bytes[index] = (((bytes[index] as number) << 1) | (vm.time - start > 48 * US ? 1 : 0)) & 0xff;
  }
  return String.fromCharCode(...bytes);
}

const DHT: SketchLibrary = {
  headers: ['DHT.h'],
  source: `
#define DHT11 11
#define DHT12 12
#define DHT21 21
#define DHT22 22
#define AM2301 21
#define AM2302 22

String __dhtFrame(int pin, int startMicros);

class DHT {
public:
  int __pin;
  int __type;
  String __bytes;
  bool __good;
  bool __tried;
  unsigned long __last;
  DHT(int pin, int type, int count = 6) { __pin = pin; __type = type; __good = false; __tried = false; __last = 0; }
  void begin(int usec = 55) { pinMode(__pin, INPUT_PULLUP); __tried = false; }
  bool read(bool force = false) {
    unsigned long now = millis();
    if (!force && __tried && now - __last < 2000) return __good;
    __tried = true;
    __last = now;
    __bytes = __dhtFrame(__pin, __type == DHT11 || __type == DHT12 ? 20000 : 1100);
    __good = false;
    if (__bytes.length() != 5) return false;
    uint8_t sum = (uint8_t)__bytes[0] + (uint8_t)__bytes[1] + (uint8_t)__bytes[2] + (uint8_t)__bytes[3];
    __good = sum == (uint8_t)__bytes[4];
    return __good;
  }
  float convertCtoF(float c) { return c * 1.8 + 32; }
  float convertFtoC(float f) { return (f - 32) * 0.55555; }
  float readTemperature(bool fahrenheit = false, bool force = false) {
    if (!read(force)) return NAN;
    float value;
    uint8_t high = (uint8_t)__bytes[2];
    uint8_t low = (uint8_t)__bytes[3];
    if (__type == DHT11) {
      value = high;
      if (low & 0x80) value = -1 - value;
      value += (low & 0x0F) * 0.1;
    } else if (__type == DHT12) {
      value = high + (low & 0x0F) * 0.1;
      if (low & 0x80) value = -value;
    } else {
      value = ((((int)(high & 0x7F)) << 8) | low) * 0.1;
      if (high & 0x80) value = -value;
    }
    return fahrenheit ? convertCtoF(value) : value;
  }
  float readHumidity(bool force = false) {
    if (!read(force)) return NAN;
    uint8_t high = (uint8_t)__bytes[0];
    uint8_t low = (uint8_t)__bytes[1];
    if (__type == DHT11 || __type == DHT12) return high + low * 0.1;
    return (((int)high << 8) | low) * 0.1;
  }
  float computeHeatIndex(bool fahrenheit = true) { return computeHeatIndex(readTemperature(fahrenheit), readHumidity(), fahrenheit); }
  float computeHeatIndex(float temperature, float humidity, bool fahrenheit = true) {
    float t = fahrenheit ? temperature : convertCtoF(temperature);
    float index = 0.5 * (t + 61.0 + ((t - 68.0) * 1.2) + (humidity * 0.094));
    if (index > 79) {
      index = -42.379 + 2.04901523 * t + 10.14333127 * humidity - 0.22475541 * t * humidity - 0.00683783 * t * t
        - 0.05481717 * humidity * humidity + 0.00122874 * t * t * humidity + 0.00085282 * t * humidity * humidity
        - 0.00000199 * t * t * humidity * humidity;
      if (humidity < 13 && t >= 80.0 && t <= 112.0) index -= ((13.0 - humidity) * 0.25) * sqrt((17.0 - abs(t - 95.0)) * 0.05882);
      else if (humidity > 85.0 && t >= 80.0 && t <= 87.0) index += ((humidity - 85.0) * 0.1) * ((87.0 - t) * 0.2);
    }
    return fahrenheit ? index : convertFtoC(index);
  }
};
`,
  natives: {
    __dhtFrame: (vm, [pin, startUs]) => co(dhtFrame(boardOf(vm), pin, startUs)),
  },
};

const DHT_ESP: SketchLibrary = {
  headers: ['DHTesp.h'],
  source: `
String __dhtFrame(int pin, int startMicros);

struct TempAndHumidity { float temperature; float humidity; };

class DHTesp {
public:
  enum DHT_MODEL_t { AUTO_DETECT, DHT11, DHT22, AM2302, RHT03 };
  enum DHT_ERROR_t { ERROR_NONE, ERROR_TIMEOUT, ERROR_CHECKSUM };
  int __pin;
  int __model;
  int __error;
  unsigned long __last;
  float __temperature;
  float __humidity;
  DHTesp() { __pin = -1; __model = DHT22; __error = ERROR_NONE; __last = 0; __temperature = NAN; __humidity = NAN; }
  void setup(int pin, int model = AUTO_DETECT) { __pin = pin; __model = model; __last = 0; pinMode(pin, INPUT_PULLUP); }
  void __read() {
    unsigned long now = millis();
    if (__last != 0 && now - __last < 1000) return;
    __last = now == 0 ? 1 : now;
    String bytes = __dhtFrame(__pin, 18000);
    __temperature = NAN;
    __humidity = NAN;
    __error = ERROR_TIMEOUT;
    if (bytes.length() != 5) return;
    __error = ERROR_CHECKSUM;
    uint8_t sum = (uint8_t)bytes[0] + (uint8_t)bytes[1] + (uint8_t)bytes[2] + (uint8_t)bytes[3];
    if (sum != (uint8_t)bytes[4]) return;
    __error = ERROR_NONE;
    bool simple = __model == DHT11 || (__model == AUTO_DETECT && (uint8_t)bytes[0] > 3);
    if (simple) {
      __humidity = (uint8_t)bytes[0] + (uint8_t)bytes[1] * 0.1;
      __temperature = (uint8_t)bytes[2] + ((uint8_t)bytes[3] & 0x0F) * 0.1;
    } else {
      __humidity = (((int)(uint8_t)bytes[0] << 8) | (uint8_t)bytes[1]) * 0.1;
      __temperature = (((int)((uint8_t)bytes[2] & 0x7F) << 8) | (uint8_t)bytes[3]) * 0.1;
      if ((uint8_t)bytes[2] & 0x80) __temperature = -__temperature;
    }
  }
  float getTemperature() { __read(); return __temperature; }
  float getHumidity() { __read(); return __humidity; }
  TempAndHumidity getTempAndHumidity() { __read(); TempAndHumidity result; result.temperature = __temperature; result.humidity = __humidity; return result; }
  int getStatus() { return __error; }
  const char* getStatusString() { return __error == ERROR_NONE ? "OK" : __error == ERROR_TIMEOUT ? "TIMEOUT" : "CHECKSUM"; }
  int getMinimumSamplingPeriod() { return __model == DHT11 ? 1000 : 2000; }
  static float toFahrenheit(float celsius) { return 1.8 * celsius + 32.0; }
};
`,
  natives: {
    __dhtFrame: (vm, [pin, startUs]) => co(dhtFrame(boardOf(vm), pin, startUs)),
  },
};

/* ------------------------------------------------------------------ */
/* 1-Wire                                                               */
/* ------------------------------------------------------------------ */

export function* oneWireReset(board: SketchBoard, number: number): Work<number> {
  const pin = board.pin(number);
  yield until(board.vm.time);
  if (!pin.connected) return 0;
  assign(board, pin, INPUT, false);
  yield* elapse(board, 2);
  // Çekme direnci yoksa hat yükselmez: aygıt aranmadan "yok" denir.
  if (board.level(number) === 0 && !(yield { until: board.vm.time + 250 * US, pin: number, level: 1 })) return 0;
  assign(board, pin, OUTPUT, false);
  yield* elapse(board, 480);
  assign(board, pin, INPUT, false);
  yield* elapse(board, 70);
  const present = board.level(number) === 0 ? 1 : 0;
  yield* elapse(board, 410);
  return present;
}

export function* oneWireWrite(board: SketchBoard, number: number, value: number, bits: number, power: boolean): Work<number> {
  const pin = board.pin(number);
  yield until(board.vm.time);
  for (let bit = 0; bit < bits; bit++) {
    const one = ((value >> bit) & 1) === 1;
    assign(board, pin, OUTPUT, false);
    yield* elapse(board, one ? 10 : 65);
    assign(board, pin, INPUT, false);
    yield* elapse(board, one ? 55 : 5);
  }
  if (power) assign(board, pin, OUTPUT, true);
  return 0;
}

export function* oneWireRead(board: SketchBoard, number: number, bits: number): Work<number> {
  const pin = board.pin(number);
  let value = 0;
  yield until(board.vm.time);
  for (let bit = 0; bit < bits; bit++) {
    assign(board, pin, OUTPUT, false);
    yield* elapse(board, 3);
    assign(board, pin, INPUT, false);
    yield* elapse(board, 10);
    if (board.level(number) === 1) value |= 1 << bit;
    yield* elapse(board, 53);
  }
  return value;
}

const ONE_WIRE: SketchLibrary = {
  headers: ['OneWire.h'],
  source: `
int __owReset(int pin);
void __owWrite(int pin, int value, int bits, bool power);
int __owRead(int pin, int bits);

class OneWire {
public:
  int __pin;
  uint8_t __rom[8];
  int __lastDiscrepancy;
  int __lastFamily;
  bool __lastDevice;
  OneWire() { __pin = -1; reset_search(); }
  OneWire(int pin) { begin(pin); }
  void begin(int pin) { __pin = pin; pinMode(pin, INPUT); reset_search(); }
  uint8_t reset() { return __owReset(__pin); }
  void write(uint8_t value, uint8_t power = 0) { __owWrite(__pin, value, 8, power != 0); }
  void write_bytes(const uint8_t* bytes, uint16_t count, bool power = false) { for (uint16_t i = 0; i < count; i++) write(bytes[i], power); }
  uint8_t read() { return __owRead(__pin, 8); }
  void read_bytes(uint8_t* bytes, uint16_t count) { for (uint16_t i = 0; i < count; i++) bytes[i] = read(); }
  void write_bit(uint8_t value) { __owWrite(__pin, value & 1, 1, false); }
  uint8_t read_bit() { return __owRead(__pin, 1); }
  void select(const uint8_t* rom) { write(0x55); for (int i = 0; i < 8; i++) write(rom[i]); }
  void skip() { write(0xCC); }
  void depower() { pinMode(__pin, INPUT); }
  void reset_search() { __lastDiscrepancy = 0; __lastDevice = false; __lastFamily = 0; for (int i = 0; i < 8; i++) __rom[i] = 0; }
  void target_search(uint8_t family) { reset_search(); __rom[0] = family; __lastDiscrepancy = 64; }
  bool search(uint8_t* address, bool normal = true) {
    if (__lastDevice || !reset()) { reset_search(); return false; }
    write(normal ? 0xF0 : 0xEC);
    int lastZero = 0;
    for (int number = 1; number <= 64; number++) {
      int index = (number - 1) >> 3;
      uint8_t mask = 1 << ((number - 1) & 7);
      int pair = __owRead(__pin, 2);
      if (pair == 3) { reset_search(); return false; }
      uint8_t direction;
      if (pair == 1) direction = 1;
      else if (pair == 2) direction = 0;
      else {
        if (number < __lastDiscrepancy) direction = (__rom[index] & mask) != 0;
        else direction = number == __lastDiscrepancy;
        if (direction == 0) lastZero = number;
      }
      if (direction) __rom[index] |= mask; else __rom[index] &= ~mask;
      write_bit(direction);
    }
    __lastDiscrepancy = lastZero;
    if (lastZero == 0) __lastDevice = true;
    for (int i = 0; i < 8; i++) address[i] = __rom[i];
    return true;
  }
  static uint8_t crc8(const uint8_t* bytes, uint8_t count) {
    uint8_t crc = 0;
    for (uint8_t i = 0; i < count; i++) {
      uint8_t value = bytes[i];
      for (int bit = 0; bit < 8; bit++) {
        uint8_t mix = (crc ^ value) & 1;
        crc >>= 1;
        if (mix) crc ^= 0x8C;
        value >>= 1;
      }
    }
    return crc;
  }
};
`,
  natives: {
    __owReset: (vm, [pin]) => co(oneWireReset(boardOf(vm), pin)),
    __owWrite: (vm, [pin, value, bits, power]) => co(oneWireWrite(boardOf(vm), pin, value, bits, power !== 0)),
    __owRead: (vm, [pin, bits]) => co(oneWireRead(boardOf(vm), pin, bits)),
  },
};

const DALLAS: SketchLibrary = {
  headers: ['DallasTemperature.h'],
  source: `
#include <OneWire.h>
#define DEVICE_DISCONNECTED_C -127
#define DEVICE_DISCONNECTED_F -196.6
#define DEVICE_DISCONNECTED_RAW -7040
#define DS18S20MODEL 0x10
#define DS18B20MODEL 0x28
#define DS1822MODEL 0x22
typedef uint8_t DeviceAddress[8];

class DallasTemperature {
public:
  OneWire* __bus;
  uint8_t __roms[64];
  int __count;
  int __bits;
  bool __wait;
  unsigned long __asked;
  DallasTemperature() { __bus = NULL; __count = 0; __bits = 12; __wait = true; __asked = 0; }
  DallasTemperature(OneWire* bus) { __bus = bus; __count = 0; __bits = 12; __wait = true; __asked = 0; }
  void setOneWire(OneWire* bus) { __bus = bus; }
  void begin() {
    __count = 0;
    __bits = 9;
    uint8_t address[8];
    __bus->reset_search();
    while (__count < 8 && __bus->search(address)) {
      if (!validAddress(address) || !validFamily(address)) continue;
      for (int i = 0; i < 8; i++) __roms[__count * 8 + i] = address[i];
      __count++;
      int bits = getResolution(address);
      if (bits > __bits) __bits = bits;
    }
    if (__count == 0) __bits = 12;
  }
  int getDeviceCount() { return __count; }
  int getDS18Count() { return __count; }
  bool validAddress(const uint8_t* address) { return OneWire::crc8(address, 7) == address[7]; }
  bool validFamily(const uint8_t* address) { return address[0] == 0x10 || address[0] == 0x28 || address[0] == 0x22 || address[0] == 0x3B; }
  bool getAddress(uint8_t* address, int index) {
    if (index < 0 || index >= __count) return false;
    for (int i = 0; i < 8; i++) address[i] = __roms[index * 8 + i];
    return true;
  }
  bool __scratchPad(const uint8_t* address, uint8_t* pad) {
    if (!__bus->reset()) return false;
    __bus->select(address);
    __bus->write(0xBE);
    for (int i = 0; i < 9; i++) pad[i] = __bus->read();
    __bus->reset();
    return OneWire::crc8(pad, 8) == pad[8];
  }
  bool readScratchPad(const uint8_t* address, uint8_t* pad) { return __scratchPad(address, pad); }
  bool isConnected(const uint8_t* address) { uint8_t pad[9]; return __scratchPad(address, pad); }
  int getResolution() { return __bits; }
  int getResolution(const uint8_t* address) {
    if (address[0] == 0x10) return 12;
    uint8_t pad[9];
    if (!__scratchPad(address, pad)) return 0;
    return 9 + ((pad[4] >> 5) & 3);
  }
  void setResolution(int bits) {
    __bits = constrain(bits, 9, 12);
    for (int i = 0; i < __count; i++) setResolution(&__roms[i * 8], __bits, true);
  }
  bool setResolution(const uint8_t* address, int bits, bool skipGlobal = false) {
    bits = constrain(bits, 9, 12);
    uint8_t pad[9];
    if (!__scratchPad(address, pad)) return false;
    __bus->reset();
    __bus->select(address);
    __bus->write(0x4E);
    __bus->write(pad[2]);
    __bus->write(pad[3]);
    __bus->write(((bits - 9) << 5) | 0x1F);
    __bus->reset();
    if (!skipGlobal && bits > __bits) __bits = bits;
    return true;
  }
  void setWaitForConversion(bool wait) { __wait = wait; }
  bool getWaitForConversion() { return __wait; }
  void setCheckForConversion(bool check) {}
  int millisToWaitForConversion(int bits) { return bits == 9 ? 94 : bits == 10 ? 188 : bits == 11 ? 375 : 750; }
  bool isConversionComplete() { return __bus->read_bit() == 1; }
  void requestTemperatures() {
    __bus->reset();
    __bus->skip();
    __bus->write(0x44);
    __asked = millis();
    if (__wait) while (!isConversionComplete() && millis() - __asked < millisToWaitForConversion(__bits)) delay(1);
  }
  bool requestTemperaturesByAddress(const uint8_t* address) {
    if (!__bus->reset()) return false;
    __bus->select(address);
    __bus->write(0x44);
    __asked = millis();
    if (__wait) while (!isConversionComplete() && millis() - __asked < millisToWaitForConversion(__bits)) delay(1);
    return true;
  }
  bool requestTemperaturesByIndex(int index) { uint8_t address[8]; return getAddress(address, index) && requestTemperaturesByAddress(address); }
  int32_t getTemp(const uint8_t* address) {
    uint8_t pad[9];
    if (!__scratchPad(address, pad)) return DEVICE_DISCONNECTED_RAW;
    int16_t raw = (int16_t)(((uint16_t)pad[1] << 8) | pad[0]);
    if (address[0] == 0x10) return ((int32_t)raw & 0xFFFE) * 64 - 32 + ((int32_t)(pad[7] - pad[6]) * 128) / pad[7];
    return (int32_t)raw * 8;
  }
  float getTempC(const uint8_t* address) {
    int32_t raw = getTemp(address);
    return raw <= DEVICE_DISCONNECTED_RAW ? DEVICE_DISCONNECTED_C : raw * 0.0078125;
  }
  float getTempF(const uint8_t* address) { float c = getTempC(address); return c == DEVICE_DISCONNECTED_C ? DEVICE_DISCONNECTED_F : toFahrenheit(c); }
  float getTempCByIndex(int index) { uint8_t address[8]; return getAddress(address, index) ? getTempC(address) : DEVICE_DISCONNECTED_C; }
  float getTempFByIndex(int index) { uint8_t address[8]; return getAddress(address, index) ? getTempF(address) : DEVICE_DISCONNECTED_F; }
  bool isParasitePowerMode() { return false; }
  bool readPowerSupply(const uint8_t* address = NULL) { return false; }
  static float toFahrenheit(float celsius) { return celsius * 1.8 + 32.0; }
  static float toCelsius(float fahrenheit) { return (fahrenheit - 32.0) * 0.555555556; }
  static float rawToCelsius(int32_t raw) { return raw <= DEVICE_DISCONNECTED_RAW ? DEVICE_DISCONNECTED_C : raw * 0.0078125; }
};
`,
};

/* ------------------------------------------------------------------ */
/* HX711 ve ultrasonik                                                  */
/* ------------------------------------------------------------------ */

const HX711: SketchLibrary = {
  headers: ['HX711.h'],
  source: `
class HX711 {
public:
  int __dout;
  int __sck;
  int __gain;
  long __offset;
  float __scale;
  HX711() { __dout = -1; __sck = -1; __gain = 1; __offset = 0; __scale = 1; }
  void begin(int dout, int sck, int gain = 128) {
    __dout = dout;
    __sck = sck;
    pinMode(sck, OUTPUT);
    pinMode(dout, INPUT_PULLUP);
    set_gain(gain);
  }
  bool is_ready() { return digitalRead(__dout) == LOW; }
  void wait_ready(unsigned long ms = 0) { while (!is_ready()) delay(ms); }
  bool wait_ready_retry(int retries = 3, unsigned long ms = 0) {
    for (int i = 0; i < retries; i++) { if (is_ready()) return true; delay(ms); }
    return false;
  }
  bool wait_ready_timeout(unsigned long timeout = 1000, unsigned long ms = 0) {
    unsigned long start = millis();
    while (millis() - start < timeout) { if (is_ready()) return true; delay(ms); }
    return false;
  }
  void set_gain(int gain = 128) { __gain = gain == 64 ? 3 : gain == 32 ? 2 : 1; }
  long read() {
    wait_ready();
    unsigned long value = 0;
    for (int i = 0; i < 24; i++) {
      digitalWrite(__sck, HIGH);
      delayMicroseconds(1);
      value = (value << 1) | digitalRead(__dout);
      digitalWrite(__sck, LOW);
      delayMicroseconds(1);
    }
    for (int i = 0; i < __gain; i++) {
      digitalWrite(__sck, HIGH);
      delayMicroseconds(1);
      digitalWrite(__sck, LOW);
      delayMicroseconds(1);
    }
    if (value & 0x800000UL) value |= 0xFF000000UL;
    return (long)value;
  }
  long read_average(int times = 10) {
    long sum = 0;
    for (int i = 0; i < times; i++) sum += read();
    return sum / times;
  }
  double get_value(int times = 1) { return read_average(times) - __offset; }
  float get_units(int times = 1) { return get_value(times) / __scale; }
  void tare(int times = 10) { __offset = read_average(times); }
  void set_scale(float scale = 1.0) { __scale = scale; }
  float get_scale() { return __scale; }
  void set_offset(long offset = 0) { __offset = offset; }
  long get_offset() { return __offset; }
  void power_down() { digitalWrite(__sck, LOW); digitalWrite(__sck, HIGH); delayMicroseconds(70); }
  void power_up() { digitalWrite(__sck, LOW); }
};
`,
};

const NEW_PING: SketchLibrary = {
  headers: ['NewPing.h'],
  source: `
#define NO_ECHO 0
#define MAX_SENSOR_DISTANCE 500
#define US_ROUNDTRIP_CM 57
#define US_ROUNDTRIP_IN 146

class NewPing {
public:
  int __trigger;
  int __echo;
  unsigned int __limit;
  NewPing(int trigger, int echo, unsigned int maximum = MAX_SENSOR_DISTANCE) {
    __trigger = trigger;
    __echo = echo;
    __limit = maximum;
    pinMode(echo, INPUT);
    pinMode(trigger, OUTPUT);
  }
  unsigned int ping(unsigned int maximum = 0) {
    if (maximum > 0) __limit = maximum;
    pinMode(__trigger, OUTPUT);
    digitalWrite(__trigger, LOW);
    delayMicroseconds(4);
    digitalWrite(__trigger, HIGH);
    delayMicroseconds(10);
    digitalWrite(__trigger, LOW);
    if (__trigger == __echo) pinMode(__trigger, INPUT);
    unsigned long span = (unsigned long)(__limit + 1) * US_ROUNDTRIP_CM;
    unsigned long time = pulseIn(__echo, HIGH, span + 5800);
    return time > span ? NO_ECHO : time;
  }
  unsigned long ping_cm(unsigned int maximum = 0) { return convert_cm(ping(maximum)); }
  unsigned long ping_in(unsigned int maximum = 0) { return convert_in(ping(maximum)); }
  unsigned long ping_median(int times = 5, unsigned int maximum = 0) {
    unsigned int values[15];
    int count = 0;
    if (times > 15) times = 15;
    for (int i = 0; i < times; i++) {
      unsigned long start = micros();
      unsigned int value = ping(maximum);
      if (value != NO_ECHO) {
        int at = count;
        while (at > 0 && values[at - 1] < value) { values[at] = values[at - 1]; at--; }
        values[at] = value;
        count++;
      }
      if (i < times - 1) while (micros() - start < 29000) {}
    }
    return count == 0 ? NO_ECHO : values[count >> 1];
  }
  static unsigned int convert_cm(unsigned int time) { return time == 0 ? 0 : max((time + US_ROUNDTRIP_CM / 2) / US_ROUNDTRIP_CM, 1); }
  static unsigned int convert_in(unsigned int time) { return time == 0 ? 0 : max((time + US_ROUNDTRIP_IN / 2) / US_ROUNDTRIP_IN, 1); }
};
`,
};

const ULTRASONIC: SketchLibrary = {
  headers: ['Ultrasonic.h', 'HCSR04.h'],
  source: `
#define CM 28
#define INC 71

class Ultrasonic {
public:
  int __trigger;
  int __echo;
  unsigned long __timeout;
  Ultrasonic(int trigger, int echo, unsigned long timeout = 20000UL) {
    __trigger = trigger;
    __echo = echo;
    __timeout = timeout;
    pinMode(trigger, OUTPUT);
    pinMode(echo, INPUT);
  }
  unsigned int timing() {
    digitalWrite(__trigger, LOW);
    delayMicroseconds(2);
    digitalWrite(__trigger, HIGH);
    delayMicroseconds(10);
    digitalWrite(__trigger, LOW);
    return pulseIn(__echo, HIGH, __timeout);
  }
  unsigned int read(int unit = CM) { return timing() / unit / 2; }
  unsigned int distanceRead(int unit = CM) { return read(unit); }
  void setTimeout(unsigned long timeout) { __timeout = timeout; }
};

class UltraSonicDistanceSensor {
public:
  Ultrasonic __own;
  UltraSonicDistanceSensor(int trigger, int echo) : __own(trigger, echo, 40000UL) {}
  float measureDistanceCm() { unsigned int us = __own.timing(); return us == 0 ? -1.0 : us / 58.2; }
};
`,
};

/* ------------------------------------------------------------------ */
/* Kızılötesi                                                           */
/* ------------------------------------------------------------------ */

/** Alıcı bacağındaki işaret/boşluk sürelerini biriktirir. */
interface Infrared {
  durations: number[];
  since: number;
  held: boolean;
}

/** Çerçeve, hat bu süre sessiz kalınca tamamlanır (µs). */
const FRAME_GAP = 5000;

const near = (value: number, target: number): boolean => Math.abs(value - target) <= 0.25 * target + 60;

/** NEC çerçevesi: [yineleme mi, 4 bayt]; tanınmıyorsa null. */
function decodeNec(durations: readonly number[]): { repeat: boolean; bytes: number[] } | null {
  const [mark = 0, space = 0] = durations;
  if (!near(mark, 9000)) return null;
  if (near(space, 2250) && durations.length === 3) return { repeat: true, bytes: [0, 0, 0, 0] };
  if (!near(space, 4500) || durations.length < 66) return null;
  const bytes = [0, 0, 0, 0];
  for (let bit = 0; bit < 32; bit++) {
    if (!near(durations[2 + 2 * bit] as number, 562)) return null;
    if ((durations[3 + 2 * bit] ?? 0) > 1100) bytes[bit >> 3] = (bytes[bit >> 3] as number) | (1 << (bit & 7));
  }
  return { repeat: false, bytes };
}

const IR_REMOTE: SketchLibrary = {
  headers: ['IRremote.h', 'IRremote.hpp', 'IRrecv.h', 'IRutils.h', 'IRsend.h'],
  source: `
#include <notreda_ticking.h>
#define ENABLE_LED_FEEDBACK true
#define DISABLE_LED_FEEDBACK false
#define USE_DEFAULT_FEEDBACK_LED_PIN 0
#define IRDATA_FLAGS_EMPTY 0x00
#define IRDATA_FLAGS_IS_REPEAT 0x01
#define REPEAT 0xFFFFFFFF

enum decode_type_t { UNKNOWN = 0, PULSE_WIDTH, PULSE_DISTANCE, APPLE, DENON, JVC, LG, LG2, NEC, NEC2, ONKYO, PANASONIC, KASEIKYO, RC5, RC6, SAMSUNG, SONY };

handle __irOpen(int pin);
String __irTake(handle receiver);
void __irResume(handle receiver);

struct IRData {
  decode_type_t protocol;
  uint16_t address;
  uint16_t command;
  uint16_t numberOfBits;
  uint8_t flags;
  uint32_t decodedRawData;
};

struct decode_results {
  decode_type_t decode_type;
  uint32_t value;
  uint16_t address;
  uint16_t command;
  int bits;
  bool repeat;
};

const char* getProtocolString(decode_type_t protocol) { return protocol == NEC ? "NEC" : "UNKNOWN"; }

class IRrecv {
public:
  handle __own;
  int __pin;
  bool __open;
  IRData decodedIRData;
  IRrecv(int pin = 2, int feedbackPin = 0) { __pin = pin; __open = false; }
  void begin(int pin, bool feedback = false, int feedbackPin = 0) { __pin = pin; start(); }
  void setReceivePin(int pin) { __pin = pin; }
  void enableIRIn() { start(); }
  void start() { pinMode(__pin, INPUT); __own = __irOpen(__pin); __open = true; }
  void stop() { __open = false; }
  void end() { stop(); }
  void disableIRIn() { stop(); }
  void blink13(bool on) {}
  bool available() { return decode(); }
  bool isIdle() { return true; }
  bool decode() {
    if (!__open) return false;
    String frame = __irTake(__own);
    if (frame.length() == 0) return false;
    uint8_t first = (uint8_t)frame[1];
    uint8_t second = (uint8_t)frame[2];
    uint8_t third = (uint8_t)frame[3];
    uint8_t fourth = (uint8_t)frame[4];
    if (frame[0] == 'R') { decodedIRData.flags = IRDATA_FLAGS_IS_REPEAT; decodedIRData.decodedRawData = 0; return true; }
    if (frame[0] != 'N') {
      decodedIRData.protocol = UNKNOWN;
      decodedIRData.flags = 0;
      decodedIRData.address = 0;
      decodedIRData.command = 0;
      decodedIRData.numberOfBits = 0;
      decodedIRData.decodedRawData = 0;
      return true;
    }
    decodedIRData.protocol = (uint8_t)(third ^ fourth) == 0xFF ? NEC : ONKYO;
    decodedIRData.flags = 0;
    decodedIRData.numberOfBits = 32;
    decodedIRData.address = (uint8_t)(first ^ second) == 0xFF ? first : ((uint16_t)second << 8) | first;
    decodedIRData.command = decodedIRData.protocol == NEC ? third : ((uint16_t)fourth << 8) | third;
    decodedIRData.decodedRawData = ((uint32_t)fourth << 24) | ((uint32_t)third << 16) | ((uint32_t)second << 8) | first;
    return true;
  }
  bool decode(decode_results* results) {
    if (!decode()) return false;
    results->decode_type = decodedIRData.protocol;
    results->address = decodedIRData.address;
    results->command = decodedIRData.command;
    results->bits = decodedIRData.numberOfBits;
    results->repeat = decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
    // Eski sürümlerin değeri: bitler geliş sırasıyla, ilki en anlamlı.
    uint32_t value = 0;
    for (int bit = 0; bit < 32; bit++) value = (value << 1) | ((decodedIRData.decodedRawData >> bit) & 1);
    results->value = results->repeat ? REPEAT : value;
    return true;
  }
  void resume() { if (__open) __irResume(__own); }
  void printIRResultShort(Print* out) {
    out->print("Protocol=");
    out->print(getProtocolString(decodedIRData.protocol));
    out->print(" Address=0x");
    out->print(decodedIRData.address, HEX);
    out->print(" Command=0x");
    out->print(decodedIRData.command, HEX);
    if (decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT) out->println(" Repeat");
    else {
      out->print(" Raw-Data=0x");
      out->print(decodedIRData.decodedRawData, HEX);
      out->println(" 32 bits LSB first");
    }
  }
};

IRrecv IrReceiver;

class IRsend {
public:
  int __pin;
  IRsend(int pin = 3) { __pin = pin; }
  void begin(int pin = -1, bool feedback = false, int feedbackPin = 0) { if (pin >= 0) __pin = pin; pinMode(__pin, OUTPUT); digitalWrite(__pin, LOW); }
  void setSendPin(int pin) { __pin = pin; }
  void enableIROut(int khz = 38) { begin(); }
  void mark(unsigned int us) { __pulses(__pin, 1000.0 / 38.0, 1000.0 / 114.0); delayMicroseconds(us); __pulsesStop(__pin); }
  void space(unsigned int us) { if (us >= 16000) { delay(us / 1000); us %= 1000; } delayMicroseconds(us); }
  void sendNECRaw(uint32_t raw, int repeats = 0) {
    mark(9000);
    space(4500);
    for (int bit = 0; bit < 32; bit++) { mark(560); space((raw >> bit) & 1 ? 1690 : 560); }
    mark(560);
    for (int i = 0; i < repeats; i++) { delay(40); mark(9000); space(2250); mark(560); delay(56); }
  }
  void sendNEC(uint16_t address, uint16_t command, int repeats) {
    uint32_t low = address > 0xFF ? address : (address & 0xFF) | ((~address & 0xFF) << 8);
    uint32_t high = (command & 0xFF) | ((~command & 0xFF) << 8);
    sendNECRaw((high << 16) | low, repeats);
  }
  /* Eski arayüz: MSB önce 32 bitlik değer. */
  void sendNEC(unsigned long value, int bits) {
    uint32_t raw = 0;
    for (int bit = 0; bit < 32; bit++) raw = (raw << 1) | ((value >> bit) & 1);
    sendNECRaw(raw);
  }
};

IRsend IrSender;
`,
  natives: {
    __irOpen: (vm, [number]) => {
      const board = boardOf(vm);
      const pin = board.pin(number);
      const receiver: Infrared = { durations: [], since: -1, held: false };
      pin.listener = (level, at) => {
        if (receiver.held) return;
        const us = receiver.since < 0 ? Number.POSITIVE_INFINITY : (at - receiver.since) / US;
        receiver.since = at;
        // Hat düşünce işaret başlar: önceki süre boşluktur. Uzun sessizlikten sonra yeni çerçeve açılır.
        if (level === 0 && us > FRAME_GAP) receiver.durations = [];
        else receiver.durations.push(us);
      };
      return receiver;
    },
    __irTake: (vm, [handle]) => {
      const board = boardOf(vm);
      const receiver = handle as Infrared;
      return board.commit(() => {
        const quiet = receiver.since >= 0 && (board.io.timePs - receiver.since) / US > FRAME_GAP;
        if (receiver.held || !quiet || receiver.durations.length < 3) return '';
        receiver.held = true;
        const frame = decodeNec(receiver.durations);
        receiver.durations = [];
        if (frame === null) return 'U\0\0\0\0';
        return (frame.repeat ? 'R' : 'N') + String.fromCharCode(...frame.bytes);
      });
    },
    __irResume: (_vm, [handle]) => {
      (handle as Infrared).held = false;
      return 0;
    },
  },
};

/* ------------------------------------------------------------------ */
/* Kodlayıcı ve düğmeler                                                */
/* ------------------------------------------------------------------ */

interface Quadrature {
  count: number;
  state: number;
}

/** Önceki ve yeni AB durumuna göre adım (4 durum × 4 durum). */
const QUADRATURE = [0, 1, -1, 2, -1, 0, -2, 1, 1, -2, 0, -1, 2, -1, 1, 0] as const;

const ENCODER: SketchLibrary = {
  headers: ['Encoder.h'],
  source: `
handle __quadOpen(int a, int b);
long __quadRead(handle counter);
void __quadWrite(handle counter, long value);

class Encoder {
public:
  handle __own;
  Encoder(int a, int b) { pinMode(a, INPUT_PULLUP); pinMode(b, INPUT_PULLUP); __own = __quadOpen(a, b); }
  long read() { return __quadRead(__own); }
  long readAndReset() { long value = read(); write(0); return value; }
  void write(long value) { __quadWrite(__own, value); }
};
`,
  natives: {
    __quadOpen: (vm, [a, b]) => {
      const board = boardOf(vm);
      const counter: Quadrature = { count: 0, state: 3 };
      const follow = (mask: number) => (level: 0 | 1) => {
        const next = level === 1 ? counter.state | mask : counter.state & ~mask;
        counter.count += QUADRATURE[counter.state * 4 + next] as number;
        counter.state = next;
      };
      board.pin(a).listener = follow(1);
      board.pin(b).listener = follow(2);
      return counter;
    },
    __quadRead: (vm, [counter]) => boardOf(vm).commit(() => (counter as Quadrature).count | 0),
    __quadWrite: (vm, [counter, value]) =>
      boardOf(vm).commit(() => {
        (counter as Quadrature).count = value;
        return 0;
      }),
  },
};

const BUTTONS: SketchLibrary = {
  headers: ['Bounce2.h'],
  source: `
class Bounce {
public:
  int __pin;
  unsigned long __interval;
  unsigned long __since;
  unsigned long __stateSince;
  unsigned long __previous;
  bool __raw;
  bool __state;
  bool __changed;
  Bounce() { __pin = -1; __interval = 10; __since = 0; __stateSince = 0; __previous = 0; __raw = false; __state = false; __changed = false; }
  void attach(int pin) { __pin = pin; __raw = __state = digitalRead(pin); __since = __stateSince = millis(); }
  void attach(int pin, int mode) { pinMode(pin, mode); attach(pin); }
  void interval(unsigned long ms) { __interval = ms; }
  bool update() {
    bool now = digitalRead(__pin);
    __changed = false;
    if (now != __raw) { __raw = now; __since = millis(); }
    else if (now != __state && millis() - __since >= __interval) {
      __state = now;
      __changed = true;
      __previous = millis() - __stateSince;
      __stateSince = millis();
    }
    return __changed;
  }
  bool read() { return __state; }
  bool changed() { return __changed; }
  bool rose() { return __changed && __state; }
  bool fell() { return __changed && !__state; }
  bool risingEdge() { return rose(); }
  bool fallingEdge() { return fell(); }
  unsigned long duration() { return millis() - __stateSince; }
  unsigned long currentDuration() { return duration(); }
  unsigned long previousDuration() { return __previous; }
};

namespace Bounce2 {
  class Button : public Bounce {
  public:
    bool __active;
    Button() { __active = true; }
    void setPressedState(bool level) { __active = level; }
    bool getPressedState() { return __active; }
    bool isPressed() { return __state == __active; }
    bool pressed() { return __changed && __state == __active; }
    bool released() { return __changed && __state != __active; }
  };
}
`,
};

const EZ_BUTTON: SketchLibrary = {
  headers: ['ezButton.h'],
  source: `
#define COUNT_FALLING 0
#define COUNT_RISING 1
#define COUNT_BOTH 2

class ezButton {
public:
  int __pin;
  unsigned long __wait;
  unsigned long __count;
  int __mode;
  int __steady;
  int __before;
  int __flicker;
  unsigned long __since;
  ezButton(int pin, int mode = INPUT_PULLUP) {
    __pin = pin;
    __wait = 0;
    __count = 0;
    __mode = COUNT_FALLING;
    pinMode(pin, mode);
    __steady = __before = __flicker = digitalRead(pin);
    __since = 0;
  }
  void setDebounceTime(unsigned long ms) { __wait = ms; }
  void setCountMode(int mode) { __mode = mode; }
  int getState() { return __steady; }
  int getStateRaw() { return digitalRead(__pin); }
  bool isPressed() { return __before == HIGH && __steady == LOW; }
  bool isReleased() { return __before == LOW && __steady == HIGH; }
  unsigned long getCount() { return __count; }
  void resetCount() { __count = 0; }
  void loop() {
    int now = digitalRead(__pin);
    unsigned long time = millis();
    if (now != __flicker) { __since = time; __flicker = now; }
    if (time - __since >= __wait) { __before = __steady; __steady = now; }
    if (__before != __steady) {
      if (__mode == COUNT_BOTH || (__mode == COUNT_FALLING && __steady == LOW) || (__mode == COUNT_RISING && __steady == HIGH)) __count++;
    }
  }
};
`,
};

export const SENSOR_LIBRARIES: readonly SketchLibrary[] = [
  DHT,
  DHT_ESP,
  ONE_WIRE,
  DALLAS,
  HX711,
  NEW_PING,
  ULTRASONIC,
  IR_REMOTE,
  ENCODER,
  BUTTONS,
  EZ_BUTTON,
];
