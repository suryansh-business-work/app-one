import { defineConfig } from 'vitest/config';

// Tests of the Client portal's own pages (src/**/*.test.tsx), with the shared setup of @dashapp/platform-ui.
// `npm test` measures the coverage and fails below 100%; `npx vitest run <file>` runs one file without measuring.
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['@dashapp/platform-ui/test/setup'],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['**/*.test.*', 'src/main.tsx'],
      reporter: ['text-summary', 'json', 'lcov'],
      thresholds: { 100: true },
    },
  },
});
