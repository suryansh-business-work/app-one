// Shared WebGL plumbing for the <dash-scene> element. Browser-only: exercised by the Playwright specs, not unit tests.
import {
  NeutralToneMapping,
  Camera,
  Color,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Texture,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface Palette {
  body: Color;
  bodyShade: Color;
  dark: Color;
  ink: Color;
  accent: Color;
}

export interface SceneContext {
  renderer: WebGLRenderer;
  palette: Palette;
  env: Texture;
}

export interface SceneInput {
  /** Seconds since the scene started. */
  time: number;
  /** Seconds since the previous frame. */
  dt: number;
  /** 0..1, set by the scroll choreography. */
  progress: number;
  /** Active step (features scene). */
  step: number;
  /** Pointer position, -1..1 from the viewport centre. */
  pointerX: number;
  pointerY: number;
}

export interface SceneInstance {
  scene: Scene;
  camera: Camera;
  update(input: SceneInput): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export type SceneModule = { create(ctx: SceneContext): SceneInstance | Promise<SceneInstance> };

/** Reads the theme colours from CSS variables, so the scenes follow light and dark mode. */
export function readPalette(el: Element): Palette {
  const css = getComputedStyle(el);
  const get = (name: string, fallback: string) => new Color((css.getPropertyValue(name).trim() || fallback) as string);
  return {
    body: get('--scene-body', '#ecebe8'),
    bodyShade: get('--scene-body-shade', '#c9c6c2'),
    dark: get('--scene-dark', '#2b2830'),
    ink: get('--scene-ink', '#1f1a24'),
    accent: get('--color-accent', '#ff1f5b'),
  };
}

export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  // Neutral tone mapping keeps the brand colours saturated (ACES washes the accent out to pastel).
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

/** Soft studio reflections without downloading an HDR file. */
export function createEnvironment(renderer: WebGLRenderer): Texture {
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return env;
}

export const pointer = { x: 0, y: 0, bound: false };
export function bindPointer(): void {
  if (pointer.bound) return;
  pointer.bound = true;
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    },
    { passive: true },
  );
}

/** Frees GPU memory held by a scene graph. */
export function disposeScene(scene: Scene): void {
  scene.traverse((obj) => {
    const mesh = obj as unknown as { geometry?: { dispose(): void }; material?: unknown };
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats as { map?: Texture | null; dispose(): void }[]) {
      m.map?.dispose();
      m.dispose();
    }
  });
}
