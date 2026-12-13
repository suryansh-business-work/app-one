import { defineConfig } from 'vitest/config';

// The SDUI runtime and renderer, with the shared setup of @dashapp/platform-ui.
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['@dashapp/platform-ui/test/setup'],
    css: false,
  },
});
