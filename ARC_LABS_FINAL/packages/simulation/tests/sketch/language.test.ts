import { describe, expect, it } from 'vitest';
import { sketchTarget } from '../../src/sketch/arduino.ts';
import { checkSketch } from '../../src/sketch/compile.ts';
import { profileOf } from '../../src/sketch/profiles.ts';
import { ARM, lines, problems, runLanguage } from './language.ts';

describe('kart kodu: dil çekirdeği', () => {
  it('tam sayılar kartın genişliğinde taşar', () => {
    expect(lines('int a = 32767; a++; out(a); unsigned int b = 0; b--; out(b); byte c = 300; out(c); out(200 * 200); out(200L * 200);')).toEqual(
      ['-32768', '65535', '44', '-25536', '40000'],
    );
    expect(lines('int a = 2147483647; a++; out(a); uint64_t big = 1ULL << 40; out(big); out(sizeof(int)); out(sizeof(double));', '', ARM)).toEqual(
      ['-2147483648', '1099511627776', '4', '8'],
    );
  });

  it('işlemler C kurallarına uyar: bölme sıfıra yuvarlar, işaretsiz karşılaştırma, bit işlemleri', () => {
    expect(lines('out(7 / 2); out(-7 / 2); out(-7 % 3); out(-1 > 1u); out(~5); out(B1010 | 0b0101); out(highByte(0x1234)); out(1 + 2 * 3 << 1);')).toEqual(
      ['3', '-3', '-1', '1', '-6', '15', '18', '14'],
    );
  });

  it('ondalık sayılar ve matematik', () => {
    expect(lines('float f = 1.0 / 3; out(f); out(sqrt(2)); out(map(512, 0, 1023, 0, 255)); out(constrain(300, 0, 255)); out(round(2.5)); out(sin(PI / 2)); out(7.9f > 7.8);')).toEqual(
      ['0.33', '1.41', '127', '255', '3', '1.00', '1'],
    );
    // AVR'de double 4 bayttır; ARM'da float ile double ayrışır.
    expect(lines('float f = 0.1; double d = 0.1; out(f == d);')).toEqual(['1']);
    expect(lines('float f = 0.1; double d = 0.1; out(f == d);', '', ARM)).toEqual(['0']);
  });

  it('döngüler, dallanma ve switch', () => {
    expect(lines('int s = 0; for (int i = 0; i < 10; i++) { if (i == 5) continue; s += i; } out(s); int j = 0; while (true) { if (++j > 3) break; } out(j); do { j--; } while (j > 0); out(j);')).toEqual(['40', '4', '0']);
    expect(lines(
      'for (int i = 0; i < 5; i++) out(kind(i));',
      'enum Mode { IDLE, RUN = 2, STOP }; const char* kind(int m) { switch (m) { case IDLE: return "idle"; case RUN: return "run"; case STOP: { return "stop"; } default: break; } return "?"; }',
    )).toEqual(['idle', '?', 'run', 'stop', '?']);
  });

  it('diziler, işaretçiler ve aralık döngüsü', () => {
    expect(lines('int v[5] = {5, 3, 9}; v[4] = 7; int t = 0; for (int x : v) t += x; out(t); int m[2][3] = {{1,2,3},{4,5,6}}; out(m[1][2]); int* p = v; p++; out(p[1]); *p = 42; out(v[1]); out((int)(sizeof(v) / sizeof(v[0])));')).toEqual(
      ['24', '6', '9', '42', '5'],
    );
  });

  it('metinler: String sınıfı ve C dizileri', () => {
    expect(lines('String s = "abc"; s += 12; s += \'x\'; out(s); out(s.indexOf("12")); s.replace("b", "BB"); out(s); out(s.substring(1, 4)); out(String(255, HEX)); out(String(3.14159, 3)); s.toUpperCase(); out(s == "ABBC12X"); out(s[0]);')).toEqual(
      ['abc12x', '3', 'aBBc12x', 'BBc', 'ff', '3.142', '1', 'A'],
    );
    expect(lines('char buf[20]; strcpy(buf, "a,b;c"); char* t = strtok(buf, ",;"); while (t) { out(t); t = strtok(NULL, ",;"); } out(atoi("42abc")); out(strcmp("a", "b") < 0); const char* names[] = {"bir", "iki"}; out(names[1]); out(strlen(names[0]));')).toEqual(
      ['a', 'b', 'c', '42', '1', 'iki', '3'],
    );
    expect(lines('char b[40]; sprintf(b, "%02d:%02d|%-5s|%x|%lu", 5, 7, "ab", 255, 70000UL); out(b); int a, c; sscanf("12,34", "%d,%d", &a, &c); out(a + c);')).toEqual(['05:07|ab   |ff|70000', '46']);
  });

  it('AVR sprintf ondalık yazmaz, ARM yazar', () => {
    expect(lines('char b[16]; sprintf(b, "%.2f", 3.14159); out(b);')).toEqual(['?']);
    expect(lines('char b[16]; sprintf(b, "%.2f", 3.14159); out(b);', '', ARM)).toEqual(['3.14']);
  });

  it('işlevler: öntanımlı değer, başvuru, özyineleme, işaretçi ve lambda', () => {
    expect(lines(
      'out(fact(5)); int x = 3; bump(x); out(x); set(&x, 9); out(x); out(add(2)); out(add(2, 5)); apply(show); apply([](int q) { out(q + 1); }); table[1](8);',
      `long fact(int n) { return n < 2 ? 1 : n * fact(n - 1); }
       void bump(int& v) { v += 10; }
       void set(int* v, int to) { *v = to; }
       int add(int a, int b = 1) { return a + b; }
       void show(int v) { out(v); }
       void twice(int v) { out(v * 2); }
       void apply(void (*fn)(int)) { fn(99); }
       void (*table[])(int) = {show, twice};`,
    )).toEqual(['120', '13', '9', '3', '7', '99', '100', '16']);
  });

  it('yapılar değer olarak kopyalanır', () => {
    expect(lines(
      'Point p = {3, 4}; Point q = p; q.x = 10; out(p.x); out(q.x); out(p.length()); Point list[2] = {{1, 2}, {3, 4}}; out(list[1].y); out(mirror(p).x); Cfg c; out(c.a); out(c.b);',
      'struct Point { int x; int y; int length() { return x * x + y * y; } }; Point mirror(Point a) { Point b; b.x = -a.x; b.y = -a.y; return b; } struct Cfg { int a = 7; float b = 1.5; };',
    )).toEqual(['3', '10', '25', '4', '-3', '7', '1.50']);
  });

  it('sınıflar: kurucu, kalıtım, sanal işlev, durağan üye', () => {
    expect(lines(
      'Shape* s[2]; s[0] = new Square(3); s[1] = new Circle(2); for (int i = 0; i < 2; i++) { out(s[i]->name()); out(s[i]->area()); } delete s[0]; out(Shape::count);',
      `class Shape { public: static int count; Shape() { count++; } virtual ~Shape() {} virtual float area() = 0; virtual const char* name() { return "sekil"; } };
       int Shape::count = 0;
       class Square : public Shape { int side; public: Square(int s) : side(s) {} float area() { return side * side; } const char* name() override { return "kare"; } };
       class Circle : public Shape { float r; public: Circle(float r) : r(r) {} float area() { return PI * r * r; } };`,
    )).toEqual(['kare', '9.00', 'sekil', '12.57', '2']);
  });

  it('printf her Print türünde çalışır', () => {
    expect(lines(
      'Lcd lcd; lcd.print("ab"); lcd.printf("%d-%s", 5, "q"); out(lcd.text);',
      `class Out { public: virtual size_t write(uint8_t c) = 0; virtual size_t __put(const String& s) { for (unsigned int i = 0; i < s.length(); i++) write((uint8_t)s[i]); return s.length(); } size_t print(const char* s) { return __put(String(s)); } };
       class Lcd : public Out { public: String text; size_t write(uint8_t c) { text += (char)c; return 1; } };`,
    )).toEqual(['ab5-q']);
  });

  it('türemiş sınıfın write() tanımı temel sınıftaki öteki write() biçimlerini gizlemez', () => {
    expect(lines(
      'Port port; uint8_t bytes[3] = {1, 2, 3}; port.write((uint8_t)9); port.write(bytes, 3); out(port.count);',
      `class Sink { public: virtual size_t write(uint8_t c) = 0; size_t write(const uint8_t* data, size_t n) { for (size_t i = 0; i < n; i++) write(data[i]); return n; } };
       class Port : public Sink { public: int count = 0; size_t write(uint8_t c) { count++; return 1; } using Sink::write; };`,
    )).toEqual(['4']);
  });

  it('ad uzayları düzleştirilir; değişken aynı adlı türü gizler', () => {
    expect(lines('Kit::Button b = Kit::Button(); out(b.pin); out(Kit::twice(4)); int Button = 7; out(Button + 1);', 'namespace Kit { class Button { public: int pin = 3; }; int twice(int a) { return 2 * a; } }')).toEqual(['3', '8', '8']);
  });

  it('parametre, kurucu listesi, lambda ve aralık döngüsü değişkeni de aynı adlı türü gizler', () => {
    const before = [
      'int half(unsigned int word) { return word / 2; }',
      'class Frame { public: unsigned int value; Frame(unsigned int word) : value(word + 1) { value = value * word; } int with(int byte) { return value + byte; } };',
    ].join('\n');
    expect(lines('out(half(18)); Frame frame(4); out(frame.value); out(frame.with(5)); out(word(1, 2));', before)).toEqual(['9', '20', '25', '258']);
    expect(lines('int all[] = {3, 4}; for (int word : all) out(word + 1); auto twice = [](int byte) { return byte * 2; }; out(twice(6)); word last = 9; out(last);')).toEqual(['4', '5', '12', '9']);
  });

  it('çok boyutlu dizi, ögesinin işaretçisine açıkça dönüştürülebilir', () => {
    expect(lines("char* flat = (char*)keys; out(flat[5]); out(keys[2][1]);", "char keys[4][3] = {{'1','2','3'}, {'4','5','6'}, {'7','8','9'}, {'*','0','#'}};")).toEqual(['6', '8']);
  });

  it('işlev kullanılmadan önce bildirilmek zorunda değildir (Arduino gibi)', () => {
    expect(runLanguage('void setup() { a(); stop(); }\nvoid loop() {}\nvoid a() { out(value); }\nint value = 5;').lines).toEqual(['5']);
  });

  it('kitaplık #include ile gelir; loop() döner', () => {
    const made = runLanguage('#include <Counter.h>\nCounter c(5);\nvoid setup() {}\nvoid loop() { int n = c.next(); if (n == 8) { out(n); stop(); } }');
    expect(made.lines).toEqual(['8']);
  });

  it('bekleyen yerli işlevler ifadelerin içinde de çalışır ve zamanı ilerletir', () => {
    const made = runLanguage('void setup() { out(waited(100, 7) + waited(50, 3)); pause(10); out("bitti"); stop(); }\nvoid loop() {}');
    expect(made.lines).toEqual(['10', 'bitti']);
    expect(made.vm.time / 1e6).toBeGreaterThanOrEqual(160);
    expect(made.vm.time / 1e6).toBeLessThan(200);
  });
});

