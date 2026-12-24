/**
 * Hava ve ısı algılayıcıları: BMP280, BME280, BMP085/BMP180, AHT10/AHT20, HTU21D, LM75, MLX90614,
 * MAX6675, MAX31855.
 *
 * Ham ölçümler ve üretim ayar katsayıları yongadan okunur; sıcaklık, basınç ve nem üreticinin
 * belgesindeki denklemlerle burada hesaplanır.
 */

import type { SketchLibrary } from '../runtime.ts';

/* ------------------------------------------------------------------ */
/* Bosch denklemleri                                                    */
/* ------------------------------------------------------------------ */

const unsigned = (bytes: string, at: number): number => (bytes.charCodeAt(at) & 0xff) | ((bytes.charCodeAt(at + 1) & 0xff) << 8);
const signed = (bytes: string, at: number): number => (unsigned(bytes, at) << 16) >> 16;

/** BMP280/BME280 veri sayfası 3.11.3: ince sıcaklık; 5120'ye bölünce °C verir. */
function fineTemperature(calibration: string, raw: number): number {
  const t1 = unsigned(calibration, 0);
  const difference = raw / 131072 - t1 / 8192;
  return (raw / 16384 - t1 / 1024) * signed(calibration, 2) + difference * difference * signed(calibration, 4);
}

function bmxPressure(calibration: string, raw: number, fine: number): number {
  const p = (index: number): number => signed(calibration, 4 + index * 2);
  const base = fine / 2 - 64000;
  const slope = (base * base * p(6)) / 32768 + base * p(5) * 2;
  const offset = slope / 4 + p(4) * 65536;
  const gain = (1 + ((p(3) * base * base) / 524288 + p(2) * base) / 524288 / 32768) * unsigned(calibration, 6);
  if (gain === 0) return 0;
  const pressure = ((1048576 - raw - offset / 4096) * 6250) / gain;
  return pressure + ((p(9) * pressure * pressure) / 2147483648 + (pressure * p(8)) / 32768 + p(7)) / 16;
}

/** `trim`: 0xE1–0xE7 yazmaçları; `h1`: 0xA1 yazmacı. */
function bmxHumidity(trim: string, h1: number, raw: number, fine: number): number {
  const byte = (at: number): number => trim.charCodeAt(at) & 0xff;
  const twelve = (high: number, low: number): number => ((((high << 4) | low) & 0xfff) << 20) >> 20;
  const h4 = twelve(byte(3), byte(4) & 0x0f);
  const h5 = twelve(byte(5), byte(4) >> 4);
  const h6 = (byte(6) << 24) >> 24;
  const base = fine - 76800;
  const humidity = (raw - (h4 * 64 + (h5 / 16384) * base))
    * ((signed(trim, 0) / 65536) * (1 + (h6 / 67108864) * base * (1 + (byte(2) / 67108864) * base)));
  return Math.min(100, Math.max(0, humidity * (1 - (h1 * humidity) / 524288)));
}

/** BMP180 veri sayfası, 15. sayfadaki hesap. `mode`: çözünürlük (0–3). Sonuç: °C ya da Pa. */
function bmp180(calibration: string, rawTemperature: number, rawPressure: number, mode: number, pressure: boolean): number {
  const word = (index: number): number => ((calibration.charCodeAt(index * 2) & 0xff) << 8) | (calibration.charCodeAt(index * 2 + 1) & 0xff);
  const short = (index: number): number => (word(index) << 16) >> 16;
  const x1 = ((rawTemperature - word(5)) * word(4)) / 32768;
  const b5 = x1 + (short(9) * 2048) / (x1 + short(10));
  if (!pressure) return (b5 + 8) / 160;
  const b6 = b5 - 4000;
  const b3 = ((short(0) * 4 + (short(7) * ((b6 * b6) / 4096)) / 2048 + (short(1) * b6) / 2048) * 2 ** mode + 2) / 4;
  const b4 = (word(3) * ((short(2) * b6) / 8192 + (short(6) * ((b6 * b6) / 4096)) / 65536 + 2)) / 4 / 32768 + word(3);
  const p = (((rawPressure - b3) * (50000 / 2 ** mode)) / b4) * 2;
  return p + (((p / 256) ** 2 * 3038) / 65536 - (7357 * p) / 65536 + 3791) / 16;
}

