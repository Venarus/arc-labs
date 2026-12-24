/** The serial plotter: numbers the program prints, as curves over the simulated time. */
import { useMemo } from 'react';
import { useTexts } from '../../../renderer/tools/texts';
import type { SerialLine } from '../serialLog';
import { serialTracks } from '../serialPlot';
import { Plot, seriesColor } from './Plot';

const TEXT = {
  empty: [
    'Çizilecek sayı yok. Program sayı yazınca eğri başlar: Serial.println(deger); ya da adlı: Serial.print("isik:"); Serial.println(deger);',
    'There are no numbers to draw. A curve begins when the program prints one: Serial.println(value); or with a name: Serial.print("light:"); Serial.println(value);',
  ],
  latest: ['Son değer', 'Latest value'],
} as const;

export function SerialPlot({ lines, locale }: { lines: readonly SerialLine[]; locale: 'tr' | 'en' }) {
  const say = useTexts(TEXT);
  const tracks = useMemo(() => serialTracks(lines), [lines]);
  const number = (value: number): string => value.toLocaleString(locale === 'en' ? 'en-US' : 'tr-TR', { maximumSignificantDigits: 5 });
  if (tracks.length === 0) return <p className="nl-sim-note nl-serialplot__empty">{say('empty')}</p>;
  return (
    <div className="nl-serialplot" data-testid="sim-serial-plot" data-tracks={tracks.length} data-points={tracks[0]?.x.length ?? 0}>
      <ul className="nl-trend__legend">
        {tracks.map((track, index) => (
          <li key={track.name} title={say('latest')}>
            <i style={{ background: seriesColor(index) }} />
            {track.name.startsWith('#') ? track.name.slice(1) : track.name}
            <b>{number(track.y[track.y.length - 1] ?? 0)}</b>
          </li>
        ))}
      </ul>
      <Plot
        series={tracks.map((track, index) => ({ id: track.name, label: track.name, color: seriesColor(index), x: track.x, y: track.y }))}
        formatX={(value) => `${number(value)} s`}
        formatY={number}
        testId="sim-serial-plot-screen"
      />
    </div>
  );
}
