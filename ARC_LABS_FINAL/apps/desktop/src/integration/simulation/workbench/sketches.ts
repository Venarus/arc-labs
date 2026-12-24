/**
 * Example programs of the code editor. An example is a function of the board: it takes free pins from the
 * board that is really in the circuit, so the same example is right on an Uno, an ESP32 or a Pico. The
 * wiring stands in its first lines. Every example is compiled for every board it is offered for in
 * `apps/desktop/tests/unit/sketch-examples.test.ts`.
 *
 * To add one, append an entry to EXAMPLES; it appears in the menu of the editor for every board that has
 * the pins it asks for.
 */
import type { SketchBoardInfo } from '@notreda/simulation';

export type ExampleGroup = 'start' | 'input' | 'sensor' | 'display' | 'motion' | 'sound' | 'network' | 'python' | 'advanced';

export const EXAMPLE_GROUPS: readonly ExampleGroup[] = ['start', 'input', 'sensor', 'display', 'motion', 'sound', 'network', 'python', 'advanced'];

interface Localized {
  tr: string;
  en: string;
}

interface Kit {
  digital(): string;
  pwm(): string;
  analog(): string;
  /** Picks the text of the interface language. */
  t(tr: string, en: string): string;
  /** Names of the libraries of this board: the ESP8266 calls them differently. */
  wifi: { header: string; server: string; client: string };
  info: SketchBoardInfo;
}

export interface SketchExample {
  id: string;
  group: ExampleGroup;
  name: Localized;
  /** Buses and ports the example uses; their pins are not given to anything else. */
  uses?: readonly ('serial' | 'i2c' | 'spi' | 'led' | 'wifi' | 'python')[];
  build(kit: Kit): { wiring: string[]; code: string };
}

class NotEnoughPins extends Error {}

function kitFor(info: SketchBoardInfo, example: SketchExample, locale: 'tr' | 'en'): Kit {
  const uses = example.uses ?? [];
  const used = new Set<string>();
  const reserve = (...codes: (string | null | undefined)[]): void => {
    for (const code of codes) if (typeof code === 'string') used.add(code);
  };
  if (uses.includes('serial')) {
    const port = info.serialPorts[0];
    if (!port) throw new NotEnoughPins();
    reserve(port.rx, port.tx);
  }
  if (uses.includes('i2c')) {
    if (!info.i2c) throw new NotEnoughPins();
    reserve(info.i2c.sda, info.i2c.scl);
  }
  if (uses.includes('spi')) {
    if (!info.spi) throw new NotEnoughPins();
    reserve(info.spi.ss, info.spi.mosi, info.spi.miso, info.spi.sck);
  }
  if (uses.includes('led') && !info.led) throw new NotEnoughPins();
  if (uses.includes('wifi') && !info.headers.includes('WiFi.h')) throw new NotEnoughPins();
  if (uses.includes('python') && !info.python) throw new NotEnoughPins();
  const esp8266 = info.processor.startsWith('ESP8266');
  const take = (codes: readonly string[]): string => {
    const code = codes.find((candidate) => !used.has(candidate));
    if (code === undefined) throw new NotEnoughPins();
    used.add(code);
    return code;
  };
  return {
    digital: () => take(info.free.digital),
    pwm: () => take(info.free.pwm),
    analog: () => take(info.free.analog),
    t: (tr, en) => (locale === 'en' ? en : tr),
    wifi: esp8266 ? { header: 'ESP8266WiFi.h', server: 'ESP8266WebServer', client: 'ESP8266HTTPClient.h' } : { header: 'WiFi.h', server: 'WebServer', client: 'HTTPClient.h' },
    info,
  };
}

const SUPPLY = { tr: '5V (3,3 V ile çalışan kartlarda 3V3)', en: '5V (3V3 on 3.3 V boards)' };

/** Program of an example for a board; null when the board does not have the pins for it. */
export function exampleSource(example: SketchExample, info: SketchBoardInfo, locale: 'tr' | 'en'): string | null {
  try {
    const { wiring, code } = example.build(kitFor(info, example, locale));
    const remark = example.group === 'python' ? '#' : '//';
    const head = [example.name[locale], ...wiring.map((line) => `  ${line}`)].map((line) => `${remark} ${line}`);
    return `${head.join('\n')}\n\n${code.trim()}\n`;
  } catch (error) {
    if (error instanceof NotEnoughPins) return null;
    throw error;
  }
}

const fitting = new Map<string, SketchExample[]>();

/** The examples a board has enough pins for. */
export function examplesFor(info: SketchBoardInfo): readonly SketchExample[] {
  let list = fitting.get(info.id);
  if (!list) {
    list = EXAMPLES.filter((example) => exampleSource(example, info, 'tr') !== null);
    fitting.set(info.id, list);
  }
  return list;
}

export function emptySketch(locale: 'tr' | 'en'): string {
  return locale === 'en'
    ? 'void setup() {\n  // runs once at the start\n}\n\nvoid loop() {\n  // repeats forever\n}\n'
    : 'void setup() {\n  // başlangıçta bir kez çalışır\n}\n\nvoid loop() {\n  // sürekli tekrarlanır\n}\n';
}

