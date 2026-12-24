/**
 * Says in words what a line of a program does - Arduino C++ or MicroPython - in three depths: in everyday words, in
 * the words of a programmer, and with what happens in the chip and on the wire. Without a network: the lines are
 * recognised by their form, pins are named with the parts that are wired to them.
 */
import { isPython } from '@notreda/simulation';

export const LEVELS = ['simple', 'normal', 'deep'] as const;
export type Level = (typeof LEVELS)[number];
type Language = 'tr' | 'en';

export interface ExplainContext {
  language: Language;
  /** Parts at a pin, e.g. "D1 (LED)"; empty when nothing is wired. */
  partsAt(pin: string): string;
}

export interface Explanation {
  /** Number of the line, from 1. */
  line: number;
  text: string;
}

/** What is said: everyday words, the words of a programmer, and what to add in depth. */
type Said = readonly [simple: string, normal: string, more?: string];
interface Rule {
  form: RegExp;
  tr(match: readonly string[], look: Look): Said;
  en(match: readonly string[], look: Look): Said;
}

/** What the rest of the program says about a word. */
interface Look {
  /** A pin with its parts: `LED` → "9 numaralı bacak (D1 LED)". */
  pin(word: string): string;
  /** Value of a constant, when it has one. */
  value(word: string): string;
  condition(text: string): string;
  /** The class of an object: `servo` → Servo. */
  type(word: string): string;
}

const COMPARE: Readonly<Record<string, readonly [string, string]>> = {
  '==': ['{a}, {b} değerine eşitse', '{a} equals {b}'],
  '!=': ['{a}, {b} değerinden farklıysa', '{a} differs from {b}'],
  '>=': ['{a} en az {b} ise', '{a} is at least {b}'],
  '<=': ['{a} en çok {b} ise', '{a} is at most {b}'],
  '>': ['{a}, {b} değerinden büyükse', '{a} is greater than {b}'],
  '<': ['{a}, {b} değerinden küçükse', '{a} is less than {b}'],
};

