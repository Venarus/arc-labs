/**
 * Application settings (per installation, stored in the user data folder).
 * Project-specific settings live inside the project file instead.
 */
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../locales';
import { ID_PATTERN } from '@notreda/shared';

export const POWER_PREFERENCES = ['default', 'high-performance', 'low-power'] as const;
export type PowerPreference = (typeof POWER_PREFERENCES)[number];

/** Graphics quality of the 3D views: Düşük / Orta / Yüksek. Never affects project data. */
export const GRAPHICS_QUALITIES = ['low', 'medium', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

export interface AppSettings {
  settingsVersion: 1;
  language: Language;
  autosave: {
    enabled: boolean;
    intervalSeconds: number;
    /** When true, autosave also updates the saved project file (atomically). */
    saveToProjectFile: boolean;
  };
  /** Keep the previous file as `<name>.bak` when saving. */
  backupOnSave: boolean;
  historyLimit: number;
  ui: {
    leftPanelOpen: boolean;
    rightPanelOpen: boolean;
    leftPanelWidth: number;
    rightPanelWidth: number;
    bottomPanelHeight: number;
    showPerformance: boolean;
  };
  viewport: {
    gridVisible: boolean;
    powerPreference: PowerPreference;
    quality: GraphicsQuality;
  };
  performance: {
    hardwareAcceleration: boolean;
  };
  /** Favorite component definition ids. */
  favorites: string[];
}

export const SETTINGS_LIMITS = {
  autosaveIntervalSeconds: { min: 10, max: 3600 },
  historyLimit: { min: 10, max: 1000 },
  leftPanelWidth: { min: 220, max: 480 },
  rightPanelWidth: { min: 240, max: 520 },
  bottomPanelHeight: { min: 120, max: 520 },
  favorites: 2000,
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  settingsVersion: 1,
  language: DEFAULT_LANGUAGE,
  autosave: { enabled: true, intervalSeconds: 60, saveToProjectFile: false },
  backupOnSave: true,
  historyLimit: 200,
  ui: {
    leftPanelOpen: true,
    rightPanelOpen: true,
    leftPanelWidth: 272,
    rightPanelWidth: 296,
    bottomPanelHeight: 220,
    showPerformance: true,
  },
  viewport: { gridVisible: true, powerPreference: 'default', quality: 'medium' },
  performance: { hardwareAcceleration: true },
  favorites: [],
};

type Loose = Record<string, unknown>;

const asRecord = (value: unknown): Loose => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Loose) : {});
const asBoolean = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const asNumber = (value: unknown, fallback: number, limits: { min: number; max: number }): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(limits.max, Math.max(limits.min, Math.round(value))) : fallback;

const idExpression = new RegExp(ID_PATTERN, 'u');

/**
 * Converts any value into valid settings. Unknown keys are dropped, wrong
 * types fall back to defaults and numbers are clamped to their limits.
 */
export function sanitizeSettings(input: unknown): AppSettings {
  const source = asRecord(input);
  const autosave = asRecord(source.autosave);
  const ui = asRecord(source.ui);
  const viewport = asRecord(source.viewport);
  const performance = asRecord(source.performance);
  const defaults = DEFAULT_SETTINGS;
  const favorites = Array.isArray(source.favorites)
    ? [...new Set(source.favorites.filter((entry): entry is string => typeof entry === 'string' && idExpression.test(entry)))].slice(
        0,
        SETTINGS_LIMITS.favorites,
      )
    : [];
  const powerPreference = POWER_PREFERENCES.find((entry) => entry === viewport.powerPreference) ?? defaults.viewport.powerPreference;
  const quality = GRAPHICS_QUALITIES.find((entry) => entry === viewport.quality) ?? defaults.viewport.quality;
  return {
    settingsVersion: 1,
    language: isLanguage(source.language) ? source.language : defaults.language,
    autosave: {
      enabled: asBoolean(autosave.enabled, defaults.autosave.enabled),
      intervalSeconds: asNumber(autosave.intervalSeconds, defaults.autosave.intervalSeconds, SETTINGS_LIMITS.autosaveIntervalSeconds),
      saveToProjectFile: asBoolean(autosave.saveToProjectFile, defaults.autosave.saveToProjectFile),
    },
    backupOnSave: asBoolean(source.backupOnSave, defaults.backupOnSave),
    historyLimit: asNumber(source.historyLimit, defaults.historyLimit, SETTINGS_LIMITS.historyLimit),
    ui: {
      leftPanelOpen: asBoolean(ui.leftPanelOpen, defaults.ui.leftPanelOpen),
      rightPanelOpen: asBoolean(ui.rightPanelOpen, defaults.ui.rightPanelOpen),
      leftPanelWidth: asNumber(ui.leftPanelWidth, defaults.ui.leftPanelWidth, SETTINGS_LIMITS.leftPanelWidth),
      rightPanelWidth: asNumber(ui.rightPanelWidth, defaults.ui.rightPanelWidth, SETTINGS_LIMITS.rightPanelWidth),
      bottomPanelHeight: asNumber(ui.bottomPanelHeight, defaults.ui.bottomPanelHeight, SETTINGS_LIMITS.bottomPanelHeight),
      showPerformance: asBoolean(ui.showPerformance, defaults.ui.showPerformance),
    },
    viewport: {
      gridVisible: asBoolean(viewport.gridVisible, defaults.viewport.gridVisible),
      powerPreference,
      quality,
    },
    performance: {
      hardwareAcceleration: asBoolean(performance.hardwareAcceleration, defaults.performance.hardwareAcceleration),
    },
    favorites,
  };
}

export type SettingsPatch = {
  [K in keyof Omit<AppSettings, 'settingsVersion'>]?: AppSettings[K] extends unknown[]
    ? AppSettings[K]
    : AppSettings[K] extends object
      ? Partial<AppSettings[K]>
      : AppSettings[K];
};

/** Applies a (possibly untrusted) patch section by section and sanitizes the result. */
export function mergeSettings(current: AppSettings, patch: unknown): AppSettings {
  const source = asRecord(patch);
  const merged: Loose = { ...current };
  for (const [key, value] of Object.entries(source)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key) || key === 'settingsVersion') continue;
    const existing = (current as unknown as Loose)[key];
    merged[key] =
      typeof existing === 'object' && existing !== null && !Array.isArray(existing) ? { ...existing, ...asRecord(value) } : value;
  }
  return sanitizeSettings(merged);
}
