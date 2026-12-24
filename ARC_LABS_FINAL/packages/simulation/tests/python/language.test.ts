/** MicroPython yorumlayıcısı: dilin kuralları, iletiler ve hazır modüller (donanımsız). */
import { describe, expect, it } from 'vitest';
import { compileModule } from '../../src/python/compiler.ts';
import { PLAIN_MODULES } from '../../src/python/modules.ts';
import { Module } from '../../src/python/objects.ts';
import { parsePython } from '../../src/python/parser.ts';
import { PythonMachine } from '../../src/python/vm.ts';
import { isPython } from '../../src/python/index.ts';

/** Programı sonuna kadar yürütür: yazdıkları ve varsa durduran hata. */
function python(source: string, seconds = 5): { out: string; fault: string | null; time: number } {
  const machine = new PythonMachine(compileModule(parsePython(source), '<module>'), {
    opPs: 500_000,
    load: (vm, name) => (PLAIN_MODULES[name] === undefined ? null : new Module(name, (PLAIN_MODULES[name] as (typeof PLAIN_MODULES)[string])(vm))),
  });
  let out = '';
  machine.port = { write: (text) => void (out += text), readLine: () => 'Ada' };
  while (machine.fault === null && machine.time < seconds * 1e12) {
    const outcome = machine.run(seconds * 1e12);
    const { waiting } = machine;
    if (outcome !== 'wait' || waiting === null || !Number.isFinite(waiting.until)) break;
    machine.time = Math.max(machine.time, waiting.until);
    machine.resume(false);
  }
  return { out, fault: machine.fault?.text ?? null, time: machine.time / 1e12 };
}
const lines = (source: string): string[] => {
  const { out, fault } = python(source);
  expect(fault).toBeNull();
  return out.split('\n').slice(0, -1);
};
/** Tek anlatımın yazılışı. */
const show = (...expressions: string[]): string[] => lines(expressions.map((expression) => `print(repr((${expression})))`).join('\n'));

describe('MicroPython: sayılar ve metinler', () => {
  it('işlemler, öncelik ve sayı türleri', () => {
    expect(show('1 + 2 * 3', '7 // 2, -7 // 2, 7 % 3, -7 % 3', '7 / 2', '2 ** 10', '-2 ** 2', '10 / 5', '1 << 40', '2 ** 100', '0xff & 0b1010', '~5', '1_000', '3 - -3', '5 % -3', 'True + 1', '6 & 3 | 8 ^ 1')).toEqual(['7', '(3, -4, 1, 2)', '3.5', '1024', '-4', '2.0', '1099511627776', '1267650600228229401496703205376', '10', '-6', '1000', '6', '-1', '2', '11']);
  });
  it('kesirli sayılar 32 bitliktir ve MicroPython gibi yazılır', () => {
    expect(show('0.1 + 0.2', '1 / 3', '1e10', '1e-7', '2.5e3', '100.0', '3.14159265', 'float("1.5")', 'int(3.9), int(-3.9)', 'round(2.5), round(3.5), round(3.14159, 2)', 'float("inf")')).toEqual(['0.3', '0.3333333', '1e+10', '1e-07', '2500.0', '100.0', '3.141593', '1.5', '(3, -3)', '(2, 4, 3.14)', 'inf']);
  });
  it('karşılaştırma zinciri, mantık ve koşullu anlatım', () => {
    expect(show('1 < 2 < 3', '1 < 5 < 3', '0 or "a"', '1 and 0', 'not []', '"x" if 3 > 2 else "y"', '1 == 1.0', '"a" < "b"', '3 in [1, 2, 3]', '"z" not in "abc"', 'None is None', '[] == []', '(1, 2) < (1, 3)')).toEqual(['True', 'False', "'a'", '0', 'True', "'x'", 'True', 'True', 'True', 'True', 'True', 'True', 'True']);
  });
  it('dilimler, f-dizgeleri, format ve %', () => {
    expect(show('"merhaba"[1:4]', '"abc"[::-1]', '[1,2,3,4][-2:]', '"ışık"[1]', 'len("ışık")')).toEqual(["'erh'", "'cba'", '[3, 4]', "'ş'", '4']);
    expect(lines(`x = 3.14159
ad = "Ada"
print(f"{x:.2f}|{x:8.1f}|{ad:>6}|{ad:<6}|{ad!r}|{42:05d}|{255:#x}|{255:08b}|{x=}|{{}}")
print("{} {:>4} {ad}".format(1, 2, ad="b"), "{0}{1}{0}".format("a", "b"))
print("%d %5.1f %s %02x %%" % (7, 2.26, "s", 10), "%s" % (1,))
print(f"{1234567:,}", f"{0.256:.1%}", f"{-5:+d}", f"{5:+d}")`)).toEqual(["3.14|     3.1|   Ada|Ada   |'Ada'|00042|0xff|11111111|x=3.14159|{}", '1    2 b aba', '7   2.3 s 0a % 1', '1,234,567 25.6% -5 +5']);
  });
  it('metin yöntemleri', () => {
    expect(show('"a,b,,c".split(",")', '"  a  b ".split()', '" x ".strip()', '"-".join(["a","b"])', '"Kedi".upper(), "Kedi".lower()', '"abcabc".replace("b","X",1)', '"abc".find("c"), "abc".find("z")', '"12".isdigit()', '"a=b=c".split("=",1)', '"7".zfill(3)', '"ab".encode()', 'b"\\xe2\\x82\\xac".decode()', '"satır\\n"')).toEqual(["['a', 'b', '', 'c']", "['a', 'b']", "'x'", "'a-b'", "('KEDI', 'kedi')", "'aXcabc'", '(2, -1)', 'True', "['a', 'b=c']", "'007'", "b'ab'", "'€'", "'satır\\n'"]);
  });
});

