/**
 * Ölçüm algılayıcıları: ADS1115/ADS1015 (ADC), INA219 (akım), BH1750 (ışık), TCS34725 (renk),
 * VL53L0X (uzaklık), MAX30102/MAX30105 (nabız).
 */

import type { SketchLibrary } from '../runtime.ts';

const ADS1X15: SketchLibrary = {
  headers: ['Adafruit_ADS1X15.h', 'Adafruit_ADS1015.h', 'Adafruit_ADS1115.h'],
  source: `
#include <notreda_registers.h>

#define ADS1X15_ADDRESS 0x48
#define ADS1X15_REG_CONFIG_MUX_DIFF_0_1 0x0000
#define ADS1X15_REG_CONFIG_MUX_DIFF_0_3 0x1000
#define ADS1X15_REG_CONFIG_MUX_DIFF_1_3 0x2000
#define ADS1X15_REG_CONFIG_MUX_DIFF_2_3 0x3000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_0 0x4000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_1 0x5000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_2 0x6000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_3 0x7000
#define RATE_ADS1015_128SPS 0x0000
#define RATE_ADS1015_250SPS 0x0020
#define RATE_ADS1015_490SPS 0x0040
#define RATE_ADS1015_920SPS 0x0060
#define RATE_ADS1015_1600SPS 0x0080
#define RATE_ADS1015_2400SPS 0x00A0
#define RATE_ADS1015_3300SPS 0x00C0
#define RATE_ADS1115_8SPS 0x0000
#define RATE_ADS1115_16SPS 0x0020
#define RATE_ADS1115_32SPS 0x0040
#define RATE_ADS1115_64SPS 0x0060
#define RATE_ADS1115_128SPS 0x0080
#define RATE_ADS1115_250SPS 0x00A0
#define RATE_ADS1115_475SPS 0x00C0
#define RATE_ADS1115_860SPS 0x00E0

typedef enum {
  GAIN_TWOTHIRDS = 0x0000, GAIN_ONE = 0x0200, GAIN_TWO = 0x0400, GAIN_FOUR = 0x0600, GAIN_EIGHT = 0x0800, GAIN_SIXTEEN = 0x0A00
} adsGain_t;

class Adafruit_ADS1X15 : public __I2cDevice {
public:
  int __shift;
  int __gain;
  uint16_t __rate;
  Adafruit_ADS1X15() { __shift = 0; __gain = GAIN_TWOTHIRDS; __rate = RATE_ADS1115_128SPS; }
  bool begin(uint8_t address = ADS1X15_ADDRESS, TwoWire* wire = &Wire) { return __start(wire, address); }
  void setGain(int gain) { __gain = gain; }
  int getGain() { return __gain; }
  void setDataRate(uint16_t rate) { __rate = rate; }
  uint16_t getDataRate() { return __rate; }
  void startADCReading(uint16_t mux, bool continuous) { __write16(0x01, 0x8000 | mux | __gain | (continuous ? 0 : 0x0100) | __rate | 0x0003); }
  bool conversionComplete() { return (__read16(0x01) & 0x8000) != 0; }
  int16_t getLastConversionResults() {
    int16_t raw = __read16(0x00);
    return raw >> __shift;
  }
  int16_t __convert(uint16_t mux) {
    startADCReading(mux, false);
    unsigned long start = millis();
    while (!conversionComplete()) {
      if (millis() - start > 300) return 0;
    }
    return getLastConversionResults();
  }
  int16_t readADC_SingleEnded(uint8_t channel) { return channel > 3 ? 0 : __convert(0x4000 + 0x1000 * channel); }
  int16_t readADC_Differential_0_1() { return __convert(ADS1X15_REG_CONFIG_MUX_DIFF_0_1); }
  int16_t readADC_Differential_0_3() { return __convert(ADS1X15_REG_CONFIG_MUX_DIFF_0_3); }
  int16_t readADC_Differential_1_3() { return __convert(ADS1X15_REG_CONFIG_MUX_DIFF_1_3); }
  int16_t readADC_Differential_2_3() { return __convert(ADS1X15_REG_CONFIG_MUX_DIFF_2_3); }
  /** Karşılaştırıcı: ölçüm eşiği aşınca ALERT ucu 0 olur. */
  void startComparator_SingleEnded(uint8_t channel, int16_t threshold) {
    __write16(0x03, threshold << __shift);
    __write16(0x01, 0x8000 | (0x4000 + 0x1000 * channel) | __gain | __rate | 0x0004);
  }
  float computeVolts(int16_t counts) {
    float range = 6.144;
    switch (__gain) {
      case GAIN_ONE: range = 4.096; break;
      case GAIN_TWO: range = 2.048; break;
      case GAIN_FOUR: range = 1.024; break;
      case GAIN_EIGHT: range = 0.512; break;
      case GAIN_SIXTEEN: range = 0.256; break;
    }
    return counts * (range / (32768 >> __shift));
  }
};

class Adafruit_ADS1115 : public Adafruit_ADS1X15 {
public:
  Adafruit_ADS1115() {}
};

class Adafruit_ADS1015 : public Adafruit_ADS1X15 {
public:
  Adafruit_ADS1015() { __shift = 4; __rate = RATE_ADS1015_1600SPS; }
};
`,
};

