/**
 * Application settings (per installation, stored in the user data folder).
 * Project-specific settings live inside the project file instead.
 */
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../locales';
import { ID_PATTERN } from '@notreda/shared';
import { isShopId, type ShopId } from './shops';

export const POWER_PREFERENCES = ['default', 'high-performance', 'low-power'] as const;
export type PowerPreference = (typeof POWER_PREFERENCES)[number];

/** Graphics quality of the 3D views: Düşük / Orta / Yüksek. Never affects project data. */
export const GRAPHICS_QUALITIES = ['low', 'medium', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/**
 * How much of the interface is shown. `simple` keeps what a circuit is built with and folds the
 * expert controls away; `full` shows everything. No function is missing in either of them.
 */
export const VIEW_MODES = ['simple', 'full'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/** What the schematic is drawn on: light paper as printed circuits are, or the dark surface of the application. */
export const SCHEMATIC_PAPERS = ['light', 'dark'] as const;
export type SchematicPaper = (typeof SCHEMATIC_PAPERS)[number];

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
    mode: ViewMode;
    /** The simple view points at the next step of a new circuit. */
    hints: boolean;
    schematicPaper: SchematicPaper;
    /** What the bench shows of a running circuit besides its lights. */
    showCurrents: boolean;
    showHeat: boolean;
    /** Buzzers and speakers of a running circuit are heard. */
    sound: boolean;
  };
  viewport: {
    gridVisible: boolean;
    powerPreference: PowerPreference;
    quality: GraphicsQuality;
  };
  performance: {
    hardwareAcceleration: boolean;
  };
  /** What the user did in the lessons and puzzles: stars (1..3) by circuit or puzzle, the lesson opened last. */
  learning: {
    lessons: Record<string, number>;
    puzzles: Record<string, number>;
    lastLesson: string | null;
    /** The short tour of the first start was shown. */
    tourSeen: boolean;
  };
  /** Prices the user entered for the shopping list, by component definition, and the shop that is searched. */
  shopping: { prices: Record<string, number>; currency: string; shop: ShopId };
  /** Favorite component definition ids. */
  favorites: string[];
  /** Commands of the command palette, most recently used first. */
  recentCommands: string[];
  /** Arrangements of the workspace the user saved (workspace presets). */
  layouts: SavedLayout[];
}

/** Workspaces a saved layout can show (the workspace tabs of the application). */
export const LAYOUT_WORKSPACES = ['design3d', 'schematic', 'simulation', 'pcb', 'pcb3d'] as const;
export type LayoutWorkspace = (typeof LAYOUT_WORKSPACES)[number];

/** A workspace preset of the user: which workspace is shown and how its panels are arranged. */
export interface SavedLayout {
  name: string;
  workspace: LayoutWorkspace;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  bottomPanelOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  bottomPanelHeight: number;
}

/** Identifier of a command of the command palette (same rule as the catalogue of the interface). */
export const COMMAND_ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*(:[A-Za-z0-9_.:-]{1,120})?$/;

export const SETTINGS_LIMITS = {
  autosaveIntervalSeconds: { min: 10, max: 3600 },
  historyLimit: { min: 10, max: 1000 },
  leftPanelWidth: { min: 220, max: 480 },
  rightPanelWidth: { min: 240, max: 520 },
  bottomPanelHeight: { min: 120, max: 520 },
  favorites: 2000,
  recentCommands: 12,
  layouts: 8,
  /** Lessons or puzzles with stars. */
  learned: 2000,
  layoutName: 40,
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
    mode: 'simple',
    hints: true,
    schematicPaper: 'light',
    showCurrents: true,
    showHeat: false,
    sound: true,
  },
  viewport: { gridVisible: true, powerPreference: 'default', quality: 'medium' },
  performance: { hardwareAcceleration: true },
  favorites: [],
  recentCommands: [],
  layouts: [],
  learning: { lessons: {}, puzzles: {}, lastLesson: null, tourSeen: false },
  shopping: { prices: {}, currency: 'TL', shop: 'robotistan' },
};

type Loose = Record<string, unknown>;

const asRecord = (value: unknown): Loose => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Loose) : {});
const asBoolean = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const asNumber = (value: unknown, fallback: number, limits: { min: number; max: number }): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(limits.max, Math.max(limits.min, Math.round(value))) : fallback;

