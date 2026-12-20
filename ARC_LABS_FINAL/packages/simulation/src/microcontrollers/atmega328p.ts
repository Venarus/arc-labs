/**
 * ATmega328P emülasyon sarmalayıcısı (Arduino Uno R3 ve Nano Classic çekirdeği).
 *
 * İşlemci çekirdeği ve çevre birimleri `avr8js` (MIT lisansı) kitaplığından
 * gelir: AVR komut kümesi, kesmeler, G/Ç kapıları B/C/D, zamanlayıcı 0/1/2
 * (PWM dahil), USART0 ve ADC. Aygıt yazılımı GERÇEKTEN yürütülür; bacak
 * davranışı önceden tanımlı bir canlandırma değildir.
 *
 * Emüle edilmeyenler: EEPROM, SPI, TWI (I²C), gözetim zamanlayıcısı sıfırlaması,
 * uyku kipleri, analog karşılaştırıcı, sigorta/önyükleyici davranışı, besleme
 * gerilimine bağlı zamanlama.
 *
 * Kitaplığın üzerine üç düzeltme uygulanır: hızlı PWM karşılaştırma çıkışının zamanlaması
 * (`correctFastPwmCompare`), ADC'nin AVCC referansının gerçek besleme gerilimine bağlanması
 * (`setAnalogReference`) ve ADC girişinin örnekle-tut anında örneklenmesi (`sampleAtHold`).
 */

