import type { BufferGeometry } from 'three';
import { generateBreadboardDefinition, generateBreadboardLayout } from '../../breadboard/breadboardGenerator';
import type { BreadboardSpec } from '../../breadboard/breadboardGenerator';
import { TEST_BREADBOARD_SPECS } from '../../breadboard/breadboardModels';
import type { CollisionBox, ComponentDefinition, PinDefinition, Vec3 } from '../../shared/contract';
import { roundLength } from '../../shared/math';
import type { GlbMaterial } from '../glb/GlbWriter';
import { PartBuilder } from './MeshBuilder';

/**
 * TEMPORARY ENGINEERING TEST ASSETS - original procedural models.
 *
 * These few components exist only so that @notreda/engine3d can be built, demonstrated and
 * tested without the component library of PC 3. They are intentionally simple, they are not
 * part of the final library and they must be replaced by the Blender assets of
 * @notreda/components during integration.
 *
 * Every asset is described by (a) an explicit component definition - pins, internal
 * connection groups, bounds, placement rules - and (b) a geometry builder. The GLB files in
 * `assets/test/models` are generated from the builders by `npm run assets:generate`.
 */

/** Detail level of a generated model: 0 = full detail, 1 = reduced (used as LOD 1). */
export type DetailLevel = 0 | 1;

export interface TestAssetGeometry {
  /** Static geometry per material key. */
  body: Map<string, BufferGeometry>;
  /** Named nodes that are driven by visual bindings. Only built for detail level 0. */
  dynamicNodes: Array<{ name: string; parts: Map<string, BufferGeometry> }>;
}

export interface TestAsset {
  definition: ComponentDefinition;
  /** Materials for keys other than the standard surfaces. */
  customMaterials: Record<string, GlbMaterial>;
  build(detail: DetailLevel): TestAssetGeometry;
}

/** Standard surface materials shared by all test assets. Colour comes from vertex colours. */
export const STANDARD_SURFACES: Readonly<Record<string, GlbMaterial>> = {
  plastic: { name: 'notreda_plastic_matte', baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.62 },
  gloss: { name: 'notreda_plastic_gloss', baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.26 },
  metal: { name: 'notreda_metal', baseColorFactor: [1, 1, 1, 1], metallicFactor: 1, roughnessFactor: 0.34 },
  pcb: { name: 'notreda_pcb', baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.05, roughnessFactor: 0.5 },
};

const LED_LENS_MATERIAL: GlbMaterial = {
  name: 'notreda_led_lens',
  baseColorFactor: [1, 1, 1, 1],
  metallicFactor: 0,
  roughnessFactor: 0.18,
};

const TIN = '#c9cbcf';
const GOLD = '#c8a24a';
const PITCH = 2.54;
const SEATED_LEAD_DEPTH = 6;

function v(x: number, y: number, z: number): Vec3 {
  return { x: roundLength(x), y: roundLength(y), z: roundLength(z) };
}

function collisionBox(role: 'body' | 'pin', min: Vec3, max: Vec3, id?: string): CollisionBox {
  const box: CollisionBox = { role, min, max };
  if (id) {
    box.id = id;
  }
  return box;
}

function plugPin(id: string, name: string, label: string, position: Vec3, extra: Partial<PinDefinition> = {}): PinDefinition {
  return {
    id,
    name,
    label,
    contact: 'lead',
    electricalType: 'passive',
    position,
    direction: v(0, -1, 0),
    wireAnchor: v(position.x, position.y + 1.2, position.z),
    anchorNode: `pin_${id}`,
    ...extra,
  };
}

// ---------------------------------------------------------------------------------------------
// Breadboards
// ---------------------------------------------------------------------------------------------