const idExpression = new RegExp(ID_PATTERN, 'u');

/** Stars by id: one to three, nothing else. */
const asStars = (value: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries(asRecord(value))
      .filter((entry): entry is [string, number] => idExpression.test(entry[0]) && (entry[1] === 1 || entry[1] === 2 || entry[1] === 3))
      .slice(0, SETTINGS_LIMITS.learned),
  );

const asPrices = (value: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries(asRecord(value))
      .filter((entry): entry is [string, number] => idExpression.test(entry[0]) && typeof entry[1] === 'number' && entry[1] >= 0 && entry[1] < 1e7)
      .slice(0, SETTINGS_LIMITS.learned),
  );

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
  const learning = asRecord(source.learning);
  const shopping = asRecord(source.shopping);
  const defaults = DEFAULT_SETTINGS;
  const favorites = Array.isArray(source.favorites)
    ? [...new Set(source.favorites.filter((entry): entry is string => typeof entry === 'string' && idExpression.test(entry)))].slice(
        0,
        SETTINGS_LIMITS.favorites,
      )
    : [];
  const recentCommands = Array.isArray(source.recentCommands)
    ? [...new Set(source.recentCommands.filter((entry): entry is string => typeof entry === 'string' && entry.length <= 160 && COMMAND_ID_PATTERN.test(entry)))].slice(
        0,
        SETTINGS_LIMITS.recentCommands,
      )
    : [];
  const layouts: SavedLayout[] = [];
  for (const entry of Array.isArray(source.layouts) ? source.layouts : []) {
    const layout = asRecord(entry);
    const name = typeof layout.name === 'string' ? layout.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, SETTINGS_LIMITS.layoutName) : '';
    const workspace = LAYOUT_WORKSPACES.find((candidate) => candidate === layout.workspace);
    if (!name || !workspace || layouts.some((existing) => existing.name === name)) continue;
    layouts.push({
      name,
      workspace,
      leftPanelOpen: asBoolean(layout.leftPanelOpen, defaults.ui.leftPanelOpen),
      rightPanelOpen: asBoolean(layout.rightPanelOpen, defaults.ui.rightPanelOpen),
      bottomPanelOpen: asBoolean(layout.bottomPanelOpen, false),
      leftPanelWidth: asNumber(layout.leftPanelWidth, defaults.ui.leftPanelWidth, SETTINGS_LIMITS.leftPanelWidth),
      rightPanelWidth: asNumber(layout.rightPanelWidth, defaults.ui.rightPanelWidth, SETTINGS_LIMITS.rightPanelWidth),
      bottomPanelHeight: asNumber(layout.bottomPanelHeight, defaults.ui.bottomPanelHeight, SETTINGS_LIMITS.bottomPanelHeight),
    });
    if (layouts.length >= SETTINGS_LIMITS.layouts) break;
  }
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
      mode: VIEW_MODES.find((entry) => entry === ui.mode) ?? defaults.ui.mode,
      hints: asBoolean(ui.hints, defaults.ui.hints),
      showCurrents: asBoolean(ui.showCurrents, defaults.ui.showCurrents),
      showHeat: asBoolean(ui.showHeat, defaults.ui.showHeat),
      sound: asBoolean(ui.sound, defaults.ui.sound),
      schematicPaper: SCHEMATIC_PAPERS.find((entry) => entry === ui.schematicPaper) ?? defaults.ui.schematicPaper,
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
    learning: {
      lessons: asStars(learning.lessons),
      puzzles: asStars(learning.puzzles),
      lastLesson: typeof learning.lastLesson === 'string' && idExpression.test(learning.lastLesson) ? learning.lastLesson : null,
      tourSeen: learning.tourSeen === true,
    },
    shopping: {
      prices: asPrices(shopping.prices),
      currency: typeof shopping.currency === 'string' && /^[^\s\d]{1,4}$/.test(shopping.currency) ? shopping.currency : defaults.shopping.currency,
      shop: isShopId(shopping.shop) ? shopping.shop : defaults.shopping.shop,
    },
    recentCommands,
    layouts,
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
