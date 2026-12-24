/** What the code editor suggests while typing: the functions of the Arduino language with a short explanation. */
export interface Completion {
  /** The word that is inserted. */
  label: string;
  /** Parameters shown behind a function; a word without them is inserted as it is. */
  signature?: string;
  detail: { tr: string; en: string };
}

const fn = (label: string, signature: string, tr: string, en: string): Completion => ({ label, signature, detail: { tr, en } });
const word = (label: string, tr: string, en: string): Completion => ({ label, detail: { tr, en } });

export const ARDUINO_COMPLETIONS: readonly Completion[] = [
  fn('pinMode', 'pin, OUTPUT', 'Pini giriş ya da çıkış yapar', 'Makes a pin an input or an output'),
  fn('digitalWrite', 'pin, HIGH', 'Pine 1 ya da 0 yazar', 'Drives a pin high or low'),
  fn('digitalRead', 'pin', 'Pini 1 ya da 0 olarak okur', 'Reads a pin as 1 or 0'),
  fn('digitalToggle', 'pin', 'Çıkışı tersine çevirir', 'Inverts an output'),
  fn('analogRead', 'pin', 'Analog gerilimi sayıya çevirir', 'Converts an analog voltage to a number'),
  fn('analogWrite', 'pin, 0-255', 'PWM çıkışı verir', 'Outputs PWM'),
  fn('analogReference', 'type', 'Analog referansı seçer', 'Selects the analog reference'),
  fn('delay', 'ms', 'Milisaniye bekler', 'Waits milliseconds'),
  fn('delayMicroseconds', 'us', 'Mikrosaniye bekler', 'Waits microseconds'),
  fn('millis', '', 'Başlangıçtan beri geçen ms', 'Milliseconds since the start'),
  fn('micros', '', 'Başlangıçtan beri geçen µs', 'Microseconds since the start'),
  fn('pulseIn', 'pin, HIGH, timeout', 'Darbe süresini ölçer (µs)', 'Measures a pulse (µs)'),
  fn('tone', 'pin, hz, ms', 'Kare dalga ses üretir', 'Plays a square wave'),
  fn('noTone', 'pin', 'Sesi durdurur', 'Stops the tone'),
  fn('shiftOut', 'data, clock, MSBFIRST, value', 'Bir baytı seri gönderir', 'Shifts a byte out'),
  fn('shiftIn', 'data, clock, MSBFIRST', 'Bir baytı seri okur', 'Shifts a byte in'),
  fn('attachInterrupt', 'digitalPinToInterrupt(pin), function, FALLING', 'Pin kesmesi kurar', 'Attaches a pin interrupt'),
  fn('detachInterrupt', 'digitalPinToInterrupt(pin)', 'Pin kesmesini kaldırır', 'Removes a pin interrupt'),
  fn('digitalPinToInterrupt', 'pin', 'Pinin kesme numarası', 'Interrupt number of a pin'),
  fn('map', 'value, 0, 1023, 0, 255', 'Bir aralığı diğerine çevirir', 'Maps one range to another'),
  fn('constrain', 'value, low, high', 'Değeri sınırlar', 'Limits a value'),
  fn('random', 'low, high', 'Rastgele sayı', 'Random number'),
  fn('randomSeed', 'seed', 'Rastgele dizinin başlangıcı', 'Seeds the random numbers'),
  fn('min', 'a, b', 'Küçük olan', 'The smaller one'),
  fn('max', 'a, b', 'Büyük olan', 'The larger one'),
  fn('abs', 'x', 'Mutlak değer', 'Absolute value'),
  fn('sqrt', 'x', 'Karekök', 'Square root'),
  fn('pow', 'x, y', 'Üs alma', 'Power'),
  fn('sin', 'x', 'Sinüs (radyan)', 'Sine (radians)'),
  fn('cos', 'x', 'Kosinüs (radyan)', 'Cosine (radians)'),
  fn('bitRead', 'x, n', 'Bir biti okur', 'Reads one bit'),
  fn('bitWrite', 'x, n, b', 'Bir biti yazar', 'Writes one bit'),
  fn('setup', '', 'Bir kez çalışır', 'Runs once'),
  fn('loop', '', 'Sürekli tekrarlanır', 'Repeats forever'),
  fn('begin', '9600', 'Başlatır', 'Starts it'),
  fn('print', 'value', 'Yazar', 'Prints'),
  fn('println', 'value', 'Yazar ve satır sonu ekler', 'Prints with a line end'),
  fn('available', '', 'Bekleyen bayt sayısı', 'Number of waiting bytes'),
  fn('read', '', 'Bir bayt okur', 'Reads one byte'),
  fn('readString', '', 'Gelen metni okur', 'Reads the received text'),
  fn('readStringUntil', "'\\n'", 'Verilen harfe kadar okur', 'Reads up to a character'),
  fn('parseInt', '', 'Metinden tam sayı okur', 'Reads an integer from text'),
  fn('attach', 'pin', 'Servo pinini seçer', 'Selects the servo pin'),
  fn('writeMicroseconds', '1500', 'Servo darbesini yazar', 'Writes the servo pulse'),
  word('Serial', 'Seri port', 'Serial port'),
  word('Wire', 'I²C veri yolu', 'I²C bus'),
  word('SPI', 'SPI veri yolu', 'SPI bus'),
  word('EEPROM', 'Kalıcı bellek', 'Non-volatile memory'),
  word('HIGH', 'Yüksek seviye', 'High level'),
  word('LOW', 'Düşük seviye', 'Low level'),
  word('INPUT', 'Giriş', 'Input'),
  word('OUTPUT', 'Çıkış', 'Output'),
  word('INPUT_PULLUP', 'Dahili çekme dirençli giriş', 'Input with pull-up'),
  word('LED_BUILTIN', 'Karttaki LED', 'LED on the board'),
  word('unsigned', 'İşaretsiz sayı', 'Unsigned number'),
  word('boolean', 'Doğru / yanlış', 'True / false'),
  word('String', 'Metin', 'Text'),
  word('const', 'Değişmez', 'Constant'),
  word('static', 'Değerini korur', 'Keeps its value'),
  word('while', 'Koşul sürdükçe döner', 'Loops while true'),
  word('switch', 'Değere göre seçim', 'Selects by value'),
  word('return', 'Fonksiyondan döner', 'Returns from a function'),
  word('#include', 'Kütüphane ekler', 'Adds a library'),
  word('#define', 'Sabit tanımlar', 'Defines a constant'),
];

