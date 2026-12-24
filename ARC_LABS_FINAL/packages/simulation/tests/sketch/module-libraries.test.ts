/**
 * Yaygın modül kütüphaneleri, yongaların gerçek modellerine karşı.
 *
 * Yazılımlar kütüphanelerin kendi örneklerindeki kullanımla yazıldı; beklenen değerler ortama ve
 * parçaya girilen büyüklüklerdir. Kütüphane yalnız hattan okur; modelin iç değerine erişmez.
 */
import { describe, expect, it } from 'vitest';
import { bench, type BenchPart } from '../helpers/bench.ts';
import { I2C, dc, problems, pullUps, r, serialOf, stateOf, uno } from '../helpers/parts.ts';

type Values = Record<string, number | boolean | string>;
type Surroundings = Record<string, number>;

interface Setup {
  pins?: Record<string, string>;
  params?: Values;
  surroundings?: Surroundings;
  time?: number;
  supply?: number;
}

/** I²C algılayıcısını Uno'ya bağlar, yazılımı çalıştırır ve seri çıktısını satır satır döndürür. */
function i2c(model: string, sketch: string, { pins = {}, params = {}, surroundings = {}, time = 0.3, supply = 3.3 }: Setup = {}): string[] {
  const run = bench({
    V1: dc('vcc', supply),
    U1: uno(sketch, I2C),
    ...pullUps('vcc'),
    U2: [model, { gnd: '0', scl: 'scl', sda: 'sda', ...pins }, params],
  }).tran(time, {}, { environment: { components: { U2: { temperatureC: 25, ...surroundings } } } });
  expect(problems(run)).toEqual([]);
  return serialOf(run);
}

const numbers = (line: string | undefined): number[] => (line ?? '').trim().split(/\s+/).map(Number);

/** Örneklerin ortak kalıbı: kütüphane bulunamazsa "yok" yazar. */
const sketch = (head: string, start: string, body: string): string => `${head}
void show(double a, int digits = 2) { Serial.print(a, digits); Serial.print(' '); }
void setup() {
  Serial.begin(115200);
  ${start}
  ${body}
  Serial.println();
}
void loop() {}`;

