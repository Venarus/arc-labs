/** MicroPython programları gerçek devrelerde: bacaklar, PWM, ADC, kesme, veri yolları, algılayıcılar, ekranlar ve ağ. */
import { describe, expect, it } from 'vitest';
import { checkBoardSketch, sketchBoardInfo } from '../../src/sketch/editor.ts';
import type { NetworkReport } from '../../src/sketch/network.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';

const PICO = 'raspberry-pi-pico';
const r = (a: string, b: string, resistance: number): BenchPart => ['resistor', { a, b }, { resistance }];
interface Event {
  time: number;
  id?: string;
  state: Record<string, unknown>;
}

/** Programı kartta çalıştırır; seri çıkışı, durumu ve gerilimleri verir. */
function board(sketch: string, until: number, parts: Record<string, BenchPart> = {}, { model = PICO, pins = {}, events = [], step = 1e-3, environment }: { model?: string; pins?: Record<string, string>; events?: Event[]; step?: number; environment?: object } = {}) {
  expect(checkBoardSketch(model, sketch)).toEqual([]);
  const run = bench({ U1: [model, { gnd: '0', ...pins }, { sketch }], ...parts }).tran(until, { timeStep: step, events: events.map(({ time, id = 'U1', state }) => ({ time, componentId: id, state })) } as never, environment ? ({ environment } as never) : undefined);
  const state = run.output.snapshot?.components.U1?.state as Record<string, unknown>;
  const visual = (id: string) => run.output.snapshot?.components[id]?.visual as Record<string, any> | undefined;
  return { run, state, visual, serial: String(state.serialOutput ?? '').replace(/\r\n/g, '\n'), fault: String(state.programError ?? '') };
}

