/**
 * Intel HEX aygıt yazılımı yükleyici ve üretici.
 *
 * İçe aktarılan aygıt yazılımı hiçbir zaman işletim sistemi kodu olarak
 * çalıştırılmaz: yalnızca emüle edilen işlemcinin program belleğine yazılan
 * veridir. Her kayıt sağlama toplamıyla doğrulanır; adres aralığı ve toplam
 * boyut sınırlıdır.
 */

export class FirmwareError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(line > 0 ? `satır ${line}: ${message}` : message);
    this.name = 'FirmwareError';
    this.line = line;
  }
}

export interface FirmwareImage {
  /** Program belleği içeriği (adres 0'dan başlar; yazılmayan baytlar 0xFF). */
  bytes: Uint8Array;
  /** Yazılan en yüksek adres + 1. */
  size: number;
  /** Veri kaydı sayısı. */
  records: number;
}

export interface FirmwareLimits {
  /** Hedef program belleği boyutu (bayt). */
  flashBytes: number;
  /** En büyük HEX metni boyutu (bayt). */
  maxTextBytes?: number;
}

function hexByte(text: string, offset: number, line: number): number {
  const value = Number.parseInt(text.slice(offset, offset + 2), 16);
  if (!/^[0-9a-fA-F]{2}$/.test(text.slice(offset, offset + 2)) || Number.isNaN(value)) {
    throw new FirmwareError(line, 'geçersiz onaltılık bayt.');
  }
  return value;
}

/** Intel HEX metnini program belleği görüntüsüne çevirir. */
export function parseIntelHex(text: string, limits: FirmwareLimits): FirmwareImage {
  if (typeof text !== 'string') throw new FirmwareError(0, 'aygıt yazılımı Intel HEX metni olmalı.');
  const maxText = limits.maxTextBytes ?? limits.flashBytes * 3 + 4096;
  if (text.length > maxText) throw new FirmwareError(0, `aygıt yazılımı metni çok büyük (${text.length} > ${maxText} bayt).`);
  const bytes = new Uint8Array(limits.flashBytes).fill(0xff);
  let base = 0;
  let size = 0;
  let records = 0;
  let ended = false;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = (lines[index] as string).trim();
    const number = index + 1;
    if (line.length === 0) continue;
    if (ended) throw new FirmwareError(number, 'dosya sonu kaydından sonra veri var.');
    if (!line.startsWith(':')) throw new FirmwareError(number, 'kayıt ":" ile başlamalı.');
    if (line.length < 11 || line.length % 2 === 0) throw new FirmwareError(number, 'kayıt uzunluğu geçersiz.');
    const count = hexByte(line, 1, number);
    if (line.length !== 11 + count * 2) throw new FirmwareError(number, 'kayıt uzunluğu bayt sayısıyla uyuşmuyor.');
    const address = (hexByte(line, 3, number) << 8) | hexByte(line, 5, number);
    const type = hexByte(line, 7, number);
    let sum = count + (address >> 8) + (address & 0xff) + type;
    const data: number[] = [];
    for (let k = 0; k < count; k++) {
      const value = hexByte(line, 9 + k * 2, number);
      data.push(value);
      sum += value;
    }
    const checksum = hexByte(line, 9 + count * 2, number);
    if (((sum + checksum) & 0xff) !== 0) throw new FirmwareError(number, 'sağlama toplamı hatalı.');
    switch (type) {
      case 0x00: {
        const start = base + address;
        if (start + count > limits.flashBytes) {
          throw new FirmwareError(number, `adres program belleği sınırını aşıyor (0x${(start + count).toString(16)} > 0x${limits.flashBytes.toString(16)}).`);
        }
        bytes.set(data, start);
        size = Math.max(size, start + count);
        records++;
        break;
      }
      case 0x01:
        ended = true;
        break;
      case 0x02:
        if (count !== 2) throw new FirmwareError(number, 'genişletilmiş kesim adresi kaydı 2 bayt olmalı.');
        base = (((data[0] as number) << 8) | (data[1] as number)) << 4;
        break;
      case 0x04:
        if (count !== 2) throw new FirmwareError(number, 'genişletilmiş doğrusal adres kaydı 2 bayt olmalı.');
        base = (((data[0] as number) << 8) | (data[1] as number)) * 65536;
        break;
      case 0x03:
      case 0x05:
        break; // başlangıç adresi kayıtları AVR için anlamsızdır
      default:
        throw new FirmwareError(number, `desteklenmeyen kayıt türü 0x${type.toString(16)}.`);
    }
  }
  if (!ended) throw new FirmwareError(0, 'dosya sonu kaydı (:00000001FF) eksik.');
  if (records === 0) throw new FirmwareError(0, 'aygıt yazılımı veri içermiyor.');
  return { bytes, size, records };
}

/** Bayt dizisini Intel HEX metnine çevirir (kayıt başına 16 bayt). */
export function toIntelHex(bytes: Uint8Array, bytesPerRecord = 16): string {
  const lines: string[] = [];
  const two = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');
  for (let address = 0; address < bytes.length; address += bytesPerRecord) {
    const chunk = bytes.subarray(address, Math.min(bytes.length, address + bytesPerRecord));
    let sum = chunk.length + (address >> 8) + (address & 0xff);
    let line = `:${two(chunk.length)}${two((address >> 8) & 0xff)}${two(address & 0xff)}00`;
    for (const value of chunk) {
      line += two(value);
      sum += value;
    }
    lines.push(line + two((0x100 - (sum & 0xff)) & 0xff));
  }
  lines.push(':00000001FF');
  return `${lines.join('\n')}\n`;
}
