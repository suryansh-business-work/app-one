import { app } from 'electron';
import type { Platform } from '../shared/api.ts';
import { prepare, start } from './app.ts';

prepare();
// One tracker per person and computer: a second start shows the window of the first.
if (app.requestSingleInstanceLock()) void app.whenReady().then(() => start(process.platform as Platform));
else app.quit();