const INA219: SketchLibrary = {
  headers: ['Adafruit_INA219.h'],
  source: `
#include <notreda_registers.h>

#define INA219_ADDRESS 0x40

class Adafruit_INA219 : public __I2cDevice {
public:
  uint16_t __calibration;
  float __currentDivider;
  float __powerFactor;
  bool __good;
  Adafruit_INA219(uint8_t address = INA219_ADDRESS) { __address = address; __calibration = 0; __currentDivider = 10; __powerFactor = 2; __good = false; }
  bool begin(TwoWire* wire = &Wire) {
    if (!__start(wire, __address)) return false;
    setCalibration_32V_2A();
    return true;
  }
  void __calibrate(uint16_t calibration, float currentDivider, float powerFactor, uint16_t config) {
    __calibration = calibration;
    __currentDivider = currentDivider;
    __powerFactor = powerFactor;
    __write16(0x05, calibration);
    __good = __write16(0x00, config);
  }
  void setCalibration_32V_2A() { __calibrate(4096, 10, 2, 0x399F); }
  void setCalibration_32V_1A() { __calibrate(10240, 25, 0.8, 0x399F); }
  void setCalibration_16V_400mA() { __calibrate(8192, 20, 1.0, 0x019F); }
  int16_t __register(uint8_t reg) {
    __good = __read(reg, 2);
    return __good ? __next16() : 0;
  }
  float getBusVoltage_V() { return ((uint16_t)__register(0x02) >> 3) * 0.004; }
  float getShuntVoltage_mV() { return __register(0x01) * 0.01; }
  float getCurrent_mA() {
    __write16(0x05, __calibration);
    return __register(0x04) / __currentDivider;
  }
  float getPower_mW() {
    __write16(0x05, __calibration);
    return __register(0x03) * __powerFactor;
  }
  void powerSave(bool on) { __write16(0x00, (__read16(0x00) & ~0x7) | (on ? 0 : 7)); }
  bool success() { return __good; }
};
`,
};

const BH1750: SketchLibrary = {
  headers: ['BH1750.h'],
  source: `
#include <notreda_registers.h>

class BH1750 : public __I2cDevice {
public:
  enum Mode {
    UNCONFIGURED = 0, CONTINUOUS_HIGH_RES_MODE = 0x10, CONTINUOUS_HIGH_RES_MODE_2 = 0x11, CONTINUOUS_LOW_RES_MODE = 0x13,
    ONE_TIME_HIGH_RES_MODE = 0x20, ONE_TIME_HIGH_RES_MODE_2 = 0x21, ONE_TIME_LOW_RES_MODE = 0x23
  };
  int __mode;
  uint8_t __time;
  unsigned long __since;
  BH1750(uint8_t address = 0x23) { __address = address; __mode = UNCONFIGURED; __time = 69; __since = 0; }
  bool begin(int mode = CONTINUOUS_HIGH_RES_MODE, uint8_t address = 0x23, TwoWire* wire = NULL) {
    if (address != 0x23) __address = address;
    if (wire != NULL) __port = wire;
    return configure(mode);
  }
  bool configure(int mode) {
    if (!__command(mode)) return false;
    __mode = mode;
    __since = millis();
    return true;
  }
  bool setMTreg(uint8_t time) {
    if (time < 31 || time > 254) return false;
    __time = time;
    return __command(0x40 | (time >> 5)) && __command(0x60 | (time & 0x1F)) && configure(__mode);
  }
  bool measurementReady(bool longest = false) {
    unsigned long needed = (__mode & 3) == 3 ? (longest ? 24 : 16) : (longest ? 180 : 120);
    return millis() - __since >= needed * __time / 69;
  }
  float readLightLevel() {
    if (__mode == UNCONFIGURED) return -2;
    if (!__take(2)) return -1;
    float level = __next16();
    __since = millis();
    level *= 69.0 / __time;
    if ((__mode & 3) == 1) level /= 2;
    return level / 1.2;
  }
};
`,
};

