import { STANDARD_PITCH_MM } from '../shared/units';
import type { BreadboardSpec } from './breadboardGenerator';

/**
 * TEMPORARY ENGINEERING TEST ASSETS.
 *
 * Three breadboard models with different internal wiring, used to exercise the breadboard
 * system independently of the component library developed by PC 3. Dimensions follow common
 * solderless breadboards; they are not a copy of any specific commercial product.
 */

/** Full-size board: 63 columns, 4 power rails whose halves are joined by a configurable link. */
export const TEST_BREADBOARD_830: BreadboardSpec = {
  id: 'notreda.test.breadboard-830',
  version: '1.0.0',
  name: 'Breadboard 830 delik (test)',
  names: { tr: 'Breadboard 830 delik (test)', en: 'Breadboard, 830 tie points (test)' },
  description: 'Geçici mühendislik test varlığı. Güç hatlarının ortadaki köprüsü yapılandırılabilir.',
  assetUri: 'test/models/breadboard-830.glb',
  pitch: STANDARD_PITCH_MM,
  columns: 63,
  rowsPerBank: 5,
  centerGap: 7.62,
  body: { length: 165.1, width: 54.6, height: 8.5 },
  rails: {
    startColumn: 3,
    groupSize: 5,
    groupCount: 10,
    groupGapColumns: 1,
    split: 'configurable',
    offset: 7.62,
    rowSpacing: STANDARD_PITCH_MM,
  },
};

/** Half-size board: 30 columns, 4 continuous power rails. */
export const TEST_BREADBOARD_400: BreadboardSpec = {
  id: 'notreda.test.breadboard-400',
  version: '1.0.0',
  name: 'Breadboard 400 delik (test)',
  names: { tr: 'Breadboard 400 delik (test)', en: 'Breadboard, 400 tie points (test)' },
  description: 'Geçici mühendislik test varlığı. Güç hatları kesintisizdir.',
  assetUri: 'test/models/breadboard-400.glb',
  pitch: STANDARD_PITCH_MM,
  columns: 30,
  rowsPerBank: 5,
  centerGap: 7.62,
  body: { length: 82.5, width: 54.6, height: 8.5 },
  rails: {
    startColumn: 2,
    groupSize: 5,
    groupCount: 5,
    groupGapColumns: 1,
    split: 'none',
    offset: 7.62,
    rowSpacing: STANDARD_PITCH_MM,
  },
};

/** Mini board: 17 columns, no power rails. */
export const TEST_BREADBOARD_170: BreadboardSpec = {
  id: 'notreda.test.breadboard-170',
  version: '1.0.0',
  name: 'Mini breadboard 170 delik (test)',
  names: { tr: 'Mini breadboard 170 delik (test)', en: 'Mini breadboard, 170 tie points (test)' },
  description: 'Geçici mühendislik test varlığı. Güç hattı yoktur.',
  assetUri: 'test/models/breadboard-170.glb',
  pitch: STANDARD_PITCH_MM,
  columns: 17,
  rowsPerBank: 5,
  centerGap: 7.62,
  body: { length: 47, width: 35, height: 8.5 },
  rails: null,
};

export const TEST_BREADBOARD_SPECS: readonly BreadboardSpec[] = [
  TEST_BREADBOARD_830,
  TEST_BREADBOARD_400,
  TEST_BREADBOARD_170,
];