import {
  ADCMuxInputType,
  AVRADC,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  adcConfig,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import type { ADCMuxInput } from 'avr8js';

export const ATMEGA328P_FLASH_BYTES = 32768;
/** Veri belleği (SRAM) boyutu; RAMEND = 0x08FF. */
export const ATMEGA328P_SRAM_BYTES = 2048;
export type AvrPort = 'B' | 'C' | 'D';
/** Bacak sürüş durumu: çıkış alçak/yüksek, giriş (yüksek empedans) veya iç çekme dirençli giriş. */
export type AvrPinDrive = 'low' | 'high' | 'input' | 'pullup';

export interface AvrPinChange {
  port: AvrPort;
  bit: number;
  drive: AvrPinDrive;
  /** Değişikliğin gerçekleştiği işlemci çevrimi. */
  cycle: number;
}

const DRIVE_OF: Record<number, AvrPinDrive> = {
  [PinState.Low]: 'low',
  [PinState.High]: 'high',
  [PinState.Input]: 'input',
  [PinState.InputPullUp]: 'pullup',
};

const PORT_NAMES = ['B', 'C', 'D'] as const;
const PORT_CONFIGS = { B: portBConfig, C: portCConfig, D: portDConfig } as const;

/** `AVRTimer`'ın bu dosyada kullanılan iç alanları (avr8js 0.21). */
interface TimerInternals {
  cpu: CPU;
  divider: number;
  lastCycle: number;
  timerMode: number;
  tcnt: number;
  ocrA: number;
  ocrB: number;
  ocrC: number;
  readonly TOP: number;
  updateCompPin(compValue: number, pinName: 'A' | 'B' | 'C', bottom?: boolean): void;
}

/** avr8js `TimerMode.FastPWM`. */
const TIMER_MODE_FAST_PWM = 3;
/** Karşılaştırma çıkışı kipi: eşleşmede tersle (COMnx = 1). */
const COMPARE_TOGGLE = 1;

/**
 * Hızlı PWM'de karşılaştırma çıkışının zamanlamasını gerçek aygıta uydurur.
 *
 * avr8js çıkışı sayaç OCR değerine ULAŞTIĞI an değiştirir; ATmega328P'de çıkış bir sonraki
 * zamanlayıcı saatinde değişir. Veri sayfasına göre evirmeyen hızlı PWM'de görev oranı
 * (OCR + 1) / (TOP + 1)'dir: OCR = 0 bir sayımlık iğne, OCR = TOP sürekli yüksek çıkış verir.
 * Düzeltme olmadan görev oranı OCR / (TOP + 1) çıkar (bir sayım eksik) ve OCR = TOP'ta çıkış
 * her periyotta bir sayım alçağa iner.
 */
function correctFastPwmCompare(timer: AVRTimer): void {
  const internals = timer as unknown as TimerInternals;
  const immediate = internals.updateCompPin.bind(timer);
  internals.updateCompPin = (compValue, pinName, bottom = false) => {
    if (bottom || compValue === COMPARE_TOGGLE || internals.timerMode !== TIMER_MODE_FAST_PWM || !(internals.divider > 0)) {
      immediate(compValue, pinName, bottom);
      return;
    }
    const compare = pinName === 'A' ? internals.ocrA : pinName === 'B' ? internals.ocrB : internals.ocrC;
    // OCR = TOP: eşleşme ile TABAN aynı saate düşer; çıkış TABAN eyleminde kalır (sürekli yüksek / alçak).
    if (compare >= internals.TOP) return;
    // Sayaç eşleşmeyi geçip taştıysa (tek çağrıda birden çok sayım) eşleşme TABAN eyleminden önce işlenir.
    if (internals.tcnt < compare) {
      immediate(compValue, pinName, false);
      return;
    }
    // Eşleşme sayımı `compare`; çıkış, `compare + 1` sayımının başladığı çevrimde değişir.
    const due = internals.lastCycle - (internals.tcnt - compare - 1) * internals.divider;
    const wait = due - internals.cpu.cycles;
    if (wait <= 0) immediate(compValue, pinName, false);
    else internals.cpu.addClockEvent(() => immediate(compValue, pinName, false), wait);
  };
}

/** Dönüşüm sonucu: ADC = V_giriş · 1024 / V_ref, kesilerek (avr8js ile aynı hesap, örnekleme anında). */
function conversionResult(adc: AVRADC, input: ADCMuxInput): number {
  let voltage = 0;
  switch (input.type) {
    case ADCMuxInputType.Constant:
      voltage = input.voltage;
      break;
    case ADCMuxInputType.SingleEnded:
      voltage = Number(adc.channelValues[input.channel] ?? 0);
      break;
    case ADCMuxInputType.Differential:
      voltage = input.gain * (Number(adc.channelValues[input.positiveChannel] || 0) - Number(adc.channelValues[input.negativeChannel] || 0));
      break;
    case ADCMuxInputType.Temperature:
      voltage = 0.378125;
      break;
  }
  const raw = (voltage / adc.referenceVoltage) * 1024;
  return Math.min(Math.max(Math.floor(raw), 0), 1023);
}

/**
 * avr8js girişi dönüşümün başladığı çevrimde örnekler. ATmega328P ise girişi örnekle-tut anında
 * örnekler: normal dönüşümde başlangıçtan 1,5, ADC açıldıktan sonraki ilk dönüşümde 13,5 ADC
 * saati sonra (veri sayfası, "ADC Conversion Time" tablosu; dönüşüm 13 / 25 ADC saati sürer, iki
 * durumda da örnekleme anı = dönüşüm süresi − 11,5 ADC saati). Bu, sıfırlamadan hemen sonra
 * başlatılan bir dönüşümün devrenin henüz oturmamış başlangıç durumunu okumasını da önler.
 */
function sampleAtHold(adc: AVRADC, cpu: CPU): void {
  adc.onADCRead = (input: ADCMuxInput) => {
    const total = adc.sampleCycles;
    const hold = Math.max(0, Math.min(total, Math.round(total - 11.5 * adc.prescaler)));
    cpu.addClockEvent(() => {
      const result = conversionResult(adc, input);
      cpu.addClockEvent(() => adc.completeADCRead(result), total - hold);
    }, hold);
  };
}

interface Core {
  cpu: CPU;
  ports: Record<AvrPort, AVRIOPort>;
  usart: AVRUSART;
  adc: AVRADC;
}

/**
 * Son `capacity` baytı tutan halka tampon. Seri monitör gibi davranır: tampon dolunca en eski
 * bayt atılır, yenisi her zaman yazılır; şimdiye kadar yazılan bayt sayısı (`total`) ayrıca
 * sayılır. Böylece okuyucu iki okuma arasında kaç yeni bayt geldiğini ve kaçının artık
 * tamponda olmadığını kesin olarak bilir.
 */
export class ByteHistory {
  readonly capacity: number;
  /** Tampona şimdiye kadar yazılan bayt sayısı (atılanlar dahil). */
  total = 0;
  private readonly buffer: Uint8Array;
  private start = 0;
  private count = 0;

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('Tampon boyutu pozitif bir tam sayı olmalı.');
    this.capacity = capacity;
    this.buffer = new Uint8Array(capacity);
  }

  /** Tamponda tutulan bayt sayısı. */
  get length(): number {
    return this.count;
  }

  /** Tampondan atılmış (artık okunamayan) bayt sayısı. */
  get dropped(): number {
    return this.total - this.count;
  }

  push(value: number): void {
    this.buffer[(this.start + this.count) % this.capacity] = value & 0xff;
    if (this.count < this.capacity) this.count += 1;
    else this.start = (this.start + 1) % this.capacity;
    this.total += 1;
  }

  /** Tutulan baytlar, eskiden yeniye. */
  toArray(): number[] {
    const bytes: number[] = [];
    for (let index = 0; index < this.count; index++) bytes.push(this.buffer[(this.start + index) % this.capacity] as number);
    return bytes;
  }

  /** Tutulan baytlar metin olarak (her bayt bir karakter, Latin-1). */
  text(): string {
    let text = '';
    for (let index = 0; index < this.count; index++) text += String.fromCharCode(this.buffer[(this.start + index) % this.capacity] as number);
    return text;
  }
}

