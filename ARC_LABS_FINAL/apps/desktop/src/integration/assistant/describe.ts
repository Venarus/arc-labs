/**
 * From a sentence to a circuit, without any network: "karanlıkta yanan lamba yap", "beep when something is closer
 * than 20 cm". The words name what is measured, what shall happen and when; from these the parts, the wiring and
 * the program are put together. Whatever was not understood is said, not guessed.
 */
import type { CircuitPlan, PartPlan } from '../build/assemble';

type Language = 'tr' | 'en';

export interface Proposal {
  plan: CircuitPlan;
  /** What was understood, as a sentence. */
  summary: string;
  /** What the user has to know: assumptions and things to do. */
  notes: readonly string[];
}

const LETTERS: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
/** Lower case without the letters only Turkish has, so that "ISIK", "ışık" and "isik" are one word. */
export const plain = (text: string): string => [...text.toLocaleLowerCase('tr').replace(/i̇/g, 'i')].map((letter) => LETTERS[letter] ?? letter).join('').replace(/[^a-z0-9.,%°\s-]/g, ' ').replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------------ */
/* What can be measured                                                */
/* ------------------------------------------------------------------ */

type InputKind = 'light' | 'temperature' | 'humidity' | 'distance' | 'motion' | 'button' | 'knob' | 'soil' | 'gas' | 'sound' | 'flame' | 'water';
type Sense = 'above' | 'below' | 'on';

interface InputSpec {
  words: RegExp;
  name: readonly [string, string];
  /** Name of the variable. */
  variable: readonly [string, string];
  unit: string;
  /** Words that ask for a high or a low value; `on` measures yes or no. */
  high?: RegExp;
  low?: RegExp;
  usual: Sense;
  limits?: { above: number; below: number };
  /** Reads a number that belongs to this quantity out of the text. */
  figure?: RegExp;
  float?: boolean;
}

const INPUTS: Readonly<Record<InputKind, InputSpec>> = {
  light: { words: /\b(karanli\w*|aydinli\w*|gece\w*|gunduz\w*|ldr|isik (?:seviyesi|siddeti|sensoru|algilayici\w*|azal\w*|art\w*)|hava karar\w*|gunes\w*|ortam isig\w*|dark\w*|night\w*|daylight|bright\w*|light (?:level|sensor)|gets light|sunlight|sunset)\b/, name: ['ışık', 'light'], variable: ['isik', 'light'], unit: '', low: /\b(karanli\w*|gece\w*|karar\w*|azal\w*|dark\w*|night\w*|sunset|dim)\b/, high: /\b(aydinli\w*|gunduz\w*|gunes\w*|art\w*|bright\w*|daylight|gets light|sunlight)\b/, usual: 'below', limits: { below: 400, above: 700 } },
  temperature: { words: /\b(sicak\w*|soguk\w*|sogu\w*|derece\w*|termometre\w*|isin\w*|temperature|hot\w*|cold\w*|warm\w*|degrees?|celsius|thermometer|heat\w*)\b/, name: ['sıcaklık', 'temperature'], variable: ['sicaklik', 'temperature'], unit: 'C', high: /\b(sicak (?:olunca|oldugunda|ise)|sicakla\w*|isin\w*|gec\w*|as(?:inca|arsa|ar)|ust\w*|yuksel\w*|cik\w*|hot\w*|warm\w*|above|over|exceed\w*|higher|rises?)\b/, low: /\b(soguk\w*|sogu\w*|alti\w*|dus\w*|cold\w*|below|under|lower|drops?|falls?)\b/, usual: 'above', limits: { above: 28, below: 18 }, figure: /(-?\d+(?:[.,]\d+)?)\s*(?:°\s*c?|derece\w*|c\b|degrees?|celsius)/, float: true },
  humidity: { words: /\b(havanin nem\w*|hava nem\w*|nemli\w*|nem (?:orani|sensoru|olc\w*)|ortam nem\w*|humid\w*|(?<!toprak )nem(?:i|in)?)\b/, name: ['nem', 'humidity'], variable: ['nem', 'humidity'], unit: '%', high: /\b(nemli\w*|gec\w*|as(?:inca|arsa)|ust\w*|yuksel\w*|above|over|humid)\b/, low: /\b(kuru\w*|alti\w*|dus\w*|below|under|dry)\b/, usual: 'above', limits: { above: 70, below: 30 }, figure: /(?:%\s*(\d+)|yuzde (\d+)|(\d+)\s*(?:%|percent))/, float: true },
  distance: { words: /\b(mesafe\w*|yaklas\w*|yakin\w*|uzak\w*|engel\w*|park\w*|\d+\s*(?:cm|santim\w*)|distance|near\w*|close\w*|obstacle\w*|approach\w*|centimet\w*|ultrason\w*|hc-?sr04)\b/, name: ['mesafe', 'distance'], variable: ['mesafe', 'distance'], unit: 'cm', high: /\b(uzaklas\w*|uzakta\w*|farther|further|away)\b/, low: /\b(yaklas\w*|yakin\w*|alti\w*|az\b|engel\w*|near\w*|close\w*|below|under|less|approach\w*)\b/, usual: 'below', limits: { below: 20, above: 50 }, figure: /(\d+(?:[.,]\d+)?)\s*(?:cm|santim\w*|centimet\w*)/, float: true },
  motion: { words: /\b(hareket\w*|biri (?:gec\w*|gel\w*|gir\w*)|insan\w*|pir\b|motion|movement|someone|somebody|person|intrud\w*)\b/, name: ['hareket', 'motion'], variable: ['hareket', 'motion'], unit: '', usual: 'on' },
  button: { words: /\b(buton\w*|dugme\w*|tus\w*|bas(?:inca|ildiginda|ili|tigimda|arsam|ma)\w*|button\w*|press\w*|push\w*)\b/, name: ['buton', 'button'], variable: ['basili', 'pressed'], unit: '', usual: 'on' },
  knob: { words: /\b(potansiyometre\w*|pot(?:la|u)?\b|ayar dugme\w*|cevir\w*|cevrilen|knob\w*|potentiometer\w*|dial\w*|dimmer|kis(?:ma|ilabil\w*))\b/, name: ['potansiyometre', 'potentiometer'], variable: ['ayar', 'knob'], unit: '', high: /\b(ust\w*|gec\w*|above|over)\b/, low: /\b(alti\w*|below|under)\b/, usual: 'above', limits: { above: 512, below: 512 } },
  soil: { words: /\b(toprak\w*|bitki\w*|saksi\w*|cicek\w*|cicegi\w*|sulama\w*|sula(?:yan|sin)|soil\w*|plant\w*|watering)\b/, name: ['toprak nemi', 'soil moisture'], variable: ['toprak', 'soil'], unit: '%', high: /\b(islak\w*|nemli\w*|wet|moist)\b/, low: /\b(kuru\w*|susa\w*|sula\w*|dry|thirsty|needs? water)\b/, usual: 'below', limits: { below: 35, above: 70 }, figure: /(?:%\s*(\d+)|yuzde (\d+)|(\d+)\s*(?:%|percent))/ },
  gas: { words: /\b(gaz\w*|duman\w*|mq-?2|gas\w*|smoke\w*)\b/, name: ['gaz ve duman', 'gas and smoke'], variable: ['gaz', 'gas'], unit: '', usual: 'above', limits: { above: 400, below: 200 } },
  sound: { words: /\b(alkis\w*|el cirp\w*|gurultu\w*|ses (?:olunca|duyunca|seviyesi|algila\w*|sensoru)|clap\w*|nois\w*|sound (?:sensor|level)|loud\w*)\b/, name: ['ses', 'sound'], variable: ['ses', 'sound'], unit: '', usual: 'on' },
  flame: { words: /\b(alev\w*|yangin\w*|ates\w*|flame\w*|fire\b)\b/, name: ['alev', 'flame'], variable: ['alev', 'flame'], unit: '', usual: 'on' },
  water: { words: /\b(su bas\w*|su seviye\w*|su kac\w*|su dol\w*|yagmur\w*|water level|leak\w*|flood\w*|rain\w*)\b/, name: ['su seviyesi', 'water level'], variable: ['su', 'water'], unit: '', usual: 'above', limits: { above: 300, below: 100 } },
};

