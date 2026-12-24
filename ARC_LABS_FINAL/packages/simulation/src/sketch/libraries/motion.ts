/**
 * Hareket ve yön algılayıcıları: MPU6050 (dört yaygın kitaplık), ADXL345, HMC5883L.
 *
 * Yonga içindeki hareket işlemcisi (DMP) benzetilmez; açı hesaplayan kitaplıklar gerçekte olduğu gibi
 * ivme ile açısal hızı denetleyicide birleştirir.
 */

import type { SketchLibrary } from '../runtime.ts';

const MPU_BASE: SketchLibrary = {
  headers: ['notreda_mpu6050.h'],
  source: `
#include <notreda_registers.h>

class __Mpu6050 : public __I2cDevice {
public:
  int16_t __raw[7];
  __Mpu6050() { __address = 0x68; }
  void __field(uint8_t reg, uint8_t mask, uint8_t value) { __write8(reg, (__read8(reg) & ~mask) | (value & mask)); }
  /** İvme (0–2), sıcaklık (3) ve açısal hız (4–6) tek okumada alınır; değerler aynı ana aittir. */
  bool __sample() {
    if (!__read(0x3B, 14)) return false;
    for (int i = 0; i < 7; i++) __raw[i] = __next16();
    return true;
  }
  float __celsius() { return __raw[3] / 340.0 + 36.53; }
  float __accelerationScale() { return 16384 >> ((__read8(0x1C) >> 3) & 3); }
  float __rotationScale() { return 131.0 / (1 << ((__read8(0x1B) >> 3) & 3)); }
};
`,
};

const ADAFRUIT_MPU6050: SketchLibrary = {
  headers: ['Adafruit_MPU6050.h'],
  source: `
#include <notreda_mpu6050.h>
#include <Adafruit_Sensor.h>

#define MPU6050_I2CADDR_DEFAULT 0x68
#define MPU6050_DEVICE_ID 0x68

typedef enum { MPU6050_RANGE_2_G, MPU6050_RANGE_4_G, MPU6050_RANGE_8_G, MPU6050_RANGE_16_G } mpu6050_accel_range_t;
typedef enum { MPU6050_RANGE_250_DEG, MPU6050_RANGE_500_DEG, MPU6050_RANGE_1000_DEG, MPU6050_RANGE_2000_DEG } mpu6050_gyro_range_t;
typedef enum { MPU6050_BAND_260_HZ, MPU6050_BAND_184_HZ, MPU6050_BAND_94_HZ, MPU6050_BAND_44_HZ, MPU6050_BAND_21_HZ, MPU6050_BAND_10_HZ, MPU6050_BAND_5_HZ } mpu6050_bandwidth_t;

class Adafruit_MPU6050 : public __Mpu6050 {
public:
  int32_t __id;
  Adafruit_MPU6050() { __id = 0; }
  bool begin(uint8_t address = MPU6050_I2CADDR_DEFAULT, TwoWire* wire = &Wire, int32_t id = 0) {
    __id = id;
    if (!__start(wire, address) || __read8(0x75) != MPU6050_DEVICE_ID) return false;
    reset();
    setSampleRateDivisor(0);
    setFilterBandwidth(MPU6050_BAND_260_HZ);
    setGyroRange(MPU6050_RANGE_500_DEG);
    setAccelerometerRange(MPU6050_RANGE_2_G);
    __write8(0x6B, 0x01);
    delay(100);
    return true;
  }
  void reset() {
    __write8(0x6B, 0x80);
    unsigned long start = millis();
    while ((__read8(0x6B) & 0x80) && millis() - start < 200) delay(1);
    delay(100);
  }
  void setSampleRateDivisor(uint8_t divisor) { __write8(0x19, divisor); }
  uint8_t getSampleRateDivisor() { return __read8(0x19); }
  void setFilterBandwidth(int bandwidth) { __field(0x1A, 0x07, bandwidth); }
  int getFilterBandwidth() { return __read8(0x1A) & 7; }
  void setAccelerometerRange(int range) { __field(0x1C, 0x18, range << 3); }
  int getAccelerometerRange() { return (__read8(0x1C) >> 3) & 3; }
  void setGyroRange(int range) { __field(0x1B, 0x18, range << 3); }
  int getGyroRange() { return (__read8(0x1B) >> 3) & 3; }
  bool enableSleep(bool enable) { __field(0x6B, 0x40, enable ? 0x40 : 0); return true; }
  bool getEvent(sensors_event_t* acceleration, sensors_event_t* rotation, sensors_event_t* temperature) {
    float g = SENSORS_GRAVITY_STANDARD / __accelerationScale();
    float turn = SENSORS_DPS_TO_RADS / __rotationScale();
    if (!__sample()) return false;
    unsigned long now = millis();
    if (acceleration != NULL) {
      acceleration->type = SENSOR_TYPE_ACCELEROMETER;
      acceleration->timestamp = now;
      acceleration->acceleration.x = __raw[0] * g;
      acceleration->acceleration.y = __raw[1] * g;
      acceleration->acceleration.z = __raw[2] * g;
    }
    if (rotation != NULL) {
      rotation->type = SENSOR_TYPE_GYROSCOPE;
      rotation->timestamp = now;
      rotation->gyro.x = __raw[4] * turn;
      rotation->gyro.y = __raw[5] * turn;
      rotation->gyro.z = __raw[6] * turn;
    }
    if (temperature != NULL) {
      temperature->type = SENSOR_TYPE_AMBIENT_TEMPERATURE;
      temperature->timestamp = now;
      temperature->temperature = __celsius();
    }
    return true;
  }
};
`,
};

