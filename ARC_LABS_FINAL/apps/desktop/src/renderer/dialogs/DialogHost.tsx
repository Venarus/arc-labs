import { lazy, Suspense, useState, type FormEvent } from 'react';
import { dispatchSafely } from '../app/actions';
import { useSession, useStore, useT } from '../app/hooks';
import { projectController } from '../app/projectController';
import { saveCurrentLayout } from '../app/commands';
import { closeDialog, session } from '../app/services';
import { settingsStore } from '../app/stores';
import { uiStore, type DialogState } from '../app/stores';
import type { RecoveryEntry } from '@notreda/core/src/shared/ipc';
import type { ErrorInfo } from '@notreda/core/src/shared/result';
import { Button } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

// Rarely used dialogs are loaded on demand to keep startup small.
const SettingsDialog = lazy(() => import('./SettingsDialog'));
const HelpDialog = lazy(() => import('./HelpDialog'));
const ModuleManagerDialog = lazy(() => import('./ModuleManagerDialog'));
const AboutDialog = lazy(() => import('./AboutDialog'));
const CircuitLibraryDialog = lazy(() => import('./CircuitLibraryDialog'));
const CompareDialog = lazy(() => import('./CompareDialog'));
const CommandPalette = lazy(() => import('./CommandPalette'));
const DrawingExportDialog = lazy(() => import('./DrawingExportDialog'));

function ProjectNameDialog({ mode }: { mode: 'new' | 'rename' }) {
  const { t } = useT();
  const current = useSession((state) => state.document?.name ?? '');
  const [name, setName] = useState(mode === 'rename' ? current : t('dialogs.defaultProjectName'));
  const [description, setDescription] = useState('');
  const valid = name.trim().length > 0 && name.trim().length <= 200;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!valid) return;
    if (mode === 'new') {
      closeDialog();
      projectController.createProject(name, description);
    } else if (dispatchSafely(() => session.dispatch({ type: 'project/rename', name }))) {
      closeDialog();
    }
  };

  return (
    <Dialog
      title={mode === 'new' ? t('dialogs.newProjectTitle') : t('dialogs.renameProjectTitle')}
      onClose={closeDialog}
      width={440}
      testId={mode === 'new' ? 'dialog-new-project' : 'dialog-rename-project'}
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="nl-project-form" disabled={!valid} data-testid="dialog-submit">
            {mode === 'new' ? t('common.create') : t('common.rename')}
          </Button>
        </>
      }
    >
      <form id="nl-project-form" className="nl-form" onSubmit={submit}>
        <label className="nl-form__row">
          <span>{t('dialogs.projectName')}</span>
          <span className="nl-input">
            <input
              value={name}
              maxLength={200}
              data-autofocus
              data-testid="dialog-project-name"
              spellCheck={false}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
          </span>
        </label>
        {mode === 'new' && (
          <label className="nl-form__row">
            <span>{t('dialogs.projectDescription')}</span>
            <span className="nl-input">
              <input value={description} maxLength={400} data-testid="dialog-project-description" onChange={(event) => setDescription(event.target.value)} />
            </span>
          </label>
        )}
      </form>
    </Dialog>
  );
}

/** Saves the arrangement of the workspace under a name (a workspace preset of the user). */
function SaveLayoutDialog() {
  const { t } = useT();
  const layouts = useStore(settingsStore, (state) => state.settings.layouts);
  const [name, setName] = useState(t('commands.layoutDialog.defaultName'));
  const trimmed = name.trim();
  const valid = trimmed.length > 0 && trimmed.length <= 40;
  const replaces = layouts.some((layout) => layout.name === trimmed);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!valid) return;
    closeDialog();
    saveCurrentLayout(trimmed);
  };
  return (
    <Dialog
      title={t('commands.layoutDialog.title')}
      onClose={closeDialog}
      width={420}
      testId="dialog-save-layout"
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="nl-layout-form" disabled={!valid} data-testid="dialog-submit">
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="nl-layout-form" className="nl-form" onSubmit={submit}>
        <label className="nl-form__row">
          <span>{t('commands.layoutDialog.name')}</span>
          <span className="nl-input">
            <input value={name} maxLength={40} data-autofocus data-testid="dialog-layout-name" spellCheck={false} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.currentTarget.select()} />
          </span>
        </label>
        {replaces && <p className="nl-dialog__text">{t('commands.layoutDialog.replace')}</p>}
        {!replaces && layouts.length >= 8 && <p className="nl-dialog__text">{t('commands.layoutDialog.full', { count: 8 })}</p>}
      </form>
    </Dialog>
  );
}

function UnsavedDialog({ dialog }: { dialog: Extract<DialogState, { kind: 'unsaved' }> }) {
  const { t } = useT();
  return (
    <Dialog
      title={t('dialogs.unsavedTitle')}
      onClose={() => dialog.resolve('cancel')}
      width={440}
      testId="dialog-unsaved"
      footer={
        <>
          <Button variant="ghost" onClick={() => dialog.resolve('cancel')} data-testid="unsaved-cancel">
            {t('common.cancel')}
          </Button>
          <Button variant="secondary" onClick={() => dialog.resolve('discard')} data-testid="unsaved-discard">
            {t('common.dontSave')}
          </Button>
          <Button variant="primary" onClick={() => dialog.resolve('save')} data-autofocus data-testid="unsaved-save">
            {t('common.save')}
          </Button>
        </>
      }
    >
      <p className="nl-dialog__lead">{t('dialogs.unsavedMessage', { name: dialog.name })}</p>
      <p className="nl-dialog__text">{t('dialogs.unsavedDetail')}</p>
    </Dialog>
  );
}