/** USART0'ın aygıt yazılımınca kurulan ayarı (ATmega328P veri sayfası, USART0 yazmaçları). */
export interface SerialPortConfig {
  /** TXEN0: verici açık. */
  transmitter: boolean;
  /** RXEN0: alıcı açık. */
  receiver: boolean;
  /** UMSEL0: 'async' (00), 'sync' (01) ya da 'spi' (11, ana SPI kipi). */
  mode: 'async' | 'sync' | 'spi';
  /** UBRR0 (12 bit). */
  ubrr: number;
  /** U2X0: çift hız (yalnızca eşzamansız kipte). */
  doubleSpeed: boolean;
  /**
   * Gerçek bit hızı (bit/s): eşzamansız kipte f_clk / (16·(UBRR0 + 1)), U2X0 ile
   * f_clk / (8·(UBRR0 + 1)); eşzamanlı kiplerde f_clk / (2·(UBRR0 + 1)).
   */
  baud: number;
  /** Veri biti sayısı (UCSZ0[2:0]). */
  dataBits: number;
  parity: 'none' | 'even' | 'odd';
  stopBits: 1 | 2;
}

const UCSR0A = 0xc0;
const UCSR0B = 0xc1;
const UCSR0C = 0xc2;
const UBRR0L = 0xc4;
const UBRR0H = 0xc5;

export class Atmega328p {
  readonly frequencyHz: number;
  /** USART0 üzerinden gönderilen son baytlar ve toplam gönderilen bayt sayısı. */
  readonly serial: ByteHistory;
  /** Bacak sürüş değişiklikleri (yürütme sırasında birikir; çağıran boşaltır). */
  readonly changes: AvrPinChange[] = [];
  /** Yürütme hatası (geçersiz program sayacı vb.); null: hata yok. */
  fault: string | null = null;
  programLoaded = false;

  /** Program belleği; sıfırlamalarda korunur. */
  private readonly flash = new Uint16Array(ATMEGA328P_FLASH_BYTES / 2).fill(0xffff);
  private readonly drives: Record<AvrPort, AvrPinDrive[]> = { B: [], C: [], D: [] };
  private core: Core;

  /** `maxSerialBytes`: gönderilen baytlardan en son kaç tanesinin tutulacağı. */
  constructor(frequencyHz = 16e6, maxSerialBytes = 4096) {
    if (!(frequencyHz > 0) || !Number.isFinite(frequencyHz)) throw new RangeError('Saat frekansı pozitif ve sonlu olmalı.');
    this.frequencyHz = frequencyHz;
    this.serial = new ByteHistory(maxSerialBytes);
    for (const port of PORT_NAMES) {
      for (let bit = 0; bit < 8; bit++) this.drives[port].push('input');
    }
    this.core = this.createCore(0);
  }