const BOSCH: SketchLibrary = {
  headers: ['notreda_bosch.h'],
  source: `
#include <notreda_registers.h>
#include <Adafruit_Sensor.h>

double __bmxFine(const String& calibration, long raw);
float __bmxPressure(const String& calibration, long raw, double fine);
float __bmxHumidity(const String& trim, int h1, long raw, double fine);
float __bmp180(const String& calibration, long rawTemperature, long rawPressure, int mode, bool pressure);

float __altitudeOf(float pressure, float seaLevel) { return 44330.0 * (1.0 - pow(pressure / seaLevel, 0.1903)); }
float __seaLevelOf(float altitude, float pressure) { return pressure / pow(1.0 - altitude / 44330.0, 5.255); }

class __BoschDevice : public __I2cDevice {
public:
  String __calibration;
  uint8_t __measure;
  uint8_t __id;
  __BoschDevice() { __measure = 0; __id = 0; }
  /** Yonganın kimliği tutuyorsa ayar katsayılarını okur. */
  bool __open(uint8_t address, TwoWire* wire, uint8_t id) {
    if (!__start(wire, address)) return false;
    __id = __read8(0xD0);
    if (__id != id) return false;
    __calibration = __bytes(0x88, 24);
    return __calibration.length() == 24;
  }
  long __raw20(uint8_t reg) { return __read24(reg) >> 4; }
  bool __force() {
    if ((__measure & 3) != 1) return false;
    __write8(0xF4, __measure);
    unsigned long start = millis();
    while (__read8(0xF3) & 0x08) {
      if (millis() - start > 2000) return false;
      delay(1);
    }
    return true;
  }
  double __fine() { return __bmxFine(__calibration, __raw20(0xFA)); }
  bool __measures(uint8_t reg) { return __calibration.length() == 24 && __raw20(reg) != 0x80000; }
  float readTemperature() { return __measures(0xFA) ? __fine() / 5120.0 : NAN; }
  float readPressure() { return __measures(0xF7) ? __bmxPressure(__calibration, __raw20(0xF7), __fine()) : NAN; }
  float readAltitude(float seaLevel = 1013.25) { return __altitudeOf(readPressure() / 100.0, seaLevel); }
  float seaLevelForAltitude(float altitude, float pressure) { return __seaLevelOf(altitude, pressure); }
};
`,
  natives: {
    __bmxFine: (_vm, [calibration, raw]) => fineTemperature(calibration, raw),
    __bmxPressure: (_vm, [calibration, raw, fine]) => bmxPressure(calibration, raw, fine),
    __bmxHumidity: (_vm, [trim, h1, raw, fine]) => bmxHumidity(trim, h1, raw, fine),
    __bmp180: (_vm, [calibration, temperature, pressure, mode, wanted]) => bmp180(calibration, temperature, pressure, mode, wanted !== 0),
  },
};

