/**
 * Bileşen ekranlarının sonuçlara taşınması: piksel verisini base64 metne çevirir ve değişince sürüm
 * numarasını artırır. Arayüz, sürümü değişmeyen ekranı yeniden boyamaz.
 */

import type { ScreenImage } from '../../shared/types.ts';

const CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let start = 0; start < bytes.length; start += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(text);
}

export type ScreenLook = Pick<ScreenImage, 'color' | 'background' | 'brightness'>;

export class Screen {
  private readonly width: number;
  private readonly height: number;
  private readonly format: ScreenImage['format'];
  private data = '';
  private revision = 0;

  constructor(width: number, height: number, format: ScreenImage['format']) {
    this.width = width;
    this.height = height;
    this.format = format;
  }

  /** `changed` false ise son görüntü yeniden kullanılır (piksel verisi hiç üretilmez). */
  image(changed: boolean, pixels: () => Uint8Array, look: ScreenLook = {}): ScreenImage {
    if (changed || this.revision === 0) {
      const data = toBase64(pixels());
      if (data !== this.data) {
        this.data = data;
        this.revision += 1;
      }
    }
    return { width: this.width, height: this.height, format: this.format, data: this.data, revision: this.revision, ...look };
  }
}