  get cpu(): CPU {
    return this.core.cpu;
  }

  /**
   * İşlemciyi ve tüm çevre birimlerini açılış durumunda yeniden kurar. avr8js çevre
   * birimleri iç durum tuttuğundan (zamanlayıcı sayaçları, PWM geçersiz kılmaları)
   * sıfırlama, nesnelerin yeniden oluşturulmasıyla yapılır.
   */
  private createCore(startCycle: number): Core {
    const cpu = new CPU(this.flash, ATMEGA328P_SRAM_BYTES);
    // Zaman ekseni sürekliliği: çevrim sayacı sıfırlamada korunur (dış eşzamanlama için).
    cpu.cycles = startCycle;
    const ports: Record<AvrPort, AVRIOPort> = {
      B: new AVRIOPort(cpu, portBConfig),
      C: new AVRIOPort(cpu, portCConfig),
      D: new AVRIOPort(cpu, portDConfig),
    };
    // Zamanlayıcılar işlemciye kendilerini bağlar (PWM çıkışları kapı bacaklarını sürer).
    correctFastPwmCompare(new AVRTimer(cpu, timer0Config));
    correctFastPwmCompare(new AVRTimer(cpu, timer1Config));
    correctFastPwmCompare(new AVRTimer(cpu, timer2Config));
    const usart = new AVRUSART(cpu, usart0Config, this.frequencyHz);
    // Tampon en son baytları tutar: sürekli yazan bir program da baştan sona izlenebilir.
    usart.onByteTransmit = (value: number) => this.serial.push(value);
    const adc = new AVRADC(cpu, adcConfig);
    sampleAtHold(adc, cpu);
    for (const port of PORT_NAMES) {
      ports[port].addListener(() => this.scan(port));
      // DDRx / PORTx yazımları dinleyiciyi her zaman tetiklemez (ör. giriş ↔ çekme dirençli giriş):
      // yazma kancaları sarılarak her yazımdan sonra bacak durumları taranır.
      const config = PORT_CONFIGS[port];
      for (const address of [config.DDR, config.PORT, config.PIN]) {
        const original = cpu.writeHooks[address];
        if (original === undefined) continue;
        cpu.writeHooks[address] = (value, oldValue, hookAddress, mask) => {
          const result = original(value, oldValue, hookAddress, mask);
          this.scan(port);
          return result;
        };
      }
    }
    return { cpu, ports, usart, adc };
  }

  private scan(port: AvrPort): void {
    const core = this.core as Core | undefined;
    if (core === undefined) return;
    const drives = this.drives[port];
    const io = core.ports[port];
    for (let bit = 0; bit < 8; bit++) {
      const drive = DRIVE_OF[io.pinState(bit)] ?? 'input';
      if (drive !== drives[bit]) {
        drives[bit] = drive;
        this.changes.push({ port, bit, drive, cycle: core.cpu.cycles });
      }
    }
  }

  /** Program belleğini yükler ve işlemciyi sıfırlar. */
  loadProgram(bytes: Uint8Array): void {
    if (bytes.length > ATMEGA328P_FLASH_BYTES) {
      throw new RangeError(`Aygıt yazılımı program belleğine sığmıyor (${bytes.length} > ${ATMEGA328P_FLASH_BYTES} bayt).`);
    }
    const flashBytes = new Uint8Array(this.flash.buffer);
    flashBytes.fill(0xff);
    flashBytes.set(bytes);
    this.programLoaded = true;
    this.reset();
  }

  /** İşlemciyi, çevre birimlerini ve bacak durumlarını sıfırlar (program belleği korunur). */
  reset(): void {
    this.core = this.createCore(this.core.cpu.cycles);
    this.fault = null;
    for (const port of PORT_NAMES) this.scan(port);
  }

  /** Bacağın o anki sürüş durumu. */
  drive(port: AvrPort, bit: number): AvrPinDrive {
    return this.drives[port][bit] ?? 'input';
  }

  /** Dış devreden bacağa uygulanan mantık seviyesi (giriş olarak okunur). */
  setInput(port: AvrPort, bit: number, high: boolean): void {
    this.core.ports[port].setPin(bit, high);
  }

