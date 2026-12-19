import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

// Three bundles: the main process (ES modules), the preload script (a sandboxed one must be CommonJS) and the two pages.
// Only `dependencies` stay outside the main bundle: the native input counter.
export default defineConfig({
  main: {
    build: { rolldownOptions: { input: { index: 'src/main/index.ts' } } },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rolldownOptions: { input: { index: 'src/preload/index.ts' }, output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: {
      outDir: 'out/renderer',
      // Everything is on the disk already: no preloading helper, whose inline code the content security policy refuses.
      modulePreload: false,
      assetsInlineLimit: 0,
      rolldownOptions: { input: { index: 'src/renderer/index.html', helper: 'src/renderer/helper.html' } },
    },
  },
});