/** Jeff Rowberg / Electronic Cats kitaplığı ile Korneliusz Jarzębski kitaplığının ortak başlığı. */
const MPU6050: SketchLibrary = {
  headers: ['MPU6050.h'],
  source: `
#include <notreda_mpu6050.h>

#define MPU6050_ADDRESS_AD0_LOW 0x68
#define MPU6050_ADDRESS_AD0_HIGH 0x69
#define MPU6050_DEFAULT_ADDRESS 0x68
#define MPU6050_ADDRESS 0x68
#define MPU6050_GYRO_FS_250 0
#define MPU6050_GYRO_FS_500 1
#define MPU6050_GYRO_FS_1000 2
#define MPU6050_GYRO_FS_2000 3
#define MPU6050_ACCEL_FS_2 0
#define MPU6050_ACCEL_FS_4 1
#define MPU6050_ACCEL_FS_8 2
#define MPU6050_ACCEL_FS_16 3
#define MPU6050_DLPF_BW_256 0
#define MPU6050_DLPF_BW_188 1
#define MPU6050_DLPF_BW_98 2
#define MPU6050_DLPF_BW_42 3
#define MPU6050_DLPF_BW_20 4
#define MPU6050_DLPF_BW_10 5
#define MPU6050_DLPF_BW_5 6

struct Vector { float XAxis; float YAxis; float ZAxis; };
typedef enum { MPU6050_SCALE_250DPS, MPU6050_SCALE_500DPS, MPU6050_SCALE_1000DPS, MPU6050_SCALE_2000DPS } mpu6050_dps_t;
typedef enum { MPU6050_RANGE_2G, MPU6050_RANGE_4G, MPU6050_RANGE_8G, MPU6050_RANGE_16G } mpu6050_range_t;

class MPU6050 : public __Mpu6050 {
public:
  float __zero[3];
  MPU6050(uint8_t address = MPU6050_DEFAULT_ADDRESS) { __address = address; __zero[0] = 0; __zero[1] = 0; __zero[2] = 0; }
  void initialize() {
    __port->begin();
    __write8(0x6B, 0x01);
    setFullScaleGyroRange(MPU6050_GYRO_FS_250);
    setFullScaleAccelRange(MPU6050_ACCEL_FS_2);
    delay(5);
  }
  bool testConnection() { return getDeviceID() == 0x34; }
  uint8_t getDeviceID() { return (__read8(0x75) >> 1) & 0x3F; }
  void setFullScaleGyroRange(uint8_t range) { __field(0x1B, 0x18, range << 3); }
  uint8_t getFullScaleGyroRange() { return (__read8(0x1B) >> 3) & 3; }
  void setFullScaleAccelRange(uint8_t range) { __field(0x1C, 0x18, range << 3); }
  uint8_t getFullScaleAccelRange() { return (__read8(0x1C) >> 3) & 3; }
  void setDLPFMode(uint8_t mode) { __field(0x1A, 0x07, mode); }
  void setRate(uint8_t rate) { __write8(0x19, rate); }
  void setSleepEnabled(bool enabled) { __field(0x6B, 0x40, enabled ? 0x40 : 0); }
  void reset() { __write8(0x6B, 0x80); }
  void getMotion6(int16_t* ax, int16_t* ay, int16_t* az, int16_t* gx, int16_t* gy, int16_t* gz) {
    if (!__sample()) return;
    *ax = __raw[0];
    *ay = __raw[1];
    *az = __raw[2];
    *gx = __raw[4];
    *gy = __raw[5];
    *gz = __raw[6];
  }
  void getAcceleration(int16_t* x, int16_t* y, int16_t* z) {
    if (!__sample()) return;
    *x = __raw[0];
    *y = __raw[1];
    *z = __raw[2];
  }
  void getRotation(int16_t* x, int16_t* y, int16_t* z) {
    if (!__sample()) return;
    *x = __raw[4];
    *y = __raw[5];
    *z = __raw[6];
  }
  int16_t getAccelerationX() { return __read16(0x3B); }
  int16_t getAccelerationY() { return __read16(0x3D); }
  int16_t getAccelerationZ() { return __read16(0x3F); }
  int16_t getTemperature() { return __read16(0x41); }
  int16_t getRotationX() { return __read16(0x43); }
  int16_t getRotationY() { return __read16(0x45); }
  int16_t getRotationZ() { return __read16(0x47); }
  bool begin(int scale = MPU6050_SCALE_2000DPS, int range = MPU6050_RANGE_2G, int address = MPU6050_ADDRESS) {
    if (!__start(NULL, address) || __read8(0x75) != 0x68) return false;
    __write8(0x6B, 0x01);
    setFullScaleGyroRange(scale);
    setFullScaleAccelRange(range);
    delay(5);
    return true;
  }
  void setScale(int scale) { setFullScaleGyroRange(scale); }
  void setRange(int range) { setFullScaleAccelRange(range); }
  int getScale() { return getFullScaleGyroRange(); }
  int getRange() { return getFullScaleAccelRange(); }
  Vector __vector(int first, float factor) {
    Vector out;
    __sample();
    out.XAxis = __raw[first] * factor;
    out.YAxis = __raw[first + 1] * factor;
    out.ZAxis = __raw[first + 2] * factor;
    return out;
  }
  Vector readRawAccel() { return __vector(0, 1); }
  Vector readNormalizeAccel() { return __vector(0, 9.80665 / __accelerationScale()); }
  Vector readScaledAccel() { return __vector(0, 1 / __accelerationScale()); }
  Vector readRawGyro() { return __vector(4, 1); }
  Vector readNormalizeGyro() {
    Vector out = __vector(4, 1 / __rotationScale());
    out.XAxis -= __zero[0];
    out.YAxis -= __zero[1];
    out.ZAxis -= __zero[2];
    return out;
  }
  void calibrateGyro(uint8_t samples = 50) {
    float sum[3] = { 0, 0, 0 };
    float scale = __rotationScale();
    for (uint8_t i = 0; i < samples; i++) {
      __sample();
      for (int axis = 0; axis < 3; axis++) sum[axis] += __raw[4 + axis] / scale;
      delay(5);
    }
    for (int axis = 0; axis < 3; axis++) __zero[axis] = sum[axis] / samples;
  }
  float readTemperature() { __sample(); return __celsius(); }
};
`,
};