function buildBreadboardGeometry(spec: BreadboardSpec, detail: DetailLevel): TestAssetGeometry {
  const layout = generateBreadboardLayout(spec);
  const { length, width, height } = spec.body;
  const builder = new PartBuilder();
  const top = height;
  const BODY = '#e9e7df';
  const PRINT = '#77746c';
  const RED = '#c53a30';
  const BLUE = '#2f5fb3';

  builder.box('plastic', BODY, [length, height, width], [0, height / 2, 0]);
  builder.rect('plastic', '#cbc8be', [length - 4, 2.6], [0, top + 0.02, 0]);

  for (const hole of layout.holes) {
    if (detail === 0) {
      builder.rect('plastic', '#d3d0c6', [1.7, 1.7], [hole.x, top + 0.02, hole.z]);
    }
    builder.rect('plastic', '#19191b', [1.05, 1.05], [hole.x, top + 0.04, hole.z]);
  }

  if (spec.rails) {
    const railHoles = layout.holes.filter((hole) => hole.row === 'TP');
    const firstX = Math.min(...railHoles.map((hole) => hole.x));
    const lastX = Math.max(...railHoles.map((hole) => hole.x));
    const lineLength = lastX - firstX + 3;
    const lineCenter = (firstX + lastX) / 2;
    const lines: Array<[string, number]> = [
      [RED, (layout.railZ.TP as number) - 1.5],
      [BLUE, (layout.railZ.TN as number) + 1.5],
      [RED, (layout.railZ.BP as number) - 1.5],
      [BLUE, (layout.railZ.BN as number) + 1.5],
    ];
    for (const [color, z] of lines) {
      builder.rect('plastic', color, [lineLength, 0.45], [lineCenter, top + 0.02, z]);
    }
    if (detail === 0) {
      for (const code of ['TP', 'TN', 'BP', 'BN'] as const) {
        const sign = code.endsWith('P') ? '+' : '-';
        const color = code.endsWith('P') ? RED : BLUE;
        for (const x of [firstX - 3.3, lastX + 3.3]) {
          builder.text('plastic', color, sign, { origin: [x, top + 0.03, layout.railZ[code] as number], pixel: 0.4 });
        }
      }
    }
  }

  if (detail === 0) {
    const nearOuter = layout.rowZ[layout.rowLetters[0] as string] as number;
    const farOuter = layout.rowZ[layout.rowLetters[layout.rowLetters.length - 1] as string] as number;
    const firstColumnX = (1 - (spec.columns + 1) / 2) * spec.pitch;
    const lastColumnX = (spec.columns - (spec.columns + 1) / 2) * spec.pitch;
    for (let column = 1; column <= spec.columns; column += 1) {
      if (column !== 1 && column % 5 !== 0) {
        continue;
      }
      const x = (column - (spec.columns + 1) / 2) * spec.pitch;
      for (const z of [nearOuter + 2.25, farOuter - 2.25]) {
        builder.text('plastic', PRINT, String(column), { origin: [x, top + 0.03, z], pixel: 0.3 });
      }
    }
    for (const letter of layout.rowLetters) {
      for (const x of [firstColumnX - 2.4, lastColumnX + 2.4]) {
        builder.text('plastic', PRINT, letter, { origin: [x, top + 0.03, layout.rowZ[letter] as number], pixel: 0.3 });
      }
    }
  }

  return { body: builder.build(), dynamicNodes: [] };
}

function breadboardAsset(spec: BreadboardSpec): TestAsset {
  return {
    definition: generateBreadboardDefinition(spec),
    customMaterials: {},
    build: (detail) => buildBreadboardGeometry(spec, detail),
  };
}

// ---------------------------------------------------------------------------------------------
// Resistor (axial, leads formed for 10.16 mm pitch)
// ---------------------------------------------------------------------------------------------

const RESISTOR_HALF_PITCH = 2 * PITCH;
const RESISTOR_AXIS_Y = 2.2;

function resistorAsset(): TestAsset {
  const definition: ComponentDefinition = {
    id: 'notreda.test.resistor-axial',
    version: '1.0.0',
    name: 'Direnç 220 Ω (test)',
    names: { tr: 'Direnç 220 Ω (test)', en: 'Resistor 220 Ω (test)' },
    category: 'passive',
    description: 'Geçici mühendislik test varlığı. Eksenel direnç, bacak aralığı 10,16 mm.',
    designatorPrefix: 'R',
    asset: { uri: 'test/models/resistor-axial.glb', format: 'glb', units: 'm', lodDistances: [350] },
    dimensions: v(10.76, 9.47, 2.54),
    bounds: { min: v(-5.38, -SEATED_LEAD_DEPTH, -1.27), max: v(5.38, 3.47, 1.27) },
    collision: [
      collisionBox('body', v(-5.38, 0.95, -1.27), v(5.38, 3.47, 1.27), 'body'),
      collisionBox('pin', v(-5.38, -SEATED_LEAD_DEPTH, -0.3), v(-4.78, 0.95, 0.3), 'lead-1'),
      collisionBox('pin', v(4.78, -SEATED_LEAD_DEPTH, -0.3), v(5.38, 0.95, 0.3), 'lead-2'),
    ],
    pins: [
      plugPin('1', 'Uç 1', '1', v(-RESISTOR_HALF_PITCH, 0, 0)),
      plugPin('2', 'Uç 2', '2', v(RESISTOR_HALF_PITCH, 0, 0)),
    ],
    placement: { mounting: 'through-hole', rotationStep: 90, restHeight: SEATED_LEAD_DEPTH },
    defaultProperties: { resistance: 220 },
    simulationModel: 'resistor',
    schematicSymbol: 'resistor',
    temporaryTestAsset: true,
  };

  const build = (detail: DetailLevel): TestAssetGeometry => {
    const builder = new PartBuilder();
    const segments = detail === 0 ? 20 : 8;
    const BODY = '#d9c49c';
    builder.cylinder('plastic', BODY, { radius: 1.08, height: 4.2, center: [0, RESISTOR_AXIS_Y, 0], axis: 'x', segments });
    for (const x of [-2.5, 2.5]) {
      builder.cylinder('plastic', BODY, { radius: 1.25, height: 1.3, center: [x, RESISTOR_AXIS_Y, 0], axis: 'x', segments });
    }
    // Colour code for 220 ohm, 5 %: red, red, brown, gold.
    const bands: Array<[number, number, string]> = [
      [-2.5, 1.27, '#c0271d'],
      [-1.15, 1.1, '#c0271d'],
      [0.05, 1.1, '#6b3a1e'],
      [2.5, 1.27, '#c9a23c'],
    ];
    for (const [x, radius, color] of bands) {
      builder.cylinder('plastic', color, {
        radius,
        height: 0.5,
        center: [x, RESISTOR_AXIS_Y, 0],
        axis: 'x',
        segments,
        openEnded: true,
      });
    }
    const leadSegments = detail === 0 ? 8 : 5;
    for (const side of [-1, 1]) {
      builder.lead(
        'metal',
        TIN,
        [
          [side * 3.1, RESISTOR_AXIS_Y, 0],
          [side * RESISTOR_HALF_PITCH, RESISTOR_AXIS_Y, 0],
          [side * RESISTOR_HALF_PITCH, -SEATED_LEAD_DEPTH, 0],
        ],
        0.3,
        leadSegments,
      );
    }
    return { body: builder.build(), dynamicNodes: [] };
  };

  return { definition, customMaterials: {}, build };
}

