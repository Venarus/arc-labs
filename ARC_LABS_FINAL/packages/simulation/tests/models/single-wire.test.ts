/** Tek telli algılayıcılar: DHT11/DHT22, DS18B20 ve kızılötesi uzaktan kumanda alıcısı gerçek Arduino programlarıyla okunur. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';

/** DHT ailesini kütüphanesiz okuyan program: darbe süreleri `pulseIn` ile ölçülür. */
const DHT_READER = (startMs: number, rounds = 1) => `
byte frame[5];
bool readFrame() {
  pinMode(2, OUTPUT); digitalWrite(2, LOW); delay(${startMs});
  pinMode(2, INPUT_PULLUP);
  if (pulseIn(2, HIGH, 1000) == 0) return false;   // hattın bırakılmasıyla yanıt arasındaki süre
  for (int i = 0; i < 40; i++) {
    unsigned long high = pulseIn(2, HIGH, 1000);
    if (high == 0) return false;
    frame[i / 8] = (frame[i / 8] << 1) | (high > 45 ? 1 : 0);
  }
  return (byte)(frame[0] + frame[1] + frame[2] + frame[3]) == frame[4];
}
void setup() {
  Serial.begin(115200);
  for (int round = 0; round < ${rounds}; round++) {
    delay(1100);
    if (!readFrame()) { Serial.println("hata"); continue; }
    for (int i = 0; i < 4; i++) { Serial.print(frame[i]); Serial.print(' '); }
    Serial.println();
  }
}
void loop() {}`;

const surroundings = (values: Record<string, number>) => ({ environment: { components: { U2: values } } });

describe('DHT11 ve DHT22', () => {
  it('dht11 tam sayı nem ve sıcaklık gönderir, sağlama toplamı tutar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(DHT_READER(20), { D2: 'data' }),
      U2: ['dht11', { vdd: 'vcc', data: 'data', gnd: '0' }, { humidity: 61, linePullUp: 10_000 }],
    }).tran(1.2, {}, surroundings({ temperatureC: 24 }));
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['61 0 24 0 ']);
  });

  it('dht22 onda bir çözünürlükte ve eksi sıcaklıkta doğru kodlar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(DHT_READER(2, 2), { D2: 'data' }),
      U2: ['dht22', { vdd: 'vcc', data: 'data', gnd: '0' }, { humidity: 65.2, linePullUp: 10_000 }],
    }).tran(2.4, {}, surroundings({ temperatureC: -10.1 }));
    expect(problems(run)).toEqual([]);
    // 652 = 0x028C; −10,1 °C = işaret biti + 101.
    expect(serialOf(run)).toEqual(['2 140 128 101 ', '2 140 128 101 ']);
  });

  it('beslemesiz algılayıcı yanıt vermez', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(DHT_READER(20), { D2: 'data' }),
      U2: ['dht11', { data: 'data', gnd: '0' }, {}],
    }).tran(1.2);
    expect(serialOf(run)).toEqual(['hata']);
  });
});

describe('DS18B20', () => {
  const ONE_WIRE = `
void low(int us) { pinMode(2, OUTPUT); digitalWrite(2, LOW); delayMicroseconds(us); pinMode(2, INPUT); }
bool resetBus() { low(480); delayMicroseconds(70); bool present = !digitalRead(2); delayMicroseconds(410); return present; }
void writeByte(byte value) {
  for (int i = 0; i < 8; i++) {
    if (value & (1 << i)) { low(8); delayMicroseconds(60); }
    else { low(65); delayMicroseconds(8); }
  }
}
byte readByte() {
  byte value = 0;
  for (int i = 0; i < 8; i++) {
    low(3); delayMicroseconds(9);
    if (digitalRead(2)) value |= 1 << i;
    delayMicroseconds(55);
  }
  return value;
}
void setup() {
  Serial.begin(115200);
  if (!resetBus()) { Serial.println("yok"); return; }
  writeByte(0xCC); writeByte(0x44);
  delay(760);
  resetBus(); writeByte(0xCC); writeByte(0xBE);
  byte low8 = readByte();
  int raw = (readByte() << 8) | low8;
  Serial.println(raw);
}
void loop() {}`;

  it.each([[25.0625, 401], [-10.125, -162], [85, 1360]])('%f °C → ham değer %i', (temperatureC, raw) => {
    const run = bench({
      V1: dc('vcc', 5),
      R1: r('dq', 'vcc', 4700),
      U1: uno(ONE_WIRE, { D2: 'dq' }),
      U2: ['ds18b20', { vdd: 'vcc', dq: 'dq', gnd: '0' }, {}],
    }).tran(0.8, {}, surroundings({ temperatureC }));
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual([String(raw)]);
  });

  it('hatta algılayıcı yoksa varlık darbesi görülmez', () => {
    const run = bench({ V1: dc('vcc', 5), R1: r('dq', 'vcc', 4700), U1: uno(ONE_WIRE, { D2: 'dq' }) }).tran(10e-3);
    expect(serialOf(run)).toEqual(['yok']);
  });
});

describe('ir-remote-receiver', () => {
  /** NEC çerçevesini düşük/yüksek sürelerinden çözen program. */
  const NEC = `
void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  while (pulseIn(2, LOW, 200000) < 8000) {}
  // Hat şu an 4,5 ms'lik boşlukta: pulseIn süren darbenin bitmesini bekler, ilk ölçtüğü ilk bittir.
  unsigned long code = 0;
  for (int i = 0; i < 32; i++) {
    unsigned long space = pulseIn(2, HIGH, 10000);
    code |= (unsigned long)(space > 1000 ? 1 : 0) << i;
  }
  Serial.println(code, HEX);
}
void loop() {}`;

  it('basılan tuşun NEC kodunu etkin düşük çıkıştan gönderir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(NEC, { D2: 'out' }),
      U2: ['ir-remote-receiver', { vs: 'vcc', gnd: '0', out: 'out' }, { remoteKey: 'none', remoteAddress: 0 }],
    }).tran(0.15, { events: [{ time: 20e-3, componentId: 'U2', state: { remoteKey: '5' } }] });
    expect(problems(run)).toEqual([]);
    // Küçük kumandanın "5" tuşu: adres 0x00FF, komut 0x1C, tümleyeni 0xE3.
    expect(serialOf(run)).toEqual(['E31CFF00']);
  });

  it('tuşa basılmadıkça çıkış yüksekte bekler', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U2: ['ir-remote-receiver', { vs: 'vcc', gnd: '0', out: 'out' }, {}],
      RL: r('out', '0', 1e6),
    }).tran(5e-3);
    expect(run.at('v(out)', 4e-3)).toBeGreaterThan(4);
    expect(stateOf(run, 'U2').powered).toBe(true);
  });
});
