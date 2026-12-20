import { CircleHelp, FilePlus2, FileText, FolderOpen, LibraryBig, Settings, X } from 'lucide-react';
import { useEffect } from 'react';
import { actions } from '../app/actions';
import { useModules, useStore, useT } from '../app/hooks';
import { projectController } from '../app/projectController';
import { bridge, loadCircuitLibrary, refreshRecents, refreshSamples } from '../app/services';
import { appInfoStore, catalogStore } from '../app/stores';
import { CategoryIcon, BrandMark, ICON } from '../ui/icons';

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function WelcomeScreen() {
  const { t, tx, language, locale } = useT();
  const recents = useStore(catalogStore, (state) => state.recents);
  const samples = useStore(catalogStore, (state) => state.samples);
  const circuitCount = useStore(catalogStore, (state) => state.circuits?.circuits.length ?? null);
  const version = useStore(appInfoStore, (state) => state.info?.version ?? __APP_VERSION__);
  const modules = useModules();

  useEffect(() => {
    void refreshRecents();
    void refreshSamples();
    void loadCircuitLibrary();
  }, []);

  const removeRecent = async (id: string): Promise<void> => {
    const result = await bridge.recent.remove(id);
    if (result.ok) catalogStore.setState({ recents: result.value });
  };
  const clearRecents = async (): Promise<void> => {
    const result = await bridge.recent.clear();
    if (result.ok) catalogStore.setState({ recents: result.value });
  };

  return (
    <main className="nl-welcome" data-testid="welcome-screen">
      <section className="nl-welcome__side">
        <div className="nl-welcome__brand">
          <BrandMark size={34} />
          <div>
            <h1 className="nl-wordmark nl-wordmark--large">
              ARC <span>Labs</span>
            </h1>
            <p>{t('app.tagline')}</p>
          </div>
        </div>

        <nav className="nl-welcome__actions" aria-label={t('welcome.start')}>
          <button type="button" className="nl-welcome__action nl-welcome__action--primary" data-testid="welcome-new" onClick={actions.newProject}>
            <FilePlus2 size={18} strokeWidth={1.5} />
            <span>
              <strong>{t('welcome.newProject')}</strong>
              <small>{t('welcome.newProjectHint')}</small>
            </span>
            <kbd className="nl-kbd">Ctrl+N</kbd>
          </button>
          <button type="button" className="nl-welcome__action" data-testid="welcome-open" onClick={actions.openProject}>
            <FolderOpen size={18} strokeWidth={1.5} />
            <span>
              <strong>{t('welcome.openProject')}</strong>
              <small>{t('welcome.openProjectHint')}</small>
            </span>
            <kbd className="nl-kbd">Ctrl+O</kbd>
          </button>
          <button type="button" className="nl-welcome__action" data-testid="welcome-circuits" disabled={circuitCount === 0} onClick={actions.circuitLibrary}>
            <LibraryBig size={18} strokeWidth={1.5} />
            <span>
              <strong>{t('welcome.circuitLibrary')}</strong>
              <small data-testid="welcome-circuits-count">
                {circuitCount === null ? t('common.loading') : circuitCount === 0 ? t('welcome.circuitLibraryEmpty') : t('welcome.circuitLibraryHint', { count: circuitCount })}
              </small>
            </span>
            <kbd className="nl-kbd">Ctrl+L</kbd>
          </button>
        </nav>

        <div className="nl-welcome__links">
          <button type="button" className="nl-linkbutton" data-testid="welcome-settings" onClick={actions.settings}>
            <Settings {...ICON} />
            {t('welcome.settings')}
          </button>
          <button type="button" className="nl-linkbutton" data-testid="welcome-help" onClick={actions.help}>
            <CircleHelp {...ICON} />
            {t('welcome.help')}
          </button>
        </div>

        <div className="nl-welcome__modules">
          <button type="button" className="nl-welcome__modules-title" data-testid="welcome-modules" onClick={actions.moduleManager}>
            {t('welcome.modules')}
          </button>
          <ul>
            {modules.map((module) => (
              <li key={module.id} data-status={module.status}>
                <span className="nl-statusdot" data-status={module.status} />
                <span>{tx(`modules.${module.id}`)}</span>
                <em>{tx(`modules.statuses.${module.status}`)}</em>
              </li>
            ))}
          </ul>
          <p className="nl-welcome__version">
            {t('app.name')} {version}
          </p>
        </div>
      </section>

      <section className="nl-welcome__content">
        <div className="nl-welcome__block">
          <header>
            <h2>{t('welcome.recentProjects')}</h2>
            {recents.length > 0 && (
              <button type="button" className="nl-linkbutton nl-linkbutton--quiet" onClick={() => void clearRecents()}>
                {t('welcome.clearRecent')}
              </button>
            )}
          </header>
          {recents.length === 0 ? (
            <p className="nl-welcome__empty" data-testid="welcome-no-recent">
              {t('welcome.noRecent')}
            </p>
          ) : (
            <ul className="nl-welcome__list" data-testid="welcome-recent-list">
              {recents.map((recent) => (
                <li key={recent.id} className={recent.exists ? '' : 'is-missing'}>
                  <button type="button" className="nl-welcome__row" disabled={!recent.exists} data-tip={recent.filePath} onClick={() => void projectController.openRecent(recent.id)}>
                    <FileText size={16} strokeWidth={1.5} />
                    <span className="nl-welcome__row-main">
                      <strong>{recent.name}</strong>
                      <small>{recent.exists ? recent.filePath : `${t('welcome.missingFile')} — ${recent.filePath}`}</small>
                    </span>
                    <time dateTime={recent.lastOpenedAt}>{formatDate(recent.lastOpenedAt, locale)}</time>
                  </button>
                  <button type="button" className="nl-iconbutton" aria-label={t('welcome.removeRecent')} data-tip={t('welcome.removeRecent')} onClick={() => void removeRecent(recent.id)}>
                    <X {...ICON} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="nl-welcome__block">
          <header>
            <h2>{t('welcome.samples')}</h2>
          </header>
          {samples.length === 0 ? (
            <p className="nl-welcome__empty">{t('welcome.noSamples')}</p>
          ) : (
            <ul className="nl-welcome__list" data-testid="welcome-sample-list">
              {samples.map((sample) => (
                <li key={sample.id}>
                  <button type="button" className="nl-welcome__row" data-testid={`welcome-sample-${sample.id}`} onClick={() => void projectController.openSample(sample.id)}>
                    <CategoryIcon category="basic" size={17} />
                    <span className="nl-welcome__row-main">
                      <strong>{sample.name[language] ?? sample.name.tr}</strong>
                      <small>{sample.description[language] ?? sample.description.tr}</small>
                    </span>
                    <span className="nl-badge">{t('welcome.components', { count: sample.componentCount })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="nl-welcome__note">{t('welcome.samplesNote')}</p>
        </div>
      </section>
    </main>
  );
}
