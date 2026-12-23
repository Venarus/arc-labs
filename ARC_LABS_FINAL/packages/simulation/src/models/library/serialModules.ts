/**
 * Seri hatla (UART) konuşan modüller: Bluetooth, USB-seri dönüştürücü, XBee, GSM, GPS, MP3 çalar.
 *
 * Karşı ucu kullanıcı olan modüller (telefon, bilgisayar) seri konsol gibi davranır: modüle gelen
 * baytlar `serialOutput` alanında görünür, konsola yazılan metin `serialInput` ile modülden çıkar.
 */

import type { ChipState } from '../../digital/chipDevice.ts';
import { serveUart } from '../../digital/protocols/uart.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { booleanParam, clamp, live, numberParam } from './helpers.ts';
import { chip } from './part.ts';
import type { PartBuilder } from './part.ts';

const TESTS = ['tests/models/serial-modules.test.ts'];
const LOG_LIMIT = 4096;

/** 3,3 V mantıkla çalışan, 5 V ile beslenen modül: çıkış 3,3 V, giriş eşikleri 0,8 V / 2,0 V. */
export const MODULE_3V3_LOGIC = { vil: 0.16, vih: 0.4, dropHigh: 1.7 } as const;

/** Modülün karşı ucundaki konsol. */
export class Terminal {
  private log = '';
  private total = 0;

  write(data: number | string): void {
    const added = typeof data === 'number' ? String.fromCharCode(data & 0xff) : data;
    this.log = (this.log + added).slice(-LOG_LIMIT);
    this.total += added.length;
  }

  describe(baud: number): ChipState {
    return { serialOutput: this.log, serialBytes: this.total, serialPending: 0, serialReceiver: true, serialBaud: baud, serialFormat: '8N1' };
  }
}

const baudParam = (fallback: number, about = 'Seri hattın hızı.') => numberParam('baudRate', 'bit/s', about, { default: fallback, min: 300, max: 2e6 });

const NEWLINE = '\r\n';

/** Satır satır komut toplayan alıcı. */
function lineReader(onLine: (line: string) => void): (byte: number) => void {
  let line = '';
  return (byte) => {
    if (byte === 13 || byte === 10) {
      if (line.length > 0) onLine(line);
      line = '';
    } else if (line.length < 256) line += String.fromCharCode(byte);
  };
}

/* ------------------------------------------------------------------ */
/* Bluetooth                                                             */
/* ------------------------------------------------------------------ */

const LINKED = live(booleanParam('linked', 'Telefon ya da bilgisayar modüle bağlı.', true));
const PHONE_LIMIT = 'Radyo bağlantısı kurulmaz: karşı uç, uygulamadaki seri konsoldur. `linked` kapalıyken veri taşınmaz.';