/* ------------------------------------------------------------------ */
/* What can happen                                                     */
/* ------------------------------------------------------------------ */

type OutputKind = 'led' | 'buzzer' | 'servo' | 'motor' | 'relay' | 'strip' | 'oled' | 'lcd' | 'serial' | 'traffic';

const OUTPUTS: Readonly<Record<OutputKind, { words: RegExp; name: readonly [string, string] }>> = {
  traffic: { words: /\b(trafik (?:isi\w+|lamba\w*)|traffic lights?)\b/, name: ['trafik ışığı', 'traffic light'] },
  strip: { words: /\b(neopixel\w*|ws2812\w*|led serit\w*|serit led\w*|renkli (?:led|isik|lamba)\w*|gokkusagi\w*|rgb\w*|led strip|colou?r(?:ful|ed)? (?:led|light|lamp)s?|rainbow)\b/, name: ['renkli LED', 'colour LED'] },
  led: { words: /\b(led\w*|lamba\w*|ampul\w*|isi(?:k|g[iı])\w* (?:yak\w*|yan\w*|ac\w*|sonsun|son\w*)|yan(?:an|sin|ip|acak)\w*|yak(?:an|sin|\b)|aydinlat\w*|lights? up|lamp\w*|turns? on (?:a |the )?light|light (?:on|that|which)|a light|blink\w*|flash\w*|night ?light)\b/, name: ['LED', 'LED'] },
  buzzer: { words: /\b(buzzer\w*|alarm\w*|ot(?:sun|en|er|ecek)|bip\w*|zil\w*|siren\w*|ses (?:cikar\w*|ver\w*|cal\w*)|uyar\w*|beep\w*|bell\w*|warns?|warning|makes? (?:a )?(?:noise|sound))\b/, name: ['buzzer', 'buzzer'] },
  servo: { words: /\b(servo\w*|kapi\w* (?:ac\w*|kapa\w*)|bariyer\w*|kapak\w*|kol(?:u|unu) (?:kaldir\w*|dondur\w*)|gate\w*|barrier\w*|opens? (?:a |the )?(?:door|lid)|arm\b)\b/, name: ['servo', 'servo'] },
  relay: { words: /\b(role\w*|priz\w*|220 ?v\w*|relay\w*|mains|socket)\b/, name: ['röle', 'relay'] },
  motor: { words: /\b(motor\w*|fan\w*|vantilator\w*|pervane\w*|sogut\w*|pompa\w*|sula(?:yan|sin|r)|pump\w*|cool\w*|propeller)\b/, name: ['motor', 'motor'] },
  lcd: { words: /\b(lcd\w*|16x2)\b/, name: ['LCD ekran', 'LCD'] },
  oled: { words: /\b(oled\w*|ekran\w*|goster\w*|display\w*|screen\w*|shows?)\b/, name: ['OLED ekran', 'OLED display'] },
  serial: { words: /\b(seri (?:port|ekran|monitor)\w*|serial\w*)\b/, name: ['seri ekran', 'serial monitor'] },
};

const COLORS: readonly { words: RegExp; hex: string; rgb: string }[] = [
  { words: /\b(kirmizi|red)\b/, hex: '#e0261c', rgb: '255, 0, 0' },
  { words: /\b(yesil|green)\b/, hex: '#22a447', rgb: '0, 255, 0' },
  { words: /\b(mavi|blue)\b/, hex: '#2b6cff', rgb: '0, 60, 255' },
  { words: /\b(sari|yellow)\b/, hex: '#f2c200', rgb: '255, 190, 0' },
  { words: /\b(beyaz|white)\b/, hex: '#ffffff', rgb: '255, 255, 255' },
];

export interface Understanding {
  inputs: { kind: InputKind; sense: Sense; limit: number; given: boolean }[];
  outputs: OutputKind[];
  /** Several conditions hold together, or one is enough. */
  any: boolean;
  /** The output follows the value instead of switching. */
  follows: boolean;
  /** Every press switches over. */
  toggles: boolean;
  /** Stays on for so many seconds after the condition. */
  hold: number | null;
  /** Without a condition: seconds on and off. */
  period: number;
  color: (typeof COLORS)[number] | null;
}

