import { defineConfig } from 'vitest/config';

// Unit tests (tests/unit) need nothing else; regression tests (tests/regression) read the built site in dist/,
// so run `npm run build` first. Coverage is enforced at 100% for every source module in src/scripts.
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