const BMP280: SketchLibrary = {
  headers: ['Adafruit_BMP280.h'],
  source: `
#include <notreda_bosch.h>

#define BMP280_ADDRESS 0x77
#define BMP280_ADDRESS_ALT 0x76
#define BMP280_CHIPID 0x58

class Adafruit_BMP280 : public __BoschDevice {
public:
  enum sensor_sampling { SAMPLING_NONE = 0, SAMPLING_X1 = 1, SAMPLING_X2 = 2, SAMPLING_X4 = 3, SAMPLING_X8 = 4, SAMPLING_X16 = 5 };
  enum sensor_mode { MODE_SLEEP = 0, MODE_FORCED = 1, MODE_NORMAL = 3 };
  enum sensor_filter { FILTER_OFF = 0, FILTER_X2 = 1, FILTER_X4 = 2, FILTER_X8 = 3, FILTER_X16 = 4 };
  enum standby_duration { STANDBY_MS_1 = 0, STANDBY_MS_63 = 1, STANDBY_MS_125 = 2, STANDBY_MS_250 = 3, STANDBY_MS_500 = 4, STANDBY_MS_1000 = 5, STANDBY_MS_2000 = 6, STANDBY_MS_4000 = 7 };
  TwoWire* __wanted;
  Adafruit_BMP280(TwoWire* wire = &Wire) { __wanted = wire; }
  bool begin(uint8_t address = BMP280_ADDRESS, uint8_t chipId = BMP280_CHIPID) {
    if (!__open(address, __wanted, chipId)) return false;
    setSampling();
    delay(100);
    return true;
  }
  void setSampling(int mode = MODE_NORMAL, int temperature = SAMPLING_X16, int pressure = SAMPLING_X16, int filter = FILTER_OFF, int standby = STANDBY_MS_1) {
    __measure = (temperature << 5) | (pressure << 2) | mode;
    __write8(0xF5, (standby << 5) | (filter << 2));
    __write8(0xF4, __measure);
  }
  bool takeForcedMeasurement() { return __force(); }
  float waterBoilingPoint(float pressure) { return (234.175 * log(pressure / 6.1078)) / (17.08085 - log(pressure / 6.1078)); }
  void reset() { __write8(0xE0, 0xB6); }
  uint8_t getStatus() { return __read8(0xF3); }
  uint32_t sensorID() { return __id; }
};
`,
};

const BME280: SketchLibrary = {
  headers: ['Adafruit_BME280.h'],
  source: `
#include <notreda_bosch.h>

#define BME280_ADDRESS 0x77
#define BME280_ADDRESS_ALTERNATE 0x76

class Adafruit_BME280 : public __BoschDevice {
public:
  enum sensor_sampling { SAMPLING_NONE = 0, SAMPLING_X1 = 1, SAMPLING_X2 = 2, SAMPLING_X4 = 3, SAMPLING_X8 = 4, SAMPLING_X16 = 5 };
  enum sensor_mode { MODE_SLEEP = 0, MODE_FORCED = 1, MODE_NORMAL = 3 };
  enum sensor_filter { FILTER_OFF = 0, FILTER_X2 = 1, FILTER_X4 = 2, FILTER_X8 = 3, FILTER_X16 = 4 };
  enum standby_duration { STANDBY_MS_0_5 = 0, STANDBY_MS_62_5 = 1, STANDBY_MS_125 = 2, STANDBY_MS_250 = 3, STANDBY_MS_500 = 4, STANDBY_MS_1000 = 5, STANDBY_MS_10 = 6, STANDBY_MS_20 = 7 };
  String __trim;
  int __h1;
  Adafruit_BME280() { __h1 = 0; }
  bool begin(uint8_t address = BME280_ADDRESS, TwoWire* wire = &Wire) {
    if (!__open(address, wire, 0x60)) return false;
    __write8(0xE0, 0xB6);
    delay(10);
    __h1 = __read8(0xA1);
    __trim = __bytes(0xE1, 7);
    setSampling();
    delay(100);
    return true;
  }
  void setSampling(int mode = MODE_NORMAL, int temperature = SAMPLING_X16, int pressure = SAMPLING_X16, int humidity = SAMPLING_X16, int filter = FILTER_OFF, int standby = STANDBY_MS_0_5) {
    __measure = (temperature << 5) | (pressure << 2) | mode;
    __write8(0xF4, 0);
    __write8(0xF2, humidity);
    __write8(0xF5, (standby << 5) | (filter << 2));
    __write8(0xF4, __measure);
  }
  bool takeForcedMeasurement() { return __force(); }
  float readHumidity() {
    if (__trim.length() != 7) return NAN;
    long raw = __read16(0xFD);
    return raw == 0x8000 ? NAN : __bmxHumidity(__trim, __h1, raw, __fine());
  }
  uint32_t sensorID() { return __id; }
};
`,
};

