/**
 * What the parts of a running circuit show: pixels of an OLED or TFT, the lamps of an LED strip or
 * matrix, the digits of a seven-segment display, the screen of a measuring instrument.
 *
 * `partPictures` collects the pictures of a project from what the simulation reported. It is plain data
 * and makes nothing up: a part that lights nothing has no picture. `partActivities` does the same for
 * parts without a screen: LEDs, motors, relays, buzzers. `painter.ts` draws a picture on a canvas; the
 * panel and the small screens over the 3D view (`Screens.tsx`) show it.
 */
import { readLibraryExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, LocalizedText, ParameterValue, Project } from '@notreda/shared';
import type { ComponentVisualState, ScreenImage } from '@notreda/simulation';
import { displayContent, displayResolution, type DisplayContent, type Quantities } from '../displays';

/** One seven-segment digit: how brightly each segment (a…g, dp) shines, 0…1. */
export type Digit = Readonly<Record<string, number>>;

export type Picture =
  /** The pixels of a graphic display. */
  | { kind: 'pixels'; image: ScreenImage }
  /** Separate lamps: a strip, a ring or a matrix of LEDs. */
  | { kind: 'lamps'; image: ScreenImage; columns: number; rows: number; ring: boolean }
  | { kind: 'digits'; digits: readonly Digit[]; colon: number }
  /** A row of bars that light one by one. */
  | { kind: 'bars'; bars: readonly number[] }
  /** The screen of an instrument or a character LCD. */
  | { kind: 'content'; content: DisplayContent; width: number; height: number };

export interface PartPicture {
  component: ComponentInstance;
  name: LocalizedText;
  picture: Picture;
}

/** A strip longer than this continues on the next row. */
const LAMPS_PER_ROW = 16;

/** Displays up to this size are drawn as separate lamps, larger ones as pixels. */
const LARGEST_LAMP_MATRIX = 32 * 16;

function imagePicture(image: ScreenImage, definitionId: string): Picture {
  const lamps = image.width * image.height;
  if (image.format === 'mono' || image.format === 'rle' || lamps > LARGEST_LAMP_MATRIX) return { kind: 'pixels', image };
  if (image.height > 1) return { kind: 'lamps', image, columns: image.width, rows: image.height, ring: false };
  if (/ring/.test(definitionId)) return { kind: 'lamps', image, columns: lamps, rows: 1, ring: true };
  const side = Math.sqrt(lamps);
  const columns = /matrix|\dx\d/.test(definitionId) && Number.isInteger(side) ? side : Math.min(LAMPS_PER_ROW, lamps);
  return { kind: 'lamps', image, columns, rows: Math.ceil(lamps / columns), ring: false };
}

/**
 * The segments of a part as a picture. The models name them "1a", "2dp" (digit from the left and
 * segment), "a" for a part with a single digit, "colon", or "s1", "s2" … for a bar of LEDs.
 */
function segmentPicture(segments: Readonly<Record<string, number>>): Picture | null {
  const digits: Record<string, number>[] = [];
  const bars: number[] = [];
  for (const [name, level] of Object.entries(segments)) {
    const bar = /^s(\d+)$/.exec(name);
    if (bar) {
      bars[Number(bar[1]) - 1] = level;
      continue;
    }
    const segment = /^(\d*)([a-g]|dp)$/.exec(name);
    if (!segment) continue;
    const index = segment[1] ? Number(segment[1]) - 1 : 0;
    (digits[index] ??= {})[segment[2]!] = level;
  }
  if (digits.length > 0) return { kind: 'digits', digits: Array.from(digits, (digit) => digit ?? {}), colon: segments.colon ?? 0 };
  return bars.length > 0 ? { kind: 'bars', bars: Array.from(bars, (level) => level ?? 0) } : null;
}

/** The usual sizes of character LCDs, by the number of their cells. */
const LCD_SIZES: Readonly<Record<number, readonly [columns: number, rows: number]>> = {
  16: [16, 1],
  32: [16, 2],
  40: [20, 2],
  64: [16, 4],
  80: [20, 4],
};

