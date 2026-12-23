/**
 * The inputs devices offer while a circuit runs. An input has one meaning, one unit and one range in
 * the whole library: a humidity is a humidity, whichever sensor measures it.
 */
import type { DeviceInput } from './types.js';

const CELSIUS = { unit: 'degC', unitSymbol: '°C' } as const;
const PERCENT = { unit: 'percent', unitSymbol: '%' } as const;

export const DEVICE_INPUTS: Readonly<Record<string, DeviceInput>> = {
  /* ---- environment */
  temperature: { name: { tr: 'Sıcaklık', en: 'Temperature' }, ...CELSIUS, min: -55, max: 150, environment: 'temperatureC' },
  illuminance: { name: { tr: 'Aydınlatma şiddeti', en: 'Illuminance' }, unit: 'lx', unitSymbol: 'lx', min: 0, max: 100000, environment: 'illuminanceLux' },
  distance: { name: { tr: 'Mesafe', en: 'Distance' }, unit: 'm', unitSymbol: 'm', min: 0, max: 12, environment: 'distanceM' },
  magneticField: { name: { tr: 'Manyetik akı yoğunluğu', en: 'Magnetic flux density' }, unit: 'T', unitSymbol: 'T', min: -0.5, max: 0.5, environment: 'magneticFieldT' },

  /* ---- air and water */
  humidity: { name: { tr: 'Bağıl nem', en: 'Relative humidity' }, ...PERCENT, min: 0, max: 100 },
  pressure: { name: { tr: 'Hava basıncı', en: 'Air pressure' }, unit: 'Pa', unitSymbol: 'Pa', min: 30000, max: 110000 },
  gasConcentration: { name: { tr: 'Gaz derişimi', en: 'Gas concentration' }, unit: 'ppm', unitSymbol: 'ppm', min: 0, max: 10000 },
  gasResistance: { name: { tr: 'Gaz algılayıcı direnci', en: 'Gas sensor resistance' }, unit: 'ohm', unitSymbol: 'Ω', min: 1000, max: 1000000, note: 'Kirli havada düşer.' },
  co2: { name: { tr: 'Eşdeğer CO₂', en: 'Equivalent CO₂' }, unit: 'ppm', unitSymbol: 'ppm', min: 400, max: 8192 },
  tvoc: { name: { tr: 'Uçucu organik bileşik', en: 'Volatile organic compounds' }, unit: 'ppb', unitSymbol: 'ppb', min: 0, max: 1187 },
  waterLevel: { name: { tr: 'Su düzeyi', en: 'Water level' }, ...PERCENT, min: 0, max: 100 },
  soilMoisture: { name: { tr: 'Toprak nemi', en: 'Soil moisture' }, ...PERCENT, min: 0, max: 100 },

  /* ---- motion and field */
  accelerationX: { name: { tr: 'X ivmesi', en: 'Acceleration X' }, unit: 'g', unitSymbol: 'g', min: -16, max: 16 },
  accelerationY: { name: { tr: 'Y ivmesi', en: 'Acceleration Y' }, unit: 'g', unitSymbol: 'g', min: -16, max: 16 },
  accelerationZ: { name: { tr: 'Z ivmesi', en: 'Acceleration Z' }, unit: 'g', unitSymbol: 'g', min: -16, max: 16, note: 'Yatay duran algılayıcıda 1 g.' },
  rotationX: { name: { tr: 'X dönme hızı', en: 'Rotation X' }, unit: 'deg/s', unitSymbol: '°/s', min: -2000, max: 2000 },
  rotationY: { name: { tr: 'Y dönme hızı', en: 'Rotation Y' }, unit: 'deg/s', unitSymbol: '°/s', min: -2000, max: 2000 },
  rotationZ: { name: { tr: 'Z dönme hızı', en: 'Rotation Z' }, unit: 'deg/s', unitSymbol: '°/s', min: -2000, max: 2000 },
  magneticX: { name: { tr: 'X manyetik alanı', en: 'Magnetic field X' }, unit: 'uT', unitSymbol: 'µT', min: -800, max: 800 },
  magneticY: { name: { tr: 'Y manyetik alanı', en: 'Magnetic field Y' }, unit: 'uT', unitSymbol: 'µT', min: -800, max: 800 },
  magneticZ: { name: { tr: 'Z manyetik alanı', en: 'Magnetic field Z' }, unit: 'uT', unitSymbol: 'µT', min: -800, max: 800 },
  motionDetected: { name: { tr: 'Hareket var', en: 'Motion present' } },
  force: { name: { tr: 'Kuvvet', en: 'Force' }, unit: 'N', unitSymbol: 'N', min: 0, max: 100 },
  load: { name: { tr: 'Yük', en: 'Load' }, unit: 'kg', unitSymbol: 'kg', min: 0, max: 5 },

  /* ---- light */
  flameLevel: { name: { tr: 'Alev şiddeti', en: 'Flame level' }, ...PERCENT, min: 0, max: 100 },
  reflectance: { name: { tr: 'Yüzeyin yansıtması', en: 'Surface reflectance' }, ...PERCENT, min: 0, max: 100, note: 'Beyaz kâğıt 80, siyah bant 5 dolayındadır.' },
  detectionRange: { name: { tr: 'Algılama uzaklığı (trimpot)', en: 'Detection range (trimmer)' }, unit: 'm', unitSymbol: 'm', min: 0.02, max: 0.3 },
  threshold: { name: { tr: 'Eşik (trimpot)', en: 'Threshold (trimmer)' }, ...PERCENT, min: 0, max: 100 },
  red: { name: { tr: 'Kırmızı payı', en: 'Red share' }, ...PERCENT, min: 0, max: 100 },
  green: { name: { tr: 'Yeşil payı', en: 'Green share' }, ...PERCENT, min: 0, max: 100 },
  blue: { name: { tr: 'Mavi payı', en: 'Blue share' }, ...PERCENT, min: 0, max: 100 },
  remoteKey: {
    name: { tr: 'Kumanda tuşu', en: 'Remote key' },
    choices: ['none', 'CH-', 'CH', 'CH+', 'PREV', 'NEXT', 'PLAY', 'VOL-', 'VOL+', 'EQ', '0', '100+', '200+', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    note: 'none: hiçbir tuşa basılmıyor.',
  },

  /* ---- temperatures away from the sensor */
  objectTemperature: { name: { tr: 'Cismin sıcaklığı', en: 'Object temperature' }, ...CELSIUS, min: -70, max: 380 },
  probeTemperature: { name: { tr: 'Isılçift ucu sıcaklığı', en: 'Thermocouple tip temperature' }, ...CELSIUS, min: -200, max: 1350 },

  /* ---- body and cards */
  fingerPresent: { name: { tr: 'Parmak algılayıcıda', en: 'Finger on the sensor' } },
  heartRate: { name: { tr: 'Nabız', en: 'Heart rate' }, unit: 'bpm', unitSymbol: 'vuru/dk', min: 30, max: 220 },
  bloodOxygen: { name: { tr: 'Kan oksijeni', en: 'Blood oxygen' }, ...PERCENT, min: 70, max: 100 },
  cardPresent: { name: { tr: 'Kart okuyucuda', en: 'Card at the reader' } },
  cardNumber: { name: { tr: 'Kart numarası', en: 'Card number' }, min: 1, max: 9 },

  /* ---- radio links and position */
  linked: { name: { tr: 'Bağlantı kurulu', en: 'Link established' } },
  signalQuality: { name: { tr: 'Şebeke sinyali (CSQ)', en: 'Network signal (CSQ)' }, min: 0, max: 31 },
  incomingCall: { name: { tr: 'Gelen arama', en: 'Incoming call' } },
  linkRssi: { name: { tr: 'Alınan sinyal gücü', en: 'Received signal strength' }, unit: 'dBm', unitSymbol: 'dBm', min: -140, max: 0 },
  latitude: { name: { tr: 'Enlem', en: 'Latitude' }, unit: 'deg', unitSymbol: '°', min: -90, max: 90 },
  longitude: { name: { tr: 'Boylam', en: 'Longitude' }, unit: 'deg', unitSymbol: '°', min: -180, max: 180 },
  altitude: { name: { tr: 'Yükseklik', en: 'Altitude' }, unit: 'm', unitSymbol: 'm', min: -100, max: 9000 },
  speed: { name: { tr: 'Hız', en: 'Speed' }, unit: 'km/h', unitSymbol: 'km/sa', min: 0, max: 1000 },
  course: { name: { tr: 'Gidiş yönü', en: 'Course' }, unit: 'deg', unitSymbol: '°', min: 0, max: 360 },
  satellites: { name: { tr: 'Görülen uydu', en: 'Satellites in view' }, min: 0, max: 12 },

  /* ---- controls */
  pressed: { name: { tr: 'Basılı', en: 'Pressed' } },
  touched: { name: { tr: 'Dokunuluyor', en: 'Touched' } },
  angle: { name: { tr: 'Mil açısı', en: 'Shaft angle' }, unit: 'deg', unitSymbol: '°', min: -3600, max: 3600 },
  x: { name: { tr: 'X ekseni', en: 'X axis' }, unit: 'ratio', min: -1, max: 1, note: '−1: sol uç, 0: orta, 1: sağ uç.' },
  y: { name: { tr: 'Y ekseni', en: 'Y axis' }, unit: 'ratio', min: -1, max: 1, note: '−1: alt uç, 0: orta, 1: üst uç.' },
  key: {
    name: { tr: 'Basılı tuş', en: 'Pressed key' },
    choices: ['none', '1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'],
    note: 'none: hiçbir tuşa basılmıyor.',
  },

  /* ---- sound */
  soundLevel: { name: { tr: 'Ses düzeyi', en: 'Sound level' }, unit: 'dB', unitSymbol: 'dB', min: 0, max: 130 },
  soundFrequency: { name: { tr: 'Ses frekansı', en: 'Sound frequency' }, unit: 'Hz', unitSymbol: 'Hz', min: 20, max: 20000, model: 'frequency' },

  /* ---- settings of converters and drivers */
  outputVoltage: { name: { tr: 'Çıkış gerilimi (trimpot)', en: 'Output voltage (trimmer)' }, unit: 'V', unitSymbol: 'V', min: 0.8, max: 37 },
  currentLimit: { name: { tr: 'Akım sınırı (trimpot)', en: 'Current limit (trimmer)' }, unit: 'A', unitSymbol: 'A', min: 0.05, max: 2.5, note: 'Sürücünün bir sargıya vereceği en büyük akım.' },
  chargeCurrent: { name: { tr: 'Şarj akımı (R_PROG)', en: 'Charge current (R_PROG)' }, unit: 'A', unitSymbol: 'A', min: 0.05, max: 1.2 },
  conversion: {
    name: { tr: 'Dönüştürücü benzetimi', en: 'Converter simulation' },
    choices: ['averaged', 'switching'],
    note: 'averaged: anahtarlama döneminin ortalaması (hızlı). switching: her anahtarlama ayrı ayrı (bobin dalgalanması görünür, yavaş).',
  },

  /* ---- values of a series part */
  wiperStart: { name: { tr: 'Başlangıç konumu', en: 'Start position' }, ...PERCENT, min: 0, max: 100, startValue: true },
  clockSet: {
    name: { tr: 'Saat önceden ayarlı', en: 'Clock already set' },
    note: 'Kapalıyken parça kutudan çıktığı gibidir: saati kod ayarlar. Açıkken takvim 2026-01-01 12:00:00 anından yürür.',
    startValue: true,
  },
};
