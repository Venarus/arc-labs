/**
 * A small reader of the PDF files the application writes, for the tests: objects and streams
 * (Flate), pages with their MediaBox, embedded fonts with their ToUnicode maps, the text of a page
 * decoded with those maps, and counts of the drawing operators. It reads what the PDF writer of
 * the browser engine produces; it is not a general PDF parser.
 */
import zlib from 'node:zlib';

/** Parses every "n g obj … endobj" of the file: its dictionary text and its decoded stream. */
function readObjects(buffer) {
  const source = buffer.toString('latin1');
  const objects = new Map();
  const header = /(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  while ((match = header.exec(source)) !== null) {
    const id = Number(match[1]);
    const start = header.lastIndex;
    const end = source.indexOf('endobj', start);
    if (end < 0) break;
    const streamAt = source.indexOf('stream', start);
    if (streamAt >= 0 && streamAt < end && source.slice(streamAt - 3, streamAt) !== 'end') {
      const dict = source.slice(start, streamAt);
      let dataStart = streamAt + 'stream'.length;
      if (source[dataStart] === '\r') dataStart += 1;
      if (source[dataStart] === '\n') dataStart += 1;
      const direct = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      const length = direct ? Number(direct[1]) : source.indexOf('endstream', dataStart) - dataStart;
      const raw = buffer.subarray(dataStart, dataStart + length);
      let data = raw;
      if (/\/FlateDecode/.test(dict)) data = zlib.inflateSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
      objects.set(id, { dict, data });
      header.lastIndex = Math.max(dataStart + length, header.lastIndex);
    } else {
      objects.set(id, { dict: source.slice(start, end), data: null });
      header.lastIndex = end + 'endobj'.length;
    }
  }
  return objects;
}

/** The text between the "<<" at `from` and its matching ">>". */
function dictionaryAt(text, from) {
  let depth = 0;
  for (let index = from; index < text.length - 1; index += 1) {
    if (text[index] === '<' && text[index + 1] === '<') {
      depth += 1;
      index += 1;
    } else if (text[index] === '>' && text[index + 1] === '>') {
      depth -= 1;
      index += 1;
      if (depth === 0) return text.slice(from + 2, index - 1);
    }
  }
  return '';
}

/** An entry of a dictionary that is itself a dictionary, inline or referenced. */
function subDictionary(objects, dict, key) {
  const at = new RegExp(`/${key}\\s*(<<|(\\d+)\\s+\\d+\\s+R)`).exec(dict);
  if (!at) return '';
  if (at[1] === '<<') return dictionaryAt(dict, at.index + at[0].length - 2);
  return objects.get(Number(at[2]))?.dict ?? '';
}

/** Name → object id of the entries of a dictionary ("/F1 12 0 R"). */
function references(dict) {
  return new Map([...dict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)].map((entry) => [entry[1], Number(entry[2])]));
}

function utf16(hex) {
  const bytes = Buffer.from(hex.length % 4 === 0 ? hex : hex.padStart(Math.ceil(hex.length / 4) * 4, '0'), 'hex');
  return bytes.swap16().toString('utf16le');
}

/** A ToUnicode CMap: character code → text, and the length of the codes in bytes. */
function parseCMap(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(Number.parseInt(pair[1], 16), utf16(pair[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
      const from = Number.parseInt(range[1], 16);
      const to = Number.parseInt(range[2], 16);
      if (range[3] !== undefined) {
        const base = utf16(range[3]);
        const first = base.codePointAt(base.length - 1) ?? 0;
        for (let code = from; code <= to; code += 1) map.set(code, base.slice(0, -1) + String.fromCodePoint(first + code - from));
      } else {
        [...range[4].matchAll(/<([0-9a-fA-F]+)>/g)].forEach((entry, index) => map.set(from + index, utf16(entry[1])));
      }
    }
  }
  const space = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
  return { map, bytes: space ? space[1].length / 2 : 2 };
}

/** Tokens of a content stream: numbers, names, strings, arrays and operators. */
function tokens(content) {
  const list = [];
  const pattern = /\/([^\s/<>[\]()%]+)|<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\)|(\[)|(\])|([-+]?(?:\d+\.?\d*|\.\d+))|([A-Za-z'"*]+[0-9]?\*?)|%[^\r\n]*/g;
  let match;
  while ((match = pattern.exec(content)) !== null) {
    if (match[1] !== undefined) list.push({ type: 'name', value: match[1] });
    else if (match[2] !== undefined) list.push({ type: 'hex', value: match[2].replace(/\s+/g, '') });
    else if (match[3] !== undefined) list.push({ type: 'literal', value: match[3] });
    else if (match[4]) list.push({ type: '[' });
    else if (match[5]) list.push({ type: ']' });
    else if (match[6] !== undefined) list.push({ type: 'number', value: Number(match[6]) });
    else if (match[7] !== undefined) list.push({ type: 'op', value: match[7] });
  }
  return list;
}

function literalBytes(value) {
  const bytes = [];
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character !== '\\') {
      bytes.push(character.charCodeAt(0) & 0xff);
      continue;
    }
    const next = value[index + 1];
    const escapes = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
    if (next in escapes) {
      bytes.push(escapes[next]);
      index += 1;
    } else if (/[0-7]/.test(next)) {
      const octal = /^[0-7]{1,3}/.exec(value.slice(index + 1))[0];
      bytes.push(Number.parseInt(octal, 8) & 0xff);
      index += octal.length;
    }
  }
  return bytes;
}

