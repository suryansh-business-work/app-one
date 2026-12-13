import {AbsoluteFill, Easing, interpolate, useCurrentFrame} from 'remotion';
import {C, EMAIL, GRAD, SITE} from '../brand';
import {BlurIn, clamp, GradText, Label, LogoMark, Rise, Scene, useIn, Wordmark} from '../ui';

// The sample funnel shown on dashapp.cloud/market-validation.
const FUNNEL = [['Visited', 100], ['Signed up', 46], ['Activated', 28], ['Returned in week 1', 17], ['Paid', 4]] as const;
const DECISIONS = [
  ['Continue', 'Users come back. Grow acquisition.'],
  ['Improve', 'One step loses people. Fix it.'],
  ['Pivot', 'They love something else. Rescope.'],
  ['Scale', 'Retention holds. Add capacity.'],
] as const;

/** 43–50 s: validation from the first user. */
export function Validation({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const decideFrom = 112;
  const active = Math.min(DECISIONS.length - 1, Math.max(-1, Math.floor((frame - decideFrom) / 22)));
  return <Scene tone="light" duration={duration}>
    <div style={{position: 'absolute', top: 100, left: 150}}>
      <Rise at={0}><Label>Market validation</Label></Rise>
      <BlurIn at={4} style={{fontSize: 104, fontWeight: 800, letterSpacing: -4, marginTop: 10, transformOrigin: 'left'}}>
        Real users. <GradText>Real numbers.</GradText>
      </BlurIn>
    </div>
    <div style={{position: 'absolute', top: 400, left: 150, width: 860}}>
      {FUNNEL.map(([name, n], i) => <Bar key={name} name={name} n={n} at={26 + i * 9} />)}
      <Rise at={70} style={{fontSize: 22, color: C.mute, marginTop: 10}}>Sample funnel. Analytics are wired in from day one.</Rise>
    </div>
    <div style={{position: 'absolute', top: 400, left: 1120, width: 660}}>
      <Rise at={decideFrom - 14} style={{fontSize: 40, fontWeight: 700, marginBottom: 20}}>Then decide what's next:</Rise>
      {DECISIONS.map(([name, why], i) => {
        const on = i === active;
        const seen = frame >= decideFrom - 10 + i * 4;
        return <div key={name} style={{display: 'flex', alignItems: 'baseline', gap: 22, padding: '14px 26px', borderRadius: 20, marginBottom: 10,
          background: on ? C.ink : 'transparent', color: on ? C.white : C.ink, opacity: seen ? (on ? 1 : 0.45) : 0,
          transform: `translateX(${seen ? 0 : 40}px) scale(${on ? 1.03 : 1})`}}>
          <div style={{fontSize: 46, fontWeight: 800, width: 230, color: on ? C.pink : C.ink}}>{name}</div>
          <div style={{fontSize: 24, fontWeight: 500}}>{why}</div>
        </div>;
      })}
    </div>
  </Scene>;
}

function Bar({name, n, at}: {name: string; n: number; at: number}) {
  const t = useIn(at, 20);
  const frame = useCurrentFrame();
  return <div style={{marginBottom: 18, opacity: frame >= at ? 1 : 0}}>
    <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 28, fontWeight: 600, marginBottom: 6}}>
      <span>{name}</span><span style={{fontVariantNumeric: 'tabular-nums'}}>{Math.round(n * t)}%</span>
    </div>
    <div style={{height: 26, borderRadius: 13, background: C.line}}>
      <div style={{height: 26, borderRadius: 13, width: `${Math.max(3, n) * t}%`, background: GRAD}} />
    </div>
  </div>;
}

const STAGES = [['01', 'MVP'], ['02', 'Validation'], ['03', 'Growth'], ['04', 'Enterprise']] as const;

