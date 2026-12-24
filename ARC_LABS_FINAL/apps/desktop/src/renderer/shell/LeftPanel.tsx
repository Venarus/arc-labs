import { ChevronDown, ChevronRight, Plus, Search, Star, X } from 'lucide-react';
import { lazy, memo, Suspense, useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { readLibraryExtension, readPcbSchematicExtension, type PartValue } from '@notreda/components';
import { localize } from '@notreda/core/src/core/project/definitions';
import { formatSI } from '@notreda/core/src/core/units/si';
import { COMPONENT_CATEGORY_IDS, type ComponentCategoryId, type ComponentDefinition, type ParameterDefinition, type Project } from '@notreda/shared';
import { CAPABILITY_IDS, describeCapabilities, type CapabilityId, type CapabilityInfo } from '../../integration/components/capabilities';
import { libraryCatalogStore } from '../../integration/components/libraryCatalog';
import { buildSearchEntry, scoreEntry, searchTerms } from '../../integration/components/librarySearch';
import { normalizeForSearch } from '../app/commandCatalogue';
import { contextMenuEntries, libraryContextMenuEntries } from '../app/commands';
import { useSession, useSimpleView, useStore, useT, type Translation } from '../app/hooks';
import { addToProject } from '../app/placement';
import { definitionFor, ownPartsStore } from '../../integration/ownParts/store';
import { openTool } from '../tools/registry';
import { QUICK_PARTS } from '../app/quickParts';
import { beginLibraryDrag, endLibraryDrag, registry, resolveDefinition, setSelection, toggleFavorite, togglePanel } from '../app/services';
import { libraryStore, settingsStore, uiStore } from '../app/stores';
import { isContextMenuKey, openContextMenu } from '../ui/ContextMenu';
import { EmptyState, IconButton } from '../ui/controls';
import { CategoryIcon, ICON, ICON_SMALL } from '../ui/icons';
import { WireColorPalette, wireColorId } from '../ui/WireColorPalette';
import { AUTOMATIC_WIRE_COLOR } from '../ui/wireColors';

/** The turnable 3D model of the detail card; three.js is loaded when the first card is opened. */
const ModelPreview = lazy(() => import('./ModelPreview'));

/** Rendering more rows than this at once would not help the user and costs layout time. */
const MAX_ROWS = 400;
/**
 * Rows a list of library components shows at first; the rest follows on request. A category of
 * an expansion package holds hundreds of parts, and nobody reads hundreds of rows.
 */
const PAGE_ROWS = 60;

/** A group of components inside a category ("İşlemsel Yükselteçler" in "Entegre Devreler"). */
interface LibraryGroup {
  id: string;
  name: string;
  items: ComponentDefinition[];
}

/**
 * The components of a category as the panel lists them: those without a group first (the core
 * library), then the groups a package declares for its parts, by name.
 */
function splitGroups(items: readonly ComponentDefinition[], language: string): { direct: ComponentDefinition[]; groups: LibraryGroup[] } {
  const direct: ComponentDefinition[] = [];
  const groups = new Map<string, LibraryGroup>();
  for (const definition of items) {
    const group = readLibraryExtension(definition)?.group;
    if (!group) {
      direct.push(definition);
      continue;
    }
    const known = groups.get(group.id);
    if (known) known.items.push(definition);
    else groups.set(group.id, { id: group.id, name: localize(group.name, language), items: [definition] });
  }
  return { direct, groups: [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, language)) };
}

const NO_CAPABILITIES: readonly CapabilityInfo[] = [];

/**
 * Colour of the jumper wires, at the head of the "Kablolar" category: the wires drawn with the
 * wire tool take the colour chosen here, and the button next to it switches to that tool.
 */
function WireColorChoice() {
  const { t, tx } = useT();
  const wireColor = useStore(uiStore, (state) => state.wireColor);
  const tool = useStore(uiStore, (state) => state.tool);
  const hasDocument = useSession((state) => state.document !== null);
  const automatic = wireColor === AUTOMATIC_WIRE_COLOR;
  const standard = wireColorId(wireColor);
  return (
    <div className="nl-wirechoice" data-testid="library-wire-color">
      <div className="nl-wirechoice__head">
        {/* A short piece of wire in the chosen colour. */}
        <span className="nl-wirechoice__preview" data-automatic={automatic} style={automatic ? undefined : { background: wireColor }} data-testid="library-wire-preview" />
        <span className="nl-wirechoice__title">
          <strong>{t('viewport.wireColorNew')}</strong>
          <small>{automatic ? t('viewport.wireColorAuto') : standard ? tx(`wireColors.${standard}`) : `${t('viewport.wireColorCustom')} ${wireColor.toUpperCase()}`}</small>
        </span>
        <button
          type="button"
          className="nl-wirechoice__draw"
          aria-pressed={tool === 'wire'}
          disabled={!hasDocument}
          data-testid="library-wire-draw"
          onClick={() => uiStore.setState({ tool: 'wire', workspace: 'design3d' })}
        >
          {t('viewport.toolWire')}
        </button>
      </div>
      <WireColorPalette value={wireColor} label={t('viewport.wireColorNew')} testId="library-wire-palette" automatic onChange={(color) => uiStore.setState({ wireColor: color })} />
      <p className="nl-wirechoice__hint">{t('viewport.wireColorHint')}</p>
    </div>
  );
}

