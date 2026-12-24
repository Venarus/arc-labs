/** Reads what the recorded lines of the logic analyzer say: I²C, SPI and UART messages in plain words. */
import { useMemo, useState } from 'react';
import { decodeI2c, decodeSpi, decodeUart, guessBaud, type LineTrace, type ProtocolFrame, type ProtocolTransfer } from '@notreda/simulation';
import { useTexts as useWords, type Say } from '../../../renderer/tools/texts';
import { Select } from '../../../renderer/ui/controls';
import { Field } from './fields';
import type { LogicLane } from './Plot';

const TEXT = {
  title: ['Protokol çözücü', 'Protocol decoder'],
  none: ['Kapalı', 'Off'],
  line: ['Hat', 'Line'],
  clock: ['Saat', 'Clock'],
  select: ['Seçme (CS)', 'Select (CS)'],
  absent: ['Yok', 'None'],
  baud: ['Hız', 'Rate'],
  automatic: ['Otomatik ({baud})', 'Automatic ({baud})'],
  write: ['yaz', 'write'],
  read: ['oku', 'read'],
  noDevice: ['yanıt veren parça yok', 'no part answered'],
  refused: ['onaylanmadı', 'not acknowledged'],
  again: ['yeniden', 'again'],
  broken: ['bozuk', 'broken'],
  empty: ['Bu hatlarda çözülebilen ileti yok. Hatların doğru seçildiğini denetleyin.', 'These lines carry no message that can be read. Check which line is which.'],
  few: ['Çözmek için en az {count} kanal ekleyin.', 'Add at least {count} channels to decode.'],
  more: ['İlk {count} ileti gösteriliyor.', 'The first {count} messages are shown.'],
  message: ['İleti', 'Message'],
  time: ['Zaman', 'Time'],
} as const;

type Protocol = 'none' | 'i2c' | 'uart' | 'spi';
const ROLES: Readonly<Record<Protocol, readonly string[]>> = { none: [], i2c: ['SDA', 'SCL'], uart: ['TX'], spi: ['SCK', 'MOSI', 'MISO', 'CS'] };
const NEEDED: Readonly<Record<Protocol, number>> = { none: 0, i2c: 2, uart: 1, spi: 2 };
const SHOWN = 200;
const BAUDS = [1200, 2400, 4800, 9600, 19200, 31250, 38400, 57600, 115200, 230400];

/** Parts that are usually found at an address. */
const USUAL: Readonly<Record<number, string>> = {
  0x20: 'PCF8574 / MCP23017', 0x23: 'BH1750', 0x27: 'LCD (PCF8574)', 0x38: 'AHT20', 0x3c: 'OLED', 0x3d: 'OLED', 0x3f: 'LCD (PCF8574A)', 0x40: 'INA219 / PCA9685', 0x44: 'SHT31',
  0x48: 'ADS1115 / LM75', 0x50: 'EEPROM', 0x57: 'EEPROM', 0x5a: 'MLX90614', 0x68: 'DS3231 / MPU6050', 0x76: 'BME280 / BMP280', 0x77: 'BME280 / BMP180',
};

const hex = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');
const printable = (value: number): string => (value >= 32 && value < 127 ? String.fromCharCode(value) : '·');

/** A first guess which channel is which: by the name of the pin, then by how it moves. */
export function guessRoles(protocol: Protocol, lanes: readonly LogicLane[]): Record<string, string> {
  const roles: Record<string, string> = {};
  const free = new Set(lanes.map((lane) => lane.id));
  const names: Readonly<Record<string, RegExp>> = { SDA: /sda|a4\b|d2\b(?=.*mega)/i, SCL: /scl|a5\b/i, TX: /tx|d1\b/i, SCK: /sck|clk|d13\b/i, MOSI: /mosi|din|\bdi\b|sdi|d11\b/i, MISO: /miso|dout|\bdo\b|sdo|d12\b/i, CS: /\bcs\b|\bss\b|sel|d10\b/i };
  const take = (role: string, lane: LogicLane | undefined): void => {
    if (!lane || roles[role] !== undefined) return;
    roles[role] = lane.id;
    free.delete(lane.id);
  };
  for (const role of ROLES[protocol]) take(role, lanes.find((lane) => free.has(lane.id) && names[role]?.test(lane.label)));
  // The clock moves most often.
  const busiest = [...lanes].sort((a, b) => b.times.length - a.times.length);
  if (protocol === 'i2c') take('SCL', busiest.find((lane) => free.has(lane.id)));
  if (protocol === 'spi') take('SCK', busiest.find((lane) => free.has(lane.id)));
  for (const role of ROLES[protocol].slice(0, NEEDED[protocol])) take(role, lanes.find((lane) => free.has(lane.id)));
  return roles;
}

function describeI2c(frames: readonly ProtocolFrame[], say: Say<typeof TEXT>): { title: string; bytes: string; note: string; fault: boolean } {
  const parts: string[] = [];
  let title = '';
  let fault = false;
  let note = '';
  for (const frame of frames) {
    if (frame.kind === 'address') {
      const usual = USUAL[frame.value ?? -1];
      const head = `0x${hex(frame.value ?? 0)} ${say(frame.read ? 'read' : 'write')}`;
      if (title === '') title = usual ? `${head} · ${usual}` : head;
      else parts.push(`| ${say('again')} ${say(frame.read ? 'read' : 'write')}:`);
      if (!frame.acknowledged) {
        fault = true;
        note = say('noDevice');
      }
    } else if (frame.kind === 'data') {
      parts.push(hex(frame.value ?? 0));
    }
  }
  const written = frames.filter((frame) => frame.kind === 'data');
  const reading = frames.some((frame) => frame.kind === 'address' && frame.read);
  // The last byte of a read is never acknowledged: the master ends it that way.
  if (!fault && !reading && written.some((frame) => !frame.acknowledged)) {
    fault = true;
    note = say('refused');
  }
  return { title, bytes: parts.join(' '), note, fault };
}

