/**
 * Yamuk tümlevin sayısal çınlaması.
 *
 * Bir bobinin akımı (ya da bir sığanın gerilimi) dışarıdan sabitlendiğinde yamuk kuralı, elemanın
 * tümlenen büyüklüğünü (bobinde gerilim, sığada akım) her adımda gerçek değerin bir üstüne bir altına
 * atar: v₁, −v₁, v₁ … Fiziksel karşılığı olmayan bu salınım kendiliğinden sönmez ve adımı en küçük
 * boya indirir. Art arda gelen eşit genlikli işaret değişimleri burada tanınır; eleman bunun üzerine
 * süreksizlik bildirir ve çözücü tek adımlık geri Euler tümleviyle salınımı söndürür.
 */

const FIRST_LIMIT = 4;
const LARGEST_LIMIT = 256;

export class RingingGuard {
  private readonly floor: number;
  private last = Number.NaN;
  private change = 0;
  private flips = 0;
  private limit = FIRST_LIMIT;

  /** `floor`: bu genliğin altındaki değişimler çınlama sayılmaz. */
  constructor(floor: number) {
    this.floor = floor;
  }

  /** Kabul edilen adımdaki değeri işler; çınlama tanınınca true döner. */
  observe(value: number): boolean {
    const change = value - this.last;
    const flipped =
      change * this.change < 0 && Math.abs(change) > this.floor && Math.abs(change + this.change) < 0.1 * Math.abs(change - this.change);
    this.last = value;
    this.change = Number.isFinite(change) ? change : 0;
    if (!flipped) {
      this.flips = 0;
      this.limit = Math.max(FIRST_LIMIT, this.limit - 1);
      return false;
    }
    this.flips += 1;
    if (this.flips < this.limit) return false;
    this.flips = 0;
    // Çınlamayı sürekli yeniden uyaran bir devrede her birkaç adımda bir baştan başlanmaz.
    this.limit = Math.min(LARGEST_LIMIT, this.limit * 2);
    return true;
  }

  reset(): void {
    this.last = Number.NaN;
    this.change = 0;
    this.flips = 0;
    this.limit = FIRST_LIMIT;
  }
}
