/** Defter kitaplıkları gerçek parça modelleriyle birlikte: algılayıcılar, girişler ve tuş takımı. */

import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';

const AT = (id: string, temperatureC: number) => ({ environment: { components: { [id]: { temperatureC } } } });

describe('DHT kitaplığı', () => {
  const sketch = (type: string): string => `
#include <DHT.h>
DHT dht(2, ${type});
void setup() {
  Serial.begin(115200);
  dht.begin();
  delay(1500);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) { Serial.println("yok"); return; }
  Serial.println(t);
  Serial.println(h);
  Serial.println(dht.computeHeatIndex(t, h, false));
}
void loop() {}`;

  it('DHT22 çerçevesini okur; ısı indeksi hesaplanır', () => {
    const run = bench({ V1: dc('vcc', 5), U1: uno(sketch('DHT22'), { D2: 'data' }), U2: ['dht22', { vdd: 'vcc', gnd: '0', data: 'data' }, { humidity: 62.5 }], R1: r('vcc', 'data', 10e3) }).tran(
      1.7,
      {},
      AT('U2', 23.4),
    );
    expect(problems(run)).toEqual([]);
    // 74,12 °F için yalın bağıntı: ½·(T + 61 + 1,2·(T − 68) + 0,094·RH) = 74,17 °F = 23,43 °C.
    expect(serialOf(run)).toEqual(['23.40', '62.50', '23.43']);
  });

  it('DHT11 tam sayı çözünürlükle, sıfırın altını işaretiyle verir', () => {
    const run = bench({ V1: dc('vcc', 5), U1: uno(sketch('DHT11'), { D2: 'data' }), U2: ['dht11', { vdd: 'vcc', gnd: '0', data: 'data' }, { humidity: 40 }], R1: r('vcc', 'data', 10e3) }).tran(
      1.7,
      {},
      AT('U2', 31),
    );
    expect(serialOf(run).slice(0, 2)).toEqual(['31.00', '40.00']);
  });

  it('hatta algılayıcı yoksa NaN döner', () => {
    const run = bench({ V1: dc('vcc', 5), U1: uno(sketch('DHT22'), { D2: 'data' }), R1: r('vcc', 'data', 10e3) }).tran(1.6);
    expect(serialOf(run)).toEqual(['yok']);
  });
});

describe('OneWire ve DallasTemperature', () => {
  const SKETCH = `
#include <OneWire.h>
#include <DallasTemperature.h>
OneWire hat(4);
DallasTemperature sensorler(&hat);
void setup() {
  Serial.begin(115200);
  sensorler.begin();
  Serial.println(sensorler.getDeviceCount());
  sensorler.setResolution(9);
  sensorler.requestTemperatures();
  Serial.println(sensorler.getTempCByIndex(0), 1);
  DeviceAddress adres;
  Serial.println(sensorler.getAddress(adres, 0) ? adres[0] : 0, HEX);
  Serial.println(sensorler.getResolution(adres));
}
void loop() {}`;

  it('hattaki iki DS18B20 bulunur ve sıcaklık okunur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(SKETCH, { D4: 'dq' }),
      U2: ['ds18b20', { vdd: 'vcc', gnd: '0', dq: 'dq' }],
      U3: ['ds18b20', { vdd: 'vcc', gnd: '0', dq: 'dq' }],
      R1: r('vcc', 'dq', 4.7e3),
    }).tran(0.35, {}, { environment: { components: { U2: { temperatureC: 27.5 }, U3: { temperatureC: 27.5 } } } });
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['2', '27.5', '28', '9']);
  });

  it('çekme direnci unutulursa aygıt bulunamaz', () => {
    const run = bench({ V1: dc('vcc', 5), U1: uno(SKETCH, { D4: 'dq' }), U2: ['ds18b20', { vdd: 'vcc', gnd: '0', dq: 'dq' }] }).tran(0.1);
    expect(serialOf(run).slice(0, 2)).toEqual(['0', '-127.0']);
  });
});