describe('MicroPython: bacaklar', () => {
  it('yanıp sönen LED ve toggle, 3,3 V düzeyinde', () => {
    const { run, fault } = board(`from machine import Pin
import time
led = Pin(15, Pin.OUT)
while True:
    led.on()
    time.sleep(0.1)
    led.toggle()
    time.sleep_ms(100)
`, 0.5, { R1: r('led', '0', 1000) }, { pins: { gp15: 'led' } });
    expect(fault).toBe('');
    expect([0.05, 0.15, 0.25, 0.35].map((time) => Math.round(run.at('v(led)', time)))).toEqual([3, 0, 3, 0]);
  });

  it('çekme dirençli düğme okunur; kart LED adıyla da açılır', () => {
    const { serial, state } = board(`from machine import Pin
import time
dugme = Pin(14, Pin.IN, Pin.PULL_UP)
led = Pin("LED", Pin.OUT)
for i in range(3):
    print(dugme.value(), dugme())
    led.value(not dugme.value())
    time.sleep_ms(20)
`, 0.08, { S1: ['push-button', { a: 'd', b: '0' }, { pressed: false }] }, { pins: { gp14: 'd' }, events: [{ time: 0.03, id: 'S1', state: { pressed: true } }] });
    expect(serial).toBe('1 1\n1 1\n0 0\n');
    expect(state.led).toBe(1);
  });

  it('kesme: düşen kenar sayılır, işlev ana döngüyü keser', () => {
    const { serial, fault } = board(`from machine import Pin
import time
sayi = 0
def basildi(p):
    global sayi
    sayi += 1
    print("kesme", p.value(), sayi)
d = Pin(14, Pin.IN, Pin.PULL_UP)
d.irq(trigger=Pin.IRQ_FALLING, handler=basildi)
time.sleep_ms(80)
print("toplam", sayi)
`, 0.1, { S1: ['push-button', { a: 'd', b: '0' }, { pressed: false }] }, { pins: { gp14: 'd' }, events: [0.02, 0.05].flatMap((time) => [{ time, id: 'S1', state: { pressed: true } }, { time: time + 0.01, id: 'S1', state: { pressed: false } }]) });
    expect(fault).toBe('');
    expect(serial).toBe('kesme 0 1\nkesme 0 2\ntoplam 2\n');
  });

  it('PWM: doluluk ve frekans; duty ESP32\'de 0–1023', () => {
    const pico = board(`from machine import Pin, PWM
p = PWM(Pin(15))
p.freq(1000)
p.duty_u16(16384)
print(p.freq(), p.duty_u16(), p.duty_ns())
`, 0.02, { R1: r('o', 'f', 1000), C1: ['capacitor', { a: 'f', b: '0' }, { capacitance: 4.7e-6 }] }, { pins: { gp15: 'o' }, step: 2e-5 });
    expect(pico.serial).toBe('1000 16384 250004\n');
    expect(pico.run.at('v(f)', 0.0199)).toBeGreaterThan(0.6);
    expect(pico.run.at('v(f)', 0.0199)).toBeLessThan(1);
    const esp = board('from machine import Pin, PWM\np = PWM(Pin(4), freq=2000, duty=512)\nprint(p.duty(), p.duty_u16(), p.freq())\n', 0.005, { R1: r('o', '0', 1000) }, { model: 'esp32', pins: { gpio4: 'o' } });
    expect(esp.serial).toBe('512 32800 2000\n');
  });

  it('ADC: Pico 16 bit; ESP32\'de zayıflatma ayarlanmazsa 1,1 V\'ta doyar', () => {
    const divider = { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 1.65 }] as BenchPart };
    const pico = board('from machine import ADC\na = ADC(26)\nprint(a.read_u16(), ADC(0).read_u16(), ADC(4).read_u16())\n', 0.005, divider, { pins: { gp26: 'v' } });
    const [direct, channel, inner] = pico.serial.trim().split(' ').map(Number) as [number, number, number];
    expect(direct).toBeGreaterThan(32000);
    expect(direct).toBeLessThan(33500);
    expect(Math.abs(channel - direct)).toBeLessThan(200);
    // Belgelerdeki formül: 27 − (V − 0,706) / 0,001721.
    expect(27 - ((inner * 3.3) / 65535 - 0.706) / 0.001721).toBeCloseTo(27, 0);
    const esp = board('from machine import ADC, Pin\na = ADC(Pin(34))\nprint(a.read())\na.atten(ADC.ATTN_11DB)\nprint(a.read())\n', 0.005, divider, { model: 'esp32', pins: { gpio34: 'v' } });
    const [bare, set] = esp.serial.trim().split('\n').map(Number) as [number, number];
    expect(bare).toBe(4095);
    expect(set).toBeGreaterThan(2000);
    expect(set).toBeLessThan(2100);
  });

  it('Timer: dönemli ve tek atımlık; ana program biterken de çalışır', () => {
    const { serial, fault } = board(`from machine import Timer
n = 0
def tik(t):
    global n
    n += 1
    print(n, end=" ")
    if n == 3: t.deinit()
Timer(period=10, mode=Timer.PERIODIC, callback=tik)
Timer(-1).init(mode=Timer.ONE_SHOT, period=45, callback=lambda t: print("son"))
print("bitti")
`, 0.08);
    expect(fault).toBe('');
    expect(serial).toBe('bitti\n1 2 3 son\n');
  });

  it('bulunmayan bacak ve çıkış olamayan bacak istisnadır', () => {
    expect(board('from machine import Pin\ntry:\n    Pin(99, Pin.OUT)\nexcept ValueError:\n    print("yok")\n', 0.01).serial).toBe('yok\n');
    expect(board('from machine import Pin, ADC\nADC(Pin(3))\n', 0.01).fault).toMatch(/ADC capabilities/);
  });
});

