import { photo, place } from './helper/devices.ts';

// The main process calls these two by name, and closes the page right after.
Object.assign(window, { dashappHelper: { photo, place } });