const TCS34725: SketchLibrary = {
  headers: ['Adafruit_TCS34725.h'],
  source: `
#include <notreda_registers.h>

#define TCS34725_ADDRESS 0x29
#define TCS34725_INTEGRATIONTIME_2_4MS 0xFF
#define TCS34725_INTEGRATIONTIME_24MS 0xF6
#define TCS34725_INTEGRATIONTIME_50MS 0xEB
#define TCS34725_INTEGRATIONTIME_60MS 0xE7
#define TCS34725_INTEGRATIONTIME_101MS 0xD6
#define TCS34725_INTEGRATIONTIME_120MS 0xCE
#define TCS34725_INTEGRATIONTIME_154MS 0xC0
#define TCS34725_INTEGRATIONTIME_180MS 0xB5
#define TCS34725_INTEGRATIONTIME_199MS 0xAD
#define TCS34725_INTEGRATIONTIME_240MS 0x9C
#define TCS34725_INTEGRATIONTIME_300MS 0x83
#define TCS34725_INTEGRATIONTIME_360MS 0x6A
#define TCS34725_INTEGRATIONTIME_401MS 0x59
#define TCS34725_INTEGRATIONTIME_420MS 0x51
#define TCS34725_INTEGRATIONTIME_480MS 0x38
#define TCS34725_INTEGRATIONTIME_499MS 0x30
#define TCS34725_INTEGRATIONTIME_540MS 0x1F
#define TCS34725_INTEGRATIONTIME_600MS 0x06
#define TCS34725_INTEGRATIONTIME_614MS 0x00

typedef enum { TCS34725_GAIN_1X = 0, TCS34725_GAIN_4X = 1, TCS34725_GAIN_16X = 2, TCS34725_GAIN_60X = 3 } tcs34725Gain_t;

class Adafruit_TCS34725 : public __I2cDevice {
public:
  uint8_t __time;
  int __gain;
  bool __ready;
  Adafruit_TCS34725(uint8_t time = TCS34725_INTEGRATIONTIME_2_4MS, int gain = TCS34725_GAIN_1X) { __time = time; __gain = gain; __ready = false; }
  bool begin(uint8_t address = TCS34725_ADDRESS, TwoWire* wire = &Wire) {
    if (!__start(wire, address)) return false;
    uint8_t id = __read8(0x80 | 0x12);
    if (id != 0x44 && id != 0x4D && id != 0x10) return false;
    __ready = true;
    setIntegrationTime(__time);
    setGain(__gain);
    enable();
    return true;
  }
  bool init() { return begin(); }
  void __wait() { delay((256 - __time) * 12 / 5 + 1); }
  void setIntegrationTime(uint8_t time) { __time = time; __write8(0x80 | 0x01, time); }
  void setGain(int gain) { __gain = gain; __write8(0x80 | 0x0F, gain); }
  void enable() {
    __write8(0x80, 0x01);
    delay(3);
    __write8(0x80, 0x03);
    __wait();
  }
  void disable() { __write8(0x80, __read8(0x80) & ~0x03); }
  void setInterrupt(bool on) { uint8_t now = __read8(0x80); __write8(0x80, on ? now | 0x10 : now & ~0x10); }
  void clearInterrupt() { __command(0x80 | 0x66); }
  void getRawData(uint16_t* red, uint16_t* green, uint16_t* blue, uint16_t* clear) {
    if (!__ready) begin();
    String data = __bytes(0xA0 | 0x14, 8);
    if (data.length() == 8) {
      *clear = (uint8_t)data[0] | ((uint16_t)(uint8_t)data[1] << 8);
      *red = (uint8_t)data[2] | ((uint16_t)(uint8_t)data[3] << 8);
      *green = (uint8_t)data[4] | ((uint16_t)(uint8_t)data[5] << 8);
      *blue = (uint8_t)data[6] | ((uint16_t)(uint8_t)data[7] << 8);
    }
    __wait();
  }
  void getRGB(float* red, float* green, float* blue) {
    uint16_t r = 0, g = 0, b = 0, c = 0;
    getRawData(&r, &g, &b, &c);
    if (c == 0) { *red = 0; *green = 0; *blue = 0; return; }
    *red = (float)r / c * 255.0;
    *green = (float)g / c * 255.0;
    *blue = (float)b / c * 255.0;
  }
  uint16_t calculateColorTemperature(uint16_t r, uint16_t g, uint16_t b) {
    if (r == 0 && g == 0 && b == 0) return 0;
    float x = -0.14282 * r + 1.54924 * g - 0.95641 * b;
    float y = -0.32466 * r + 1.57837 * g - 0.73191 * b;
    float z = -0.68202 * r + 0.77073 * g + 0.56332 * b;
    float sum = x + y + z;
    float n = (x / sum - 0.3320) / (0.1858 - y / sum);
    return 449.0 * n * n * n + 3525.0 * n * n + 6823.3 * n + 5520.33;
  }
  uint16_t calculateLux(uint16_t r, uint16_t g, uint16_t b) { return -0.32466 * r + 1.57837 * g - 0.73191 * b; }
  uint16_t calculateColorTemperature_dn40(uint16_t r, uint16_t g, uint16_t b, uint16_t c) {
    if (c == 0) return 0;
    long infrared = r + g + b > c ? (r + g + b - c) / 2 : 0;
    long red = r - infrared;
    long blue = b - infrared;
    return red <= 0 ? 0 : 3810 * blue / red + 1391;
  }
};
`,
};

