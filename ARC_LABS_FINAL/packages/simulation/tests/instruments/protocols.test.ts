/** Çözücüler: elle kurulan dalgalar ve gerçek bir kartın hatları. */
import { describe, expect, it } from 'vitest';
import { captureLogicAnalyzer } from '../../src/instruments/logicAnalyzer.ts';
import { decodeI2c, decodeSpi, decodeUart, guessBaud, type LineTrace } from '../../src/instruments/protocols.ts';
import { bench } from '../helpers/bench.ts';

/** [süre, seviye] adımlarından bir hat. */
function wave(initial: 0 | 1, changes: readonly (readonly [number, 0 | 1])[]): LineTrace {
  return { initial: String(initial), times: changes.map(([time]) => time), states: changes.map(([, level]) => String(level)) };
}

/** Bir baytı UART olarak yazar (8N1). */
function uart(text: string, baud: number, start = 0): LineTrace {
  const changes: [number, 0 | 1][] = [];
  let time = start;
  let level: 0 | 1 = 1;
  const put = (next: 0 | 1): void => {
    if (next !== level) changes.push([time, next]);
    level = next;
    time += 1 / baud;
  };
  for (const character of text) {
    put(0);
    for (let bit = 0; bit < 8; bit++) put(((character.charCodeAt(0) >> bit) & 1) as 0 | 1);
    put(1);
  }
  return wave(1, changes);
}

describe('UART', () => {
  it('metni ve hızı okur', () => {
    const line = uart('Merhaba', 9600, 1e-3);
    expect(guessBaud(line)).toBe(9600);
    const [transfer] = decodeUart(line, { baud: 9600 });
    expect(transfer?.frames.map((frame) => String.fromCharCode(frame.value as number)).join('')).toBe('Merhaba');
    expect(transfer?.frames.some((frame) => frame.broken)).toBe(false);
  });

  it('yanlış hızda bozuk karakterleri işaretler', () => {
    const frames = decodeUart(uart('UU00', 19200), { baud: 4800 }).flatMap((transfer) => transfer.frames);
    expect(frames.map((frame) => String.fromCharCode(frame.value as number)).join('')).not.toBe('UU00');
  });
});

/** I²C ve SPI için saatli dalga üretir. */
class Bus {
  time = 0;
  readonly a: [number, 0 | 1][] = [];
  readonly b: [number, 0 | 1][] = [];
  data(level: 0 | 1): void {
    this.time += 1;
    this.a.push([this.time, level]);
  }
  clock(level: 0 | 1): void {
    this.time += 1;
    this.b.push([this.time, level]);
  }
  bit(level: 0 | 1): void {
    this.data(level);
    this.clock(1);
    this.clock(0);
  }
  byte(value: number, acknowledge?: 0 | 1): void {
    for (let bit = 7; bit >= 0; bit--) this.bit(((value >> bit) & 1) as 0 | 1);
    if (acknowledge !== undefined) this.bit(acknowledge);
  }
}

describe('I²C', () => {
  it('adresi, yönü, veriyi ve onayları okur; yinelenen START iletiyi bölmez', () => {
    const bus = new Bus();
    bus.data(0);
    bus.clock(0);
    bus.byte((0x68 << 1) | 0, 0);
    bus.byte(0x3b, 0);
    bus.data(1);
    bus.clock(1);
    bus.data(0);
    bus.clock(0);
    bus.byte((0x68 << 1) | 1, 0);
    bus.byte(0xa5, 1);
    bus.data(0);
    bus.clock(1);
    bus.data(1);
    const transfers = decodeI2c(wave(1, bus.a), wave(1, bus.b));
    expect(transfers).toHaveLength(1);
    expect(transfers[0]?.frames.map(({ kind, value, read, acknowledged }) => [kind, value, read, acknowledged])).toEqual([
      ['start', undefined, undefined, undefined],
      ['address', 0x68, false, true],
      ['data', 0x3b, undefined, true],
      ['repeated-start', undefined, undefined, undefined],
      ['address', 0x68, true, true],
      ['data', 0xa5, undefined, false],
      ['stop', undefined, undefined, undefined],
    ]);
  });
});

describe('SPI', () => {
  it('seçme hattı ile iletileri ayırır, iki yönü birlikte okur', () => {
    const bus = new Bus();
    const cs: [number, 0 | 1][] = [[0.5, 0]];
    bus.byte(0x9f);
    bus.byte(0x00);
    cs.push([bus.time + 0.5, 1], [bus.time + 5, 0]);
    bus.time += 6;
    bus.byte(0x42);
    const line = wave(0, bus.a);
    const transfers = decodeSpi({ sck: wave(0, bus.b), mosi: line, miso: line, cs: wave(1, cs) });
    expect(transfers.map((transfer) => transfer.frames.map((frame) => [frame.value, frame.reply]))).toEqual([[[0x9f, 0x9f], [0, 0]], [[0x42, 0x42]]]);
  });

  it('seçme hattı yokken uzun boşlukla ayırır', () => {
    const bus = new Bus();
    bus.byte(1);
    bus.time += 400;
    bus.byte(2);
    expect(decodeSpi({ sck: wave(0, bus.b), mosi: wave(0, bus.a) }).map((transfer) => transfer.frames[0]?.value)).toEqual([1, 2]);
  });
});

describe('Kartın kendi hatları', () => {
  it('Uno\'nun Wire ve Serial çıkışı kaydedilen kenarlardan okunur', () => {
    const run = bench({
      U1: [
        'arduino-uno',
        { GND: '0', '5V': 'vcc', A4: 'sda', A5: 'scl', D1: 'tx' },
        { sketch: '#include <Wire.h>\nvoid setup() { Serial.begin(115200); Serial.print("Merhaba"); Wire.begin(); Wire.beginTransmission(0x27); Wire.write(0xA5); Wire.endTransmission(); }\nvoid loop() {}' },
      ],
      R1: ['resistor', { a: 'vcc', b: 'sda' }, { resistance: 4700 }],
      R2: ['resistor', { a: 'vcc', b: 'scl' }, { resistance: 4700 }],
      R3: ['resistor', { a: 'tx', b: '0' }, { resistance: 1e5 }],
    }).tran(0.004);
    const traces = run.output.waveforms?.digital ?? [];
    const line = (pin: string): LineTrace => {
      const trace = traces.find((entry) => entry.id.includes(pin) && !entry.id.endsWith(':in)'));
      if (!trace) throw new Error(`Kayıt yok: ${pin} (${traces.map((entry) => entry.id).join(', ')})`);
      const capture = captureLogicAnalyzer(run.output as unknown as Parameters<typeof captureLogicAnalyzer>[0], { channels: [trace.id] });
      return capture.channels[0] as LineTrace;
    };
    const [transfer] = decodeI2c(line('A4'), line('A5'));
    expect(transfer?.frames[1]).toMatchObject({ kind: 'address', value: 0x27, read: false, acknowledged: false });
    const text = decodeUart(line('D1'), { baud: 115200 }).flatMap((entry) => entry.frames.map((frame) => String.fromCharCode(frame.value as number)));
    expect(text.join('')).toBe('Merhaba');
  });
});
