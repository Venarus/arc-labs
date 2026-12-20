import { ChevronDown, ChevronRight, Plus, Search, Star, X } from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { createComponentInstance } from '../../core/project/factory';
import { localize } from '../../core/project/definitions';
import { COMPONENT_CATEGORY_IDS, type ComponentCategoryId, type ComponentDefinition, type Project } from '../../shared/contract/types';
import { dispatchSafely } from '../app/actions';
import { useSession, useStore, useT } from '../app/hooks';
import { registry, requestPlacement, resolveDefinition, session, setSelection, toggleFavorite, togglePanel } from '../app/services';
import { libraryStore, settingsStore, uiStore } from '../app/stores';
import { EmptyState, IconButton } from '../ui/controls';
import { CategoryIcon, ICON, ICON_SMALL } from '../ui/icons';

/** Rendering more rows than this at once would not help the user and costs layout time. */
const MAX_ROWS = 400;

function matches(definition: ComponentDefinition, query: string, language: string): boolean {
  if (query === '') return true;
  const haystack = [localize(definition.name, language), definition.name.tr, definition.id, definition.partNumber ?? '', definition.manufacturer ?? '', ...(definition.tags ?? [])]
    .join(' ')
    .toLocaleLowerCase(language);
  return query.split(/\s+/).every((term) => haystack.includes(term));
}

/**
 * Adds a library component to the project. When the 3D engine offers
 * interactive placement it takes over; otherwise the component is put on the
 * next free position of a coarse grid so it can be edited through its properties.
 */
function addToProject(definition: ComponentDefinition): void {
  const document = session.getDocument();
  if (!document) return;
  if (requestPlacement(definition.id)) return;
  const pitch = document.settings.grid.size * 10;
  const component = createComponentInstance(document, definition, {
    position: { x: (document.components.length % 8) * pitch, y: 0, z: Math.floor(document.components.length / 8) * pitch },
    rotation: { x: 0, y: 0, z: 0 },
  });
  if (dispatchSafely(() => session.dispatch({ type: 'component/add', component, definition }))) {
    setSelection({ kind: 'component', id: component.id });
  }
}

const LibraryItem = memo(function LibraryItem({
  definition,
  favorite,
  canAdd,
  thumbnailUrl,
}: {
  definition: ComponentDefinition;
  favorite: boolean;
  canAdd: boolean;
  thumbnailUrl: string | null;
}) {
  const { t, language } = useT();
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  return (
    <li className="nl-libitem" data-testid={`library-item-${definition.id}`}>
      <span className="nl-libitem__thumb">
        {thumbnailUrl && !thumbnailFailed ? (
          <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" onError={() => setThumbnailFailed(true)} />
        ) : (
          <CategoryIcon category={definition.category} size={18} />
        )}
      </span>
      <span className="nl-libitem__text">
        <strong>{localize(definition.name, language)}</strong>
        <small>{localize(definition.description, language) || t('library.pins', { count: definition.pins.length })}</small>
      </span>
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
    </li>
  );
});

