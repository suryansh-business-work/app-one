// "How it works" scene: a dark box whose four sides fold open and whose lid lifts away as you scroll,
// releasing the accent cube (the finished app) that was inside.
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SceneContext, SceneInput, SceneInstance } from './core';

const SIDE = 3;
const HEIGHT = 2.2;
const OPEN = 1.7; // radians: how far each side folds out

export function create(ctx: SceneContext): SceneInstance {
  const { palette } = ctx;
  const scene = new Scene();
  scene.environment = ctx.env;
  const camera = new PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 4.2, 9.5);
  camera.lookAt(0, 0.7, 0);

  scene.add(new AmbientLight(0xffffff, 0.3));
  const key = new DirectionalLight(0xffffff, 2.6);
  key.position.set(3, 8, 6);
  scene.add(key);

  const panelMat = new MeshStandardMaterial({ color: palette.dark, roughness: 0.65, metalness: 0.1 });
  const edgeMat = new LineBasicMaterial({ color: palette.bodyShade, transparent: true, opacity: 0.75 });
  const accentMat = new MeshPhysicalMaterial({ color: palette.accent, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.5 });

  const root = new Group();
  scene.add(root);

  const floorGeo = new BoxGeometry(SIDE, 0.1, SIDE);
  const floor = new Mesh(floorGeo, panelMat);
  root.add(floor, new LineSegments(new EdgesGeometry(floorGeo), edgeMat));

  const sideGeoZ = new BoxGeometry(SIDE, HEIGHT, 0.07);
  const sideGeoX = new BoxGeometry(0.07, HEIGHT, SIDE);
  const makeSide = (geo: BoxGeometry, x: number, z: number) => {
    const pivot = new Group();
    pivot.position.set(x, 0.05, z);
    const panel = new Mesh(geo, panelMat);
    panel.position.y = HEIGHT / 2;
    const edges = new LineSegments(new EdgesGeometry(geo), edgeMat);
    edges.position.y = HEIGHT / 2;
    pivot.add(panel, edges);
    root.add(pivot);
    return pivot;
  };
  const front = makeSide(sideGeoZ, 0, SIDE / 2);
  const back = makeSide(sideGeoZ, 0, -SIDE / 2);
  const right = makeSide(sideGeoX, SIDE / 2, 0);
  const left = makeSide(sideGeoX, -SIDE / 2, 0);

  const lidGeo = new BoxGeometry(SIDE, 0.08, SIDE);
  const lid = new Group();
  lid.add(new Mesh(lidGeo, panelMat), new LineSegments(new EdgesGeometry(lidGeo), edgeMat));
  root.add(lid);

  const cubeGeo = new RoundedBoxGeometry(1.15, 1.15, 1.15, 4, 0.08);
  const cube = new Mesh(cubeGeo, accentMat);
  root.add(cube);

  return {
    scene,
    camera,
    update({ time, progress, pointerX }: SceneInput) {
      const open = progress * OPEN;
      front.rotation.x = open;
      back.rotation.x = -open;
      right.rotation.z = -open;
      left.rotation.z = open;
      lid.position.y = HEIGHT + 0.1 + progress * 1.6;
      lid.rotation.set(progress * 0.5, progress * 0.7, progress * -0.25);
      cube.position.y = 0.7 + progress * 0.85;
      cube.rotation.y = time * 0.5;
      cube.rotation.x = time * 0.25;
      root.rotation.y = -0.55 + pointerX * 0.15 + progress * 0.25;
    },
    resize(width, height) {
      const aspect = width / height;
      const cam = camera as PerspectiveCamera;
      cam.aspect = aspect;
      cam.position.z = 9.5 / Math.min(1, aspect / 1.4);
      cam.updateProjectionMatrix();
    },
    dispose() {
      [floorGeo, sideGeoZ, sideGeoX, lidGeo, cubeGeo].forEach((g) => g.dispose());
    },
  };
}
