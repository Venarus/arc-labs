/**
 * Arduino Uno R3 ve Arduino Nano (Classic) kart modelleri: ATmega328P emülasyonunu
 * sayısal çekirdeğe ve (karma analizde) analog devreye bağlar.
 *
 * Eşzamanlama: işlemci, çekirdek zamanının en fazla bir "eşzamanlama aralığı"
 * (varsayılan 20 µs) önünde yürütülür. Bacak ÇIKIŞ değişiklikleri işlemci çevrim
 * sayacından hesaplanan KESİN zamanlarda olay olarak zamanlanır (PWM ve darbe
 * zamanlaması çevrim hassasiyetindedir). Bacak GİRİŞLERİ eşzamanlama noktalarında
 * ve giriş değişimlerinde işlemciye uygulanır; giriş gecikmesi en fazla bir
 * eşzamanlama aralığıdır.
 *
 * Sıfırlama: RESET bacağı alçakken ya da kart üzerindeki düğme basılıyken ("resetPressed")
 * işlemci sıfırlamada tutulur; bırakılınca program baştan başlar.
 */

import type { DigitalBuildContext } from '../digital/buildContext.ts';
import { LogicInput } from '../digital/devices.ts';
import type { DigitalDevice, DigitalKernel } from '../digital/kernel.ts';
import { secondsToPs } from '../digital/kernel.ts';
import { VoltageSource } from '../models/elements/sources.ts';
import { ChipDevice } from '../digital/chipDevice.ts';
import type { ChipPin } from '../digital/chipDevice.ts';
import { boardEnergized, boardSupply, SKETCH_LIMITS, SKETCH_PARAMETER } from '../models/library/boards.ts';
import { booleanParam, numberParam, pin, validated } from '../models/library/helpers.ts';
import { PartBuilder } from '../models/library/part.ts';
import type { AnalogBuildContext, ComponentSimulationModel, LogicFamily, ModelPinSpec, ParamReader } from '../models/types.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { ParameterMap } from '../shared/types.ts';
import { sketchTarget } from '../sketch/arduino.ts';
import { SketchBoard } from '../sketch/board.ts';
import { UNO_PROFILE } from '../sketch/profiles.ts';
import { ATMEGA328P_FLASH_BYTES, Atmega328p } from './atmega328p.ts';
import type { AvrPort } from './atmega328p.ts';
import { FirmwareError, parseIntelHex } from './intelHex.ts';

interface BoardPin {
  name: string;
  port: AvrPort;
  bit: number;
  /** Bacağın bağlı olduğu ağın sinyali (giriş okuma). */
  signal: number;
  /** Ana (itme-çekme / üç durumlu) sürücü ve iç çekme direnci sürücüsü. */
  driver: number;
  pull: number;
  adcChannel: number;
  analog: (() => number) | null;
}

export interface AvrBoardOptions {
  /** Eşzamanlama aralığı (ps). */
  syncPs: number;
  /** RESET bacağının sinyali (-1: bağlı değil). */
  resetSignal: number;
  /** Kart üzerindeki sıfırlama düğmesi başlangıçta basılı mı. */
  resetPressed: boolean;
  /** İşlemcinin besleme gerilimi (V): ADC'nin AVCC referansıdır. */
  supplyVoltage(): number;
  onCycleLimit(max: number): void;
  onFault(detail: string): void;
}

/** USART alıcısını bekleyen en çok bayt sayısı. */
const MAX_RECEIVE_QUEUE = 4096;

