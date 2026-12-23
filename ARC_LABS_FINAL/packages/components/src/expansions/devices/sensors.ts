/** Sensor and communication modules. */
import type { DeviceRow } from './types.js';

/** Datasheet curves of the MQ gas sensors: ppm = scale * (Rs/R0)^exponent; Rs/R0 in clean air. */
const GAS_CURVES: Readonly<Record<string, readonly [scale: number, exponent: number, cleanAir: number, gas: string]>> = {
  '135': [110.47, -2.862, 3.6, 'CO₂'],
  '2': [574.25, -2.222, 9.83, 'LPG'],
  '3': [208.8, -1.504, 60, 'alkol buharı'],
  '4': [1012.7, -2.786, 4.4, 'metan'],
  '5': [80.897, -2.431, 6.5, 'LPG'],
  '6': [1009.2, -2.35, 10, 'LPG'],
  '7': [99.042, -1.518, 27.5, 'karbonmonoksit'],
  '8': [976.97, -0.688, 70, 'hidrojen'],
  '9': [599.65, -2.244, 9.6, 'karbonmonoksit'],
};

const ACCELERATION = { accelerationX: 0, accelerationY: 0, accelerationZ: 1 } as const;
const ROTATION = { rotationX: 0, rotationY: 0, rotationZ: 0 } as const;
const FIELD = { magneticX: 22, magneticY: 5, magneticZ: 40 } as const;

/** Boards of the "Vin and bus" kind: pull-ups for the bus are soldered to the board. */
const onBus = (match: RegExp, family: string, model: string, more: Partial<DeviceRow> = {}): DeviceRow => ({
  match, family, model, ...more, fixed: { busPullUp: 4700, ...more.fixed },
});