// ---------------------------------------------------------------------------------------------
// LED, 5 mm round
// ---------------------------------------------------------------------------------------------

function ledAsset(variant: 'red' | 'green'): TestAsset {
  const palette = {
    red: { lens: '#cf2a21', glow: '#ff3b2f', tr: 'Kırmızı', en: 'Red', forwardVoltage: 2.0 },
    green: { lens: '#2aa84b', glow: '#3dff72', tr: 'Yeşil', en: 'Green', forwardVoltage: 2.2 },
  }[variant];
  const half = PITCH / 2;
  const definition: ComponentDefinition = {
    id: `notreda.test.led-5mm-${variant}`,
    version: '1.0.0',
    name: `LED 5 mm ${palette.tr} (test)`,
    names: { tr: `LED 5 mm ${palette.tr} (test)`, en: `LED 5 mm ${palette.en} (test)` },
    category: 'optoelectronic',
    description: 'Geçici mühendislik test varlığı. Anot (A) ve katot (K) bacakları 2,54 mm aralıklıdır.',
    designatorPrefix: 'D',
    asset: { uri: `test/models/led-5mm-${variant}.glb`, format: 'glb', units: 'm', lodDistances: [350] },
    dimensions: v(5.8, 15.2, 5.8),
    bounds: { min: v(-2.9, -SEATED_LEAD_DEPTH, -2.9), max: v(2.9, 9.2, 2.9) },
    collision: [
      collisionBox('body', v(-2.9, 0.6, -2.9), v(2.9, 9.2, 2.9), 'body'),
      collisionBox('pin', v(-half - 0.3, -SEATED_LEAD_DEPTH, -0.3), v(-half + 0.3, 0.6, 0.3), 'lead-A'),
      collisionBox('pin', v(half - 0.3, -SEATED_LEAD_DEPTH, -0.3), v(half + 0.3, 0.6, 0.3), 'lead-K'),
    ],
    pins: [
      plugPin('A', 'Anot (+)', 'A', v(-half, 0, 0), { wireAnchor: v(-half, 0.3, 0) }),
      plugPin('K', 'Katot (-)', 'K', v(half, 0, 0), { wireAnchor: v(half, 0.3, 0) }),
    ],
    placement: { mounting: 'through-hole', rotationStep: 90, restHeight: SEATED_LEAD_DEPTH },
    visualBindings: [
      { id: 'glow', kind: 'emissive', node: 'lens', channel: 'brightness', color: palette.glow, maxIntensity: 2.4 },
    ],
    defaultProperties: { color: variant, forwardVoltage: palette.forwardVoltage },
    simulationModel: 'led',
    schematicSymbol: 'led',
    temporaryTestAsset: true,
  };

  const build = (detail: DetailLevel): TestAssetGeometry => {
    const segments = detail === 0 ? 24 : 10;
    const body = new PartBuilder();
    for (const x of [-half, half]) {
      body.cylinder('metal', TIN, {
        radius: 0.28,
        height: SEATED_LEAD_DEPTH + 0.7,
        center: [x, (0.7 - SEATED_LEAD_DEPTH) / 2, 0],
        segments: detail === 0 ? 8 : 5,
      });
    }
    const lens = new PartBuilder();
    lens.cylinder('led_lens', palette.lens, { radius: 2.9, height: 1, center: [0, 1.1, 0], segments });
    lens.cylinder('led_lens', palette.lens, { radius: 2.5, height: 5.1, center: [0, 4.15, 0], segments, openEnded: true });
    lens.sphere('led_lens', palette.lens, {
      radius: 2.5,
      center: [0, 6.7, 0],
      widthSegments: segments,
      heightSegments: detail === 0 ? 8 : 4,
      thetaStart: 0,
      thetaLength: Math.PI / 2,
    });
    return { body: body.build(), dynamicNodes: [{ name: 'lens', parts: lens.build() }] };
  };

  return { definition, customMaterials: { led_lens: LED_LENS_MATERIAL }, build };
}

