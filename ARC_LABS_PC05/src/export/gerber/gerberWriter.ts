/**
 * Gerber writer (RS-274X with X2 attributes).
 *
 * Implemented against the Ucamco "Gerber Layer Format Specification"
 * (checked against revision 2026.05, see MANUFACTURING_EXPORT_GUIDE.md):
 *   - %FSLAX46Y46*% + %MOMM*%: absolute coordinates, millimetres, 6 decimals,
 *     i.e. every coordinate is written as an INTEGER number of nanometres;
 *   - standard apertures C / R / O, aperture macros (primitives 1 and 21) for
 *     rounded and rotated pads;
 *   - regions (G36/G37) for copper pours, holes cut with clear polarity (%LPC*%);
 *   - X2 file, aperture and object attributes (TF / TA / TO / TD);
 *   - no deprecated commands; the file ends with M02*.
 */
import type { RShape } from '../../geometry/shapes';
import { formatNmAsMm } from '../../shared/units';

export interface GerberFileAttributes {
  /** For example "Copper,L1,Top" or "Soldermask,Top". */
  fileFunction: string;
  polarity: 'Positive' | 'Negative';
  projectName: string;
  projectGuid: string;
  revision: string;
  softwareVersion: string;
  /** ISO 8601 date-time; pass a fixed value for reproducible output. */
  creationDate: string;
  sameCoordinates?: string;
}

/** Escapes a string for use inside a Gerber attribute field. */
export function gerberString(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code > 0x7e || char === '%' || char === '*' || char === ',' || char === '\\') {
      out += code <= 0xffff ? `\\u${code.toString(16).toUpperCase().padStart(4, '0')}` : '_';
    } else {
      out += char;
    }
  }
  return out;
}

function decimal(nm: number): string {
  // Aperture dimensions are decimals in millimetres; trailing zeros are trimmed.
  const text = formatNmAsMm(nm, 6).replace(/0+$/, '').replace(/\.$/, '');
  return text === '' || text === '-0' ? '0' : text;
}

export class GerberWriter {
  private readonly header: string[] = [];
  private readonly definitions: string[] = [];
  private readonly body: string[] = [];
  private readonly apertures = new Map<string, number>();
  private readonly macros = new Map<string, string>();
  private nextCode = 10;
  private currentAperture = -1;
  private polarity: 'D' | 'C' = 'D';
  private objectAttributes = '';
  private interpolationSet = false;
  flashes = 0;
  draws = 0;
  regions = 0;

  constructor(attributes: GerberFileAttributes) {
    this.header.push(`%TF.GenerationSoftware,NOTREDA Labs,pcb-schematic,${gerberString(attributes.softwareVersion)}*%`);
    this.header.push(`%TF.CreationDate,${attributes.creationDate}*%`);
    this.header.push(
      `%TF.ProjectId,${gerberString(attributes.projectName)},${gerberString(attributes.projectGuid)},${gerberString(attributes.revision)}*%`,
    );
    this.header.push(`%TF.SameCoordinates,${gerberString(attributes.sameCoordinates ?? 'Original')}*%`);
    this.header.push(`%TF.FileFunction,${attributes.fileFunction}*%`);
    this.header.push(`%TF.FilePolarity,${attributes.polarity}*%`);
    this.header.push('%TF.Part,Single*%');
    this.header.push('%FSLAX46Y46*%');
    this.header.push('%MOMM*%');
    this.header.push('%LPD*%');
  }

  private coordinate(xNm: number, yNm: number): string {
    const x = Math.round(xNm);
    const y = Math.round(yNm);
    return `X${x === 0 ? 0 : x}Y${y === 0 ? 0 : y}`;
  }

  private defineAperture(key: string, template: string, apertureFunction: string | null): number {
    const fullKey = `${apertureFunction ?? ''}|${key}`;
    const existing = this.apertures.get(fullKey);
    if (existing !== undefined) {
      return existing;
    }
    const code = this.nextCode;
    this.nextCode += 1;
    if (apertureFunction) {
      this.definitions.push(`%TA.AperFunction,${apertureFunction}*%`);
    }
    this.definitions.push(`%ADD${code}${template}*%`);
    if (apertureFunction) {
      this.definitions.push('%TD.AperFunction*%');
    }
    this.apertures.set(fullKey, code);
    return code;
  }