  /** ADC kanalına uygulanan gerilim (V). */
  setAnalogInput(channel: number, volts: number): void {
    this.core.adc.channelValues[channel] = volts;
  }

  /**
   * ADC'nin AVCC referansı (V): işlemcinin o anki besleme gerilimi. Dönüşüm besleme gerilimine
   * ORANLIDIR (sayı = V_giriş / AVCC · 1024): aynı raydan beslenen bir bölücünün okuması, ray yük
   * altında birkaç milivolt düşse de değişmez. Sabit 5,000 V referans bu oranı bozardı.
   */
  setAnalogReference(volts: number): void {
    if (Number.isFinite(volts) && volts > 0) this.core.adc.avcc = volts;
  }

  /** USART0 alıcısına bir bayt verir; alıcı kapalı veya meşgulse false. */
  receiveByte(value: number): boolean {
    return this.core.usart.writeByte(value & 0xff) === true;
  }

  /**
   * İşlemciyi `targetCycle` çevrimine kadar (en fazla `budget` çevrim) yürütür.
   * Dönen değer: yürütülen çevrim sayısı. Program sayacı gerçek aygıttaki gibi 14 bittir:
   * program belleğinin dışındaki bir adrese atlama, adresin alt 14 bitine sarılır.
   */
  runUntil(targetCycle: number, budget: number): number {
    const cpu = this.core.cpu;
    if (!this.programLoaded || this.fault !== null) return 0;
    const start = cpu.cycles;
    const limit = Math.min(targetCycle, start + budget);
    const addressMask = cpu.progMem.length - 1;
    try {
      while (cpu.cycles < limit) {
        if (cpu.pc > addressMask) cpu.pc &= addressMask;
        avrInstruction(cpu);
        cpu.tick();
      }
    } catch (error) {
      // Emülatör çekirdeğinden beklenmeyen hata: yürütme durdurulur ve açıkça bildirilir.
      this.fault = `emülatör hatası (program sayacı 0x${cpu.pc.toString(16)}): ${error instanceof Error ? error.message : String(error)}`;
    }
    return cpu.cycles - start;
  }

  /** USART0 üzerinden gönderilen ve tamponda tutulan son baytlar (eskiden yeniye). */
  get serialOutput(): number[] {
    return this.serial.toArray();
  }

  /** Program yüklendiğinden beri gönderilen bayt sayısı (tampondan atılanlar dahil). */
  get serialTransmitted(): number {
    return this.serial.total;
  }

  /** Tampon taştı: en eski baytlar atıldı. */
  get serialOverflow(): boolean {
    return this.serial.dropped > 0;
  }

  /** Tamponda tutulan seri veriyi metin olarak döndürür (Latin-1). */
  serialText(): string {
    return this.serial.text();
  }

  /** USART0'ın o anki ayarı, doğrudan yazmaçlardan okunur. */
  serialConfig(): SerialPortConfig {
    const data = this.core.cpu.data;
    const control = data[UCSR0C] as number;
    const ubrr = (((data[UBRR0H] as number) & 0x0f) << 8) | (data[UBRR0L] as number);
    const umsel = (control >> 6) & 0x03;
    const mode: SerialPortConfig['mode'] = umsel === 0 ? 'async' : umsel === 3 ? 'spi' : 'sync';
    const doubleSpeed = mode === 'async' && ((data[UCSR0A] as number) & 0x02) !== 0;
    const divider = mode === 'async' ? (doubleSpeed ? 8 : 16) : 2;
    const size = (((control >> 1) & 0x03) | ((data[UCSR0B] as number) & 0x04)) as number;
    const dataBits = size <= 3 ? size + 5 : 9;
    const upm = (control >> 4) & 0x03;
    return {
      transmitter: ((data[UCSR0B] as number) & 0x08) !== 0,
      receiver: ((data[UCSR0B] as number) & 0x10) !== 0,
      mode,
      ubrr,
      doubleSpeed,
      baud: this.frequencyHz / (divider * (ubrr + 1)),
      dataBits,
      parity: upm === 2 ? 'even' : upm === 3 ? 'odd' : 'none',
      stopBits: (control & 0x08) !== 0 ? 2 : 1,
    };
  }
}
