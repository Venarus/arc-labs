/**
 * Hard bounds applied to imported documents and to expensive operations.
 * They keep malformed or hostile input from exhausting memory or CPU.
 */
export const LIMITS = {
  /** Maximum size of a JSON document accepted by the validators (characters). */
  maxDocumentChars: 64 * 1024 * 1024,
  maxComponents: 20_000,
  maxNets: 50_000,
  maxPinsPerNet: 20_000,
  maxSheets: 200,
  maxItemsPerSheet: 100_000,
  maxWirePoints: 2_000,
  maxPcbObjects: 500_000,
  maxOutlinePoints: 20_000,
  maxZoneOutlinePoints: 5_000,
  maxFootprintPads: 2_000,
  maxFootprintGraphics: 5_000,
  maxSymbolGraphics: 5_000,
  maxSymbolPins: 2_000,
  maxTextLength: 2_000,
  maxNameLength: 256,
  /** Largest coordinate magnitude accepted, in millimetres (2 m). */
  maxCoordinateMm: 2_000,
  /** Board size bound for the autorouter grid (cells per layer). */
  maxRouterCells: 6_000_000,
  /** A* node expansions allowed for one connection. */
  maxRouterExpansions: 4_000_000,
  /** Zone fill: maximum number of obstacle polygons per zone. */
  maxZoneObstacles: 200_000,
  /** Manufacturing export: maximum number of files in one package. */
  maxExportFiles: 64,
} as const;

export type LimitName = keyof typeof LIMITS;