export const SENSOR_DEVICES: readonly DeviceRow[] = [
  /* ---- temperature and humidity */
  { match: /^ds18b20-waterproof-probe$/, family: 'temperature-sensor', model: 'ds18b20', inputs: { temperature: 25 } },
  { match: /^ky-001$/, family: 'temperature-sensor', model: 'ds18b20', fixed: { linePullUp: 4700 }, inputs: { temperature: 25 } },
  { match: /^ky-015$/, family: 'temperature-sensor', model: 'dht11', fixed: { linePullUp: 10000 }, inputs: { temperature: 25, humidity: 50 } },
  { match: /^ds1621$/, family: 'temperature-sensor', model: 'ds1621', inputs: { temperature: 25 } },
  { match: /^lm75a$/, family: 'temperature-sensor', model: 'lm75a', inputs: { temperature: 25 } },
  { match: /^lm335$/, family: 'temperature-sensor', model: 'zener-thermometer', inputs: { temperature: 25 } },
  { match: /^mcp9700a$/, family: 'temperature-sensor', model: 'tmp36', pins: { vdd: 'vs', vout: 'out' }, inputs: { temperature: 25 } },
  { match: /^max6675$/, family: 'temperature-sensor', model: 'max6675', inputs: { probeTemperature: 25 } },
  { match: /^max31855k$/, family: 'temperature-sensor', model: 'max31855', inputs: { temperature: 25, probeTemperature: 25 } },
  onBus(/^gy-906$/, 'temperature-sensor', 'mlx90614', { inputs: { temperature: 25, objectTemperature: 36 } }),
  onBus(/^aht10-module$/, 'humidity-sensor', 'aht10', { inputs: { temperature: 25, humidity: 50 } }),
  onBus(/^gy-21$/, 'humidity-sensor', 'htu21d', { inputs: { temperature: 25, humidity: 50 } }),

  /* ---- pressure and air */
  onBus(/^gy-bme280$/, 'pressure-sensor', 'bme280', { inputs: { temperature: 25, humidity: 50, pressure: 101325 } }),
  onBus(/^gy-68$/, 'pressure-sensor', 'bmp180', { inputs: { temperature: 25, pressure: 101325 } }),
  onBus(/^cjmcu-680$/, 'air-sensor', 'bme680', { inputs: { temperature: 25, humidity: 50, pressure: 101325, gasResistance: 50000 } }),
  onBus(/^cjmcu-811$/, 'air-sensor', 'ccs811', { inputs: { co2: 600, tvoc: 30 } }),
  ...Object.entries(GAS_CURVES).map(([type, [curveScale, curveExponent, cleanAirRatio, gas]]): DeviceRow => ({
    match: new RegExp(`^mq-${type}-module$`),
    family: 'gas-sensor',
    model: 'gas-sensor-module',
    fixed: { curveScale, curveExponent, cleanAirRatio },
    inputs: { gasConcentration: 50, threshold: 50 },
    detail: `Derişim ${gas} eğrisine göredir.`,
  })),

  /* ---- motion and field */
  onBus(/^gy-9250$/, 'motion-sensor', 'mpu9250', { inputs: { temperature: 25, ...ACCELERATION, ...ROTATION, ...FIELD } }),
  onBus(/^gy-291$/, 'motion-sensor', 'adxl345', { inputs: { ...ACCELERATION } }),
  { match: /^gy-61$/, family: 'motion-sensor', model: 'analog-accelerometer', inputs: { ...ACCELERATION } },
  onBus(/^gy-271$/, 'magnetic-sensor', 'hmc5883l', { inputs: { ...FIELD } }),
  { match: /^a1302$/, family: 'magnetic-sensor', model: 'linear-hall-sensor', map: { sensitivity: 'sensitivity' }, inputs: { magneticField: 0 } },
  { match: /^ss49e$/, family: 'magnetic-sensor', model: 'linear-hall-sensor', map: { sensitivity: 'sensitivity' }, inputs: { magneticField: 0 } },
  { match: /^us1881$/, family: 'magnetic-sensor', model: 'hall-latch', inputs: { magneticField: 0 } },
  { match: /^ky-003$/, family: 'magnetic-sensor', model: 'hall-switch-module', inputs: { magneticField: 0 } },
  { match: /^ky-024$/, family: 'magnetic-sensor', model: 'hall-comparator-module', inputs: { magneticField: 0, threshold: 60 } },
  { match: /^rcwl-0516$/, family: 'motion-sensor', model: 'microwave-motion-sensor', inputs: { motionDetected: false } },
  { match: /^acs712-module$/, family: 'current-sensor', model: 'hall-current-sensor', map: { sensitivity: 'sensitivity' }, ratings: { maxCurrent: ['i_rated'] } },

  /* ---- light and distance */
  onBus(/^gy-302$/, 'light-sensor', 'bh1750', { inputs: { illuminance: 300 } }),
  onBus(/^tcs34725-module$/, 'light-sensor', 'tcs34725', { fixed: { busPullUp: 10000 }, inputs: { illuminance: 300, red: 50, green: 50, blue: 50 } }),
  { match: /^ky-018$/, family: 'light-sensor', model: 'light-divider', inputs: { illuminance: 100 } },
  { match: /^ldr-module$/, family: 'light-sensor', model: 'light-comparator-module', inputs: { illuminance: 100, threshold: 50 } },
  { match: /^ky-026$/, family: 'light-sensor', model: 'flame-sensor-module', inputs: { flameLevel: 0, threshold: 50 } },
  { match: /^tcrt5000-module$/, family: 'light-sensor', model: 'line-sensor-module', inputs: { reflectance: 80, threshold: 50 } },
  { match: /^fc-51$/, family: 'distance-sensor', model: 'obstacle-sensor-module', inputs: { distance: 0.5, detectionRange: 0.15 } },
  { match: /^gp2y0a21yk0f$/, family: 'distance-sensor', model: 'ir-distance-sensor', inputs: { distance: 0.3 } },
  onBus(/^vl53l0x-module$/, 'distance-sensor', 'vl53l0x', { inputs: { distance: 0.3 } }),
  onBus(/^vl53l1x-module$/, 'distance-sensor', 'vl53l1x', { inputs: { distance: 0.3 } }),
  { match: /^(tsop4838|vs1838b|ky-022)$/, family: 'remote-receiver', model: 'ir-remote-receiver', inputs: { remoteKey: 'none' } },

  /* ---- other quantities */
  { match: /^ky-013$/, family: 'temperature-sensor', model: 'thermistor-divider', inputs: { temperature: 25 } },
  { match: /^ky-028$/, family: 'temperature-sensor', model: 'thermistor-module', inputs: { temperature: 25, threshold: 50 } },
  { match: /^ky-036$/, family: 'touch-sensor', model: 'touch-module', inputs: { touched: false, threshold: 50 } },
  { match: /^ky-03[78]$/, family: 'sound-sensor', model: 'sound-module', inputs: { soundLevel: 40, soundFrequency: 440, threshold: 60 } },
  { match: /^yl-38$/, family: 'moisture-sensor', model: 'soil-comparator-module', inputs: { soilMoisture: 40, threshold: 50 } },
  { match: /^water-level-sensor$/, family: 'level-sensor', model: 'water-level-sensor', inputs: { waterLevel: 0 } },
  { match: /^fsr402$/, family: 'force-sensor', model: 'force-resistor', inputs: { force: 0 } },
  { match: /^load-cell-5-kg$/, family: 'force-sensor', model: 'load-cell', fixed: { capacity: 5 }, map: { resistance: 'resistance' }, inputs: { load: 0 } },
  onBus(/^max30102-module$/, 'pulse-sensor', 'max30102', { inputs: { fingerPresent: true, heartRate: 72, bloodOxygen: 98 } }),

  /* ---- clocks */
  { match: /^ds1302-rtc-module$/, family: 'real-time-clock', model: 'ds1302-module', inputs: { clockSet: false } },
  { match: /^ds1307-rtc-module$/, family: 'real-time-clock', model: 'ds1307-module', inputs: { clockSet: false } },
  { match: /^ds3231-rtc-module$/, family: 'real-time-clock', model: 'ds3231-module', inputs: { clockSet: false, temperature: 25 } },

  /* ---- communication */
  { match: /^hc-05$/, family: 'radio-module', model: 'hc-05', inputs: { linked: true } },
  { match: /^hc-06$/, family: 'radio-module', model: 'hc-06', inputs: { linked: true } },
  { match: /^xbee-s2c$/, family: 'radio-module', model: 'xbee', inputs: {} },
  { match: /^sim800l-module$/, family: 'radio-module', model: 'sim800l', inputs: { signalQuality: 20, incomingCall: false } },
  { match: /^neo-6m-gps-module$/, family: 'gps-module', model: 'neo-6m', inputs: { latitude: 41.0082, longitude: 28.9784, altitude: 40, speed: 0, course: 0, satellites: 8 } },
  { match: /^rfm95w$/, family: 'radio-module', model: 'rfm95w', inputs: { linkRssi: -60 } },
  { match: /^fs1000a$/, family: 'radio-module', model: 'rf-transmitter-433' },
  { match: /^xy-mk-5v$/, family: 'radio-module', model: 'rf-receiver-433' },
  { match: /^ftdi-basic-breakout$/, family: 'usb-serial', model: 'ftdi-basic' },
  { match: /^rc522-rfid-module$/, family: 'card-reader', model: 'rc522', inputs: { cardPresent: false, cardNumber: 1 } },
  { match: /^microsd-module$/, family: 'memory-card', model: 'microsd-module', detail: 'Kart ham blok olarak okunup yazılır; dosya sistemi yoktur.' },

  /* ---- sound, signals, levels */
  { match: /^dfplayer-mini$/, family: 'audio-module', model: 'dfplayer-mini', detail: 'Kartta parça dosyası yoktur; her parça ayrı bir ton olarak çalar.' },
  { match: /^max98357a-i2s-amplifier$/, family: 'audio-module', model: 'max98357a' },
  { match: /^ad9833-module$/, family: 'function-generator', model: 'ad9833', map: { clock: 'clockFrequency' } },
  { match: /^max485-module$/, family: 'rs485-transceiver', model: 'max485-module' },
  { match: /^mcp2515-can-module$/, family: 'can-controller', model: 'mcp2515-can-module' },
  { match: /^logic-level-converter-4ch$/, family: 'level-shifter', model: 'logic-level-converter' },
  { match: /^txs0108e(-module)?$/, family: 'level-shifter', model: 'txs0108e' },
];
