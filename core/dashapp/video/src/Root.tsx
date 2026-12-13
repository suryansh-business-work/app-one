import {Composition} from 'remotion';
import {Explainer, FPS, TOTAL} from './Explainer';

export function Root() {
  return <Composition id="DashAppExplainer" component={Explainer} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />;
}