/** ATmega328P kartını olay güdümlü çekirdeğe bağlayan aygıt. */
export class AvrBoardDevice implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  readonly mcu: Atmega328p;
  private readonly pins: BoardPin[];
  private readonly pinOf = new Map<string, BoardPin>();
  private readonly options: AvrBoardOptions;
  private readonly cyclePs: number;
  private nextWakePs = 0;
  private executed = 0;
  private held = false;
  /** Kart üzerindeki sıfırlama düğmesi basılı: RESET hattı toprağa çekilidir. */
  private resetButton: boolean;
  private limitReported = false;
  private faultReported = false;
  /** USART alıcısına verilecek baytlar (en çok MAX_RECEIVE_QUEUE). */
  readonly receiveQueue: number[] = [];
  /** Kuyruk dolu olduğu için alınamayan bayt sayısı. */
  receiveDropped = 0;

  constructor(id: string, componentId: string, mcu: Atmega328p, pins: BoardPin[], options: AvrBoardOptions) {
    this.id = id;
    this.componentId = componentId;
    this.mcu = mcu;
    this.pins = pins;
    this.options = options;
    this.resetButton = options.resetPressed;
    this.cyclePs = 1e12 / mcu.frequencyHz;
    for (const entry of pins) this.pinOf.set(`${entry.port}${entry.bit}`, entry);
    const inputs = pins.map((entry) => entry.signal);
    if (options.resetSignal >= 0) inputs.push(options.resetSignal);
    this.inputs = inputs;
  }

  initialize(kernel: DigitalKernel): void {
    for (const entry of this.pins) {
      kernel.schedule(entry.driver, LOGIC_HIGH_Z, 0);
      kernel.schedule(entry.pull, LOGIC_HIGH_Z, 0);
    }
    this.nextWakePs = kernel.timePs;
    kernel.scheduleWake(this, kernel.timePs);
  }

  /**
   * Kart üzerindeki sıfırlama düğmesine basılır ya da düğme bırakılır. Düğme RESET hattını
   * toprağa çeker: basılı kaldığı sürece işlemci sıfırlamada tutulur, bırakılınca program baştan
   * başlar. İşlemci sıfırlamadayken aygıt kendiliğinden uyanmadığı için değişiklik anında
   * değerlendirilmek üzere zamanlanır.
   */
  pressReset(pressed: boolean, kernel: DigitalKernel, timePs: number): void {
    if (pressed === this.resetButton) return;
    this.resetButton = pressed;
    kernel.scheduleWake(this, timePs);
  }

  private flush(kernel: DigitalKernel): void {
    const now = kernel.timePs;
    for (const change of this.mcu.changes) {
      const entry = this.pinOf.get(`${change.port}${change.bit}`);
      if (entry === undefined) continue;
      const time = Math.max(now, Math.round(change.cycle * this.cyclePs));
      const main: LogicValue = change.drive === 'low' ? LOGIC_LOW : change.drive === 'high' ? LOGIC_HIGH : LOGIC_HIGH_Z;
      kernel.scheduleAt(entry.driver, main, time);
      kernel.scheduleAt(entry.pull, change.drive === 'pullup' ? LOGIC_HIGH : LOGIC_HIGH_Z, time);
    }
    this.mcu.changes.length = 0;
  }

  evaluate(kernel: DigitalKernel): void {
    const now = kernel.timePs;
    const mcu = this.mcu;
    // RESET (etkin alçak): bacak alçakken ya da kart üzerindeki düğme basılıyken işlemci
    // sıfırlanmış durumda tutulur.
    const resetLow = this.resetButton || (this.options.resetSignal >= 0 && kernel.read(this.options.resetSignal) === LOGIC_LOW);
    if (resetLow && !this.held) {
      this.held = true;
      mcu.reset();
    } else if (!resetLow && this.held) {
      this.held = false;
      mcu.reset();
      // Sıfırlama süresince geçen zaman işlemci çevrim sayacına yansıtılır.
      mcu.cpu.cycles = Math.max(mcu.cpu.cycles, Math.ceil(now / this.cyclePs));
    }
    // Girişler ve analog kanallar. ADC referansı (AVCC) işlemcinin o anki beslemesidir: ölçüm oranlıdır.
    mcu.setAnalogReference(this.options.supplyVoltage());
    for (const entry of this.pins) {
      const level = kernel.read(entry.signal);
      if (level === LOGIC_HIGH || level === LOGIC_LOW) mcu.setInput(entry.port, entry.bit, level === LOGIC_HIGH);
      if (entry.analog !== null) {
        const volts = entry.analog();
        if (Number.isFinite(volts)) mcu.setAnalogInput(entry.adcChannel, volts);
      }
    }
    while (this.receiveQueue.length > 0 && mcu.receiveByte(this.receiveQueue[0] as number)) this.receiveQueue.shift();

    let running = mcu.programLoaded && !this.held && mcu.fault === null;
    if (running) {
      const maximum = kernel.limits.maxMcuCycles ?? Number.POSITIVE_INFINITY;
      const remaining = maximum - this.executed;
      if (remaining <= 0) {
        running = false;
        if (!this.limitReported) {
          this.limitReported = true;
          this.options.onCycleLimit(maximum);
        }
      } else {
        this.executed += mcu.runUntil(Math.floor((now + this.options.syncPs) / this.cyclePs), remaining);
      }
    }
    if (mcu.fault !== null && !this.faultReported) {
      this.faultReported = true;
      this.options.onFault(mcu.fault);
    }
    this.flush(kernel);
    if (running && this.nextWakePs <= now) {
      this.nextWakePs = now + this.options.syncPs;
      kernel.scheduleWake(this, this.nextWakePs);
    }
  }

  /**
   * Seri hatta gönderilmek üzere alınan metin (her karakter bir bayt). Alıcı meşgulken baytlar
   * kuyrukta bekler; kuyruk sınırını aşanlar atılır ve sayılır.
   */
  queueSerialInput(text: string): void {
    for (const character of text) {
      if (this.receiveQueue.length < MAX_RECEIVE_QUEUE) this.receiveQueue.push(character.charCodeAt(0) & 0xff);
      else this.receiveDropped += 1;
    }
  }

  describe(): Record<string, string | number | boolean> {
    const mcu = this.mcu;
    const state: Record<string, string | number | boolean> = {
      running: mcu.programLoaded && !this.held && mcu.fault === null && !this.limitReported,
      cycles: this.executed,
      programCounter: mcu.cpu.pc,
      // Son 4096 bayt; serialBytes ise program başladığından beri gönderilen baytların tamamı.
      serialOutput: mcu.serialText(),
      serialBytes: mcu.serialTransmitted,
      serialPending: this.receiveQueue.length,
      inReset: this.held,
    };
    if (this.receiveDropped > 0) state.serialInputDropped = this.receiveDropped;
    // Aygıt yazılımının kurduğu hat ayarı: verici ya da alıcı açıkken anlamlıdır.
    const port = mcu.serialConfig();
    if (port.transmitter || port.receiver) {
      state.serialBaud = port.baud;
      state.serialFormat = `${port.dataBits}${port.parity === 'none' ? 'N' : port.parity === 'even' ? 'E' : 'O'}${port.stopBits}`;
      state.serialMode = port.mode;
      state.serialReceiver = port.receiver;
    }
    return state;
  }
}