describe('kart kodu: sınıf adları', () => {
  const MODES = `class Meter {
public:
  enum Mode { SLOW = 3, FAST = 7 };
  static int made;
  int mode;
  Meter(int start = SLOW) { mode = start; made++; }
  int set(int next = FAST) { mode = next; return mode; }
  static int twice(int value = FAST) { return value * 2 + SLOW; }
  static int count() { return made + twice(0); }
};
int Meter::made = 0;`;

  it('varsayılan değerler sınıfın sabitlerini görür, çağıranın yerel adlarını görmez', () => {
    expect(lines('int FAST = 99; Meter m; out(m.mode); out(m.set()); out(m.set(FAST)); out(Meter::twice());', MODES)).toEqual(['3', '7', '99', '17']);
  });

  it('static işlevler sınıfın sabitlerini, static üyelerini ve öteki static işlevlerini adıyla kullanır', () => {
    expect(lines('Meter a; Meter b; out(Meter::count());', MODES)).toEqual(['5']);
    expect(problems('class A { public: int field; static int read() { return field; } };\nvoid setup() { A::read(); }\nvoid loop() {}')[0]).toMatch(/"field" nesneye ait bir alan/);
  });

  it('derleme tarihi ve saati bilgisayarın saatinden gelir', () => {
    const before = Date.now();
    const [date = '', time = ''] = lines('out(__DATE__); out(__TIME__);');
    const after = Date.now();
    expect(date).toMatch(/^[A-Z][a-z]{2} [ \d]\d \d{4}$/);
    const stamped = new Date(`${date} ${time}`).getTime();
    expect(stamped).toBeGreaterThanOrEqual(before - 1000);
    expect(stamped).toBeLessThanOrEqual(after);
  });
});