describe('sıcaklık, nem ve basınç kütüphaneleri', () => {
  it('Adafruit_BMP280 sıcaklık, basınç ve yükseklik okur', () => {
    const source = sketch(
      '#include <Wire.h>\n#include <SPI.h>\n#include <Adafruit_BMP280.h>\nAdafruit_BMP280 bmp;',
      'if (!bmp.begin(0x76)) { Serial.println("yok"); while (1) delay(10); }',
      `bmp.setSampling(Adafruit_BMP280::MODE_NORMAL, Adafruit_BMP280::SAMPLING_X2, Adafruit_BMP280::SAMPLING_X16, Adafruit_BMP280::FILTER_X16, Adafruit_BMP280::STANDBY_MS_500);
  delay(100);
  show(bmp.readTemperature()); show(bmp.readPressure() / 100); show(bmp.readAltitude(1013.25), 1);`,
    );
    const pins = { vdd: 'vcc', sdo: '0', csb: 'vcc' };
    const [celsius, pressure, altitude] = numbers(i2c('bmp280', source, { pins, params: { pressure: 95_500 }, surroundings: { temperatureC: 27.3 } })[0]);
    expect(celsius).toBeCloseTo(27.3, 1);
    expect(pressure).toBeCloseTo(955, 0);
    expect(altitude).toBeCloseTo(44330 * (1 - (955 / 1013.25) ** 0.1903), -1);
  });

  it('Adafruit_BMP280 yanlış adreste begin() ile false döner', () => {
    const source = '#include <Adafruit_BMP280.h>\nAdafruit_BMP280 bmp;\nvoid setup() { Serial.begin(115200); Serial.println(bmp.begin(0x77)); }\nvoid loop() {}';
    expect(i2c('bmp280', source, { pins: { vdd: 'vcc', sdo: '0', csb: 'vcc' } })).toEqual(['0']);
  });

  it('Adafruit_BME280 nemi de verir', () => {
    const source = sketch('#include <Adafruit_Sensor.h>\n#include <Adafruit_BME280.h>\nAdafruit_BME280 bme;', 'if (!bme.begin(0x77, &Wire)) Serial.println("yok");', 'delay(100);\n  show(bme.readTemperature()); show(bme.readHumidity()); show(bme.readPressure() / 100.0F);');
    const [celsius, humidity, pressure] = numbers(i2c('bme280', source, { pins: { vdd: 'vcc', sdo: 'vcc', csb: 'vcc' }, params: { pressure: 101_325, humidity: 58 }, surroundings: { temperatureC: 21 } })[0]);
    expect(celsius).toBeCloseTo(21, 1);
    expect(humidity).toBeCloseTo(58, 0);
    expect(pressure).toBeCloseTo(1013.25, 0);
  });

  it('Adafruit_BMP085 (BMP180) sıcaklık ve basınç okur', () => {
    const source = sketch('#include <Adafruit_BMP085.h>\nAdafruit_BMP085 bmp;', 'if (!bmp.begin()) Serial.println("yok");', 'show(bmp.readTemperature()); show(bmp.readPressure(), 0);');
    const [celsius, pressure] = numbers(i2c('bmp180', source, { pins: { vdd: 'vcc' }, params: { pressure: 98_000 }, surroundings: { temperatureC: 15 } })[0]);
    expect(celsius).toBeCloseTo(15, 0);
    expect(Math.abs((pressure ?? 0) - 98_000)).toBeLessThan(30);
  });

  it('Adafruit_AHTX0 ve Adafruit_HTU21DF nem ile sıcaklık verir', () => {
    const aht = sketch('#include <Adafruit_AHTX0.h>\nAdafruit_AHTX0 aht;', 'if (!aht.begin()) Serial.println("yok");', 'sensors_event_t humidity, temp;\n  aht.getEvent(&humidity, &temp);\n  show(temp.temperature); show(humidity.relative_humidity);');
    const first = numbers(i2c('aht10', aht, { pins: { vdd: 'vcc' }, params: { humidity: 43 }, surroundings: { temperatureC: 31 } })[0]);
    expect(first[0]).toBeCloseTo(31, 1);
    expect(first[1]).toBeCloseTo(43, 1);
    const htu = sketch('#include "Adafruit_HTU21DF.h"\nAdafruit_HTU21DF htu = Adafruit_HTU21DF();', 'if (!htu.begin()) Serial.println("yok");', 'show(htu.readTemperature()); show(htu.readHumidity());');
    const second = numbers(i2c('htu21d', htu, { pins: { vdd: 'vcc' }, params: { humidity: 70 }, surroundings: { temperatureC: 18 } })[0]);
    expect(second[0]).toBeCloseTo(18, 1);
    expect(second[1]).toBeCloseTo(70, 0);
  });

  it('LM75A kütüphaneleri eksi sıcaklığı da okur', () => {
    const pins = { vcc: 'vcc', a0: '0', a1: '0', a2: '0' };
    const m2m = sketch('#include <M2M_LM75A.h>\nM2M_LM75A lm75a;', 'lm75a.begin();', 'delay(120);\n  show(lm75a.getTemperature(), 3);');
    expect(numbers(i2c('lm75a', m2m, { pins, surroundings: { temperatureC: -5.125 } })[0])[0]).toBeCloseTo(-5.125, 3);
    const lm75 = sketch('#include <LM75A.h>\nLM75A sensor(false, false, false);', 'Wire.begin();', 'delay(120);\n  show(sensor.getTemperatureInDegrees(), 3);');
    expect(numbers(i2c('lm75a', lm75, { pins, surroundings: { temperatureC: 36.625 } })[0])[0]).toBeCloseTo(36.625, 3);
  });

  it('Adafruit_MLX90614 cisim ve ortam sıcaklığını ayırır', () => {
    const source = sketch('#include <Adafruit_MLX90614.h>\nAdafruit_MLX90614 mlx = Adafruit_MLX90614();', 'if (!mlx.begin()) Serial.println("yok");', 'delay(300);\n  show(mlx.readObjectTempC()); show(mlx.readAmbientTempC());');
    const [thing, room] = numbers(i2c('mlx90614', source, { pins: { vdd: 'vcc' }, params: { objectTemperature: 60 }, surroundings: { temperatureC: 22 }, time: 0.5 })[0]);
    expect(thing).toBeCloseTo(60, 1);
    expect(room).toBeCloseTo(22, 1);
  });

  it('MAX6675 ve Adafruit_MAX31855 ısılçift sıcaklığını okur', () => {
    const couple = (model: string, source: string, probeTemperature: number, supply: number): number[] => {
      const run = bench({
        V1: dc('vcc', supply),
        U1: uno(source, { D13: 'sck', D12: 'so', D10: 'cs' }),
        U2: [model, { gnd: '0', vcc: 'vcc', sck: 'sck', ncs: 'cs', so: 'so' }, { probeTemperature }],
      }).tran(0.4, {}, { environment: { components: { U2: { temperatureC: 25 } } } });
      expect(problems(run)).toEqual([]);
      return numbers(serialOf(run)[0]);
    };
    const max6675 = sketch('#include "max6675.h"\nMAX6675 thermocouple(13, 10, 12);', 'delay(250);', 'show(thermocouple.readCelsius());');
    expect(couple('max6675', max6675, 321.5, 5)).toEqual([321.5]);
    const max31855 = sketch('#include <SPI.h>\n#include "Adafruit_MAX31855.h"\nAdafruit_MAX31855 thermocouple(10);', 'if (!thermocouple.begin()) Serial.println("yok"); delay(250);', 'show(thermocouple.readCelsius()); show(thermocouple.readInternal());');
    expect(couple('max31855', max31855, -40.25, 3.3)).toEqual([-40.25, 25]);
  });
});