describe('HX711 ve NewPing', () => {
  it('köprü geriliminden dara ve ölçekle ağırlık hesaplar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <HX711.h>
HX711 terazi;
void setup() {
  Serial.begin(115200);
  terazi.begin(3, 2);
  terazi.set_offset(0);
  Serial.println(terazi.read());
  terazi.set_scale(1000);
  Serial.println(terazi.get_units(2), 1);
}
void loop() {}`,
        { D3: 'dout', D2: 'sck' },
      ),
      U2: ['hx711-module', { vcc: 'vcc', gnd: '0', ep: 'ep', en: '0', inap: 'ap', inan: 'an', dout: 'dout', pd_sck: 'sck' }],
      // Uyarma geriliminin yarısı ± 2,5 mV: köprü çıkışı 5 mV.
      R1: r('ep', 'ap', 998.84),
      R2: r('ap', '0', 1000),
      R3: r('ep', 'an', 1000),
      R4: r('an', '0', 998.84),
    }).tran(1.2);
    expect(problems(run)).toEqual([]);
    const [raw, units] = serialOf(run).map(Number) as [number, number];
    const bridge = run.at('v(ap)', 1) - run.at('v(an)', 1);
    // Kazanç 128: tam ölçek ±0,5·AVDD/128.
    expect(raw / (128 * bridge * 2 ** 24 / run.at('v(ep)', 1))).toBeCloseTo(1, 2);
    expect(units).toBeCloseTo(raw / 1000, -1);
  });

  it('NewPing uzaklığı santimetre olarak verir, sınırın ötesinde 0 döner', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <NewPing.h>
NewPing sonar(9, 10, 200);
NewPing yakin(9, 10, 50);
void setup() { Serial.begin(115200); Serial.println(sonar.ping_cm()); delay(30); Serial.println(yakin.ping_cm()); delay(30); Serial.println(sonar.ping_median(3) > 5000); }
void loop() {}`,
        { D9: 'trig', D10: 'echo' },
      ),
      U2: ['ultrasonic-hc-sr04', { vcc: 'vcc', gnd: '0', trig: 'trig', echo: 'echo' }],
    }).tran(0.25, {}, { environment: { components: { U2: { distanceM: 1.2 } } } });
    expect(problems(run)).toEqual([]);
    const [far, limited, median] = serialOf(run) as [string, string, string];
    expect(Number(far)).toBeGreaterThanOrEqual(120);
    expect(Number(far)).toBeLessThanOrEqual(124);
    expect(limited).toBe('0');
    expect(median).toBe('1');
  });
});

describe('IRremote', () => {
  it('yeni ve eski arayüz aynı tuşu tanır; basılı tutma yineleme olarak gelir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <IRremote.h>
IRrecv eski(12);
decode_results sonuc;
void setup() { Serial.begin(115200); IrReceiver.begin(11, ENABLE_LED_FEEDBACK); eski.enableIRIn(); }
void loop() {
  if (IrReceiver.decode()) {
    if (IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT) Serial.println("tekrar");
    else { Serial.println(IrReceiver.decodedIRData.command, HEX); Serial.println(IrReceiver.decodedIRData.decodedRawData, HEX); }
    IrReceiver.resume();
  }
  if (eski.decode(&sonuc)) {
    if (sonuc.value != 0xFFFFFFFF) Serial.println(sonuc.value, HEX);
    eski.resume();
  }
}`,
        { D11: 'ir', D12: 'ir' },
      ),
      U2: ['ir-remote-receiver', { vs: 'vcc', gnd: '0', out: 'ir' }, {}, { remoteKey: 'none' }],
    }).tran(0.25, { events: [{ time: 20e-3, componentId: 'U2', state: { remoteKey: 'CH-' } }] });
    expect(problems(run)).toEqual([]);
    const lines = serialOf(run);
    expect(lines.slice(0, 3)).toEqual(['45', 'BA45FF00', 'FFA25D']);
    expect(lines.slice(3)).toContain('tekrar');
  });
});

describe('Encoder ve düğme kitaplıkları', () => {
  it('Encoder dört kat çözünürlükle sayar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno('#include <Encoder.h>\nEncoder kol(2, 3);\nvoid setup() { Serial.begin(115200); delay(40); Serial.println(kol.read()); }\nvoid loop() {}', { D2: 'clk', D3: 'dt' }),
      U2: ['encoder-module', { vcc: 'vcc', gnd: '0', clk: 'clk', dt: 'dt', sw: 'sw' }, {}, { angle: 0 }],
      RS: r('sw', 'vcc', 10e3),
    }).tran(50e-3, { events: Array.from({ length: 12 }, (_, index) => ({ time: (5 + 2 * index) * 1e-3, componentId: 'U2', state: { angle: (index + 1) * 4.5 } })) });
    expect(problems(run)).toEqual([]);
    // 12 adım × 4,5° = 54° → 20 darbe/tur ile 3 darbe, 12 kenar.
    expect(Math.abs(Number(serialOf(run)[0]))).toBe(12);
  });

  it('Bounce2 ve ezButton sıçramayı tek basış sayar', () => {
    const press = [10, 10.4, 10.7, 11, 40].map((ms, index) => ({ time: ms * 1e-3, componentId: 'S1', state: { pressed: index % 2 === 0 && index < 4 } }));
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <Bounce2.h>
#include <ezButton.h>
Bounce2::Button dugme = Bounce2::Button();
ezButton kolay(3);
int basis = 0;
void setup() { Serial.begin(115200); dugme.attach(2, INPUT_PULLUP); dugme.interval(5); dugme.setPressedState(LOW); kolay.setDebounceTime(5); }
void loop() {
  dugme.update();
  kolay.loop();
  if (dugme.pressed()) basis++;
  if (millis() == 80) { Serial.println(basis); Serial.println(kolay.getCount()); delay(100); }
}`,
        { D2: 'sw', D3: 'sw' },
      ),
      S1: ['push-button', { a: 'sw', b: '0' }],
    }).tran(0.09, { events: [...press.slice(0, 3), { time: 45e-3, componentId: 'S1', state: { pressed: false } }] });
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['1', '1']);
  });
});