const BOARD_TESTS = ['tests/mcu/mcu.test.ts', 'tests/sketch/boards.test.ts'];

const POWER = { rail: '5v', vin: 'VIN', five: '5V', three: '3V3' } as const;

/** Defter çalıştırırken kartın bacakları. */
const SKETCH_PINS: ChipPin[] = [
  ...UNO_PROFILE.pins.map((entry): ChipPin => ({ id: entry.id, kind: 'io', pull: 'switchable' })),
  { id: 'RESET', kind: 'input', pull: 'up' },
];

function boardPins(): ModelPinSpec[] {
  const pins: ModelPinSpec[] = [];
  for (let n = 0; n <= 13; n++) {
    const aliases = [String(n)];
    if (n === 0) aliases.push('RX');
    if (n === 1) aliases.push('TX');
    pins.push({ id: `D${n}`, aliases, digital: { direction: 'bidirectional', drive: 'tri-state' } });
  }
  for (let n = 0; n <= 5; n++) pins.push({ id: `A${n}`, aliases: [`D${14 + n}`, String(14 + n)], digital: { direction: 'bidirectional', drive: 'tri-state' } });
  pins.push(
    pin('5V', ['+5V', 'VCC'], 'power'),
    pin('3V3', ['3.3V', '+3V3'], 'power'),
    pin('GND', ['GND1'], 'ground'),
    pin('GND2', [], 'ground'),
    pin('GND3', [], 'ground'),
    pin('VIN', [], 'power'),
    pin('RESET', ['RST']),
    { id: 'AREF', role: 'no-connect' },
    { id: 'IOREF', role: 'power' },
  );
  return pins;
}