export function ProtocolPanel({ lanes, formatTime }: { lanes: readonly LogicLane[]; formatTime(value: number): string }) {
  const say = useWords(TEXT);
  const [protocol, setProtocol] = useState<Protocol>('none');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [baud, setBaud] = useState(0);
  const roles = useMemo(() => ({ ...guessRoles(protocol, lanes), ...Object.fromEntries(Object.entries(chosen).filter(([role, id]) => ROLES[protocol].includes(role) && (id === '' || lanes.some((lane) => lane.id === id)))) }), [protocol, lanes, chosen]);
  const laneOf = (role: string): LineTrace | undefined => lanes.find((lane) => lane.id === roles[role]);
  const guessed = useMemo(() => {
    const line = protocol === 'uart' ? laneOf('TX') : undefined;
    return line ? guessBaud(line) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- laneOf reads lanes and roles
  }, [protocol, lanes, roles]);
  const transfers = useMemo<ProtocolTransfer[]>(() => {
    if (lanes.length < NEEDED[protocol]) return [];
    if (protocol === 'i2c') {
      const [sda, scl] = [laneOf('SDA'), laneOf('SCL')];
      return sda && scl ? decodeI2c(sda, scl) : [];
    }
    if (protocol === 'uart') {
      const line = laneOf('TX');
      return line ? decodeUart(line, { baud: baud || guessed || 9600 }) : [];
    }
    if (protocol === 'spi') {
      const sck = laneOf('SCK');
      return sck ? decodeSpi({ sck, mosi: laneOf('MOSI'), miso: laneOf('MISO'), cs: laneOf('CS') }) : [];
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- laneOf reads lanes and roles
  }, [protocol, lanes, roles, baud, guessed]);

  const rows = transfers.slice(0, SHOWN).map((transfer) => {
    if (protocol === 'i2c') return { transfer, ...describeI2c(transfer.frames, say) };
    const fault = transfer.frames.some((frame) => frame.broken);
    const out = transfer.frames.map((frame) => hex(frame.value ?? 0)).join(' ');
    const back = transfer.frames.some((frame) => frame.reply !== undefined) ? ` ← ${transfer.frames.map((frame) => hex(frame.reply ?? 0)).join(' ')}` : '';
    const text = transfer.frames.map((frame) => printable(frame.value ?? 0)).join('');
    return { transfer, title: protocol === 'uart' ? `“${text}”` : `${transfer.frames.length} B`, bytes: `${out}${back}`, note: fault ? say('broken') : '', fault };
  });

  return (
    <section className="nl-protocol" data-testid="sim-la-protocol" data-protocol={protocol} data-messages={transfers.length}>
      <div className="nl-protocol__bar">
        <Field label={say('title')}>
          <Select<Protocol>
            value={protocol}
            ariaLabel={say('title')}
            testId="sim-la-protocol-kind"
            options={[
              { value: 'none', label: say('none') },
              { value: 'i2c', label: 'I²C' },
              { value: 'uart', label: 'UART' },
              { value: 'spi', label: 'SPI' },
            ]}
            onChange={(next) => {
              setProtocol(next);
              setChosen({});
            }}
          />
        </Field>
        {ROLES[protocol].map((role, index) => (
          <Field key={role} label={role}>
            <Select
              value={roles[role] ?? ''}
              ariaLabel={role}
              testId={`sim-la-role-${role}`}
              options={[...(index < NEEDED[protocol] ? [] : [{ value: '', label: say('absent') }]), ...lanes.map((lane) => ({ value: lane.id, label: lane.label }))]}
              onChange={(id) => setChosen({ ...chosen, [role]: id })}
            />
          </Field>
        ))}
        {protocol === 'uart' && (
          <Field label={say('baud')}>
            <Select value={String(baud)} ariaLabel={say('baud')} testId="sim-la-baud" options={[{ value: '0', label: say('automatic', { baud: guessed ?? '?' }) }, ...BAUDS.map((rate) => ({ value: String(rate), label: String(rate) }))]} onChange={(value) => setBaud(Number(value))} />
          </Field>
        )}
      </div>
      {protocol !== 'none' && lanes.length < NEEDED[protocol] && <p className="nl-sim-note">{say('few', { count: NEEDED[protocol] })}</p>}
      {protocol !== 'none' && lanes.length >= NEEDED[protocol] && rows.length === 0 && <p className="nl-sim-note">{say('empty')}</p>}
      {rows.length > 0 && (
        <table className="nl-table nl-sim-table" data-testid="sim-la-messages">
          <thead>
            <tr>
              <th>{say('time')}</th>
              <th>{say('message')}</th>
              <th aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} data-fault={row.fault || undefined}>
                <td className="nl-table__mono">{formatTime(row.transfer.from)}</td>
                <td>
                  {row.title}
                  {row.note && <em> — {row.note}</em>}
                </td>
                <td className="nl-table__mono">{row.bytes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {transfers.length > SHOWN && <p className="nl-sim-note">{say('more', { count: SHOWN })}</p>}
    </section>
  );
}