const BMP085: SketchLibrary = {
  headers: ['Adafruit_BMP085.h'],
  source: `
#include <notreda_bosch.h>

#define BMP085_ULTRALOWPOWER 0
#define BMP085_STANDARD 1
#define BMP085_HIGHRES 2
#define BMP085_ULTRAHIGHRES 3

class Adafruit_BMP085 : public __I2cDevice {
public:
  String __calibration;
  int __mode;
  Adafruit_BMP085() { __mode = BMP085_ULTRAHIGHRES; }
  bool begin(uint8_t mode = BMP085_ULTRAHIGHRES, TwoWire* wire = &Wire) {
    __mode = mode > BMP085_ULTRAHIGHRES ? BMP085_ULTRAHIGHRES : mode;
    if (!__start(wire, 0x77) || __read8(0xD0) != 0x55) return false;
    __calibration = __bytes(0xAA, 22);
    return __calibration.length() == 22;
  }
  uint16_t readRawTemperature() {
    __write8(0xF4, 0x2E);
    delay(5);
    return __read16(0xF6);
  }
  uint32_t readRawPressure() {
    __write8(0xF4, 0x34 + (__mode << 6));
    delay(__mode == 0 ? 5 : __mode == 1 ? 8 : __mode == 2 ? 14 : 26);
    return __read24(0xF6) >> (8 - __mode);
  }
  float readTemperature() { return __calibration.length() == 22 ? __bmp180(__calibration, readRawTemperature(), 0, __mode, false) : NAN; }
  int32_t readPressure() {
    if (__calibration.length() != 22) return 0;
    long temperature = readRawTemperature();
    return (int32_t)(__bmp180(__calibration, temperature, readRawPressure(), __mode, true) + 0.5);
  }
  int32_t readSealevelPressure(float altitude = 0) { return (int32_t)__seaLevelOf(altitude, readPressure()); }
  float readAltitude(float seaLevel = 101325) { return __altitudeOf(readPressure(), seaLevel); }
};
`,
};

/* ------------------------------------------------------------------ */
/* Nem                                                                  */
/* ------------------------------------------------------------------ */

const AHTX0: SketchLibrary = {
  headers: ['Adafruit_AHTX0.h'],
  source: `
#include <notreda_registers.h>
#include <Adafruit_Sensor.h>

#define AHTX0_I2CADDR_DEFAULT 0x38
#define AHTX0_STATUS_BUSY 0x80
#define AHTX0_STATUS_CALIBRATED 0x08

class Adafruit_AHTX0 : public __I2cDevice {
public:
  float __temperature;
  float __humidity;
  Adafruit_AHTX0() { __temperature = NAN; __humidity = NAN; }
  uint8_t getStatus() { return __take(1) ? __next() : 0xFF; }
  bool __settled() {
    unsigned long start = millis();
    while (getStatus() & AHTX0_STATUS_BUSY) {
      if (millis() - start > 500) return false;
      delay(10);
    }
    return true;
  }
  bool __order(uint8_t command, uint8_t first, uint8_t second) {
    __port->beginTransmission(__address);
    __port->write(command);
    __port->write(first);
    __port->write(second);
    return __port->endTransmission() == 0;
  }
  bool begin(TwoWire* wire = &Wire, int32_t id = 0, uint8_t address = AHTX0_I2CADDR_DEFAULT) {
    delay(20);
    if (!__start(wire, address)) return false;
    __command(0xBA);
    delay(20);
    if (!__settled()) return false;
    __order(0xE1, 0x08, 0x00);
    return __settled() && (getStatus() & AHTX0_STATUS_CALIBRATED) != 0;
  }
  bool getEvent(sensors_event_t* humidity, sensors_event_t* temperature) {
    if (!__order(0xAC, 0x33, 0x00) || !__settled() || !__take(6)) return false;
    __next();
    uint32_t wet = __next();
    wet = (wet << 8) | __next();
    uint32_t shared = __next();
    wet = (wet << 4) | (shared >> 4);
    uint32_t warm = shared & 0x0F;
    warm = (warm << 8) | __next();
    warm = (warm << 8) | __next();
    __humidity = wet * 100.0 / 1048576.0;
    __temperature = warm * 200.0 / 1048576.0 - 50.0;
    if (humidity != NULL) {
      humidity->type = SENSOR_TYPE_RELATIVE_HUMIDITY;
      humidity->relative_humidity = __humidity;
      humidity->timestamp = millis();
    }
    if (temperature != NULL) {
      temperature->type = SENSOR_TYPE_AMBIENT_TEMPERATURE;
      temperature->temperature = __temperature;
      temperature->timestamp = millis();
    }
    return true;
  }
};
`,
};

