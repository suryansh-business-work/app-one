import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {C, GRAD, GRAD_BG} from '../brand';
import {BlurIn, clamp, GradText, Grid, Label, Rise, Scene, useIn} from '../ui';

/** 30–33.5 s: one codebase, two native apps. */
export function Native({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const l = useIn(26, 16);
  const r = useIn(32, 16);
  const chip = useIn(46, 12);
  const sway = Math.sin(frame / 14) * 6;
  return <Scene tone="dark" duration={duration}>
    <AbsoluteFill style={{flexDirection: 'row', alignItems: 'center', padding: '0 130px', gap: 40}}>
      <div style={{flex: 1}}>
        <Rise at={0}><Label color={C.pink}>Native mobile</Label></Rise>
        <BlurIn at={4} style={{fontSize: 100, fontWeight: 800, letterSpacing: -3.5, lineHeight: 1.05, marginTop: 20, transformOrigin: 'left'}}>One codebase.</BlurIn>
        <BlurIn at={18} style={{fontSize: 100, fontWeight: 800, letterSpacing: -3.5, lineHeight: 1.05, transformOrigin: 'left'}}><GradText>Two native apps.</GradText></BlurIn>
        <Rise at={36} style={{fontSize: 38, color: '#cfcad6', marginTop: 30, lineHeight: 1.4}}>
          Kotlin Multiplatform + Compose: real iOS and Android apps with camera, location and push.
        </Rise>
      </div>
      <div style={{position: 'relative', width: 640, height: 720}}>
        <Phone x={40} rot={-8 + sway * 0.2} t={l} label="iOS" />
        <Phone x={330} rot={8 - sway * 0.2} t={r} label="Android" />
        <div style={{position: 'absolute', left: 120, right: 120, top: 330, textAlign: 'center', padding: '18px 0', borderRadius: 40,
          background: GRAD, fontSize: 30, fontWeight: 700, transform: `scale(${chip})`, boxShadow: '0 20px 50px rgba(209,15,73,0.45)'}}>
          Kotlin Multiplatform
        </div>
      </div>
    </AbsoluteFill>
  </Scene>;
}

function Phone({x, rot, t, label}: {x: number; rot: number; t: number; label: string}) {
  return <div style={{position: 'absolute', left: x, top: 40, width: 270, height: 560, borderRadius: 46,
    border: '6px solid rgba(255,255,255,0.85)', background: C.ink2, opacity: t,
    transform: `translateY(${(1 - t) * 160}px) rotate(${rot}deg)`, overflow: 'hidden', padding: 22}}>
    <div style={{width: 80, height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.3)', margin: '0 auto 26px'}} />
    <div style={{height: 120, borderRadius: 20, background: GRAD, opacity: 0.9}} />
    {[0.9, 0.7, 0.8, 0.55].map((w, i) => <div key={i} style={{height: 18, width: `${w * 100}%`, borderRadius: 9, marginTop: 22,
      background: 'rgba(255,255,255,0.18)'}} />)}
    <div style={{position: 'absolute', bottom: 26, left: 0, right: 0, textAlign: 'center', fontSize: 30, fontWeight: 700}}>{label}</div>
  </div>;
}

const STACK = [
  ['API', 'Rust · Tokio · Axum'],
  ['Database', 'MongoDB'],
  ['Portals', 'React · TypeScript · MUI'],
  ['AI', 'MCP server in every app'],
  ['Delivery', 'Docker · GitHub Actions'],
  ['Quality', '100% server line coverage'],
] as const;

const SPOTS = [[110, 110, -6], [740, 90, 3], [1370, 120, 6], [150, 790, 5], [740, 820, -3], [1330, 790, -5]] as const;

/** 33.5–37 s: engineered to scale. */
export function Stack({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  return <Scene tone="dark" duration={duration}>
    {STACK.map(([k, v], i) => {
      const [x, y, rot] = SPOTS[i];
      return <TechCard key={k} k={k} v={v} x={x} y={y} rot={rot} at={6 + i * 6} bob={Math.sin((frame + i * 20) / 16) * 8} />;
    })}
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', textAlign: 'center'}}>
      <BlurIn at={0} style={{fontSize: 112, fontWeight: 800, letterSpacing: -4}}>Engineered to <GradText>scale</GradText>.</BlurIn>
      <Rise at={20} style={{fontSize: 40, color: '#cfcad6', marginTop: 18}}>The MVP <b style={{color: C.white}}>is</b> the production codebase. No throwaway prototype.</Rise>
    </AbsoluteFill>
  </Scene>;
}

function TechCard({k, v, x, y, rot, at, bob}: {k: string; v: string; x: number; y: number; rot: number; at: number; bob: number}) {
  const t = useIn(at, 13);
  const frame = useCurrentFrame();
  return <div style={{position: 'absolute', left: x, top: y, width: 440, padding: '22px 28px', borderRadius: 22,
    background: C.white, color: C.ink, opacity: frame >= at ? 1 : 0, boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
    transform: `translateY(${bob + (1 - t) * 120}px) rotate(${rot * t}deg) scale(${0.6 + 0.4 * t})`}}>
    <div style={{fontSize: 22, fontWeight: 600, color: C.crimson, letterSpacing: 2, textTransform: 'uppercase'}}>{k}</div>
    <div style={{fontSize: 29, fontWeight: 700, marginTop: 4, whiteSpace: 'nowrap'}}>{v}</div>
  </div>;
}

const MODULES = [
  ['Admin portal', 'Included in every build'],
  ['CRM', 'Leads, deals, follow-ups'],
  ['Analytics', 'Live from the first user'],
  ['Marketing', 'Campaigns per app'],
  ['Email', 'Transactional + marketing'],
  ['SMS & OTP', 'Sign-in and alerts'],
  ['WhatsApp', 'Messages to customers'],
  ['MCP tools', 'For your AI agents'],
] as const;

/** 37–43 s: the business tools that come with it. */
export function Operations({duration}: {duration: number}) {
  const frame = useCurrentFrame();
  const drift = interpolate(frame, [0, duration], [0, -20], clamp);
  return <Scene tone="gradient" duration={duration} background={GRAD_BG}>
    <Grid />
    <div style={{position: 'absolute', top: 120, width: '100%', textAlign: 'center'}}>
      <BlurIn at={0} style={{fontSize: 120, fontWeight: 800, letterSpacing: -4}}>Not just an app.</BlurIn>
      <Rise at={18} style={{fontSize: 46, fontWeight: 500, marginTop: 8, opacity: 0.95}}>Run the whole business from one platform.</Rise>
    </div>
    <div style={{position: 'absolute', top: 470, left: 170, right: 170, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 30,
      transform: `translateY(${drift}px)`}}>
      {MODULES.map(([name, note], i) => <Tile key={name} name={name} note={note} at={34 + i * 6} />)}
    </div>
  </Scene>;
}

function Tile({name, note, at}: {name: string; note: string; at: number}) {
  const t = useIn(at, 12);
  const frame = useCurrentFrame();
  return <div style={{padding: '30px 30px', borderRadius: 26, background: 'rgba(255,255,255,0.14)',
    border: '1.5px solid rgba(255,255,255,0.35)', backdropFilter: 'blur(8px)', opacity: frame >= at ? Math.min(1, t * 1.5) : 0,
    transform: `translateY(${(1 - t) * 60}px) scale(${0.8 + 0.2 * t})`}}>
    <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 10px)', gap: 4, marginBottom: 18}}>
      {Array.from({length: 9}, (_, j) => <div key={j} style={{width: 10, height: 10, background: C.white, opacity: [1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5, 1][j]}} />)}
    </div>
    <div style={{fontSize: 40, fontWeight: 700}}>{name}</div>
    <div style={{fontSize: 25, opacity: 0.85, marginTop: 4}}>{note}</div>
  </div>;
}