describe('hareket ve yön kütüphaneleri', () => {
  const MOTION: Setup = {
    pins: { vcc: 'vcc', ad0: '0' },
    params: { accelerationX: 0.5, accelerationY: -0.25, accelerationZ: 0.8, rotationX: 100, rotationY: -50, rotationZ: 10 },
    surroundings: { temperatureC: 30 },
  };

  it('Adafruit_MPU6050 olayları m/s² ve rad/s olarak verir', () => {
    const source = sketch(
      '#include <Adafruit_MPU6050.h>\n#include <Adafruit_Sensor.h>\nAdafruit_MPU6050 mpu;',
      'if (!mpu.begin()) Serial.println("yok");',
      `mpu.setAccelerometerRange(MPU6050_RANGE_8_G); mpu.setGyroRange(MPU6050_RANGE_500_DEG); mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  delay(100);
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  show(a.acceleration.x); show(a.acceleration.y); show(a.acceleration.z); show(g.gyro.x, 3); show(g.gyro.y, 3); show(temp.temperature, 1);`,
    );
    const [x, y, z, p, q, celsius] = numbers(i2c('mpu6050', source, { ...MOTION, time: 0.5 })[0]);
    expect(x).toBeCloseTo(0.5 * 9.80665, 1);
    expect(y).toBeCloseTo(-0.25 * 9.80665, 1);
    expect(z).toBeCloseTo(0.8 * 9.80665, 1);
    expect(p).toBeCloseTo((100 * Math.PI) / 180, 2);
    expect(q).toBeCloseTo((-50 * Math.PI) / 180, 2);
    expect(celsius).toBeCloseTo(30, 0);
  });

  it('MPU6050.h ham değerleri getMotion6() ile verir', () => {
    const source = sketch('#include "I2Cdev.h"\n#include "MPU6050.h"\n#include <Wire.h>\nMPU6050 accelgyro;', 'Wire.begin(); accelgyro.initialize(); Serial.println(accelgyro.testConnection() ? "var" : "yok");', 'delay(20);\n  int16_t ax, ay, az, gx, gy, gz;\n  accelgyro.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);\n  show(ax, 0); show(ay, 0); show(az, 0); show(gx, 0); show(gy, 0); show(gz, 0);');
    const lines = i2c('mpu6050', source, MOTION);
    expect(lines[0]).toBe('var');
    const [ax, ay, az, gx, gy, gz] = numbers(lines[1]) as [number, number, number, number, number, number];
    expect(ax / 16384).toBeCloseTo(0.5, 2);
    expect(ay / 16384).toBeCloseTo(-0.25, 2);
    expect(az / 16384).toBeCloseTo(0.8, 2);
    expect(gx / 131).toBeCloseTo(100, 0);
    expect(gy / 131).toBeCloseTo(-50, 0);
    expect(gz / 131).toBeCloseTo(10, 0);
  });

  it('MPU6050_light ve MPU6050_tockn eğim açısını hesaplar', () => {
    // 30° yatırılmış kart: x ekseninde sin 30°, z ekseninde cos 30°.
    const tilted: Setup = { pins: { vcc: 'vcc', ad0: '0' }, params: { accelerationX: 0, accelerationY: 0.5, accelerationZ: 0.866 }, time: 0.6 };
    const light = sketch('#include "Wire.h"\n#include <MPU6050_light.h>\nMPU6050 mpu(Wire);', 'Wire.begin(); Serial.println(mpu.begin());', 'for (int i = 0; i < 20; i++) { mpu.update(); delay(10); }\n  show(mpu.getAngleX(), 1); show(mpu.getAngleY(), 1);');
    const first = i2c('mpu6050', light, tilted);
    expect(first[0]).toBe('0');
    expect(numbers(first[1])[0]).toBeCloseTo(30, 0);
    expect(Math.abs(numbers(first[1])[1] ?? 90)).toBeLessThan(1);
    const tockn = sketch('#include <MPU6050_tockn.h>\n#include <Wire.h>\nMPU6050 mpu6050(Wire);', 'Wire.begin(); mpu6050.begin();', 'mpu6050.update();\n  show(mpu6050.getAccAngleX(), 1); show(mpu6050.getAccY(), 2);');
    const second = numbers(i2c('mpu6050', tockn, tilted)[0]);
    expect(second[0]).toBeCloseTo(30, 0);
    expect(second[1]).toBeCloseTo(0.5, 1);
  });

  it('ADXL345 ve HMC5883 Adafruit olay arayüzüyle okunur', () => {
    const adxl = sketch('#include <Adafruit_Sensor.h>\n#include <Adafruit_ADXL345_U.h>\nAdafruit_ADXL345_Unified accel = Adafruit_ADXL345_Unified(12345);', 'if (!accel.begin()) Serial.println("yok");', 'accel.setRange(ADXL345_RANGE_4_G);\n  delay(20);\n  sensors_event_t event;\n  accel.getEvent(&event);\n  show(event.acceleration.x); show(event.acceleration.z);');
    const [x, z] = numbers(i2c('adxl345', adxl, { pins: { vcc: 'vcc', cs: 'vcc', sdo: '0' }, params: { accelerationX: 1, accelerationY: 0, accelerationZ: -0.5 } })[0]);
    expect(x).toBeCloseTo(9.80665, 0);
    expect(z).toBeCloseTo(-4.9, 0);
    const hmc = sketch('#include <Adafruit_HMC5883_U.h>\nAdafruit_HMC5883_Unified mag = Adafruit_HMC5883_Unified(12345);', 'if (!mag.begin()) Serial.println("yok");', 'delay(100);\n  sensors_event_t event;\n  mag.getEvent(&event);\n  show(event.magnetic.x, 1); show(event.magnetic.y, 1); show(event.magnetic.z, 1);');
    const [mx, my, mz] = numbers(i2c('hmc5883l', hmc, { pins: { vcc: 'vcc' }, params: { magneticX: 25, magneticY: -40, magneticZ: 10 } })[0]);
    expect(mx).toBeCloseTo(25, 0);
    expect(my).toBeCloseTo(-40, 0);
    // Kütüphane Z ekseninde 980, X ve Y'de 1100 sayım/gauss kullanır; yonga bu kazançta üç eksende de 1090 verir.
    expect(mz).toBeCloseTo((10 * 1090) / 980, 0);
  });
});