const HTU21DF: SketchLibrary = {
  headers: ['Adafruit_HTU21DF.h'],
  source: `
#include <notreda_registers.h>

#define HTU21DF_I2CADDR 0x40

class Adafruit_HTU21DF : public __I2cDevice {
public:
  bool begin(TwoWire* wire = &Wire) {
    if (!__start(wire, HTU21DF_I2CADDR)) return false;
    reset();
    return true;
  }
  void reset() {
    __command(0xFE);
    delay(15);
  }
  long __measure(uint8_t command) {
    if (!__command(command)) return -1;
    delay(50);
    if (!__take(3)) return -1;
    return __next16() & 0xFFFC;
  }
  float readTemperature() {
    long raw = __measure(0xF3);
    return raw < 0 ? NAN : raw * 175.72 / 65536.0 - 46.85;
  }
  float readHumidity() {
    long raw = __measure(0xF5);
    return raw < 0 ? NAN : raw * 125.0 / 65536.0 - 6.0;
  }
};
`,
};

/* ------------------------------------------------------------------ */
/* Isı                                                                  */
/* ------------------------------------------------------------------ */

const LM75: SketchLibrary = {
  headers: ['M2M_LM75A.h', 'LM75A.h', 'Temperature_LM75_Derived.h'],
  source: `
#include <notreda_registers.h>

class __Lm75 : public __I2cDevice {
public:
  __Lm75() { __address = 0x48; }
  float __celsius() {
    if (!__read(0x00, 2)) return NAN;
    int16_t raw = __next16();
    return (raw >> 5) * 0.125;
  }
  void __limit(uint8_t reg, float celsius) { __write16(reg, (uint16_t)((int16_t)(celsius * 2) << 7)); }
};

class M2M_LM75A : public __Lm75 {
public:
  M2M_LM75A(uint8_t address = 0x48) { __address = address; }
  void begin() { __port->begin(); }
  bool isConnected() { return __ping(); }
  float getTemperature() { return __celsius(); }
  float getTemperatureInFarenheit() { return __celsius() * 1.8 + 32; }
  void setHysterisisTemperature(float celsius) { __limit(0x02, celsius); }
  void setOSTripTemperature(float celsius) { __limit(0x03, celsius); }
  void shutdown() { __write8(0x01, __read8(0x01) | 1); }
  void wakeup() { __write8(0x01, __read8(0x01) & 0xFE); }
};

class LM75A : public __Lm75 {
public:
  LM75A(bool a0 = false, bool a1 = false, bool a2 = false) { __address = 0x48 | (a0 ? 1 : 0) | (a1 ? 2 : 0) | (a2 ? 4 : 0); }
  float getTemperatureInDegrees() { return __celsius(); }
  float getTemperatureInFahrenheit() { return __celsius() * 1.8 + 32; }
};

class Generic_LM75 : public __Lm75 {
public:
  Generic_LM75(uint8_t address = 0x48) { __address = address; }
  Generic_LM75(TwoWire* wire, uint8_t address = 0x48) { __port = wire; __address = address; }
  float readTemperatureC() { return __celsius(); }
  float readTemperatureF() { return __celsius() * 1.8 + 32; }
  void setTemperatureTemperatureHighC(float celsius) { __limit(0x03, celsius); }
  void setTemperatureTemperatureLowC(float celsius) { __limit(0x02, celsius); }
};

typedef Generic_LM75 Generic_LM75_11Bit;
typedef Generic_LM75 NXP_LM75A;
`,
};

