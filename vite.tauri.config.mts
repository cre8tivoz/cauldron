import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vite build configuration for the Rusty Cauldron (Tauri v2) desktop shell.
 * Emits into `dist-renderer/` so Electron's `.vite/` build stays untouched
 * until Electron is removed in Milestone 6.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist-renderer',
    emptyOutDir: true,
  },
});