// ---------------------------------------------------------------------------------------------
// Electrolytic capacitor, radial
// ---------------------------------------------------------------------------------------------

function capacitorAsset(): TestAsset {
  const half = PITCH / 2;
  const definition: ComponentDefinition = {
    id: 'notreda.test.capacitor-electrolytic',
    version: '1.0.0',
    name: 'Elektrolitik kondansatör 100 µF (test)',
    names: { tr: 'Elektrolitik kondansatör 100 µF (test)', en: 'Electrolytic capacitor 100 µF (test)' },
    category: 'passive',
    description: 'Geçici mühendislik test varlığı. Açık renkli şerit eksi (-) bacağı gösterir.',
    designatorPrefix: 'C',
    asset: { uri: 'test/models/capacitor-electrolytic.glb', format: 'glb', units: 'm', lodDistances: [350] },
    dimensions: v(6.4, 17.35, 6.4),
    bounds: { min: v(-3.2, -SEATED_LEAD_DEPTH, -3.2), max: v(3.2, 11.35, 3.2) },
    collision: [
      collisionBox('body', v(-3.2, 0, -3.2), v(3.2, 11.35, 3.2), 'body'),
      collisionBox('pin', v(-half - 0.3, -SEATED_LEAD_DEPTH, -0.3), v(-half + 0.3, 0, 0.3), 'lead-P'),
      collisionBox('pin', v(half - 0.3, -SEATED_LEAD_DEPTH, -0.3), v(half + 0.3, 0, 0.3), 'lead-N'),
    ],
    pins: [
      plugPin('P', 'Artı (+)', '+', v(-half, 0, 0), { wireAnchor: v(-half, -1.5, 0) }),
      plugPin('N', 'Eksi (-)', '-', v(half, 0, 0), { wireAnchor: v(half, -1.5, 0) }),
    ],
    placement: { mounting: 'through-hole', rotationStep: 90, restHeight: SEATED_LEAD_DEPTH },
    defaultProperties: { capacitance: 0.0001, ratedVoltage: 25 },
    simulationModel: 'capacitor-polarized',
    schematicSymbol: 'capacitor-polarized',
    temporaryTestAsset: true,
  };

  const build = (detail: DetailLevel): TestAssetGeometry => {
    const segments = detail === 0 ? 24 : 10;
    const builder = new PartBuilder();
    builder.cylinder('plastic', '#26272a', { radius: 3.0, height: 0.3, center: [0, 0.15, 0], segments });
    builder.cylinder('gloss', '#1c2b4d', { radius: 3.15, height: 11, center: [0, 5.8, 0], segments });
    builder.cylinder('gloss', '#c9cfd9', {
      radius: 3.18,
      height: 9.4,
      center: [0, 5.8, 0],
      segments: detail === 0 ? 6 : 3,
      openEnded: true,
      thetaStart: Math.PI / 2 - 0.42,
      thetaLength: 0.84,
    });
    builder.cylinder('metal', '#b9bcc0', { radius: 2.85, height: 0.05, center: [0, 11.325, 0], segments });
    for (const x of [-half, half]) {
      builder.cylinder('metal', TIN, {
        radius: 0.25,
        height: SEATED_LEAD_DEPTH + 0.3,
        center: [x, (0.3 - SEATED_LEAD_DEPTH) / 2, 0],
        segments: detail === 0 ? 8 : 5,
      });
    }
    return { body: builder.build(), dynamicNodes: [] };
  };

  return { definition, customMaterials: {}, build };
}

// ---------------------------------------------------------------------------------------------
// Tactile push button, 6 x 6 mm, four pins
// ---------------------------------------------------------------------------------------------