function namesOf(source: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const match of source.matchAll(/^\s*#define\s+(\w+)\s+([^\s/]+)/gm)) names.set(match[1] as string, match[2] as string);
  for (const match of source.matchAll(/^\s*(?:const\s+|static\s+)*(?:unsigned\s+)?(?:int|byte|char|short|long|float|double|uint8_t|uint16_t)\s+([^;(){}]+);/gm)) {
    for (const part of (match[1] as string).split(',')) {
      const one = /^\s*(\w+)\s*=\s*([\w.-]+)\s*$/.exec(part);
      if (one) names.set(one[1] as string, one[2] as string);
    }
  }
  for (const match of source.matchAll(/^(\w+)\s*=\s*(?:\w+\()?(?:Pin\()?\s*["']?(\w+)["']?\s*[,)\n]/gm)) if (!names.has(match[1] as string)) names.set(match[1] as string, match[2] as string);
  return names;
}

const typesOf = (source: string): Map<string, string> => {
  const types = new Map<string, string>();
  for (const match of source.matchAll(/^\s*([A-Z]\w+)\s+(\w+)\s*(?:\([^;]*\))?;/gm)) types.set(match[2] as string, match[1] as string);
  for (const match of source.matchAll(/^\s*(\w+)\s*=\s*(?:\w+\.)*([A-Z]\w+)\(/gm)) types.set(match[1] as string, match[2] as string);
  return types;
};

const seconds = (ms: string, language: Language): string => {
  const value = Number(ms);
  if (!Number.isFinite(value)) return language === 'en' ? `${ms} milliseconds` : `${ms} milisaniye`;
  const text = (value / 1000).toLocaleString(language);
  return value >= 1000 ? (language === 'en' ? `${text} second${value === 1000 ? '' : 's'}` : `${text} saniye`) : language === 'en' ? `${ms} milliseconds` : `${ms} milisaniye`;
};
const on = (word: string): boolean => /^(HIGH|1|true|True)$/.test(word);
const known = (word: string): boolean => /^(HIGH|LOW|0|1|true|false|True|False)$/.test(word);

/* ------------------------------------------------------------------ */
/* Arduino                                                             */
/* ------------------------------------------------------------------ */

const ARDUINO: readonly Rule[] = [
  {
    form: /^void\s+setup\s*\(/,
    tr: () => ['Kart açılınca bir kez yapılacak hazırlıklar burada başlar.', 'setup(): kart beslendiğinde ya da sıfırlandığında bir kez çalışır.', 'Önyükleyici programa geçtikten sonra önce bu işlev çağrılır.'],
    en: () => ['Here begin the preparations that are done once when the board starts.', 'setup(): runs once when the board is powered or reset.', 'It is called first, after the boot loader hands over.'],
  },
  {
    form: /^void\s+loop\s*\(/,
    tr: () => ['Bundan sonrası, kart açık kaldıkça durmadan baştan tekrarlanır.', 'loop(): setup() bittikten sonra sonsuza kadar yeniden çağrılır.', 'İşlemci bu döngüden çıkmaz; içindeki uzun beklemeler başka her şeyi durdurur.'],
    en: () => ['Everything from here on is repeated again and again while the board is on.', 'loop(): is called over and over once setup() is done.', 'The processor never leaves it; long waits inside of it stop everything else.'],
  },
  {
    form: /^pinMode\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)/,
    tr: ([, pin = '', mode = ''], look) =>
      mode === 'OUTPUT'
        ? [`Kart ${look.pin(pin)} üzerinden bir şey çalıştıracak.`, `${look.pin(pin)} çıkış olur: kart bu bacağın gerilimini kendisi belirler.`, 'Bacağın çıkış sürücüsü açılır; Uno’da bir bacaktan en çok 40 mA (önerilen 20 mA) çekilebilir.']
        : mode === 'INPUT_PULLUP'
          ? [`Kart ${look.pin(pin)} ucunu dinleyecek; dokunan yoksa 1 okunur.`, `${look.pin(pin)} giriş olur ve içerideki direnç onu yukarı çeker: basılmayan düğme HIGH, GND’ye basılan düğme LOW okunur.`, 'İç çekme direnci 20–50 kΩ’dur; düğme için ayrıca direnç gerekmez.']
          : [`Kart ${look.pin(pin)} ucunu dinleyecek.`, `${look.pin(pin)} giriş olur: kart buradaki gerilimi okur.`, 'Giriş yüksek dirençlidir; bağlı bir şey yoksa değeri rastgele oynar.'],
    en: ([, pin = '', mode = ''], look) =>
      mode === 'OUTPUT'
        ? [`The board is going to switch something with ${look.pin(pin)}.`, `${look.pin(pin)} becomes an output: the board sets its voltage.`, 'The output driver is switched on; a pin of an Uno gives 40 mA at most (20 mA recommended).']
        : mode === 'INPUT_PULLUP'
          ? [`The board is going to listen at ${look.pin(pin)}; untouched it reads 1.`, `${look.pin(pin)} becomes an input with the inner pull-up: an open button reads HIGH, one pressed to GND reads LOW.`, 'The inner resistor has 20–50 kΩ; the button needs none of its own.']
          : [`The board is going to listen at ${look.pin(pin)}.`, `${look.pin(pin)} becomes an input: the board reads the voltage there.`, 'An input has a high resistance; with nothing connected its value wanders.'],
  },
  {
    form: /^digitalWrite\s*\(\s*(\w+)\s*,\s*([^)]+)\)/,
    tr: ([, pin = '', level = ''], look) => {
      const what = level.trim();
      if (!known(what)) return [`${look.pin(pin)}, ${what} doğruysa açılır, değilse kapanır.`, `${look.pin(pin)} çıkışına ${what} değeri yazılır: sıfırdan farklıysa HIGH, sıfırsa LOW.`];
      return on(what) ? [`${look.pin(pin)} açılır.`, `${look.pin(pin)} HIGH olur: bacakta kartın besleme gerilimi (Uno’da 5 V) görülür.`, 'Bağlı LED’den GND’ye akım akmaya başlar; akımı seri direnç sınırlar.'] : [`${look.pin(pin)} kapanır.`, `${look.pin(pin)} LOW olur: bacak 0 V’a, yani GND’ye bağlanır.`, 'Bacak akım verebildiği gibi GND’ye akım da çekebilir.'];
    },
    en: ([, pin = '', level = ''], look) => {
      const what = level.trim();
      if (!known(what)) return [`${look.pin(pin)} is switched on when ${what} is true, off otherwise.`, `The value ${what} is written to ${look.pin(pin)}: HIGH when it is not zero, else LOW.`];
      return on(what) ? [`${look.pin(pin)} is switched on.`, `${look.pin(pin)} goes HIGH: it carries the supply voltage of the board (5 V on an Uno).`, 'Current begins to flow through a connected LED to GND; the series resistor limits it.'] : [`${look.pin(pin)} is switched off.`, `${look.pin(pin)} goes LOW: 0 V, connected to GND.`, 'The pin can also sink current from a part to GND.'];
    },
  },
  {
    form: /\bdigitalRead\s*\(\s*(\w+)\s*\)/,
    tr: ([, pin = ''], look) => [`${look.pin(pin)} açık mı kapalı mı diye bakılır.`, `${look.pin(pin)} okunur: HIGH (1) ya da LOW (0).`, 'Uno’da yaklaşık 3 V’un üstü HIGH, 1,5 V’un altı LOW’dur.'],
    en: ([, pin = ''], look) => [`Looks whether ${look.pin(pin)} is on or off.`, `Reads ${look.pin(pin)}: HIGH (1) or LOW (0).`, 'On an Uno about 3 V and more is HIGH, 1.5 V and less is LOW.'],
  },
  {
    form: /\banalogRead\s*\(\s*(\w+)\s*\)/,
    tr: ([, pin = ''], look) => [`${look.pin(pin)} ne kadar gerilim veriyor, ölçülür.`, `${look.pin(pin)} gerilimi sayıya çevrilir: 0 V → 0, besleme gerilimi → 1023.`, '10 bitlik ADC kullanılır; bir okuma yaklaşık 0,1 ms sürer. Volta çevirmek için × 5 / 1023.'],
    en: ([, pin = ''], look) => [`Measures how much voltage ${look.pin(pin)} gives.`, `Turns the voltage at ${look.pin(pin)} into a number: 0 V → 0, the supply → 1023.`, 'The 10-bit ADC takes about 0.1 ms for a reading. In volts: × 5 / 1023.'],
  },
  {
    form: /^analogWrite\s*\(\s*(\w+)\s*,\s*(.+)\)\s*;?/,
    tr: ([, pin = '', level = ''], look) => [`${look.pin(pin)} kısılarak çalıştırılır (0 kapalı, 255 tam güç): ${level}.`, `${look.pin(pin)} PWM verir; doluluk ${level} / 255.`, 'Bacak saniyede yaklaşık 490 kez (5 ve 6’da 980) açılıp kapanır; göz ya da motor ortalamasını görür.'],
    en: ([, pin = '', level = ''], look) => [`${look.pin(pin)} runs at reduced power (0 off, 255 full): ${level}.`, `${look.pin(pin)} outputs PWM with a duty of ${level} / 255.`, 'The pin switches about 490 times a second (980 on pins 5 and 6); an eye or a motor sees the average.'],
  },
  {
    form: /^delay\s*\(\s*([^)]+)\)/,
    tr: ([, time = ''], look) => [`${seconds(look.value(time), 'tr')} beklenir.`, `Program ${seconds(look.value(time), 'tr')} durur; bacaklar oldukları gibi kalır.`, 'Bu sürede düğme okunmaz, başka satır çalışmaz. Aynı anda birkaç iş için millis() kullanılır.'],
    en: ([, time = ''], look) => [`Waits ${seconds(look.value(time), 'en')}.`, `The program stops for ${seconds(look.value(time), 'en')}; the pins stay as they are.`, 'No button is read and no other line runs meanwhile. Use millis() to do several things at once.'],
  },
  {
    form: /^delayMicroseconds\s*\(\s*([^)]+)\)/,
    tr: ([, time = '']) => ['Çok kısa bir an beklenir.', `${time} mikrosaniye beklenir (1000 mikrosaniye = 1 milisaniye).`, 'Tetikleme darbeleri gibi kısa ve doğru süreler için kullanılır.'],
    en: ([, time = '']) => ['Waits a very short moment.', `Waits ${time} microseconds (1000 microseconds = 1 millisecond).`, 'Used for short exact times such as trigger pulses.'],
  },
  {
    form: /^Serial\d?\.begin\s*\(\s*([^)]+)\)/,
    tr: ([, rate = '']) => ['Kartın bilgisayara yazı gönderebilmesi için hat açılır.', `Seri haberleşme ${rate} bit/s hızla başlar; seri ekran da aynı hızda olmalıdır.`, `Bir harf 10 bittir: saniyede en çok ${Math.round(Number(rate) / 10) || '…'} harf gider. Uno’da 0 ve 1 numaralı bacaklar bu işe ayrılır.`],
    en: ([, rate = '']) => ['Opens the line that lets the board write to the computer.', `Serial communication begins at ${rate} bit/s; the serial monitor needs the same rate.`, `A letter takes 10 bits: ${Math.round(Number(rate) / 10) || '…'} letters a second at most. On an Uno pins 0 and 1 are used for it.`],
  },
  {
    form: /^Serial\d?\.print(ln)?\s*\((.*)\)\s*;?/,
    tr: ([, line, what = '']) => (what.trim() === '' ? ['Seri ekranda alt satıra geçilir.', 'Boş bir satır sonu gönderilir.'] : [`Seri ekrana ${/^"/.test(what.trim()) ? what.trim() : `${what.trim()} değeri`} yazılır.`, `${what.trim()} seri ekrana gönderilir${line ? ' ve alt satıra geçilir' : '; sonraki yazı aynı satırda sürer'}.`, 'Metin önce 64 baytlık tampona konur, hattan arka planda gider.']),
    en: ([, line, what = '']) => (what.trim() === '' ? ['The serial monitor goes to the next line.', 'Sends an empty end of line.'] : [`Writes ${/^"/.test(what.trim()) ? what.trim() : `the value of ${what.trim()}`} on the serial monitor.`, `Sends ${what.trim()} to the serial monitor${line ? ' and goes to the next line' : '; the next text continues on the same line'}.`, 'The text first goes into a buffer of 64 bytes and leaves in the background.']),
  },
  {
    form: /^tone\s*\(\s*(\w+)\s*,\s*([^,)]+)(?:,\s*([^)]+))?\)/,
    tr: ([, pin = '', hz = '', ms], look) => [`${look.pin(pin)} ses çalar${ms ? ` (${seconds(look.value(ms), 'tr')})` : ''}.`, `${look.pin(pin)} ${look.value(hz)} Hz’lik kare dalga verir${ms ? `; ${seconds(look.value(ms), 'tr')} sonra susar` : '; noTone() ile susar'}.`, 'Program beklemez, ses arka planda sürer. 440 Hz la notasıdır.'],
    en: ([, pin = '', hz = '', ms], look) => [`${look.pin(pin)} plays a sound${ms ? ` for ${seconds(look.value(ms), 'en')}` : ''}.`, `${look.pin(pin)} gives a square wave of ${look.value(hz)} Hz${ms ? ` and stops after ${seconds(look.value(ms), 'en')}` : '; noTone() ends it'}.`, 'The program goes on while the sound plays. 440 Hz is the note A.'],
  },
  { form: /^noTone\s*\(\s*(\w+)/, tr: ([, pin = ''], look) => [`${look.pin(pin)} susar.`, `${look.pin(pin)} üzerindeki ses durur.`], en: ([, pin = ''], look) => [`${look.pin(pin)} falls silent.`, `Stops the sound at ${look.pin(pin)}.`] },
  {
    form: /\bpulseIn\s*\(\s*(\w+)\s*,\s*(\w+)/,
    tr: ([, pin = '', level = ''], look) => [`${look.pin(pin)} ne kadar süre açık kaldı, ölçülür.`, `${look.pin(pin)} ucundaki ${level} darbesinin süresi mikrosaniye olarak ölçülür; darbe gelmezse 0 döner.`, 'HC-SR04’te bu süre sesin gidiş dönüşüdür: 58’e bölünce santimetre çıkar.'],
    en: ([, pin = '', level = ''], look) => [`Measures how long ${look.pin(pin)} stayed on.`, `Measures the length of a ${level} pulse at ${look.pin(pin)} in microseconds; 0 without a pulse.`, 'With an HC-SR04 this is the way of the sound and back: divided by 58 it gives centimetres.'],
  },
  {
    form: /\bmap\s*\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/,
    tr: ([, value = '', a = '', b = '', c = '', d = '']) => [`${value} değeri ${c}–${d} arasına taşınır.`, `${value} değeri ${a}–${b} aralığından ${c}–${d} aralığına orantılanır.`, 'Tam sayılarla hesaplanır, kesir atılır; aralığın dışındaki değer dışarı taşar (constrain ile sınırlanır).'],
    en: ([, value = '', a = '', b = '', c = '', d = '']) => [`Moves ${value} into the range ${c}–${d}.`, `Scales ${value} from ${a}–${b} to ${c}–${d}.`, 'It computes with whole numbers and drops fractions; a value outside of the range ends outside (use constrain).'],
  },
  {
    form: /^attachInterrupt\s*\(\s*(?:digitalPinToInterrupt\s*\(\s*)?(\w+)\s*\)?\s*,\s*(\w+)\s*,\s*(\w+)/,
    tr: ([, pin = '', fn = '', mode = ''], look) => [`${look.pin(pin)} değişince ${fn} hemen çalışır.`, `${look.pin(pin)} ${mode === 'RISING' ? 'LOW’dan HIGH’a geçince' : mode === 'FALLING' ? 'HIGH’tan LOW’a geçince' : 'değişince'} program kesilir ve ${fn}() çalışır.`, 'Kesme işlevi kısa olmalı, delay() kullanmamalıdır; paylaşılan değişkenler volatile yazılır.'],
    en: ([, pin = '', fn = '', mode = ''], look) => [`When ${look.pin(pin)} changes, ${fn} runs at once.`, `When ${look.pin(pin)} ${mode === 'RISING' ? 'goes from LOW to HIGH' : mode === 'FALLING' ? 'goes from HIGH to LOW' : 'changes'}, the program is interrupted and ${fn}() runs.`, 'Keep it short and without delay(); variables shared with it are declared volatile.'],
  },
  { form: /^#\s*include\s*[<"]([^>"]+)[>"]/, tr: ([, name = '']) => ['Programın kullanacağı hazır parça eklenir.', `${name} kitaplığı eklenir; içindeki sınıflar ve işlevler kullanılabilir olur.`], en: ([, name = '']) => ['Adds a ready-made piece for the program.', `Adds the library ${name}; its classes and functions can be used.`] },
  { form: /^#\s*define\s+(\w+)\s+(\S+)/, tr: ([, name = '', value = '']) => [`${name} dendiğinde ${value} anlaşılacak.`, `Derlemeden önce ${name} yazan her yere ${value} konur.`, 'Bellekte yer kaplamaz. const int ise türü denetlenen bir sabittir.'], en: ([, name = '', value = '']) => [`${name} will mean ${value}.`, `Before compiling, every ${name} is replaced by ${value}.`, 'It takes no memory. A const int is a constant whose type is checked.'] },
  {
    form: /^for\s*\(\s*(?:\w+\s+)*(\w+)\s*=\s*([^;]+);\s*\1\s*([<>]=?)\s*([^;]+);\s*([^)]+)\)/,
    tr: ([, name = '', from = '', sign = '', to = '', step = ''], look) => {
      const [a, b] = [Number(look.value(from)), Number(look.value(to))];
      const times = /\+\+|\+=\s*1\b/.test(step) && Number.isFinite(a) && Number.isFinite(b) ? b - a + (sign.includes('=') ? 1 : 0) : null;
      return [times === null ? 'Aşağıdakiler birkaç kez tekrarlanır.' : `Aşağıdakiler ${times} kez tekrarlanır.`, `${name}, ${from.trim()} değerinden başlar; ${name} ${sign} ${to.trim()} olduğu sürece blok çalışır ve her turda ${step.trim()} yapılır.`];
    },
    en: ([, name = '', from = '', sign = '', to = '', step = ''], look) => {
      const [a, b] = [Number(look.value(from)), Number(look.value(to))];
      const times = /\+\+|\+=\s*1\b/.test(step) && Number.isFinite(a) && Number.isFinite(b) ? b - a + (sign.includes('=') ? 1 : 0) : null;
      return [times === null ? 'What follows is repeated several times.' : `What follows is repeated ${times} times.`, `${name} begins at ${from.trim()}; the block runs while ${name} ${sign} ${to.trim()}, and ${step.trim()} is done after every round.`];
    },
  },
  { form: /^(?:\}\s*)?else\s+if\s*\((.*)\)\s*\{?/, tr: ([, test = ''], look) => [`Yukarıdaki tutmadıysa ve ${look.condition(test)}…`, `Önceki koşul yanlışsa bu kez ${look.condition(test)} diye bakılır.`], en: ([, test = ''], look) => [`If the one above was not true and ${look.condition(test)}…`, `When the condition before was false: checks whether ${look.condition(test)}.`] },
  { form: /^if\s*\((.*)\)\s*\{?.*$/, tr: ([, test = ''], look) => [`Eğer ${look.condition(test)}, süslü ayracın içindekiler yapılır.`, `Koşul: ${look.condition(test)}. Doğruysa blok çalışır, değilse atlanır.`], en: ([, test = ''], look) => [`If ${look.condition(test)}, what is in the braces is done.`, `Condition: ${look.condition(test)}. When it is true the block runs, else it is skipped.`] },
  { form: /^(?:\}\s*)?else\b/, tr: () => ['Yukarıdaki koşul tutmadıysa bunlar yapılır.', 'else: önceki koşulların hiçbiri doğru değilse çalışan blok.'], en: () => ['When the condition above was not true, this is done.', 'else: the block that runs when none of the conditions was true.'] },
  { form: /^while\s*\((.*)\)/, tr: ([, test = ''], look) => (/^(1|true)$/.test(test.trim()) ? ['Bundan sonrası durmadan tekrarlanır.', 'Sonsuz döngü: break olmadan çıkılmaz.'] : [`${look.condition(test).replace(/(?:ise|se|sa)$/, '')} olduğu sürece tekrarlanır.`, `Koşul doğru kaldıkça blok yinelenir: ${test.trim()}.`, 'Koşul hiç yanlış olmazsa program burada takılır.']), en: ([, test = ''], look) => (/^(1|true)$/.test(test.trim()) ? ['What follows is repeated forever.', 'An endless loop: only break leaves it.'] : [`Repeated as long as ${look.condition(test)}.`, `The block repeats while the condition holds: ${test.trim()}.`, 'When it never becomes false, the program stays here.']) },
  { form: /^return\b\s*(.*?);?$/, tr: ([, value = '']) => (value ? [`Sonuç olarak ${value} verilir.`, `İşlev biter ve çağıran yere ${value} değeri döner.`] : ['İş burada biter.', 'İşlevden hemen çıkılır; loop() içindeyse baştan başlanır.']), en: ([, value = '']) => (value ? [`Gives ${value} as the result.`, `The function ends and gives ${value} to its caller.`] : ['The work ends here.', 'Leaves the function at once; in loop() it begins again.']) },
  { form: /^break\s*;/, tr: () => ['Döngüden çıkılır.', 'break: içteki döngü ya da switch hemen biter.'], en: () => ['Leaves the loop.', 'break: ends the innermost loop or switch at once.'] },
  { form: /^(\w+)\.attach\s*\(\s*(\w+)/, tr: ([, name = '', pin = ''], look) => [`${name}, ${look.pin(pin)} ile sürülecek.`, `${name} (${look.type(name)}) ${look.pin(pin)} ucuna bağlanır ve darbe almaya başlar.`, 'Servoya 20 ms’de bir 0,5–2,5 ms’lik darbe gönderilir; darbenin süresi açıyı söyler.'], en: ([, name = '', pin = ''], look) => [`${name} will be driven by ${look.pin(pin)}.`, `${name} (${look.type(name)}) is tied to ${look.pin(pin)} and begins to get pulses.`, 'A servo gets a pulse of 0.5–2.5 ms every 20 ms; its length tells the angle.'] },
  { form: /^(\w*[sS]ervo\w*)\.write\s*\(\s*(.+)\)\s*;?$/, tr: ([, name = '', angle = '']) => [`${name} ${angle} derecelik açıya döner.`, `${name} mili ${angle}° konumuna gider (0–180).`, 'Komut hemen biter, milin dönmesi sürer: SG90 60° için yaklaşık 0,1 s ister.'], en: ([, name = '', angle = '']) => [`${name} turns to ${angle} degrees.`, `The shaft of ${name} goes to ${angle}° (0–180).`, 'The call returns at once while the shaft still turns: an SG90 takes about 0.1 s for 60°.'] },
  { form: /^(\w+)\.setCursor\s*\(\s*([^,]+),\s*([^)]+)\)/, tr: ([, name = '', x = '', y = '']) => ['Ekranda yazının başlayacağı yer seçilir.', `${name} üzerinde imleç ${x}. sütuna (x), ${y}. satıra (y) gider; sayım 0’dan başlar.`], en: ([, name = '', x = '', y = '']) => ['Chooses where the text begins on the display.', `Puts the cursor of ${name} at column (x) ${x}, line (y) ${y}, counted from 0.`] },
  { form: /^(\w+)\.(?:print|println)\s*\((.*)\)\s*;?/, tr: ([, name = '', what = '']) => [`Ekrana ${what} yazılır.`, `${what}, ${name} ekranına yazılır${/oled|display|ekran/i.test(name) ? '; display() çağrılınca görünür' : ''}.`], en: ([, name = '', what = '']) => [`Writes ${what} on the display.`, `Writes ${what} on ${name}${/oled|display/i.test(name) ? '; it appears with display()' : ''}.`] },
  { form: /^(\w+)\.(?:clearDisplay|clear)\s*\(/, tr: ([, name = '']) => ['Ekran temizlenir.', `${name} üzerindeki her şey silinir.`], en: ([, name = '']) => ['Clears the display.', `Removes everything from ${name}.`] },
  { form: /^(\w+)\.display\s*\(/, tr: ([, name = '']) => ['Çizilenler ekranda görünür.', `Bellekte hazırlanan resim ${name} ekranına gönderilir.`, '128×64 noktanın tamamı (1024 bayt) I²C üzerinden gider; yaklaşık 25 ms sürer.'], en: ([, name = '']) => ['What was drawn appears on the display.', `Sends the picture prepared in memory to ${name}.`, 'All 128×64 dots (1024 bytes) go over I²C, which takes about 25 ms.'] },
  { form: /\b(\w+)\.readTemperature\s*\(/, tr: () => ['Sıcaklık ölçülür.', 'Sıcaklık santigrat derece olarak okunur; sensör yanıt vermezse NaN gelir.', 'DHT22 tek telden 40 bit gönderir ve en çok 2 saniyede bir ölçer.'], en: () => ['Measures the temperature.', 'Reads the temperature in degrees Celsius; NaN when the sensor does not answer.', 'A DHT22 sends 40 bits over one wire and measures every 2 seconds at most.'] },
  { form: /\b(\w+)\.readHumidity\s*\(/, tr: () => ['Havanın nemi ölçülür.', 'Bağıl nem yüzde olarak okunur.'], en: () => ['Measures the humidity of the air.', 'Reads the relative humidity in percent.'] },
  { form: /^WiFi\.begin\s*\(\s*([^,)]+)/, tr: ([, name = '']) => ['Kart kablosuz ağa bağlanmaya başlar.', `${name} ağına bağlantı isteği gönderilir; bağlanana kadar WiFi.status() beklenir.`], en: ([, name = '']) => ['The board begins to join the wireless network.', `Asks to join ${name}; WiFi.status() tells when it is done.`] },
  { form: /^(\w+)\.on\s*\(\s*("[^"]*")\s*,\s*(.*)\)\s*;?/, tr: ([, , path = '', fn = '']) => [`Tarayıcı ${path} adresini isteyince ne yapılacağı söylenir.`, `${path} yoluna gelen istek ${fn.replace(/\[.*$/, 'buradaki işlev')} ile yanıtlanır.`], en: ([, , path = '', fn = '']) => [`Says what to do when the browser asks for ${path}.`, `A request for ${path} is answered by ${fn.replace(/\[.*$/, 'the function here')}.`] },
  { form: /\bmillis\s*\(\s*\)/, tr: () => ['Kartın ne kadar süredir açık olduğuna bakılır.', 'millis(): açılıştan beri geçen milisaniye. İki okumanın farkı geçen süredir.', 'Program durmadan süre ölçmenin yolu budur; sayaç 49,7 günde başa döner.'], en: () => ['Looks how long the board has been on.', 'millis(): milliseconds since the start. The difference of two readings is the time between them.', 'This is how to measure time without stopping; the counter wraps after 49.7 days.'] },
  { form: /^(?:const\s+|static\s+|volatile\s+)*(?:unsigned\s+)?(int|byte|char|short|long|float|double|bool|boolean|String|uint8_t|uint16_t|uint32_t)\s+(\w+)\s*(?:=\s*(.+?))?;/, tr: ([all = '', type = '', name = '', value], look) => (/^const/.test(all) ? [`${name} adı ${look.pin(name) !== name ? look.pin(name) : value} için kullanılacak.`, `Sabit: ${name} = ${value}. Program boyunca değişmez.`] : [`${name} adında bir kutu açılır${value === undefined ? '' : ` ve içine ${value} konur`}.`, `${type} türünde ${name} değişkeni oluşturulur${value === undefined ? '' : `; ilk değeri ${value}`}.`, type === 'int' ? 'Uno’da int 16 bittir: −32 768 … 32 767.' : type === 'float' ? 'float yaklaşık 7 basamak doğruluk taşır.' : undefined]) as Said, en: ([all = '', type = '', name = '', value], look) => (/^const/.test(all) ? [`The name ${name} stands for ${look.pin(name) !== name ? look.pin(name) : value}.`, `A constant: ${name} = ${value}. It never changes.`] : [`Makes a box called ${name}${value === undefined ? '' : ` and puts ${value} into it`}.`, `Creates the variable ${name} of the type ${type}${value === undefined ? '' : ` with the value ${value}`}.`, type === 'int' ? 'An int of an Uno has 16 bits: −32,768 … 32,767.' : type === 'float' ? 'A float keeps about 7 digits.' : undefined]) as Said },
  { form: /^([A-Z]\w+)\s+(\w+)\s*(?:\(([^;]*)\))?;/, tr: ([, type = '', name = '', args]) => [`${name} adıyla bir ${type} hazırlanır.`, `${type} kitaplığından ${name} nesnesi oluşturulur${args ? ` (${args})` : ''}.`], en: ([, type = '', name = '', args]) => [`Prepares a ${type} called ${name}.`, `Creates the object ${name} of the library ${type}${args ? ` (${args})` : ''}.`] },
  { form: /^(?:void|int|float|bool|long|String|double|byte|char)\s+(\w+)\s*\(([^)]*)\)\s*\{?/, tr: ([, name = '', args = '']) => [`${name} adında yeni bir komut tarif edilir.`, `${name} işlevi tanımlanır${args.trim() ? `; aldığı değerler: ${args.trim()}` : ''}. Adıyla çağrılınca çalışır.`], en: ([, name = '', args = '']) => [`Describes a new command called ${name}.`, `Defines the function ${name}${args.trim() ? `; it takes: ${args.trim()}` : ''}. It runs when it is called by its name.`] },
  { form: /^(\w+)\s*(\+\+|--)\s*;/, tr: ([, name = '', op = '']) => [`${name} bir ${op === '++' ? 'artar' : 'azalır'}.`, `${name} değişkeninin değeri 1 ${op === '++' ? 'artırılır' : 'azaltılır'}.`], en: ([, name = '', op = '']) => [`${name} goes ${op === '++' ? 'up' : 'down'} by one.`, `The value of ${name} is ${op === '++' ? 'increased' : 'decreased'} by 1.`] },
  { form: /^(\w+)\s*([-+*/])=\s*(.+?);/, tr: ([, name = '', op = '', value = '']) => [`${name} değiştirilir.`, `${name} değerine ${op} ${value} uygulanır ve sonuç yine ${name} içinde kalır.`], en: ([, name = '', op = '', value = '']) => [`Changes ${name}.`, `Applies ${op} ${value} to ${name} and keeps the result there.`] },
  { form: /^(\w+)\s*=\s*!\s*\1\s*;/, tr: ([, name = '']) => [`${name} tersine döner.`, `${name} doğruysa yanlış, yanlışsa doğru olur.`], en: ([, name = '']) => [`${name} turns into its opposite.`, `${name} becomes false when it was true, and the other way round.`] },
  { form: /^(\w+(?:\[\w+\])?)\s*=\s*(.+?);/, tr: ([, name = '', value = '']) => [`${name} kutusuna ${value} konur.`, `${name} değişkenine ${value} değeri atanır.`], en: ([, name = '', value = '']) => [`Puts ${value} into the box ${name}.`, `Assigns ${value} to the variable ${name}.`] },
  { form: /^(\w+)\.(\w+)\s*\((.*)\)\s*;?/, tr: ([, name = '', method = '', args = ''], look) => [`${name} için ${method} yapılır.`, `${name}${look.type(name) ? ` (${look.type(name)})` : ''} nesnesinin ${method}() işlevi çağrılır${args.trim() ? `; verilen: ${args.trim()}` : ''}.`], en: ([, name = '', method = '', args = ''], look) => [`${name} does ${method}.`, `Calls ${method}() of ${name}${look.type(name) ? ` (${look.type(name)})` : ''}${args.trim() ? ` with ${args.trim()}` : ''}.`] },
  { form: /^(\w+)\s*\((.*)\)\s*;/, tr: ([, name = '', args = '']) => [`${name} yapılır.`, `${name}() işlevi çağrılır${args.trim() ? `; verilen: ${args.trim()}` : ''}.`], en: ([, name = '', args = '']) => [`Does ${name}.`, `Calls the function ${name}()${args.trim() ? ` with ${args.trim()}` : ''}.`] },
  { form: /^\}/, tr: () => ['Açılan blok burada biter.', 'Süslü ayraç, kendisinden önce açılan bloğu kapatır.'], en: () => ['The block that was opened ends here.', 'The brace closes the block opened before it.'] },
];

/* ------------------------------------------------------------------ */
/* MicroPython                                                         */
/* ------------------------------------------------------------------ */

const PYTHON: readonly Rule[] = [
  { form: /^from\s+([\w.]+)\s+import\s+(.+)/, tr: ([, module = '', names = '']) => ['Programın kullanacağı hazır parçalar alınır.', `${module} modülünden ${names} alınır; adlarıyla doğrudan kullanılır.`], en: ([, module = '', names = '']) => ['Takes ready-made pieces for the program.', `Takes ${names} from the module ${module}; they are used by their names.`] },
  { form: /^import\s+(.+)/, tr: ([, names = '']) => ['Programın kullanacağı hazır parça eklenir.', `${names} modülü yüklenir; içindekilere ${names.split(/[\s,]/)[0]}.… diye ulaşılır.`], en: ([, names = '']) => ['Adds a ready-made piece for the program.', `Loads the module ${names}; what is in it is reached as ${names.split(/[\s,]/)[0]}.…`] },
  { form: /^(\w+)\s*=\s*(?:machine\.)?Pin\(\s*["']?(\w+)["']?\s*,\s*(?:machine\.)?Pin\.OUT/, tr: ([, name = '', pin = ''], look) => [`Kart ${look.pin(pin)} üzerinden bir şey çalıştıracak; adı ${name}.`, `${look.pin(pin)} çıkış olur ve ${name} adıyla kullanılır.`, 'Pico ve ESP32’de HIGH 3,3 V’tur.'], en: ([, name = '', pin = ''], look) => [`The board is going to switch something with ${look.pin(pin)}; it is called ${name}.`, `${look.pin(pin)} becomes an output and is used as ${name}.`, 'HIGH is 3.3 V on a Pico or ESP32.'] },
  { form: /^(\w+)\s*=\s*(?:machine\.)?Pin\(\s*["']?(\w+)["']?\s*,\s*(?:machine\.)?Pin\.IN(?:\s*,\s*(?:machine\.)?Pin\.(PULL_\w+))?/, tr: ([, name = '', pin = '', pull], look) => [`Kart ${look.pin(pin)} ucunu dinleyecek; adı ${name}.`, `${look.pin(pin)} giriş olur${pull === 'PULL_UP' ? '; iç direnç yukarı çeker, GND’ye basılan düğme 0 okunur' : pull === 'PULL_DOWN' ? '; iç direnç aşağı çeker' : ''}.`], en: ([, name = '', pin = '', pull], look) => [`The board is going to listen at ${look.pin(pin)}, called ${name}.`, `${look.pin(pin)} becomes an input${pull === 'PULL_UP' ? ' with the inner pull-up: a button pressed to GND reads 0' : pull === 'PULL_DOWN' ? ' with the inner pull-down' : ''}.`] },
  { form: /^(\w+)\.(on|off|high|low)\(\)/, tr: ([, name = '', what = ''], look) => (/on|high/.test(what) ? [`${name} açılır.`, `${look.pin(name)} 1 olur: 3,3 V.`] : [`${name} kapanır.`, `${look.pin(name)} 0 olur: 0 V.`]), en: ([, name = '', what = ''], look) => (/on|high/.test(what) ? [`${name} is switched on.`, `${look.pin(name)} goes to 1: 3.3 V.`] : [`${name} is switched off.`, `${look.pin(name)} goes to 0: 0 V.`]) },
  { form: /^(\w+)\.toggle\(\)/, tr: ([, name = '']) => [`${name} açıksa kapanır, kapalıysa açılır.`, `${name} çıkışı tersine çevrilir.`], en: ([, name = '']) => [`${name} is switched over.`, `Inverts the output ${name}.`] },
  { form: /^(\w+)\.value\(\s*([^)]+)\)/, tr: ([, name = '', value = '']) => [`${name}, ${value} değerine göre açılır ya da kapanır.`, `${name} çıkışına ${value} yazılır.`], en: ([, name = '', value = '']) => [`${name} is switched by ${value}.`, `Writes ${value} to the output ${name}.`] },
  { form: /\btime\.sleep_ms\(\s*([^)]+)\)/, tr: ([, time = ''], look) => [`${seconds(look.value(time), 'tr')} beklenir.`, `Program ${seconds(look.value(time), 'tr')} durur.`, 'Kesmeler ve Timer bu sırada çalışmayı sürdürür.'], en: ([, time = ''], look) => [`Waits ${seconds(look.value(time), 'en')}.`, `The program stops for ${seconds(look.value(time), 'en')}.`, 'Interrupts and timers keep running meanwhile.'] },
  { form: /\btime\.sleep\(\s*([^)]+)\)/, tr: ([, time = '']) => [`${time} saniye beklenir.`, `Program ${time} saniye durur.`, 'Kesmeler ve Timer bu sırada çalışmayı sürdürür.'], en: ([, time = '']) => [`Waits ${time} seconds.`, `The program stops for ${time} seconds.`, 'Interrupts and timers keep running meanwhile.'] },
  { form: /^while\s+True\s*:/, tr: () => ['Bundan sonrası, kart açık kaldıkça durmadan tekrarlanır.', 'Sonsuz döngü: Arduino’daki loop() ile aynı görevdedir.'], en: () => ['Everything from here on is repeated while the board is on.', 'An endless loop: it does what loop() does on an Arduino.'] },
  { form: /^while\s+(.+):/, tr: ([, test = '']) => ['Koşul tuttukça tekrarlanır.', `${test} doğru kaldıkça içerideki satırlar yinelenir.`], en: ([, test = '']) => ['Repeats while the condition holds.', `The lines inside repeat while ${test} is true.`] },
  { form: /^for\s+(.+?)\s+in\s+range\(([^)]*)\)\s*:/, tr: ([, name = '', range = '']) => [/^\d+$/.test(range) ? `Aşağıdakiler ${range} kez tekrarlanır.` : 'Aşağıdakiler birkaç kez tekrarlanır.', `${name}, range(${range}) sayılarını sırayla alır; son sayı dahil değildir.`], en: ([, name = '', range = '']) => [/^\d+$/.test(range) ? `What follows is repeated ${range} times.` : 'What follows is repeated several times.', `${name} takes the numbers of range(${range}) one after another, without the last one.`] },
  { form: /^for\s+(.+?)\s+in\s+(.+):/, tr: ([, name = '', list = '']) => [`${list} içindekiler tek tek ele alınır.`, `${name} sırayla ${list} öğelerini alır.`], en: ([, name = '', list = '']) => [`Goes through ${list} one by one.`, `${name} takes the items of ${list} in turn.`] },
  { form: /^elif\s+(.+):/, tr: ([, test = ''], look) => [`Yukarıdaki tutmadıysa ve ${look.condition(test)}…`, `Önceki koşul yanlışsa bu kez ${look.condition(test)} diye bakılır.`], en: ([, test = ''], look) => [`If the one above was not true and ${look.condition(test)}…`, `When the condition before was false: checks whether ${look.condition(test)}.`] },
  { form: /^if\s+(.+?):/, tr: ([, test = ''], look) => [`Eğer ${look.condition(test)}, içeriden başlayan satırlar yapılır.`, `Koşul: ${look.condition(test)}. Doğruysa girintili blok çalışır.`], en: ([, test = ''], look) => [`If ${look.condition(test)}, the indented lines are done.`, `Condition: ${look.condition(test)}. When it is true the indented block runs.`] },
  { form: /^else\s*:/, tr: () => ['Yukarıdaki koşul tutmadıysa bunlar yapılır.', 'else: önceki koşulların hiçbiri doğru değilse çalışır.'], en: () => ['When the condition above was not true, this is done.', 'else: runs when none of the conditions was true.'] },
  { form: /^def\s+(\w+)\(([^)]*)\)/, tr: ([, name = '', args = '']) => [`${name} adında yeni bir komut tarif edilir.`, `${name} işlevi tanımlanır${args.trim() ? `; aldığı değerler: ${args}` : ''}. Adıyla çağrılınca çalışır.`], en: ([, name = '', args = '']) => [`Describes a new command called ${name}.`, `Defines the function ${name}${args.trim() ? `; it takes ${args}` : ''}. It runs when it is called.`] },
  { form: /^class\s+(\w+)/, tr: ([, name = '']) => [`${name} adında yeni bir nesne türü tarif edilir.`, `${name} sınıfı tanımlanır: kendi verisi ve işlevleri olan nesneler ondan kurulur.`], en: ([, name = '']) => [`Describes a new kind of thing called ${name}.`, `Defines the class ${name}: objects with data and functions of their own are made from it.`] },
  { form: /^print\((.*)\)/, tr: ([, what = '']) => [`Seri ekrana ${what} yazılır.`, `${what} seri ekrana yazılır ve alt satıra geçilir.`], en: ([, what = '']) => [`Writes ${what} on the serial monitor.`, `Writes ${what} on the serial monitor and goes to the next line.`] },
  { form: /\b(\w+)\.read_u16\(\)/, tr: ([, name = '']) => ['Gerilim ölçülür.', `${name} gerilimi 0–65535 arasında bir sayıya çevrilir (3,3 V → 65535).`, 'ADC 12 bittir; sayı 16 bite genişletilir.'], en: ([, name = '']) => ['Measures a voltage.', `Turns the voltage of ${name} into a number of 0–65535 (3.3 V → 65535).`, 'The ADC has 12 bits; the number is widened to 16.'] },
  { form: /^(\w+)\.duty_u16\(\s*(.+)\)/, tr: ([, name = '', duty = '']) => [`${name} kısılarak çalıştırılır (0 kapalı, 65535 tam): ${duty}.`, `${name} PWM doluluğu ${duty} / 65535 olur.`], en: ([, name = '', duty = '']) => [`${name} runs at reduced power (0 off, 65535 full): ${duty}.`, `The PWM duty of ${name} becomes ${duty} / 65535.`] },
  { form: /^(\w+)\.irq\(/, tr: ([, name = '']) => [`${name} değişince bir işlev hemen çalışacak.`, `${name} için kesme kurulur: seçilen kenarda handler işlevi çalışır.`], en: ([, name = '']) => [`A function will run at once when ${name} changes.`, `Sets an interrupt for ${name}: the handler runs at the chosen edge.`] },
  { form: /^try\s*:/, tr: () => ['Aksilik çıkabilecek bir iş denenir.', 'try: içeride hata olursa program durmaz, except bloğuna geçilir.'], en: () => ['Tries something that may go wrong.', 'try: an error inside does not stop the program; it goes on at except.'] },
  { form: /^except\b\s*([^:]*):/, tr: ([, type = '']) => ['Aksilik çıktıysa bu yapılır.', `${type || 'Herhangi bir hata'} oluşursa çalışır.`], en: ([, type = '']) => ['This is done when something went wrong.', `Runs when ${type || 'any error'} occurred.`] },
  { form: /^return\b\s*(.*)/, tr: ([, value = '']) => (value ? [`Sonuç olarak ${value} verilir.`, `İşlev biter ve ${value} değerini verir.`] : ['İş burada biter.', 'İşlevden çıkılır.']), en: ([, value = '']) => (value ? [`Gives ${value} as the result.`, `The function ends and gives ${value}.`] : ['The work ends here.', 'Leaves the function.']) },
  { form: /^(\w+)\s*([-+*/])=\s*(.+)/, tr: ([, name = '', op = '', value = '']) => [`${name} değiştirilir.`, `${name} değerine ${op} ${value} uygulanır.`], en: ([, name = '', op = '', value = '']) => [`Changes ${name}.`, `Applies ${op} ${value} to ${name}.`] },
  { form: /^([\w.]+)\s*=\s*(.+)/, tr: ([, name = '', value = '']) => [`${name} kutusuna ${value} konur.`, `${name} adı ${value} değerini gösterir.`], en: ([, name = '', value = '']) => [`Puts ${value} into the box ${name}.`, `The name ${name} stands for ${value}.`] },
  { form: /^([\w.]+)\.(\w+)\((.*)\)/, tr: ([, name = '', method = '', args = '']) => [`${name} için ${method} yapılır.`, `${name} nesnesinin ${method}() işlevi çağrılır${args.trim() ? `; verilen: ${args}` : ''}.`], en: ([, name = '', method = '', args = '']) => [`${name} does ${method}.`, `Calls ${method}() of ${name}${args.trim() ? ` with ${args}` : ''}.`] },
  { form: /^(\w+)\((.*)\)/, tr: ([, name = '', args = '']) => [`${name} yapılır.`, `${name}() işlevi çağrılır${args.trim() ? `; verilen: ${args}` : ''}.`], en: ([, name = '', args = '']) => [`Does ${name}.`, `Calls the function ${name}()${args.trim() ? ` with ${args}` : ''}.`] },
];

/* ------------------------------------------------------------------ */

function lookAround(source: string, context: ExplainContext): Look {
  const names = namesOf(source);
  const types = typesOf(source);
  const { language } = context;
  const value = (word: string): string => {
    let current = word.trim();
    for (let depth = 0; depth < 5 && names.has(current); depth += 1) current = names.get(current) as string;
    return current;
  };
  const condition = (text: string): string => {
    const clean = text.trim().replace(/^\((.*)\)$/, '$1');
    const parts = clean.split(/\s*(&&|\|\||\band\b|\bor\b)\s*/);
    if (parts.length > 1 && !clean.includes('(')) return parts.map((part, index) => (index % 2 ? (/&&|and/.test(part) ? (language === 'en' ? 'and' : 've') : language === 'en' ? 'or' : 'veya') : condition(part))).join(' ');
    const match = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/.exec(clean);
    if (match) return (COMPARE[match[2] as string] as readonly [string, string])[language === 'en' ? 1 : 0].replace('{a}', (match[1] as string).trim()).replace('{b}', (match[3] as string).trim());
    if (/^(!|not\s)/.test(clean)) return language === 'en' ? `${clean.replace(/^(!|not\s+)/, '')} is not true` : `${clean.replace(/^(!|not\s+)/, '')} doğru değilse`;
    return language === 'en' ? `${clean} is true` : `${clean} doğruysa`;
  };
  return {
    value,
    condition,
    type: (word) => types.get(word) ?? '',
    pin: (word) => {
      const pin = value(word);
      const isPin = /^(?:A?\d{1,2}|GP\d+|LED_BUILTIN|LED|D\d+|P[A-H]\d+)$/.test(pin);
      if (!isPin) return word;
      const parts = context.partsAt(pin);
      const board = /^LED(_BUILTIN)?$/.test(pin);
      if (language === 'en') return board ? 'the LED of the board' : parts ? `pin ${pin} (${parts})` : `pin ${pin}`;
      return board ? 'kart üzerindeki LED' : parts ? `${pin} numaralı bacak (${parts})` : `${pin} numaralı bacak`;
    },
  };
}

const capital = (text: string, language: Language): string => text.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase(language));

/** Explains the lines `from` … `to` (counted from 1); empty lines and lone braces of no interest are left out. */
export function explainLines(source: string, from: number, to: number, level: Level, context: ExplainContext): Explanation[] {
  const python = isPython(source);
  const rules = python ? PYTHON : ARDUINO;
  const look = lookAround(source, context);
  const { language } = context;
  const lines = source.split('\n');
  const said: Explanation[] = [];
  let comment = false;
  lines.forEach((raw, index) => {
    const number = index + 1;
    const text = raw.trim();
    const wanted = number >= from && number <= to;
    if (!python && (comment || text.startsWith('/*'))) {
      comment = !text.includes('*/');
      if (wanted) said.push({ line: number, text: language === 'en' ? 'A remark for people; the board does not see it.' : 'İnsanlar için açıklama; kart bunu görmez.' });
      return;
    }
    if (!wanted || text === '') return;
    if (text.startsWith(python ? '#' : '//')) {
      said.push({ line: number, text: language === 'en' ? 'A remark for people; the board does not see it.' : 'İnsanlar için açıklama; kart bunu görmez.' });
      return;
    }
    const code = text.replace(python ? /\s#.*$/ : /\s*\/\/.*$/, '');
    for (const rule of rules) {
      const match = rule.form.exec(code);
      if (!match) continue;
      const [simple, normal, more] = rule[language]([...match] as string[], look);
      said.push({ line: number, text: capital(level === 'simple' ? simple : level === 'normal' || !more ? normal : `${normal} ${more}`, language) });
      return;
    }
    said.push({ line: number, text: language === 'en' ? `This line reads: ${code}` : `Bu satır: ${code}` });
  });
  return said;
}

/** One or two sentences about the whole program: what it uses. */
export function overview(source: string, context: ExplainContext): string {
  const { language } = context;
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const python = isPython(source);
  const names = namesOf(source);
  const look = lookAround(source, context);
  const list = (words: Iterable<string>): string => [...new Set(words)].join(', ');
  const outputs = [...source.matchAll(python ? /Pin\(\s*["']?(\w+)["']?\s*,\s*(?:machine\.)?Pin\.OUT/g : /pinMode\s*\(\s*(\w+)\s*,\s*OUTPUT/g)].map((match) => look.pin(names.get(match[1] as string) ?? (match[1] as string)));
  const inputs = [...source.matchAll(python ? /Pin\(\s*["']?(\w+)["']?\s*,\s*(?:machine\.)?Pin\.IN|ADC\(\s*(?:Pin\()?\s*(\w+)/g : /pinMode\s*\(\s*(\w+)\s*,\s*INPUT|analogRead\s*\(\s*(\w+)/g)].map((match) => look.pin(names.get((match[1] ?? match[2]) as string) ?? ((match[1] ?? match[2]) as string)));
  const libraries = [...source.matchAll(python ? /^\s*(?:import|from)\s+(\w+)/gm : /#\s*include\s*[<"]([^>"]+)/g)].map((match) => match[1] as string);
  return [
    python ? say('MicroPython programı.', 'A MicroPython program.') : say('Arduino programı.', 'An Arduino program.'),
    ...(inputs.length > 0 ? [say(`Okuduğu: ${list(inputs)}.`, `It reads: ${list(inputs)}.`)] : []),
    ...(outputs.length > 0 ? [say(`Çalıştırdığı: ${list(outputs)}.`, `It drives: ${list(outputs)}.`)] : []),
    ...(libraries.length > 0 ? [say(`Kullandığı kitaplıklar: ${list(libraries)}.`, `Its libraries: ${list(libraries)}.`)] : []),
  ].join(' ');
}
