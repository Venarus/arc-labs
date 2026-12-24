/**
 * Numbers a program writes to its serial line, as curves - the rules are those of the Arduino Serial Plotter:
 * one line is one point in time, the values stand apart by commas, tabs or blanks, and "sicaklik:21.5" names one.
 */
import type { SerialLine } from './serialLog';

export interface PlotTrack {
  name: string;
  x: number[];
  y: number[];
}

/** Curves shown at once; further columns of a line are left out. */
export const TRACK_LIMIT = 8;

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** The values of one line; null when the line is text and no measurement. */
export function valuesOfLine(text: string): { name: string | null; value: number }[] | null {
  const parts = text.trim().replace(/:\s+/g, ':').replace(/\s*=\s*/g, ':').split(/[\s,;]+/).filter((part) => part !== '');
  if (parts.length === 0) return null;
  const values: { name: string | null; value: number }[] = [];
  for (const part of parts) {
    const colon = part.lastIndexOf(':');
    const name = colon > 0 ? part.slice(0, colon) : null;
    // "24.5C", "%43": the unit stays away.
    const digits = part.slice(colon + 1).replace(/^%/, '').replace(/(?<=\d)(?:%|°?[CF]|cm|mm|ms|us|mA|mV|V|A|Hz|lx|hPa)$/i, '');
    if (NUMBER.test(digits)) values.push({ name, value: Number(digits) });
    else if (name !== null) return null;
  }
  // A sentence with a number in it is not a measurement; a line of numbers or of named values is.
  const named = values.filter((entry) => entry.name !== null).length;
  if (values.length === 0) return null;
  return named > 0 || values.length === parts.length ? values : null;
}

/** The curves in the lines a board sent, the newest `limit` points. */
export function serialTracks(lines: readonly SerialLine[], limit = 600): PlotTrack[] {
  const tracks = new Map<string, PlotTrack>();
  for (const line of lines.slice(-limit * 2)) {
    if (line.kind !== 'rx') continue;
    const values = valuesOfLine(line.text);
    if (!values) continue;
    values.slice(0, TRACK_LIMIT).forEach(({ name, value }, index) => {
      const key = name ?? `#${index + 1}`;
      let track = tracks.get(key);
      if (!track) {
        if (tracks.size >= TRACK_LIMIT) return;
        track = { name: key, x: [], y: [] };
        tracks.set(key, track);
      }
      track.x.push(line.time);
      track.y.push(value);
    });
  }
  return [...tracks.values()].map((track) => ({ ...track, x: track.x.slice(-limit), y: track.y.slice(-limit) }));
}
