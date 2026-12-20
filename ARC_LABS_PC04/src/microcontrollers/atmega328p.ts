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
 */

import {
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

interface Core {
  cpu: CPU;
  ports: Record<AvrPort, AVRIOPort>;
  usart: AVRUSART;
  adc: AVRADC;
}

export class Atmega328p {
  readonly frequencyHz: number;
  /** USART0 üzerinden gönderilen baytlar (sınırlı tampon). */
  readonly serialOutput: number[] = [];
  serialOverflow = false;
  /** Bacak sürüş değişiklikleri (yürütme sırasında birikir; çağıran boşaltır). */
  readonly changes: AvrPinChange[] = [];
  /** Yürütme hatası (geçersiz program sayacı vb.); null: hata yok. */
  fault: string | null = null;
  programLoaded = false;

  /** Program belleği; sıfırlamalarda korunur. */
  private readonly flash = new Uint16Array(ATMEGA328P_FLASH_BYTES / 2).fill(0xffff);
  private readonly drives: Record<AvrPort, AvrPinDrive[]> = { B: [], C: [], D: [] };
  private readonly maxSerialBytes: number;
  private core: Core;

  constructor(frequencyHz = 16e6, maxSerialBytes = 4096) {
    if (!(frequencyHz > 0) || !Number.isFinite(frequencyHz)) throw new RangeError('Saat frekansı pozitif ve sonlu olmalı.');
    this.frequencyHz = frequencyHz;
    this.maxSerialBytes = maxSerialBytes;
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
    new AVRTimer(cpu, timer0Config);
    new AVRTimer(cpu, timer1Config);
    new AVRTimer(cpu, timer2Config);
    const usart = new AVRUSART(cpu, usart0Config, this.frequencyHz);
    usart.onByteTransmit = (value: number) => {
      if (this.serialOutput.length < this.maxSerialBytes) this.serialOutput.push(value & 0xff);
      else this.serialOverflow = true;
    };
    const adc = new AVRADC(cpu, adcConfig);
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

  /** Gönderilen seri veriyi metin olarak döndürür (Latin-1). */
  serialText(): string {
    let text = '';
    for (const value of this.serialOutput) text += String.fromCharCode(value);
    return text;
  }
}