function ErrorDialog({ error }: { error: ErrorInfo }) {
  const { t, tx } = useT();
  return (
    <Dialog
      title={t('dialogs.errorTitle')}
      onClose={closeDialog}
      width={520}
      testId="dialog-error"
      footer={
        <Button variant="primary" onClick={closeDialog} data-autofocus data-testid="error-close">
          {t('common.ok')}
        </Button>
      }
    >
      <p className="nl-dialog__lead" data-testid="error-message">
        {tx(`errors.${error.code}`, undefined, t('errors.UNKNOWN'))}
      </p>
      <details className="nl-details">
        <summary>{t('common.details')}</summary>
        <pre data-testid="error-details">
          {error.code}: {error.message}
          {error.details && error.details.length > 0 ? `\n${error.details.join('\n')}` : ''}
        </pre>
      </details>
    </Dialog>
  );
}

function NoticeDialog({ title, message, details }: { title: string; message: string; details?: string }) {
  const { t } = useT();
  return (
    <Dialog
      title={title}
      onClose={closeDialog}
      width={520}
      testId="dialog-notice"
      footer={
        <Button variant="primary" onClick={closeDialog} data-autofocus data-testid="notice-close">
          {t('common.ok')}
        </Button>
      }
    >
      <p className="nl-dialog__lead" data-testid="notice-message">
        {message}
      </p>
      {details && (
        <details className="nl-details">
          <summary>{t('common.details')}</summary>
          <pre data-testid="notice-details">{details}</pre>
        </details>
      )}
    </Dialog>
  );
}

function RecoveryDialog({ entries }: { entries: RecoveryEntry[] }) {
  const { t, locale } = useT();
  const [items, setItems] = useState(entries);
  const format = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(date);
  };
  const discard = async (id: string): Promise<void> => {
    await projectController.discardRecovery(id);
    const remaining = items.filter((item) => item.id !== id);
    setItems(remaining);
    if (remaining.length === 0) closeDialog();
  };
  return (
    <Dialog
      title={t('dialogs.recoveryTitle')}
      onClose={closeDialog}
      width={600}
      testId="dialog-recovery"
      footer={
        <Button variant="ghost" onClick={closeDialog} data-testid="recovery-later">
          {t('common.later')}
        </Button>
      }
    >
      <p className="nl-dialog__text">{t('dialogs.recoveryMessage')}</p>
      <ul className="nl-recovery">
        {items.map((item) => (
          <li key={item.id} data-testid={`recovery-item-${item.id}`}>
            <div className="nl-recovery__info">
              <strong>{item.projectName}</strong>
              <small>
                {t('dialogs.recoverySavedAt')}: {format(item.savedAt)}
              </small>
              <small>
                {t('dialogs.recoveryOriginal')}: {item.originalPath ?? t('dialogs.recoveryNoOriginal')}
              </small>
            </div>
            <Button variant="ghost" onClick={() => void discard(item.id)} data-testid="recovery-discard">
              {t('dialogs.recoveryDiscard')}
            </Button>
            <Button variant="primary" onClick={() => void projectController.recover(item.id)} data-testid="recovery-recover">
              {t('dialogs.recoveryRecover')}
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Renders the single active dialog, if any. */
export function DialogHost() {
  const dialog = useStore(uiStore, (state) => state.dialog);
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'new-project':
      return <ProjectNameDialog mode="new" />;
    case 'rename-project':
      return <ProjectNameDialog mode="rename" />;
    case 'unsaved':
      return <UnsavedDialog dialog={dialog} />;
    case 'error':
      return <ErrorDialog error={dialog.error} />;
    case 'notice':
      return <NoticeDialog title={dialog.title} message={dialog.message} {...(dialog.details ? { details: dialog.details } : {})} />;
    case 'recovery':
      return <RecoveryDialog entries={dialog.entries} />;
    case 'settings':
      return (
        <Suspense fallback={null}>
          <SettingsDialog />
        </Suspense>
      );
    case 'modules':
      return (
        <Suspense fallback={null}>
          <ModuleManagerDialog />
        </Suspense>
      );
    case 'circuits':
      return (
        <Suspense fallback={null}>
          <CircuitLibraryDialog />
        </Suspense>
      );
    case 'command-palette':
      return (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      );
    case 'save-layout':
      return <SaveLayoutDialog />;
    case 'drawing-export':
      return (
        <Suspense fallback={null}>
          <DrawingExportDialog dialog={dialog} />
        </Suspense>
      );
    case 'compare':
      return (
        <Suspense fallback={null}>
          <CompareDialog dialog={dialog} />
        </Suspense>
      );
    case 'help':
    case 'shortcuts':
      return (
        <Suspense fallback={null}>
          <HelpDialog section={dialog.kind} />
        </Suspense>
      );
    case 'about':
    case 'licenses':
      return (
        <Suspense fallback={null}>
          <AboutDialog section={dialog.kind} />
        </Suspense>
      );
  }
}
