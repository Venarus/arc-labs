/** Which parts of a circuit are heard, and at which frequency. */
import type { Id } from '@notreda/shared';

/** More voices than this are noise. */
const MOST_VOICES = 6;

/** What should be heard for the state of the parts. */
export function soundsOf(visuals: Readonly<Record<Id, { buzzerActive?: boolean; buzzerFrequency?: number }>>): Record<Id, number> {
  const playing: Record<Id, number> = {};
  for (const [id, visual] of Object.entries(visuals)) {
    const frequency = visual.buzzerFrequency;
    if (visual.buzzerActive !== true || typeof frequency !== 'number' || !(frequency >= 20 && frequency <= 20_000)) continue;
    if (Object.keys(playing).length >= MOST_VOICES) break;
    playing[id] = frequency;
  }
  return playing;
}