/** "MPU6050_tockn": açıları tümleyen süzgeçle hesaplar. Sıfır ayarı gerçekte 3000, burada 300 örnekle yapılır. */
const MPU6050_TOCKN: SketchLibrary = {
  headers: ['MPU6050_tockn.h'],
  source: `
#include <notreda_mpu6050.h>

class MPU6050 : public __Mpu6050 {
public:
  float __zero[3];
  float __acc[3];
  float __gyro[3];
  float __turned[3];
  float __angle[3];
  float __lean[2];
  float __accShare;
  float __gyroShare;
  unsigned long __before;
  MPU6050(TwoWire& wire) { __setup(&wire, 0.02, 0.98); }
  MPU6050(TwoWire& wire, float accShare, float gyroShare) { __setup(&wire, accShare, gyroShare); }
  void __setup(TwoWire* wire, float accShare, float gyroShare) {
    __port = wire;
    __accShare = accShare;
    __gyroShare = gyroShare;
    __before = 0;
    for (int i = 0; i < 3; i++) { __zero[i] = 0; __acc[i] = 0; __gyro[i] = 0; __turned[i] = 0; __angle[i] = 0; }
    __lean[0] = 0;
    __lean[1] = 0;
  }
  void begin() {
    __write8(0x19, 0x00);
    __write8(0x1A, 0x00);
    __write8(0x1B, 0x08);
    __write8(0x1C, 0x00);
    __write8(0x6B, 0x01);
    delay(5);
    update();
    for (int i = 0; i < 3; i++) __turned[i] = 0;
    __angle[0] = __lean[0];
    __angle[1] = __lean[1];
    __angle[2] = 0;
    __before = millis();
  }
  void setGyroOffsets(float x, float y, float z) { __zero[0] = x; __zero[1] = y; __zero[2] = z; }
  void calcGyroOffsets(bool console = false, uint16_t delayBefore = 1000, uint16_t delayAfter = 3000) {
    float sum[3] = { 0, 0, 0 };
    delay(delayBefore);
    if (console) {
      Serial.println();
      Serial.println("========================================");
      Serial.println("Calculating gyro offsets");
      Serial.print("DO NOT MOVE MPU6050");
    }
    for (int i = 0; i < 300; i++) {
      __sample();
      for (int axis = 0; axis < 3; axis++) sum[axis] += __raw[4 + axis] / 65.5;
    }
    for (int axis = 0; axis < 3; axis++) __zero[axis] = sum[axis] / 300;
    if (console) {
      Serial.println();
      Serial.println("Done!");
      Serial.print("X : "); Serial.println(__zero[0]);
      Serial.print("Y : "); Serial.println(__zero[1]);
      Serial.print("Z : "); Serial.println(__zero[2]);
      Serial.println("Program will start after 3 seconds");
      Serial.print("========================================");
    }
    delay(delayAfter);
  }
  void update() {
    if (!__sample()) return;
    for (int i = 0; i < 3; i++) {
      __acc[i] = __raw[i] / 16384.0;
      __gyro[i] = __raw[4 + i] / 65.5 - __zero[i];
    }
    __lean[0] = atan2(__acc[1], __acc[2] + abs(__acc[0])) * RAD_TO_DEG;
    __lean[1] = -atan2(__acc[0], __acc[2] + abs(__acc[1])) * RAD_TO_DEG;
    unsigned long now = millis();
    float interval = (now - __before) * 0.001;
    __before = now;
    for (int i = 0; i < 3; i++) __turned[i] += __gyro[i] * interval;
    __angle[0] = __gyroShare * (__angle[0] + __gyro[0] * interval) + __accShare * __lean[0];
    __angle[1] = __gyroShare * (__angle[1] + __gyro[1] * interval) + __accShare * __lean[1];
    __angle[2] = __turned[2];
  }
  float getTemp() { return __celsius(); }
  int16_t getRawAccX() { return __raw[0]; }
  int16_t getRawAccY() { return __raw[1]; }
  int16_t getRawAccZ() { return __raw[2]; }
  int16_t getRawGyroX() { return __raw[4]; }
  int16_t getRawGyroY() { return __raw[5]; }
  int16_t getRawGyroZ() { return __raw[6]; }
  float getAccX() { return __acc[0]; }
  float getAccY() { return __acc[1]; }
  float getAccZ() { return __acc[2]; }
  float getGyroX() { return __gyro[0]; }
  float getGyroY() { return __gyro[1]; }
  float getGyroZ() { return __gyro[2]; }
  float getGyroXoffset() { return __zero[0]; }
  float getGyroYoffset() { return __zero[1]; }
  float getGyroZoffset() { return __zero[2]; }
  float getAccAngleX() { return __lean[0]; }
  float getAccAngleY() { return __lean[1]; }
  float getGyroAngleX() { return __turned[0]; }
  float getGyroAngleY() { return __turned[1]; }
  float getGyroAngleZ() { return __turned[2]; }
  float getAngleX() { return __angle[0]; }
  float getAngleY() { return __angle[1]; }
  float getAngleZ() { return __angle[2]; }
};
`,
};

