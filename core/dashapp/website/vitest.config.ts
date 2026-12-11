import { defineConfig } from 'vitest/config';

// Unit tests (tests/unit) need nothing else; regression tests (tests/regression) read the built site in dist/,
// so run `npm run build` first. Coverage is enforced at 100% for every source module in src/scripts, where the pure
// logic lives (motion-math). The DOM glue (src/motion) and WebGL scenes (src/scene) need a real browser and are
// covered by the Playwright specs in tests/e2e instead.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/regression/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/scripts/**/*.ts'],
      thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
      reporter: ['text', 'lcov'],
    },
  },
});
