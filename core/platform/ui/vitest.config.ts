import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Some tests walk through a whole screen; a busy machine needs longer than the usual 5 seconds for them.
    testTimeout: 20_000,
  },
});