const hc05 = chip({
  id: 'hc-05',
  aliases: ['bluetooth-hc05'],
  tr: 'Bluetooth seri modülü (HC-05)',
  en: 'Bluetooth serial module (HC-05)',
  category: 'module',
  pins: 'state:o rxd=rx:i+ txd=tx:o gnd=n|g:g vcc=vdd|p:p en=key:i-',
  supply: [3.6, 5, 30e-3],
  logic: MODULE_3V3_LOGIC,
  params: [baudParam(9600), LINKED],
  limits: [
    PHONE_LIMIT,
    'AT kipi, açılışta EN/KEY yüksekse 38400 bit/s ile açılır; ad, parola, UART, rol ve sürüm komutları desteklenir. Ana (master) kipte tarama yapılmaz.',
  ],
  check: 'Veri sayfasındaki AT komut yanıtları ve saydam veri aktarımı',
  tests: TESTS,
  program(io) {
    const terminal = new Terminal();
    const settings = { name: 'HC-05', password: '1234', baud: io.number('baudRate'), role: '0' };
    let command = false;
    const answer = (line: string): string => {
      const [, verb = '', value] = /^AT\+?([A-Z]*)=?(.*)$/.exec(line.trim()) ?? [];
      const asked = line.trim().endsWith('?');
      if (!line.startsWith('AT')) return 'ERROR:(0)';
      switch (verb) {
        case '':
        case 'RESET':
        case 'INIT':
          return 'OK';
        case 'ORGL':
          Object.assign(settings, { name: 'HC-05', password: '1234', baud: 9600, role: '0' });
          return 'OK';
        case 'VERSION':
          return `+VERSION:2.0-20100601${NEWLINE}OK`;
        case 'ADDR':
          return `+ADDR:98d3:31:fb1234${NEWLINE}OK`;
        case 'STATE':
          return `+STATE:${io.flag('linked') ? 'CONNECTED' : 'INITIALIZED'}${NEWLINE}OK`;
        case 'NAME':
          if (!asked) settings.name = value ?? '';
          return asked ? `+NAME:${settings.name}${NEWLINE}OK` : 'OK';
        case 'PSWD':
          if (!asked) settings.password = (value ?? '').replaceAll('"', '');
          return asked ? `+PIN:"${settings.password}"${NEWLINE}OK` : 'OK';
        case 'ROLE':
          if (!asked) settings.role = value ?? '0';
          return asked ? `+ROLE:${settings.role}${NEWLINE}OK` : 'OK';
        case 'UART': {
          if (asked) return `+UART:${settings.baud},0,0${NEWLINE}OK`;
          const baud = Number.parseInt(value ?? '', 10);
          if (!(baud >= 4800)) return 'ERROR:(1D)';
          settings.baud = baud;
          return 'OK';
        }
        default:
          return 'ERROR:(0)';
      }
    };
    const readLine = lineReader((line) => uart.send(answer(line) + NEWLINE));
    const uart = serveUart(io, {
      rx: 'rxd',
      tx: 'txd',
      baud: () => (command ? 38400 : settings.baud),
      receive(byte) {
        if (command) readLine(byte);
        else if (io.flag('linked')) terminal.write(byte);
      },
    });
    return {
      reset() {
        command = io.high('en');
      },
      step() {
        const linked = io.flag('linked') && !command;
        io.set('state', linked);
        const typed = io.take('serialInput');
        if (linked && typed.length > 0) uart.send(typed);
      },
      describe: () => ({ ...terminal.describe(command ? 38400 : settings.baud), linked: io.flag('linked'), commandMode: command, name: settings.name }),
      visual: () => ({ ledIntensity: io.flag('linked') ? 1 : 0.4 }),
    };
  },
});

const HC06_BAUDS = [0, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1382400];

