/**
 * Yazmaçlı I²C yongalarının ortak tabanı ve Adafruit algılayıcı tipleri.
 *
 * `__I2cDevice` bir yongaya adresiyle bağlanır, yazmaç yazar ve okur. Bu klasördeki algılayıcı
 * kitaplıkları ondan türer; ölçüm her seferinde gerçek I²C hattından geçer. Yanlış adres, eksik çekme
 * direnci ya da beslenmeyen yonga bu yüzden gerçekteki gibi `begin()` → `false` olarak görünür.
 */

import type { SketchLibrary } from '../runtime.ts';

export const REGISTERS: SketchLibrary = {
  headers: ['notreda_registers.h'],
  source: `
#include <Wire.h>

class __I2cDevice {
public:
  TwoWire* __port;
  uint8_t __address;
  __I2cDevice() { __port = &Wire; __address = 0; }
  bool __ping() {
    __port->beginTransmission(__address);
    return __port->endTransmission() == 0;
  }
  bool __start(TwoWire* port, uint8_t address) {
    if (port != NULL) __port = port;
    __address = address;
    __port->begin();
    return __ping();
  }
  bool __command(uint8_t value) {
    __port->beginTransmission(__address);
    __port->write(value);
    return __port->endTransmission() == 0;
  }
  bool __write8(uint8_t reg, uint8_t value) {
    __port->beginTransmission(__address);
    __port->write(reg);
    __port->write(value);
    return __port->endTransmission() == 0;
  }
  bool __write16(uint8_t reg, uint16_t value) {
    __port->beginTransmission(__address);
    __port->write(reg);
    __port->write((uint8_t)(value >> 8));
    __port->write((uint8_t)(value & 0xFF));
    return __port->endTransmission() == 0;
  }
  bool __take(uint8_t count) { return __port->requestFrom(__address, count) == count; }
  bool __read(uint8_t reg, uint8_t count) {
    __port->beginTransmission(__address);
    __port->write(reg);
    if (__port->endTransmission(false) != 0) return false;
    return __take(count);
  }
  uint8_t __next() { return __port->read(); }
  uint16_t __next16() {
    uint16_t high = __next();
    return (high << 8) | __next();
  }
  uint8_t __read8(uint8_t reg) { return __read(reg, 1) ? __next() : 0; }
  uint16_t __read16(uint8_t reg) { return __read(reg, 2) ? __next16() : 0; }
  uint32_t __read24(uint8_t reg) {
    if (!__read(reg, 3)) return 0;
    uint32_t high = __next16();
    return (high << 8) | __next();
  }
  String __bytes(uint8_t reg, uint8_t count) {
    String out;
    if (!__read(reg, count)) return out;
    for (uint8_t i = 0; i < count; i++) out += (char)__next();
    return out;
  }
};
`,
};

const ADAFRUIT_SENSOR: SketchLibrary = {
  headers: ['Adafruit_Sensor.h'],
  source: `
#define SENSORS_GRAVITY_EARTH 9.80665
#define SENSORS_GRAVITY_MOON 1.6
#define SENSORS_GRAVITY_SUN 275.0
#define SENSORS_GRAVITY_STANDARD 9.80665
#define SENSORS_MAGFIELD_EARTH_MAX 60.0
#define SENSORS_MAGFIELD_EARTH_MIN 30.0
#define SENSORS_PRESSURE_SEALEVELHPA 1013.25
#define SENSORS_DPS_TO_RADS 0.017453293
#define SENSORS_RADS_TO_DPS 57.29577793
#define SENSORS_GAUSS_TO_MICROTESLA 100

#define SENSOR_TYPE_ACCELEROMETER 1
#define SENSOR_TYPE_MAGNETIC_FIELD 2
#define SENSOR_TYPE_ORIENTATION 3
#define SENSOR_TYPE_GYROSCOPE 4
#define SENSOR_TYPE_LIGHT 5
#define SENSOR_TYPE_PRESSURE 6
#define SENSOR_TYPE_PROXIMITY 8
#define SENSOR_TYPE_RELATIVE_HUMIDITY 12
#define SENSOR_TYPE_AMBIENT_TEMPERATURE 13
#define SENSOR_TYPE_VOLTAGE 15
#define SENSOR_TYPE_CURRENT 16
#define SENSOR_TYPE_COLOR 17

struct sensors_vec_t { float x; float y; float z; float roll; float pitch; float heading; int8_t status; };
struct sensors_color_t { float r; float g; float b; uint32_t rgba; };

struct sensors_event_t {
  int32_t version;
  int32_t sensor_id;
  int32_t type;
  int32_t timestamp;
  sensors_vec_t acceleration;
  sensors_vec_t magnetic;
  sensors_vec_t orientation;
  sensors_vec_t gyro;
  float temperature;
  float distance;
  float light;
  float pressure;
  float relative_humidity;
  float current;
  float voltage;
  sensors_color_t color;
};

struct sensor_t {
  char name[12];
  int32_t version;
  int32_t sensor_id;
  int32_t type;
  float max_value;
  float min_value;
  float resolution;
  int32_t min_delay;
};

void __describeSensor(sensor_t* sensor, const char* name, int id, int type, float highest, float lowest, float step) {
  strncpy(sensor->name, name, 11);
  sensor->name[11] = 0;
  sensor->version = 1;
  sensor->sensor_id = id;
  sensor->type = type;
  sensor->max_value = highest;
  sensor->min_value = lowest;
  sensor->resolution = step;
  sensor->min_delay = 0;
}
`,
};

/** Kullanıcının doğrudan çağırmadığı, örneklerde yalnız `#include` edilen yardımcı başlıklar. */
const HELPER_HEADERS: SketchLibrary = {
  headers: ['Adafruit_I2CDevice.h', 'Adafruit_SPIDevice.h', 'Adafruit_BusIO_Register.h', 'Adafruit_I2CRegister.h', 'I2Cdev.h'],
  source: `
#include <Wire.h>
`,
};

export const REGISTER_LIBRARIES: readonly SketchLibrary[] = [REGISTERS, ADAFRUIT_SENSOR, HELPER_HEADERS];