function LibraryTab() {
  const { t, tx, language } = useT();
  const available = useStore(libraryStore, (state) => state.available);
  const definitions = useStore(libraryStore, (state) => state.definitions);
  const favorites = useStore(settingsStore, (state) => state.settings.favorites);
  const hasDocument = useSession((state) => state.document !== null);
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const expandedList = useStore(uiStore, (state) => state.libraryExpanded);
  const expanded = useMemo(() => new Set(expandedList), [expandedList]);

  const normalizedQuery = query.trim().toLocaleLowerCase(language);
  const filtering = normalizedQuery !== '' || favoritesOnly;
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const grouped = useMemo(() => {
    const groups = new Map<ComponentCategoryId, ComponentDefinition[]>();
    for (const category of COMPONENT_CATEGORY_IDS) groups.set(category, []);
    for (const definition of definitions) {
      if (favoritesOnly && !favoriteSet.has(definition.id)) continue;
      if (!matches(definition, normalizedQuery, language)) continue;
      groups.get(definition.category)?.push(definition);
    }
    return groups;
  }, [definitions, favoritesOnly, favoriteSet, normalizedQuery, language]);
  const resultCount = [...grouped.values()].reduce((total, items) => total + items.length, 0);

  const thumbnailFor = (definition: ComponentDefinition): string | null => {
    const path = definition.assets.thumbnail;
    if (!path) return null;
    const resolved = registry.call('@notreda/components', 'resolveAssetUrl', (api) => api.resolveAssetUrl?.(path));
    if (resolved.ok && typeof resolved.value === 'string') return resolved.value;
    return new URL(`module-assets/${path}`, document.baseURI).toString();
  };

  const toggle = (category: ComponentCategoryId): void => {
    uiStore.setState({ libraryExpanded: expanded.has(category) ? expandedList.filter((entry) => entry !== category) : [...expandedList, category] });
  };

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

      {!available && (
        <div className="nl-notice" data-testid="library-unavailable">
          <strong>{t('library.unavailableTitle')}</strong>
          <p>{t('library.unavailableText')}</p>
        </div>
      )}
      {available && filtering && (
        <p className="nl-library__summary" data-testid="library-result-count">
          {resultCount === 0 ? (favoritesOnly && normalizedQuery === '' ? t('library.noFavorites') : t('library.noSearchResults')) : t('library.resultCount', { count: resultCount })}
        </p>
      )}

      <ul className="nl-categories" data-testid="library-categories">
        {COMPONENT_CATEGORY_IDS.map((category) => {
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
              {open &&
                (items.length === 0 ? (
                  <p className="nl-category__empty">{t('library.emptyCategory')}</p>
                ) : (
                  <ul className="nl-category__items">
                    {items.slice(0, MAX_ROWS).map((definition) => (
                      <LibraryItem
                        key={definition.id}
                        definition={definition}
                        favorite={favoriteSet.has(definition.id)}
                        canAdd={hasDocument}
                        thumbnailUrl={thumbnailFor(definition)}
                      />
                    ))}
                  </ul>
                ))}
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
  const { t, language } = useT();
  const selection = useStore(uiStore, (state) => state.selection);
  // Re-resolve definition names when the library content changes.
  useStore(libraryStore, (state) => state.definitions);
  const references = useMemo(() => new Map(document.components.map((component) => [component.id, component.reference])), [document.components]);
  const pinLabel = (pin: { componentId: string; pinId: string }): string => `${references.get(pin.componentId) ?? '?'}.${pin.pinId}`;
  const isSelected = (kind: 'component' | 'wire' | 'net', id: string): boolean => selection?.kind === kind && selection.id === id;

  return (
    <div className="nl-outline" data-testid="project-outline">
      <OutlineGroup title={t('outline.components')} count={document.components.length} emptyText={t('outline.noComponents')}>
        {document.components.slice(0, MAX_ROWS).map((component) => {
          const definition = resolveDefinition(component.definitionId);
          return (
            <li key={component.id}>
              <button
                type="button"
                className={`nl-outline__row${isSelected('component', component.id) ? ' is-selected' : ''}`}
                data-testid={`outline-component-${component.reference}`}
                onClick={() => setSelection({ kind: 'component', id: component.id })}
              >
                {definition ? <CategoryIcon category={definition.category} size={15} /> : <CategoryIcon category="basic" size={15} />}
                <strong>{component.reference}</strong>
                <span>{component.label ?? (definition ? localize(definition.name, language) : component.definitionId)}</span>
              </button>
            </li>
          );
        })}
      </OutlineGroup>
      <OutlineGroup title={t('outline.nets')} count={document.nets.length} emptyText={t('outline.noNets')}>
        {document.nets.slice(0, MAX_ROWS).map((net) => (
          <li key={net.id}>
            <button
              type="button"
              className={`nl-outline__row${isSelected('net', net.id) ? ' is-selected' : ''}`}
              data-testid={`outline-net-${net.name}`}
              onClick={() => setSelection({ kind: 'net', id: net.id })}
            >
              <span className="nl-netdot" data-class={net.class} />
              <strong>{net.name}</strong>
              <span>{t('outline.pinCount', { count: net.pins.length })}</span>
            </button>
          </li>
        ))}
      </OutlineGroup>
      <OutlineGroup title={t('outline.wires')} count={document.wires.length} emptyText={t('outline.noWires')}>
        {document.wires.slice(0, MAX_ROWS).map((wire) => (
          <li key={wire.id}>
            <button
              type="button"
              className={`nl-outline__row${isSelected('wire', wire.id) ? ' is-selected' : ''}`}
              data-testid={`outline-wire-${wire.id}`}
              onClick={() => setSelection({ kind: 'wire', id: wire.id })}
            >
              <span className="nl-wireswatch" style={{ background: wire.color ?? 'var(--nl-fg-3)' }} />
              <span className="nl-outline__mono">
                {pinLabel(wire.from)} → {pinLabel(wire.to)}
              </span>
            </button>
          </li>
        ))}
      </OutlineGroup>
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