const VL53L0X_BASE: SketchLibrary = {
  headers: ['notreda_vl53l0x.h'],
  source: `
#include <notreda_registers.h>

class __Vl53l0x : public __I2cDevice {
public:
  __Vl53l0x() { __address = 0x29; }
  bool __found() { return __read8(0xC0) == 0xEE; }
  bool __done() { return (__read8(0x13) & 0x07) != 0; }
  void __clear() { __write8(0x0B, 0x01); }
  bool __await(uint16_t limit) {
    unsigned long start = millis();
    while (!__done()) {
      if (limit > 0 && millis() - start > limit) return false;
      delay(1);
    }
    return true;
  }
  void __move(uint8_t address) { __write8(0x8A, address & 0x7F); __address = address & 0x7F; }
};
`,
};

const ADAFRUIT_VL53L0X: SketchLibrary = {
  headers: ['Adafruit_VL53L0X.h'],
  source: `
#include <notreda_vl53l0x.h>

#define VL53L0X_I2C_ADDR 0x29

struct VL53L0X_RangingMeasurementData_t { uint32_t TimeStamp; uint16_t RangeMilliMeter; uint8_t RangeStatus; };

class Adafruit_VL53L0X : public __Vl53l0x {
public:
  uint8_t __status;
  Adafruit_VL53L0X() { __status = 255; }
  bool begin(uint8_t address = VL53L0X_I2C_ADDR, bool debug = false, TwoWire* wire = &Wire) {
    if (!__start(wire, VL53L0X_I2C_ADDR) && !__start(wire, address)) return false;
    if (!__found()) return false;
    if (address != __address) __move(address);
    return true;
  }
  bool setAddress(uint8_t address) { __move(address); return __ping(); }
  /** RangeStatus 4: hedef menzil dışında. */
  void rangingTest(VL53L0X_RangingMeasurementData_t* data, bool debug = false) {
    __write8(0x00, 0x01);
    __collect(data);
  }
  void getSingleRangingMeasurement(VL53L0X_RangingMeasurementData_t* data, bool debug = false) { rangingTest(data, debug); }
  void __collect(VL53L0X_RangingMeasurementData_t* data) {
    data->TimeStamp = millis();
    data->RangeMilliMeter = 0;
    data->RangeStatus = 4;
    if (__await(500)) {
      bool inside = ((__read8(0x14) >> 3) & 0x0F) == 11;
      data->RangeMilliMeter = __read16(0x1E);
      data->RangeStatus = inside ? 0 : 4;
      __clear();
    }
    __status = data->RangeStatus;
  }
  uint16_t readRange() {
    VL53L0X_RangingMeasurementData_t data;
    rangingTest(&data);
    return data.RangeMilliMeter;
  }
  uint8_t readRangeStatus() { return __status; }
  bool startRangeContinuous(uint16_t period = 50) { return __write8(0x00, 0x02); }
  void stopRangeContinuous() { __write8(0x00, 0x01); }
  bool isRangeComplete() { return __done(); }
  bool waitRangeComplete() { return __await(500); }
  uint16_t readRangeResult() {
    VL53L0X_RangingMeasurementData_t data;
    __collect(&data);
    return data.RangeStatus == 0 ? data.RangeMilliMeter : 0xFFFF;
  }
};
`,
};

