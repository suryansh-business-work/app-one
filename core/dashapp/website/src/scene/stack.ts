// Hero and contact scene: the five layers of an app (server, iOS, Android, web, site) stacked into one slab tower,
// with a few small cubes (tests, portals, releases) orbiting. Scrolling pulls the layers apart.
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SceneContext, SceneInput, SceneInstance } from './core';

const LAYERS = 5;
const SATELLITES = 3;

export function create(ctx: SceneContext): SceneInstance {
  const { palette } = ctx;
  const scene = new Scene();
  scene.environment = ctx.env;

  const camera = new PerspectiveCamera(26, 1, 0.1, 100);
  camera.position.set(0, 2.6, 12.5);
  camera.lookAt(0, 0.1, 0);

  scene.add(new AmbientLight(0xffffff, 0.25));
  const key = new DirectionalLight(0xffffff, 2.4);
  key.position.set(4, 7, 5);
  scene.add(key);

  const ceramic = new MeshPhysicalMaterial({ color: palette.body, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.55, envMapIntensity: 0.8 });
  const shade = new MeshPhysicalMaterial({ color: palette.bodyShade, roughness: 0.5 });
  const accent = new MeshPhysicalMaterial({ color: palette.accent, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.5 });
  const dark = new MeshStandardMaterial({ color: palette.dark, roughness: 0.6 });

  const group = new Group();
  scene.add(group);

  const slabGeo = new RoundedBoxGeometry(3.3, 0.4, 3.3, 4, 0.07);
  const insetGeo = new RoundedBoxGeometry(3.05, 0.12, 3.05, 3, 0.04);
  const ledGeo = new BoxGeometry(0.62, 0.07, 0.03);
  const slabs: Group[] = [];
  for (let i = 0; i < LAYERS; i++) {
    const slab = new Group();
    const top = i === LAYERS - 1;
    slab.add(new Mesh(slabGeo, top ? accent : ceramic));
    const inset = new Mesh(insetGeo, top ? shade : dark);
    inset.position.y = -0.13;
    inset.scale.set(0.98, 0.7, 0.98);
    slab.add(inset);
    // Status lights along the front edge.
    for (let k = 0; k < 3; k++) {
      const led = new Mesh(ledGeo, top ? dark : accent);
      led.position.set(-1.1 + k * 0.78, 0.03, 1.66);
      slab.add(led);
    }
    group.add(slab);
    slabs.push(slab);
  }

  const cubeGeo = new RoundedBoxGeometry(0.46, 0.46, 0.46, 3, 0.06);
  const satellites: Mesh[] = [];
  for (let i = 0; i < SATELLITES; i++) {
    const cube = new Mesh(cubeGeo, i === 1 ? accent : ceramic);
    group.add(cube);
    satellites.push(cube);
  }

  return {
    scene,
    camera,
    update({ time, progress, pointerX, pointerY }: SceneInput) {
      const spread = 0.5 + progress * 0.85;
      slabs.forEach((slab, i) => {
        slab.position.y = (i - (LAYERS - 1) / 2) * spread;
        slab.rotation.y = progress * (i - 2) * 0.12;
      });
      group.rotation.y = time * 0.16 - 0.6 + pointerX * 0.35;
      group.rotation.x = 0.1 + pointerY * 0.07;
      satellites.forEach((cube, i) => {
        const a = time * 0.45 + (i * Math.PI * 2) / SATELLITES;
        const r = 3.2 + progress * 0.9;
        cube.position.set(Math.cos(a) * r, Math.sin(time * 0.7 + i * 2) * 0.5 + (i - 1) * 0.55, Math.sin(a) * r);
        cube.rotation.set(time * 0.5 + i, time * 0.4, 0);
      });
    },
    resize(width, height) {
      const aspect = width / height;
      (camera as PerspectiveCamera).aspect = aspect;
      // Keep the whole tower in frame on tall or narrow canvases.
      camera.position.z = 12.5 / Math.min(1, aspect / 1.05);
      (camera as PerspectiveCamera).updateProjectionMatrix();
    },
    dispose() {
      slabGeo.dispose();
      insetGeo.dispose();
      ledGeo.dispose();
      cubeGeo.dispose();
    },
  };
}