/**
 * Reads a PDF: `pages` with `mediaBox`, `text` (decoded with the ToUnicode maps of the fonts),
 * `operators` (counts of the content operators, Form XObjects included) and `images`
 * (number of raster images drawn); `fonts` lists the embedded fonts.
 */
export function readPdf(bytes) {
  const buffer = Buffer.from(bytes);
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF file');
  if (!buffer.subarray(-1024).toString('latin1').includes('%%EOF')) throw new Error('the PDF file is truncated');
  const objects = readObjects(buffer);
  const fontCache = new Map();

  const fontOf = (id) => {
    if (fontCache.has(id)) return fontCache.get(id);
    const dict = objects.get(id)?.dict ?? '';
    const toUnicode = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(dict);
    const cmap = toUnicode ? parseCMap(objects.get(Number(toUnicode[1]))?.data?.toString('latin1') ?? '') : null;
    const font = { cmap, type0: /\/Subtype\s*\/Type0/.test(dict) };
    fontCache.set(id, font);
    return font;
  };

  const decode = (token, font) => {
    const data = token.type === 'hex' ? [...Buffer.from(token.value.length % 2 ? `${token.value}0` : token.value, 'hex')] : literalBytes(token.value);
    if (!font?.cmap) return String.fromCharCode(...data);
    const width = font.cmap.bytes;
    let out = '';
    for (let index = 0; index + width <= data.length; index += width) {
      let code = 0;
      for (let byte = 0; byte < width; byte += 1) code = code * 256 + data[index + byte];
      out += font.cmap.map.get(code) ?? '';
    }
    return out;
  };

  const run = (content, resources, state, depth) => {
    if (depth > 8) return;
    const fonts = references(subDictionary(objects, resources, 'Font'));
    const xobjects = references(subDictionary(objects, resources, 'XObject'));
    const operands = [];
    let array = null;
    let font = null;
    for (const token of tokens(content.toString('latin1'))) {
      if (token.type === '[') {
        array = [];
        continue;
      }
      if (token.type === ']') {
        operands.push({ type: 'array', value: array ?? [] });
        array = null;
        continue;
      }
      if (array) {
        array.push(token);
        continue;
      }
      if (token.type !== 'op') {
        operands.push(token);
        continue;
      }
      const operator = token.value;
      state.operators[operator] = (state.operators[operator] ?? 0) + 1;
      if (operator === 'Tf') {
        const name = operands.find((entry) => entry.type === 'name');
        font = name && fonts.has(name.value) ? fontOf(fonts.get(name.value)) : null;
      } else if (operator === 'Tj' || operator === "'" || operator === '"') {
        const string = operands.filter((entry) => entry.type === 'hex' || entry.type === 'literal').pop();
        if (string) state.text += decode(string, font);
      } else if (operator === 'TJ') {
        const list = operands.find((entry) => entry.type === 'array');
        for (const entry of list?.value ?? []) {
          if (entry.type === 'hex' || entry.type === 'literal') state.text += decode(entry, font);
          else if (entry.type === 'number' && entry.value < -200) state.text += ' ';
        }
      } else if (operator === 'ET') {
        // One text object per run of text the page draws: a line of the extracted text.
        if (!state.text.endsWith('\n')) state.text += '\n';
      } else if (operator === 'Do') {
        const name = operands.find((entry) => entry.type === 'name');
        const id = name ? xobjects.get(name.value) : undefined;
        const xobject = id !== undefined ? objects.get(id) : undefined;
        if (xobject && /\/Subtype\s*\/Image/.test(xobject.dict)) state.images += 1;
        else if (xobject?.data) run(xobject.data, subDictionary(objects, xobject.dict, 'Resources') || resources, state, depth + 1);
      }
      operands.length = 0;
    }
  };

  const pages = [];
  for (const [, object] of objects) {
    if (!/\/Type\s*\/Page(?![s\w])/.test(object.dict)) continue;
    const box = /\/MediaBox\s*\[([^\]]+)\]/.exec(object.dict);
    const contents = /\/Contents\s*(?:(\d+)\s+\d+\s+R|\[([^\]]*)\])/.exec(object.dict);
    const contentIds = contents ? (contents[1] ? [Number(contents[1])] : [...contents[2].matchAll(/(\d+)\s+\d+\s+R/g)].map((entry) => Number(entry[1]))) : [];
    const resources = subDictionary(objects, object.dict, 'Resources');
    const state = { text: '', operators: {}, images: 0 };
    for (const id of contentIds) {
      const data = objects.get(id)?.data;
      if (data) run(data, resources, state, 0);
    }
    pages.push({ mediaBox: box ? box[1].trim().split(/\s+/).map(Number) : null, text: state.text, operators: state.operators, images: state.images });
  }
  const fonts = [...objects.values()].filter((object) => /\/Type\s*\/FontDescriptor/.test(object.dict)).map((object) => ({
    name: /\/FontName\s*\/([^\s/]+)/.exec(object.dict)?.[1] ?? '',
    embedded: /\/FontFile[23]?\s+\d+/.test(object.dict),
  }));
  return { version: buffer.subarray(5, 8).toString('latin1'), pages, fonts, objectCount: objects.size };
}

/** Number of path operators (construction and painting) of a page. */
export function pathOperatorCount(page) {
  return ['m', 'l', 'c', 're', 'h', 'f', 'f*', 'S', 's', 'B', 'B*', 'b'].reduce((sum, operator) => sum + (page.operators[operator] ?? 0), 0);
}

/** Millimetres → PDF points. */
export const mmToPt = (mm) => (mm / 25.4) * 72;