/** A character LCD whose metadata does not state its cells: they follow from what it shows. */
function lcdPicture(quantities: Quantities): Picture | null {
  if (typeof quantities.displayCodes !== 'string') return null;
  const size = LCD_SIZES[quantities.displayCodes.length / 2];
  if (!size) return null;
  const [columns, rows] = size;
  const display = { node: '', type: 'character-lcd', columns, rows, sizeMm: [columns * 4, rows * 8] as [number, number] };
  const content = displayContent(display, {}, quantities);
  return content && { kind: 'content', content, ...displayResolution(display) };
}

/** The picture one part shows now, or null when it is dark or has nothing to show. */
export function pictureOf(definition: ComponentDefinition, parameters: Readonly<Record<string, ParameterValue>>, visual: ComponentVisualState | undefined, quantities: Quantities | null): Picture | null {
  if (visual?.screen) return imagePicture(visual.screen, definition.id);
  if (visual?.segments) return segmentPicture(visual.segments);
  if (!quantities) return null;
  const display = readLibraryExtension(definition)?.display;
  if (!display || display.type === 'picture') return lcdPicture(quantities);
  const defaults = Object.fromEntries(definition.parameters.map((parameter) => [parameter.id, parameter.default]));
  const content = displayContent(display, { ...defaults, ...parameters }, quantities);
  return content && { kind: 'content', content, ...displayResolution(display) };
}

/** Everything of the project that shows a picture, in the order of the parts. */
export function partPictures(
  project: Project,
  visuals: Readonly<Record<string, ComponentVisualState>>,
  states: ReadonlyMap<string, Quantities>,
  definitionOf: (component: ComponentInstance) => ComponentDefinition | undefined,
): PartPicture[] {
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    if (!definition) return [];
    const picture = pictureOf(definition, component.parameters, visuals[component.id], states.get(component.id) ?? null);
    return picture ? [{ component, name: definition.name, picture }] : [];
  });
}

/** A part that shines, turns, pulls in or sounds - everything that works without a screen. */
export type Activity =
  | { kind: 'light'; level: number; color: string }
  /** `speed` in rad/s; the sign is the direction. */
  | { kind: 'motor'; speed: number }
  /** The horn of a servo or the shaft of a stepper motor, in degrees. */
  | { kind: 'angle'; degrees: number }
  | { kind: 'relay'; energized: boolean }
  | { kind: 'sound'; active: boolean; frequency: number | null };

export interface PartActivity {
  component: ComponentInstance;
  name: LocalizedText;
  activity: Activity;
}

/** Colour of a light whose part does not say one. */
const LIGHT_COLOR = '#ff5a3c';

export function activityOf(quantities: Quantities): Activity | null {
  if (typeof quantities.brightness === 'number') {
    return { kind: 'light', level: quantities.brightness, color: typeof quantities.color === 'string' ? quantities.color : LIGHT_COLOR };
  }
  // A servo counts from its end stop, as `servo.write()` does.
  const degrees = quantities.positionDeg ?? quantities.angleDeg;
  if (typeof degrees === 'number') return { kind: 'angle', degrees };
  if (typeof quantities.motorSpeed === 'number') return { kind: 'motor', speed: quantities.motorSpeed };
  if (typeof quantities.energized === 'boolean') return { kind: 'relay', energized: quantities.energized };
  if (typeof quantities.buzzerActive === 'boolean') {
    return { kind: 'sound', active: quantities.buzzerActive, frequency: typeof quantities.buzzerFrequency === 'number' ? quantities.buzzerFrequency : null };
  }
  return null;
}

/** The lights, motors, relays and sounders of the project with what they do now, in the order of the parts. */
export function partActivities(project: Project, states: ReadonlyMap<string, Quantities>, definitionOf: (component: ComponentInstance) => ComponentDefinition | undefined): PartActivity[] {
  return project.components.flatMap((component) => {
    const quantities = states.get(component.id);
    const activity = quantities ? activityOf(quantities) : null;
    const definition = activity ? definitionOf(component) : undefined;
    return activity && definition ? [{ component, name: definition.name, activity }] : [];
  });
}

/** Two pictures with the same key look the same: a canvas is painted only when the key changes. */
export function pictureKey(picture: Picture): string {
  switch (picture.kind) {
    case 'pixels':
    case 'lamps': {
      const { width, height, data, color, background, brightness } = picture.image;
      return `${picture.kind}:${width}x${height}:${color}:${background}:${brightness}:${data}`;
    }
    default:
      return JSON.stringify(picture);
  }
}