export const PYTHON_COMPLETIONS: readonly Completion[] = [
  word('import', 'Modül ekler', 'Adds a module'),
  word('from', 'Modülden ad alır', 'Takes names from a module'),
  word('while', 'Koşul sürdükçe tekrarlar', 'Repeats while a test holds'),
  word('for', 'Sırayla tekrarlar', 'Repeats over a sequence'),
  word('def', 'İşlev tanımlar', 'Defines a function'),
  word('return', 'İşlevden döner', 'Returns from a function'),
  word('elif', 'Öteki koşul', 'Another test'),
  word('else', 'Hiçbiri tutmazsa', 'When none holds'),
  word('try', 'Hatayı yakalar', 'Catches an error'),
  word('except', 'Hata olursa', 'When an error occurs'),
  fn('print', 'value', 'Seri porta yazar', 'Writes to the serial port'),
  fn('range', 'stop', 'Sayı dizisi', 'A sequence of numbers'),
  fn('Pin', '15, Pin.OUT', 'Bacağı giriş ya da çıkış yapar', 'Makes a pin an input or an output'),
  fn('ADC', 'Pin(26)', 'Analog giriş', 'Analog input'),
  fn('PWM', 'Pin(15)', 'PWM çıkışı', 'PWM output'),
  fn('I2C', '0, scl=Pin(1), sda=Pin(0)', 'I²C yolu', 'I²C bus'),
  fn('Timer', '', 'Zamanlayıcı', 'Timer'),
  fn('value', '1', 'Bacağı yazar ya da okur', 'Writes or reads a pin'),
  fn('toggle', '', 'Çıkışı tersine çevirir', 'Inverts an output'),
  fn('read_u16', '', 'Analog değer, 0–65535', 'Analog value, 0–65535'),
  fn('duty_u16', '32768', 'PWM doluluğu, 0–65535', 'PWM duty, 0–65535'),
  fn('sleep', '1', 'Saniye bekler', 'Waits for seconds'),
  fn('sleep_ms', '500', 'Milisaniye bekler', 'Waits for milliseconds'),
  fn('ticks_ms', '', 'Açılıştan beri geçen ms', 'Milliseconds since the start'),
  word('machine', 'Kartın donanımı', 'Hardware of the board'),
  word('time', 'Bekleme ve süre', 'Waiting and time'),
  word('network', 'WiFi', 'WiFi'),
  word('neopixel', 'Renkli LED şeridi', 'Colour LED strip'),
  word('ssd1306', 'OLED ekran', 'OLED display'),
];

const IDENTIFIER = /[A-Za-z_]\w{2,}/g;

/**
 * Suggestions for the word before the caret: the Arduino functions first, then the names the program
 * itself uses. A word that is already complete gets none.
 */
export function suggestionsFor(prefix: string, source: string, extra: readonly Completion[] = [], limit = 8, python = false): Completion[] {
  if (prefix.length < 2) return [];
  const lower = prefix.toLowerCase();
  const found: Completion[] = [];
  const seen = new Set<string>([prefix]);
  const offer = (completion: Completion): void => {
    // In Python `pin` is often a variable next to `Pin`: Enter must not turn the one into the other.
    if (seen.has(completion.label) || !(python ? completion.label.startsWith(prefix) : completion.label.toLowerCase().startsWith(lower))) return;
    seen.add(completion.label);
    found.push(completion);
  };
  const known = python ? PYTHON_COMPLETIONS : ARDUINO_COMPLETIONS;
  if (known.some((completion) => completion.label === prefix && completion.signature === undefined)) return [];
  for (const completion of known) offer(completion);
  if (!python) for (const completion of extra) offer(completion);
  for (const name of source.match(IDENTIFIER) ?? []) {
    if (found.length >= limit * 2) break;
    offer({ label: name, detail: { tr: '', en: '' } });
  }
  return found.slice(0, limit);
}
