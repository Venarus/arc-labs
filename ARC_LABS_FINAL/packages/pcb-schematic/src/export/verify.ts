/**
 * Independent structural verification of generated manufacturing files.
 *
 * These checkers do NOT share code with the writers: they tokenise the text
 * again and verify what a CAM reader relies on (format declaration, apertures
 * defined before use, balanced regions, end-of-file marker, no deprecated
 * commands). They run on every export so that a broken file is never handed
 * over silently. The test-suite additionally parses the files with a
 * third-party Gerber/drill parser.
 */

export interface FileVerification {
  ok: boolean;
  errors: string[];
  stats: {
    apertures: number;
    flashes: number;
    draws: number;
    regions: number;
    tools: number;
    hits: number;
    /** Extent of all coordinates in millimetres; null when the file has none. */
    bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  };
}

const DEPRECATED = /^(?:G54|G55|G70|G71|G90|G91|M00|M01)/;
const DEPRECATED_EXTENDED = /^%(?:IP|LN|AS|IR|MI|OF|SF)/;

function emptyStats(): FileVerification['stats'] {
  return { apertures: 0, flashes: 0, draws: 0, regions: 0, tools: 0, hits: 0, bounds: null };
}

function grow(stats: FileVerification['stats'], x: number, y: number): void {
  if (!stats.bounds) {
    stats.bounds = { minX: x, minY: y, maxX: x, maxY: y };
    return;
  }
  stats.bounds.minX = Math.min(stats.bounds.minX, x);
  stats.bounds.minY = Math.min(stats.bounds.minY, y);
  stats.bounds.maxX = Math.max(stats.bounds.maxX, x);
  stats.bounds.maxY = Math.max(stats.bounds.maxY, y);
}

export function verifyGerber(text: string): FileVerification {
  const errors: string[] = [];
  const stats = emptyStats();
  // Split into extended commands (%...%) and word commands (...*).
  const tokens: string[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index] as string;
    if (char === '%') {
      const end = text.indexOf('%', index + 1);
      if (end < 0) {
        errors.push('unterminated extended command');
        break;
      }
      tokens.push(text.slice(index, end + 1).replace(/\s+/g, ''));
      index = end + 1;
    } else if (/\s/.test(char)) {
      index += 1;
    } else {
      const end = text.indexOf('*', index);
      if (end < 0) {
        errors.push('data after the last "*"');
        break;
      }
      tokens.push(text.slice(index, end + 1).replace(/\s+/g, ''));
      index = end + 1;
    }
  }
  let formatSeen = false;
  let unitSeen = false;
  let decimals = 6;
  let ended = false;
  let inRegion = false;
  let regionPoints = 0;
  let current = -1;
  const defined = new Set<number>();
  const macros = new Set<string>();
  for (const token of tokens) {
    if (ended) {
      errors.push('data after M02');
      break;
    }
    if (token.startsWith('%')) {
      if (DEPRECATED_EXTENDED.test(token)) {
        errors.push(`deprecated command ${token.slice(0, 4)}`);
      }
      const format = /^%FSLAX(\d)(\d)Y(\d)(\d)\*%$/.exec(token);
      if (format) {
        formatSeen = true;
        decimals = Number(format[2]);
        if (format[2] !== format[4] || format[1] !== format[3]) {
          errors.push('X and Y coordinate formats differ');
        }
      } else if (token.startsWith('%FS')) {
        errors.push(`unsupported format statement ${token}`);
      }
      if (token === '%MOMM*%' || token === '%MOIN*%') {
        unitSeen = true;
      }
      const macro = /^%AM([A-Za-z_.$][\w.$]*)\*/.exec(token);
      if (macro) {
        macros.add(macro[1] as string);
      }
      const aperture = /^%ADD(\d+)([A-Za-z_.$][\w.$]*)(?:,([^*]*))?\*%$/.exec(token);
      if (aperture) {
        const code = Number(aperture[1]);
        const template = aperture[2] as string;
        if (code < 10) {
          errors.push(`aperture D${code} is below D10`);
        }
        if (defined.has(code)) {
          errors.push(`aperture D${code} defined twice`);
        }
        if (!['C', 'R', 'O', 'P'].includes(template) && !macros.has(template)) {
          errors.push(`aperture D${code} uses undefined macro ${template}`);
        }
        defined.add(code);
        stats.apertures += 1;
      } else if (token.startsWith('%AD')) {
        errors.push(`malformed aperture definition ${token}`);
      }
      continue;
    }
    const word = token.slice(0, -1);
    if (DEPRECATED.test(word)) {
      errors.push(`deprecated command ${word}`);
      continue;
    }
    if (word === 'M02') {
      ended = true;
      continue;
    }
    if (word === 'G36') {
      if (inRegion) {
        errors.push('nested G36');
      }
      inRegion = true;
      regionPoints = 0;
      continue;
    }
    if (word === 'G37') {
      if (!inRegion) {
        errors.push('G37 without G36');
      } else if (regionPoints < 3) {
        errors.push('region with fewer than three points');
      }
      inRegion = false;
      stats.regions += 1;
      continue;
    }
    if (/^G0[123]$/.test(word) || word === 'G74' || word === 'G75' || word.startsWith('G04')) {
      continue;
    }
    const select = /^D(\d+)$/.exec(word);
    if (select) {
      const code = Number(select[1]);
      if (code >= 10) {
        if (!defined.has(code)) {
          errors.push(`aperture D${code} selected before it is defined`);
        }
        current = code;
      }
      continue;
    }
    const operation = /^(?:X(-?\d+))?(?:Y(-?\d+))?(?:I(-?\d+))?(?:J(-?\d+))?D0([123])$/.exec(word);
    if (operation) {
      if (!formatSeen || !unitSeen) {
        errors.push('operation before the format / unit declaration');
      }
      const scale = 10 ** decimals;
      if (operation[1] !== undefined && operation[2] !== undefined) {
        grow(stats, Number(operation[1]) / scale, Number(operation[2]) / scale);
      }
      const code = operation[5];
      if (inRegion) {
        regionPoints += 1;
        if (code === '3') {
          errors.push('flash inside a region');
        }
      } else if (code === '1') {
        if (current < 0) {
          errors.push('draw without a selected aperture');
        }
        stats.draws += 1;
      } else if (code === '3') {
        if (current < 0) {
          errors.push('flash without a selected aperture');
        }
        stats.flashes += 1;
      }
      continue;
    }
    errors.push(`unrecognised command "${word.slice(0, 24)}"`);
  }
  if (!formatSeen) {
    errors.push('missing %FS format statement');
  }
  if (!unitSeen) {
    errors.push('missing %MO unit statement');
  }
  if (inRegion) {
    errors.push('unterminated region');
  }
  if (!ended) {
    errors.push('missing M02 end of file');
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)].slice(0, 20), stats };
}

