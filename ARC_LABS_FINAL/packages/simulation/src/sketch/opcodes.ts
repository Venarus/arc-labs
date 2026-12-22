/**
 * Sanal makinenin komutları. Sıra, vm.ts içindeki `switch` numaralarıyla aynıdır (sınama bunu denetler).
 * Ayraç içindekiler, komuttan sonra kod dizisinde duran işlenenlerdir.
 */
export const OPCODES = [
  'CONST', //  0 (k)          sabit havuzundaki değeri iter
  'INT', //    1 (n)          sayıyı iter
  'LDL', //    2 (o)          yerel gözü okur
  'STL', //    3 (o)          yerel göze yazar
  'LDG', //    4 (a)          genel gözü okur
  'STG', //    5 (a)          genel göze yazar
  'LAL', //    6 (o)          yerel gözün adresi
  'LD', //     7              [adres] → değer
  'ST', //     8 (tut)        [adres, değer] → bellek
  'POP', //    9
  'DUP', //   10
  'SWAP', //  11
  'ADD', //   12
  'SUB', //   13
  'MUL', //   14
  'DIVI', //  15              tam bölme
  'MODI', //  16
  'DIVF', //  17
  'NEG', //   18
  'NOT', //   19              bit bit değil
  'LNOT', //  20
  'AND', //   21
  'OR', //    22
  'XOR', //   23
  'SHL', //   24
  'SHR', //   25
  'USHR', //  26
  'EQ', //    27
  'NE', //    28
  'LT', //    29
  'LE', //    30
  'GT', //    31
  'GE', //    32
  'W8', //    33              türe kırpma
  'W8U', //   34
  'W16', //   35
  'W16U', //  36
  'W32', //   37
  'W32U', //  38
  'W64', //   39
  'W64U', //  40
  'WF32', //  41
  'WBOOL', // 42
  'TRUNC', // 43              kesirli → tam
  'JMP', //   44 (hedef)
  'JZ', //    45 (hedef)
  'JNZ', //   46 (hedef)
  'CALL', //  47 (işlev)
  'RET', //   48
  'RETV', //  49
  'CALLP', // 50 (değer sayısı)            işlev işaretçisiyle çağrı
  'CALLV', // 51 (tablo sırası, değer sayısı, `this` değerinin sırası) sanal işlev çağrısı
  'NAT', //   52 (yerli işlev, değer sayısı, çağrı yeri)
  'COPY', //  53 (n)          [kaynak, hedef] → n göz kopyalar
  'INCL', //  54 (o, artış, kırpma, kip)   kip 0: değer bırakmaz, 1: yeni değer, 2: eski değer
  'INCG', //  55 (a, artış, kırpma, kip)
  'INCA', //  56 (artış, kırpma, kip)      [adres]
  'IDX', //   57 (boy)        [adres, i] → adres + i·boy
  'ADDI', //  58 (n)
  'TOS', //   59 (tür)        metne dönüştürme: 1 tam sayı, 2 karakter, 3 kesirli, 4 char*
  'SIDX', //  60              [metin, i] → karakter
  'MUL32', // 61
  'MUL32U', // 62
  'WIDE', //  63 (işlem, işaretli)         64 bitlik bit işlemleri
  'ZERO', //  64 (n)          [adres] → n gözü sıfırlar
  'BLIT', //  65 (kalıp)      [adres] → kalıbı kopyalar
  'SWITCH', // 66 (tablo)
  'ALLOC', // 67 (boy)        [adet] → adres
  'FREE', //  68              [adres]
] as const;

export type Opcode = (typeof OPCODES)[number];

export const OP = Object.fromEntries(OPCODES.map((name, index) => [name, index])) as Readonly<Record<Opcode, number>>;

/** Her komutun işlenen sayısı. */
export const OPERANDS: Readonly<Partial<Record<Opcode, number>>> = {
  CONST: 1, INT: 1, LDL: 1, STL: 1, LDG: 1, STG: 1, LAL: 1, ST: 1, JMP: 1, JZ: 1, JNZ: 1, CALL: 1, CALLP: 1, CALLV: 3, NAT: 3, COPY: 1,
  INCL: 4, INCG: 4, INCA: 3, IDX: 1, ADDI: 1, TOS: 1, WIDE: 2, ZERO: 1, BLIT: 1, SWITCH: 1, ALLOC: 1,
};
