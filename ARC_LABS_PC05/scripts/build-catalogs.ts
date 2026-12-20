/**
 * Exports the built-in libraries as data and writes the catalogs.
 *
 *   npm run catalogs
 *
 * Output:
 *   assets/symbols/<id>.json + index.json      symbol definitions (contracts/symbol.schema.json)
 *   assets/footprints/<id>.json + index.json   footprint definitions (contracts/footprint.schema.json)
 *   assets/test-models/test-dip8.glb           procedural TEST asset for the GLB loading path
 *   SYMBOL_CATALOG.json, FOOTPRINT_CATALOG.json
 *   ASSET_PROVENANCE.json                      origin and verification state of every library entry
 *
 * Every exported definition is validated against its JSON schema; the script
 * fails when one does not validate.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { MODULE_VERSION } from '../src/export/manufacturing';
import { createDefaultFootprintLibrary } from '../src/footprints/registry';
import type { FootprintBody } from '../src/footprints/types';
import { createDefaultSymbolLibrary } from '../src/symbols/registry';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function fileName(id: string): string {
  return `${id.replace(/[^A-Za-z0-9._-]+/g, '_')}.json`;
}

function loadSchema(name: string): object {
  return JSON.parse(readFileSync(join(ROOT, 'contracts', name), 'utf8')) as object;
}

// ---------------------------------------------------------------------------
// Minimal GLB (glTF 2.0 binary) writer for the procedural test asset
// ---------------------------------------------------------------------------
interface Box {
  name: string;
  min: [number, number, number];
  max: [number, number, number];
  color: [number, number, number, number];
}

function boxGeometry(box: Box): { positions: number[]; normals: number[]; indices: number[] } {
  const [x0, y0, z0] = box.min;
  const [x1, y1, z1] = box.max;
  const faces: Array<{ normal: [number, number, number]; corners: Array<[number, number, number]> }> = [
    { normal: [1, 0, 0], corners: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
    { normal: [-1, 0, 0], corners: [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]] },
    { normal: [0, 1, 0], corners: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]] },
    { normal: [0, -1, 0], corners: [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]] },
    { normal: [0, 0, 1], corners: [[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]] },
    { normal: [0, 0, -1], corners: [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  faces.forEach((face, faceIndex) => {
    for (const corner of face.corners) {
      positions.push(...corner);
      normals.push(...face.normal);
    }
    const base = faceIndex * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  return { positions, normals, indices };
}

/** Builds a GLB with one mesh node per box. Units: metres, +Y up. */
export function buildTestGlb(boxes: Box[], extras: Record<string, unknown>): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: Array<Record<string, number>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const push = (data: Uint8Array, target: number): number => {
    const padded = new Uint8Array(Math.ceil(data.byteLength / 4) * 4);
    padded.set(data);
    chunks.push(padded);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength, target });
    offset += padded.byteLength;
    return bufferViews.length - 1;
  };
  boxes.forEach((box, index) => {
    const geometry = boxGeometry(box);
    const positions = new Float32Array(geometry.positions);
    const normals = new Float32Array(geometry.normals);
    const indices = new Uint16Array(geometry.indices);
    const positionView = push(new Uint8Array(positions.buffer), 34962);
    const normalView = push(new Uint8Array(normals.buffer), 34962);
    const indexView = push(new Uint8Array(indices.buffer), 34963);
    const base = accessors.length;
    accessors.push(
      { bufferView: positionView, componentType: 5126, count: positions.length / 3, type: 'VEC3', min: box.min.map((value) => Math.fround(value)), max: box.max.map((value) => Math.fround(value)) },
      { bufferView: normalView, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: indexView, componentType: 5123, count: indices.length, type: 'SCALAR' },
    );
    materials.push({ name: `${box.name}_material`, pbrMetallicRoughness: { baseColorFactor: box.color, metallicFactor: 0, roughnessFactor: 0.65 } });
    meshes.push({ name: box.name, primitives: [{ attributes: { POSITION: base, NORMAL: base + 1 }, indices: base + 2, material: index }] });
    nodes.push({ name: box.name, mesh: index });
  });
  const json = {
    asset: { version: '2.0', generator: `NOTREDA Labs pcb-schematic ${MODULE_VERSION} test asset generator`, extras },
    scene: 0,
    scenes: [{ name: 'NOTREDA_TEST_ASSET', nodes: nodes.map((_node, index) => index) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const jsonText = JSON.stringify(json);
  const jsonBytes = new TextEncoder().encode(jsonText);
  const jsonPadded = new Uint8Array(Math.ceil(jsonBytes.byteLength / 4) * 4).fill(0x20);
  jsonPadded.set(jsonBytes);
  const binary = new Uint8Array(offset);
  let cursor = 0;
  for (const chunk of chunks) {
    binary.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  const total = 12 + 8 + jsonPadded.byteLength + 8 + binary.byteLength;
  const glb = new Uint8Array(total);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonPadded.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  glb.set(jsonPadded, 20);
  const binStart = 20 + jsonPadded.byteLength;
  view.setUint32(binStart, binary.byteLength, true);
  view.setUint32(binStart + 4, 0x004e4942, true); // "BIN\0"
  glb.set(binary, binStart + 8);
  return glb;
}

/** Side length and inset of the pin-1 marker of the test asset, in millimetres. */
export const TEST_MARKER = { size: 1, inset: 0.5, height: 0.15 };

/**
 * Boxes of the DIP-8 test asset in metres: X = footprint X, Z = footprint Y, Y up,
 * origin on the board surface. The dimensions come from the body description of
 * the footprint itself, so the asset cannot drift away from the library.
 */
export function testDip8Boxes(body: FootprintBody): Box[] {
  const metres = (millimetres: number): number => millimetres / 1000;
  const halfWidth = body.width / 2;
  const halfLength = body.length / 2;
  const markerX = -halfWidth + TEST_MARKER.inset;
  const markerZ = -halfLength + TEST_MARKER.inset;
  return [
    {
      name: 'NOTREDA_TEST_ASSET_dip8_body',
      min: [metres(-halfWidth), metres(body.standoff ?? 0), metres(-halfLength)],
      max: [metres(halfWidth), metres(body.height), metres(halfLength)],
      color: [0.05, 0.3, 0.33, 1],
    },
    // Raised marker next to pin 1 (footprint -X / -Y corner) to make the orientation checkable.
    {
      name: 'NOTREDA_TEST_ASSET_dip8_pin1_marker',
      min: [metres(markerX), metres(body.height), metres(markerZ)],
      max: [metres(markerX + TEST_MARKER.size), metres(body.height + TEST_MARKER.height), metres(markerZ + TEST_MARKER.size)],
      color: [0.95, 0.95, 0.9, 1],
    },
  ];
}

function main(): void {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validateSymbol = ajv.compile(loadSchema('symbol.schema.json'));
  const symbolIsValid = validateSymbol as (data: unknown) => boolean;
  const validateFootprint = ajv.compile(loadSchema('footprint.schema.json'));
  const footprintIsValid = validateFootprint as (data: unknown) => boolean;

  // -- symbols -------------------------------------------------------------------
  const symbols = createDefaultSymbolLibrary();
  const footprints = createDefaultFootprintLibrary();
  const symbolDir = join(ROOT, 'assets', 'symbols');
  rmSync(symbolDir, { recursive: true, force: true });
  mkdirSync(symbolDir, { recursive: true });
  const aliasesOf = new Map<string, string[]>();
  for (const { alias, definitionId } of symbols.listAliases()) {
    aliasesOf.set(definitionId, [...(aliasesOf.get(definitionId) ?? []), alias]);
  }
  const symbolRows = symbols
    .listSymbols()
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((symbol) => {
      if (!symbolIsValid(symbol)) {
        throw new Error(`Symbol "${symbol.id}" does not match contracts/symbol.schema.json: ${ajv.errorsText(validateSymbol.errors)}`);
      }
      writeJson(join(symbolDir, fileName(symbol.id)), symbol);
      const definition = symbols.getComponentDefinition(symbol.componentDefinitionId);
      const missingFootprints = (definition?.footprintIds ?? []).filter((id) => !footprints.has(id));
      if (missingFootprints.length > 0) {
        throw new Error(`Symbol "${symbol.id}" references unknown footprints: ${missingFootprints.join(', ')}`);
      }
      return {
        id: symbol.id,
        componentDefinitionId: symbol.componentDefinitionId,
        name: symbol.name,
        category: symbol.category,
        role: definition?.role ?? 'part',
        referencePrefix: symbol.referencePrefix,
        defaultValue: symbol.defaultValue,
        units: symbol.units.map((unit) => ({ name: unit.name, pinCount: unit.pins.length })),
        pins: symbol.units.flatMap((unit, unitIndex) =>
          unit.pins.map((pin) => ({ id: pin.id, name: pin.name, number: pin.number, electricalType: pin.electricalType, unit: unitIndex, required: pin.required !== false })),
        ),
        parameters: symbol.parameters.map((parameter) => ({ id: parameter.id, type: parameter.type, unit: parameter.unit ?? null })),
        footprintIds: definition?.footprintIds ?? [],
        defaultFootprintId: definition?.defaultFootprintId ?? null,
        aliases: aliasesOf.get(symbol.componentDefinitionId) ?? [],
        verification: symbol.verification,
        file: `assets/symbols/${fileName(symbol.id)}`,
      };
    });
  writeJson(join(symbolDir, 'index.json'), symbolRows.map((row) => ({ id: row.id, file: row.file.replace('assets/symbols/', '') })));
  const symbolCounts = {
    available: symbolRows.length,
    generic: symbolRows.filter((row) => row.verification.status === 'generic').length,
    datasheetVerified: symbolRows.filter((row) => row.verification.status === 'datasheet').length,
    unverified: symbolRows.filter((row) => row.verification.status === 'unverified').length,
    multiUnit: symbolRows.filter((row) => row.units.length > 1).length,
    withFootprint: symbolRows.filter((row) => row.footprintIds.length > 0).length,
    withoutFootprint: symbolRows.filter((row) => row.footprintIds.length === 0).length,
  };
  writeJson(join(ROOT, 'SYMBOL_CATALOG.json'), {
    schemaVersion: '1.0.0',
    module: `@notreda/pcb-schematic ${MODULE_VERSION}`,
    generatedBy: 'npm run catalogs (scripts/build-catalogs.ts)',
    verificationLegend: {
      generic: 'No manufacturer-specific pin mapping (resistor, generic diode, ideal source ...). Nothing to verify.',
      datasheet: 'Every pin number / function was compared with the cited manufacturer document on 2026-12-02. Counts as "validated".',
      unverified: 'Pin mapping entered from engineering knowledge and NOT re-checked. Must be reviewed before use on a real board.',
    },
    counts: symbolCounts,
    symbols: symbolRows,
  });

  // -- footprints ----------------------------------------------------------------
  const footprintDir = join(ROOT, 'assets', 'footprints');
  rmSync(footprintDir, { recursive: true, force: true });
  mkdirSync(footprintDir, { recursive: true });
  const footprintRows = footprints
    .list()
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((footprint) => {
      if (!footprintIsValid(footprint)) {
        throw new Error(`Footprint "${footprint.id}" does not match contracts/footprint.schema.json: ${ajv.errorsText(validateFootprint.errors)}`);
      }
      writeJson(join(footprintDir, fileName(footprint.id)), footprint);
      const drills = [...new Set(footprint.pads.filter((pad) => pad.drill).map((pad) => pad.drill?.diameter))];
      return {
        id: footprint.id,
        name: footprint.name,
        packageName: footprint.packageName,
        mounting: footprint.mounting,
        padCount: footprint.pads.length,
        padNumbers: [...new Set(footprint.pads.map((pad) => pad.number).filter((number) => number !== ''))],
        pads: footprint.pads.map((pad) => ({ number: pad.number, type: pad.type, shape: pad.shape, x: pad.x, y: pad.y, width: pad.width, height: pad.height, drill: pad.drill?.diameter ?? null })),
        drillDiametersMm: drills,
        courtyard: footprint.courtyard,
        origin: footprint.origin,
        orientation: footprint.orientation,
        body: footprint.body,
        model: footprint.model ?? null,
        compatibleComponents: footprint.compatibleComponents,
        usedByComponents: symbolRows.filter((row) => row.footprintIds.includes(footprint.id)).map((row) => row.componentDefinitionId),
        verification: footprint.verification,
        file: `assets/footprints/${fileName(footprint.id)}`,
      };
    });
  writeJson(join(footprintDir, 'index.json'), footprintRows.map((row) => ({ id: row.id, file: row.file.replace('assets/footprints/', '') })));
  writeJson(join(ROOT, 'FOOTPRINT_CATALOG.json'), {
    schemaVersion: '1.0.0',
    module: `@notreda/pcb-schematic ${MODULE_VERSION}`,
    generatedBy: 'npm run catalogs (scripts/build-catalogs.ts)',
    verificationLegend: {
      verified: 'Pad positions, pad sizes and hole diameters were compared with the cited manufacturer / standard documents on 2026-12-02. Counts as "validated". This is a document check, not a statement about a specific manufacturer process.',
      unverified: 'Entered from engineering knowledge and NOT re-checked against a drawing. A board that uses it is reported as "blocked" by the export report.',
    },
    counts: {
      available: footprintRows.length,
      verified: footprintRows.filter((row) => row.verification.status === 'verified').length,
      unverified: footprintRows.filter((row) => row.verification.status === 'unverified').length,
      throughHole: footprintRows.filter((row) => row.mounting === 'through_hole').length,
      smd: footprintRows.filter((row) => row.mounting === 'smd').length,
      withGlbModelReference: footprintRows.filter((row) => row.model !== null).length,
    },
    footprints: footprintRows,
  });

  // -- procedural test model -----------------------------------------------------
  const modelDir = join(ROOT, 'assets', 'test-models');
  mkdirSync(modelDir, { recursive: true });
  const dip8 = footprints.get('dip8');
  if (!dip8) {
    throw new Error('The footprint library has no "dip8" footprint for the test asset');
  }
  const dipBody = dip8.body;
  const glb = buildTestGlb(testDip8Boxes(dipBody), {
    testAsset: true,
    units: 'metres',
    axes: '+X = footprint +X, +Y = up, +Z = footprint +Y',
    origin: 'footprint origin on the board surface',
    note: 'Procedural TEST asset of @notreda/pcb-schematic. Not a product model; the real component models are owned by @notreda/components.',
  });
  writeFileSync(join(modelDir, 'test-dip8.glb'), glb);
  writeFileSync(
    join(modelDir, 'README.md'),
    [
      '# Procedural test models',
      '',
      '`test-dip8.glb` is generated by `npm run catalogs` (scripts/build-catalogs.ts) with a minimal built-in GLB writer.',
      `It is a TEST asset: a plain box with the body dimensions of the \`dip8\` footprint (${dipBody.width} × ${dipBody.length} mm, top ${dipBody.height} mm above the board, ${dipBody.standoff ?? 0} mm standoff)`,
      'and a small raised marker next to pin 1. It exists only to exercise and test the GLB loading and alignment path of the',
      '3D PCB viewer. It is not a component model and must not be shipped as one.',
      '',
      '| Property | Value |',
      '| --- | --- |',
      '| Format | glTF 2.0 binary (GLB) |',
      '| Units | metres |',
      '| Axes | +X = footprint +X, +Y = up, +Z = footprint +Y |',
      '| Origin | footprint origin on the board surface |',
      '| Node names | `NOTREDA_TEST_ASSET_dip8_body`, `NOTREDA_TEST_ASSET_dip8_pin1_marker` |',
      '| Licence | generated by this project; no third-party content |',
      '',
    ].join('\n'),
    'utf8',
  );

  // -- provenance ----------------------------------------------------------------
  const CHECKED_ON = '2026-12-02';
  writeJson(join(ROOT, 'ASSET_PROVENANCE.json'), {
    schemaVersion: '1.0.0',
    module: `@notreda/pcb-schematic ${MODULE_VERSION}`,
    generatedBy: 'npm run catalogs (scripts/build-catalogs.ts)',
    checkedOn: CHECKED_ON,
    summary: {
      symbols: symbolCounts,
      footprints: {
        available: footprintRows.length,
        verified: footprintRows.filter((row) => row.verification.status === 'verified').length,
        unverified: footprintRows.filter((row) => row.verification.status === 'unverified').length,
      },
    },
    statements: [
      'Every symbol drawing, footprint definition, icon and the stroke font in this package was created for this project. No file of another schematic or footprint library, of an EDA program or of a manufacturer CAD download was copied or converted.',
      'Pin functions and package dimensions are facts taken from the public documents cited per entry. The cited documents themselves are not redistributed.',
      'Part numbers and product names (for example NE555, LM358, Arduino, ESP32, STM32) are used only to identify compatible parts and remain trademarks of their owners. No affiliation or endorsement is implied.',
      'An entry counts as validated only with status "datasheet" (symbols) or "verified" (footprints). That is a comparison with the cited document made on the date above, not a statement about a specific manufacturer, second source or production process.',
      'Entries with status "unverified" were entered from engineering knowledge and must be reviewed before they are used on a real board; the manufacturing export reports a board that uses an unverified footprint as "blocked".',
    ],
    originalWork: [
      { item: 'Schematic symbol graphics', where: 'src/symbols (builders.ts, library/*.ts), exported to assets/symbols/*.json', origin: 'Original vector geometry that follows common schematic drawing conventions (IEC / ANSI style outlines).' },
      { item: 'Footprint geometry', where: 'src/footprints (builders.ts, library.ts), exported to assets/footprints/*.json', origin: 'Original definitions computed from the dimensions in the documents cited per footprint.' },
      { item: 'Stroke font for silkscreen text', where: 'src/geometry/strokeFont.ts', origin: 'Original single-stroke glyphs (ASCII and Turkish letters).' },
      { item: 'User interface icons and stylesheet', where: 'src/ui/kit.tsx, src/ui/notreda-eda.css', origin: 'Original SVG paths and CSS.' },
      { item: 'Example projects', where: 'scripts/examples/definitions.ts, examples/', origin: 'Original circuits and boards, generated by npm run examples.' },
      { item: 'Procedural 3D placeholder bodies', where: 'src/viewer3d/buildPcbScene.ts', origin: 'Generated geometry (boxes, cylinders) from FootprintDefinition.body; not component models.' },
    ],
    testAssets: [
      {
        file: 'assets/test-models/test-dip8.glb',
        origin: 'Generated by scripts/build-catalogs.ts with a built-in glTF 2.0 binary writer from the body dimensions of the dip8 footprint.',
        purpose: 'TEST asset for the GLB loading and alignment path of the 3D viewer. Not a component model.',
        validation: 'Parsed with the GLTFLoader of three.js in tests/viewer3d.test.ts and loaded in the Electron end-to-end run.',
        thirdPartyContent: false,
      },
    ],
    testFixtures: [
      { file: 'tests/fixtures/geometry-reference.json', origin: `Reference distances and areas computed with Python 3 and Shapely (GEOS) on ${CHECKED_ON}; independent of the TypeScript geometry code.` },
      { file: 'tests/fixtures/datasheet-pinouts.json', origin: 'Pin number to function tables transcribed from the manufacturer documents cited in src/symbols/verification.ts.' },
      { file: 'tests/fixtures/package-reference.json', origin: 'Nominal package dimensions from the standards and manufacturer drawings named inside the file.' },
    ],
    formatSpecifications: [
      {
        format: 'Gerber (RS-274X with X2 attributes)',
        document: 'Ucamco, The Gerber Layer Format Specification, revision 2026.05',
        url: 'https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf',
        consultedOn: CHECKED_ON,
        usedBy: 'src/export/gerber',
      },
      {
        format: 'NC drill (XNC subset of Excellon)',
        document: 'Ucamco, The XNC Format Specification, revision 2021.11',
        url: 'https://www.ucamco.com/files/downloads/file_en/452/xnc-format-specification-revision-2021-11_en.pdf',
        consultedOn: CHECKED_ON,
        usedBy: 'src/export/excellon',
      },
      {
        format: 'glTF 2.0 binary (GLB)',
        document: 'Khronos Group glTF 2.0',
        consultedOn: null,
        usedBy: 'scripts/build-catalogs.ts (test asset writer); files are read with the GLTFLoader of three.js',
        note: 'The writer covers only what the test asset needs (one buffer, positions, normals, indices, node names).',
      },
    ],
    symbols: symbolRows.map((row) => ({
      id: row.id,
      file: row.file,
      status: row.verification.status,
      countsAsValidated: row.verification.status === 'datasheet',
      graphics: 'original',
      pinMappingSources: row.verification.sources,
      note: row.verification.note ?? null,
    })),
    footprints: footprintRows.map((row) => ({
      id: row.id,
      file: row.file,
      packageName: row.packageName,
      status: row.verification.status,
      countsAsValidated: row.verification.status === 'verified',
      geometry: 'original',
      dimensionSources: row.verification.sources,
      note: row.verification.note ?? null,
    })),
    thirdPartySoftware: 'See LICENSE_NOTICES.md.',
  });

  console.log(`symbols: ${JSON.stringify(symbolCounts)}`);
  console.log(`footprints: ${footprintRows.length} (${footprintRows.filter((row) => row.verification.status === 'verified').length} verified)`);
  console.log(`test model: ${glb.byteLength} bytes`);
}

// Only run when executed directly (the tests import buildTestGlb).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
