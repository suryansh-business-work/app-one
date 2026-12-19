import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'main', environment: 'node', include: ['src/{main,preload,shared}/**/*.test.ts'], testTimeout: 20_000, unstubGlobals: true, mockReset: true, restoreMocks: true } },
      {
        plugins: [react()],
        test: {
          name: 'renderer', environment: 'jsdom', include: ['src/renderer/**/*.test.{ts,tsx}'], setupFiles: ['src/renderer/test/setup.ts'], css: false,
          // A busy machine needs longer than the usual 5 seconds for a whole screen, or for an hour second by second.
          testTimeout: 20_000, unstubGlobals: true, mockReset: true, restoreMocks: true,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // The four entry files only join parts that are tested on their own; the smoke test starts all of them.
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/test/**', 'src/main/index.ts', 'src/preload/index.ts', 'src/renderer/main.tsx', 'src/renderer/helper.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