/** 50–54 s: grow the same app. */
export function Scale({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const fill = interpolate(frame, [22, 88], [0, 1], {...clamp, easing: Easing.inOut(Easing.cubic)});
  const left = 260;
  const width = 1400;
  return <Scene tone="dark" duration={duration}>
    <div style={{position: 'absolute', top: 170, width: '100%', textAlign: 'center'}}>
      <BlurIn at={0} style={{fontSize: 112, fontWeight: 800, letterSpacing: -4}}>Grow the <GradText>same</GradText> app.</BlurIn>
      <Rise at={12} style={{fontSize: 42, color: '#cfcad6', marginTop: 8}}>Add modules, integrations and capacity. Never rebuild.</Rise>
    </div>
    <div style={{position: 'absolute', left, top: 640, width, height: 8, borderRadius: 4, background: 'rgba(255,255,255,0.15)'}} />
    <div style={{position: 'absolute', left, top: 640, width: width * fill, height: 8, borderRadius: 4, background: GRAD}} />
    {STAGES.map(([n, name], i) => {
      const at = i / (STAGES.length - 1);
      const lit = fill >= at - 0.001;
      return <div key={name} style={{position: 'absolute', left: left + width * at - 150, width: 300, top: 600, textAlign: 'center'}}>
        <div style={{width: 88, height: 88, margin: '0 auto', borderRadius: 44, display: 'grid', placeItems: 'center',
          background: lit ? GRAD : C.ink2, border: `3px solid ${lit ? 'transparent' : 'rgba(255,255,255,0.25)'}`,
          fontSize: 30, fontWeight: 700, transform: `scale(${lit ? 1 : 0.85})`}}>{n}</div>
        <div style={{fontSize: 42, fontWeight: 700, marginTop: 20, opacity: lit ? 1 : 0.4}}>{name}</div>
      </div>;
    })}
  </Scene>;
}

/** 54–60 s: logo and contact. No watermark: the logo is the whole frame. */
export function EndCard({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const btn = useIn(64, 13);
  const cursorIn = interpolate(frame, [92, 112], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  const press = interpolate(frame, [114, 118, 124], [0, 1, 0], clamp);
  const ripple = interpolate(frame, [116, 140], [0, 1], clamp);
  return <Scene tone="light" duration={duration + 10} watermark={false}>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column'}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 40}}>
        <LogoMark width={250} assembleAt={2} />
        <BlurIn at={22}><Wordmark size={118} /></BlurIn>
      </div>
      <BlurIn at={42} style={{fontSize: 84, fontWeight: 800, letterSpacing: -3, marginTop: 80}}>
        Let's build your <GradText>MVP</GradText>.
      </BlurIn>
      <div style={{position: 'relative', marginTop: 50}}>
        <div style={{position: 'absolute', inset: 0, borderRadius: 60, border: `4px solid ${C.crimson}`,
          transform: `scale(${1 + ripple * 0.25})`, opacity: (1 - ripple) * (frame > 116 ? 0.8 : 0)}} />
        <div style={{display: 'flex', alignItems: 'center', gap: 22, padding: '26px 56px', borderRadius: 60, background: GRAD,
          color: C.white, fontSize: 50, fontWeight: 700, boxShadow: '0 24px 60px rgba(209,15,73,0.35)',
          opacity: Math.min(1, btn * 1.5), transform: `scale(${(0.7 + 0.3 * btn) * (1 - press * 0.06)})`}}>
          <svg width={52} height={40} viewBox="0 0 52 40">
            <rect x={3} y={3} width={46} height={34} rx={6} fill="none" stroke={C.white} strokeWidth={5} />
            <path d="M5 7 L26 23 L47 7" fill="none" stroke={C.white} strokeWidth={5} strokeLinejoin="round" />
          </svg>
          {EMAIL}
        </div>
        <svg width={64} height={64} viewBox="0 0 24 24" style={{position: 'absolute', right: 40 - (1 - cursorIn) * 160,
          bottom: -46 - (1 - cursorIn) * 120, opacity: cursorIn, transform: `scale(${1 - press * 0.15})`}}>
          <path d="M4 2 L4 19 L8.5 15 L11.5 22 L14.5 20.7 L11.6 14 L18 14 Z" fill={C.white} stroke={C.ink} strokeWidth={1.4} strokeLinejoin="round" />
        </svg>
      </div>
      <Rise at={128} style={{marginTop: 54, fontSize: 36, fontWeight: 500, color: C.gray}}>
        Contact us · <b style={{color: C.ink}}>{SITE}</b>
      </Rise>
    </AbsoluteFill>
  </Scene>;
}