const MPU6050_LIGHT: SketchLibrary = {
  headers: ['MPU6050_light.h'],
  source: `
#include <notreda_mpu6050.h>

class MPU6050 : public __Mpu6050 {
public:
  bool upsideDownMounting;
  float __gyroZero[3];
  float __accZero[3];
  float __acc[3];
  float __gyro[3];
  float __lean[2];
  float __angle[3];
  float __accShare;
  float __gyroShare;
  unsigned long __before;
  MPU6050(TwoWire& wire) {
    __port = &wire;
    upsideDownMounting = false;
    __gyroShare = 0.98;
    __accShare = 0.02;
    __before = 0;
    for (int i = 0; i < 3; i++) { __gyroZero[i] = 0; __accZero[i] = 0; __acc[i] = 0; __gyro[i] = 0; __angle[i] = 0; }
    __lean[0] = 0;
    __lean[1] = 0;
  }
  /** Sonuç 0: algılayıcı yanıt verdi. */
  uint8_t begin(int gyroConfig = 1, int accConfig = 0) {
    if (!__write8(0x6B, 0x01)) return 2;
    __write8(0x19, 0x00);
    __write8(0x1A, 0x00);
    setGyroConfig(gyroConfig);
    setAccConfig(accConfig);
    delay(5);
    update();
    __angle[0] = __lean[0];
    __angle[1] = __lean[1];
    __angle[2] = 0;
    __before = millis();
    return 0;
  }
  uint8_t setGyroConfig(int config) { return __write8(0x1B, config << 3) ? 0 : 2; }
  uint8_t setAccConfig(int config) { return __write8(0x1C, config << 3) ? 0 : 2; }
  void setFilterGyroCoef(float share) { __gyroShare = share < 0 || share > 1 ? 0.98 : share; __accShare = 1.0 - __gyroShare; }
  void setFilterAccCoef(float share) { setFilterGyroCoef(1.0 - share); }
  void setGyroOffsets(float x, float y, float z) { __gyroZero[0] = x; __gyroZero[1] = y; __gyroZero[2] = z; }
  void setAccOffsets(float x, float y, float z) { __accZero[0] = x; __accZero[1] = y; __accZero[2] = z; }
  /** Algılayıcı düz ve hareketsizken sıfır noktasını bulur (500 örnek). */
  void calcOffsets(bool gyro = true, bool acc = true) {
    if (gyro) setGyroOffsets(0, 0, 0);
    if (acc) setAccOffsets(0, 0, 0);
    float sum[6] = { 0, 0, 0, 0, 0, 0 };
    for (int i = 0; i < 500; i++) {
      __fetch();
      for (int axis = 0; axis < 3; axis++) { sum[axis] += __acc[axis]; sum[axis + 3] += __gyro[axis]; }
      delay(1);
    }
    if (acc) setAccOffsets(sum[0] / 500, sum[1] / 500, sum[2] / 500 - 1.0);
    if (gyro) setGyroOffsets(sum[3] / 500, sum[4] / 500, sum[5] / 500);
  }
  void calcGyroOffsets() { calcOffsets(true, false); }
  void calcAccOffsets() { calcOffsets(false, true); }
  void fetchData() { __fetch(); }
  void __fetch() {
    float g = __accelerationScale();
    float turn = __rotationScale();
    if (!__sample()) return;
    for (int i = 0; i < 3; i++) {
      __acc[i] = (i == 2 && upsideDownMounting ? -1 : 1) * __raw[i] / g - __accZero[i];
      __gyro[i] = __raw[4 + i] / turn - __gyroZero[i];
    }
  }
  void update() {
    __fetch();
    float sign = __acc[2] < 0 ? -1 : 1;
    __lean[0] = atan2(__acc[1], sign * sqrt(__acc[2] * __acc[2] + __acc[0] * __acc[0])) * RAD_TO_DEG;
    __lean[1] = -atan2(__acc[0], sqrt(__acc[2] * __acc[2] + __acc[1] * __acc[1])) * RAD_TO_DEG;
    unsigned long now = millis();
    float interval = (now - __before) * 0.001;
    __before = now;
    __angle[0] = __gyroShare * (__angle[0] + __gyro[0] * interval) + __accShare * __lean[0];
    __angle[1] = __gyroShare * (__angle[1] + __gyro[1] * interval) + __accShare * __lean[1];
    __angle[2] += __gyro[2] * interval;
  }
  float getTemp() { return __celsius(); }
  float getAccX() { return __acc[0]; }
  float getAccY() { return __acc[1]; }
  float getAccZ() { return __acc[2]; }
  float getGyroX() { return __gyro[0]; }
  float getGyroY() { return __gyro[1]; }
  float getGyroZ() { return __gyro[2]; }
  float getAccXoffset() { return __accZero[0]; }
  float getAccYoffset() { return __accZero[1]; }
  float getAccZoffset() { return __accZero[2]; }
  float getGyroXoffset() { return __gyroZero[0]; }
  float getGyroYoffset() { return __gyroZero[1]; }
  float getGyroZoffset() { return __gyroZero[2]; }
  float getAccAngleX() { return __lean[0]; }
  float getAccAngleY() { return __lean[1]; }
  float getAngleX() { return __angle[0]; }
  float getAngleY() { return __angle[1]; }
  float getAngleZ() { return __angle[2]; }
};
`,
};