describe('MicroPython: algılayıcılar ve ekranlar', () => {
  it('DHT22', () => {
    const { serial, fault } = board(`import dht, time
from machine import Pin
s = dht.DHT22(Pin(4))
time.sleep(1.2)
s.measure()
print(s.temperature(), s.humidity())
`, 1.4, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 3.3 }], U2: ['dht22', { vdd: 'v', gnd: '0', data: 'd' }, { humidity: 62.5 }], R1: r('v', 'd', 10e3) }, { pins: { gp4: 'd' } });
    expect(fault).toBe('');
    expect(serial).toBe('25.0 62.5\n');
  });

  it('DS18B20: onewire ve ds18x20', () => {
    const { serial, fault } = board(`import onewire, ds18x20, time
from machine import Pin
ds = ds18x20.DS18X20(onewire.OneWire(Pin(5)))
roms = ds.scan()
ds.convert_temp()
time.sleep_ms(750)
print(len(roms), hex(roms[0][0]), ds.read_temp(roms[0]))
`, 0.9, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 3.3 }], U2: ['ds18b20', { vdd: 'v', gnd: '0', dq: 'd' }], R1: r('v', 'd', 4700) }, { pins: { gp5: 'd' } });
    expect(fault).toBe('');
    expect(serial).toBe('1 0x28 25.0\n');
  });

  it('HC-SR04 sürücüsü ve time_pulse_us', () => {
    const { serial, fault } = board(`from hcsr04 import HCSR04
s = HCSR04(trigger_pin=3, echo_pin=2)
print(round(s.distance_cm()))
`, 0.08, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 5 }], U2: ['ultrasonic-hc-sr04', { vcc: 'v', gnd: '0', trig: 't', echo: 'e' }], R1: r('e', 'k', 1000), R2: r('k', '0', 2000) }, { pins: { gp3: 't', gp2: 'k' }, environment: { components: { U2: { distanceM: 0.5 } } } });
    expect(fault).toBe('');
    expect(Number(serial)).toBeGreaterThan(47);
    expect(Number(serial)).toBeLessThan(53);
  });

  it('SSD1306: hat taranır, resim ekranda görünür', () => {
    const { serial, fault, visual } = board(`from machine import Pin, I2C
import ssd1306
i2c = I2C(0, scl=Pin(1), sda=Pin(0), freq=400000)
print([hex(a) for a in i2c.scan()])
oled = ssd1306.SSD1306_I2C(128, 64, i2c)
oled.text("Merhaba", 0, 0)
oled.fill_rect(0, 32, 128, 8, 1)
oled.show()
print(oled.pixel(5, 33), oled.width)
`, 0.2, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 3.3 }], U2: ['oled-ssd1306', { vcc: 'v', gnd: '0', sda: 'sda', scl: 'scl' }], R1: r('v', 'sda', 4700), R2: r('v', 'scl', 4700) }, { pins: { gp0: 'sda', gp1: 'scl' } });
    expect(fault).toBe('');
    expect(serial).toBe("['0x3c']\n1 128\n");
    const bytes = Uint8Array.from(atob(visual('U2')?.screen.data), (letter) => letter.charCodeAt(0));
    const lit = (x: number, y: number): boolean => ((bytes[(y * 128) / 8 + (x >> 3)] as number) & (0x80 >> (x & 7))) !== 0;
    expect([lit(0, 32), lit(127, 39), lit(60, 31), lit(60, 40)]).toEqual([true, true, false, false]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].some((y) => lit(1, y))).toBe(true);
  });

  it('I2cLcd: yazı LCD ekranında görünür', () => {
    const lines = Object.fromEntries(['vss', 'vdd', 'v0', 'rs', 'rw', 'e', 'd4', 'd5', 'd6', 'd7', 'a', 'k'].map((pin) => [pin, `lcd_${pin}`]));
    const { fault, run } = board(`from machine import Pin, I2C
from i2c_lcd import I2cLcd
lcd = I2cLcd(I2C(0, scl=Pin(1), sda=Pin(0)), 0x27, 2, 16)
lcd.putstr("Sicaklik\\n21.5")
`, 0.3, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 5 }], U2: ['lcd-i2c-backpack', { vcc: 'v', gnd: '0', sda: 'sda', scl: 'scl', ...lines }], U3: ['lcd-1602', lines], R1: r('v3', 'sda', 4700), R2: r('v3', 'scl', 4700), V2: ['dc-voltage-source', { pos: 'v3', neg: '0' }, { voltage: 3.3 }] }, { pins: { gp0: 'sda', gp1: 'scl' } });
    expect(fault).toBe('');
    expect(String((run.output.snapshot?.components.U3?.state as Record<string, unknown>).displayText)).toMatch(/^Sicaklik\s*21\.5/);
  });

  it('NeoPixel ve servo', () => {
    const pixels = board(`from machine import Pin
import neopixel
n = neopixel.NeoPixel(Pin(6), 2)
n[0] = (255, 0, 0)
n[1] = (0, 0, 128)
n.write()
print(n[0], len(n))
`, 0.01, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 5 }], U2: ['ws2812b', { vdd: 'v', gnd: '0', din: 'd' }, { leds: 2 }] }, { pins: { gp6: 'd' } });
    expect(pixels.fault).toBe('');
    expect(pixels.serial).toBe('(255, 0, 0) 2\n');
    expect(JSON.stringify(pixels.visual('U2'))).toMatch(/screen|rgb/);
    const servo = board(`from servo import Servo
s = Servo(9)
s.write(135)
`, 0.6, { V1: ['dc-voltage-source', { pos: 'v', neg: '0' }, { voltage: 5 }], M1: ['servo-motor', { vcc: 'v', gnd: '0', signal: 's' }, { pulseMin: 0.5e-3, pulseMax: 2.5e-3 }] }, { pins: { gp9: 's' } });
    expect(servo.fault).toBe('');
    expect(Number((servo.run.output.snapshot?.components.M1?.state as Record<string, number>).angleDeg)).toBeCloseTo(45, -1);
  });

  it('input() seri kapıdan satır satır okur', () => {
    const { serial, fault } = board(`ad = input("Adin? ")
print("Merhaba", ad.upper())
x = int(input())
print(x * 2)
`, 0.3, {}, { events: [{ time: 0.05, state: { serialInput: 'Ada\r\n' } }, { time: 0.1, state: { serialInput: '21\n' } }] });
    expect(fault).toBe('');
    expect(serial).toBe('Adin? Merhaba ADA\n42\n');
  });
});