  private macro(key: string, lines: string[]): string {
    const existing = this.macros.get(key);
    if (existing) {
      return existing;
    }
    const name = `M${this.macros.size + 1}`;
    this.definitions.push(`%AM${name}*\n${lines.join('*\n')}*%`);
    this.macros.set(key, name);
    return name;
  }

  circleAperture(diameterNm: number, apertureFunction: string | null = null): number {
    return this.defineAperture(`C${diameterNm}`, `C,${decimal(diameterNm)}`, apertureFunction);
  }

  /**
   * Aperture for a pad shape centred on the flash point.
   * width/height are the full pad size, rotation counter-clockwise in degrees.
   */
  padAperture(
    shape: 'circle' | 'rect' | 'oval' | 'roundrect',
    widthNm: number,
    heightNm: number,
    rotationDeg: number,
    cornerRadiusNm: number,
    apertureFunction: string | null,
  ): number {
    const rotation = ((rotationDeg % 360) + 360) % 360;
    if (shape === 'circle') {
      return this.circleAperture(Math.min(widthNm, heightNm), apertureFunction);
    }
    const quarter = rotation % 90 === 0;
    const swapped = rotation % 180 !== 0;
    if (quarter && shape === 'rect') {
      const w = swapped ? heightNm : widthNm;
      const h = swapped ? widthNm : heightNm;
      return this.defineAperture(`R${w}x${h}`, `R,${decimal(w)}X${decimal(h)}`, apertureFunction);
    }
    if (quarter && shape === 'oval') {
      const w = swapped ? heightNm : widthNm;
      const h = swapped ? widthNm : heightNm;
      return this.defineAperture(`O${w}x${h}`, `O,${decimal(w)}X${decimal(h)}`, apertureFunction);
    }
    const radius = shape === 'oval' ? Math.min(widthNm, heightNm) / 2 : shape === 'roundrect' ? cornerRadiusNm : 0;
    const key = `${shape}|${widthNm}|${heightNm}|${rotation}|${radius}`;
    const lines: string[] = ['0 NOTREDA pad macro'];
    const angle = String(rotation);
    if (radius <= 0) {
      lines.push(`21,1,${decimal(widthNm)},${decimal(heightNm)},0,0,${angle}`);
    } else {
      const innerW = widthNm - 2 * radius;
      const innerH = heightNm - 2 * radius;
      if (innerH > 0) {
        lines.push(`21,1,${decimal(widthNm)},${decimal(innerH)},0,0,${angle}`);
      }
      if (innerW > 0) {
        lines.push(`21,1,${decimal(innerW)},${decimal(heightNm)},0,0,${angle}`);
      }
      const rad = (rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const corners: Array<[number, number]> = [
        [innerW / 2, innerH / 2],
        [-innerW / 2, innerH / 2],
        [-innerW / 2, -innerH / 2],
        [innerW / 2, -innerH / 2],
      ];
      const seen = new Set<string>();
      for (const [cx, cy] of corners) {
        const x = Math.round(cx * cos - cy * sin);
        const y = Math.round(cx * sin + cy * cos);
        const id = `${x},${y}`;
        if (!seen.has(id)) {
          seen.add(id);
          lines.push(`1,1,${decimal(radius * 2)},${decimal(x)},${decimal(y)}`);
        }
      }
    }
    const name = this.macro(key, lines);
    return this.defineAperture(`AM${name}`, name, apertureFunction);
  }

  private select(code: number): void {
    if (this.currentAperture !== code) {
      this.body.push(`D${code}*`);
      this.currentAperture = code;
    }
  }

  private setPolarity(polarity: 'D' | 'C'): void {
    if (this.polarity !== polarity) {
      this.body.push(`%LP${polarity}*%`);
      this.polarity = polarity;
    }
  }

  private linear(): void {
    if (!this.interpolationSet) {
      this.body.push('G01*');
      this.interpolationSet = true;
    }
  }

  /** Sets the net / pin / component attributes for the objects that follow. */
  setObjectAttributes(attributes: { net?: string | null; refdes?: string; pin?: string } | null): void {
    const lines: string[] = [];
    if (attributes) {
      if (attributes.net !== undefined) {
        lines.push(`%TO.N,${attributes.net === null ? 'N/C' : gerberString(attributes.net)}*%`);
      }
      if (attributes.refdes && attributes.pin !== undefined) {
        lines.push(`%TO.P,${gerberString(attributes.refdes)},${gerberString(attributes.pin)}*%`);
      }
      if (attributes.refdes) {
        lines.push(`%TO.C,${gerberString(attributes.refdes)}*%`);
      }
    }
    const signature = lines.join('');
    if (signature === this.objectAttributes) {
      return;
    }
    if (this.objectAttributes !== '') {
      this.body.push('%TD*%');
    }
    this.body.push(...lines);
    this.objectAttributes = signature;
  }

  flash(code: number, xNm: number, yNm: number): void {
    this.setPolarity('D');
    this.select(code);
    this.body.push(`${this.coordinate(xNm, yNm)}D03*`);
    this.flashes += 1;
  }

  draw(code: number, x1Nm: number, y1Nm: number, x2Nm: number, y2Nm: number): void {
    this.setPolarity('D');
    this.linear();
    this.select(code);
    this.body.push(`${this.coordinate(x1Nm, y1Nm)}D02*`);
    this.body.push(`${this.coordinate(x2Nm, y2Nm)}D01*`);
    this.draws += 1;
  }

  /** Stroked closed or open polyline (flat array of nanometres). */
  polyline(code: number, flat: readonly number[], closed: boolean): void {
    if (flat.length < 4) {
      return;
    }
    this.setPolarity('D');
    this.linear();
    this.select(code);
    this.body.push(`${this.coordinate(flat[0] as number, flat[1] as number)}D02*`);
    for (let index = 2; index + 1 < flat.length; index += 2) {
      this.body.push(`${this.coordinate(flat[index] as number, flat[index + 1] as number)}D01*`);
      this.draws += 1;
    }
    if (closed) {
      this.body.push(`${this.coordinate(flat[0] as number, flat[1] as number)}D01*`);
      this.draws += 1;
    }
  }

  /** Filled contour. `clear = true` removes material (holes of a copper pour). */
  region(flat: readonly number[], clear = false): void {
    if (flat.length < 6) {
      return;
    }
    this.setPolarity(clear ? 'C' : 'D');
    this.linear();
    this.body.push('G36*');
    this.body.push(`${this.coordinate(flat[0] as number, flat[1] as number)}D02*`);
    for (let index = 2; index + 1 < flat.length; index += 2) {
      this.body.push(`${this.coordinate(flat[index] as number, flat[index + 1] as number)}D01*`);
    }
    this.body.push(`${this.coordinate(flat[0] as number, flat[1] as number)}D01*`);
    this.body.push('G37*');
    this.regions += 1;
  }

  /** Draws / flashes a rounded shape that has no matching aperture (arbitrary capsules). */
  shapeAsDraw(shape: RShape, apertureFunction: string | null): void {
    const code = this.circleAperture(Math.round(shape.r * 2), apertureFunction);
    if (shape.pts.length === 2) {
      this.flash(code, shape.pts[0] as number, shape.pts[1] as number);
    } else if (shape.pts.length === 4) {
      this.draw(code, shape.pts[0] as number, shape.pts[1] as number, shape.pts[2] as number, shape.pts[3] as number);
    }
  }

  toString(): string {
    const lines = [...this.header, ...this.definitions, ...this.body];
    if (this.objectAttributes !== '') {
      lines.push('%TD*%');
    }
    lines.push('M02*');
    return `${lines.join('\n')}\n`;
  }
}
