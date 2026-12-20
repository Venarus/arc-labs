import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/index.css';
import { bootstrap } from './app/bootstrap';
import { App } from './shell/App';

const container = document.getElementById('root');
if (!container) throw new Error('Root element is missing');

void bootstrap().then(() => {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