const ADXL345: SketchLibrary = {
  headers: ['Adafruit_ADXL345_U.h'],
  source: `
#include <notreda_registers.h>
#include <Adafruit_Sensor.h>

#define ADXL345_DEFAULT_ADDRESS 0x53
typedef enum { ADXL345_RANGE_2_G = 0, ADXL345_RANGE_4_G = 1, ADXL345_RANGE_8_G = 2, ADXL345_RANGE_16_G = 3 } range_t;
typedef enum {
  ADXL345_DATARATE_3200_HZ = 15, ADXL345_DATARATE_1600_HZ = 14, ADXL345_DATARATE_800_HZ = 13, ADXL345_DATARATE_400_HZ = 12,
  ADXL345_DATARATE_200_HZ = 11, ADXL345_DATARATE_100_HZ = 10, ADXL345_DATARATE_50_HZ = 9, ADXL345_DATARATE_25_HZ = 8,
  ADXL345_DATARATE_12_5_HZ = 7, ADXL345_DATARATE_6_25HZ = 6, ADXL345_DATARATE_3_13_HZ = 5, ADXL345_DATARATE_1_56_HZ = 4
} dataRate_t;

class Adafruit_ADXL345_Unified : public __I2cDevice {
public:
  int32_t __id;
  Adafruit_ADXL345_Unified(int32_t id = -1) { __id = id; }
  bool begin(uint8_t address = ADXL345_DEFAULT_ADDRESS) {
    if (!__start(&Wire, address) || getDeviceID() != 0xE5) return false;
    __write8(0x2D, 0x08);
    delay(12);
    return true;
  }
  uint8_t getDeviceID() { return __read8(0x00); }
  void setRange(int range) { __write8(0x31, (__read8(0x31) & ~0x0F) | range | 0x08); }
  int getRange() { return __read8(0x31) & 3; }
  void setDataRate(int rate) { __write8(0x2C, rate); }
  int getDataRate() { return __read8(0x2C) & 0x0F; }
  int16_t __axis(uint8_t reg) {
    if (!__read(reg, 2)) return 0;
    uint16_t low = __next();
    uint16_t high = __next();
    return (high << 8) | low;
  }
  int16_t getX() { return __axis(0x32); }
  int16_t getY() { return __axis(0x34); }
  int16_t getZ() { return __axis(0x36); }
  float __scale() { uint8_t format = __read8(0x31); return (format & 0x08 ? 0.0039 : 0.0039 * (1 << (format & 3))) * SENSORS_GRAVITY_STANDARD; }
  bool getEvent(sensors_event_t* event) {
    float scale = __scale();
    event->sensor_id = __id;
    event->type = SENSOR_TYPE_ACCELEROMETER;
    event->timestamp = millis();
    event->acceleration.x = getX() * scale;
    event->acceleration.y = getY() * scale;
    event->acceleration.z = getZ() * scale;
    return true;
  }
  void getSensor(sensor_t* sensor) { __describeSensor(sensor, "ADXL345", __id, SENSOR_TYPE_ACCELEROMETER, 156.9064, -156.9064, 0.03923); }
};
`,
};

