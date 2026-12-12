import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {C, GRAD} from '../brand';
import {BlurIn, clamp, GradText, Label, Rise, Scene, useIn} from '../ui';

const WORDS = ['product', 'iOS app', 'Android app', 'web app', 'admin portal', 'MVP'];
const FIRST = 22;
const EVERY = 15;

/** 16–21 s: what DashApp is, as a word ticker. */
export function WhatWeBuild({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  // Position along the list: each change springs to the next word.
  let pos = 0;
  for (let i = 1; i < WORDS.length; i++) {
    pos += spring({frame: frame - FIRST - (i - 1) * EVERY, fps, config: {damping: 16, mass: 0.6, stiffness: 160}});
  }
  const check = useIn(10, 10);
  const lineUp = interpolate(frame, [100, 116], [0, -90], {...clamp, easing: Easing.inOut(Easing.cubic)});
  const row = 128;
  return <Scene tone="light" duration={duration}>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 36, transform: `translateY(${lineUp}px)`, marginLeft: -60}}>
        <BlurIn at={0} style={{fontSize: 110, fontWeight: 700, color: C.ink, whiteSpace: 'nowrap'}}>
          We build your
        </BlurIn>
        <div style={{width: 96, height: 96, borderRadius: 20, background: GRAD, display: 'grid', placeItems: 'center',
          transform: `scale(${check})`, boxShadow: '0 18px 40px rgba(209,15,73,0.3)'}}>
          <svg width={58} height={58} viewBox="0 0 58 58">
            <path d="M12 30 L25 42 L47 17" fill="none" stroke={C.white} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round"
              strokeDasharray={60} strokeDashoffset={60 * (1 - useIn(16, 14))} />
          </svg>
        </div>
        <div style={{position: 'relative', width: 760, height: row}}>
          {WORDS.map((w, i) => {
            const d = i - pos;
            const near = Math.max(0, 1 - Math.abs(d));
            const opacity = Math.abs(d) > 2.4 ? 0 : near * 0.82 + 0.18 * Math.max(0, 1 - Math.abs(d) / 2.6);
            const last = i === WORDS.length - 1;
            return <div key={w} style={{position: 'absolute', left: 0, top: 0, height: row, display: 'flex', alignItems: 'center',
              transform: `translateY(${d * row * 0.62}px) scale(${0.62 + 0.38 * near})`, transformOrigin: 'left center',
              opacity, fontSize: 110, fontWeight: 700, whiteSpace: 'nowrap', color: near > 0.5 ? C.ink : '#c9c4d0'}}>
              {last && near > 0.5 ? <GradText>{w}</GradText> : w}
            </div>;
          })}
        </div>
      </div>
      <div style={{position: 'absolute', top: 600, textAlign: 'center'}}>
        <BlurIn at={106} style={{fontSize: 150, fontWeight: 800, letterSpacing: -5}}>in <GradText>30 days</GradText>.</BlurIn>
        <Rise at={122} style={{fontSize: 44, color: C.gray, fontWeight: 500, marginTop: 6}}>
          From a signed PRD to a working product. Native apps, web, portals and API.
        </Rise>
      </div>
    </AbsoluteFill>
  </Scene>;
}

const STEPS = [
  {from: 1, to: 4, title: 'Scope', body: 'PRD becomes a signed build plan'},
  {from: 5, to: 9, title: 'Design', body: 'Flows, screens, data model'},
  {from: 10, to: 17, title: 'Build with AI', body: 'Agents code, engineers review'},
  {from: 18, to: 21, title: 'Integrate', body: 'Sign-in, SMS, maps, analytics'},
  {from: 22, to: 26, title: 'Test & secure', body: 'Unit, end-to-end, load, security'},
  {from: 27, to: 30, title: 'Launch', body: 'Live web app + store submissions'},
] as const;

const TRACK_L = 210;
const TRACK_W = 1500;
const TRACK_Y = 640;
const COUNT_FROM = 22;
const COUNT_TO = 214;