function pushButtonAsset(): TestAsset {
  const legX = PITCH;
  const legZ = 1.5 * PITCH;
  const legDepth = 3.5;
  const legs: Array<[string, number, number]> = [
    ['1', -legX, legZ],
    ['2', -legX, -legZ],
    ['3', legX, legZ],
    ['4', legX, -legZ],
  ];
  const definition: ComponentDefinition = {
    id: 'notreda.test.push-button-6mm',
    version: '1.0.0',
    name: 'Buton 6x6 mm (test)',
    names: { tr: 'Buton 6x6 mm (test)', en: 'Push button 6x6 mm (test)' },
    category: 'switch',
    description:
      'Geçici mühendislik test varlığı. 1-2 ve 3-4 bacakları gövde içinde bağlıdır; butona basılınca iki grup birleşir.',
    designatorPrefix: 'SW',
    asset: { uri: 'test/models/push-button-6mm.glb', format: 'glb', units: 'm', lodDistances: [350] },
    dimensions: v(6.1, 8.5, 8.32),
    bounds: { min: v(-3.05, -legDepth, -4.16), max: v(3.05, 5, 4.16) },
    collision: [
      collisionBox('body', v(-3.05, 0, -3.05), v(3.05, 5, 3.05), 'body'),
      ...legs.map(([id, x, z]) =>
        collisionBox('pin', v(x - 0.35, -legDepth, Math.min(z, Math.sign(z) * 3.05) - (z > 0 ? 0 : 0.35)), v(x + 0.35, 1.3, Math.max(z, Math.sign(z) * 3.05) + (z > 0 ? 0.35 : 0)), `leg-${id}`),
      ),
    ],
    pins: legs.map(([id, x, z]) =>
      plugPin(id, `Bacak ${id}`, id, v(x, 0, z), { wireAnchor: v(x, 0.6, z + Math.sign(z) * 0.4) }),
    ),
    connectionGroups: [
      { id: 'A', name: 'Kontak A (1-2)', pinIds: ['1', '2'] },
      { id: 'B', name: 'Kontak B (3-4)', pinIds: ['3', '4'] },
    ],
    placement: { mounting: 'through-hole', rotationStep: 90, restHeight: legDepth },
    visualBindings: [
      { id: 'press', kind: 'translate', node: 'plunger', channel: 'closed', axis: v(0, -1, 0), distance: 0.35 },
    ],
    simulationModel: 'switch-spst-momentary',
    schematicSymbol: 'switch-push',
    temporaryTestAsset: true,
  };

  const build = (detail: DetailLevel): TestAssetGeometry => {
    const builder = new PartBuilder();
    builder.box('plastic', '#202124', [6, 3.4, 6], [0, 1.7, 0]);
    builder.box('metal', '#b3b6bb', [6.1, 0.3, 6.1], [0, 3.55, 0]);
    for (const [, x, z] of legs) {
      const side = Math.sign(z);
      builder.box('metal', TIN, [0.7, 0.3, 0.95], [x, 1.1, side * 3.4]);
      builder.box('metal', TIN, [0.7, 1.25 + legDepth, 0.3], [x, (1.25 - legDepth) / 2, z]);
    }
    const plunger = new PartBuilder();
    plunger.cylinder('plastic', '#141416', { radius: 1.75, height: 1.3, center: [0, 4.35, 0], segments: detail === 0 ? 20 : 10 });
    return { body: builder.build(), dynamicNodes: [{ name: 'plunger', parts: plunger.build() }] };
  };

  return { definition, customMaterials: {}, build };
}

// ---------------------------------------------------------------------------------------------
// Arduino-compatible development board (UNO form factor)
// ---------------------------------------------------------------------------------------------

const BOARD_LENGTH = 68.58;
const BOARD_WIDTH = 53.34;
const BOARD_BOTTOM = 1.8;
const BOARD_TOP = 3.4;
const HEADER_TOP = 11.9;

/** Converts board coordinates in mils (origin at the near-left corner) to local millimetres. */
function boardX(mil: number): number {
  return roundLength(mil * 0.0254 - BOARD_LENGTH / 2);
}

function boardZ(mil: number): number {
  return roundLength(BOARD_WIDTH / 2 - mil * 0.0254);
}

interface HeaderPinSpec {
  id: string;
  name: string;
  label: string;
  xMil: number;
  electricalType: PinDefinition['electricalType'];
}

function headerRow(ids: Array<[string, string, string, PinDefinition['electricalType']]>, startMil: number, stepMil: number): HeaderPinSpec[] {
  return ids.map(([id, name, label, electricalType], index) => ({
    id,
    name,
    label,
    xMil: startMil + index * stepMil,
    electricalType,
  }));
}

const DIGITAL_LOW = headerRow(
  [
    ['D0', 'Dijital 0 (RX)', '0', 'bidirectional'],
    ['D1', 'Dijital 1 (TX)', '1', 'bidirectional'],
    ['D2', 'Dijital 2', '2', 'bidirectional'],
    ['D3', 'Dijital 3 (PWM)', '3', 'bidirectional'],
    ['D4', 'Dijital 4', '4', 'bidirectional'],
    ['D5', 'Dijital 5 (PWM)', '5', 'bidirectional'],
    ['D6', 'Dijital 6 (PWM)', '6', 'bidirectional'],
    ['D7', 'Dijital 7', '7', 'bidirectional'],
  ],
  2500,
  -100,
);