const POLOLU_VL53L0X: SketchLibrary = {
  headers: ['VL53L0X.h'],
  source: `
#include <notreda_vl53l0x.h>

class VL53L0X : public __Vl53l0x {
public:
  enum vcselPeriodType { VcselPeriodPreRange, VcselPeriodFinalRange };
  uint16_t __limit;
  bool __late;
  uint32_t __budget;
  VL53L0X() { __limit = 0; __late = false; __budget = 33000; }
  void setBus(TwoWire* wire) { __port = wire; }
  bool init(bool io2v8 = true) { return __found(); }
  void setAddress(uint8_t address) { __move(address); }
  uint8_t getAddress() { return __address; }
  void setTimeout(uint16_t limit) { __limit = limit; }
  uint16_t getTimeout() { return __limit; }
  bool timeoutOccurred() { bool late = __late; __late = false; return late; }
  /** Yonganın ölçüm süresi benzetimde sabit 33 ms'dir; ayar kabul edilir ama süreyi değiştirmez. */
  bool setMeasurementTimingBudget(uint32_t budget) { __budget = budget; return budget >= 20000; }
  uint32_t getMeasurementTimingBudget() { return __budget; }
  bool setSignalRateLimit(float limit) { return limit >= 0 && limit <= 511.99; }
  bool setVcselPulsePeriod(int type, uint8_t period) { return true; }
  void startContinuous(uint32_t period = 0) { __write8(0x00, 0x02); }
  void stopContinuous() { __write8(0x00, 0x01); }
  uint16_t readRangeContinuousMillimeters() {
    if (!__await(__limit)) { __late = true; return 65535; }
    uint16_t range = __read16(0x1E);
    __clear();
    return range;
  }
  uint16_t readRangeSingleMillimeters() {
    __write8(0x00, 0x01);
    return readRangeContinuousMillimeters();
  }
};
`,
};

