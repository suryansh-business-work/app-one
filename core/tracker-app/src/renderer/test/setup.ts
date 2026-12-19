import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { media } from './media.ts';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => {
  // As in index.html.
  document.documentElement.lang = 'en';
  document.title = 'DashApp Time Tracker';
  media.dark = false;
  // jsdom draws nothing, and says so on the console each time it is asked.
  HTMLCanvasElement.prototype.getContext = () => null;
  window.matchMedia = ((query: string) => ({ matches: query.includes('dark') && media.dark, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});
