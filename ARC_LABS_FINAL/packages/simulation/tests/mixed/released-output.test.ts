/** Bırakılmış (yüksek empedans) bir çıkışın yeniden sürülmesi. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { dc, r, uno } from '../helpers/parts.ts';
import { crossings } from '../helpers/waves.ts';

describe('bırakılan çıkış', () => {
  it('önce 0 sürüp bırakan uç 1 sürmeye geçerken hattı alçağa çekmez', () => {
    const sketch = `
void setup() {
  pinMode(2, OUTPUT);
  digitalWrite(2, LOW);
  delayMicroseconds(50);
  pinMode(2, INPUT_PULLUP);
  delayMicroseconds(50);
  pinMode(2, OUTPUT);
}
void loop() {}`;
    const run = bench({ V1: dc('vcc', 5), R1: r('vcc', 'line', 10e3), U1: uno(sketch, { D2: 'line' }, {}) }).tran(400e-6);
    // Yalnız iki geçiş: sketch hattı alçağa çeker, sonra bırakır. Çıkışa dönüş yeni bir darbe üretmez.
    expect(crossings(run, 'line', 2.5)).toHaveLength(2);
    expect(run.at('v(line)', 390e-6)).toBeGreaterThan(4.9);
  });
});