export const EXAMPLES: readonly SketchExample[] = [
  /* First steps */
  {
    id: 'blink',
    group: 'start',
    name: { tr: 'Kart LED’ini yak-söndür', en: 'Blink the board LED' },
    uses: ['led'],
    build: ({ t }) => ({
      wiring: [t('Bağlantı gerekmez: karttaki LED yanıp söner.', 'No wiring needed: the LED on the board blinks.')],
      code: `
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    }),
  },
  {
    id: 'blink-external',
    group: 'start',
    name: { tr: 'Dış LED yak-söndür', en: 'Blink an external LED' },
    build: ({ digital, t }) => {
      const led = digital();
      return {
        wiring: [t(`${led} → 220 Ω direnç → LED anot (+), LED katot (−) → GND`, `${led} → 220 Ω resistor → LED anode (+), LED cathode (−) → GND`)],
        code: `
const int LED = ${led};

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
}`,
      };
    },
  },
  {
    id: 'fade',
    group: 'start',
    name: { tr: 'LED parlaklığını değiştir (PWM)', en: 'Fade an LED (PWM)' },
    build: ({ pwm, t }) => {
      const led = pwm();
      return {
        wiring: [t(`${led} (PWM) → 220 Ω direnç → LED anot (+), LED katot (−) → GND`, `${led} (PWM) → 220 Ω resistor → LED anode (+), LED cathode (−) → GND`)],
        code: `
const int LED = ${led};

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level += 5) {
    analogWrite(LED, level);
    delay(20);
  }
  for (int level = 255; level >= 0; level -= 5) {
    analogWrite(LED, level);
    delay(20);
  }
}`,
      };
    },
  },
  {
    id: 'serial-hello',
    group: 'start',
    name: { tr: 'Seri porta yaz', en: 'Print to the serial port' },
    uses: ['serial'],
    build: ({ t }) => ({
      wiring: [t('Bağlantı gerekmez: yazılar Seri Port sekmesinde görünür.', 'No wiring needed: the text appears in the Serial Port tab.')],
      code: `
int counter = 0;

void setup() {
  Serial.begin(9600);
  Serial.println("${t('Merhaba Arc Labs!', 'Hello Arc Labs!')}");
}

void loop() {
  counter++;
  Serial.print("${t('Sayac', 'Counter')}: ");
  Serial.println(counter);
  delay(1000);
}`,
    }),
  },
  {
    id: 'traffic-light',
    group: 'start',
    name: { tr: 'Trafik ışığı', en: 'Traffic light' },
    build: ({ digital, t }) => {
      const [red, yellow, green] = [digital(), digital(), digital()];
      return {
        wiring: [
          t('Her LED kendi 220 Ω direnciyle bağlanır; katotlar GND’ye gider.', 'Each LED has its own 220 Ω resistor; the cathodes go to GND.'),
          t(`${red} → kırmızı, ${yellow} → sarı, ${green} → yeşil`, `${red} → red, ${yellow} → yellow, ${green} → green`),
        ],
        code: `
const int RED = ${red};
const int YELLOW = ${yellow};
const int GREEN = ${green};

void show(bool red, bool yellow, bool green, unsigned long duration) {
  digitalWrite(RED, red);
  digitalWrite(YELLOW, yellow);
  digitalWrite(GREEN, green);
  delay(duration);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void loop() {
  show(true, false, false, 3000);
  show(true, true, false, 1000);
  show(false, false, true, 3000);
  show(false, true, false, 1000);
}`,
      };
    },
  },
  {
    id: 'running-lights',
    group: 'start',
    name: { tr: 'Kara şimşek (6 LED)', en: 'Running lights (6 LEDs)' },
    build: ({ digital, t }) => {
      const pins = Array.from({ length: 6 }, () => digital());
      return {
        wiring: [t(`${pins.join(', ')} → her biri 220 Ω direnç → LED → GND`, `${pins.join(', ')} → a 220 Ω resistor each → LED → GND`)],
        code: `
const int LEDS[] = {${pins.join(', ')}};
const int COUNT = sizeof(LEDS) / sizeof(LEDS[0]);

void setup() {
  for (int i = 0; i < COUNT; i++) {
    pinMode(LEDS[i], OUTPUT);
  }
}

void flash(int index) {
  digitalWrite(LEDS[index], HIGH);
  delay(80);
  digitalWrite(LEDS[index], LOW);
}

void loop() {
  for (int i = 0; i < COUNT; i++) flash(i);
  for (int i = COUNT - 2; i > 0; i--) flash(i);
}`,
      };
    },
  },
  {
    id: 'rgb-led',
    group: 'start',
    name: { tr: 'RGB LED ile renkler', en: 'Colours with an RGB LED' },
    build: ({ pwm, t }) => {
      const [red, green, blue] = [pwm(), pwm(), pwm()];
      return {
        wiring: [
          t(`${red} → 220 Ω → kırmızı, ${green} → 220 Ω → yeşil, ${blue} → 220 Ω → mavi`, `${red} → 220 Ω → red, ${green} → 220 Ω → green, ${blue} → 220 Ω → blue`),
          t('Ortak katot → GND', 'Common cathode → GND'),
        ],
        code: `
const int RED = ${red};
const int GREEN = ${green};
const int BLUE = ${blue};

void color(int red, int green, int blue) {
  analogWrite(RED, red);
  analogWrite(GREEN, green);
  analogWrite(BLUE, blue);
  delay(700);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(GREEN, OUTPUT);
  pinMode(BLUE, OUTPUT);
}

void loop() {
  color(255, 0, 0);
  color(0, 255, 0);
  color(0, 0, 255);
  color(255, 120, 0);
  color(160, 0, 255);
  color(255, 255, 255);
}`,
      };
    },
  },

  /* Inputs */
  {
    id: 'button',
    group: 'input',
    name: { tr: 'Butonla LED yak', en: 'Light an LED with a button' },
    build: ({ digital, t }) => {
      const [button, led] = [digital(), digital()];
      return {
        wiring: [t(`${button} → buton → GND (dahili çekme direnci kullanılır)`, `${button} → button → GND (the internal pull-up is used)`), t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`)],
        code: `
const int BUTTON = ${button};
const int LED = ${led};

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
}

void loop() {
  bool pressed = digitalRead(BUTTON) == LOW;
  digitalWrite(LED, pressed ? HIGH : LOW);
}`,
      };
    },
  },
  {
    id: 'button-toggle',
    group: 'input',
    name: { tr: 'Her basışta aç/kapat (titreşim önleme)', en: 'Toggle on every press (debounced)' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const [button, led] = [digital(), digital()];
      return {
        wiring: [t(`${button} → buton → GND`, `${button} → button → GND`), t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`)],
        code: `
const int BUTTON = ${button};
const int LED = ${led};
const unsigned long SETTLE = 30;

bool lastReading = HIGH;
bool stable = HIGH;
bool lit = false;
unsigned long changedAt = 0;
int presses = 0;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool reading = digitalRead(BUTTON);
  if (reading != lastReading) {
    lastReading = reading;
    changedAt = millis();
  }
  if (millis() - changedAt > SETTLE && reading != stable) {
    stable = reading;
    if (stable == LOW) {
      lit = !lit;
      presses++;
      digitalWrite(LED, lit);
      Serial.print("${t('Basis', 'Presses')}: ");
      Serial.println(presses);
    }
  }
}`,
      };
    },
  },
  {
    id: 'potentiometer',
    group: 'input',
    name: { tr: 'Potansiyometre ile parlaklık', en: 'Brightness with a potentiometer' },
    uses: ['serial'],
    build: ({ analog, pwm, info, t }) => {
      const [knob, led] = [analog(), pwm()];
      return {
        wiring: [
          t(`Potansiyometre: uçlar → ${SUPPLY.tr} ve GND, orta uç → ${knob}`, `Potentiometer: ends → ${SUPPLY.en} and GND, wiper → ${knob}`),
          t(`${led} (PWM) → 220 Ω direnç → LED → GND`, `${led} (PWM) → 220 Ω resistor → LED → GND`),
        ],
        code: `
const int KNOB = ${knob};
const int LED = ${led};

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int reading = analogRead(KNOB);
  int level = map(reading, 0, ${info.analogMaximum}, 0, 255);
  analogWrite(LED, level);
  Serial.print("${t('Okunan', 'Reading')}: ");
  Serial.print(reading);
  Serial.print("  %");
  Serial.println(level * 100L / 255);
  delay(100);
}`,
      };
    },
  },
  {
    id: 'joystick',
    group: 'input',
    name: { tr: 'Joystick konumunu oku', en: 'Read a joystick' },
    uses: ['serial'],
    build: ({ analog, digital, t }) => {
      const [x, y, key] = [analog(), analog(), digital()];
      return {
        wiring: [t(`Joystick: VRx → ${x}, VRy → ${y}, SW → ${key}, +5V → ${SUPPLY.tr}, GND → GND`, `Joystick: VRx → ${x}, VRy → ${y}, SW → ${key}, +5V → ${SUPPLY.en}, GND → GND`)],
        code: `
const int AXIS_X = ${x};
const int AXIS_Y = ${y};
const int KEY = ${key};

void setup() {
  pinMode(KEY, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  Serial.print("X=");
  Serial.print(analogRead(AXIS_X));
  Serial.print("  Y=");
  Serial.print(analogRead(AXIS_Y));
  Serial.println(digitalRead(KEY) == LOW ? "  ${t('basili', 'pressed')}" : "");
  delay(200);
}`,
      };
    },
  },
  {
    id: 'encoder',
    group: 'input',
    name: { tr: 'Döner enkoder ile sayaç', en: 'Counter with a rotary encoder' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const [clk, dt, key] = [digital(), digital(), digital()];
      return {
        wiring: [t(`Enkoder: CLK → ${clk}, DT → ${dt}, SW → ${key}, + → ${SUPPLY.tr}, GND → GND`, `Encoder: CLK → ${clk}, DT → ${dt}, SW → ${key}, + → ${SUPPLY.en}, GND → GND`)],
        code: `
const int CLK = ${clk};
const int DT = ${dt};
const int KEY = ${key};

int position = 0;
int lastClk = HIGH;

void setup() {
  pinMode(CLK, INPUT_PULLUP);
  pinMode(DT, INPUT_PULLUP);
  pinMode(KEY, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int clk = digitalRead(CLK);
  if (clk != lastClk && clk == LOW) {
    position += digitalRead(DT) == HIGH ? 1 : -1;
    Serial.println(position);
  }
  lastClk = clk;
  if (digitalRead(KEY) == LOW && position != 0) {
    position = 0;
    Serial.println("${t('sifirlandi', 'reset')}");
  }
}`,
      };
    },
  },
  {
    id: 'keypad',
    group: 'input',
    name: { tr: 'Tuş takımı ile şifre', en: 'Password with a keypad' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const rows = Array.from({ length: 4 }, () => digital());
      const columns = Array.from({ length: 4 }, () => digital());
      return {
        wiring: [
          t(`Tuş takımı satırları → ${rows.join(', ')}`, `Keypad rows → ${rows.join(', ')}`),
          t(`Tuş takımı sütunları → ${columns.join(', ')}`, `Keypad columns → ${columns.join(', ')}`),
          t('Şifre 1234, # ile onaylanır.', 'The password is 1234, confirmed with #.'),
        ],
        code: `
#include <Keypad.h>

const byte ROWS = 4;
const byte COLS = 4;
char keys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[ROWS] = {${rows.join(', ')}};
byte colPins[COLS] = {${columns.join(', ')}};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

String entered = "";

void setup() {
  Serial.begin(9600);
  Serial.println("${t('Sifreyi girin', 'Enter the password')}");
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '#') {
    Serial.println(entered == "1234" ? "${t('Dogru', 'Correct')}" : "${t('Yanlis', 'Wrong')}");
    entered = "";
  } else {
    entered += key;
    Serial.print('*');
  }
}`,
      };
    },
  },
  {
    id: 'serial-command',
    group: 'input',
    name: { tr: 'Bilgisayardan komut al', en: 'Take commands from the computer' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const led = digital();
      return {
        wiring: [
          t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`),
          t('Seri Port sekmesinden 1 (yak), 0 (söndür) ya da ? gönderin.', 'Send 1 (on), 0 (off) or ? from the Serial Port tab.'),
        ],
        code: `
const int LED = ${led};

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
  Serial.println("${t('1: yak  0: sondur  ?: durum', '1: on  0: off  ?: state')}");
}

void loop() {
  if (Serial.available() == 0) return;
  char command = Serial.read();
  switch (command) {
    case '1':
      digitalWrite(LED, HIGH);
      Serial.println("${t('yandi', 'on')}");
      break;
    case '0':
      digitalWrite(LED, LOW);
      Serial.println("${t('sondu', 'off')}");
      break;
    case '?':
      Serial.println(digitalRead(LED) ? "${t('yaniyor', 'it is on')}" : "${t('sonuk', 'it is off')}");
      break;
  }
}`,
      };
    },
  },
  {
    id: 'ir-receiver',
    group: 'input',
    name: { tr: 'Kızılötesi kumanda kodunu oku', en: 'Read an infrared remote' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const receiver = digital();
      return {
        wiring: [t(`Kızılötesi alıcı: OUT → ${receiver}, VCC → ${SUPPLY.tr}, GND → GND`, `Infrared receiver: OUT → ${receiver}, VCC → ${SUPPLY.en}, GND → GND`)],
        code: `
#include <IRremote.h>

const int RECEIVER = ${receiver};

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(RECEIVER);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.print("${t('Adres', 'Address')} 0x");
    Serial.print(IrReceiver.decodedIRData.address, HEX);
    Serial.print("  ${t('komut', 'command')} 0x");
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
}`,
      };
    },
  },

  /* Sensors */
  {
    id: 'light-sensor',
    group: 'sensor',
    name: { tr: 'Işığa duyarlı gece lambası (LDR)', en: 'Night light with an LDR' },
    uses: ['serial'],
    build: ({ analog, digital, info, t }) => {
      const [sensor, lamp] = [analog(), digital()];
      return {
        wiring: [
          t(`${SUPPLY.tr} → LDR → ${sensor}, ${sensor} → 10 kΩ → GND`, `${SUPPLY.en} → LDR → ${sensor}, ${sensor} → 10 kΩ → GND`),
          t(`${lamp} → 220 Ω direnç → LED → GND`, `${lamp} → 220 Ω resistor → LED → GND`),
        ],
        code: `
const int SENSOR = ${sensor};
const int LAMP = ${lamp};
const int DARK = ${Math.round(info.analogMaximum * 0.4)};

void setup() {
  pinMode(LAMP, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(SENSOR);
  digitalWrite(LAMP, light < DARK ? HIGH : LOW);
  Serial.println(light);
  delay(200);
}`,
      };
    },
  },
  {
    id: 'thermistor',
    group: 'sensor',
    name: { tr: 'NTC ile sıcaklık ölç', en: 'Temperature with an NTC' },
    uses: ['serial'],
    build: ({ analog, info, t }) => {
      const sensor = analog();
      return {
        wiring: [t(`${SUPPLY.tr} → 10 kΩ → ${sensor}, ${sensor} → 10 kΩ NTC → GND`, `${SUPPLY.en} → 10 kΩ → ${sensor}, ${sensor} → 10 kΩ NTC → GND`)],
        code: `
const int SENSOR = ${sensor};
const float SERIES = 10000.0;
const float NOMINAL = 10000.0;
const float BETA = 3950.0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  float ratio = analogRead(SENSOR) / ${info.analogMaximum}.0;
  float resistance = SERIES * ratio / (1.0 - ratio);
  float kelvin = 1.0 / (log(resistance / NOMINAL) / BETA + 1.0 / 298.15);
  Serial.print("${t('Sicaklik', 'Temperature')}: ");
  Serial.print(kelvin - 273.15, 1);
  Serial.println(" C");
  delay(500);
}`,
      };
    },
  },
  {
    id: 'ultrasonic',
    group: 'sensor',
    name: { tr: 'HC-SR04 ile mesafe ve park sensörü', en: 'Distance with an HC-SR04' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const [trigger, echo, buzzer] = [digital(), digital(), digital()];
      return {
        wiring: [
          t(`HC-SR04: VCC → 5V, TRIG → ${trigger}, ECHO → ${echo}, GND → GND`, `HC-SR04: VCC → 5V, TRIG → ${trigger}, ECHO → ${echo}, GND → GND`),
          t(`Aktif buzzer: + → ${buzzer}, − → GND`, `Active buzzer: + → ${buzzer}, − → GND`),
        ],
        code: `
const int TRIG = ${trigger};
const int ECHO = ${echo};
const int BUZZER = ${buzzer};

float distance() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long duration = pulseIn(ECHO, HIGH, 30000);
  return duration * 0.0343 / 2;
}

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(BUZZER, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  float cm = distance();
  if (cm == 0) {
    Serial.println("${t('Olcum yok', 'No echo')}");
  } else {
    Serial.print(cm, 1);
    Serial.println(" cm");
  }
  digitalWrite(BUZZER, cm > 0 && cm < 20 ? HIGH : LOW);
  delay(100);
}`,
      };
    },
  },
  {
    id: 'dht',
    group: 'sensor',
    name: { tr: 'DHT22 sıcaklık ve nem', en: 'DHT22 temperature and humidity' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const data = digital();
      return {
        wiring: [t(`DHT22: VCC → ${SUPPLY.tr}, DATA → ${data} (10 kΩ ile VCC’ye çekilir), GND → GND`, `DHT22: VCC → ${SUPPLY.en}, DATA → ${data} (10 kΩ pull-up to VCC), GND → GND`), t('DHT11 için DHT22 yazan yeri DHT11 yapın.', 'For a DHT11 change DHT22 to DHT11.')],
        code: `
#include <DHT.h>

DHT dht(${data}, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  delay(2000);
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("${t('Sensor okunamadi', 'The sensor did not answer')}");
    return;
  }
  Serial.print("${t('Sicaklik', 'Temperature')}: ");
  Serial.print(temperature, 1);
  Serial.print(" C  ${t('Nem', 'Humidity')}: %");
  Serial.println(humidity, 1);
}`,
      };
    },
  },
  {
    id: 'ds18b20',
    group: 'sensor',
    name: { tr: 'DS18B20 sıcaklık', en: 'DS18B20 temperature' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const data = digital();
      return {
        wiring: [t(`DS18B20: VDD → ${SUPPLY.tr}, DQ → ${data} (4,7 kΩ ile VDD’ye çekilir), GND → GND`, `DS18B20: VDD → ${SUPPLY.en}, DQ → ${data} (4.7 kΩ pull-up to VDD), GND → GND`)],
        code: `
#include <OneWire.h>
#include <DallasTemperature.h>

OneWire bus(${data});
DallasTemperature sensors(&bus);

void setup() {
  Serial.begin(9600);
  sensors.begin();
}

void loop() {
  sensors.requestTemperatures();
  Serial.print("${t('Sicaklik', 'Temperature')}: ");
  Serial.println(sensors.getTempCByIndex(0));
  delay(500);
}`,
      };
    },
  },
  {
    id: 'motion-alarm',
    group: 'sensor',
    name: { tr: 'Hareket alarmı (PIR)', en: 'Motion alarm (PIR)' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const [sensor, alarm] = [digital(), digital()];
      return {
        wiring: [t(`PIR: VCC → 5V, OUT → ${sensor}, GND → GND`, `PIR: VCC → 5V, OUT → ${sensor}, GND → GND`), t(`LED (220 Ω ile) ya da aktif buzzer → ${alarm}`, `LED (with 220 Ω) or active buzzer → ${alarm}`)],
        code: `
const int SENSOR = ${sensor};
const int ALARM = ${alarm};

bool before = false;

void setup() {
  pinMode(SENSOR, INPUT);
  pinMode(ALARM, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool motion = digitalRead(SENSOR) == HIGH;
  digitalWrite(ALARM, motion);
  if (motion != before) {
    Serial.println(motion ? "${t('Hareket var', 'Motion')}" : "${t('Sakin', 'Quiet')}");
    before = motion;
  }
}`,
      };
    },
  },
  {
    id: 'i2c-scanner',
    group: 'sensor',
    name: { tr: 'I²C adres tarayıcı', en: 'I²C address scanner' },
    uses: ['serial', 'i2c'],
    build: ({ info, t }) => ({
      wiring: [t(`SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl} (modülde yoksa 4,7 kΩ çekme dirençleri)`, `SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl} (4.7 kΩ pull-ups if the module has none)`)],
      code: `
#include <Wire.h>

void setup() {
  Wire.begin();
  Serial.begin(9600);
}

void loop() {
  int found = 0;
  for (byte address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.print("0x");
      if (address < 16) Serial.print('0');
      Serial.println(address, HEX);
      found++;
    }
  }
  Serial.print(found);
  Serial.println(" ${t('aygit bulundu', 'device(s) found')}");
  delay(3000);
}`,
    }),
  },

  /* Displays */
  {
    id: 'lcd-i2c',
    group: 'display',
    name: { tr: 'I²C LCD’ye yaz (16×2)', en: 'Write to an I²C LCD (16×2)' },
    uses: ['i2c'],
    build: ({ info, t }) => ({
      wiring: [t(`LCD modülü: SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl}, VCC → 5V, GND → GND`, `LCD module: SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl}, VCC → 5V, GND → GND`), t('Adres bulunamazsa 0x27 yerine 0x3F deneyin.', 'If nothing is shown try 0x3F instead of 0x27.')],
      code: `
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("${t('Merhaba!', 'Hello!')}");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("${t('Sure', 'Time')}: ");
  lcd.print(millis() / 1000);
  lcd.print(" s");
  delay(250);
}`,
    }),
  },
  {
    id: 'lcd-parallel',
    group: 'display',
    name: { tr: 'Paralel LCD’ye yaz (4 bit)', en: 'Write to a parallel LCD (4-bit)' },
    build: ({ digital, t }) => {
      const pins = Array.from({ length: 6 }, () => digital());
      return {
        wiring: [
          t(`LCD: RS → ${pins[0]}, E → ${pins[1]}, D4…D7 → ${pins.slice(2).join(', ')}, RW → GND`, `LCD: RS → ${pins[0]}, E → ${pins[1]}, D4…D7 → ${pins.slice(2).join(', ')}, RW → GND`),
          t('VDD → 5V, VSS → GND, VO → kontrast potansiyometresi, A → 220 Ω → 5V, K → GND', 'VDD → 5V, VSS → GND, VO → contrast potentiometer, A → 220 Ω → 5V, K → GND'),
        ],
        code: `
#include <LiquidCrystal.h>

LiquidCrystal lcd(${pins.join(', ')});

void setup() {
  lcd.begin(16, 2);
  lcd.print("${t('Merhaba!', 'Hello!')}");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print(millis() / 1000);
  delay(250);
}`,
      };
    },
  },
  {
    id: 'oled',
    group: 'display',
    name: { tr: 'OLED ekrana çiz (SSD1306)', en: 'Draw on an OLED (SSD1306)' },
    uses: ['i2c'],
    build: ({ info, t }) => ({
      wiring: [t(`OLED: SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl}, VCC → ${SUPPLY.tr}, GND → GND`, `OLED: SDA → ${info.i2c?.sda}, SCL → ${info.i2c?.scl}, VCC → ${SUPPLY.en}, GND → GND`)],
      code: `
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

int x = 0;

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(4, 4);
  display.print("Arc Labs");
  display.drawRect(0, 40, 128, 20, SSD1306_WHITE);
  display.fillRect(2, 42, x, 16, SSD1306_WHITE);
  display.display();
  x = x >= 124 ? 0 : x + 4;
  delay(50);
}`,
    }),
  },
  {
    id: 'tm1637',
    group: 'display',
    name: { tr: 'TM1637 dört haneli saat', en: 'TM1637 four digit clock' },
    build: ({ digital, t }) => {
      const [clk, dio] = [digital(), digital()];
      return {
        wiring: [t(`TM1637: CLK → ${clk}, DIO → ${dio}, VCC → ${SUPPLY.tr}, GND → GND`, `TM1637: CLK → ${clk}, DIO → ${dio}, VCC → ${SUPPLY.en}, GND → GND`)],
        code: `
#include <TM1637Display.h>

TM1637Display display(${clk}, ${dio});

void setup() {
  display.setBrightness(5);
}

void loop() {
  unsigned long seconds = millis() / 1000;
  int shown = (seconds / 60) % 100 * 100 + seconds % 60;
  bool colon = (millis() / 500) % 2 == 0;
  display.showNumberDecEx(shown, colon ? 0b01000000 : 0, true);
  delay(100);
}`,
      };
    },
  },
  {
    id: 'shift-register',
    group: 'display',
    name: { tr: '74HC595 ile yedi parçalı gösterge', en: 'Seven segment digit with a 74HC595' },
    build: ({ digital, t }) => {
      const [data, clock, latch] = [digital(), digital(), digital()];
      return {
        wiring: [
          t(`74HC595: SER → ${data}, SRCLK → ${clock}, RCLK → ${latch}, OE → GND, SRCLR → 5V`, `74HC595: SER → ${data}, SRCLK → ${clock}, RCLK → ${latch}, OE → GND, SRCLR → 5V`),
          t('QA…QG → 220 Ω dirençler → a…g, ortak katot → GND', 'QA…QG → 220 Ω resistors → a…g, common cathode → GND'),
        ],
        code: `
const int DATA = ${data};
const int CLOCK = ${clock};
const int LATCH = ${latch};

const byte DIGITS[] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};

void setup() {
  pinMode(DATA, OUTPUT);
  pinMode(CLOCK, OUTPUT);
  pinMode(LATCH, OUTPUT);
}

void loop() {
  for (int digit = 0; digit < 10; digit++) {
    digitalWrite(LATCH, LOW);
    shiftOut(DATA, CLOCK, MSBFIRST, DIGITS[digit]);
    digitalWrite(LATCH, HIGH);
    delay(600);
  }
}`,
      };
    },
  },
  {
    id: 'led-matrix',
    group: 'display',
    name: { tr: 'MAX7219 8×8 matris', en: 'MAX7219 8×8 matrix' },
    build: ({ digital, t }) => {
      const [din, clk, cs] = [digital(), digital(), digital()];
      return {
        wiring: [t(`MAX7219: DIN → ${din}, CLK → ${clk}, CS → ${cs}, VCC → 5V, GND → GND`, `MAX7219: DIN → ${din}, CLK → ${clk}, CS → ${cs}, VCC → 5V, GND → GND`)],
        code: `
#include <LedControl.h>

LedControl matrix(${din}, ${clk}, ${cs}, 1);

const byte SMILE[] = {B00111100, B01000010, B10100101, B10000001, B10100101, B10011001, B01000010, B00111100};
const byte PLAIN[] = {B00111100, B01000010, B10100101, B10000001, B10111101, B10000001, B01000010, B00111100};

void show(const byte *picture) {
  for (int row = 0; row < 8; row++) {
    matrix.setRow(0, row, picture[row]);
  }
}

void setup() {
  matrix.shutdown(0, false);
  matrix.setIntensity(0, 8);
  matrix.clearDisplay(0);
}

void loop() {
  show(SMILE);
  delay(800);
  show(PLAIN);
  delay(800);
}`,
      };
    },
  },
  {
    id: 'neopixel',
    group: 'display',
    name: { tr: 'NeoPixel gökkuşağı', en: 'NeoPixel rainbow' },
    build: ({ digital, t }) => {
      const data = digital();
      return {
        wiring: [t(`WS2812B şerit ya da halka: DIN → ${data}, 5V → 5V, GND → GND`, `WS2812B strip or ring: DIN → ${data}, 5V → 5V, GND → GND`)],
        code: `
#include <Adafruit_NeoPixel.h>

const int COUNT = 12;
Adafruit_NeoPixel pixels(COUNT, ${data}, NEO_GRB + NEO_KHZ800);

unsigned int start = 0;

void setup() {
  pixels.begin();
  pixels.setBrightness(120);
}

void loop() {
  for (int i = 0; i < COUNT; i++) {
    unsigned int hue = start + i * 65536L / COUNT;
    pixels.setPixelColor(i, pixels.gamma32(pixels.ColorHSV(hue)));
  }
  pixels.show();
  start += 1200;
  delay(40);
}`,
      };
    },
  },
  {
    id: 'tft',
    group: 'display',
    name: { tr: 'Renkli TFT (ST7735)', en: 'Colour TFT (ST7735)' },
    uses: ['spi'],
    build: ({ digital, info, t }) => {
      const [dc, reset] = [digital(), digital()];
      return {
        wiring: [
          t(`ST7735: CS → ${info.spi?.ss}, SDA/MOSI → ${info.spi?.mosi}, SCK → ${info.spi?.sck}, DC → ${dc}, RST → ${reset}`, `ST7735: CS → ${info.spi?.ss}, SDA/MOSI → ${info.spi?.mosi}, SCK → ${info.spi?.sck}, DC → ${dc}, RST → ${reset}`),
          t(`VCC → ${SUPPLY.tr}, LED → besleme, GND → GND`, `VCC → ${SUPPLY.en}, LED → supply, GND → GND`),
        ],
        code: `
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7735.h>

Adafruit_ST7735 tft(${info.spi?.ss}, ${dc}, ${reset});

void setup() {
  tft.initR(INITR_BLACKTAB);
  tft.setRotation(1);
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextColor(ST77XX_YELLOW);
  tft.setTextSize(2);
  tft.setCursor(10, 10);
  tft.print("Arc Labs");
  tft.fillCircle(40, 80, 20, ST77XX_RED);
  tft.fillRect(70, 60, 40, 40, ST77XX_GREEN);
  tft.fillTriangle(120, 100, 135, 60, 150, 100, ST77XX_BLUE);
}

void loop() {
  tft.fillRect(10, 36, 90, 16, ST77XX_BLACK);
  tft.setCursor(10, 36);
  tft.print(millis() / 1000);
  tft.print(" s");
  delay(1000);
}`,
      };
    },
  },

  /* Motion */
  {
    id: 'servo',
    group: 'motion',
    name: { tr: 'Potansiyometre ile servo', en: 'Servo with a potentiometer' },
    build: ({ analog, pwm, info, t }) => {
      const [knob, servo] = [analog(), pwm()];
      return {
        wiring: [
          t(`Servo: sinyal → ${servo}, + → 5V, − → GND`, `Servo: signal → ${servo}, + → 5V, − → GND`),
          t(`Potansiyometre: uçlar → ${SUPPLY.tr} ve GND, orta uç → ${knob}`, `Potentiometer: ends → ${SUPPLY.en} and GND, wiper → ${knob}`),
        ],
        code: `
#include <Servo.h>

const int KNOB = ${knob};
Servo servo;

void setup() {
  servo.attach(${servo});
}

void loop() {
  int angle = map(analogRead(KNOB), 0, ${info.analogMaximum}, 0, 180);
  servo.write(angle);
  delay(20);
}`,
      };
    },
  },
  {
    id: 'dc-motor',
    group: 'motion',
    name: { tr: 'DC motor hızı ve yönü (L298N)', en: 'DC motor speed and direction (L298N)' },
    build: ({ digital, pwm, t }) => {
      const [enable, first, second] = [pwm(), digital(), digital()];
      return {
        wiring: [t(`L298N: ENA → ${enable} (PWM), IN1 → ${first}, IN2 → ${second}, motor → OUT1 ve OUT2`, `L298N: ENA → ${enable} (PWM), IN1 → ${first}, IN2 → ${second}, motor → OUT1 and OUT2`), t('Motor beslemesinin eksisi kartın GND’sine bağlanır.', 'The minus of the motor supply is joined to the GND of the board.')],
        code: `
const int ENABLE = ${enable};
const int IN1 = ${first};
const int IN2 = ${second};

void drive(int speed) {
  digitalWrite(IN1, speed > 0);
  digitalWrite(IN2, speed < 0);
  analogWrite(ENABLE, abs(speed));
}

void setup() {
  pinMode(ENABLE, OUTPUT);
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
}

void loop() {
  drive(255);
  delay(2000);
  drive(120);
  delay(2000);
  drive(0);
  delay(500);
  drive(-200);
  delay(2000);
  drive(0);
  delay(500);
}`,
      };
    },
  },
  {
    id: 'stepper',
    group: 'motion',
    name: { tr: '28BYJ-48 step motor (ULN2003)', en: '28BYJ-48 stepper (ULN2003)' },
    build: ({ digital, t }) => {
      const pins = Array.from({ length: 4 }, () => digital());
      return {
        wiring: [t(`ULN2003 kartı: IN1…IN4 → ${pins.join(', ')}, + → 5V, − → GND`, `ULN2003 board: IN1…IN4 → ${pins.join(', ')}, + → 5V, − → GND`)],
        code: `
#include <Stepper.h>

const int STEPS = 2048;
Stepper motor(STEPS, ${pins[0]}, ${pins[2]}, ${pins[1]}, ${pins[3]});

void setup() {
  motor.setSpeed(12);
}

void loop() {
  motor.step(STEPS / 4);
  delay(500);
  motor.step(-STEPS / 4);
  delay(500);
}`,
      };
    },
  },
  {
    id: 'step-dir',
    group: 'motion',
    name: { tr: 'A4988 ile step motor (rampalı)', en: 'Stepper with an A4988 (ramped)' },
    build: ({ digital, t }) => {
      const [step, direction] = [digital(), digital()];
      return {
        wiring: [t(`A4988: STEP → ${step}, DIR → ${direction}, SLEEP–RESET birbirine, VDD → ${SUPPLY.tr}, GND → GND`, `A4988: STEP → ${step}, DIR → ${direction}, SLEEP–RESET joined, VDD → ${SUPPLY.en}, GND → GND`), t('Motor: 1A/1B ve 2A/2B; VMOT → 8–35 V', 'Motor: 1A/1B and 2A/2B; VMOT → 8–35 V')],
        code: `
#include <AccelStepper.h>

AccelStepper motor(AccelStepper::DRIVER, ${step}, ${direction});

void setup() {
  motor.setMaxSpeed(600);
  motor.setAcceleration(400);
  motor.moveTo(400);
}

void loop() {
  if (motor.distanceToGo() == 0) {
    motor.moveTo(-motor.currentPosition());
  }
  motor.run();
}`,
      };
    },
  },
  {
    id: 'relay',
    group: 'motion',
    name: { tr: 'Röle ile yük anahtarla', en: 'Switch a load with a relay' },
    build: ({ digital, t }) => {
      const relay = digital();
      return {
        wiring: [t(`Röle modülü: IN → ${relay}, VCC → 5V, GND → GND; yük COM ve NO uçlarına`, `Relay module: IN → ${relay}, VCC → 5V, GND → GND; load on COM and NO`), t('Modül 0 ile çekiyorsa ON ve OFF değerlerini değiştirin.', 'If the module is active low, swap ON and OFF.')],
        code: `
const int RELAY = ${relay};
const int ON = HIGH;
const int OFF = LOW;

void setup() {
  pinMode(RELAY, OUTPUT);
}

void loop() {
  digitalWrite(RELAY, ON);
  delay(1500);
  digitalWrite(RELAY, OFF);
  delay(1500);
}`,
      };
    },
  },

  /* Sound */
  {
    id: 'melody',
    group: 'sound',
    name: { tr: 'Buzzer ile melodi', en: 'Melody on a buzzer' },
    build: ({ digital, t }) => {
      const buzzer = digital();
      return {
        wiring: [t(`Pasif buzzer: + → ${buzzer}, − → GND`, `Passive buzzer: + → ${buzzer}, − → GND`)],
        code: `
const int BUZZER = ${buzzer};

const int NOTES[] = {262, 294, 330, 349, 392, 440, 494, 523};
const int COUNT = sizeof(NOTES) / sizeof(NOTES[0]);

void setup() {
}

void loop() {
  for (int i = 0; i < COUNT; i++) {
    tone(BUZZER, NOTES[i], 200);
    delay(260);
  }
  noTone(BUZZER);
  delay(800);
}`,
      };
    },
  },

  /* Further */
  {
    id: 'multitask',
    group: 'advanced',
    name: { tr: 'Aynı anda iki iş (millis)', en: 'Two jobs at once (millis)' },
    build: ({ digital, t }) => {
      const [first, second] = [digital(), digital()];
      return {
        wiring: [t(`${first} ve ${second} → 220 Ω direnç → LED → GND`, `${first} and ${second} → 220 Ω resistor → LED → GND`), t('delay() yok: iki LED birbirini bekletmez.', 'No delay(): the two LEDs do not hold each other up.')],
        code: `
struct Blinker {
  int pin;
  unsigned long period;
  unsigned long changedAt;
  bool lit;
};

Blinker blinkers[] = {
  {${first}, 250, 0, false},
  {${second}, 700, 0, false}
};

void setup() {
  for (int i = 0; i < 2; i++) {
    pinMode(blinkers[i].pin, OUTPUT);
  }
}

void loop() {
  for (int i = 0; i < 2; i++) {
    if (millis() - blinkers[i].changedAt >= blinkers[i].period) {
      blinkers[i].changedAt = millis();
      blinkers[i].lit = !blinkers[i].lit;
      digitalWrite(blinkers[i].pin, blinkers[i].lit);
    }
  }
}`,
      };
    },
  },
  {
    id: 'interrupt',
    group: 'advanced',
    name: { tr: 'Kesme ile say', en: 'Count with an interrupt' },
    uses: ['serial'],
    build: ({ digital, t }) => {
      const input = digital();
      return {
        wiring: [t(`${input} → buton → GND`, `${input} → button → GND`)],
        code: `
const int INPUT_PIN = ${input};

volatile unsigned int pulses = 0;
unsigned int shown = 0;

void count() {
  pulses++;
}

void setup() {
  pinMode(INPUT_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(INPUT_PIN), count, FALLING);
  Serial.begin(9600);
}

void loop() {
  if (pulses != shown) {
    shown = pulses;
    Serial.println(shown);
  }
}`,
      };
    },
  },
  /* Network: boards with WiFi, on the virtual network */
  {
    id: 'web-server',
    group: 'network',
    name: { tr: 'Web sayfasından LED', en: 'LED from a web page' },
    uses: ['serial', 'wifi'],
    build: ({ digital, t, wifi }) => {
      const led = digital();
      return {
        wiring: [
          t(`${led} → 220 Ω direnç → LED anot (+), LED katot (−) → GND`, `${led} → 220 Ω resistor → LED anode (+), LED cathode (−) → GND`),
          t('Sayfayı Araçlar › Sanal ağ kartında açın.', 'Open the page in Tools › Virtual network.'),
        ],
        code: `
#include <${wifi.header}>
#include <${wifi.server}.h>

const int LED = ${led};
${wifi.server} server(80);

void page() {
  bool on = digitalRead(LED);
  String html = "<meta charset='utf-8'><body style='font:20px system-ui;text-align:center'>";
  html += on ? "<h1>${t('LED yanıyor', 'The LED is on')}</h1>" : "<h1>${t('LED sönük', 'The LED is off')}</h1>";
  html += on ? "<a href='/off'>${t('Söndür', 'Switch off')}</a>" : "<a href='/on'>${t('Yak', 'Switch on')}</a>";
  server.send(200, "text/html", html);
}

void switchOn() {
  digitalWrite(LED, HIGH);
  page();
}

void switchOff() {
  digitalWrite(LED, LOW);
  page();
}

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(115200);
  WiFi.begin("ArcLabs", "12345678");
  while (WiFi.status() != WL_CONNECTED) delay(200);
  Serial.println(WiFi.localIP());
  server.on("/", page);
  server.on("/on", switchOn);
  server.on("/off", switchOff);
  server.begin();
}

void loop() {
  server.handleClient();
  delay(2);
}`,
      };
    },
  },
  {
    id: 'http-client',
    group: 'network',
    name: { tr: 'Ölçümü internete gönder', en: 'Send a measurement to the internet' },
    uses: ['serial', 'wifi'],
    build: ({ analog, t, wifi }) => {
      const sensor = analog();
      return {
        wiring: [t(`Potansiyometre: orta uç → ${sensor}, dış uçlar → 3V3 ve GND`, `Potentiometer: middle → ${sensor}, outer pins → 3V3 and GND`), t('Gönderilenler Araçlar › Sanal ağ kartında çizilir.', 'What is sent is drawn in Tools › Virtual network.')],
        code: `
#include <${wifi.header}>
#include <${wifi.client}>

const int SENSOR = ${sensor};

void setup() {
  Serial.begin(115200);
  WiFi.begin("ArcLabs", "12345678");
  while (WiFi.status() != WL_CONNECTED) delay(200);
}

void loop() {
  int value = analogRead(SENSOR);
  WiFiClient client;
  HTTPClient http;
  // ${t('Gerçek ThingSpeak en sık 15 saniyede bir veri kabul eder.', 'The real ThingSpeak takes data every 15 seconds at most.')}
  http.begin(client, "http://api.thingspeak.com/update?api_key=KEY&field1=" + String(value));
  int code = http.GET();
  Serial.print(value);
  Serial.print(" -> ");
  Serial.println(code);
  http.end();
  delay(2000);
}`,
      };
    },
  },
  {
    id: 'mqtt',
    group: 'network',
    name: { tr: 'MQTT ile haberleşme', en: 'Messages over MQTT' },
    uses: ['serial', 'wifi'],
    build: ({ digital, t, wifi }) => {
      const led = digital();
      return {
        wiring: [t(`${led} → 220 Ω direnç → LED anot (+), LED katot (−) → GND`, `${led} → 220 Ω resistor → LED anode (+), LED cathode (−) → GND`), t('İletiyi Araçlar › Sanal ağ kartından yayımlayın: 1 yakar, 0 söndürür.', 'Publish the message in Tools › Virtual network: 1 switches on, 0 off.')],
        code: `
#include <${wifi.header}>
#include <PubSubClient.h>

const int LED = ${led};
WiFiClient network;
PubSubClient mqtt(network);

void received(char* topic, byte* data, unsigned int length) {
  bool on = length > 0 && data[0] == '1';
  digitalWrite(LED, on);
  mqtt.publish("${t('ev/durum', 'home/state')}", on ? "1" : "0");
}

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(115200);
  WiFi.begin("ArcLabs", "12345678");
  while (WiFi.status() != WL_CONNECTED) delay(200);
  mqtt.setServer("broker.hivemq.com", 1883);
  mqtt.setCallback(received);
}

void loop() {
  if (!mqtt.connected() && mqtt.connect("board")) mqtt.subscribe("${t('ev/lamba', 'home/lamp')}");
  mqtt.loop();
  delay(10);
}`,
      };
    },
  },
  /* MicroPython */
  {
    id: 'py-empty',
    group: 'python',
    name: { tr: 'Boş MicroPython kodu', en: 'Empty MicroPython code' },
    uses: ['python'],
    build: ({ t }) => ({
      wiring: [],
      code: `
from machine import Pin
import time

# ${t('Buradakiler başlangıçta bir kez çalışır.', 'What stands here runs once at the start.')}
print("${t('Basladi', 'Started')}")

while True:
    # ${t('Buradakiler sürekli tekrarlanır.', 'What stands here repeats forever.')}
    time.sleep(1)`,
    }),
  },
  {
    id: 'py-blink',
    group: 'python',
    name: { tr: 'LED yak-söndür', en: 'Blink an LED' },
    uses: ['python'],
    build: ({ digital, t }) => {
      const led = digital();
      return {
        wiring: [t(`${led} → 220 Ω direnç → LED anot (+), LED katot (−) → GND`, `${led} → 220 Ω resistor → LED anode (+), LED cathode (−) → GND`)],
        code: `
from machine import Pin
import time

led = Pin(${led}, Pin.OUT)

while True:
    led.on()
    time.sleep(0.5)
    led.off()
    time.sleep(0.5)`,
      };
    },
  },
  {
    id: 'py-button',
    group: 'python',
    name: { tr: 'Buton ve kesme', en: 'Button and interrupt' },
    uses: ['python'],
    build: ({ digital, t }) => {
      const [button, led] = [digital(), digital()];
      return {
        wiring: [t(`Buton: bir ucu ${button}, öteki ucu GND`, `Button: one side to ${button}, the other to GND`), t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`)],
        code: `
from machine import Pin
import time

led = Pin(${led}, Pin.OUT)
button = Pin(${button}, Pin.IN, Pin.PULL_UP)
last = 0

def pressed(pin):
    global last
    # ${t('Titreşen kontak 200 ms içinde bir kez sayılır.', 'A bouncing contact counts once within 200 ms.')}
    if time.ticks_diff(time.ticks_ms(), last) > 200:
        last = time.ticks_ms()
        led.value(not led.value())
        print("LED:", led.value())

button.irq(trigger=Pin.IRQ_FALLING, handler=pressed)

while True:
    time.sleep(1)`,
      };
    },
  },
  {
    id: 'py-knob',
    group: 'python',
    name: { tr: 'Potansiyometre ile parlaklık', en: 'Brightness from a potentiometer' },
    uses: ['python'],
    build: ({ analog, pwm, info, t }) => {
      const esp8266 = info.processor === 'ESP8266';
      const knob = analog();
      const led = pwm();
      const setUp = esp8266 ? 'knob = ADC(0)' : info.processor.startsWith('ESP32') ? `knob = ADC(Pin(${knob}))\nknob.atten(ADC.ATTN_11DB)  # ${t('0–3,3 V ölçer', 'measures 0–3.3 V')}` : `knob = ADC(Pin(${knob}))`;
      return {
        wiring: [t(`Potansiyometre: orta uç → ${knob}, dış uçlar → 3V3 ve GND`, `Potentiometer: middle → ${knob}, outer pins → 3V3 and GND`), t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`)],
        code: `
from machine import ADC, PWM, Pin
import time

${setUp}
led = PWM(Pin(${led}))
led.freq(1000)

while True:
    value = knob.read_u16()
    led.duty_u16(value)
    print(value)
    time.sleep(0.1)`,
      };
    },
  },
  {
    id: 'py-dht',
    group: 'python',
    name: { tr: 'DHT22 sıcaklık ve nem', en: 'DHT22 temperature and humidity' },
    uses: ['python'],
    build: ({ digital, t }) => {
      const pin = digital();
      return {
        wiring: [t(`DHT22: VDD → 3V3, DATA → ${pin} (ve 10 kΩ ile 3V3), GND → GND`, `DHT22: VDD → 3V3, DATA → ${pin} (and 10 kΩ to 3V3), GND → GND`)],
        code: `
from machine import Pin
import dht
import time

sensor = dht.DHT22(Pin(${pin}))

while True:
    time.sleep(2)
    try:
        sensor.measure()
        print(f"{sensor.temperature():.1f} C  {sensor.humidity():.1f} %")
    except OSError:
        print("${t('DHT22 yanit vermedi', 'DHT22 did not answer')}")`,
      };
    },
  },
  {
    id: 'py-oled',
    group: 'python',
    name: { tr: 'OLED ekrana yaz', en: 'Write on an OLED' },
    uses: ['python', 'i2c'],
    build: ({ info, t }) => {
      const [sda, scl] = [info.i2c?.sda ?? '', info.i2c?.scl ?? ''];
      const bus = info.processor === 'RP2040' ? `I2C(0, scl=Pin(${scl}), sda=Pin(${sda}))` : `SoftI2C(scl=Pin(${scl}), sda=Pin(${sda}))`;
      return {
        wiring: [t(`SSD1306 OLED: VCC → 3V3, GND → GND, SDA → ${sda}, SCL → ${scl}`, `SSD1306 OLED: VCC → 3V3, GND → GND, SDA → ${sda}, SCL → ${scl}`)],
        code: `
from machine import Pin, ${bus.slice(0, bus.indexOf('('))}
import ssd1306
import time

i2c = ${bus}
oled = ssd1306.SSD1306_I2C(128, 64, i2c)
seconds = 0

while True:
    oled.fill(0)
    oled.text("${t('Merhaba!', 'Hello!')}", 0, 0)
    oled.text(str(seconds) + " s", 0, 16)
    oled.rect(0, 40, 128, 12, 1)
    oled.fill_rect(2, 42, seconds % 60 * 2, 8, 1)
    oled.show()
    seconds += 1
    time.sleep(1)`,
      };
    },
  },
  {
    id: 'py-web',
    group: 'python',
    name: { tr: 'Web sunucusu', en: 'Web server' },
    uses: ['python', 'wifi'],
    build: ({ digital, t }) => {
      const led = digital();
      return {
        wiring: [t(`${led} → 220 Ω direnç → LED → GND`, `${led} → 220 Ω resistor → LED → GND`), t('Sayfayı Araçlar › Sanal ağ kartında açın.', 'Open the page in Tools › Virtual network.')],
        code: `
from machine import Pin
import network
import socket
import time

led = Pin(${led}, Pin.OUT)
wifi = network.WLAN(network.STA_IF)
wifi.active(True)
wifi.connect("ArcLabs", "12345678")
while not wifi.isconnected():
    time.sleep(0.2)
print(wifi.ifconfig()[0])

server = socket.socket()
server.bind(("0.0.0.0", 80))
server.listen(1)

while True:
    client, address = server.accept()
    request = client.recv(1024).decode()
    if "GET /on" in request:
        led.on()
    if "GET /off" in request:
        led.off()
    state = "${t('yaniyor', 'on')}" if led.value() else "${t('sonuk', 'off')}"
    client.send("HTTP/1.1 200 OK\\r\\nContent-Type: text/html\\r\\n\\r\\n")
    client.send(f"<h1>LED: {state}</h1><a href='/on'>${t('Yak', 'On')}</a> <a href='/off'>${t('Sondur', 'Off')}</a>")
    client.close()`,
      };
    },
  },
  {
    id: 'eeprom',
    group: 'advanced',
    name: { tr: 'EEPROM’da açılış sayacı', en: 'Start counter in the EEPROM' },
    uses: ['serial'],
    build: ({ t }) => ({
      wiring: [t('Bağlantı gerekmez: kart sıfırlandıkça sayaç artar.', 'No wiring needed: the counter grows with every reset.')],
      code: `
#include <EEPROM.h>

void setup() {
  Serial.begin(9600);
  int starts = EEPROM.read(0);
  if (starts == 255) starts = 0;
  starts++;
  EEPROM.write(0, starts);
  Serial.print("${t('Acilis', 'Starts')}: ");
  Serial.println(starts);
}

void loop() {
}`,
    }),
  },
];