describe('kart kodu: iletiler', () => {
  it('derleme yanlışları satırıyla ve Türkçe bildirilir', () => {
    expect(problems('void setup() {\n  int a = b;\n  foo(3);\n  String s; s.nope();\n}\nvoid loop() {\n}')).toEqual([
      'Satır 2: Tanımsız ad: "b".', 'Satır 3: Tanımsız işlev: "foo()".', 'Satır 4: "String" içinde "nope()" işlevi yok.',
    ]);
    expect(problems('void setup() {\n  int x = 5\n}\nvoid loop() {}')[0]).toMatch(/^Satır 2: ";" bekleniyordu/);
    expect(problems('template <class T> T top(T a) { return a; }\nvoid setup() {}\nvoid loop() {}')[0]).toMatch(/Şablon/);
  });

  it('bilinmeyen kitaplık, kullanılabilenlerin listesiyle bildirilir', () => {
    const [message] = problems('#include <Yok.h>\nvoid setup() {}\nvoid loop() {}');
    expect(message).toContain('Satır 1');
    expect(message).toContain('Counter.h');
  });

  it('gerçek kartta bulunamayan kitaplık için yapılacak şeyi söyler', () => {
    const uno = sketchTarget(profileOf('arduino-uno')!);
    const told = (header: string): string => checkSketch(`#include <${header}>\nvoid setup() {}\nvoid loop() {}`, uno)[0]?.message ?? '';
    expect(told('U8g2lib.h')).toBe('"U8g2lib.h" kitaplığı benzetimde yok. Aynı işi görür: Adafruit_SSD1306.h ya da Adafruit_SH110X.h.');
    expect(told('dht11.h')).toBe('"dht11.h" kitaplığı benzetimde yok. Bunu mu demek istediniz: DHT.h?');
    expect(told('WiFi.h')).toMatch(/Bu kartta WiFi yoktur\. Sanal WiFi için ESP32/);
    expect(told('Bilinmeyen.h')).toMatch(/^"Bilinmeyen\.h" kitaplığı benzetimde yok\. Kullanılabilen \d+ başlık/);
    expect(told('Bilinmeyen.h').length).toBeLessThan(160);
  });

  it('çalışma hataları kaynak satırını gösterir', () => {
    expect(runLanguage('int* p = 0;\nvoid setup() {\n  *p = 4;\n}\nvoid loop() {}').fault).toMatch(/^Satır 3: Boş işaretçi/);
    expect(runLanguage('int z = 0;\nvoid setup() {\n  out(5 / z);\n}\nvoid loop() {}').fault).toBe('Satır 3: Sıfıra bölme.');
    expect(runLanguage('int f(int n) { return f(n + 1) + 1; }\nvoid setup() {\n  f(0);\n}\nvoid loop() {}').fault).toMatch(/Yığın taştı/);
  });
});