const MAX30105: SketchLibrary = {
  headers: ['MAX30105.h'],
  source: `
#include <notreda_registers.h>

#define MAX30105_ADDRESS 0x57
#define I2C_SPEED_STANDARD 100000
#define I2C_SPEED_FAST 400000

class MAX30105 : public __I2cDevice {
public:
  uint32_t __red[4];
  uint32_t __ir[4];
  uint8_t __head;
  uint8_t __tail;
  int __leds;
  MAX30105() { __address = MAX30105_ADDRESS; __head = 0; __tail = 0; __leds = 2; }
  bool begin(TwoWire& wire = Wire, uint32_t speed = I2C_SPEED_STANDARD, uint8_t address = MAX30105_ADDRESS) {
    if (!__start(&wire, address)) return false;
    __port->setClock(speed);
    return readPartID() == 0x15;
  }
  uint8_t readPartID() { return __read8(0xFF); }
  uint8_t getRevisionID() { return __read8(0xFE); }
  void softReset() { __write8(0x09, 0x40); delay(10); }
  void shutDown() { __write8(0x09, __read8(0x09) | 0x80); }
  void wakeUp() { __write8(0x09, __read8(0x09) & 0x7F); }
  void setPulseAmplitudeRed(uint8_t value) { __write8(0x0C, value); }
  void setPulseAmplitudeIR(uint8_t value) { __write8(0x0D, value); }
  void setPulseAmplitudeGreen(uint8_t value) {}
  void setPulseAmplitudeProximity(uint8_t value) {}
  void clearFIFO() { __write8(0x04, 0); __write8(0x05, 0); __write8(0x06, 0); }
  void setup(uint8_t power = 0x1F, uint8_t average = 4, uint8_t ledMode = 3, int sampleRate = 400, int pulseWidth = 411, int adcRange = 4096) {
    softReset();
    int averaging = average >= 32 ? 5 : average >= 16 ? 4 : average >= 8 ? 3 : average >= 4 ? 2 : average >= 2 ? 1 : 0;
    __write8(0x08, (averaging << 5) | 0x10);
    __leds = ledMode == 1 ? 1 : 2;
    int range = adcRange >= 16384 ? 3 : adcRange >= 8192 ? 2 : adcRange >= 4096 ? 1 : 0;
    int rate = sampleRate >= 3200 ? 7 : sampleRate >= 1600 ? 6 : sampleRate >= 1000 ? 5 : sampleRate >= 800 ? 4 : sampleRate >= 400 ? 3 : sampleRate >= 200 ? 2 : sampleRate >= 100 ? 1 : 0;
    int width = pulseWidth >= 411 ? 3 : pulseWidth >= 215 ? 2 : pulseWidth >= 118 ? 1 : 0;
    __write8(0x0A, (range << 5) | (rate << 2) | width);
    setPulseAmplitudeRed(power);
    setPulseAmplitudeIR(power);
    clearFIFO();
    __write8(0x09, __leds == 1 ? 0x02 : 0x03);
  }
  uint32_t __sample() {
    uint32_t high = __next16();
    return ((high << 8) | __next()) & 0x3FFFF;
  }
  /** Bekleyen örnekleri alır; dönen değer yeni örnek sayısıdır. */
  uint16_t check() {
    int waiting = ((int)__read8(0x04) - (int)__read8(0x06)) & 0x1F;
    int size = __leds * 3;
    int done = 0;
    while (done < waiting) {
      int batch = min(waiting - done, 30 / size);
      if (!__read(0x07, batch * size)) break;
      for (int i = 0; i < batch; i++) {
        __head = (__head + 1) % 4;
        __red[__head] = __sample();
        __ir[__head] = __leds == 2 ? __sample() : 0;
      }
      done += batch;
    }
    return done;
  }
  bool safeCheck(uint8_t limit) {
    unsigned long start = millis();
    while (check() == 0) {
      if (millis() - start > limit) return false;
      delay(1);
    }
    return true;
  }
  uint8_t available() { return (__head + 4 - __tail) % 4; }
  void nextSample() { if (available()) __tail = (__tail + 1) % 4; }
  uint32_t getFIFORed() { return __red[__tail]; }
  uint32_t getFIFOIR() { return __ir[__tail]; }
  uint32_t getRed() { return safeCheck(250) ? __red[__head] : 0; }
  uint32_t getIR() { return safeCheck(250) ? __ir[__head] : 0; }
  uint32_t getGreen() { return 0; }
  float readTemperature() {
    __write8(0x21, 0x01);
    delay(40);
    int8_t whole = __read8(0x1F);
    return whole + __read8(0x20) * 0.0625;
  }
  float readTemperatureF() { return readTemperature() * 1.8 + 32; }
};
`,
};

/** Nabız vuruşu: kızılötesi eğrinin yavaş ortalamasından düşüşe geçtiği an. */
const HEART_RATE: SketchLibrary = {
  headers: ['heartRate.h'],
  source: `
float __beatMean = 0;
float __beatSmooth = 0;
float __beatSwing = 0;
bool __beatHigh = false;

bool checkForBeat(int32_t sample) {
  if (__beatMean == 0 || abs(sample - __beatMean) > __beatMean / 2) {
    __beatMean = sample;
    __beatSmooth = 0;
    __beatSwing = 0;
    __beatHigh = false;
    return false;
  }
  __beatMean += (sample - __beatMean) / 32;
  __beatSmooth += (sample - __beatMean - __beatSmooth) / 3;
  float size = abs(__beatSmooth);
  __beatSwing = size > __beatSwing ? size : __beatSwing * 0.995;
  if (__beatSwing < 20) return false;
  if (!__beatHigh && __beatSmooth > __beatSwing * 0.3) __beatHigh = true;
  if (__beatHigh && __beatSmooth < -__beatSwing * 0.3) {
    __beatHigh = false;
    return true;
  }
  return false;
}
`,
};

export const MEASUREMENT_LIBRARIES: readonly SketchLibrary[] = [
  ADS1X15, INA219, BH1750, TCS34725, VL53L0X_BASE, ADAFRUIT_VL53L0X, POLOLU_VL53L0X, MAX30105, HEART_RATE,
];