describe('ölçüm kütüphaneleri', () => {
  it('Adafruit_ADS1115 kazancı ayarlayıp gerilimi hesaplar', () => {
    const source = sketch(
      '#include <Adafruit_ADS1X15.h>\nAdafruit_ADS1115 ads;',
      'if (!ads.begin()) Serial.println("yok");',
      `ads.setGain(GAIN_ONE);
  int16_t adc0 = ads.readADC_SingleEnded(0);
  int16_t difference = ads.readADC_Differential_0_1();
  show(ads.computeVolts(adc0), 4); show(ads.computeVolts(difference), 4);`,
    );
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(source, I2C),
      ...pullUps('vcc'),
      U2: ['ads1115', { vdd: 'vcc', gnd: '0', addr: '0', scl: 'scl', sda: 'sda', ain0: 'a', ain1: 'b' }],
      VA: dc('a', 2.5),
      VB: dc('b', 1.75),
    }).tran(0.2);
    expect(problems(run)).toEqual([]);
    const [single, between] = numbers(serialOf(run)[0]);
    expect(single).toBeCloseTo(2.5, 3);
    expect(between).toBeCloseTo(0.75, 3);
  });

  it('Adafruit_INA219 bara gerilimini ve akımı ölçer', () => {
    const source = sketch('#include <Wire.h>\n#include <Adafruit_INA219.h>\nAdafruit_INA219 ina219;', 'if (!ina219.begin()) Serial.println("yok");', 'delay(10);\n  show(ina219.getBusVoltage_V()); show(ina219.getCurrent_mA()); show(ina219.getPower_mW());');
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(source, I2C),
      ...pullUps('vcc'),
      U2: ['ina219-module', { a0: '0', a1: '0', sda: 'sda', scl: 'scl', vs: 'vcc', gnd: '0', inp: 'supply', inn: 'load' }],
      V2: dc('supply', 12),
      RL: r('load', '0', 120),
    }).tran(0.2);
    expect(problems(run)).toEqual([]);
    const [volts, milliamps, power] = numbers(serialOf(run)[0]) as [number, number, number];
    expect(volts).toBeCloseTo(12, 1);
    expect(milliamps).toBeCloseTo(100, 0);
    expect(Math.abs(power - 1200)).toBeLessThan(10);
  });

  it('BH1750 aydınlığı, Adafruit_TCS34725 rengi ölçer', () => {
    const light = sketch('#include <Wire.h>\n#include <BH1750.h>\nBH1750 lightMeter;', 'Wire.begin(); if (!lightMeter.begin()) Serial.println("yok");', 'delay(200);\n  show(lightMeter.readLightLevel(), 1);');
    const lux = numbers(i2c('bh1750', light, { pins: { vcc: 'vcc', addr: '0' }, surroundings: { illuminanceLux: 500 }, time: 0.5 })[0])[0] ?? 0;
    expect(Math.abs(lux - 500)).toBeLessThan(5);
    const colour = sketch('#include "Adafruit_TCS34725.h"\nAdafruit_TCS34725 tcs = Adafruit_TCS34725(TCS34725_INTEGRATIONTIME_50MS, TCS34725_GAIN_4X);', 'if (!tcs.begin()) Serial.println("yok");', 'uint16_t red, green, blue, clear;\n  tcs.getRawData(&red, &green, &blue, &clear);\n  show(red, 0); show(green, 0); show(blue, 0); show(clear, 0);');
    const [red, green, blue, clear] = numbers(i2c('tcs34725', colour, { pins: { vin: 'vcc' }, params: { red: 90, green: 45, blue: 10 }, surroundings: { illuminanceLux: 300 }, time: 0.4 })[0]) as [number, number, number, number];
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
    expect(clear).toBeGreaterThan(red);
  });

  it('VL53L0X kütüphaneleri uzaklığı milimetre verir', () => {
    const near: Setup = { pins: { vin: 'vcc' }, surroundings: { distanceM: 0.345 }, time: 0.5 };
    const adafruit = sketch('#include "Adafruit_VL53L0X.h"\nAdafruit_VL53L0X lox = Adafruit_VL53L0X();', 'if (!lox.begin()) Serial.println("yok");', 'VL53L0X_RangingMeasurementData_t measure;\n  lox.rangingTest(&measure, false);\n  show(measure.RangeStatus, 0); show(measure.RangeMilliMeter, 0);');
    const [status, millimetres] = numbers(i2c('vl53l0x', adafruit, near)[0]) as [number, number];
    expect(status).not.toBe(4);
    expect(Math.abs(millimetres - 345)).toBeLessThan(12);
    const pololu = sketch('#include <Wire.h>\n#include <VL53L0X.h>\nVL53L0X sensor;', 'Wire.begin(); sensor.setTimeout(500); if (!sensor.init()) Serial.println("yok");', 'sensor.startContinuous();\n  show(sensor.readRangeContinuousMillimeters(), 0); show(sensor.timeoutOccurred(), 0);');
    const [range, late] = numbers(i2c('vl53l0x', pololu, near)[0]) as [number, number];
    expect(Math.abs(range - 345)).toBeLessThan(12);
    expect(late).toBe(0);
  });

  it('MAX30105 parmağı sezer; heartRate.h nabzı sayar', () => {
    const source = `
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
MAX30105 particleSensor;
long lastBeat = 0;
int beats = 0;
float total = 0;
void setup() {
  Serial.begin(115200);
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) Serial.println("yok");
  particleSensor.setup();
  particleSensor.setPulseAmplitudeRed(0x0A);
}
void loop() {
  long irValue = particleSensor.getIR();
  if (checkForBeat(irValue) == true) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beats++;
    if (beats > 2) total += delta;
    if (beats == 5) { Serial.print(irValue > 50000 ? "parmak " : "bos "); Serial.println(60000.0 / (total / 3), 0); }
  }
}`;
    const lines = i2c('max30102', source, { pins: { vin: 'vcc' }, params: { heartRate: 75, bloodOxygen: 97, fingerPresent: true }, time: 6 });
    expect(lines[0]).toMatch(/^parmak /);
    expect(Math.abs(Number((lines[0] ?? '').split(' ')[1]) - 75)).toBeLessThan(6);
  });
});