/** The default of a parameter as the properties panel would show it. */
function parameterDefault(parameter: ParameterDefinition, tr: Translation): string {
  const value = parameter.default;
  if (parameter.kind === 'boolean') return value === true ? tr.t('common.yes') : tr.t('common.no');
  if (parameter.kind === 'enum') {
    const option = (parameter.options ?? []).find((entry) => entry.value === value);
    return option ? localize(option.label, tr.language) : String(value);
  }
  if (typeof value === 'number') return formatSI(value, parameter.unit ?? '', { locale: tr.locale });
  return String(value);
}

/** How many parameters the detail card lists; a component with more shows them in the properties panel. */
const DETAIL_PARAMETERS = 8;
/** How many ratings and characteristics of the part the detail card lists. */
const DETAIL_PART_VALUES = 8;

/** A rating or a characteristic of the part as the detail card shows it. */
function partValueText(value: PartValue, tr: Translation): string {
  if (typeof value.value === 'boolean') return value.value ? tr.t('common.yes') : tr.t('common.no');
  if (typeof value.value === 'number') return value.unit ? formatSI(value.value, value.unit, { locale: tr.locale }) : value.value.toLocaleString(tr.locale);
  return value.unit ? `${value.value} ${value.unit}` : String(value.value);
}

/**
 * Detail card of a library component: its 3D model to turn with the mouse (the rendered picture
 * where the model cannot be shown), description, parameters and what it can be used for.
 */