const number = (text: string | undefined): number => Number((text ?? '').replace(',', '.'));

/** Reads the sentence; null when it names nothing that could happen or be measured. */
export function understand(sentence: string): Understanding | null {
  const text = plain(sentence);
  if (text === '') return null;
  let outputs = (Object.keys(OUTPUTS) as OutputKind[]).filter((kind) => OUTPUTS[kind].words.test(text));
  const found = (Object.keys(INPUTS) as InputKind[]).filter((kind) => INPUTS[kind].words.test(text));
  // Words that fit two things: the more exact one stays.
  if (outputs.includes('traffic')) outputs = outputs.filter((kind) => kind !== 'led');
  if (outputs.includes('strip')) outputs = outputs.filter((kind) => kind !== 'led');
  if (outputs.includes('lcd')) outputs = outputs.filter((kind) => kind !== 'oled');
  if (outputs.includes('servo') && !/\b(motor(?!u)|fan|pompa|pump)/.test(text.replace(/servo motor\w*/g, ''))) outputs = outputs.filter((kind) => kind !== 'motor');
  if (outputs.includes('relay') && !/\b(motor|fan|pompa|pump)/.test(text)) outputs = outputs.filter((kind) => kind !== 'motor');
  // "fire alarm" is a flame, "park sensor" a distance; "yanan" next to a named lamp adds nothing.
  let inputs = found.filter((kind) => !(kind === 'humidity' && found.includes('soil') && !/\bhava/.test(text)) && !(kind === 'button' && found.includes('knob') && !/\bbas/.test(text)));
  if (inputs.includes('water') && inputs.includes('soil')) inputs = inputs.filter((kind) => kind !== 'water');
  if (outputs.length === 0 && inputs.length === 0) return null;

  const hold = /(\d+(?:[.,]\d+)?)\s*(saniye|sn|dakika|dk|seconds?|secs?|minutes?|mins?)\s*(?:boyunca|sonra|sure\w*|kal\w*|acik|yan\w*|cal\w*|calis\w*|ot\w*|don\w*|later|long|$)|(?:for|after)\s+(\d+(?:[.,]\d+)?)\s*(seconds?|secs?|minutes?|mins?)/.exec(text);
  const seconds = hold ? number(hold[1] ?? hold[3]) * (/^(dak|dk|min)/.test(hold[2] ?? hold[4] ?? '') ? 60 : 1) : null;
  const every = /(?:her|every)\s+(\d+(?:[.,]\d+)?)?\s*(saniye\w*|sn|seconds?)|(\d+(?:[.,]\d+)?)\s*(?:saniye\w*|sn|seconds?) (?:aralik\w*|arayla|intervals?)/.exec(text);
  const follows = inputs.some((kind) => INPUTS[kind].usual !== 'on') && (inputs.includes('knob') || /\b(gore|orantili\w*|arttikca|azaldikca|yaklastikca|uzaklastikca|kademeli|ayarla\w*|kontrol|according|proportional\w*|follow\w*|depending|adjust\w*|control\w*|the (?:closer|brighter|hotter))\b/.test(text)) && !/\b(gec(?:ince|erse)|as(?:inca|arsa)|ustune|altina|above|below)\b/.test(text);
  return {
    inputs: inputs.map((kind) => {
      const spec = INPUTS[kind];
      if (spec.usual === 'on') return { kind, sense: 'on', limit: 0, given: false };
      const [high, low] = [spec.high?.test(text) ?? false, spec.low?.test(text) ?? false];
      const sense: Sense = high === low ? spec.usual : high ? 'above' : 'below';
      const figure = spec.figure?.exec(text);
      const given = figure ? number(figure[1] ?? figure[2] ?? figure[3]) : Number.NaN;
      return { kind, sense, limit: Number.isFinite(given) ? given : (spec.limits as { above: number; below: number })[sense as 'above' | 'below'], given: Number.isFinite(given) };
    }),
    outputs,
    any: /\b(veya|ya da|yahut|or)\b/.test(text),
    follows,
    toggles: inputs.includes('button') && /\b(her bas\w*|bir daha bas\w*|tekrar bas\w*|ac ?-?kapa\w*|ac kapat\w*|each press|every press|toggles?|again)\b/.test(text),
    hold: every ? null : seconds,
    period: every ? number(every[1] ?? every[3] ?? '1') || 1 : 1,
    color: COLORS.find((color) => color.words.test(text)) ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Parts, wires and code                                               */
/* ------------------------------------------------------------------ */

/** Collects parts, nets and pieces of the program; gives out the pins of the Uno. */
class Draft {
  readonly parts: PartPlan[] = [{ reference: 'A1', definitionId: 'board-arduino-uno-r3' }];
  readonly nets: Record<string, string[]> = { '5V': ['A1.5v'], GND: ['A1.gnd'] };
  readonly includes = new Set<string>();
  readonly constants: string[] = [];
  readonly globals: string[] = [];
  readonly setup: string[] = [];
  readonly functions: string[] = [];
  private readonly counts = new Map<string, number>();
  private readonly digital = [2, 4, 7, 8, 12, 13];
  private readonly pwm = [9, 10, 6, 5, 3, 11];
  private readonly analog = ['A0', 'A1', 'A2', 'A3'];

  add(prefix: string, definitionId: string, parameters?: PartPlan['parameters']): string {
    const count = (this.counts.get(prefix) ?? 0) + 1;
    this.counts.set(prefix, count);
    const reference = `${prefix}${count}`;
    this.parts.push({ reference, definitionId, ...(parameters ? { parameters } : {}) });
    return reference;
  }
  join(net: string, ...pins: string[]): void {
    (this.nets[net] ??= []).push(...pins);
  }
  pin(kind: 'digital' | 'pwm' | 'analog', net: string): string {
    const pool = kind === 'digital' ? (this.digital.length > 0 ? this.digital : this.pwm) : kind === 'pwm' ? this.pwm : this.analog;
    const pin = String(pool.shift() ?? 'A3');
    this.join(net, `A1.${pin.startsWith('A') ? pin.toLowerCase() : `d${pin}`}`);
    return pin;
  }
}

/** A resistor between two nets. */
const resistor = (draft: Draft, ohms: number, from: string, to: string): void => {
  const reference = draft.add('R', 'resistor-axial', { resistance: ohms });
  draft.join(from, `${reference}.1`);
  draft.join(to, `${reference}.2`);
};

interface Reading {
  /** Lines that read the value into its variable. */
  lines: string[];
  test: string;
  /** The value as 0 … 255 for outputs that follow it. */
  level: string;
}

function buildInput(draft: Draft, input: Understanding['inputs'][number], language: Language, held: { dht: string | null }): Reading {
  const { kind, sense, limit } = input;
  const spec = INPUTS[kind];
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const variable = spec.variable[language === 'en' ? 1 : 0];
  const PIN = variable.toUpperCase();
  const LIMIT = `${say('ESIK', 'LIMIT')}_${PIN}`;
  const declare = (name: string, value: string, remark: string): void => void draft.constants.push(`const int ${name} = ${value};${remark ? `  // ${remark}` : ''}`);
  const threshold = (): string => {
    draft.constants.push(`const ${spec.float ? 'float' : 'int'} ${LIMIT} = ${spec.float && Number.isInteger(limit) ? `${limit}.0` : limit};  // ${sense === 'above' ? say('bundan büyükse', 'when above') : say('bundan küçükse', 'when below')}${spec.unit ? ` (${spec.unit})` : ''}`);
    return `${variable} ${sense === 'above' ? '>' : '<'} ${LIMIT}`;
  };
  const analog = (remark: string): string => {
    const pin = draft.pin('analog', PIN);
    declare(PIN, pin, remark);
    return `int ${variable} = analogRead(${PIN});`;
  };
  const switched = (remark: string, level: 'HIGH' | 'LOW'): Reading => {
    const pin = draft.pin('digital', PIN);
    declare(`${PIN}_${say('BACAGI', 'PIN')}`, pin, remark);
    const name = `${PIN}_${say('BACAGI', 'PIN')}`;
    draft.setup.push(`pinMode(${name}, ${kind === 'button' ? 'INPUT_PULLUP' : 'INPUT'});`);
    return { lines: [`bool ${variable} = digitalRead(${name}) == ${level};`], test: variable, level: `${variable} ? 255 : 0` };
  };
  switch (kind) {
    case 'light': {
      const sensor = draft.add('S', 'photoresistor-gl5528');
      draft.join('5V', `${sensor}.1`);
      draft.join(PIN, `${sensor}.2`);
      resistor(draft, 10_000, PIN, 'GND');
      return { lines: [analog(say('LDR ve 10 kΩ gerilim bölücü: aydınlıkta büyür', 'LDR and 10 kΩ divider: grows with light'))], test: threshold(), level: `map(${variable}, 0, 1023, ${sense === 'below' ? '255, 0' : '0, 255'})` };
    }
    case 'knob': {
      const knob = draft.add('RV', 'potentiometer-rotary-9mm');
      // Turned to the right the value grows.
      draft.join('GND', `${knob}.p1`);
      draft.join(PIN, `${knob}.p2`);
      draft.join('5V', `${knob}.p3`);
      return { lines: [analog(say('potansiyometrenin orta ucu', 'middle pin of the potentiometer'))], test: threshold(), level: `map(${variable}, 0, 1023, 0, 255)` };
    }
    case 'soil': {
      const sensor = draft.add('S', 'sensor-soil-moisture-capacitive');
      draft.join('5V', `${sensor}.vcc`);
      draft.join('GND', `${sensor}.gnd`);
      draft.join(PIN, `${sensor}.aout`);
      const pin = draft.pin('analog', PIN);
      declare(PIN, pin, say('kapasitif toprak nemi sensörü', 'capacitive soil moisture sensor'));
      return { lines: [`// ${say('Kuru toprakta yaklaşık 573, ıslakta 246 okunur; kendi sensörünüzle ayarlayın.', 'About 573 in dry soil, 246 in wet; adjust it to your sensor.')}`, `int ${variable} = constrain(map(analogRead(${PIN}), 573, 246, 0, 100), 0, 100);`], test: threshold(), level: `map(${variable}, 0, 100, ${sense === 'below' ? '255, 0' : '0, 255'})` };
    }
    case 'gas':
    case 'water': {
      const sensor = draft.add('S', kind === 'gas' ? 'ntc.sen.mq-2-module' : 'ntc.sen.water-level-sensor');
      const pins = kind === 'gas' ? { plus: 'p1', minus: 'p2', out: 'p4' } : { plus: 'p2', minus: 'p1', out: 'p3' };
      draft.join('5V', `${sensor}.${pins.plus}`);
      draft.join('GND', `${sensor}.${pins.minus}`);
      draft.join(PIN, `${sensor}.${pins.out}`);
      return { lines: [analog(kind === 'gas' ? say('MQ-2 modülünün AO çıkışı', 'output AO of the MQ-2 module') : say('su seviyesi sensörünün S çıkışı', 'output S of the water sensor'))], test: threshold(), level: `map(${variable}, 0, 1023, 0, 255)` };
    }
    case 'temperature':
    case 'humidity': {
      if (held.dht === null) {
        const sensor = draft.add('S', 'sensor-dht22');
        draft.join('5V', `${sensor}.vdd`);
        draft.join('GND', `${sensor}.gnd`);
        draft.join('DHT', `${sensor}.data`);
        resistor(draft, 10_000, '5V', 'DHT');
        held.dht = draft.pin('digital', 'DHT');
        draft.includes.add('DHT.h');
        draft.globals.push(`DHT dht(${held.dht}, DHT22);`);
        draft.setup.push('dht.begin();');
      }
      return { lines: [`float ${variable} = dht.${kind === 'temperature' ? 'readTemperature' : 'readHumidity'}();`], test: threshold(), level: kind === 'temperature' ? `constrain(map(${variable}, 15, 40, 0, 255), 0, 255)` : `map(${variable}, 0, 100, 0, 255)` };
    }
    case 'distance': {
      const sensor = draft.add('S', 'sensor-hc-sr04');
      draft.join('5V', `${sensor}.vcc`);
      draft.join('GND', `${sensor}.gnd`);
      draft.join('TRIG', `${sensor}.trig`);
      draft.join('ECHO', `${sensor}.echo`);
      declare('TRIG', draft.pin('digital', 'TRIG'), '');
      declare('ECHO', draft.pin('digital', 'ECHO'), '');
      draft.setup.push('pinMode(TRIG, OUTPUT);', 'pinMode(ECHO, INPUT);');
      const [measure, time] = [say('mesafeOlc', 'measureDistance'), say('sure', 'time')];
      draft.functions.push([`// ${say('Sesin gidiş dönüşü 1 cm için 58 mikrosaniye sürer; yankı yoksa 400 cm.', 'Sound takes 58 microseconds for 1 cm and back; 400 cm without an echo.')}`, `float ${measure}() {`, '  digitalWrite(TRIG, LOW);', '  delayMicroseconds(2);', '  digitalWrite(TRIG, HIGH);', '  delayMicroseconds(10);', '  digitalWrite(TRIG, LOW);', `  long ${time} = pulseIn(ECHO, HIGH, 30000);`, `  return ${time} == 0 ? 400 : ${time} / 58.0;`, '}'].join('\n'));
      return { lines: [`float ${variable} = ${measure}();`], test: threshold(), level: `constrain(map(${variable}, 5, 60, ${sense === 'above' ? '0, 255' : '255, 0'}), 0, 255)` };
    }
    case 'motion': {
      const sensor = draft.add('S', 'sensor-pir-hc-sr501');
      draft.join('5V', `${sensor}.vcc`);
      draft.join('GND', `${sensor}.gnd`);
      draft.join(PIN, `${sensor}.out`);
      return switched(say('PIR modülünün çıkışı', 'output of the PIR module'), 'HIGH');
    }
    case 'button': {
      const button = draft.add('SW', 'button-tactile-6mm');
      draft.join(PIN, `${button}.p1`);
      draft.join('GND', `${button}.p3`);
      return switched(say('buton, öteki ucu GND’de', 'button, its other side at GND'), 'LOW');
    }
    default: {
      const sensor = draft.add('S', kind === 'sound' ? 'ntc.sen.ky-038' : 'ntc.sen.ky-026');
      draft.join('5V', `${sensor}.p3`);
      draft.join('GND', `${sensor}.p2`);
      draft.join(PIN, `${sensor}.p4`);
      return switched(say('modülün DO çıkışı', 'output DO of the module'), 'HIGH');
    }
  }
}

interface Action {
  on: string[];
  off: string[];
  /** Follows a level of 0 … 255. */
  follow: ((level: string) => string[]) | null;
}

function buildOutput(draft: Draft, kind: OutputKind, wanted: Understanding, language: Language): Action | null {
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const drive = (name: string, pin: string, remark = ''): void => {
    draft.constants.push(`const int ${name} = ${pin};${remark ? `  // ${remark}` : ''}`);
    draft.setup.push(`pinMode(${name}, OUTPUT);`);
  };
  switch (kind) {
    case 'led': {
      const led = draft.add('D', 'led-5mm', wanted.color ? { color: wanted.color.hex } : undefined);
      resistor(draft, 220, 'LED', 'ANOT');
      draft.join('ANOT', `${led}.anode`);
      draft.join('GND', `${led}.cathode`);
      drive('LED', draft.pin('pwm', 'LED'));
      return { on: ['digitalWrite(LED, HIGH);'], off: ['digitalWrite(LED, LOW);'], follow: (level) => [`analogWrite(LED, ${level});`] };
    }
    case 'buzzer': {
      const buzzer = draft.add('BZ', 'buzzer-active');
      draft.join('BUZZER', `${buzzer}.pos`);
      draft.join('GND', `${buzzer}.neg`);
      drive('BUZZER', draft.pin('digital', 'BUZZER'));
      return { on: ['digitalWrite(BUZZER, HIGH);'], off: ['digitalWrite(BUZZER, LOW);'], follow: null };
    }
    case 'servo': {
      const servo = draft.add('M', 'motor-servo-sg90');
      draft.join('5V', `${servo}.vcc`);
      draft.join('GND', `${servo}.gnd`);
      draft.join('SERVO', `${servo}.signal`);
      const pin = draft.pin('pwm', 'SERVO');
      draft.includes.add('Servo.h');
      draft.globals.push('Servo servo;');
      draft.setup.push(`servo.attach(${pin});`, 'servo.write(0);');
      return { on: ['servo.write(90);'], off: ['servo.write(0);'], follow: (level) => [`servo.write(map(${level}, 0, 255, 0, 180));`] };
    }
    case 'motor': {
      const [motor, transistor, diode] = [draft.add('M', 'motor-dc-130'), draft.add('Q', 'ntc.dsc.2n2222a.to-18'), draft.add('D', 'diode-rectifier-1n4007')];
      draft.join('5V', `${motor}.pos`, `${diode}.cathode`);
      draft.join('MOTOR_EKSI', `${motor}.neg`, `${diode}.anode`, `${transistor}.p3`);
      draft.join('BEYZ', `${transistor}.p2`);
      draft.join('GND', `${transistor}.p1`);
      resistor(draft, 470, 'MOTOR', 'BEYZ');
      drive('MOTOR', draft.pin('pwm', 'MOTOR'), say('2N2222A transistörünün beyzi', 'base of the transistor 2N2222A'));
      return { on: ['digitalWrite(MOTOR, HIGH);'], off: ['digitalWrite(MOTOR, LOW);'], follow: (level) => [`analogWrite(MOTOR, ${level});`] };
    }
    case 'relay': {
      const relay = draft.add('K', 'ntc.dmr.relay-module-2-channel');
      draft.join('5V', `${relay}.p4`);
      draft.join('GND', `${relay}.p1`);
      draft.join('ROLE', `${relay}.p2`);
      drive(say('ROLE', 'RELAY'), draft.pin('digital', 'ROLE'), say('modül LOW ile çeker', 'the module switches on with LOW'));
      const name = say('ROLE', 'RELAY');
      draft.setup.push(`digitalWrite(${name}, HIGH);`);
      return { on: [`digitalWrite(${name}, LOW);`], off: [`digitalWrite(${name}, HIGH);`], follow: null };
    }
    case 'strip': {
      const strip = draft.add('L', 'ntc.dmr.ws2812b-led-ring-12');
      draft.join('5V', `${strip}.p1`);
      draft.join('GND', `${strip}.p2`);
      draft.join('SERIT', `${strip}.p3`);
      const pin = draft.pin('digital', 'SERIT');
      const [name, paint] = [say('serit', 'strip'), say('boya', 'paint')];
      draft.includes.add('Adafruit_NeoPixel.h');
      draft.globals.push(`Adafruit_NeoPixel ${name}(12, ${pin}, NEO_GRB + NEO_KHZ800);`);
      draft.setup.push(`${name}.begin();`);
      draft.functions.push([`void ${paint}(int r, int g, int b) {`, `  ${name}.fill(${name}.Color(r, g, b));`, `  ${name}.show();`, '}'].join('\n'));
      const rgb = wanted.color?.rgb ?? '255, 120, 0';
      return { on: [`${paint}(${rgb});`], off: [`${paint}(0, 0, 0);`], follow: (level) => [`int ${say('ton', 'tone')} = ${level};`, `${paint}(${say('ton', 'tone')}, 0, 255 - ${say('ton', 'tone')});`] };
    }
    default:
      return null;
  }
}

/** Lines that write a text and a value on the display; nothing for the serial monitor, which is always written. */
function buildDisplay(draft: Draft, kind: 'oled' | 'lcd', language: Language): { begin: string[]; line(row: number, label: string, value: string | null, unit: string): string[]; end: string[] } {
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  draft.includes.add('Wire.h');
  draft.join('SDA', 'A1.a4');
  draft.join('SCL', 'A1.a5');
  if (kind === 'oled') {
    const screen = draft.add('U', 'display-oled-ssd1306');
    draft.join('3V3', 'A1.3v3', `${screen}.vcc`);
    draft.join('GND', `${screen}.gnd`);
    draft.join('SDA', `${screen}.sda`);
    draft.join('SCL', `${screen}.scl`);
    draft.includes.add('Adafruit_GFX.h');
    draft.includes.add('Adafruit_SSD1306.h');
    const name = say('ekran', 'display');
    draft.globals.push(`Adafruit_SSD1306 ${name}(128, 64, &Wire);`);
    draft.setup.push(`${name}.begin(SSD1306_SWITCHCAPVCC, 0x3C);`, `${name}.setTextColor(SSD1306_WHITE);`);
    return {
      begin: [`${name}.clearDisplay();`],
      line: (row, label, value, unit) => [`${name}.setTextSize(1);`, `${name}.setCursor(0, ${row * 32});`, `${name}.print("${label}");`, ...(value === null ? [] : [`${name}.setTextSize(2);`, `${name}.setCursor(0, ${row * 32 + 11});`, `${name}.print(${value});`, ...(unit ? [`${name}.print(" ${unit}");`] : [])])],
      end: [`${name}.display();`],
    };
  }
  const [pack, screen] = [draft.add('U', 'ntc.dmr.lcd-i2c-backpack'), draft.add('U', 'display-lcd-1602')];
  draft.join('GND', `${pack}.p1`);
  draft.join('5V', `${pack}.p2`);
  draft.join('SDA', `${pack}.p3`);
  draft.join('SCL', `${pack}.p4`);
  ['vss', 'vdd', 'v0', 'rs', 'rw', 'e', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'a', 'k'].forEach((pin, index) => draft.join(`LCD_${pin.toUpperCase()}`, `${pack}.p${index + 5}`, `${screen}.${pin}`));
  draft.includes.add('LiquidCrystal_I2C.h');
  draft.globals.push('LiquidCrystal_I2C lcd(0x27, 16, 2);');
  draft.setup.push('lcd.init();', 'lcd.backlight();');
  return {
    begin: [],
    line: (row, label, value, unit) => (row > 1 ? [] : [`lcd.setCursor(0, ${row});`, `lcd.print("${label}${value === null ? '' : ': '}");`, ...(value === null ? [] : [`lcd.print(${value});`, `lcd.print("${unit ? ` ${unit}` : ''}   ");`])]),
    end: [],
  };
}

const indent = (lines: readonly string[], depth: number): string[] => lines.map((line) => `${'  '.repeat(depth)}${line}`);

/** The circuit and the program for a sentence; null when nothing in it is known. */
export function describeCircuit(sentence: string, language: Language): Proposal | null {
  const wanted = understand(sentence);
  if (!wanted) return null;
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const at = language === 'en' ? 1 : 0;
  const notes: string[] = [];
  const draft = new Draft();
  const { inputs } = wanted;
  let { outputs } = wanted;

  if (outputs.includes('traffic')) return trafficLight(draft, sentence, language);
  // Something is measured but nothing said about what shall happen: it is shown.
  if (outputs.length === 0) outputs = ['oled'];
  const switching = outputs.filter((kind) => kind !== 'oled' && kind !== 'lcd' && kind !== 'serial');
  const display = outputs.includes('lcd') ? 'lcd' : outputs.includes('oled') ? 'oled' : null;

  const held = { dht: null as string | null };
  const readings = inputs.map((input) => ({ input, reading: buildInput(draft, input, language, held) }));
  const actions = switching.flatMap((kind) => buildOutput(draft, kind, wanted, language) ?? []);
  const screen = display ? buildDisplay(draft, display, language) : null;

  const loop: string[] = readings.flatMap(({ reading }) => reading.lines);
  if (held.dht !== null) loop.push(`if (isnan(${readings.find(({ input }) => input.kind === 'temperature' || input.kind === 'humidity')?.input.kind === 'humidity' ? INPUTS.humidity.variable[at] : INPUTS.temperature.variable[at]})) return;  // ${say('sensör yanıt vermedi', 'the sensor did not answer')}`);
  const [active, state, last] = [say('etkin', 'active'), say('durum', 'state'), say('sonAn', 'lastTime')];
  const all = (pick: (action: Action) => string[]): string[] => actions.flatMap(pick);
  const measured = readings.filter(({ input }) => INPUTS[input.kind].usual !== 'on');
  const following = wanted.follows && measured[0] ? actions.filter((action) => action.follow !== null) : [];
  let pause = 100;

  if (actions.length > 0 && following.length > 0) {
    const [first] = measured as [(typeof measured)[number]];
    loop.push(...following.flatMap((action) => (action.follow as (level: string) => string[])(first.reading.level)));
    const rest = actions.filter((action) => action.follow === null);
    if (rest.length > 0) loop.push(`if (${first.reading.test}) {`, ...indent(rest.flatMap((action) => action.on), 1), '} else {', ...indent(rest.flatMap((action) => action.off), 1), '}');
    // The limit is not used by outputs that only follow.
    else draft.constants.splice(0, draft.constants.length, ...draft.constants.filter((line) => !/ (?:ESIK|LIMIT)_/.test(line)));
    pause = 20;
  } else if (actions.length > 0 && wanted.toggles) {
    const button = readings.find(({ input }) => input.kind === 'button') as (typeof readings)[number];
    const others = readings.filter((entry) => entry !== button);
    const [before] = [say('onceki', 'before')];
    draft.globals.push(`bool ${state} = false;`, `bool ${before} = false;`);
    loop.push(`if (${button.reading.test} && !${before}) ${state} = !${state};`, `${before} = ${button.reading.test};`, `if (${[state, ...others.map(({ reading }) => reading.test)].join(' && ')}) {`, ...indent(all((action) => action.on), 1), '} else {', ...indent(all((action) => action.off), 1), '}');
    pause = 30;
  } else if (actions.length > 0 && readings.length > 0) {
    const test = readings.map(({ reading }) => reading.test).join(wanted.any ? ' || ' : ' && ');
    if (wanted.hold !== null) {
      draft.globals.push(`unsigned long ${last} = 0;`, `bool ${state} = false;`);
      draft.constants.push(`const unsigned long ${say('SURE', 'DURATION')} = ${Math.round(wanted.hold * 1000)};  // ms`);
      loop.push(`if (${test}) {`, `  ${last} = millis();`, `  ${state} = true;`, '}', `if (${state} && millis() - ${last} >= ${say('SURE', 'DURATION')}) ${state} = false;`, `if (${state}) {`, ...indent(all((action) => action.on), 1), '} else {', ...indent(all((action) => action.off), 1), '}');
    } else loop.push(`bool ${active} = ${test};`, `if (${active}) {`, ...indent(all((action) => action.on), 1), '} else {', ...indent(all((action) => action.off), 1), '}');
  } else if (actions.length > 0) {
    const half = Math.round((wanted.period * 1000) / (wanted.period === 1 ? 2 : 1));
    loop.push(...all((action) => action.on), `delay(${half});`, ...all((action) => action.off), `delay(${half});`);
    pause = 0;
  }

  const title = (input: (typeof inputs)[number]): string => plain(INPUTS[input.kind].name[at]).replace(/^./, (letter) => letter.toUpperCase());
  if (screen) {
    const shown = measured.length > 0 ? measured : readings;
    loop.push(...screen.begin);
    if (shown.length === 0) {
      loop.push(...screen.line(0, say('Merhaba!', 'Hello!'), null, ''), ...screen.line(1, say('Gecen sure', 'Uptime'), 'millis() / 1000', 's'));
      pause = Math.max(pause, 200);
    }
    shown.slice(0, 2).forEach(({ input }, row) => loop.push(...screen.line(row, title(input), INPUTS[input.kind].float ? `${INPUTS[input.kind].variable[at]}, 1` : INPUTS[input.kind].variable[at], INPUTS[input.kind].unit)));
    loop.push(...screen.end);
  }
  if (measured.length > 0) {
    draft.setup.unshift('Serial.begin(9600);');
    for (const { input } of measured) loop.push(`Serial.print("${title(input)}: ");`, `Serial.println(${INPUTS[input.kind].variable[at]});`);
  }
  if (held.dht !== null) pause = Math.max(pause, 2000);
  if (pause > 0) loop.push(`delay(${pause});${held.dht === null ? '' : `  // ${say('DHT22 iki saniyede bir ölçer', 'the DHT22 measures every two seconds')}`}`);

  const code = [
    `// ${sentence.trim().replace(/\s+/g, ' ').slice(0, 110)}`,
    ...(draft.includes.size > 0 ? ['', ...[...draft.includes].map((header) => `#include <${header}>`)] : []),
    ...(draft.constants.length > 0 ? ['', ...draft.constants] : []),
    ...(draft.globals.length > 0 ? ['', ...draft.globals] : []),
    ...draft.functions.flatMap((text) => ['', text]),
    '',
    'void setup() {',
    ...indent(draft.setup, 1),
    '}',
    '',
    'void loop() {',
    ...indent(loop, 1),
    '}',
    '',
  ].join('\n');

  /* ---------------- what was understood ---------------- */

  const condition = (input: (typeof inputs)[number]): string => {
    const spec = INPUTS[input.kind];
    const name = spec.name[at];
    if (input.sense === 'on') return input.kind === 'button' ? say(wanted.toggles ? 'butona her basışta' : 'butona basılınca', wanted.toggles ? 'with every press of the button' : 'while the button is pressed') : say(`${name} algılanınca`, `when ${name} is detected`);
    const figure = `${input.limit}${spec.unit ? ` ${spec.unit === 'C' ? '°C' : spec.unit}` : ''}`;
    return input.sense === 'above' ? say(`${name} ${figure} değerini geçince`, `when the ${name} is above ${figure}`) : say(`${name} ${figure} değerinin altına düşünce`, `when the ${name} is below ${figure}`);
  };
  const things = switching.map((kind) => OUTPUTS[kind].name[at]).join(say(' ve ', ' and '));
  const when = inputs.map(condition).join(wanted.any ? say(' veya ', ' or ') : say(' ve ', ' and '));
  const deeds = [
    ...(switching.length === 0 ? [] : [following.length > 0 && measured[0] ? say(`${things}, ${INPUTS[measured[0].input.kind].name[at]} değerini izler`, `${things} follows the ${INPUTS[measured[0].input.kind].name[at]}`) : inputs.length > 0 ? say(`${when} ${things} çalışır${wanted.hold === null ? '' : ` ve ${wanted.hold} saniye açık kalır`}`, `${things} is on ${when}${wanted.hold === null ? '' : ` and stays on for ${wanted.hold} s`}`) : say(`${things} ${wanted.period} saniyede bir yanıp söner`, `${things} switches every ${wanted.period} s`)]),
    ...(display === null ? [] : [say(`${OUTPUTS[display].name[at]} ${measured.length > 0 ? `${measured.map(({ input }) => INPUTS[input.kind].name[at]).join(', ')} gösterir` : 'yazı gösterir'}`, `the ${OUTPUTS[display].name[at]} shows ${measured.length > 0 ? measured.map(({ input }) => INPUTS[input.kind].name[at]).join(', ') : 'a text'}`)]),
  ];
  const summary = deeds.join('; ').replace(/^./, (letter) => letter.toLocaleUpperCase(language));

  for (const input of inputs) if (input.sense !== 'on' && !input.given && following.length === 0 && switching.length > 0) notes.push(say(`Eşik değeri (${INPUTS[input.kind].name[at]}: ${input.limit}) öneridir; kodun başındaki sabitten değiştirin.`, `The limit (${INPUTS[input.kind].name[at]}: ${input.limit}) is a suggestion; change the constant at the top of the code.`));
  if (switching.includes('motor')) notes.push(say('Motor örnekte Arduino’nun 5V ucundan beslenir. Gerçekte daha güçlü bir motora ya da pompaya kendi besleme kaynağını bağlayın.', 'The motor is fed from the 5V pin of the Arduino here. Give a stronger motor or a pump its own supply in reality.'));
  if (switching.includes('relay')) notes.push(say('Yükü rölenin COM1 ve NO1 uçlarına bağlayın. 220 V ile yalnızca bir uzmanla çalışın.', 'Connect the load to COM1 and NO1 of the relay. Work with mains voltage only together with an expert.'));

  const label = `${inputs.length > 0 ? inputs.map((input) => INPUTS[input.kind].name[at]).join(say(' ve ', ' and ')) : ''}${inputs.length > 0 ? ' → ' : ''}${[...switching, ...(display ? [display] : [])].map((kind) => OUTPUTS[kind as keyof typeof OUTPUTS].name[at]).join(', ')}`;
  return {
    summary,
    notes,
    plan: { name: label.replace(/^./, (letter) => letter.toLocaleUpperCase(language)), description: sentence.trim().slice(0, 300), parts: draft.parts, nets: Object.fromEntries(Object.entries(draft.nets).filter(([, pins]) => pins.length > 1)), rails: { plus: '5V', minus: 'GND' }, sketches: { A1: code }, analysis: 'interactive' },
  };
}

function trafficLight(draft: Draft, sentence: string, language: Language): Proposal {
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const lamps = [
    { name: say('KIRMIZI', 'RED'), hex: '#e0261c' },
    { name: say('SARI', 'YELLOW'), hex: '#f2c200' },
    { name: say('YESIL', 'GREEN'), hex: '#22a447' },
  ].map(({ name, hex }) => {
    const led = draft.add('D', 'led-5mm', { color: hex });
    resistor(draft, 220, name, `${name}_LED`);
    draft.join(`${name}_LED`, `${led}.anode`);
    draft.join('GND', `${led}.cathode`);
    return { name, pin: draft.pin('pwm', name) };
  });
  const show = say('goster', 'show');
  const [red, yellow, green] = lamps.map((lamp) => lamp.name) as [string, string, string];
  const code = [`// ${sentence.trim().slice(0, 110)}`, '', ...lamps.map(({ name, pin }) => `const int ${name} = ${pin};`), '', `// ${say('Hangi lambaların yanacağını ve süreyi (ms) alır.', 'Takes which lamps are on, and for how long (ms).')}`, `void ${show}(bool r, bool y, bool g, int ${say('sure', 'time')}) {`, `  digitalWrite(${red}, r);`, `  digitalWrite(${yellow}, y);`, `  digitalWrite(${green}, g);`, `  delay(${say('sure', 'time')});`, '}', '', 'void setup() {', ...lamps.map(({ name }) => `  pinMode(${name}, OUTPUT);`), '}', '', 'void loop() {', `  ${show}(true, false, false, 4000);`, `  ${show}(true, true, false, 1000);`, `  ${show}(false, false, true, 4000);`, `  ${show}(false, true, false, 1000);`, '}', ''].join('\n');
  return {
    summary: say('Trafik ışığı: kırmızı, sarı ve yeşil sırayla yanar.', 'Traffic light: red, yellow and green take turns.'),
    notes: [],
    plan: { name: say('Trafik ışığı', 'Traffic light'), description: sentence.trim().slice(0, 300), parts: draft.parts, nets: Object.fromEntries(Object.entries(draft.nets).filter(([, pins]) => pins.length > 1)), rails: { plus: '5V', minus: 'GND' }, sketches: { A1: code }, analysis: 'interactive' },
  };
}

/** Sentences to begin with. */
export const EXAMPLES: Readonly<Record<Language, readonly string[]>> = {
  tr: ['Karanlıkta yanan gece lambası', '20 cm’den yakına gelince öten park sensörü', 'Sıcaklık 30 dereceyi geçince fan çalışsın', 'Potansiyometreyle servo kontrolü', 'Toprak kuruyunca LED yansın ve ekranda nemi göster', 'Hareket olunca lamba 10 saniye açık kalsın'],
  en: ['A night light that comes on in the dark', 'Beep when something is closer than 20 cm', 'Run a fan when the temperature is above 30 degrees', 'Control a servo with a potentiometer', 'Light an LED when the soil is dry and show the moisture', 'Keep a lamp on for 10 seconds after motion'],
};