describe('saat kütüphaneleri', () => {
  const CLOCK = 'char text[] = "DD.MM.YYYY hh:mm:ss";\n  Serial.println(rtc.now().toString(text));';

  it('RTClib DS3231 saatini kurar ve ilerleyen zamanı okur', () => {
    const source = sketch('#include "RTClib.h"\nRTC_DS3231 rtc;', 'if (!rtc.begin()) Serial.println("yok");', `if (rtc.lostPower()) rtc.adjust(DateTime(2026, 12, 31, 23, 59, 58));
  delay(2500);
  ${CLOCK}
  show(rtc.getTemperature());`);
    const lines = i2c('ds3231', source, { pins: { vcc: 'vcc' }, surroundings: { temperatureC: 24.25 }, time: 2.8 });
    expect(lines[0]).toBe('01.01.2027 00:00:00');
    expect(numbers(lines[1])[0]).toBeCloseTo(24.25, 2);
  });

  it('RTClib F(__DATE__), F(__TIME__) ile derleme anına kurulur', () => {
    const before = Math.floor(Date.now() / 1000);
    const source = sketch('#include <RTClib.h>\nRTC_DS1307 rtc;', 'if (!rtc.begin()) Serial.println("yok"); if (!rtc.isrunning()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));', 'Serial.print(rtc.now().unixtime());');
    const [seconds] = numbers(i2c('ds1307', source, { pins: { vcc: 'vcc', vbat: '0' }, supply: 5 })[0]) as [number];
    const zone = new Date().getTimezoneOffset() * 60;
    expect(Math.abs(seconds + zone - before)).toBeLessThan(30);
  });

  it('RTC_PCF8563 ve DS1302 kütüphaneleri kurulan saati verir', () => {
    const pcf = sketch('#include "RTClib.h"\nRTC_PCF8563 rtc;', 'if (!rtc.begin()) Serial.println("yok"); rtc.adjust(DateTime(2027, 5, 4, 3, 2, 1)); rtc.start();', CLOCK);
    expect(i2c('pcf8563', pcf, { pins: { vdd: 'vcc' } })[0]).toBe('04.05.2027 03:02:01');
    const three = (source: string): string[] => {
      const run = bench({
        V1: dc('vcc', 5),
        U1: uno(source, { D6: 'clk', D7: 'io', D8: 'ce' }),
        U2: ['ds1302-module', { vcc: 'vcc', gnd: '0', sclk: 'clk', io: 'io', ce: 'ce' }],
      }).tran(0.3);
      expect(problems(run)).toEqual([]);
      return serialOf(run);
    };
    const virtuabotix = sketch('#include <virtuabotixRTC.h>\nvirtuabotixRTC myRTC(6, 7, 8);', 'myRTC.setDS1302Time(15, 42, 13, 3, 23, 12, 2026);', 'myRTC.updateTime();\n  show(myRTC.dayofmonth, 0); show(myRTC.month, 0); show(myRTC.year, 0); show(myRTC.hours, 0); show(myRTC.minutes, 0); show(myRTC.seconds, 0);');
    expect(numbers(three(virtuabotix)[0])).toEqual([23, 12, 2026, 13, 42, 15]);
    const ds1302 = sketch('#include <Ds1302.h>\nDs1302 rtc(8, 6, 7);', 'rtc.init(); Ds1302::DateTime dt; dt.year = 26; dt.month = 12; dt.day = 23; dt.hour = 9; dt.minute = 30; dt.second = 5; dt.dow = 3; rtc.setDateTime(&dt);', 'Ds1302::DateTime now;\n  rtc.getDateTime(&now);\n  show(now.year, 0); show(now.month, 0); show(now.day, 0); show(now.hour, 0); show(now.minute, 0); show(now.second, 0);');
    expect(numbers(three(ds1302)[0])).toEqual([26, 12, 23, 9, 30, 5]);
  });
});