const MLX90614: SketchLibrary = {
  headers: ['Adafruit_MLX90614.h'],
  source: `
#include <notreda_registers.h>

#define MLX90614_I2CADDR 0x5A

class Adafruit_MLX90614 : public __I2cDevice {
public:
  bool begin(uint8_t address = MLX90614_I2CADDR, TwoWire* wire = &Wire) { return __start(wire, address); }
  uint16_t __word(uint8_t reg) {
    if (!__read(reg, 3)) return 0;
    uint16_t low = __next();
    uint16_t high = __next();
    __next();
    return (high << 8) | low;
  }
  float __celsius(uint8_t reg) {
    uint16_t raw = __word(reg);
    return raw == 0 || (raw & 0x8000) ? NAN : raw * 0.02 - 273.15;
  }
  double readObjectTempC() { return __celsius(0x07); }
  double readAmbientTempC() { return __celsius(0x06); }
  double readObjectTempF() { return __celsius(0x07) * 1.8 + 32; }
  double readAmbientTempF() { return __celsius(0x06) * 1.8 + 32; }
  double readEmissivity() { return __word(0x24) / 65535.0; }
};
`,
};

const THERMOCOUPLES: SketchLibrary = {
  headers: ['notreda_thermocouple.h'],
  source: `
class __Thermocouple {
public:
  int __clock;
  int __select;
  int __data;
  __Thermocouple(int clock, int select, int data) {
    __clock = clock;
    __select = select;
    __data = data;
    pinMode(clock, OUTPUT);
    pinMode(select, OUTPUT);
    pinMode(data, INPUT);
    digitalWrite(select, HIGH);
    digitalWrite(clock, LOW);
  }
  uint32_t __frame(int bits) {
    uint32_t value = 0;
    digitalWrite(__clock, LOW);
    digitalWrite(__select, LOW);
    delayMicroseconds(10);
    for (int i = 0; i < bits; i++) {
      value = (value << 1) | digitalRead(__data);
      digitalWrite(__clock, HIGH);
      delayMicroseconds(10);
      digitalWrite(__clock, LOW);
      delayMicroseconds(10);
    }
    digitalWrite(__select, HIGH);
    return value;
  }
};
`,
};

const MAX6675: SketchLibrary = {
  headers: ['max6675.h', 'MAX6675.h'],
  source: `
#include <notreda_thermocouple.h>

class MAX6675 : public __Thermocouple {
public:
  MAX6675(int clock, int select, int data) : __Thermocouple(clock, select, data) {}
  float readCelsius() {
    uint32_t raw = __frame(16);
    return raw & 0x4 ? NAN : (raw >> 3) * 0.25;
  }
  float readFahrenheit() { return readCelsius() * 9.0 / 5.0 + 32; }
};
`,
};

const MAX31855: SketchLibrary = {
  headers: ['Adafruit_MAX31855.h'],
  source: `
#include <SPI.h>
#include <notreda_thermocouple.h>

#define MAX31855_FAULT_NONE 0x00
#define MAX31855_FAULT_OPEN 0x01
#define MAX31855_FAULT_SHORT_GND 0x02
#define MAX31855_FAULT_SHORT_VCC 0x04
#define MAX31855_FAULT_ALL 0x07

class Adafruit_MAX31855 : public __Thermocouple {
public:
  uint8_t __checks;
  Adafruit_MAX31855(int clock, int select, int data) : __Thermocouple(clock, select, data) { __checks = MAX31855_FAULT_ALL; }
  Adafruit_MAX31855(int select, SPIClass* port = &SPI) : __Thermocouple(SCK, select, MISO) { __checks = MAX31855_FAULT_ALL; }
  bool begin() { return true; }
  void setFaultChecks(uint8_t faults) { __checks = faults & MAX31855_FAULT_ALL; }
  double readInternal() {
    int16_t raw = __frame(32) & 0xFFFF;
    return (raw >> 4) * 0.0625;
  }
  double readCelsius() {
    uint32_t raw = __frame(32);
    if (raw & __checks) return NAN;
    int32_t probe = (int32_t)raw;
    return (probe >> 18) * 0.25;
  }
  double readFahrenheit() { return readCelsius() * 9.0 / 5.0 + 32; }
  uint8_t readError() { return __frame(32) & 0x7; }
};
`,
};

export const CLIMATE_LIBRARIES: readonly SketchLibrary[] = [
  BOSCH, BMP280, BME280, BMP085, AHTX0, HTU21DF, LM75, MLX90614, THERMOCOUPLES, MAX6675, MAX31855,
];