function family(params: ParamReader): LogicFamily {
  const resistance = params.num('outputResistance');
  return {
    name: 'ATmega328P',
    vilRatio: params.num('vilRatio'),
    vihRatio: params.num('vihRatio'),
    outputResistanceHigh: resistance,
    outputResistanceLow: resistance,
    transitionTime: params.num('transitionTime'),
    minSupply: params.num('minSupply'),
  };
}

function boardModel(modelId: string, aliases: string[], name: { tr: string; en: string }): ComponentSimulationModel {
  const model: ComponentSimulationModel = {
    modelId,
    aliases,
    displayName: name,
    category: 'microcontroller',
    domain: 'microcontroller',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins: boardPins(),
    parameters: [
      { name: 'firmware', type: 'string', description: 'Aygıt yazılımı (Intel HEX metni). Verilirse defter yerine bu çalıştırılır.' },
      { ...SKETCH_PARAMETER, description: 'Kartta çalışacak Arduino programı (kaynak metni). Ne defter ne HEX verilirse kart çalışmaz.' },
      numberParam('clockFrequency', 'Hz', 'İşlemci saat frekansı.', { default: 16e6, min: 0, exclusiveMin: true }),
      numberParam('syncInterval', 's', 'Eşzamanlama aralığı (giriş örnekleme gecikmesinin üst sınırı).', { default: 20e-6, min: 0, exclusiveMin: true }),
      booleanParam('usbPowered', 'Kart USB üzerinden besleniyor: 5V ve 3V3 bacakları besleme çıkışıdır.', true),
      booleanParam(
        'resetPressed',
        'Kart üzerindeki sıfırlama (RESET) düğmesi basılı: işlemci sıfırlamada tutulur, bırakılınca program baştan başlar. ' +
          'Etkileşimli durum alanı "resetPressed" ile değiştirilir.',
        false,
      ),
      numberParam('outputResistance', 'Ω', 'G/Ç bacağı çıkış direnci.', { default: 25, min: 0, exclusiveMin: true }),
      numberParam('pullUpResistance', 'Ω', 'İç çekme direnci.', { default: 35e3, min: 0, exclusiveMin: true }),
      numberParam('transitionTime', 's', 'G/Ç bacağı geçiş süresi.', { default: 5e-9, min: 0, exclusiveMin: true }),
      numberParam('vilRatio', '', 'Giriş alçak eşiği / besleme gerilimi.', { default: 0.3, min: 0, max: 1 }),
      numberParam('vihRatio', '', 'Giriş yüksek eşiği / besleme gerilimi.', { default: 0.6, min: 0, max: 1 }),
      numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 2.7, min: 0 }),
      numberParam('nominalSupply', 'V', 'Besleme gerilimi (USB beslemede ve saf sayısal analizde).', { default: 5, min: 0, exclusiveMin: true }),
    ],
    limitations: [
      'HEX çalıştırırken ATmega328P çekirdeği ve çevre birimleri avr8js ile emüle edilir: AVR komut kümesi, kesmeler, G/Ç (D0–D13, ' +
        'A0–A5), zamanlayıcı 0/1/2 (PWM), USART0 (bayt düzeyinde) ve ADC. EEPROM, SPI, I²C, gözetim zamanlayıcısı, ' +
        'uyku kipleri ve önyükleyici emüle EDİLMEZ; bunları kullanan programları defter olarak çalıştırın.',
      ...SKETCH_LIMITS,
      'USART bayt düzeyindedir: gönderilen son 4096 bayt bileşen durumunda (serialOutput), gönderilen baytların toplamı ' +
        'serialBytes ile raporlanır; D1 (TX) bacağında bit düzeyinde dalga biçimi üretilmez. Bayt süresi yazılımın kurduğu ' +
        'bit hızından hesaplanır. Alınan baytlar "serialInput" durum alanıyla verilir (en çok 4096 bayt kuyrukta bekler).',
      'Giriş bacakları ve ADC, eşzamanlama aralığında (varsayılan 20 µs) örneklenir; çıkış kenarları çevrim hassasiyetindedir.',
      'Kart üzeri bileşenler (LED, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler) modellenmez: USB beslemede 5V ve ' +
        '3V3 bacakları ideal kaynak + küçük seri dirençtir. USB kapalıyken VIN ucundan 1 V düşümlü düzenleyici beslenir.',
      'G/Ç elektriksel modeli basitleştirilmiştir (sabit çıkış direnci, ideal eşikler); koruma diyotları ve bacak başına ' +
        'akım sınırı (40 mA) modellenmez.',
      'Kart üzerindeki sıfırlama düğmesi işlemciyi doğrudan sıfırlamada tutar; RESET başlık bacağına bağlı dış devre ' +
        'düğmeye basıldığını görmez (düğmenin hattı toprağa çekmesi ve karttaki 10 kΩ çekme direnci modellenmez).',
    ],
    validation: validated(
      'Özgün AVR aygıt yazılımlarının ve defterlerin yürütülmesi: G/Ç zamanlaması, PWM, USART, ADC, kesme',
      ...BOARD_TESTS,
    ),
    sourceTerminals: ['5V', 'GND'],
    internalConnections: () => [
      ['GND', 'GND2', 'GND3'],
      ['5V', 'IOREF'],
    ],
    digitalInterface: { supplyPin: '5V', groundPin: 'GND', family, internalSupply: true },
    buildAnalog(ctx: AnalogBuildContext): void {
      const params = ctx.params;
      const builder = new PartBuilder(ctx);
      // Yalnızca GND ve bir G/Ç bacağı bağlandığında da kart USB'den çalışır.
      const energized = boardEnergized(builder, POWER, 'GND');
      const isConnected = (name: string): boolean => ctx.isConnected(name) || (energized && (name === '5V' || name === 'GND'));
      if (energized && !params.bool('usbPowered')) boardSupply(builder, POWER, 'GND');
      if (params.bool('usbPowered')) {
        const ground = ctx.node('GND');
        if (isConnected('5V')) {
          ctx.add(new VoltageSource(ctx.elementId('reg5'), ctx.componentId, ctx.node('5V'), ground, { waveform: { type: 'dc', value: params.num('nominalSupply') }, seriesResistance: 0.2 }, ['5V', 'GND']));
        }
        if (ctx.isConnected('3V3')) {
          ctx.add(new VoltageSource(ctx.elementId('reg3'), ctx.componentId, ctx.node('3V3'), ground, { waveform: { type: 'dc', value: 3.3 }, seriesResistance: 1 }, ['3V3', 'GND']));
        }
      }
      if (ctx.mixed === null) {
        ctx.diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
          params: { componentId: ctx.componentId, modelId, analysis: 'karma sinyal katmanı olmadan' },
          componentIds: [ctx.componentId],
        });
        return;
      }
      ctx.mixed.buildDigitalComponent({
        componentId: ctx.componentId,
        definitionId: ctx.definitionId,
        model,
        params,
        state: ctx.state,
        node: (name) => ctx.node(name),
        isConnected,
        definitionPin: (name) => ctx.definitionPin(name),
        elementId: (suffix) => ctx.elementId(suffix),
        add: (element) => ctx.add(element),
        diagnostics: ctx.diagnostics,
      });
    },
    buildDigital(ctx: DigitalBuildContext): void {
      const params = ctx.params;
      const componentId = ctx.componentId;
      const rails = (): void => {
        if (ctx.mixed) return;
        // Saf sayısal analizde besleme bacakları mantık rayı olarak sürülür.
        if (ctx.isConnected('5V')) ctx.add(new LogicInput(ctx.elementId('rail5'), componentId, ctx.output('5V'), LOGIC_HIGH));
        if (ctx.isConnected('3V3')) ctx.add(new LogicInput(ctx.elementId('rail3'), componentId, ctx.output('3V3'), LOGIC_HIGH));
        if (ctx.isConnected('GND')) ctx.add(new LogicInput(ctx.elementId('railg'), componentId, ctx.output('GND'), LOGIC_LOW));
      };
      const firmware = params.strOr('firmware', '').trim();
      if (firmware.length === 0 && params.strOr('sketch', '').trim().length > 0) {
        rails();
        new ChipDevice(ctx, SKETCH_PINS, (io) => new SketchBoard(io, UNO_PROFILE, sketchTarget(UNO_PROFILE)), 0);
        return;
      }
      const mcu = new Atmega328p(params.num('clockFrequency'));
      if (firmware.length === 0) {
        ctx.diagnostics.add('MCU_FIRMWARE_MISSING', { params: { componentId }, componentIds: [componentId] });
      } else {
        try {
          const limits: { flashBytes: number; maxTextBytes?: number } = { flashBytes: ATMEGA328P_FLASH_BYTES };
          const maxText = ctx.kernel.limits.maxFirmwareBytes;
          if (maxText !== undefined) limits.maxTextBytes = maxText;
          mcu.loadProgram(parseIntelHex(firmware, limits).bytes.subarray(0, ATMEGA328P_FLASH_BYTES));
        } catch (error) {
          if (!(error instanceof FirmwareError)) throw error;
          ctx.diagnostics.add('MCU_FIRMWARE_INVALID', { params: { detail: `${componentId}: ${error.message}` }, componentIds: [componentId] });
          return;
        }
      }
      const pins: BoardPin[] = [];
      const addPin = (name: string, port: AvrPort, bit: number, adcChannel: number): void => {
        if (!ctx.isConnected(name)) return;
        const { signal, driver } = ctx.bidirectional(name);
        const pull = ctx.output(name, { strength: 'weak', drive: 'tri-state' });
        pins.push({ name, port, bit, signal, driver, pull, adcChannel, analog: adcChannel >= 0 ? ctx.analogInput(name) : null });
      };
      for (let n = 0; n <= 7; n++) addPin(`D${n}`, 'D', n, -1);
      for (let n = 8; n <= 13; n++) addPin(`D${n}`, 'B', n - 8, -1);
      for (let n = 0; n <= 5; n++) addPin(`A${n}`, 'C', n, n);
      rails();
      const resetPressedIn = (state: ParameterMap): boolean =>
        typeof state.resetPressed === 'boolean' ? state.resetPressed : params.bool('resetPressed');
      const device = new AvrBoardDevice(ctx.elementId(), componentId, mcu, pins, {
        syncPs: Math.max(1, secondsToPs(params.num('syncInterval'))),
        resetSignal: ctx.isConnected('RESET') ? ctx.input('RESET') : -1,
        resetPressed: resetPressedIn(ctx.state),
        supplyVoltage: () => ctx.supplyVoltage(),
        onCycleLimit: (max) => ctx.diagnostics.add('MCU_CYCLE_LIMIT', { params: { max }, componentIds: [componentId] }),
        onFault: (detail) => ctx.diagnostics.add('MCU_EXECUTION_FAULT', { params: { detail: `${componentId}: ${detail}` }, componentIds: [componentId] }),
      });
      ctx.add(device);
      ctx.onStateChange((state, kernel, timePs) => {
        const text = state.serialInput;
        if (typeof text === 'string') {
          device.queueSerialInput(text);
          // Alınan metin bir olaydır, kalıcı bir durum değil: bileşenin birleştirilmiş durumunda
          // bırakılırsa sonraki her durum değişikliğinde (ör. sıfırlama düğmesi) yeniden gönderilirdi.
          delete state.serialInput;
        }
        device.pressReset(resetPressedIn(state), kernel, timePs);
      });
    },
  };
  return model;
}

export const arduinoUnoModel = boardModel('arduino-uno', ['arduino-uno-r3', 'uno', 'uno-r3'], { tr: 'Arduino Uno R3', en: 'Arduino Uno R3' });
export const arduinoNanoModel = boardModel('arduino-nano', ['arduino-nano-classic', 'nano', 'arduino-nano-v3'], { tr: 'Arduino Nano (Classic)', en: 'Arduino Nano (Classic)' });

export const MICROCONTROLLER_MODELS: ComponentSimulationModel[] = [arduinoUnoModel, arduinoNanoModel];
