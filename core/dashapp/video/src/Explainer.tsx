import type {FC} from 'react';
import {AbsoluteFill, Html5Audio, Sequence, getStaticFiles, interpolate, staticFile} from 'remotion';
import {Hook, Problem, Reveal} from './scenes/Opening';
import {Journey, WhatWeBuild} from './scenes/Build';
import {Native, Operations, Stack} from './scenes/Platform';
import {EndCard, Scale, Validation} from './scenes/Closing';

export const FPS = 30;

/** The script, in order. Durations in frames at 30 fps; they add up to 60 seconds. */
export const SCENES: readonly {name: string; frames: number; C: FC<{duration: number}>}[] = [
  {name: 'Hook', frames: 120, C: Hook},
  {name: 'Problem', frames: 210, C: Problem},
  {name: 'Reveal', frames: 150, C: Reveal},
  {name: 'What we build', frames: 150, C: WhatWeBuild},
  {name: '30-day journey', frames: 270, C: Journey},
  {name: 'Native apps', frames: 105, C: Native},
  {name: 'Stack', frames: 105, C: Stack},
  {name: 'Operations', frames: 180, C: Operations},
  {name: 'Validation', frames: 210, C: Validation},
  {name: 'Scale', frames: 120, C: Scale},
  {name: 'End card', frames: 180, C: EndCard},
];

export const TOTAL = SCENES.reduce((n, s) => n + s.frames, 0);

/** Optional soundtrack: drop a licensed track at public/music.mp3 and it plays under the video, faded at both ends. */
const MUSIC = 'music.mp3';

export function Explainer() {
  const hasMusic = getStaticFiles().some(f => f.name === MUSIC);
  let from = 0;
  return <AbsoluteFill style={{background: '#000'}}>
    {SCENES.map(({name, frames, C}) => {
      const seq = <Sequence key={name} name={name} from={from} durationInFrames={frames}><C duration={frames} /></Sequence>;
      from += frames;
      return seq;
    })}
    {hasMusic ? <Html5Audio src={staticFile(MUSIC)}
      volume={f => interpolate(f, [0, 20, TOTAL - 60, TOTAL], [0, 0.8, 0.8, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})} /> : null}
  </AbsoluteFill>;
}