/** 21–30 s: the 30-day journey with a running day counter. */
export function Journey({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [COUNT_FROM, COUNT_TO], [0, 1], {...clamp, easing: Easing.inOut(Easing.quad)});
  const day = Math.round(p * 30);
  const done = frame >= COUNT_TO;
  const flash = useIn(COUNT_TO, 9);
  const x = (d: number) => TRACK_L + ((d - 1) / 29) * TRACK_W;
  return <Scene tone="light" duration={duration}>
    <div style={{position: 'absolute', top: 110, left: 0, right: 0, textAlign: 'center'}}>
      <Rise at={0}><Label>The 30-day build</Label></Rise>
      <BlurIn at={4} style={{fontSize: 170, fontWeight: 800, letterSpacing: -5, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums',
        color: done ? undefined : C.ink, transform: `scale(${1 + flash * 0.06 - (done ? 0.06 * flash * flash : 0)})`}}>
        {done ? <GradText>Day 30 · Live</GradText> : <>Day {day}</>}
      </BlurIn>
    </div>
    {/* track */}
    <div style={{position: 'absolute', left: TRACK_L, top: TRACK_Y - 7, width: TRACK_W, height: 14, borderRadius: 7, background: C.line}} />
    <div style={{position: 'absolute', left: TRACK_L, top: TRACK_Y - 7, width: TRACK_W * p, height: 14, borderRadius: 7,
      background: GRAD, boxShadow: '0 6px 24px rgba(209,15,73,0.35)'}} />
    <div style={{position: 'absolute', left: TRACK_L + TRACK_W * p - 18, top: TRACK_Y - 18, width: 36, height: 36, borderRadius: 18,
      background: C.white, border: `7px solid ${C.crimson}`, opacity: frame > COUNT_FROM - 4 ? 1 : 0}} />
    {STEPS.map((s, i) => {
      const reachedAt = COUNT_FROM + ((s.from - 1) / 30) * (COUNT_TO - COUNT_FROM) * 0.92;
      return <Milestone key={s.title} i={i} x={x(s.from)} at={Math.max(10, reachedAt)} {...s} />;
    })}
    <Rise at={COUNT_TO + 6} style={{position: 'absolute', top: 930, width: '100%', textAlign: 'center', fontSize: 40,
      fontWeight: 500, color: C.gray}}>
      Mobile web live on your domain on day 31. iOS and Android go to store review.
    </Rise>
  </Scene>;
}

function Milestone({i, x, at, from, to, title, body}: {i: number; x: number; at: number; from: number; to: number; title: string; body: string}) {
  const t = useIn(at, 14);
  const frame = useCurrentFrame();
  const up = i % 2 === 0;
  const visible = frame >= at ? 1 : 0;
  return <>
    <div style={{position: 'absolute', left: x - 11, top: TRACK_Y - 11, width: 22, height: 22, borderRadius: 11,
      background: C.ink, transform: `scale(${t})`, opacity: visible}} />
    <div style={{position: 'absolute', left: x - 1.5, top: up ? TRACK_Y - 64 : TRACK_Y + 14, width: 3, height: 50 * t,
      background: C.line, opacity: visible}} />
    <div style={{position: 'absolute', left: x - 170, width: 340, top: up ? TRACK_Y - 236 : TRACK_Y + 64, opacity: visible * Math.min(1, t * 1.5),
      transform: `translateY(${(1 - t) * (up ? 30 : -30)}px) scale(${0.85 + 0.15 * t})`,
      background: C.white, borderRadius: 24, padding: '22px 26px', boxShadow: '0 20px 50px rgba(20,18,24,0.10)',
      border: `1px solid ${C.line}`}}>
      <div style={{fontSize: 22, fontWeight: 600, color: C.crimson, letterSpacing: 1}}>DAY {from}–{to}</div>
      <div style={{fontSize: 38, fontWeight: 700, color: C.ink, lineHeight: 1.2, marginTop: 2}}>{title}</div>
      <div style={{fontSize: 23, color: C.gray, marginTop: 6, lineHeight: 1.3}}>{body}</div>
    </div>
  </>;
}