describe('MicroPython: sanal ağ', () => {
  const CONNECT = `import network, time
w = network.WLAN(network.STA_IF)
w.active(True)
w.connect("ArcLabs", "12345678")
while not w.isconnected():
    time.sleep_ms(50)
print(w.ifconfig()[0])
`;
  const net = (state: Record<string, unknown>): NetworkReport => JSON.parse(String(state.network)) as NetworkReport;

  it('socket ile web sunucusu', () => {
    const { serial, state, fault } = board(`${CONNECT}
import socket
from machine import Pin
led = Pin(15, Pin.OUT)
s = socket.socket()
s.bind(("0.0.0.0", 80))
s.listen(1)
while True:
    c, adres = s.accept()
    istek = c.recv(1024).decode()
    if "GET /ac" in istek: led.on()
    c.send("HTTP/1.1 200 OK\\r\\nContent-Type: text/html\\r\\n\\r\\n")
    c.send("<h1>" + str(led.value()) + "</h1>")
    c.close()
`, 2, { R1: r('led', '0', 1000) }, { model: 'raspberry-pi-pico-w', pins: { gp15: 'led' }, events: [{ time: 1.5, state: { webRequest: '{"id":1,"method":"GET","path":"/"}\n' } }, { time: 1.7, state: { webRequest: '{"id":2,"method":"GET","path":"/ac"}\n' } }] });
    expect(fault).toBe('');
    expect(serial).toBe('192.168.1.42\n');
    expect(net(state).replies.map((reply) => [reply.id, reply.status, reply.type, reply.body])).toEqual([[1, 200, 'text/html', '<h1>0</h1>'], [2, 200, 'text/html', '<h1>1</h1>']]);
  });

  it('urequests ve umqtt.simple', () => {
    const { serial, state, fault } = board(`${CONNECT}
import urequests
from umqtt.simple import MQTTClient
y = urequests.get("http://api.thingspeak.com/update?api_key=A&field1=21.5")
print(y.status_code, y.text)
print(urequests.get("http://api.openweathermap.org/data/2.5/weather?q=Izmir").json()["name"])
try:
    urequests.get("http://yok.test/")
except OSError as e:
    print(e)
def geldi(konu, ileti):
    print(konu, ileti)
m = MQTTClient("kart", "broker.hivemq.com")
m.set_callback(geldi)
m.connect()
m.subscribe(b"ev/lamba")
m.publish("ev/durum", "hazir")
while True:
    m.check_msg()
    time.sleep_ms(10)
`, 2.6, {}, { model: 'esp32', events: [{ time: 2.3, state: { airwaves: '{"online":true,"publish":{"topic":"ev/lamba","text":"1"}}' } }] });
    expect(fault).toBe('');
    expect(serial).toBe("192.168.1.42\n200 1\nIzmir\n[Errno 111] ECONNREFUSED\nb'ev/lamba' b'1'\n");
    expect(net(state).points[0]?.fields).toEqual({ field1: 21.5 });
  });
});