export function verifyExcellon(text: string): FileVerification {
  const errors: string[] = [];
  const stats = emptyStats();
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  let inHeader = false;
  let headerDone = false;
  let unitSeen = false;
  let ended = false;
  let currentTool = -1;
  let routing = false;
  const tools = new Set<number>();
  for (const line of lines) {
    if (ended) {
      errors.push('data after M30');
      break;
    }
    if (line.startsWith(';')) {
      continue;
    }
    if (line === 'M48') {
      inHeader = true;
      continue;
    }
    if (inHeader) {
      if (line === '%' || line === 'M95') {
        inHeader = false;
        headerDone = true;
        continue;
      }
      if (line === 'METRIC' || line === 'INCH' || /^(?:METRIC|INCH),/.test(line)) {
        unitSeen = true;
        continue;
      }
      const tool = /^T(\d+)C(\d*\.?\d+)$/.exec(line);
      if (tool) {
        const number = Number(tool[1]);
        if (tools.has(number)) {
          errors.push(`tool T${number} defined twice`);
        }
        if (!(Number(tool[2]) > 0)) {
          errors.push(`tool T${number} has no diameter`);
        }
        tools.add(number);
        stats.tools += 1;
        continue;
      }
      errors.push(`unexpected header line "${line.slice(0, 24)}"`);
      continue;
    }
    if (!headerDone) {
      errors.push('body before the M48 header');
      break;
    }
    if (line === 'M30') {
      ended = true;
      continue;
    }
    if (line === 'G05') {
      routing = false;
      continue;
    }
    if (line === 'M15' || line === 'M16') {
      routing = line === 'M15';
      continue;
    }
    const select = /^T(\d+)$/.exec(line);
    if (select) {
      const number = Number(select[1]);
      if (number !== 0 && !tools.has(number)) {
        errors.push(`tool T${number} used before it is defined`);
      }
      currentTool = number;
      continue;
    }
    const move = /^(G00|G01)?X(-?\d+\.\d+)Y(-?\d+\.\d+)$/.exec(line);
    if (move) {
      if (currentTool <= 0) {
        errors.push('coordinate without a selected tool');
      }
      grow(stats, Number(move[2]), Number(move[3]));
      if (!move[1]) {
        stats.hits += 1;
      } else if (move[1] === 'G01' && routing) {
        stats.hits += 1;
      }
      continue;
    }
    errors.push(`unrecognised line "${line.slice(0, 24)}"`);
  }
  if (!unitSeen) {
    errors.push('missing unit declaration');
  }
  if (!ended) {
    errors.push('missing M30 end of file');
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)].slice(0, 20), stats };
}
