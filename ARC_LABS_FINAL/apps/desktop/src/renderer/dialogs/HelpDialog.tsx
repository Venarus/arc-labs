import type { TranslationKey } from '@notreda/core/src/locales/index';
import { useT } from '../app/hooks';
import { closeDialog } from '../app/services';
import { Button, Kbd } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

const TOPICS: { title: TranslationKey; text: TranslationKey }[] = [
  { title: 'help.gettingStartedTitle', text: 'help.gettingStartedText' },
  { title: 'help.viewsTitle', text: 'help.viewsText' },
  { title: 'help.benchTitle', text: 'help.benchText' },
  { title: 'help.libraryTitle', text: 'help.libraryText' },
  { title: 'help.simulationTitle', text: 'help.simulationText' },
  { title: 'help.programTitle', text: 'help.programText' },
  { title: 'help.schematicTitle', text: 'help.schematicText' },
  { title: 'help.pcbTitle', text: 'help.pcbText' },
  { title: 'help.workspacesTitle', text: 'help.workspacesText' },
  { title: 'help.projectsTitle', text: 'help.projectsText' },
  { title: 'help.modulesTitle', text: 'help.modulesText' },
  { title: 'help.privacyTitle', text: 'help.privacyText' },
];

interface Shortcut {
  /** The keys as they are printed, or the translation key of a mouse gesture. */
  keys: string;
  gesture?: TranslationKey;
  label: TranslationKey;
}

/** The shortcuts by the place they work in: the application as a whole, then each editor. */
const SHORTCUT_GROUPS: { title: TranslationKey; shortcuts: Shortcut[] }[] = [
  {
    title: 'shortcuts.groupGeneral',
    shortcuts: [
      { keys: 'Ctrl+K', label: 'shortcuts.commandPalette' },
      { keys: 'Ctrl+F', label: 'shortcuts.focusSearch' },
      { keys: 'Alt+← / Alt+→', label: 'shortcuts.navigateSelection' },
      { keys: 'Shift+F10', label: 'shortcuts.contextMenu' },
      { keys: 'Ctrl+N', label: 'shortcuts.newProject' },
      { keys: 'Ctrl+O', label: 'shortcuts.openProject' },
      { keys: 'Ctrl+L', label: 'shortcuts.circuitLibrary' },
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
    ],
  },
  {
    title: 'shortcuts.groupBench',
    shortcuts: [
      { keys: 'S / T / D / K', label: 'shortcuts.benchTools' },
      { keys: 'R / Shift+R', label: 'shortcuts.benchRotate' },
      { keys: 'Ctrl+D', label: 'shortcuts.benchDuplicate' },
      { keys: 'Ctrl+A', label: 'shortcuts.benchSelectAll' },
      { keys: '← ↑ → ↓', gesture: 'shortcuts.arrowKeys', label: 'shortcuts.benchNudge' },
      { keys: '', gesture: 'shortcuts.mouseRightDrag', label: 'shortcuts.benchOrbit' },
      { keys: '', gesture: 'shortcuts.mouseMiddleDrag', label: 'shortcuts.benchPan' },
      { keys: '', gesture: 'shortcuts.mouseWheel', label: 'shortcuts.benchZoom' },
    ],
  },
  {
    title: 'shortcuts.groupSchematic',
    shortcuts: [
      { keys: 'V / W / J / L', label: 'shortcuts.schematicTools' },
      { keys: 'G / P / T / N', label: 'shortcuts.schematicSymbols' },
      { keys: 'R / X', label: 'shortcuts.schematicTransform' },
      { keys: 'Ctrl+D', label: 'shortcuts.schematicDuplicate' },
      { keys: 'F', label: 'shortcuts.schematicFit' },
    ],
  },
  {
    title: 'shortcuts.groupPcb',
    shortcuts: [
      { keys: 'S / X / V / M', label: 'shortcuts.pcbTools' },
      { keys: 'R / F', label: 'shortcuts.pcbTransform' },
    ],
  },
];

/** Offline help. `section` decides whether the topics or only the shortcut list is shown. */
export default function HelpDialog({ section }: { section: 'help' | 'shortcuts' }) {
  const { t } = useT();
  return (
    <Dialog
      title={section === 'help' ? t('help.title') : t('dialogs.shortcutsTitle')}
      onClose={closeDialog}
      width={section === 'help' ? 680 : 560}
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
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group.title} className="nl-shortcuts__group" data-testid={`shortcuts-${group.title.split('.')[1]}`}>
          <h4>{t(group.title)}</h4>
          <table className="nl-shortcuts">
            <tbody>
              {group.shortcuts.map((shortcut) => (
                <tr key={shortcut.label}>
                  <td>{t(shortcut.label)}</td>
                  <td>{shortcut.keys !== '' ? <Kbd>{shortcut.keys}</Kbd> : <span className="nl-shortcuts__gesture">{shortcut.gesture ? t(shortcut.gesture) : ''}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </Dialog>
  );
}