const DIGITAL_HIGH = headerRow(
  [
    ['D8', 'Dijital 8', '8', 'bidirectional'],
    ['D9', 'Dijital 9 (PWM)', '9', 'bidirectional'],
    ['D10', 'Dijital 10 (PWM)', '10', 'bidirectional'],
    ['D11', 'Dijital 11 (PWM)', '11', 'bidirectional'],
    ['D12', 'Dijital 12', '12', 'bidirectional'],
    ['D13', 'Dijital 13', '13', 'bidirectional'],
    ['GND1', 'Toprak (GND)', 'GND', 'ground'],
    ['AREF', 'Analog referans', 'AREF', 'input'],
    ['SDA', 'I2C veri (SDA)', 'SDA', 'bidirectional'],
    ['SCL', 'I2C saat (SCL)', 'SCL', 'bidirectional'],
  ],
  1640,
  -100,
);

const POWER = headerRow(
  [
    ['NC', 'Bağlı değil', 'NC', 'unspecified'],
    ['IOREF', 'G/Ç referans gerilimi', 'IOREF', 'power'],
    ['RESET', 'Reset', 'RST', 'input'],
    ['3V3', '3,3 V çıkış', '3V3', 'power'],
    ['5V', '5 V çıkış', '5V', 'power'],
    ['GND2', 'Toprak (GND)', 'GND', 'ground'],
    ['GND3', 'Toprak (GND)', 'GND', 'ground'],
    ['VIN', 'Giriş gerilimi', 'VIN', 'power'],
  ],
  1100,
  100,
);

const ANALOG = headerRow(
  [
    ['A0', 'Analog 0', 'A0', 'bidirectional'],
    ['A1', 'Analog 1', 'A1', 'bidirectional'],
    ['A2', 'Analog 2', 'A2', 'bidirectional'],
    ['A3', 'Analog 3', 'A3', 'bidirectional'],
    ['A4', 'Analog 4 (SDA)', 'A4', 'bidirectional'],
    ['A5', 'Analog 5 (SCL)', 'A5', 'bidirectional'],
  ],
  2000,
  100,
);

const FAR_HEADER_Z = boardZ(2000);
const NEAR_HEADER_Z = boardZ(100);

function headerBounds(row: HeaderPinSpec[], z: number): { min: Vec3; max: Vec3 } {
  const xs = row.map((pin) => boardX(pin.xMil));
  return {
    min: v(Math.min(...xs) - PITCH / 2, BOARD_TOP, z - 1.25),
    max: v(Math.max(...xs) + PITCH / 2, HEADER_TOP, z + 1.25),
  };
}

