import { isAbsolute } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run build` checks that the shared UI bundles on its own: a library build of src/index.ts into dist/ (not
// published; portals import the sources). Packages stay external, so the build shows only this package's code, and
// the lazily loaded editors (tiptap, CodeMirror) come out as their own chunks.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'index' },
    rolldownOptions: {
      external: (id) => !id.startsWith('.') && !isAbsolute(id) && !id.startsWith('\0'),
    },
  },
});
