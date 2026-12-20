import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { EditToolbar, Engine3DViewport, NavigationToolbar, useEngineEvent, useEngineValue } from '../integration/react';
import { isEngineError } from '../shared/errors';
import { installAutomation, readAutomationOptions } from './automation';
import { Inspector } from './components/Inspector';
import { Palette } from './components/Palette';
import { StatusBar } from './components/StatusBar';
import type { StatusMessage } from './components/StatusBar';
import { TopBar } from './components/TopBar';
import { createPreviewText } from './previewText';
import type { PreviewText } from './previewText';
import { createPreviewWorkspace } from './previewWorkspace';
import type { PreviewWorkspace } from './previewWorkspace';
import { openProjectFile, saveProjectFile } from './storage';

const MESSAGE_LIFETIME_MS = 7000;

function Workbench({ workspace }: { workspace: PreviewWorkspace }): ReactElement {
  const { engine, host } = workspace;
  const locale = useEngineValue(engine, ['localeChange'], (current) => current.i18n.locale);
  const text: PreviewText = createPreviewText(locale);
  const [message, setMessage] = useState<StatusMessage | null>(null);
  const [visualTestActive, setVisualTestActive] = useState(false);
  const [mountError, setMountError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const dirty = useRef(false);

  const show = useCallback((next: StatusMessage) => {
    setMessage({ level: next.level, text: next.text });
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
    }
    timer.current = window.setTimeout(() => setMessage(null), MESSAGE_LIFETIME_MS);
  }, []);

  const info = useCallback((content: string) => show({ level: 'info', text: content }), [show]);

  useEngineEvent(engine, 'message', show);
  useEngineEvent(engine, 'command', (batch) => {
    if (batch.undoable) {
      dirty.current = true;
    }
  });
  useEngineEvent(engine, 'simulationChange', (status) => {
    if (!status.available) {
      setVisualTestActive(false);
    }
  });

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `${text('app.title')} - ${text('app.subtitle')}`;
  });

  useEffect(
    () => () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
    },
    [],
  );

  const confirmDiscard = (): boolean => !dirty.current || window.confirm(text('file.confirmDiscard'));

  const onNew = (): void => {
    if (!confirmDiscard()) {
      return;
    }
    void workspace.newProject(text('file.defaultName')).then(() => {
      dirty.current = false;
    });
  };

  const onDemo = (): void => {
    if (!confirmDiscard()) {
      return;
    }
    void workspace.loadDemo(text('file.demoName')).then(() => {
      dirty.current = false;
    });
  };

  const onSave = (): void => {
    void saveProjectFile(workspace.serialize(), host.project.name || text('file.defaultName'))
      .then((result) => {
        if (result.saved) {
          dirty.current = false;
          info(text('file.saved', { name: result.name ?? '' }));
        }
      })
      .catch((error: unknown) => engine.reportError(error));
  };

  const onOpen = (): void => {
    if (!confirmDiscard()) {
      return;
    }
    void openProjectFile()
      .then(async (result) => {
        if (!result.opened || result.text === undefined) {
          return;
        }
        await workspace.openProject(result.text);
        dirty.current = false;
        info(text('file.opened', { name: result.name ?? '' }));
      })
      .catch((error: unknown) => engine.reportError(error));
  };

  return (
    <div className="preview-app">
      <TopBar workspace={workspace} text={text} onNew={onNew} onOpen={onOpen} onSave={onSave} onDemo={onDemo} />
      <div className="preview-body">
        <Palette workspace={workspace} text={text} />
        <main className="preview-stage">
          {mountError ? (
            <div className="preview-fatal" role="alert">
              {mountError}
            </div>
          ) : (
            <Engine3DViewport
              engine={engine}
              onMountError={(error) =>
                setMountError(isEngineError(error) ? engine.i18n.errorMessage(error) : String(error))
              }
            >
              <EditToolbar engine={engine} />
              <NavigationToolbar engine={engine} />
            </Engine3DViewport>
          )}
        </main>
        <Inspector workspace={workspace} text={text} onVisualTest={setVisualTestActive} />
      </div>
      <StatusBar workspace={workspace} text={text} message={message} visualTestActive={visualTestActive} />
    </div>
  );
}

/** Root of the standalone engineering preview. */
export function App(): ReactElement {
  const [workspace, setWorkspace] = useState<PreviewWorkspace | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const text = createPreviewText('tr');

  useEffect(() => {
    let cancelled = false;
    let created: PreviewWorkspace | null = null;
    const automation = readAutomationOptions();
    createPreviewWorkspace(automation.workspace)
      .then(async (result) => {
        if (cancelled) {
          result.dispose();
          return;
        }
        created = result;
        if (!result.restored && !automation.empty) {
          await result.loadDemo(createPreviewText(result.engine.i18n.locale)('file.demoName'));
        }
        if (automation.enabled) {
          installAutomation(result, {
            unmountUi: () => {
              created = null;
              flushSync(() => setWorkspace(null));
            },
          });
        }
        setWorkspace(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFailure(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      cancelled = true;
      created?.dispose();
    };
  }, []);

  if (failure) {
    return (
      <div className="preview-fatal" role="alert">
        <strong>{text('app.loadFailed')}</strong>
        <span>{failure}</span>
      </div>
    );
  }
  if (!workspace) {
    return <div className="preview-loading">{text('app.loading')}</div>;
  }
  return <Workbench workspace={workspace} />;
}
