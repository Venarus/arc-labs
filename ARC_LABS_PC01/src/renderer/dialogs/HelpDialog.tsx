import type { TranslationKey } from '../../locales';
import { useT } from '../app/hooks';
import { closeDialog } from '../app/services';
import { Button, Kbd } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

const TOPICS: { title: TranslationKey; text: TranslationKey }[] = [
  { title: 'help.gettingStartedTitle', text: 'help.gettingStartedText' },
  { title: 'help.workspacesTitle', text: 'help.workspacesText' },
  { title: 'help.projectsTitle', text: 'help.projectsText' },
  { title: 'help.modulesTitle', text: 'help.modulesText' },
  { title: 'help.privacyTitle', text: 'help.privacyText' },
];

const SHORTCUTS: { keys: string; label: TranslationKey }[] = [
  { keys: 'Ctrl+N', label: 'shortcuts.newProject' },
  { keys: 'Ctrl+O', label: 'shortcuts.openProject' },
  { keys: 'Ctrl+S', label: 'shortcuts.save' },
  { keys: 'Ctrl+Shift+S', label: 'shortcuts.saveAs' },
  { keys: 'Ctrl+Z', label: 'shortcuts.undo' },
  { keys: 'Ctrl+Y', label: 'shortcuts.redo' },
  { keys: 'Del', label: 'shortcuts.deleteSelection' },
  { keys: 'Esc', label: 'shortcuts.clearSelection' },
  { keys: 'Ctrl+1 … Ctrl+5', label: 'shortcuts.workspace' },
  { keys: 'Ctrl+B', label: 'shortcuts.toggleLeft' },
  { keys: 'Ctrl+Alt+B', label: 'shortcuts.toggleRight' },
  { keys: 'Ctrl+J', label: 'shortcuts.toggleBottom' },
  { keys: 'F11', label: 'shortcuts.fullscreen' },
  { keys: 'Ctrl+,', label: 'shortcuts.settings' },
  { keys: 'F1', label: 'shortcuts.help' },
];

/** Offline help. `section` decides whether the topics or only the shortcut list is shown. */
export default function HelpDialog({ section }: { section: 'help' | 'shortcuts' }) {
  const { t } = useT();
  return (
    <Dialog
      title={section === 'help' ? t('help.title') : t('dialogs.shortcutsTitle')}
      onClose={closeDialog}
      width={section === 'help' ? 680 : 480}
      testId={section === 'help' ? 'dialog-help' : 'dialog-shortcuts'}
      footer={
        <Button variant="primary" onClick={closeDialog} data-autofocus>
          {t('common.close')}
        </Button>
      }
    >
      {section === 'help' &&
        TOPICS.map((topic) => (
          <section key={topic.title} className="nl-help__topic">
            <h3>{t(topic.title)}</h3>
            <p>{t(topic.text)}</p>
          </section>
        ))}
      {section === 'help' && <h3 className="nl-help__heading">{t('help.shortcutsTitle')}</h3>}
      <table className="nl-shortcuts">
        <tbody>
          {SHORTCUTS.map((shortcut) => (
            <tr key={shortcut.keys}>
              <td>{t(shortcut.label)}</td>
              <td>
                <Kbd>{shortcut.keys}</Kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