function LibraryDetail({
  definition,
  thumbnailUrl,
  modelUrl,
  capabilities,
}: {
  definition: ComponentDefinition;
  thumbnailUrl: string | null;
  modelUrl: string | null;
  capabilities: readonly CapabilityInfo[];
}) {
  const tr = useT();
  const { t, tx, language } = tr;
  const [previewFailed, setPreviewFailed] = useState(false);
  const description = localize(definition.description, language);
  const maker = [definition.manufacturer, definition.partNumber].filter(Boolean).join(' · ');
  const extension = readLibraryExtension(definition);
  const partValues = extension?.partValues ?? [];
  // The package itself says that pin functions and values were not compared with the maker's documents.
  const unverified = extension?.validation.pinMapping === 'requires-validation';
  // What the symbol or the land pattern of this part differs in (a compatible package, bent leads…).
  const bindingNotes = (readPcbSchematicExtension(definition)?.notes ?? []).map((note) => localize(note, language)).filter((note) => note !== '');
  const picture = thumbnailUrl ? <img className="nl-libdetail__preview" src={thumbnailUrl} alt="" decoding="async" data-testid="library-preview-picture" /> : null;
  return (
    <div className="nl-libdetail" data-testid={`library-detail-${definition.id}`}>
      <div className="nl-libdetail__head">
        {modelUrl && !previewFailed ? (
          <Suspense fallback={picture}>
            <ModelPreview
              url={modelUrl}
              posterUrl={thumbnailUrl}
              label={t('library.preview3d', { name: localize(definition.name, language) })}
              hint={t('library.previewHint')}
              onFailed={() => setPreviewFailed(true)}
            />
          </Suspense>
        ) : (
          picture
        )}
        <div className="nl-libdetail__summary">
          {description && <p>{description}</p>}
          {maker && <p className="nl-libdetail__meta">{maker}</p>}
          <p className="nl-libdetail__meta">{t('library.pins', { count: definition.pins.length })}</p>
        </div>
      </div>
      <dl className="nl-libdetail__list">
        {capabilities.map((capability) => (
          <div key={capability.id} data-level={capability.level}>
            <dt>{tx(`library.capabilityName.${capability.id}`)}</dt>
            <dd>{tx(`library.capability.${capability.note}`)}</dd>
          </div>
        ))}
      </dl>
      {bindingNotes.length > 0 && (
        <ul className="nl-libdetail__notes" data-testid={`library-notes-${definition.id}`}>
          {bindingNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <h4>{t('library.parameters')}</h4>
      {definition.parameters.length === 0 ? (
        <p className="nl-libdetail__meta">{t('library.noParameters')}</p>
      ) : (
        <dl className="nl-libdetail__list nl-libdetail__list--values">
          {definition.parameters.slice(0, DETAIL_PARAMETERS).map((parameter) => (
            <div key={parameter.id}>
              <dt>{localize(parameter.name, language)}</dt>
              <dd>{parameterDefault(parameter, tr)}</dd>
            </div>
          ))}
          {definition.parameters.length > DETAIL_PARAMETERS && (
            <div>
              <dt>…</dt>
              <dd>+{definition.parameters.length - DETAIL_PARAMETERS}</dd>
            </div>
          )}
        </dl>
      )}
      {partValues.length > 0 && (
        <>
          <h4>{t('library.partValues')}</h4>
          <dl className="nl-libdetail__list nl-libdetail__list--values" data-testid={`library-values-${definition.id}`}>
            {partValues.slice(0, DETAIL_PART_VALUES).map((value) => (
              <div key={value.id}>
                <dt>{localize(value.name, language)}</dt>
                <dd>{partValueText(value, tr)}</dd>
              </div>
            ))}
            {partValues.length > DETAIL_PART_VALUES && (
              <div>
                <dt>…</dt>
                <dd>+{partValues.length - DETAIL_PART_VALUES}</dd>
              </div>
            )}
          </dl>
        </>
      )}
      {unverified && (
        <p className="nl-libdetail__notice" data-testid={`library-unverified-${definition.id}`}>
          {t('library.unverifiedData')}
        </p>
      )}
    </div>
  );
}

/** A list of library rows that shows a page at first and more on request. */
function LibraryRows({ items, render }: { items: readonly ComponentDefinition[]; render: (definition: ComponentDefinition) => ReactNode }) {
  const { t } = useT();
  const [limit, setLimit] = useState(PAGE_ROWS);
  return (
    <ul className="nl-category__items">
      {items.slice(0, limit).map(render)}
      {items.length > limit && (
        <li className="nl-category__more">
          <button type="button" data-testid="library-more" onClick={() => setLimit(limit + PAGE_ROWS * 2)}>
            {t('library.showMore', { count: items.length - limit })}
          </button>
        </li>
      )}
    </ul>
  );
}

const LibraryItem = memo(function LibraryItem({
  definition,
  favorite,
  canAdd,
  thumbnailUrl,
  modelUrl,
  capabilities,
  open,
  onToggle,
}: {
  definition: ComponentDefinition;
  favorite: boolean;
  canAdd: boolean;
  thumbnailUrl: string | null;
  modelUrl: string | null;
  capabilities: readonly CapabilityInfo[];
  open: boolean;
  onToggle: (definitionId: string) => void;
}) {
  const { t, tx, language } = useT();
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const simple = useSimpleView();
  const usableThumbnail = thumbnailUrl && !thumbnailFailed ? thumbnailUrl : null;
  const name = localize(definition.name, language);
  // The same part in two packages has the same name: the package tells the rows apart. A name
  // that states the package itself ("NE555 (DIP-8)") needs no second mention.
  const packageName = readLibraryExtension(definition)?.mounting.package;
  const showPackage = packageName !== undefined && !name.toLocaleLowerCase(language).includes(packageName.toLocaleLowerCase(language));
  return (
    <li className="nl-libentry" data-testid={`library-item-${definition.id}`} data-open={open}>
      {/* The row can be dragged onto the 3D view: the component is placed where it is dropped. */}
      <div
        className="nl-libitem"
        draggable={canAdd}
        data-testid={`library-row-${definition.id}`}
        onDragStart={(event) => {
          if (!canAdd || !beginLibraryDrag(definition.id)) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = 'copy';
          event.dataTransfer.setData('text/plain', localize(definition.name, language));
          const picture = event.currentTarget.querySelector('img');
          if (picture) event.dataTransfer.setDragImage(picture, picture.clientWidth / 2, picture.clientHeight / 2);
        }}
        onDragEnd={endLibraryDrag}
        onContextMenu={(event) => {
          event.preventDefault();
          openContextMenu(event.clientX, event.clientY, tx('commands.contextMenu.label', { name }), libraryContextMenuEntries(definition.id));
        }}
      >
        <span className="nl-libitem__thumb">
          {usableThumbnail ? (
            <img src={usableThumbnail} alt="" loading="lazy" decoding="async" onError={() => setThumbnailFailed(true)} />
          ) : (
            <CategoryIcon category={definition.category} size={18} />
          )}
        </span>
        <button
          type="button"
          className="nl-libitem__text"
          aria-expanded={open}
          data-tip={open ? t('library.hideDetails') : t('library.showDetails')}
          data-testid={`library-details-${definition.id}`}
          onClick={() => onToggle(definition.id)}
        >
          <strong>{name}</strong>
          <small>
            {!simple && capabilities.length > 0 && (
              <span className="nl-caps" data-testid={`library-caps-${definition.id}`}>
                {capabilities.map((capability) => (
                  <span
                    key={capability.id}
                    className="nl-cap"
                    data-cap={capability.id}
                    data-level={capability.level}
                    data-tip={`${tx(`library.capabilityName.${capability.id}`)}: ${tx(`library.capability.${capability.note}`)}`}
                  >
                    {tx(`library.capabilityShort.${capability.id}`)}
                  </span>
                ))}
              </span>
            )}
            {showPackage && (
              <span className="nl-libitem__package" data-testid={`library-package-${definition.id}`}>
                {packageName}
              </span>
            )}
            <span className="nl-libitem__description">{localize(definition.description, language) || t('library.pins', { count: definition.pins.length })}</span>
          </small>
        </button>
        <IconButton
          label={favorite ? t('library.removeFavorite') : t('library.addFavorite')}
          icon={<Star {...ICON_SMALL} fill={favorite ? 'currentColor' : 'none'} />}
          active={favorite}
          className="nl-libitem__favorite"
          onClick={() => toggleFavorite(definition.id)}
        />
        <IconButton
          label={t('library.addToProject')}
          hint={canAdd ? undefined : t('library.addNeedsProject')}
          icon={<Plus {...ICON_SMALL} />}
          aria-disabled={!canAdd}
          data-testid={`library-add-${definition.id}`}
          onClick={canAdd ? () => addToProject(definition) : undefined}
        />
      </div>
      {open && <LibraryDetail definition={definition} thumbnailUrl={usableThumbnail} modelUrl={modelUrl} capabilities={capabilities} />}
    </li>
  );
});

/** Picture of a part of the quick list; the icon of its category where there is none. */
function QuickPart({ definition, name, thumbnailUrl, canAdd }: { definition: ComponentDefinition; name: string; thumbnailUrl: string | null; canAdd: boolean }) {
  const [failed, setFailed] = useState(false);
  const { t, language } = useT();
  return (
    <button
      type="button"
      className="nl-quickpart"
      draggable={canAdd}
      disabled={!canAdd}
      data-tip={t('library.quickTip', { name: localize(definition.name, language) })}
      data-testid={`library-quick-${definition.id}`}
      onClick={() => addToProject(definition)}
      onDragStart={(event) => {
        if (!canAdd || !beginLibraryDrag(definition.id)) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('text/plain', name);
        const picture = event.currentTarget.querySelector('img');
        if (picture) event.dataTransfer.setDragImage(picture, picture.clientWidth / 2, picture.clientHeight / 2);
      }}
      onDragEnd={endLibraryDrag}
    >
      <span className="nl-quickpart__picture">
        {thumbnailUrl && !failed ? <img src={thumbnailUrl} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} /> : <CategoryIcon category={definition.category} size={24} />}
      </span>
      <span className="nl-quickpart__name">{name}</span>
    </button>
  );
}

function LibraryTab() {
  const { t, tx, language } = useT();
  const available = useStore(libraryStore, (state) => state.available);
  const ownParts = useStore(ownPartsStore, (state) => state.parts);
  const definitions = useStore(libraryStore, (state) => state.definitions);
  const libraryById = useStore(libraryStore, (state) => state.byId);
  const favorites = useStore(settingsStore, (state) => state.settings.favorites);
  const hasDocument = useSession((state) => state.document !== null);
  const support = useStore(libraryCatalogStore, (state) => state.current?.support ?? null);
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const simple = useSimpleView();
  const [chosenCapability, setCapabilityFilter] = useState<CapabilityId | 'all'>('all');
  // The simple view has no such filter: one that was set in the detailed view does not hide parts there.
  const capabilityFilter = simple ? 'all' : chosenCapability;
  const [detailId, setDetailId] = useState<string | null>(null);
  const toggleDetail = useCallback((definitionId: string) => setDetailId((current) => (current === definitionId ? null : definitionId)), []);
  const expandedList = useStore(uiStore, (state) => state.libraryExpanded);
  const expanded = useMemo(() => new Set(expandedList), [expandedList]);
  /** Open groups, as "<category>/<group>"; a choice for the session. */
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const toggleGroup = (key: string): void => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  // What every component can be used for, computed once per library load.
  const capabilitiesById = useMemo(() => {
    const result = new Map<string, CapabilityInfo[]>();
    if (!support) return result;
    for (const definition of definitions) {
      const extension = readLibraryExtension(definition);
      result.set(definition.id, describeCapabilities(support.get(definition.id), extension?.role ?? 'part', { pinDataUnverified: extension?.validation.pinMapping === 'requires-validation' }));
    }
    return result;
  }, [definitions, support]);

  // A search does not depend on case, Turkish letters or accents: "direnc" finds "Direnç".
  const terms = useMemo(() => searchTerms(query), [query]);
  const normalizedQuery = terms.join(' ');
  const filtering = normalizedQuery !== '' || favoritesOnly || capabilityFilter !== 'all';
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  // What the search knows about every component, built once per library and language instead of per keystroke.
  const searchEntries = useMemo(
    () =>
      new Map(
        definitions.map((definition) => [
          definition.id,
          buildSearchEntry(definition, localize(definition.name, language), {
            simulated: (capabilitiesById.get(definition.id) ?? []).some((entry) => entry.id === 'simulation' && entry.level !== 'none'),
          }),
        ]),
      ),
    [definitions, language, capabilitiesById],
  );
  const { grouped, categoryOrder } = useMemo(() => {
    const scored = new Map<ComponentCategoryId, { definition: ComponentDefinition; score: number }[]>();
    for (const category of COMPONENT_CATEGORY_IDS) scored.set(category, []);
    for (const definition of definitions) {
      if (favoritesOnly && !favoriteSet.has(definition.id)) continue;
      if (capabilityFilter !== 'all' && !(capabilitiesById.get(definition.id) ?? []).some((entry) => entry.id === capabilityFilter && entry.level !== 'none')) continue;
      const entry = searchEntries.get(definition.id);
      const score = terms.length === 0 || !entry ? 1 : scoreEntry(entry, terms);
      if (score <= 0) continue;
      scored.get(definition.category)?.push({ definition, score });
    }
    const groups = new Map<ComponentCategoryId, ComponentDefinition[]>();
    const best = new Map<ComponentCategoryId, number>();
    for (const [category, items] of scored) {
      // With a search the best match comes first; without one the order of the library stays.
      if (terms.length > 0) items.sort((a, b) => b.score - a.score);
      groups.set(category, items.map((item) => item.definition));
      best.set(category, items[0]?.score ?? 0);
    }
    const order = terms.length > 0 ? [...COMPONENT_CATEGORY_IDS].sort((a, b) => (best.get(b) ?? 0) - (best.get(a) ?? 0)) : [...COMPONENT_CATEGORY_IDS];
    return { grouped: groups, categoryOrder: order };
  }, [definitions, favoritesOnly, favoriteSet, capabilityFilter, capabilitiesById, terms, searchEntries]);
  const resultCount = [...grouped.values()].reduce((total, items) => total + items.length, 0);

  /** URL of a file of the component library (a rendered picture, a GLB model). */
  const assetUrl = (path: string | undefined): string | null => {
    if (!path) return null;
    const resolved = registry.call('@notreda/components', 'resolveAssetUrl', (api) => api.resolveAssetUrl?.(path));
    if (resolved.ok && typeof resolved.value === 'string') return resolved.value;
    return new URL(`module-assets/${path}`, document.baseURI).toString();
  };

  const toggle = (category: ComponentCategoryId): void => {
    uiStore.setState({ libraryExpanded: expanded.has(category) ? expandedList.filter((entry) => entry !== category) : [...expandedList, category] });
  };

  /** A new search starts every list at its first page again. */
  const filterKey = `${normalizedQuery}|${favoritesOnly ? 'f' : ''}|${capabilityFilter}`;
  const renderItem = (definition: ComponentDefinition): ReactNode => (
    <LibraryItem
      key={definition.id}
      definition={definition}
      favorite={favoriteSet.has(definition.id)}
      canAdd={hasDocument}
      thumbnailUrl={assetUrl(definition.assets.thumbnail)}
      modelUrl={detailId === definition.id ? assetUrl(definition.assets.model) : null}
      capabilities={capabilitiesById.get(definition.id) ?? NO_CAPABILITIES}
      open={detailId === definition.id}
      onToggle={toggleDetail}
    />
  );

  return (
    <div className="nl-library">
      <div className="nl-library__search">
        <span className="nl-input nl-input--search">
          <Search {...ICON_SMALL} />
          <input
            type="search"
            value={query}
            placeholder={t('library.searchPlaceholder')}
            aria-label={t('library.searchPlaceholder')}
            spellCheck={false}
            data-testid="library-search"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query !== '' && (
            <button type="button" className="nl-input__clear" aria-label={t('common.clear')} onClick={() => setQuery('')}>
              <X {...ICON_SMALL} />
            </button>
          )}
        </span>
        <IconButton
          label={t('library.favoritesOnly')}
          icon={<Star {...ICON} fill={favoritesOnly ? 'currentColor' : 'none'} />}
          active={favoritesOnly}
          data-testid="library-favorites"
          onClick={() => setFavoritesOnly(!favoritesOnly)}
        />
      </div>

      {available && support && !simple && (
        <div className="nl-library__filter" role="group" aria-label={t('library.filter')}>
          {(['all', ...CAPABILITY_IDS] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              className={capabilityFilter === entry ? 'is-active' : ''}
              aria-pressed={capabilityFilter === entry}
              data-tip={entry === 'all' ? t('library.filter') : tx(`library.capabilityName.${entry}`)}
              data-testid={`library-filter-${entry}`}
              onClick={() => setCapabilityFilter(entry)}
            >
              {entry === 'all' ? t('library.filterAll') : tx(`library.capabilityShort.${entry}`)}
            </button>
          ))}
        </div>
      )}

      {!available && (
        <div className="nl-notice" data-testid="library-unavailable">
          <strong>{t('library.unavailableTitle')}</strong>
          <p>{t('library.unavailableText')}</p>
        </div>
      )}
      {available && filtering && (
        <p className="nl-library__summary" data-testid="library-result-count">
          {resultCount === 0
            ? favoritesOnly && normalizedQuery === '' && capabilityFilter === 'all'
              ? t('library.noFavorites')
              : t('library.noSearchResults')
            : t('library.resultCount', { count: resultCount })}
        </p>
      )}

      {simple && available && !filtering && (
        <section className="nl-quickparts" data-testid="library-quick" aria-label={t('library.quickTitle')}>
          <h3 className="nl-library__heading">{t('library.quickTitle')}</h3>
          <div className="nl-quickparts__grid">
            {QUICK_PARTS.flatMap((id) => {
              const definition = libraryById.get(id);
              return definition ? [<QuickPart key={id} definition={definition} name={t(`library.quickName.${id}`)} thumbnailUrl={assetUrl(definition.assets.thumbnail)} canAdd={hasDocument} />] : [];
            })}
          </div>
          <h3 className="nl-library__heading">{t('library.ownParts')}</h3>
          <div className="nl-quickparts__grid">
            {ownParts.map((part) => (
              <QuickPart key={part.id} definition={definitionFor(part)} name={part.name} thumbnailUrl={assetUrl(definitionFor(part).assets.thumbnail)} canAdd={hasDocument} />
            ))}
            <button type="button" className="nl-quickpart" disabled={!hasDocument} data-testid="library-own-part" onClick={() => openTool('own-part')}>
              <span className="nl-quickpart__picture">
                <Plus size={22} strokeWidth={1.4} />
              </span>
              <span className="nl-quickpart__name">{t('library.newPart')}</span>
            </button>
          </div>
          <h3 className="nl-library__heading">{t('library.allParts')}</h3>
        </section>
      )}

      <ul className="nl-categories" data-testid="library-categories">
        {categoryOrder.map((category) => {
          const items = grouped.get(category) ?? [];
          if (available && filtering && items.length === 0) return null;
          const open = (available && filtering) || expanded.has(category);
          return (
            <li key={category} className="nl-category">
              <button type="button" className="nl-category__header" aria-expanded={open} data-testid={`category-${category}`} onClick={() => toggle(category)}>
                {open ? <ChevronDown {...ICON_SMALL} /> : <ChevronRight {...ICON_SMALL} />}
                <CategoryIcon category={category} />
                <span>{tx(`categories.${category}`)}</span>
                {available && <span className="nl-count">{items.length}</span>}
              </button>
              {open && category === 'wires' && <WireColorChoice />}
              {open && items.length === 0 && <p className="nl-category__empty">{t('library.emptyCategory')}</p>}
              {open && items.length > 0 && filtering && <LibraryRows key={filterKey} items={items} render={renderItem} />}
              {open &&
                items.length > 0 &&
                !filtering &&
                (() => {
                  // Without a search the parts of a package are listed under the groups it declares.
                  const { direct, groups } = splitGroups(items, language);
                  return (
                    <>
                      {direct.length > 0 && <LibraryRows items={direct} render={renderItem} />}
                      {groups.length > 0 && (
                        <ul className="nl-subcategories" data-testid={`library-groups-${category}`}>
                          {groups.map((group) => {
                            const key = `${category}/${group.id}`;
                            const groupOpen = openGroups.has(key);
                            return (
                              <li key={group.id} className="nl-subcategory">
                                <button
                                  type="button"
                                  className="nl-category__header nl-subcategory__header"
                                  aria-expanded={groupOpen}
                                  data-testid={`library-group-${category}-${group.id}`}
                                  onClick={() => toggleGroup(key)}
                                >
                                  {groupOpen ? <ChevronDown {...ICON_SMALL} /> : <ChevronRight {...ICON_SMALL} />}
                                  <span>{group.name}</span>
                                  <span className="nl-count">{group.items.length}</span>
                                </button>
                                {groupOpen && <LibraryRows items={group.items} render={renderItem} />}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </>
                  );
                })()}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function OutlineGroup({ title, count, emptyText, children }: { title: string; count: number; emptyText: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="nl-outline__group">
      <button type="button" className="nl-category__header" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown {...ICON_SMALL} /> : <ChevronRight {...ICON_SMALL} />}
        <span>{title}</span>
        <span className="nl-count">{count}</span>
      </button>
      {open && (count === 0 ? <p className="nl-category__empty">{emptyText}</p> : <ul className="nl-outline__items">{children}</ul>)}
    </section>
  );
}

function ProjectOutline({ document }: { document: Project }) {
  const { t, tx, language } = useT();
  const selection = useStore(uiStore, (state) => state.selection);
  // Re-resolve definition names when the library content changes.
  useStore(libraryStore, (state) => state.definitions);
  const references = useMemo(() => new Map(document.components.map((component) => [component.id, component.reference])), [document.components]);
  const pinLabel = (pin: { componentId: string; pinId: string }): string => `${references.get(pin.componentId) ?? '?'}.${pin.pinId}`;
  const isSelected = (kind: 'component' | 'wire' | 'net', id: string): boolean => selection?.kind === kind && selection.id === id;

  // The filter: every word typed must be found in the row (reference, name, value, net, pin).
  const [filter, setFilter] = useState('');
  const container = useRef<HTMLDivElement>(null);
  const words = normalizeForSearch(filter).split(/\s+/).filter(Boolean);
  const filtering = words.length > 0;
  const matches = (text: string): boolean => {
    if (!filtering) return true;
    const normalized = normalizeForSearch(text);
    return words.every((word) => normalized.includes(word));
  };
  const componentText = (component: Project['components'][number]): string => {
    const definition = resolveDefinition(component.definitionId);
    const values = Object.values(component.parameters).filter((value) => typeof value === 'number' || typeof value === 'string');
    return `${component.reference} ${component.label ?? ''} ${definition ? localize(definition.name, language) : ''} ${component.definitionId} ${values.join(' ')}`;
  };
  const components = filtering ? document.components.filter((component) => matches(componentText(component))) : document.components;
  const nets = filtering ? document.nets.filter((net) => matches(`${net.name} ${net.pins.map(pinLabel).join(' ')}`)) : document.nets;
  const wires = filtering ? document.wires.filter((wire) => matches(`${pinLabel(wire.from)} ${pinLabel(wire.to)}`)) : document.wires;
  const shown = components.length + nets.length + wires.length;
  const total = document.components.length + document.nets.length + document.wires.length;

  /** The arrow keys move through the rows; ArrowDown in the filter goes to the first row, ArrowUp on it back. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const rows = [...(container.current?.querySelectorAll<HTMLElement>('.nl-outline__row') ?? [])];
    const field = container.current?.querySelector<HTMLElement>('[data-testid="outline-filter"]') ?? null;
    const active = window.document.activeElement;
    const index = rows.indexOf(active as HTMLElement);
    const inField = active === field;
    if (rows.length === 0 || (!inField && index < 0) || (inField && event.key !== 'ArrowDown')) return;
    let target: HTMLElement | null;
    if (inField) target = rows[0] ?? null;
    else if (event.key === 'ArrowDown') target = rows[Math.min(rows.length - 1, index + 1)] ?? null;
    else if (event.key === 'ArrowUp') target = index === 0 ? field : (rows[index - 1] ?? null);
    else target = (event.key === 'Home' ? rows[0] : rows[rows.length - 1]) ?? null;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    target.focus();
  };

  return (
    <div className="nl-outline" data-testid="project-outline" ref={container} onKeyDown={onKeyDown}>
      <div className="nl-outline__filter">
        <span className="nl-input nl-input--search">
          <Search {...ICON_SMALL} />
          <input
            type="search"
            value={filter}
            placeholder={t('outline.filter')}
            aria-label={t('outline.filter')}
            spellCheck={false}
            data-testid="outline-filter"
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || filter === '') return;
              // Escape empties the filter first; the selection is kept.
              event.stopPropagation();
              setFilter('');
            }}
          />
          {filter !== '' && (
            <button type="button" className="nl-input__clear" aria-label={t('common.clear')} onClick={() => setFilter('')}>
              <X {...ICON_SMALL} />
            </button>
          )}
        </span>
        {filtering && (
          <span className="nl-outline__filtercount" data-testid="outline-filter-count" data-shown={shown}>
            {t('outline.filterCount', { shown, total })}
          </span>
        )}
      </div>
      {filtering && shown === 0 && <p className="nl-category__empty">{t('outline.noMatch')}</p>}
      {(!filtering || components.length > 0) && (
      <OutlineGroup title={t('outline.components')} count={components.length} emptyText={t('outline.noComponents')}>
        {components.slice(0, MAX_ROWS).map((component) => {
          const definition = resolveDefinition(component.definitionId);
          return (
            <li key={component.id}>
              <button
                type="button"
                className={`nl-outline__row${isSelected('component', component.id) ? ' is-selected' : ''}`}
                data-testid={`outline-component-${component.reference}`}
                onClick={() => setSelection({ kind: 'component', id: component.id })}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openContextMenu(event.clientX, event.clientY, tx('commands.contextMenu.label', { name: component.reference }), contextMenuEntries({ kind: 'component', id: component.id }));
                }}
                onKeyDown={(event) => {
                  if (!isContextMenuKey(event)) return;
                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  openContextMenu(box.left + 24, box.bottom, tx('commands.contextMenu.label', { name: component.reference }), contextMenuEntries({ kind: 'component', id: component.id }));
                }}
              >
                {definition ? <CategoryIcon category={definition.category} size={15} /> : <CategoryIcon category="basic" size={15} />}
                <strong>{component.reference}</strong>
                <span>{component.label ?? (definition ? localize(definition.name, language) : component.definitionId)}</span>
              </button>
            </li>
          );
        })}
      </OutlineGroup>
      )}
      {(!filtering || nets.length > 0) && (
      <OutlineGroup title={t('outline.nets')} count={nets.length} emptyText={t('outline.noNets')}>
        {nets.slice(0, MAX_ROWS).map((net) => (
          <li key={net.id}>
            <button
              type="button"
              className={`nl-outline__row${isSelected('net', net.id) ? ' is-selected' : ''}`}
              data-testid={`outline-net-${net.name}`}
              onClick={() => setSelection({ kind: 'net', id: net.id })}
              onContextMenu={(event) => {
                event.preventDefault();
                openContextMenu(event.clientX, event.clientY, tx('commands.contextMenu.label', { name: net.name }), contextMenuEntries({ kind: 'net', id: net.id }));
              }}
              onKeyDown={(event) => {
                if (!isContextMenuKey(event)) return;
                event.preventDefault();
                const box = event.currentTarget.getBoundingClientRect();
                openContextMenu(box.left + 24, box.bottom, tx('commands.contextMenu.label', { name: net.name }), contextMenuEntries({ kind: 'net', id: net.id }));
              }}
            >
              <span className="nl-netdot" data-class={net.class} />
              <strong>{net.name}</strong>
              <span>{t('outline.pinCount', { count: net.pins.length })}</span>
            </button>
          </li>
        ))}
      </OutlineGroup>
      )}
      {(!filtering || wires.length > 0) && (
      <OutlineGroup title={t('outline.wires')} count={wires.length} emptyText={t('outline.noWires')}>
        {wires.slice(0, MAX_ROWS).map((wire) => (
          <li key={wire.id}>
            <button
              type="button"
              className={`nl-outline__row${isSelected('wire', wire.id) ? ' is-selected' : ''}`}
              data-testid={`outline-wire-${wire.id}`}
              onClick={() => setSelection({ kind: 'wire', id: wire.id })}
              onContextMenu={(event) => {
                event.preventDefault();
                openContextMenu(event.clientX, event.clientY, tx('commands.contextMenu.label', { name: `${pinLabel(wire.from)} → ${pinLabel(wire.to)}` }), contextMenuEntries({ kind: 'wire', id: wire.id }));
              }}
              onKeyDown={(event) => {
                if (!isContextMenuKey(event)) return;
                event.preventDefault();
                const box = event.currentTarget.getBoundingClientRect();
                openContextMenu(box.left + 24, box.bottom, tx('commands.contextMenu.label', { name: `${pinLabel(wire.from)} → ${pinLabel(wire.to)}` }), contextMenuEntries({ kind: 'wire', id: wire.id }));
              }}
            >
              <span className="nl-wireswatch" style={{ background: wire.color ?? 'var(--nl-fg-3)' }} />
              <span className="nl-outline__mono">
                {pinLabel(wire.from)} → {pinLabel(wire.to)}
              </span>
            </button>
          </li>
        ))}
      </OutlineGroup>
      )}
    </div>
  );
}

/** Left panel: the component library and the outline of the open project. */
export function LeftPanel() {
  const { t } = useT();
  const tab = useStore(uiStore, (state) => state.leftTab);
  const document = useSession((state) => state.document);
  return (
    <div className="nl-panel__content">
      <header className="nl-panel__header">
        <div className="nl-segmented" role="tablist" aria-label={t('library.title')}>
          <button type="button" role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'is-active' : ''} data-testid="left-tab-library" onClick={() => uiStore.setState({ leftTab: 'library' })}>
            {t('library.tabLibrary')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'project'} className={tab === 'project' ? 'is-active' : ''} data-testid="left-tab-project" onClick={() => uiStore.setState({ leftTab: 'project' })}>
            {t('library.tabProject')}
          </button>
        </div>
        <IconButton label={t('common.collapse')} hint="Ctrl+B" icon={<ChevronRight {...ICON} className="nl-flip" />} data-testid="left-collapse" onClick={() => togglePanel('left')} />
      </header>
      <div className="nl-panel__scroll">
        {tab === 'library' ? <LibraryTab /> : document ? <ProjectOutline document={document} /> : <EmptyState text={t('outline.noProject')} />}
      </div>
    </div>
  );
}