const HMC5883: SketchLibrary = {
  headers: ['Adafruit_HMC5883_U.h'],
  source: `
#include <notreda_registers.h>
#include <Adafruit_Sensor.h>

typedef enum {
  HMC5883_MAGGAIN_1_3 = 0x20, HMC5883_MAGGAIN_1_9 = 0x40, HMC5883_MAGGAIN_2_5 = 0x60, HMC5883_MAGGAIN_4_0 = 0x80,
  HMC5883_MAGGAIN_4_7 = 0xA0, HMC5883_MAGGAIN_5_6 = 0xC0, HMC5883_MAGGAIN_8_1 = 0xE0
} hmc5883MagGain;

class Adafruit_HMC5883_Unified : public __I2cDevice {
public:
  int32_t __id;
  float __xy;
  float __z;
  Adafruit_HMC5883_Unified(int32_t id = -1) { __id = id; __xy = 1100; __z = 980; }
  bool begin() {
    if (!__start(&Wire, 0x1E)) return false;
    __write8(0x02, 0x00);
    setMagGain(HMC5883_MAGGAIN_1_3);
    delay(70);
    return true;
  }
  void setMagGain(int gain) {
    __write8(0x01, gain);
    switch (gain) {
      case HMC5883_MAGGAIN_1_9: __xy = 855; __z = 760; break;
      case HMC5883_MAGGAIN_2_5: __xy = 670; __z = 600; break;
      case HMC5883_MAGGAIN_4_0: __xy = 450; __z = 400; break;
      case HMC5883_MAGGAIN_4_7: __xy = 400; __z = 255; break;
      case HMC5883_MAGGAIN_5_6: __xy = 330; __z = 295; break;
      case HMC5883_MAGGAIN_8_1: __xy = 230; __z = 205; break;
      default: __xy = 1100; __z = 980; break;
    }
  }
  bool getEvent(sensors_event_t* event) {
    if (!__read(0x03, 6)) return false;
    int16_t x = __next16();
    int16_t z = __next16();
    int16_t y = __next16();
    event->sensor_id = __id;
    event->type = SENSOR_TYPE_MAGNETIC_FIELD;
    event->timestamp = millis();
    event->magnetic.x = x / __xy * SENSORS_GAUSS_TO_MICROTESLA;
    event->magnetic.y = y / __xy * SENSORS_GAUSS_TO_MICROTESLA;
    event->magnetic.z = z / __z * SENSORS_GAUSS_TO_MICROTESLA;
    return true;
  }
  void getSensor(sensor_t* sensor) { __describeSensor(sensor, "HMC5883", __id, SENSOR_TYPE_MAGNETIC_FIELD, 800, -800, 0.2); }
};
`,
};

export const MOTION_LIBRARIES: readonly SketchLibrary[] = [
  MPU_BASE, ADAFRUIT_MPU6050, MPU6050, MPU6050_TOCKN, MPU6050_LIGHT, ADXL345, HMC5883,
];
