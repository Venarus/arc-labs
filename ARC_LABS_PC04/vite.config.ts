import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Bağımsız sınama uygulaması (src/preview) yapılandırması.
 * - base './': üretilen dosyalar göreli yolludur (Electron `file://` ve taşınabilir kopya ile uyumlu).
 * - Simülasyon bir ES modülü Web Worker içinde çalışır.
 * - Geliştirme sunucusu yalnızca yerel makineyi dinler; uygulama internet erişimi gerektirmez.
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
  preview: { host: '127.0.0.1', port: 4173, strictPort: false },
  build: {
    outDir: 'dist-preview',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
