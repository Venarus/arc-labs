/**
 * Graphics quality presets ("Düşük", "Orta", "Yüksek").
 *
 * Quality only affects how the scene is drawn. It never changes project data, picking
 * tolerances, snapping or electrical connectivity.
 */

export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualitySettings {
  level: QualityLevel;
  /** Multisample anti-aliasing of the WebGL context. */
  antialias: boolean;
  /** Upper bound of the device pixel ratio that is honoured. */
  maxPixelRatio: number;
  /** Additional scale of the render resolution (1 = native within the pixel ratio bound). */
  resolutionScale: number;
  shadows: boolean;
  /** Edge length of the shadow map in pixels. */
  shadowMapSize: number;
  /** Image based lighting for metals. */
  environmentLighting: boolean;
  /** Number of sides of the wire tube cross-section. */
  wireRadialSegments: number;
  /** Target length in millimetres of one wire tube segment. */
  wireSegmentLength: number;
  /** Upper bound of tube segments per wire. */
  wireMaxSegments: number;
  /** Multiplier applied to level-of-detail switch distances (smaller = lower detail sooner). */
  lodDistanceScale: number;
  /** Largest texture edge in pixels kept for loaded assets. */
  maxTextureSize: number;
  anisotropy: number;
}

export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high'];

export const QUALITY_PRESETS: Readonly<Record<QualityLevel, QualitySettings>> = {
  low: {
    level: 'low',
    antialias: false,
    maxPixelRatio: 1,
    resolutionScale: 0.8,
    shadows: false,
    shadowMapSize: 512,
    environmentLighting: true,
    wireRadialSegments: 5,
    wireSegmentLength: 6,
    wireMaxSegments: 32,
    lodDistanceScale: 0.45,
    maxTextureSize: 512,
    anisotropy: 1,
  },
  medium: {
    level: 'medium',
    antialias: true,
    maxPixelRatio: 1.5,
    resolutionScale: 1,
    shadows: true,
    shadowMapSize: 1024,
    environmentLighting: true,
    wireRadialSegments: 6,
    wireSegmentLength: 3.5,
    wireMaxSegments: 64,
    lodDistanceScale: 1,
    maxTextureSize: 1024,
    anisotropy: 4,
  },
  high: {
    level: 'high',
    antialias: true,
    maxPixelRatio: 2,
    resolutionScale: 1,
    shadows: true,
    shadowMapSize: 2048,
    environmentLighting: true,
    wireRadialSegments: 8,
    wireSegmentLength: 2.5,
    wireMaxSegments: 96,
    lodDistanceScale: 1.8,
    maxTextureSize: 2048,
    anisotropy: 8,
  },
};

export function isQualityLevel(value: unknown): value is QualityLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}
