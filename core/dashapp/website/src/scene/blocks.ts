// Features scene: five isometric blocks (API, iOS, Android, web, site). The active feature step changes their state:
// 0 brief (accent seams), 1 standards (shared plate), 2 portals (accent labels), 3 integrations (routes),
// 4 releases (blocks lift off), 5 marketing (screenshot frames float above).
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SceneContext, SceneInput, SceneInstance } from './core';

interface State { seam: number; plate: number; routes: number; lift: number; frames: number; label: number }
const STATES: State[] = [
  { seam: 1, plate: 0, routes: 0, lift: 0, frames: 0, label: 0 },
  { seam: 0.2, plate: 1, routes: 0, lift: 0, frames: 0, label: 0 },
  { seam: 0.2, plate: 0, routes: 0, lift: 0, frames: 0, label: 1 },
  { seam: 0, plate: 0, routes: 1, lift: 0, frames: 0, label: 0 },
  { seam: 0, plate: 0, routes: 0, lift: 1, frames: 0, label: 0 },
  { seam: 0, plate: 0, routes: 0, lift: 0, frames: 1, label: 0 },
];

const BLOCKS = [
  { name: 'API', x: 0, z: 0 },
  { name: 'IOS', x: -2.6, z: -2.6 },
  { name: 'ANDROID', x: 2.6, z: -2.6 },
  { name: 'WEB', x: -2.6, z: 2.6 },
  { name: 'SITE', x: 2.6, z: 2.6 },
];

const damp = (current: number, target: number, rate: number, dt: number) => current + (target - current) * (1 - Math.exp(-rate * dt));

function labelTexture(text: string, ink: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = ink;
  g.font = '400 64px Michroma, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function hatchTexture(color: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = color;
  g.lineWidth = 3;
  for (let i = -128; i < 256; i += 16) {
    g.beginPath();
    g.moveTo(i, 128);
    g.lineTo(i + 128, 0);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(6, 6);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export async function create(ctx: SceneContext): Promise<SceneInstance> {
  const { palette } = ctx;
  await document.fonts.load('400 64px Michroma');

  const scene = new Scene();
  scene.environment = ctx.env;
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
  camera.position.set(10, 9, 10);
  camera.lookAt(0, 0.2, 0);

  scene.add(new AmbientLight(0xffffff, 0.35));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(5, 9, 3);
  scene.add(key);

  const lid = new MeshPhysicalMaterial({ color: palette.body, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.55, envMapIntensity: 0.8 });
  const bodyMat = new MeshPhysicalMaterial({ color: palette.bodyShade.clone().multiplyScalar(0.78), roughness: 0.6, envMapIntensity: 0.6 });
  const accentCss = `#${palette.accent.getHexString()}`;
  const inkCss = `#${palette.ink.getHexString()}`;
  const seamMat = new MeshBasicMaterial({ color: palette.accent, transparent: true });
  const routeMat = new MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0 });
  const frameMat = new MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0, side: DoubleSide });

  const root = new Group();
  scene.add(root);

  // Shared hatched plate (standards).
  const hatch = hatchTexture(accentCss);
  const plateMat = new MeshBasicMaterial({ map: hatch, transparent: true, opacity: 0, depthWrite: false });
  const plate = new Mesh(new PlaneGeometry(9.4, 9.4), plateMat);
  plate.rotation.x = -Math.PI / 2;
  plate.position.y = -0.68;
  root.add(plate);

  const bodyGeo = new RoundedBoxGeometry(2.1, 0.8, 2.1, 3, 0.05);
  const lidGeo = new RoundedBoxGeometry(2.2, 0.22, 2.2, 3, 0.06);
  const seamGeo = new BoxGeometry(2.14, 0.035, 2.14);
  const planeGeo = new PlaneGeometry(1.7, 0.85);
  const frameGeo = new BoxGeometry(1.5, 0.03, 1.0);

  const blocks = BLOCKS.map((b, i) => {
    const g = new Group();
    g.position.set(b.x, 0, b.z);
    const body = new Mesh(bodyGeo, bodyMat);
    body.position.y = -0.28;
    const top = new Mesh(lidGeo, lid);
    top.position.y = 0.23;
    const seam = new Mesh(seamGeo, seamMat);
    seam.position.y = 0.1;
    const ink = new MeshBasicMaterial({ map: labelTexture(b.name, inkCss), transparent: true });
    const accentLabel = new MeshBasicMaterial({ map: labelTexture(b.name, accentCss), transparent: true, opacity: 0 });
    const label = new Mesh(planeGeo, ink);
    const labelHot = new Mesh(planeGeo, accentLabel);
    for (const m of [label, labelHot]) {
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = Math.PI / 4;
      m.position.y = 0.35;
    }
    labelHot.position.y = 0.352;
    const frame = new Mesh(frameGeo, frameMat);
    frame.position.y = 1.7;
    frame.rotation.y = Math.PI / 4;
    g.add(body, top, seam, label, labelHot, frame);
    root.add(g);
    return { g, frame, accentLabel, order: i };
  });

  // Integration routes: L-shaped accent lines from each outer block to the centre.
  const routes = new Group();
  const seg = (x: number, z: number, w: number, d: number) => {
    const m = new Mesh(new BoxGeometry(w, 0.03, d), routeMat);
    m.position.set(x, -0.66, z);
    routes.add(m);
  };
  for (const b of BLOCKS.slice(1)) {
    seg(b.x / 2, b.z, Math.abs(b.x), 0.07); // along x at the block's z
    seg(0, b.z / 2, 0.07, Math.abs(b.z)); // along z up to the centre
  }
  root.add(routes);

  const cur: State = { ...STATES[0]! };

  return {
    scene,
    camera,
    update({ dt, step, pointerX, pointerY }: SceneInput) {
      const target = STATES[Math.max(0, Math.min(STATES.length - 1, step))]!;
      for (const k of Object.keys(cur) as (keyof State)[]) cur[k] = damp(cur[k], target[k], 5, dt);
      seamMat.opacity = cur.seam;
      plateMat.opacity = cur.plate * 0.55;
      routeMat.opacity = cur.routes;
      frameMat.opacity = cur.frames;
      blocks.forEach((b, i) => {
        b.g.position.y = cur.lift * (0.7 + i * 0.28) + Math.sin(performance.now() / 1400 + i) * 0.02;
        b.frame.visible = cur.frames > 0.02;
        b.accentLabel.opacity = cur.label;
      });
      root.rotation.y = pointerX * 0.08;
      root.position.y = -pointerY * 0.08;
    },
    resize(width, height) {
      const aspect = width / height;
      // Fit the whole layout: height-bound on wide canvases, width-bound on tall ones.
      const half = aspect < 1.1 ? 4.1 * (1.1 / aspect) : 4.1;
      const cam = camera as OrthographicCamera;
      cam.left = -half * aspect;
      cam.right = half * aspect;
      cam.top = half;
      cam.bottom = -half;
      cam.updateProjectionMatrix();
    },
    dispose() {
      [bodyGeo, lidGeo, seamGeo, planeGeo, frameGeo].forEach((g) => g.dispose());
      hatch.dispose();
    },
  };
}