function arduinoCompatibleAsset(): TestAsset {
  const rows: Array<[HeaderPinSpec[], number]> = [
    [DIGITAL_LOW, FAR_HEADER_Z],
    [DIGITAL_HIGH, FAR_HEADER_Z],
    [POWER, NEAR_HEADER_Z],
    [ANALOG, NEAR_HEADER_Z],
  ];
  const pins: PinDefinition[] = [];
  for (const [row, z] of rows) {
    for (const pin of row) {
      const definition: PinDefinition = {
        id: pin.id,
        name: pin.name,
        label: pin.label,
        contact: 'female-socket',
        position: v(boardX(pin.xMil), HEADER_TOP, z),
        direction: v(0, -1, 0),
      };
      if (pin.electricalType) {
        definition.electricalType = pin.electricalType;
      }
      pins.push(definition);
    }
  }

  const usbBox = { min: v(-40.6, BOARD_TOP, -13.3), max: v(-24.6, 14.3, -1.3) };
  const jackBox = { min: v(-36.1, BOARD_TOP, 13.3), max: v(-22.1, 14.4, 22.3) };
  const chipCenter = { x: boardX(1800), z: boardZ(700) };

  const definition: ComponentDefinition = {
    id: 'notreda.test.arduino-compatible-uno',
    version: '1.0.0',
    name: 'Arduino uyumlu kart (test)',
    names: { tr: 'Arduino uyumlu kart (test)', en: 'Arduino-compatible board (test)' },
    category: 'microcontroller',
    description:
      'Geçici mühendislik test varlığı. UNO biçim ölçülerine sahip özgün, basitleştirilmiş model; resmî bir Arduino ürünü değildir.',
    designatorPrefix: 'U',
    asset: { uri: 'test/models/arduino-compatible-uno.glb', format: 'glb', units: 'm', lodDistances: [800] },
    dimensions: v(74.89, 14.4, BOARD_WIDTH),
    bounds: { min: v(-40.6, 0, -BOARD_WIDTH / 2), max: v(BOARD_LENGTH / 2, 14.4, BOARD_WIDTH / 2) },
    collision: [
      collisionBox('body', v(-BOARD_LENGTH / 2, 0, -BOARD_WIDTH / 2), v(BOARD_LENGTH / 2, BOARD_TOP, BOARD_WIDTH / 2), 'pcb'),
      collisionBox('body', headerBounds(DIGITAL_LOW, FAR_HEADER_Z).min, headerBounds(DIGITAL_LOW, FAR_HEADER_Z).max, 'header-digital-low'),
      collisionBox('body', headerBounds(DIGITAL_HIGH, FAR_HEADER_Z).min, headerBounds(DIGITAL_HIGH, FAR_HEADER_Z).max, 'header-digital-high'),
      collisionBox('body', headerBounds(POWER, NEAR_HEADER_Z).min, headerBounds(POWER, NEAR_HEADER_Z).max, 'header-power'),
      collisionBox('body', headerBounds(ANALOG, NEAR_HEADER_Z).min, headerBounds(ANALOG, NEAR_HEADER_Z).max, 'header-analog'),
      collisionBox('body', usbBox.min, usbBox.max, 'usb'),
      collisionBox('body', jackBox.min, jackBox.max, 'dc-jack'),
      collisionBox('body', v(chipCenter.x - 18.3, BOARD_TOP, chipCenter.z - 4.7), v(chipCenter.x + 18.3, 8.4, chipCenter.z + 4.7), 'mcu'),
    ],
    pins,
    connectionGroups: [
      { id: 'GND', name: 'Toprak', pinIds: ['GND1', 'GND2', 'GND3'] },
      { id: 'I2C-SDA', name: 'SDA / A4', pinIds: ['SDA', 'A4'] },
      { id: 'I2C-SCL', name: 'SCL / A5', pinIds: ['SCL', 'A5'] },
    ],
    placement: { mounting: 'free', rotationStep: 90, allowTilt: false },
    simulationModel: 'arduino-uno-compatible',
    schematicSymbol: 'arduino-uno-compatible',
    temporaryTestAsset: true,
  };

  const build = (detail: DetailLevel): TestAssetGeometry => {
    const builder = new PartBuilder();
    const PCB = '#14606b';
    const SILK = '#e6ecee';
    const BLACK = '#17181a';
    const mountingHoles: Array<[number, number]> = [
      [600, 2000],
      [550, 100],
      [2600, 300],
      [2600, 1400],
    ];

    builder.box('pcb', PCB, [BOARD_LENGTH, BOARD_TOP - BOARD_BOTTOM, BOARD_WIDTH], [0, (BOARD_TOP + BOARD_BOTTOM) / 2, 0]);
    for (const [xMil, yMil] of mountingHoles) {
      builder.cylinder('plastic', '#3a3c40', { radius: 2.2, height: BOARD_BOTTOM, center: [boardX(xMil), BOARD_BOTTOM / 2, boardZ(yMil)], segments: 12 });
      builder.cylinder('plastic', '#0e0e10', { radius: 1.6, height: 0.04, center: [boardX(xMil), BOARD_TOP + 0.02, boardZ(yMil)], segments: 16 });
    }

    // Female headers with their socket openings.
    for (const [row, z] of rows) {
      const bounds = headerBounds(row, z);
      builder.box(
        'plastic',
        BLACK,
        [bounds.max.x - bounds.min.x, HEADER_TOP - BOARD_TOP, 2.5],
        [(bounds.max.x + bounds.min.x) / 2, (HEADER_TOP + BOARD_TOP) / 2, z],
      );
      for (const pin of row) {
        builder.rect('metal', '#5d5f63', [1.0, 1.0], [boardX(pin.xMil), HEADER_TOP + 0.02, z]);
        builder.rect('plastic', '#050506', [0.62, 0.62], [boardX(pin.xMil), HEADER_TOP + 0.04, z]);
      }
    }

    // USB-B receptacle and DC barrel jack.
    builder.box(
      'metal',
      '#bfc2c7',
      [usbBox.max.x - usbBox.min.x, usbBox.max.y - usbBox.min.y, usbBox.max.z - usbBox.min.z],
      [(usbBox.max.x + usbBox.min.x) / 2, (usbBox.max.y + usbBox.min.y) / 2, (usbBox.max.z + usbBox.min.z) / 2],
    );
    builder.box(
      'plastic',
      BLACK,
      [jackBox.max.x - jackBox.min.x, jackBox.max.y - jackBox.min.y, jackBox.max.z - jackBox.min.z],
      [(jackBox.max.x + jackBox.min.x) / 2, (jackBox.max.y + jackBox.min.y) / 2, (jackBox.max.z + jackBox.min.z) / 2],
    );

    // Microcontroller in a DIP socket.
    builder.box('plastic', '#2b2c30', [36.6, 1.6, 9.4], [chipCenter.x, BOARD_TOP + 0.8, chipCenter.z]);
    builder.box('plastic', '#131315', [35.4, 3.3, 7.2], [chipCenter.x, BOARD_TOP + 3.25, chipCenter.z]);

    if (detail === 0) {
      for (let index = 0; index < 14; index += 1) {
        const x = chipCenter.x + (index - 6.5) * PITCH;
        for (const side of [-1, 1]) {
          builder.box('metal', TIN, [0.5, 2.4, 0.3], [x, BOARD_TOP + 2.2, chipCenter.z + side * 3.78]);
        }
      }
      builder.cylinder('plastic', '#4a4c50', { radius: 0.6, height: 0.03, center: [chipCenter.x - 16.2, BOARD_TOP + 4.92, chipCenter.z + 2.2], segments: 12 });
      builder.text('plastic', '#8a8d92', 'MCU', { origin: [chipCenter.x, BOARD_TOP + 4.92, chipCenter.z], pixel: 0.45 });

      // Reset button.
      builder.box('metal', '#b8bbc0', [6, 3.4, 6], [-29.5, BOARD_TOP + 1.7, -21.5]);
      builder.cylinder('plastic', '#7a2a22', { radius: 1.6, height: 1, center: [-29.5, BOARD_TOP + 3.9, -21.5], segments: 16 });

      // Electrolytic capacitors, regulator, crystal, interface chip.
      for (const x of [-16.5, -9.3]) {
        builder.cylinder('metal', '#b9bcc0', { radius: 3.15, height: 5.6, center: [x, BOARD_TOP + 2.8, 16.5], segments: 20 });
        builder.rect('plastic', '#1a1a1c', [2.2, 5.6], [x - 1.9, BOARD_TOP + 5.62, 16.5]);
      }
      builder.box('plastic', '#1c1c1e', [6.5, 2.3, 6.1], [-22, BOARD_TOP + 1.15, 4.5]);
      builder.box('metal', '#b0b3b8', [6.5, 0.4, 2.4], [-22, BOARD_TOP + 0.2, 8.6]);
      builder.box('metal', '#c4c7cc', [11, 3.5, 4.6], [-8, BOARD_TOP + 1.75, -4]);
      builder.box('plastic', '#161618', [7, 1.6, 7], [-13, BOARD_TOP + 0.8, -14]);

      // In-circuit programming header (visual only, no electrical pins in this test asset).
      builder.box('plastic', BLACK, [5.08, 2.5, 7.62], [31.2, BOARD_TOP + 1.25, -1.3]);
      for (const dx of [-1.27, 1.27]) {
        for (const dz of [-PITCH, 0, PITCH]) {
          builder.cylinder('metal', GOLD, { radius: 0.32, height: 6, center: [31.2 + dx, BOARD_TOP + 5.5, -1.3 + dz], segments: 6 });
        }
      }

      // Status indicators (unlit).
      const indicators: Array<[number, number, string]> = [
        [-2, -17, '#d9c65a'],
        [-21, -17, '#d9c65a'],
        [-21, -14.5, '#d9c65a'],
        [25, -8, '#63c483'],
      ];
      for (const [x, z, color] of indicators) {
        builder.box('gloss', color, [1.6, 0.6, 0.8], [x, BOARD_TOP + 0.3, z]);
      }

      // Silkscreen.
      const labelPixel = 0.24;
      for (const [row, z] of rows) {
        const far = z < 0;
        for (const pin of row) {
          if (pin.id === 'NC') {
            continue;
          }
          builder.text('pcb', SILK, pin.label, {
            origin: [boardX(pin.xMil), BOARD_TOP + 0.02, far ? z + 1.9 : z - 1.9],
            pixel: labelPixel,
            rotation: 90,
            align: far ? 'end' : 'start',
          });
        }
      }
      builder.text('pcb', SILK, 'NOTREDA', { origin: [12, BOARD_TOP + 0.02, -10.5], pixel: 0.62 });
      builder.text('pcb', SILK, 'TEST KARTI', { origin: [12, BOARD_TOP + 0.02, -5.6], pixel: 0.4 });
    }

    return { body: builder.build(), dynamicNodes: [] };
  };

  return { definition, customMaterials: {}, build };
}

// ---------------------------------------------------------------------------------------------

/** Creates the complete list of temporary test assets. */
export function createTestAssets(): TestAsset[] {
  return [
    ...TEST_BREADBOARD_SPECS.map((spec) => breadboardAsset(spec)),
    arduinoCompatibleAsset(),
    resistorAsset(),
    ledAsset('red'),
    ledAsset('green'),
    capacitorAsset(),
    pushButtonAsset(),
  ];
}
