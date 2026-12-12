// Synthesizes the explainer's soundtrack from code, so the music is original and free to use.
// 120 BPM in A minor (Am–F–C–G, one chord per bar). At 120 BPM a beat is 0.5 s, so every scene cut in
// src/Explainer.tsx lands on a beat. Writes out/music.wav, then ffmpeg encodes public/music.mp3.
//
//   node music/generate.mjs        (npm run music)
import {spawnSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SR = 44100;
const DUR = 60;
const N = SR * DUR;
const BEAT = 0.5;
const BAR = 4 * BEAT;

// Scene cuts in seconds (must match SCENES in src/Explainer.tsx).
const CUTS = [4, 11, 16, 21, 30, 33.5, 37, 43, 50, 54];
const DROP = 11; // logo reveal
const END = 54; // end card

// Buses: drums stay dry; music is ducked by the kick; fx are risers and whooshes.
const bus = () => ({L: new Float32Array(N), R: new Float32Array(N)});
const drums = bus();
const music = bus();
const fx = bus();

const hz = m => 440 * 2 ** ((m - 69) / 12);
const lpA = fc => 1 - Math.exp((-2 * Math.PI * fc) / SR);
let seed = 7;
const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;

function add(b, i, v, pan = 0) {
  if (i < 0 || i >= N) return;
  b.L[i] += v * Math.cos(((pan + 1) * Math.PI) / 4);
  b.R[i] += v * Math.sin(((pan + 1) * Math.PI) / 4);
}

// ---- Chords ----
const CHORDS = [
  {root: 33, notes: [57, 60, 64]}, // Am
  {root: 29, notes: [53, 57, 60]}, // F
  {root: 36, notes: [55, 60, 64]}, // C
  {root: 31, notes: [55, 59, 62]}, // G
];
const chordAt = t => CHORDS[Math.floor(t / BAR) % 4];

// ---- Instruments ----
function kick(t, gain = 1) {
  const s = Math.round(t * SR);
  let ph = 0;
  for (let i = 0; i < SR * 0.45; i++) {
    const x = i / SR;
    const f = 45 + 110 * Math.exp(-x * 28);
    ph += (2 * Math.PI * f) / SR;
    const env = Math.exp(-x * 7.5);
    const click = i < 90 ? noise() * 0.25 * (1 - i / 90) : 0;
    add(drums, s + i, (Math.sin(ph) * env + click) * 0.95 * gain);
  }
}

function clap(t, gain = 1) {
  const s = Math.round(t * SR);
  let lp = 0;
  for (let i = 0; i < SR * 0.22; i++) {
    const x = i / SR;
    // three quick bursts, then a tail
    const burst = x < 0.03 ? Math.exp(-((x % 0.01) * 300)) : Math.exp(-(x - 0.03) * 22);
    const n = noise();
    lp += lpA(1200) * (n - lp);
    add(drums, s + i, (n - lp) * burst * 0.38 * gain, (noise() * 0.2));
  }
}

function hat(t, gain = 1, open = false) {
  const s = Math.round(t * SR);
  let lp = 0;
  const len = open ? 0.28 : 0.05;
  for (let i = 0; i < SR * len; i++) {
    const n = noise();
    lp += lpA(7000) * (n - lp);
    add(drums, s + i, (n - lp) * Math.exp((-i / SR) * (open ? 12 : 70)) * 0.22 * gain, 0.35);
  }
}

/** Detuned saw voice with a low-pass filter, an attack/release envelope and a pan. */
function saw(b, t, len, midi, {gain = 0.1, cutoff = 1800, attack = 0.01, release = 0.1, decay = 0, detune = 0, pan = 0} = {}) {
  const s = Math.round(t * SR);
  const f = hz(midi) * 2 ** (detune / 1200);
  let ph = (noise() + 1) / 2;
  let y1 = 0;
  let y2 = 0;
  const a = lpA(cutoff);
  const total = Math.round((len + release) * SR);
  for (let i = 0; i < total; i++) {
    const x = i / SR;
    ph += f / SR;
    ph -= Math.floor(ph);
    let env = Math.min(1, x / attack);
    if (decay) env *= Math.exp(-x * decay);
    if (x > len) env *= Math.max(0, 1 - (x - len) / release);
    const v = 2 * ph - 1;
    y1 += a * (v - y1);
    y2 += a * (y1 - y2);
    add(b, s + i, y2 * env * gain, pan);
  }
}

function pad(t, len, chord, gain, cutoff) {
  for (const m of chord.notes) {
    for (const [d, p] of [[-9, -0.6], [0, 0], [9, 0.6]]) {
      saw(music, t, len, m, {gain: gain / 3, cutoff, attack: 0.35, release: 0.5, detune: d, pan: p});
    }
  }
}

function bass(t, len, midi, gain = 0.32, cutoff = 420) {
  saw(music, t, len, midi, {gain, cutoff, attack: 0.004, release: 0.04});
  saw(music, t, len, midi + 12, {gain: gain * 0.25, cutoff: cutoff * 2, attack: 0.004, release: 0.04});
}

function pluck(t, midi, gain = 0.09, pan = 0, cutoff = 3200) {
  saw(music, t, 0.18, midi, {gain, cutoff, attack: 0.002, release: 0.1, decay: 9, pan});
}

/** Noise sweep that rises in pitch and volume up to `end`. */
function riser(start, end, gain = 0.25) {
  let y1 = 0;
  let y2 = 0;
  for (let i = Math.round(start * SR); i < Math.round(end * SR); i++) {
    const p = (i / SR - start) / (end - start);
    const a = lpA(300 + 9000 * p * p);
    const n = noise();
    y1 += a * (n - y1);
    y2 += a * (y1 - y2);
    add(fx, i, (y1 - y2 * 0.6) * p * p * gain, Math.sin(p * 20) * 0.5);
  }
}

/** Short filtered-noise whoosh centred on a cut. */
function whoosh(t, gain = 0.16) {
  const len = 0.5;
  let y = 0;
  for (let i = 0; i < len * SR; i++) {
    const p = i / (len * SR);
    const env = Math.sin(Math.PI * p) ** 2;
    y += lpA(600 + 5000 * Math.sin(Math.PI * p)) * (noise() - y);
    add(fx, Math.round((t - len * 0.6) * SR) + i, y * env * gain, (p - 0.5) * 1.4);
  }
}

/** Low boom and noise splash on a big moment. */
function impact(t, gain = 1) {
  kick(t, 1.1 * gain);
  const s = Math.round(t * SR);
  let ph = 0;
  let y = 0;
  for (let i = 0; i < SR * 1.6; i++) {
    const x = i / SR;
    ph += (2 * Math.PI * (38 + 30 * Math.exp(-x * 6))) / SR;
    y += lpA(2500) * (noise() - y);
    add(fx, s + i, (Math.sin(ph) * 0.45 * Math.exp(-x * 2.2) + y * 0.3 * Math.exp(-x * 3)) * gain);
  }
}

// ---- Arrangement ----
const kicks = [];
for (let bar = 0; bar * BAR < DUR; bar++) {
  const t0 = bar * BAR;
  const chord = chordAt(t0);
  const sec = t0 < 4 ? 'intro' : t0 < DROP ? 'tension' : t0 < 50 ? 'main' : t0 < END ? 'build' : 'outro';

  if (sec === 'intro') {
    pad(t0, BAR, chord, 0.16, 700 + t0 * 250);
    for (let b = 0; b < 4; b++) pluck(t0 + b * BEAT, chord.notes[b % 3] + 12, 0.05 + t0 * 0.008, b % 2 ? 0.4 : -0.4, 1800);
  }
  if (sec === 'tension') {
    pad(t0, BAR, chord, 0.13, 900);
    for (let e = 0; e < 8; e++) {
      const t = t0 + e * BEAT / 2;
      bass(t, BEAT / 2 - 0.03, chord.root, 0.22, 260 + (t0 - 4) * 30);
      hat(t + BEAT / 4, 0.6);
    }
    for (const b of [0, 2]) { kick(t0 + b * BEAT, 0.7); kicks.push(t0 + b * BEAT); }
  }
  if (sec === 'main' || sec === 'build') {
    const build = sec === 'build';
    pad(t0, BAR, chord, build ? 0.1 : 0.13, build ? 1400 + (t0 - 50) * 900 : 2200);
    for (let b = 0; b < 4; b++) {
      const t = t0 + b * BEAT;
      if (!build || t < 52.5) { kick(t); kicks.push(t); }
      if (!build && (b === 1 || b === 3)) clap(t);
      hat(t + BEAT / 2, 1, !build && b === 3 && bar % 2 === 1);
      hat(t + BEAT / 4, 0.45);
      hat(t + (3 * BEAT) / 4, 0.45);
    }
    // bass: offbeat 8ths, root and octave
    for (let e = 0; e < 8; e++) {
      const t = t0 + e * BEAT / 2;
      if (e % 2 === 1 || e === 0) bass(t, BEAT / 2 - 0.04, chord.root + (e === 5 ? 12 : 0), build ? 0.24 : 0.3);
    }
    // 16th arp over the chord, with a dotted-8th echo
    const arp = [...chord.notes.map(m => m + 12), chord.notes[1] + 24];
    for (let s = 0; s < 16; s++) {
      const t = t0 + (s * BEAT) / 4;
      const m = arp[[0, 1, 2, 3, 2, 1, 3, 2][s % 8]];
      const g = (s % 4 === 0 ? 0.075 : 0.05) * (build ? 1.15 : 1);
      pluck(t, m, g, s % 2 ? 0.3 : -0.3);
      pluck(t + 0.375, m, g * 0.35, s % 2 ? -0.6 : 0.6, 2200);
    }
    // a lead hook on the first beat of every other bar in the main section
    if (!build && bar % 2 === 0 && t0 >= 16) {
      const top = chord.notes[2] + 12;
      saw(music, t0, 0.7, top, {gain: 0.05, cutoff: 3000, attack: 0.01, release: 0.3, decay: 1.5, pan: 0.1});
      saw(music, t0 + 0.75, 0.6, top - 2, {gain: 0.04, cutoff: 3000, attack: 0.01, release: 0.3, decay: 1.5, pan: -0.1});
    }
    // snare roll speeding up through the build
    if (build) {
      for (let t = t0; t < t0 + BAR; ) {
        const p = (t - 50) / (END - 50);
        clap(t, 0.3 + 0.6 * p);
        t += p < 0.5 ? BEAT / 2 : p < 0.8 ? BEAT / 4 : BEAT / 8;
      }
    }
  }
  if (sec === 'outro') {
    if (t0 === END) {
      // final Am, held and fading
      pad(END, 4.6, CHORDS[0], 0.18, 2600);
      bass(END, 3, 33, 0.3, 300);
      [69, 72, 76, 81, 76, 72, 69].forEach((m, i) => pluck(END + 0.25 + i * 0.25, m, 0.07 - i * 0.006, i % 2 ? 0.4 : -0.4));
      pluck(END + 2.5, 81, 0.06);
    }
  }
}

riser(2, 4, 0.18);
riser(8.5, DROP, 0.3);
riser(51, END, 0.3);
impact(4, 0.55);
impact(DROP, 1);
impact(END, 0.9);
for (const c of CUTS) if (c !== 4 && c !== DROP && c !== END) whoosh(c);

// ---- Mix ----
const duck = new Float32Array(N).fill(1);
for (const k of kicks) {
  for (let i = 0; i < SR * 0.3; i++) {
    const j = Math.round(k * SR) + i;
    if (j < N) duck[j] = Math.min(duck[j], 1 - 0.55 * Math.exp((-i / SR) * 14));
  }
}
const L = new Float32Array(N);
const R = new Float32Array(N);
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.3) * Math.min(1, Math.max(0, (DUR - t) / 2.5));
  L[i] = Math.tanh((drums.L[i] * 0.9 + music.L[i] * duck[i] + fx.L[i]) * 1.1) * fade;
  R[i] = Math.tanh((drums.R[i] * 0.9 + music.R[i] * duck[i] + fx.R[i]) * 1.1) * fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.89 / peak;

// ---- Write ----
const wav = Buffer.alloc(44 + N * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + N * 4, 4); wav.write('WAVE', 8);
wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  wav.writeInt16LE(Math.round(L[i] * norm * 32767), 44 + i * 4);
  wav.writeInt16LE(Math.round(R[i] * norm * 32767), 46 + i * 4);
}
mkdirSync(path.join(root, 'out'), {recursive: true});
mkdirSync(path.join(root, 'public'), {recursive: true});
const wavPath = path.join(root, 'out', 'music.wav');
writeFileSync(wavPath, wav);
const mp3 = path.join(root, 'public', 'music.mp3');
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', wavPath, '-codec:a', 'libmp3lame', '-b:a', '192k', mp3], {stdio: 'inherit'});
if (r.status !== 0) throw new Error('ffmpeg failed: is it on PATH?');
console.log('Wrote', path.relative(root, mp3));
