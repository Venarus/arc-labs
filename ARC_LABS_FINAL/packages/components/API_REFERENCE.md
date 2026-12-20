# API reference — `@notreda/components`

Entry points: `@notreda/components` (browser, Electron renderer, Node) and `@notreda/components/node`
(adds the file-system loader). The library has no runtime dependencies. All user-visible messages are
Turkish by default (`locale: 'en'` selects English).

## `ComponentLibrary`

```ts
new ComponentLibrary({ loader, locale?: 'tr' | 'en', definitionCacheSize?: number, validateOnLoad?: boolean })
```

| Member | Description |
| --- | --- |
| `load(catalogPath = 'COMPONENT_CATALOG.json')` | Loads the light catalog index. Required before any query. |
| `registerPackage(catalogPath, loader?)` | Adds another component package; rejects duplicate identifiers (`DUPLICATE_ID`). |
| `isLoaded`, `size` | State and number of registered components. |
| `listCategories()` | Categories in display order with Turkish/English names and counts. |
| `list(filter?)` | Catalog entries; filter by `category`, `capabilities`, `breadboardCompatible`, `mountingType`, `packageId`. |
| `getEntry(id)` / `requireEntry(id)` / `has(id)` | Catalog entry lookup (`COMPONENT_NOT_FOUND`). |
| `search(query, { limit?, filter? })` | Turkish-aware search over names, keywords, part numbers and summaries; all words must match; ranked. |
| `filterByCategory(id)` / `filterByCapabilities(filter)` | Shorthands for `list`. |
| `getDefinition(id)` | Full `ComponentDefinition`, loaded lazily, validated, cached (LRU). |
| `getPins(id)` | Pin definitions with their connection points. |
| `getElectricalParameters(id, kind?)` | Parameters; `kind`: `configurable`, `rating`, `characteristic`. |
| `getDefaultParameterValues(id)` | Defaults of all configurable parameters. |
| `getDimensions(id)` | Overall size in millimetres from the catalog (no definition load). |
| `getBoundingBox(id)` | Bounding box in millimetres. |
| `resolveModelPath(id)` / `resolveThumbnailPath(id)` / `resolveMetadataPath(id)` | Portable relative paths (thumbnail may be `null`). |
| `resolveAssetLocation(id, 'model' | 'thumbnail' | 'metadata')` | URL or absolute path through the loader (`MISSING_ASSET`). |
| `getDisplayName(id, locale?)`, `setLocale`, `getLocale` | Localisation helpers. |
| `clearDefinitionCache()`, `cachedDefinitionCount` | Cache control. |

## Loaders

| Function | Use |
| --- | --- |
| `createFetchLoader(baseUrl, { fetch? })` | Browser / Electron renderer; only fetches below `baseUrl`. |
| `createNodeFsLoader(rootDirectory)` *(from `/node`)* | Node / Electron main; refuses to leave the root directory. |
| `createMemoryLoader(documents)` | Tests and bundled catalogs. |
| `ResourceLoader` | Interface: `readJson(relativePath)`, optional `resolve(relativePath)`. |

## Components

| Function | Description |
| --- | --- |
| `resolveConnectionPoint(definition, pinId, connectionPointId, transform, partTransforms?)` | World position (mm) and direction of one contact. |
| `resolveInstanceConnectionPoints(definition, instance)` | All contacts of a placed instance. |
| `listConnectionPoints(definition)`, `findPin`, `findConnectionPoint` | Lookups (`UNKNOWN_PIN`). |
| `findNearestConnectionPoint(definition, transform, worldPosition, maxDistanceMm?)` | Picking helper. |
| `findTiePointPin(breadboard, tiePointId)` | Electrical group of a breadboard hole. |
| `internalNetGroups(definition)` | Pins grouped by permanent internal connections. |
| `areConnectorsCompatible(types, a, b)`, `canMate(types, a, b, options?)` | Connector mating rules and geometric test. |
| `resistorColorBands(value, tolerancePercent = 5)` | Four-band colour code with the matching material names. |
| `formatEngineeringValue(value, unitSymbol, locale?)` | `4700, 'Ω'` to `4,7 kΩ`. |

## Integration adapters