describe('kart okuyucu', () => {
  const READER = '#include <SPI.h>\n#include <MFRC522.h>\n#define SS_PIN 10\n#define RST_PIN 9\nMFRC522 mfrc522(SS_PIN, RST_PIN);';
  const reader = (source: string, params: Values, time: number, events: unknown[] = []): string[] => {
    const run = bench({
      V1: dc('vcc', 3.3),
      U1: uno(source, { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'nss', D9: 'rst' }),
      U2: ['rc522', { vcc: 'vcc', gnd: '0', rst: 'rst', sck: 'sck', mosi: 'mosi', miso: 'miso', nss: 'nss' }, params],
    }).tran(time, { events: events as never });
    expect(problems(run)).toEqual([]);
    return serialOf(run);
  };

  it('MFRC522 kart numarasını okur; kart yokken beklemede kalır', () => {
    const source = `${READER}
void setup() { Serial.begin(115200); SPI.begin(); mfrc522.PCD_Init(); mfrc522.PCD_DumpVersionToSerial(); }
void loop() {
  if (!mfrc522.PICC_IsNewCardPresent()) return;
  if (!mfrc522.PICC_ReadCardSerial()) return;
  Serial.print("UID:");
  for (byte i = 0; i < mfrc522.uid.size; i++) {
    Serial.print(mfrc522.uid.uidByte[i] < 0x10 ? " 0" : " ");
    Serial.print(mfrc522.uid.uidByte[i], HEX);
  }
  Serial.println();
  MFRC522::PICC_Type piccType = mfrc522.PICC_GetType(mfrc522.uid.sak);
  Serial.println(mfrc522.PICC_GetTypeName(piccType));
  mfrc522.PICC_HaltA();
}`;
    expect(reader(source, { cardPresent: false }, 0.3)).toEqual(['Firmware Version: 0x92 = v2.0']);
    expect(reader(source, { cardPresent: true, cardNumber: 0x04a1b2c3 }, 0.4)).toEqual(['Firmware Version: 0x92 = v2.0', 'UID: 04 A1 B2 C3', 'MIFARE 1KB']);
  });

  it('MFRC522 blok yazar ve aynı bloğu geri okur', () => {
    const source = `${READER}
MFRC522::MIFARE_Key key;
void setup() {
  Serial.begin(115200); SPI.begin(); mfrc522.PCD_Init();
  for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF;
  while (!mfrc522.PICC_IsNewCardPresent() || !mfrc522.PICC_ReadCardSerial()) delay(5);
  byte block = 4;
  MFRC522::StatusCode status = mfrc522.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, block, &key, &(mfrc522.uid));
  Serial.println(mfrc522.GetStatusCodeName(status));
  byte data[16] = { 'A', 'r', 'c', ' ', 'L', 'a', 'b', 's', 0, 0, 0, 0, 0, 0, 0, 42 };
  status = mfrc522.MIFARE_Write(block, data, 16);
  Serial.println(mfrc522.GetStatusCodeName(status));
  byte buffer[18];
  byte size = sizeof(buffer);
  status = mfrc522.MIFARE_Read(block, buffer, &size);
  if (status != MFRC522::STATUS_OK) Serial.println(mfrc522.GetStatusCodeName(status));
  Serial.print((char*)buffer); Serial.print(' '); Serial.println(buffer[15]);
  mfrc522.PICC_HaltA();
  mfrc522.PCD_StopCrypto1();
}
void loop() {}`;
    expect(reader(source, { cardPresent: true }, 0.5)).toEqual(['Success.', 'Success.', 'Arc Labs 42']);
  });
});

