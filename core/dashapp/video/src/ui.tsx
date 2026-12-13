import type {CSSProperties, ReactNode} from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {BARS, C, CELL, CLOUD_ROWS, FONT, GRAD, PITCH, VIEW_H, VIEW_W} from './brand';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** 0 → 1 spring that starts at `delay` frames. */
export function useIn(delay = 0, damping = 18, mass = 0.8): number {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return spring({frame: frame - delay, fps, config: {damping, mass, stiffness: 140}});
}

/** Eased 0 → 1 between two frames. */
export function useRamp(from: number, to: number, easing = Easing.bezier(0.65, 0, 0.35, 1)): number {
  const frame = useCurrentFrame();
  return interpolate(frame, [from, to], [0, 1], {...clamp, easing});
}

export type Tone = 'light' | 'dark' | 'gradient';

const BG: Record<Tone, string> = {light: C.paper, dark: C.ink, gradient: ''};

/**
 * One scene: background, a short exit at the end (blur, lift and fade, like the reference's whip cuts)
 * and the logo watermark in the corner.
 */
export function Scene({tone, duration, children, watermark = true, background}: {
  tone: Tone;
  duration: number;
  children: ReactNode;
  watermark?: boolean;
  background?: string;
}) {
  const frame = useCurrentFrame();
  const exit = interpolate(frame, [duration - 9, duration], [0, 1], {...clamp, easing: Easing.in(Easing.cubic)});
  const enter = interpolate(frame, [0, 7], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  return <AbsoluteFill style={{background: background ?? BG[tone], fontFamily: FONT,
    color: tone === 'light' ? C.ink : C.white, overflow: 'hidden'}}>
    <AbsoluteFill style={{opacity: (1 - exit) * (0.4 + 0.6 * enter),
      transform: `translateY(${-40 * exit}px) scale(${1 + 0.05 * exit + 0.03 * (1 - enter)})`,
      filter: `blur(${14 * exit + 8 * (1 - enter)}px)`}}>
      {children}
    </AbsoluteFill>
    {watermark ? <Watermark tone={tone} /> : null}
  </AbsoluteFill>;
}

/** The cloud mark. `assembleAt` animates the cells in from that frame; leave it out for a static mark. */
export function LogoMark({width, cell = C.ink, bar = C.crimson, assembleAt}: {
  width: number;
  cell?: string;
  bar?: string;
  assembleAt?: number;
}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const cells = CLOUD_ROWS.flatMap(([a, b], r) =>
    Array.from({length: b - a + 1}, (_, i) => ({x: (a + i) * PITCH, y: r * PITCH, k: (a + i) + r * 1.4})));
  const pop = (k: number) => assembleAt === undefined ? 1
    : spring({frame: frame - assembleAt - k * 0.9, fps, config: {damping: 12, mass: 0.5, stiffness: 180}});
  return <svg width={width} height={(width * VIEW_H) / VIEW_W} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
    shapeRendering="crispEdges" style={{overflow: 'visible', display: 'block'}}>
    {cells.map((c, i) => {
      const s = pop(c.k);
      return <rect key={i} x={c.x + 1 - s} y={c.y + 1 - s} width={CELL * s} height={CELL * s} fill={cell}
        opacity={Math.min(1, s * 1.5)} />;
    })}
    {BARS.map(([r, len], i) => {
      const w = len * PITCH - (PITCH - CELL);
      const s = assembleAt === undefined ? 1 : interpolate(frame - assembleAt, [14 + i * 3, 26 + i * 3], [0, 1],
        {...clamp, easing: Easing.out(Easing.cubic)});
      return <rect key={`b${i}`} x={w * (1 - s) - 6 * (1 - s)} y={r * PITCH} width={w * s} height={CELL} fill={bar} />;
    })}
  </svg>;
}

export function Wordmark({size, color = C.ink, sub = C.gray, dot = C.crimson}: {
  size: number; color?: string; sub?: string; dot?: string;
}) {
  return <div style={{fontFamily: FONT, fontSize: size, fontWeight: 700, letterSpacing: -size * 0.035, color,
    lineHeight: 1, whiteSpace: 'nowrap'}}>
    dashapp<span style={{color: dot}}>.</span><span style={{fontWeight: 500, color: sub}}>cloud</span>
  </div>;
}

/** Logo watermark, bottom right, the same place in every scene. */
export function Watermark({tone}: {tone: Tone}) {
  const light = tone === 'light';
  const cell = light ? C.ink : C.white;
  return <div style={{position: 'absolute', right: 44, bottom: 36, display: 'flex', alignItems: 'center', gap: 12,
    opacity: light ? 0.42 : 0.6, pointerEvents: 'none'}}>
    <LogoMark width={64} cell={cell} bar={light ? C.crimson : tone === 'dark' ? C.pink : C.white} />
    <Wordmark size={24} color={cell} sub={cell} dot={light ? C.crimson : tone === 'dark' ? C.pink : C.white} />
  </div>;
}

/** Text that settles in from a blur, the reference's opening move. */
export function BlurIn({at = 0, children, style, from = 1.18, dy = 0}: {
  at?: number; children: ReactNode; style?: CSSProperties; from?: number; dy?: number;
}) {
  const t = useIn(at, 20, 0.9);
  const frame = useCurrentFrame();
  const vis = frame >= at ? 1 : 0;
  return <div style={{...style, opacity: vis * Math.min(1, t * 1.4), filter: `blur(${(1 - t) * 22}px)`,
    transform: `translateY(${(1 - t) * dy}px) scale(${from + (1 - from) * t})`}}>{children}</div>;
}

/** Text that rises in. */
export function Rise({at = 0, children, style, dist = 60}: {
  at?: number; children: ReactNode; style?: CSSProperties; dist?: number;
}) {
  const t = useIn(at, 16);
  const frame = useCurrentFrame();
  return <div style={{...style, opacity: frame >= at ? Math.min(1, t * 1.6) : 0,
    transform: `translateY(${(1 - t) * dist}px)`}}>{children}</div>;
}

export function GradText({children, style}: {children: ReactNode; style?: CSSProperties}) {
  return <span style={{...style, backgroundImage: GRAD, WebkitBackgroundClip: 'text', backgroundClip: 'text',
    color: 'transparent', WebkitTextFillColor: 'transparent', paddingBottom: '0.08em'}}>{children}</span>;
}

/** Small uppercase section label. */
export function Label({children, color = C.crimson, style}: {children: ReactNode; color?: string; style?: CSSProperties}) {
  return <div style={{fontSize: 30, fontWeight: 600, letterSpacing: 6, textTransform: 'uppercase', color, ...style}}>
    {children}
  </div>;
}

/** Faint grid with dots at the crossings, as in the reference's gradient scenes. */
export function Grid({color = 'rgba(255,255,255,0.22)', step = 240}: {color?: string; step?: number}) {
  const frame = useCurrentFrame();
  const shift = (frame * 0.6) % step;
  return <AbsoluteFill style={{
    backgroundImage: `linear-gradient(${color} 1.5px, transparent 1.5px), linear-gradient(90deg, ${color} 1.5px, transparent 1.5px), radial-gradient(circle, rgba(255,255,255,0.9) 4px, transparent 5px)`,
    backgroundSize: `${step}px ${step}px, ${step}px ${step}px, ${step}px ${step}px`,
    backgroundPosition: `${shift}px 0, ${shift}px 0, ${shift - step / 2 + 0.75}px ${-step / 2 + 0.75}px`,
    maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 80%)',
    WebkitMaskImage: 'radial-gradient(ellipse at center, black 30%, transparent 80%)',
  }} />;
}

export {clamp};
