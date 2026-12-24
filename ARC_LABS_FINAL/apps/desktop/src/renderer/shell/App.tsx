import { useEffect } from 'react';
import { handleShortcut } from '../app/actions';
import { afterFirstRender } from '../app/bootstrap';
import { useStore } from '../app/hooks';
import { uiStore } from '../app/stores';
import { DialogHost } from '../dialogs/DialogHost';
import { ContextMenuHost } from '../ui/ContextMenu';
import { TooltipLayer } from '../ui/Tooltip';
import { TitleBar } from './TitleBar';
import { Tour } from './Tour';
import { WelcomeScreen } from './WelcomeScreen';
import { Workspace } from './Workspace';

let startupWorkDone = false;

export function App() {
  const screen = useStore(uiStore, (state) => state.screen);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (handleShortcut(event)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (startupWorkDone) return;
    startupWorkDone = true;
    afterFirstRender();
  }, []);

  return (
    <div className="nl-app" data-screen={screen}>
      <TitleBar />
      {screen === 'welcome' ? <WelcomeScreen /> : <Workspace />}
      <Tour />
      <DialogHost />
      <ContextMenuHost />
      <TooltipLayer />
    </div>
  );
}