describe('konum alıcısı ve ses çalar', () => {
  it('TinyGPS++ NEO-6M cümlelerinden konumu, uyduyu ve uzaklığı çıkarır', () => {
    const source = `
#include <TinyGPS++.h>
#include <SoftwareSerial.h>
TinyGPSPlus gps;
SoftwareSerial ss(4, 3);
TinyGPSCustom fix(gps, "GPGGA", 6);
void setup() { Serial.begin(115200); ss.begin(9600); }
void loop() {
  while (ss.available() > 0) {
    if (gps.encode(ss.read()) && gps.location.isUpdated() && gps.satellites.isValid()) {
      Serial.print(gps.location.lat(), 5); Serial.print(' ');
      Serial.print(gps.location.lng(), 5); Serial.print(' ');
      Serial.print(gps.satellites.value()); Serial.print(' ');
      Serial.print(gps.altitude.meters(), 0); Serial.print(' ');
      Serial.print(TinyGPSPlus::distanceBetween(gps.location.lat(), gps.location.lng(), 39.92077, 32.85411) / 1000.0, 0); Serial.print(' ');
      Serial.print(fix.value()); Serial.print(' ');
      Serial.println(gps.failedChecksum());
    }
  }
}`;
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(source, { D4: 'gpstx', D3: 'gpsrx' }),
      U2: ['neo-6m', { vcc: 'vcc', gnd: '0', tx: 'gpstx', rx: 'gpsrx' }, { latitude: 41.00824, longitude: 28.97836, altitude: 39, satellites: 8 }],
    }).tran(2.5);
    expect(problems(run)).toEqual([]);
    const [latitude, longitude, satellites, altitude, distance, fix, failed] = numbers(serialOf(run).at(-1)) as number[];
    expect(latitude).toBeCloseTo(41.00824, 4);
    expect(longitude).toBeCloseTo(28.97836, 4);
    expect(satellites).toBe(8);
    expect(altitude).toBe(39);
    expect(Math.abs((distance ?? 0) - 349)).toBeLessThan(4); // İstanbul – Ankara kuş uçuşu
    expect(fix).toBe(1);
    expect(failed).toBe(0);
  });

  it('DFRobotDFPlayerMini modülü başlatır, parça çalar ve bitişini bildirir', () => {
    const source = `
#include "SoftwareSerial.h"
#include "DFRobotDFPlayerMini.h"
SoftwareSerial mySoftwareSerial(10, 11);
DFRobotDFPlayerMini myDFPlayer;
void setup() {
  mySoftwareSerial.begin(9600);
  Serial.begin(115200);
  if (!myDFPlayer.begin(mySoftwareSerial)) { Serial.println("yok"); while (true) delay(10); }
  Serial.println("hazir");
  myDFPlayer.setTimeOut(500);
  myDFPlayer.volume(12);
  myDFPlayer.play(3);
  Serial.println(myDFPlayer.readVolume());
  Serial.println(myDFPlayer.readCurrentFileNumber());
  Serial.println(myDFPlayer.readFileCounts());
}
void loop() {
  if (myDFPlayer.available() && myDFPlayer.readType() == DFPlayerPlayFinished) { Serial.print("bitti "); Serial.println(myDFPlayer.read()); }
}`;
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('v4', 4),
      U1: uno(source, { D10: 'dftx', D11: 'dfrx' }),
      RS: r('dfrx', 'dfin', 1000),
      U2: ['dfplayer-mini', { vcc: 'v4', gnd: '0', tx: 'dftx', rx: 'dfin' }, { trackCount: 5, trackDuration: 1 }],
    }).tran(4.5);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['hazir', '12', '3', '5', 'bitti 3']);
  });
});