describe('Keypad ve SevSeg', () => {
  it('Keypad tuş takımını tarar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <Keypad.h>
char tuslar[4][4] = { {'1','2','3','A'}, {'4','5','6','B'}, {'7','8','9','C'}, {'*','0','#','D'} };
byte satir[4] = {9, 8, 7, 6};
byte sutun[4] = {5, 4, 3, 2};
Keypad takim = Keypad(makeKeymap(tuslar), satir, sutun, 4, 4);
void setup() { Serial.begin(115200); }
void loop() { char tus = takim.getKey(); if (tus) Serial.println(tus); }`,
        { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4' },
      ),
      U2: ['keypad-matrix', { r1: 'r1', r2: 'r2', r3: 'r3', r4: 'r4', c1: 'c1', c2: 'c2', c3: 'c3', c4: 'c4' }],
    }).tran(0.2, {
      events: [
        { time: 30e-3, componentId: 'U2', state: { key: '5' } },
        { time: 80e-3, componentId: 'U2', state: { key: 'none' } },
        { time: 120e-3, componentId: 'U2', state: { key: '#' } },
      ],
    });
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['5', '#']);
  });

  it('SevSeg dört haneyi tarayarak yazar', () => {
    const segments = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `
#include <SevSeg.h>
SevSeg ekran;
void setup() {
  byte haneler[] = {10, 11, 12, 13};
  byte parcalar[] = {2, 3, 4, 5, 6, 7, 8, 9};
  ekran.begin(COMMON_CATHODE, 4, haneler, parcalar, true, false, false, false);
  ekran.setNumber(1234, 1);
}
void loop() { ekran.refreshDisplay(); }`,
        { ...Object.fromEntries(segments.map((name, index) => [`D${index + 2}`, `s${name}`])), D10: 'g1', D11: 'g2', D12: 'g3', D13: 'g4' },
      ),
      ...Object.fromEntries(segments.map((name) => [`R${name}`, r(`s${name}`, `n${name}`, 330)])),
      U2: ['seven-segment-4', { ...Object.fromEntries(segments.map((name) => [name, `n${name}`])), dig1: 'g1', dig2: 'g2', dig3: 'g3', dig4: 'g4' }, { commonType: 'cathode' }],
    }).tran(0.12);
    expect(problems(run)).toEqual([]);
    expect(String(stateOf(run, 'U2').characters).trim()).toBe('123.4');
  });
});