describe('MicroPython: kart ve düzenleyici', () => {
  it('yalnız MicroPython çalıştıran kartlarda; ötekilerde nedeni söylenir', () => {
    expect(checkBoardSketch('arduino-uno', 'from machine import Pin')[0]?.message).toMatch(/MicroPython çalıştırmaz/);
    expect(checkBoardSketch('esp32', 'from machine import Pin\nled = Pin(2, Pin.OUT')[0]).toMatchObject({ line: 2 });
    expect(sketchBoardInfo('arduino-uno')?.python).toBeNull();
    expect(sketchBoardInfo('raspberry-pi-pico')?.python).toEqual(expect.arrayContaining(['machine', 'time', 'ssd1306']));
    expect(sketchBoardInfo('raspberry-pi-pico')?.python).not.toContain('network');
    expect(sketchBoardInfo('raspberry-pi-pico-w')?.python).toContain('network');
  });

  it('hata ayıklayıcı: satırda durur, adımlar, değişkenleri gösterir', () => {
    const sketch = 'import time\ndef kare(x):\n    y = x * x\n    return y\n\nfor i in range(5):\n    k = kare(i)\n    time.sleep_ms(10)\n';
    const debug = (lines: number[], action?: string, serial = 0) => ({ debug: JSON.stringify({ lines, ...(action ? { action } : {}), serial }) });
    const stopped = board(sketch, 0.05, {}, { events: [{ time: 0.015, state: debug([3]) }] });
    const report = JSON.parse(String(stopped.state.debug));
    expect(report).toMatchObject({ halted: true, line: 3, calls: ['kare', '<module>'], stops: [3] });
    expect(report.variables).toEqual(expect.arrayContaining([{ name: 'x', type: 'int', text: '2', number: 2, scope: 'local' }, { name: 'i', type: 'int', text: '2', number: 2, scope: 'global' }]));
    const stepped = JSON.parse(String(board(sketch, 0.06, {}, { events: [{ time: 0.015, state: debug([3]) }, { time: 0.04, state: debug([], 'over', 1) }] }).state.debug));
    expect(stepped).toMatchObject({ halted: true, line: 4 });
    const out = JSON.parse(String(board(sketch, 0.06, {}, { events: [{ time: 0.015, state: debug([3]) }, { time: 0.04, state: debug([], 'out', 1) }] }).state.debug));
    expect(out).toMatchObject({ halted: true, line: 8 });
  });
});