describe('kapı genişleticileri ve motor sürücüsü', () => {
  const EXPANDER = { vdd: 'vcc', vss: '0', a0: '0', a1: '0', a2: '0', p0: 'led', p1: 'button' };
  const expander = (model: string, pins: Record<string, string>, source: string, extra: Record<string, BenchPart>, probes: string[]): { lines: string[]; volts: number[] } => {
    const run = bench({ V1: dc('vcc', 5), U1: uno(source, I2C), ...pullUps('vcc'), U2: [model, { scl: 'scl', sda: 'sda', ...pins }], ...extra }).tran(0.05);
    expect(problems(run)).toEqual([]);
    return { lines: serialOf(run), volts: probes.map((net) => run.at(`v(${net})`, 0.045)) };
  };
  const PARTS = { RL: r('vcc', 'led', 1000), RB: r('button', '0', 1000) };

  it('PCF8574 kütüphanelerinin iki biçimi de ucu sürer ve okur', () => {
    const tillaart = sketch('#include "PCF8574.h"\nPCF8574 PCF(0x20);', 'Wire.begin(); if (!PCF.begin()) Serial.println("yok");', 'PCF.write(0, LOW);\n  show(PCF.read(1), 0); show(PCF.read(2), 0); show(PCF.isConnected(), 0);');
    const first = expander('pcf8574', EXPANDER, tillaart, PARTS, ['led']);
    expect(numbers(first.lines[0])).toEqual([0, 1, 1]);
    expect(first.volts[0]).toBeLessThan(0.6);
    const mischianti = sketch('#include "PCF8574.h"\nPCF8574 pcf8574(0x20);', 'pcf8574.pinMode(P0, OUTPUT); pcf8574.pinMode(P1, INPUT); if (!pcf8574.begin()) Serial.println("yok");', 'pcf8574.digitalWrite(P0, LOW);\n  show(pcf8574.digitalRead(P1), 0);\n  PCF8574::DigitalInput all = pcf8574.digitalReadAll();\n  show(all.p1, 0); show(all.p5, 0);');
    const second = expander('pcf8574', EXPANDER, mischianti, PARTS, ['led']);
    expect(numbers(second.lines[0])).toEqual([0, 0, 1]);
    expect(second.volts[0]).toBeLessThan(0.6);
  });

  it('Adafruit_MCP23X17 ve eski Adafruit_MCP23017 arayüzü 16 ucu yönetir', () => {
    const pins = { vdd: 'vcc', vss: '0', a0: '0', a1: '0', a2: '0', reset: 'vcc', gpa0: 'led', gpb7: 'button' };
    const extra = { RL: r('led', '0', 1000), RB: r('button', '0', 1000) };
    const modern = sketch('#include <Adafruit_MCP23X17.h>\nAdafruit_MCP23X17 mcp;', 'if (!mcp.begin_I2C()) Serial.println("yok"); mcp.pinMode(0, OUTPUT); mcp.pinMode(15, INPUT_PULLUP); mcp.pinMode(8, INPUT_PULLUP);', 'mcp.digitalWrite(0, HIGH);\n  show(mcp.digitalRead(15), 0); show(mcp.digitalRead(8), 0); show(mcp.readGPIOAB() & 0x0101, 0);');
    const first = expander('mcp23017', pins, modern, extra, ['led']);
    expect(numbers(first.lines[0])).toEqual([0, 1, 0x0101]);
    expect(first.volts[0]).toBeGreaterThan(4.5);
    const classic = sketch('#include <Wire.h>\n#include "Adafruit_MCP23017.h"\nAdafruit_MCP23017 mcp;', 'mcp.begin(); mcp.pinMode(0, OUTPUT); mcp.pinMode(8, INPUT); mcp.pullUp(8, HIGH);', 'mcp.digitalWrite(0, HIGH);\n  show(mcp.digitalRead(8), 0); show(mcp.digitalRead(15), 0);');
    const second = expander('mcp23017', pins, classic, extra, ['led']);
    expect(numbers(second.lines[0])).toEqual([1, 0]);
    expect(second.volts[0]).toBeGreaterThan(4.5);
  });

  it('L298N kütüphanesi motoru iki yönde sürer', () => {
    const source = `
#include <L298N.h>
L298N motor(9, 8, 7);
void setup() { motor.setSpeed(255); motor.forward(); delay(10); motor.stop(); delay(10); motor.setSpeed(128); motor.run(L298N::BACKWARD); }
void loop() {}`;
    const run = bench({
      V1: dc('vm', 12),
      U1: uno(source, { D9: 'en', D8: 'in1', D7: 'in2' }),
      U2: ['l298n-module', { vs: 'vm', gnd: '0', v5: 'v5', ena: 'en', in1: 'in1', in2: 'in2', in3: '0', in4: '0', enb: '0', out1: 'a', out2: 'b' }],
      RL: r('a', 'b', 100),
      RG: r('b', '0', 100_000),
    }).tran(0.04);
    expect(problems(run)).toEqual([]);
    const across = (time: number): number => run.at('v(a)', time) - run.at('v(b)', time);
    expect(across(0.008)).toBeGreaterThan(8);
    expect(Math.abs(across(0.018))).toBeLessThan(1);
    const { time } = run;
    let area = 0;
    time.forEach((t, index) => {
      if (t > 0.024 && t < 0.036) area += across(t) * (t - (time[index - 1] ?? t));
    });
    const mean = area / 0.012;
    expect(mean).toBeLessThan(-3);
    expect(mean).toBeGreaterThan(-7.5);
    expect(stateOf(run, 'U1').programError ?? '').toBe('');
  });
});