const hc06 = chip({
  id: 'hc-06',
  aliases: ['bluetooth-hc06'],
  tr: 'Bluetooth seri modülü (HC-06)',
  en: 'Bluetooth serial module (HC-06)',
  category: 'module',
  pins: 'rxd=rx:i+ txd=tx:o gnd=n|g:g vcc=vdd|p:p',
  supply: [3.6, 5, 30e-3],
  logic: MODULE_3V3_LOGIC,
  params: [baudParam(9600), LINKED],
  limits: [PHONE_LIMIT, 'AT komutları yalnızca bağlantı yokken (`linked` kapalı) ve satır sonu olmadan alınır; komut 0,5 s sessizlikten sonra işlenir.'],
  check: 'Veri sayfasındaki AT komut yanıtları ve saydam veri aktarımı',
  tests: TESTS,
  program(io) {
    const terminal = new Terminal();
    const pause = io.timer();
    let baud = io.number('baudRate');
    let command = '';
    let name = 'HC-06';
    const answer = (line: string): string => {
      if (line === 'AT') return 'OK';
      if (line === 'AT+VERSION') return 'OKlinvorV1.8';
      if (line.startsWith('AT+NAME')) {
        name = line.slice(7);
        return 'OKsetname';
      }
      if (/^AT\+PIN\d{4}$/.test(line)) return 'OKsetPIN';
      const speed = /^AT\+BAUD([1-9A-C])$/.exec(line);
      if (speed === null) return '';
      const chosen = HC06_BAUDS[Number.parseInt(speed[1] as string, 16)] as number;
      return `OK${chosen}`;
    };
    const uart = serveUart(io, {
      rx: 'rxd',
      tx: 'txd',
      baud: () => baud,
      receive(byte) {
        if (io.flag('linked')) {
          terminal.write(byte);
          return;
        }
        command += String.fromCharCode(byte);
        pause.start(0.5);
      },
    });
    return {
      reset() {
        command = '';
      },
      step() {
        if (pause.due()) {
          const reply = answer(command.trim());
          uart.send(reply);
          command = '';
          const chosen = /^OK(\d+)$/.exec(reply);
          if (chosen !== null) baud = Number(chosen[1]);
        }
        const typed = io.take('serialInput');
        if (io.flag('linked') && typed.length > 0) uart.send(typed);
      },
      describe: () => ({ ...terminal.describe(baud), linked: io.flag('linked'), name }),
      visual: () => ({ ledIntensity: io.flag('linked') ? 1 : 0.4 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* USB - seri dönüştürücüler                                             */
/* ------------------------------------------------------------------ */

/** TX/RX LED'inin bir baytta yanık kaldığı süre (s). */
const LED_PULSE = 20e-3;

/** Bilgisayara USB ile bağlı seri dönüştürücü: konsol, hattın öteki ucudur. */
export function usbSerial(options: {
  id: string;
  aliases?: string[];
  name: string;
  pins: string;
  supply: [number, number, number];
  tests?: string[];
  /** Kart hedefi USB'den besler (5 V bacağı çıkıştır). */
  feeds?: string;
  /** Terminal açıkken alçağa çekilen el sıkışma çıkışları. */
  handshake: string[];
  internalSupply?: boolean;
  logic?: { vil: number; vih: number; dropHigh?: number };
  limits?: string[];
  /** Yonganın çevresindeki dirençler, iç düzenleyici … */
  build?: (p: PartBuilder) => void;
  /** Kristal bacağı: bağlı değilse yonga çalışmaz. */
  crystal?: string;
  /** Mantık beslemesinden ayrı çekirdek beslemesi (en az 3 V). */
  core?: string;
  /** LED ve yön çıkışları: gönderirken ve alırken alçak, hat sürülürken yüksek. */
  activity?: { sending: string; receiving: string; enable: string; awake: string };
}): ComponentSimulationModel {
  return chip({
    id: options.id,
    ...(options.aliases === undefined ? {} : { aliases: options.aliases }),
    tr: `USB - seri dönüştürücü (${options.name})`,
    en: `USB to serial converter (${options.name})`,
    category: 'module',
    pins: options.pins,
    supply: options.supply,
    logic: options.logic ?? { vil: 0.16, vih: 0.4 },
    ...(options.feeds === undefined ? {} : { internalSupply: true, energized: () => true }),
    params: [baudParam(9600, 'Bilgisayardaki terminalin hızı.')],
    limits: [
      'USB sürücüsü ve numaralandırma modellenmez: bilgisayar tarafı, uygulamadaki seri konsoldur; hız ayarı `baudRate` ile seçilir.',
      'Akış denetimi girişleri okunmaz; DTR ve RTS terminal açıkmış gibi alçaktadır.',
      ...(options.limits ?? []),
    ],
    check: '8N1 çerçeve zamanlaması ve iki yönlü bayt aktarımı',
    tests: options.tests ?? TESTS,
    build(p: PartBuilder) {
      if (options.feeds !== undefined && p.connected(options.feeds)) p.v('usb', options.feeds, 'gnd', 5, 0.25);
      options.build?.(p);
    },
    program(io) {
      const terminal = new Terminal();
      const baud = (): number => io.number('baudRate');
      const core = options.core === undefined ? null : io.sense(options.core);
      const running = (): boolean => (options.crystal === undefined || io.connected(options.crystal)) && (core === null || core() >= 3);
      const { activity } = options;
      const receiving = io.timer();
      const sending = io.timer();
      const uart = serveUart(io, {
        rx: 'rxd',
        tx: 'txd',
        baud,
        receive(byte) {
          if (!running()) return;
          terminal.write(byte);
          if (activity !== undefined) receiving.start(LED_PULSE);
        },
      });
      return {
        reset() {
          for (const pin of options.handshake) if (io.connected(pin)) io.set(pin, false);
        },
        step() {
          const typed = io.take('serialInput');
          if (typed.length > 0 && running()) {
            uart.send(typed);
            if (activity !== undefined) sending.start(Math.max(LED_PULSE, (10 * typed.length) / baud()));
          }
          if (activity === undefined) return;
          receiving.due();
          sending.due();
          io.set(activity.receiving, !receiving.active);
          io.set(activity.sending, !sending.active);
          io.set(activity.enable, sending.active);
          io.set(activity.awake, running());
        },
        describe: () => ({ ...terminal.describe(baud()), running: running() }),
      };
    },
  });
}

const ftdiBasic = usbSerial({
  id: 'ftdi-basic',
  name: 'FT232RL kartı',
  pins: 'gnd:g cts:i+ vcc=5v|3v3|vdd:p txd=txo|tx:o rxd=rxi|rx:i+ dtr:o',
  supply: [3, 5, 1e-3],
  feeds: 'vcc',
  handshake: ['dtr'],
});

/* ------------------------------------------------------------------ */
/* XBee                                                                  */
/* ------------------------------------------------------------------ */

const xbee = chip({
  id: 'xbee',
  aliases: ['xbee-s2c', 'zigbee-module'],
  tr: 'XBee radyo modülü (S2C)',
  en: 'XBee radio module (S2C)',
  category: 'module',
  pins:
    'vcc=vdd|3v3:p dout=tx:o din=rx:i+ dio12:a reset:i+ rssi=rssi_pwm0:o pwm1=pwm1_dio11:a reserved:n dtr=dtr_sleep_rq:i- gnd=g|n:g dio4:a ' +
    'cts=cts_dio7:o on_sleep:o vref:a assoc=assoc_dio5:o rts=rts_dio6:i- ad3=ad3_dio3:a ad2=ad2_dio2:a ad1=ad1_dio1:a ad0=ad0_dio0:a',
  supply: [2.1, 3.3, 33e-3],
  params: [baudParam(9600), numberParam('panId', '', 'Ağ kimliği (PAN ID); yalnızca aynı ağdaki modüller duyar.', { default: 0x3332, min: 0, max: 0xffff })],
  limits: [
    'Saydam (transparent) kip modellenir: aynı PAN kimliğindeki bütün modüller veriyi alır; menzil, çakışma ve API kipi yoktur.',
    'Uygulamadaki seri konsol, ağdaki uzak bir modül gibi davranır. Analog ve sayısal örnekleme uçları kullanılmaz.',
  ],
  check: 'İki modül arasında saydam aktarım, komut kipi yanıtları',
  tests: TESTS,
  program(io) {
    const terminal = new Terminal();
    const baud = (): number => io.number('baudRate');
    let pan = io.number('panId');
    let command = false;
    let plus = 0;
    let buffer: number[] = [];
    const packet = io.timer();
    const readLine = lineReader((line) => {
      const [, name = '', value = ''] = /^AT([A-Z]{2})\s*([0-9A-F]*)$/i.exec(line.trim()) ?? [];
      const asked = value === '';
      let reply = 'OK';
      if (name === 'CN') command = false;
      else if (name === 'ID' && !asked) pan = Number.parseInt(value, 16);
      else if (asked && name !== 'WR') {
        const known: Record<string, string> = { ID: pan.toString(16).toUpperCase(), VR: '4060', BD: '3', SH: '13A200', SL: '40A1B2C3', AI: '0', CH: 'E' };
        reply = known[name] ?? 'ERROR';
      }
      uart.send(`${reply}\r`);
    });
    const uart = serveUart(io, {
      rx: 'din',
      tx: 'dout',
      baud,
      receive(byte) {
        if (command) {
          readLine(byte);
          return;
        }
        plus = byte === 0x2b ? plus + 1 : 0;
        if (plus === 3) {
          command = true;
          plus = 0;
          buffer = [];
          uart.send('OK\r');
          return;
        }
        buffer.push(byte);
        // Paketleme: üç karakter süresi sessizlikte gönderilir (RO parametresi).
        packet.start(30 / baud());
      },
    });
    io.buses.air.push({
      componentId: io.componentId,
      channel: 'xbee',
      active: () => io.powered,
      receive(signal) {
        const message = signal as { pan: number; bytes: number[] };
        if (message.pan === pan) uart.send(message.bytes);
      },
    });
    return {
      reset() {
        command = false;
        plus = 0;
        buffer = [];
        io.set('cts', false);
        io.set('on_sleep', true);
        io.set('assoc', true);
        io.set('rssi', true);
      },
      step() {
        if (packet.due() && buffer.length > 0) {
          for (const byte of buffer) terminal.write(byte);
          io.buses.broadcast('xbee', io.componentId, { pan, bytes: buffer }, io.timePs);
          buffer = [];
        }
        const typed = io.take('serialInput');
        if (typed.length > 0) uart.send(typed);
      },
      describe: () => ({ ...terminal.describe(baud()), panId: pan, commandMode: command }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* SIM800L                                                               */
/* ------------------------------------------------------------------ */

const sim800l = chip({
  id: 'sim800l',
  tr: 'GSM/GPRS modülü (SIM800L)',
  en: 'GSM/GPRS module (SIM800L)',
  category: 'module',
  pins: 'net:a vcc:p rst:i+ rxd=rx:i+ txd=tx:o gnd=g|n:g ring:o dtr:i+ micp:a micn:a spkp:a spkn:a',
  supply: [3.4, 4, 20e-3],
  logic: { vil: 0.15, vih: 0.5, dropHigh: 1.2 },
  params: [
    baudParam(9600),
    live(numberParam('signalQuality', '', 'Sinyal gücü (CSQ, 0–31).', { default: 20, min: 0, max: 31 })),
    live(booleanParam('incomingCall', 'Gelen arama.', false)),
  ],
  limits: [
    'Şebeke yoktur: gönderilen SMS\'ler ve aramalar seri konsolda görünür; konsola yazılan metin +905550000000 numarasından gelen SMS sayılır.',
    'SMS, arama, sinyal, şebeke kaydı ve kimlik komutları desteklenir; GPRS/HTTP komutları ERROR döner. Hız otomatik algılanmaz (`baudRate`).',
    'Verici sırasındaki 2 A\'lik akım darbeleri modellenmez; gerçek devrede besleme buna göre seçilmelidir.',
  ],
  check: 'SIM800 AT komut kılavuzundaki yanıt biçimleri',
  tests: TESTS,
  program(io) {
    const terminal = new Terminal();
    const inbox: string[] = [];
    const ringing = io.timer();
    const baud = (): number => io.number('baudRate');
    let echo = true;
    let textTo: string | null = null;
    let text = '';
    let direct = false;
    let calling = false;
    let sent = 0;
    const say = (...lines: string[]): void => uart.send(lines.map((line) => NEWLINE + line + NEWLINE).join(''));
    const message = (index: number, tag: string): string => `${tag}"+905550000000","","25/01/01,12:00:00+12"${NEWLINE}${inbox[index]}`;
    const run = (line: string): void => {
      const upper = line.trim().toUpperCase();
      if (!upper.startsWith('AT')) return;
      const body = upper.slice(2);
      const identity: Record<string, string> = {
        I: 'SIM800 R14.18',
        '+GSN': '867856031234567',
        '+CPIN?': '+CPIN: READY',
        '+CREG?': '+CREG: 0,1',
        '+CGREG?': '+CGREG: 0,1',
        '+CGATT?': '+CGATT: 1',
        '+COPS?': '+COPS: 0,0,"NotReda GSM"',
        '+CBC': '+CBC: 0,80,4000',
        '+CMGF?': '+CMGF: 1',
        '+CCID': '8990011234567890123F',
      };
      if (body === '+CSQ') say(`+CSQ: ${Math.round(clamp(io.number('signalQuality'), 0, 31))},0`, 'OK');
      else if (identity[body] !== undefined) say(identity[body], 'OK');
      else if (body.startsWith('E')) {
        echo = body !== 'E0';
        say('OK');
      } else if (body.startsWith('+CMGS=')) {
        textTo = /"([^"]*)"/.exec(line)?.[1] ?? '';
        text = '';
        uart.send(`${NEWLINE}> `);
      } else if (body.startsWith('+CNMI=')) {
        direct = /=\d+,2/.test(body);
        say('OK');
      } else if (/^\+CMGR=\d+/.test(body)) {
        const index = Number(/\d+/.exec(body)?.[0]) - 1;
        if (inbox[index] === undefined) say('OK');
        else say(message(index, '+CMGR: "REC UNREAD",'), 'OK');
      } else if (body.startsWith('+CMGL')) say(...inbox.map((_, index) => message(index, `+CMGL: ${index + 1},"REC UNREAD",`)), 'OK');
      else if (body.startsWith('D')) {
        calling = true;
        terminal.write(`[Arama → ${line.trim().slice(3).replace(';', '')}]\n`);
        say('OK');
      } else if (body === 'A' || body === 'H' || body === '+CHUP') {
        if (body !== 'A' && calling) terminal.write('[Arama bitti]\n');
        calling = body === 'A';
        say('OK');
      } else if (body === '' || /^(\+CMGF=[01]|\+CMGD=.*|\+CMGDA=.*|\+CLIP=[01]|\+CSCS=.*|\+CFUN=1.*|&F|&W|\+IPR=\d+|Z)$/.test(body)) say('OK');
      else say('ERROR');
    };
    const readLine = lineReader(run);
    const uart = serveUart(io, {
      rx: 'rxd',
      tx: 'txd',
      baud,
      receive(byte) {
        if (textTo !== null) {
          if (byte === 26) {
            sent++;
            terminal.write(`[SMS → ${textTo}] ${text}\n`);
            say(`+CMGS: ${sent}`, 'OK');
            textTo = null;
          } else if (byte === 27) {
            textTo = null;
            say('OK');
          } else text += String.fromCharCode(byte);
          return;
        }
        if (echo) uart.send([byte]);
        readLine(byte);
      },
    });
    return {
      reset() {
        echo = true;
        textTo = null;
        direct = false;
        calling = false;
        ringing.stop();
        io.set('ring', true);
      },
      step() {
        const typed = io.take('serialInput').trim();
        if (typed.length > 0) {
          inbox.push(typed);
          if (direct) say(message(inbox.length - 1, '+CMT: '));
          else say(`+CMTI: "SM",${inbox.length}`);
        }
        const incoming = io.flag('incomingCall') && !calling;
        io.set('ring', !incoming);
        if (!incoming) ringing.stop();
        else if (ringing.due() || !ringing.active) {
          say('RING');
          ringing.start(3);
        }
      },
      describe: () => ({ ...terminal.describe(baud()), calling, messagesSent: sent, messagesReceived: inbox.length }),
      visual: () => ({ ledIntensity: 1 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* GPS                                                                   */
/* ------------------------------------------------------------------ */

function nmea(body: string): string {
  let sum = 0;
  for (const character of body) sum ^= character.charCodeAt(0);
  return `$${body}*${sum.toString(16).toUpperCase().padStart(2, '0')}\r\n`;
}

function coordinate(value: number, digits: number, positive: string, negative: string): string {
  const magnitude = Math.abs(value);
  const degrees = Math.floor(magnitude);
  const minutes = ((magnitude - degrees) * 60).toFixed(5).padStart(8, '0');
  return `${String(degrees).padStart(digits, '0')}${minutes},${value < 0 ? negative : positive}`;
}

const neo6m = chip({
  id: 'neo-6m',
  aliases: ['gps-module'],
  tr: 'GPS modülü (NEO-6M)',
  en: 'GPS module (NEO-6M)',
  category: 'module',
  pins: 'vcc=vdd|p:p rx=rxd:i+ tx=txd:o gnd=g|n:g',
  supply: [2.7, 5, 45e-3],
  logic: MODULE_3V3_LOGIC,
  params: [
    baudParam(9600),
    live(numberParam('latitude', '°', 'Enlem (kuzey artı).', { default: 41.00824, min: -90, max: 90 })),
    live(numberParam('longitude', '°', 'Boylam (doğu artı).', { default: 28.97836, min: -180, max: 180 })),
    live(numberParam('altitude', 'm', 'Deniz seviyesinden yükseklik.', { default: 39, min: -500, max: 20000 })),
    live(numberParam('speed', 'km/h', 'Yer hızı.', { default: 0, min: 0, max: 1000 })),
    live(numberParam('course', '°', 'Gidiş yönü.', { default: 0, min: 0, max: 360 })),
    live(numberParam('satellites', '', 'Görülen uydu sayısı; dörtten azsa konum bulunamaz.', { default: 8, min: 0, max: 12 })),
  ],
  limits: [
    'Her saniye RMC, VTG, GGA, GSA ve GLL cümleleri gönderilir; UBX komutları ve ayar kaydı yoktur, soğuk başlatma süresi beklenmez.',
    'Saat, simülasyonun başında 1 Ocak 2025 12:00:00 UTC\'dir.',
  ],
  check: 'NMEA 0183 cümle biçimi ve sağlaması',
  tests: TESTS,
  program(io) {
    const second = io.timer();
    const uart = serveUart(io, { rx: 'rx', tx: 'tx', baud: () => io.number('baudRate'), receive: () => undefined });
    let sentences = 0;
    const report = (): void => {
      const clock = new Date(Date.UTC(2025, 0, 1, 12) + Math.round(io.now) * 1000);
      const two = (value: number): string => String(value).padStart(2, '0');
      const time = `${two(clock.getUTCHours())}${two(clock.getUTCMinutes())}${two(clock.getUTCSeconds())}.00`;
      const date = `${two(clock.getUTCDate())}${two(clock.getUTCMonth() + 1)}${two(clock.getUTCFullYear() % 100)}`;
      const satellites = Math.round(io.number('satellites'));
      const fix = satellites >= 4;
      const position = fix
        ? `${coordinate(io.number('latitude'), 2, 'N', 'S')},${coordinate(io.number('longitude'), 3, 'E', 'W')}`
        : ',,,';
      const knots = fix ? (io.number('speed') / 1.852).toFixed(3) : '';
      const course = fix ? io.number('course').toFixed(2) : '';
      const used = Array.from({ length: 12 }, (_, index) => (fix && index < satellites ? two(index + 2) : '')).join(',');
      const lines = [
        `GPRMC,${time},${fix ? 'A' : 'V'},${position},${knots},${course},${date},,,${fix ? 'A' : 'N'}`,
        `GPVTG,${course},T,,M,${knots},N,${fix ? io.number('speed').toFixed(3) : ''},K,${fix ? 'A' : 'N'}`,
        `GPGGA,${time},${position},${fix ? 1 : 0},${two(satellites)},${fix ? '1.01' : '99.99'},${fix ? io.number('altitude').toFixed(1) : ''},M,${fix ? '37.0' : ''},M,,`,
        `GPGSA,A,${fix ? 3 : 1},${used},${fix ? '1.85,1.01,1.55' : '99.99,99.99,99.99'}`,
        `GPGLL,${position},${time},${fix ? 'A' : 'V'},${fix ? 'A' : 'N'}`,
      ];
      sentences += lines.length;
      uart.send(lines.map(nmea).join(''));
    };
    return {
      reset() {
        second.start(0.1);
      },
      step() {
        if (!second.due()) return;
        if (uart.idle) report();
        second.again(1);
      },
      describe: () => ({ sentences, fix: io.number('satellites') >= 4, latitude: io.number('latitude'), longitude: io.number('longitude') }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* DFPlayer Mini                                                         */
/* ------------------------------------------------------------------ */

/** Çalınan parçanın yerini tutan ton. */
interface Tone {
  playing: boolean;
  frequency: number;
  /** 0–1. */
  level: number;
}

const dfplayer = chip<Tone>({
  id: 'dfplayer-mini',
  aliases: ['mp3-player'],
  tr: 'MP3 çalar modülü (DFPlayer Mini)',
  en: 'MP3 player module (DFPlayer Mini)',
  category: 'module',
  pins: 'vcc=vdd:p rx:i+ tx:o dac_r:a dac_l:a spk1:a gnd:g spk2:a busy:o usbn:a usbp:a adkey2:a adkey1:a io2:i+ io1:i+',
  supply: [3.2, 4.2, 15e-3],
  logic: { vil: 0.2, vih: 0.5, dropHigh: 0.9 },
  params: [
    numberParam('trackCount', '', 'Karttaki parça sayısı.', { default: 5, min: 0, max: 2999 }),
    numberParam('trackDuration', 's', 'Her parçanın süresi.', { default: 10, min: 0.1 }),
  ],
  limits: [
    'SD kart ve MP3 içeriği yoktur: çalan parça hoparlörde numarasına bağlı bir sinüs tonudur (1. parça 440 Hz, her parça bir tam ses yukarı).',
    'Yaygın komutlar (çal, durdur, sonraki, klasör, ses, tekrar, sorgular) desteklenir; ADKEY uçları ve USB okunmaz.',
  ],
  check: 'Veri sayfasındaki 10 baytlık çerçeve, sağlama, BUSY ucu ve yanıtlar',
  tests: TESTS,
  build(p) {
    const tone: Tone = { playing: false, frequency: 440, level: 0 };
    p.f('audio', 'dfplayer-audio', ['vcc', 'gnd', 'spk1', 'spk2', 'dac_r', 'dac_l'], (...pins) => {
      const [vcc, gnd, spk1, spk2, right, left] = pins as [number, number, number, number, number, number];
      return {
        currents(f) {
          const wave = tone.playing ? Math.sin(2 * Math.PI * tone.frequency * f.time) * tone.level : 0;
          const half = f.v(vcc, gnd) / 2;
          const swing = Math.min(half * 0.9, 1.8) * wave;
          f.source(spk1, gnd, half + swing, 0.4);
          f.source(spk2, gnd, half - swing, 0.4);
          f.source(right, gnd, half + 0.5 * wave, 1e3);
          f.source(left, gnd, half + 0.5 * wave, 1e3);
        },
        maxTimeStep: () => (tone.playing && tone.level > 0 ? 1 / tone.frequency / 24 : Number.POSITIVE_INFINITY),
      };
    });
    return tone;
  },
  program(io, tone) {
    const finish = io.timer();
    const uart = serveUart(io, { rx: 'rx', tx: 'tx', baud: () => 9600, receive });
    let frame: number[] = [];
    let track = 0;
    let volume = 30;
    let repeat = false;
    let state: 'stopped' | 'playing' | 'paused' = 'stopped';
    const count = (): number => Math.round(io.number('trackCount'));
    const reply = (command: number, value: number): void => {
      const bytes = [0xff, 6, command, 0, (value >> 8) & 0xff, value & 0xff];
      const sum = -bytes.reduce((total, byte) => total + byte, 0) & 0xffff;
      uart.send([0x7e, ...bytes, sum >> 8, sum & 0xff, 0xef]);
    };
    const play = (number: number): void => {
      if (number < 1 || number > count()) {
        reply(0x40, 6);
        return;
      }
      track = number;
      state = 'playing';
      finish.start(io.number('trackDuration'));
    };
    const step = (by: number): void => play(((track - 1 + by + count()) % Math.max(1, count())) + 1);
    const stop = (to: 'stopped' | 'paused'): void => {
      state = to;
      finish.stop();
    };
    const execute = (command: number, value: number): void => {
      switch (command) {
        case 0x01: step(1); break;
        case 0x02: step(-1); break;
        case 0x03: case 0x12: repeat = false; play(value); break;
        case 0x04: volume = Math.min(30, volume + 1); break;
        case 0x05: volume = Math.max(0, volume - 1); break;
        case 0x06: volume = clamp(value, 0, 30); break;
        case 0x08: repeat = true; play(value); break;
        case 0x0c: stop('stopped'); volume = 30; reply(0x3f, 2); break;
        case 0x0d: if (state !== 'playing') play(Math.max(1, track)); break;
        case 0x0e: if (state === 'playing') stop('paused'); break;
        case 0x0f: repeat = false; play(value & 0xff); break;
        case 0x11: repeat = value !== 0; if (repeat) play(1); break;
        case 0x16: stop('stopped'); break;
        case 0x19: repeat = value === 0; break;
        case 0x3f: reply(0x3f, 2); break;
        case 0x42: reply(0x42, 0x0200 | (state === 'playing' ? 1 : state === 'paused' ? 2 : 0)); break;
        case 0x43: reply(0x43, volume); break;
        case 0x47: case 0x48: case 0x4e: reply(command, count()); break;
        case 0x4b: case 0x4c: case 0x4d: reply(command, track); break;
        default: break;
      }
    };
    function receive(byte: number): void {
      if (frame.length === 0 && byte !== 0x7e) return;
      frame.push(byte);
      // Sağlama baytları gönderilmeyen kısa çerçeve de geçerlidir.
      if (byte !== 0xef || (frame.length !== 10 && frame.length !== 8)) {
        if (frame.length >= 10) frame = [];
        return;
      }
      const [, , , command = 0, feedback = 0, high = 0, low = 0] = frame;
      const whole = frame.slice(1, 7).reduce((total, value) => total + value, 0);
      const sum = ((frame[7] ?? 0) << 8) | (frame[8] ?? 0);
      const valid = frame.length === 8 || ((whole + sum) & 0xffff) === 0;
      frame = [];
      if (!valid) {
        reply(0x40, 4);
        return;
      }
      if (feedback === 1) reply(0x41, 0);
      execute(command, (high << 8) | low);
    }
    return {
      reset() {
        frame = [];
        stop('stopped');
        volume = 30;
        io.set('busy', true);
      },
      step() {
        if (finish.due()) {
          reply(0x3d, track);
          if (repeat) play(track);
          else stop('stopped');
        }
        tone.playing = state === 'playing';
        tone.level = volume / 30;
        tone.frequency = Math.min(4000, 440 * 2 ** ((track - 1) / 6));
        io.set('busy', state !== 'playing');
      },
      describe: () => ({ state, track, volume, playing: state === 'playing' }),
      visual: () => ({ ledIntensity: state === 'playing' ? 1 : 0, buzzerActive: state === 'playing', buzzerFrequency: tone.frequency }),
    };
  },
});

export const SERIAL_MODULE_MODELS: ComponentSimulationModel[] = [hc05, hc06, ftdiBasic, xbee, sim800l, neo6m, dfplayer];