| Function | Description |
| --- | --- |
| `toSharedComponentDefinition(definition)` | Subset assumed for `@notreda/core`. |
| `createComponentInstance(definition, id, transform, overrides?)` | Instance with default parameters. |
| `pinReference(instanceId, pinId, connectionPointId?)` | `PinReference` constructor. |
| `buildNets(connections, instances?)` | Union of explicit connections and internal connections into nets. |
| `suggestBreadboardConnections(component, breadboard, toleranceMm?)` | Proposed pin-to-tie-point pairs from current transforms. |

## Expansion packages

| Function | Description |
| --- | --- |
| `loadExpansionPackages(packageRoot)` *(from `/node`)* | Packages below `<packageRoot>/expansions`: `folder`, `directory`, `loader`, `summary`, `bindings`, `footprints`. |
| `readExpansionBindings(raw)` | `bindings.json` to `Map<componentId, ComponentBinding>`; applies the `numbering` of the document (`INVALID_CATALOG`). |
| `readExpansionFootprints(raw)` | `footprints.json` to `Map<footprintId, ExpansionFootprint>` (`INVALID_CATALOG`, `DUPLICATE_ID`). |
| `EXPANSION_FILES`, `EXPANSIONS_FOLDER` | File and folder names of a package. |
| `expansionAssetRoot(folder)`, `expansionFootprintsAsset(folder)` | Asset paths inside the application's asset root. |

A package is registered with `library.registerPackage(EXPANSION_FILES.catalog, expansion.loader)`; its
definitions then load like those of the core library. Layout and import rules: `EXPANSION_PACKAGES.md`.

## Shared contract and bindings

| Function | Description |
| --- | --- |
| `toContractDefinition(source, options?)` | `ComponentDefinition` of the shared contract (`@notreda/shared`) with the extensions of the other modules. Options: `binding`, `support`, `assetRoot`, `symbolRoot`, `footprintRoot`, `footprintAsset`. |
| `bindingOf(id)`, `COMPONENT_BINDINGS` | Binding table of the core library (simulation model, symbol, footprint per component). |
| `roleOf(definition)` | `'part'` or `'prototyping'`: prototyping aids never become symbols or footprints. |
| `readLibraryExtension(definition)` | Library data of a contract definition: `role`, `group`, `mounting`, `contacts`, `partValues`, `validation`, `support`. |
| `readSimulationExtension`, `readPcbSchematicExtension` | Simulation and schematic/PCB bindings of a contract definition. |
| `expandContacts(definition)`, `contactPinId(pin, point, index)`, `electricalPinOf(definition, pinId)` | Contacts of a part as the 3D engine addresses them and the electrical pin each belongs to. |

`ComponentBinding.numbering = 'part'` (every expansion binding) lets symbols and footprints address the
pins by the part's own pin numbers instead of a `pinMap`/`padMap` table.

## Validation and errors

`validateComponentDefinition(value)` and `validateCatalog(value)` return `ValidationIssue[]`
(`path`, `message`, `severity`). `isSafeRelativePath`, `assertSafeRelativePath`,
`isSupportedSchemaVersion`. `ComponentLibraryError` has a `code`:
`CATALOG_NOT_LOADED`, `COMPONENT_NOT_FOUND`, `INVALID_PATH`, `INVALID_CATALOG`, `INVALID_DEFINITION`,
`DUPLICATE_ID`, `LOAD_FAILED`, `MISSING_ASSET`, `UNKNOWN_PIN`, `UNSUPPORTED_SCHEMA`.

## Math and localisation

`matrixFromTransform`, `multiplyMatrices`, `transformPoint`, `transformDirection`, `distance`,
`mmToMetres`, `metresToMm`, `IDENTITY_TRANSFORM` · `localize`, `formatMessage`, `statusLabel`,
`STATUS_LABELS`, `PIN_TYPE_LABELS`, `MOUNTING_LABELS`, `DEFAULT_LOCALE` · `normalizeText`,
`buildSearchIndex`, `searchIndex`.

## Types

`ComponentDefinition`, `CatalogDocument`, `CatalogEntry`, `CategoryInfo`, `PinDefinition`,
`ConnectionPoint`, `ElectricalParameter`, `Capabilities`, `InteractivePart`, `AttachPoint`, `ModelStats`,
`MountingInfo`, `TechnicalReference`, `ConnectorTypesDocument`, `Transform3D`, `PinReference`,
`ComponentInstance`, `Net`, `Vec3`, `Locale`, `LocalizedText` — see `src/shared/types.ts`.
