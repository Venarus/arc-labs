/** NOTREDA Labs simülasyon sınama uygulaması giriş noktası. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

const container = document.getElementById('root');
if (container === null) throw new Error('Kök öğe (#root) bulunamadı.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
