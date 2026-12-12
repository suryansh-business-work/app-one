// Brand tokens for the explainer. The logo grid is a copy of website/src/data/brand.ts (kept separate on purpose:
// the video and the website build independently). Change the logo there first, then mirror it here.
import {loadFont} from '@remotion/google-fonts/Poppins';

export const {fontFamily: FONT} = loadFont('normal', {weights: ['400', '500', '600', '700', '800'], subsets: ['latin']});

export const C = {
  ink: '#141218',
  ink2: '#1d1a22',
  crimson: '#d10f49',
  pink: '#ff4d7d',
  gray: '#5d5866',
  mute: '#9a95a3',
  paper: '#f7f6f9',
  line: '#e6e3eb',
  indigo: '#4b3fe0',
  white: '#ffffff',
} as const;

/** Text and fill gradient: indigo into the brand crimson and pink. */
export const GRAD = `linear-gradient(100deg, ${C.indigo} 0%, ${C.crimson} 62%, ${C.pink} 100%)`;

/** Full-frame gradient background with soft light, after the reference video's blue-to-coral scenes. */
export const GRAD_BG = [
  'radial-gradient(60% 70% at 22% 85%, rgba(150,170,255,0.55) 0%, rgba(150,170,255,0) 70%)',
  'radial-gradient(55% 60% at 88% 20%, rgba(255,120,150,0.65) 0%, rgba(255,120,150,0) 70%)',
  `linear-gradient(120deg, ${C.indigo} 0%, #8a2bb8 45%, ${C.crimson} 75%, ${C.pink} 100%)`,
].join(',');

/** Cloud cells per row: [first column, last column], on a 16 x 7 grid. */
export const CLOUD_ROWS: readonly (readonly [number, number])[] = [
  [9, 11], [8, 12], [6, 14], [5, 14], [4, 15], [4, 15], [5, 14],
];
/** Speed bars: [row, length in cells], drawn as solid runs from column 0. */
export const BARS: readonly (readonly [number, number])[] = [[2, 2], [4, 3], [6, 2]];
export const PITCH = 3;
export const CELL = 2;
export const VIEW_W = 16 * PITCH - (PITCH - CELL);
export const VIEW_H = CLOUD_ROWS.length * PITCH - (PITCH - CELL);

export const EMAIL = 'buildmymvp@dashapp.cloud';
export const SITE = 'dashapp.cloud';