describe('MicroPython: yapılar', () => {
  it('liste, sözlük, küme ve demet', () => {
    expect(lines(`a = [3, 1, 2]
a.append(5); a.sort(reverse=True); a[0] += 1; del a[1]
b = a; b += [9]
print(a, len(a), sum(a), min(a), max(a), sorted("cab"))
d = {"x": 1, 2: "iki"}
d["y"] = d.get("z", 7)
for k, v in d.items(): print(k, v, end=";")
print(sorted({3, 1, 3}), {1, 2} & {2, 3}, {1} | {4})
first, *rest, last = range(5)
print(first, rest, last, (1,), [i * j for i in range(3) for j in range(3) if i != j], {n: n * n for n in range(3)})
m = [[0] * 2 for _ in range(2)]; m[1][0] = 5; print(m, a[1:], "b" in {"b": 1})`)).toEqual(['[6, 2, 1, 9] 4 18 1 9 [\'a\', \'b\', \'c\']', "x 1;2 iki;y 7;[1, 3] {2} {1, 4}", '0 [1, 2, 3] 4 (1,) [0, 0, 0, 2, 0, 2] {0: 0, 1: 1, 2: 4}', '[[0, 0], [5, 0]] [2, 1, 9] True']);
  });
  it('işlevler: öntanımlı, adıyla, yıldızlı değerler, iç işlev ve lambda', () => {
    expect(lines(`def f(a, b=2, *args, c=3, **kw):
    return (a, b, args, c, kw)
print(f(1), f(1, 5, 6, 7, c=8, d=9), f(*[1, 2], **{"c": 0}))
def sayac():
    n = 0
    def artir(k=1):
        nonlocal n
        n += k
        return n
    return artir
s = sayac(); s(); print(s(5), s())
kare = lambda x: x * x
print(list(map(kare, [1, 2, 3])), sorted(["bb", "a", "ccc"], key=len, reverse=True), list(filter(None, [0, 1, 2])))
toplam = 0
def ekle(x):
    global toplam
    toplam += x
for i in range(4): ekle(i)
print(toplam, [x for x in zip("ab", [1, 2])], list(enumerate("xy", 1)))`)).toEqual(['(1, 2, (), 3, {}) (1, 5, (6, 7), 8, {\'d\': 9}) (1, 2, (), 0, {})', '6 7', "[1, 4, 9] ['ccc', 'bb', 'a'] [1, 2]", "6 [('a', 1), ('b', 2)] [(1, 'x'), (2, 'y')]"]);
  });
  it('döngüler: break, continue, else ve iç içe', () => {
    expect(lines(`for n in range(2, 12):
    for k in range(2, n):
        if n % k == 0: break
    else:
        print(n, end=" ")
i = 0
while True:
    i += 1
    if i == 2: continue
    if i > 4: break
    print(i, end=" ")
else:
    print("olmaz")
print()`)).toEqual(['2 3 5 7 11 1 3 4 ']);
  });
  it('sınıflar: kalıtım, super, özel yöntemler, özellik', () => {
    expect(lines(`class Hayvan:
    sayi = 0
    def __init__(self, ad):
        self.ad = ad
        Hayvan.sayi += 1
    def ses(self): return "..."
    def __str__(self): return self.ad + ": " + self.ses()
class Kedi(Hayvan):
    def __init__(self, ad, renk="tekir"):
        super().__init__(ad)
        self._renk = renk
    def ses(self): return "miyav"
    @property
    def renk(self): return self._renk
    @staticmethod
    def tur(): return "Felis"
    def __eq__(self, o): return self.ad == o.ad
    def __add__(self, o): return Kedi(self.ad + o.ad)
    def __len__(self): return len(self.ad)
    def __getitem__(self, i): return self.ad[i]
k = Kedi("Boncuk")
print(k, k.renk, Kedi.tur(), Hayvan.sayi, isinstance(k, Hayvan), k == Kedi("Boncuk"), k + k, len(k), k[0], [c for c in k][:2])
print(hasattr(k, "ad"), getattr(k, "yok", 5), type(k).__name__, callable(k))`)).toEqual(["Boncuk: miyav tekir Felis 1 True True BoncukBoncuk: miyav 6 B ['B', 'o']", 'True 5 Kedi False']);
  });
  it('üreteçler', () => {
    expect(lines(`def geri(n):
    while n:
        yield n
        n -= 1
    return
print(list(geri(3)), sum(x * x for x in geri(3)))
def ikisi():
    yield from geri(2)
    x = yield "?"
    yield x
g = ikisi()
print(next(g), next(g), next(g), g.send(7), next(g, "bitti"))
for a in geri(2):
    for b in geri(a): print(a, b, end=";")
print()`)).toEqual(['[3, 2, 1] 14', "2 1 ? 7 bitti", '2 2;2 1;1 1;']);
  });
  it('istisnalar: tür seçimi, else, finally, yeniden atma, with', () => {
    expect(lines(`def dene(x):
    try:
        r = 10 // x
    except ZeroDivisionError as e:
        return "sifir " + str(e)
    except (TypeError, ValueError):
        return "tur"
    else:
        return r
    finally:
        print("son", end=" ")
print(dene(3), dene(0), dene("a"))
class Hata(Exception): pass
try:
    try:
        raise Hata("bir", 2)
    except Hata:
        print("yakalandi", end=" ")
        raise
except Exception as e:
    print(type(e).__name__, e.args)
class Kilit:
    def __enter__(self): print("gir", end=" "); return 5
    def __exit__(self, t, v, tb): print("cik", t is not None, end=" "); return True
for i in range(2):
    with Kilit() as k:
        print(k, end=" ")
        if i: raise ValueError
print()
for i in range(3):
    try:
        if i == 1: continue
        if i == 2: break
    finally:
        print(i, end=" ")
try: [][1]
except IndexError as e: print(e)
try: {}["a"]
except KeyError as e: print(repr(e))
try: int("x1")
except ValueError as e: print(e)`)).toEqual(['son son son 3 sifir divide by zero tur', "yakalandi Hata ('bir', 2)", 'gir 5 cik False gir 5 cik True ', '0 1 2 list index out of range', "KeyError('a',)", "invalid syntax for integer with base 10: 'x1'"]);
  });
  it('yakalanmayan hata satırıyla ve MicroPython dökümüyle bildirilir', () => {
    const { out, fault } = python('def f():\n    return yok + 1\n\nx = f()');
    expect(out).toBe('Traceback (most recent call last):\n  File "main.py", line 4, in <module>\n  File "main.py", line 2, in f\nNameError: name \'yok\' isn\'t defined\n');
    expect(fault).toMatch(/^Satır 2: NameError: name 'yok' isn't defined\. Bu ad tanımlanmamış/);
    expect(python('def f(n):\n    return f(n + 1)\nf(0)').fault).toMatch(/maximum recursion depth/);
    expect(python('import numpy').fault).toMatch(/ImportError: no module named 'numpy'/);
    expect(python('"a" + 1').fault).toMatch(/TypeError: unsupported types for __add__: 'str', 'int'/);
  });
});

describe('MicroPython: hazır modüller', () => {
  it('time zamanı ilerletir, ticks taşmayı bilir', () => {
    const { out, time } = python(`import time
t = time.ticks_ms()
time.sleep(0.25); time.sleep_ms(100); time.sleep_us(500)
print(time.ticks_diff(time.ticks_ms(), t), time.ticks_diff(5, 2**30 - 5), time.localtime()[0])`);
    expect(out).toBe('350 10 2025\n');
    expect(time).toBeGreaterThan(0.35);
  });
  it('math, random, json, struct, collections, input', () => {
    expect(lines(`import math, random, json, struct
from collections import namedtuple, deque
from micropython import const
print(math.sqrt(16), round(math.sin(math.pi / 2), 3), math.floor(-1.5), const(5))
random.seed(3); a = [random.randint(1, 6) for _ in range(50)]
print(min(a) >= 1, max(a) <= 6, len(set(a)) > 3, random.choice([4]))
d = json.loads('{"a": [1, 2.5, null, true], "b": "ş"}'); print(d["a"], d["b"], json.dumps({"t": 21.5, "ok": True, "l": [1, None]}))
print(struct.pack(">HhB", 258, -2, 7), struct.unpack("<HB", b"\\x01\\x02\\x03"))
N = namedtuple("N", ("x", "y")); n = N(1, y=2); print(n.x + n.y, n)
q = deque((), 2); q.append(1); q.append(2); q.append(3); print(len(q), q.popleft())
print("Merhaba", input("ad? "))
b = bytearray(3); b[1] = 255; print(b, bytes([65, 66]), b.hex() if hasattr(b, "hex") else "", (300).to_bytes(2, "little"), int.from_bytes(b"\\x01\\x00", "big"))`)).toEqual(['4.0 1.0 -2 5', 'True True True 4', "[1, 2.5, None, True] ş {\"t\": 21.5, \"ok\": true, \"l\": [1, null]}", "b'\\x01\\x02\\xff\\xfe\\x07' (513, 3)", '3 N(x=1, y=2)', '2 2', 'ad? Merhaba Ada', "bytearray(b'\\x00\\xff\\x00') b'AB' 00ff00 b',\\x01' 256"]);
  });
});

describe('MicroPython: sözdizimi yanlışları', () => {
  const error = (source: string): string => {
    try {
      compileModule(parsePython(source), 'x');
      return '';
    } catch (problem) {
      return (problem as { text: string }).text;
    }
  };
  it('satır numarası ve ne yapılacağı', () => {
    expect(error('if x > 3\n    y = 1')).toMatch(/^Satır 1: ":" bekleniyordu.*iki nokta/);
    expect(error('while True:\nx = 1')).toMatch(/^Satır 2: "while" satırından sonra içeri girintili/);
    expect(error('x = 1\n  y = 2')).toMatch(/^Satır 2: Beklenmeyen girinti/);
    expect(error('print "a"')).toMatch(/print\(\.\.\.\)/);
    expect(error('x = (1,\n2')).toMatch(/Ayraç kapanmamış/);
    expect(error('s = "abc')).toMatch(/tırnak/);
    expect(error('if x = 3: pass')).toMatch(/":" bekleniyordu/);
    expect(error('return 5')).toMatch(/return/);
    expect(error('break')).toMatch(/döngü/);
    expect(error('async def f(): pass')).toMatch(/async/);
    expect(error('def f():\n        a = 1\n    b = 2')).toMatch(/^Satır 3: Girinti/);
    expect(error('2x = 5')).toMatch(/Geçersiz sayı ya da ad/);
  });
  it('kaynağın dili metinden anlaşılır', () => {
    for (const source of ['from machine import Pin\nled = Pin(2)', 'import time', 'while True:\n    pass', 'print("a")\nprint("b")', '# MicroPython\nx = 1', 'def f(x):\n  return x']) expect(isPython(source), source).toBe(true);
    for (const source of ['', 'void setup() {}\nvoid loop() {}', '#include <Servo.h>\nint x;', '// import time\nvoid loop() { }', 'int x = 5;\nprint(x);', 'void loop() {\n  Serial.println("import os");\n}']) expect(isPython(source), source).toBe(false);
  });
});
