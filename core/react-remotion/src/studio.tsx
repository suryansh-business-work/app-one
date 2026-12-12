import {AbsoluteFill, Composition, Img, Still, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import sample from '../example/project.json';
import {projectSchema, type Project} from './schema';

const defaults = projectSchema.parse(sample);
const framesPerStep = 60;

function Artwork({project, platform, animated = false}: {
  project: Project;
  platform: 'ios' | 'android';
  animated?: boolean;
}) {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const wide = width > height;
  const step = project.steps[animated ? Math.floor(frame / framesPerStep) % project.steps.length : 0];
  const inset = Math.round(width * 0.065);
  const opacity = animated ? interpolate(frame % framesPerStep, [0, 7], [0.65, 1], {extrapolateRight: 'clamp'}) : 1;
  return <AbsoluteFill style={{background: project.theme.background, color: project.theme.foreground,
    fontFamily: 'Arial, sans-serif', padding: inset, gap: inset / 2,
    flexDirection: wide ? 'row' : 'column', alignItems: 'center', justifyContent: 'center'}}>
    <div style={{width: wide ? '60%' : '100%', textAlign: wide ? 'left' : 'center'}}>
      <div style={{fontSize: width * 0.035, color: project.theme.accent, fontWeight: 600}}>{project.name}</div>
      <div style={{fontSize: width * (wide ? 0.069 : 0.087), lineHeight: 1.05, marginTop: inset / 2,
        fontWeight: 700, overflowWrap: 'anywhere'}}>{animated ? step.title : project.headline}</div>
    </div>
    <Img src={staticFile(step[platform])} style={{width: wide ? '35%' : '92%', height: wide ? '100%' : '64%',
      objectFit: 'contain', opacity}} />
  </AbsoluteFill>;
}

const Banner = (project: Project) => <Artwork project={project} platform="ios" />;
const PlayStore = (project: Project) => <Artwork project={project} platform="android" />;
const Walkthrough = (project: Project) => <Artwork project={project} platform="ios" animated />;

export function MarketingStudio() {
  return <>
    <Still id="Banner" component={Banner} defaultProps={defaults} width={1200} height={630} />
    <Still id="AppStore" component={Banner} defaultProps={defaults} width={1320} height={2868} />
    <Still id="PlayStore" component={PlayStore} defaultProps={defaults} width={1080} height={1920} />
    <Composition id="Walkthrough" component={Walkthrough} defaultProps={defaults} fps={24}
      width={1280} height={720} durationInFrames={defaults.steps.length * framesPerStep}
      calculateMetadata={({props}) => ({durationInFrames: projectSchema.parse(props).steps.length * framesPerStep})} />
  </>;
}
