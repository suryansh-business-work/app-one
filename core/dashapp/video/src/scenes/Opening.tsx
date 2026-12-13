import {AbsoluteFill, Easing, interpolate, useCurrentFrame} from 'remotion';
import {C, GRAD_BG} from '../brand';
import {BlurIn, clamp, GradText, Grid, Label, LogoMark, Rise, Scene, useIn, Wordmark} from '../ui';

/** 0–4 s: the hook. */
export function Hook({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const lift = interpolate(frame, [58, 76], [0, -70], {...clamp, easing: Easing.inOut(Easing.cubic)});
  return <Scene tone="light" duration={duration}>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column'}}>
      <div style={{transform: `translateY(${lift}px)`, textAlign: 'center'}}>
        <Rise at={2} style={{fontSize: 64, fontWeight: 600, color: C.gray}}>Got an</Rise>
        <BlurIn at={8} style={{fontSize: 190, fontWeight: 800, letterSpacing: -6, lineHeight: 1.05}}>
          <GradText>app idea?</GradText>
        </BlurIn>
      </div>
      <Rise at={66} style={{position: 'absolute', top: 700, fontSize: 52, fontWeight: 500, color: C.ink}}>
        Building it the usual way is <b style={{fontWeight: 700}}>slow</b>, <b style={{fontWeight: 700}}>costly</b> and <b style={{fontWeight: 700}}>risky</b>.
      </Rise>
    </AbsoluteFill>
  </Scene>;
}

const PAINS = [
  ['Months', 'before a single real user'],
  ['Budget', 'spent before the idea is tested'],
  ['Features', 'built on guesses'],
  ['Prototypes', 'rebuilt from zero'],
] as const;

/** 4–11 s: what goes wrong without a platform. */
export function Problem({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const strike = (i: number) => interpolate(frame, [118 + i * 6, 132 + i * 6], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  const dim = interpolate(frame, [150, 165], [1, 0.12], clamp);
  return <Scene tone="dark" duration={duration}>
    <AbsoluteFill style={{padding: '150px 0 0 250px'}}>
      <div style={{opacity: dim, filter: `blur(${(1 - dim) * 6}px)`}}>
        <Rise at={0}><Label color={C.pink}>The usual way</Label></Rise>
        <div style={{marginTop: 50, display: 'flex', flexDirection: 'column', gap: 34}}>
          {PAINS.map(([big, rest], i) => {
            const s = strike(i);
            return <Rise key={big} at={14 + i * 20} dist={80}>
              <div style={{position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 34, fontSize: 76}}>
                <XMark at={14 + i * 20} />
                <span><b style={{fontWeight: 800}}>{big}</b> <span style={{fontWeight: 400, color: '#cfcad6'}}>{rest}</span></span>
                <div style={{position: 'absolute', left: 100, top: '52%', height: 8, borderRadius: 4,
                  width: `calc((100% - 100px) * ${s})`, background: C.crimson}} />
              </div>
            </Rise>;
          })}
        </div>
      </div>
    </AbsoluteFill>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <BlurIn at={158} style={{fontSize: 140, fontWeight: 800, letterSpacing: -4}}>
        There's a <span style={{color: C.pink}}>faster</span> way.
      </BlurIn>
    </AbsoluteFill>
  </Scene>;
}

function XMark({at}: {at: number}) {
  const t = useIn(at + 6, 10);
  return <svg width={66} height={66} viewBox="0 0 66 66" style={{transform: `scale(${t}) rotate(${(1 - t) * -90}deg)`, flex: 'none'}}>
    <circle cx={33} cy={33} r={31} fill={C.crimson} />
    <path d="M22 22 L44 44 M44 22 L22 44" stroke={C.white} strokeWidth={7} strokeLinecap="round" />
  </svg>;
}

/** 11–16 s: the brand. */
export function Reveal({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [0, duration], [1, 1.06]);
  return <Scene tone="gradient" duration={duration} background={GRAD_BG}>
    <Grid />
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', transform: `scale(${zoom})`}}>
      <Rise at={0} style={{marginBottom: 46}}><Label color="rgba(255,255,255,0.85)">Meet</Label></Rise>
      <LogoMark width={330} cell={C.white} bar={C.white} assembleAt={4} />
      <BlurIn at={34} style={{marginTop: 54}}>
        <Wordmark size={150} color={C.white} sub="rgba(255,255,255,0.82)" dot={C.white} />
      </BlurIn>
      <div style={{marginTop: 56, display: 'flex', gap: 30, fontSize: 50, fontWeight: 600}}>
        {['Build fast.', 'Validate early.', 'Scale confidently.'].map((t, i) =>
          <Rise key={t} at={66 + i * 12} dist={40}>{t}</Rise>)}
      </div>
    </AbsoluteFill>
  </Scene>;
}
