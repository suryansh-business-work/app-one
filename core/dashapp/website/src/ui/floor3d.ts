// The build floor in three.js: a wall of sixteen bays, each holding one part of an MVP, built from primitives so the
// chunk stays small and the look stays flat. Loaded on demand by main.ts (never part of the page's entry script).
// The data and the scroll maths are in src/scripts/floor.ts.
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BAYS,
  BAY_GAP,
  BAY_H,
  BAY_W,
  COLUMNS,
  bayPosition,
  dayAt,
  dayLabel,
  scrollProgress,
  shipProgress,
  shippedCount,
  shotAt,
  stepAt,
  type BayKind,
} from '../scripts/floor';

type Role = 'ink' | 'soft' | 'accent';

interface Palette {
  page: Color;
  frame: Color;
  inner: Color;
  bar: Color;
  full: Record<Role, Color>;
  dim: Record<Role, Color>;
  wait: Color;
  ship: Color;
}

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const c = (name: string, fallback: string) => new Color(css.getPropertyValue(name).trim() || fallback);
  const inner = c('--color-surface-card', '#16141a');
  const full: Record<Role, Color> = {
    ink: c('--color-text-primary', '#f3f1f6'),
    soft: c('--color-text-secondary', '#aaa5b3'),
    accent: c('--color-accent', '#ff4d7d'),
  };
  // A waiting part is a ghost of itself: mostly the colour of the bay it sits in.
  const dim = (role: Role) => inner.clone().lerp(full[role], 0.22);
  return {
    page: c('--color-surface-page', '#0d0c10'),
    frame: c('--color-surface-raised', '#1d1b22'),
    inner,
    bar: c('--color-text-muted', '#8a8594'),
    full,
    dim: { ink: dim('ink'), soft: dim('soft'), accent: dim('accent') },
    wait: c('--color-warning', '#ffcc66'),
    ship: c('--color-success', '#6ce9a6'),
  };
}

const D = 1.6; // bay depth
const T = 0.06; // panel thickness
const BARS = 7;

interface Part {
  mat: MeshStandardMaterial;
  role: Role;
}

interface BayView {
  object: Group;
  parts: Part[];
  lamp: MeshStandardMaterial;
  flame: Mesh | undefined;
  s: number;
}

const standard = (color: Color) => new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, flatShading: true });

/** The part that sits in each bay, about 1.2 wide and 1.1 tall, centred on the bay. */
function buildObject(kind: BayKind, parts: Part[], palette: Palette): { group: Group; flame: Mesh | undefined } {
  const group = new Group();
  const add = (geo: BufferGeometry, role: Role, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mat = standard(palette.dim[role]);
    parts.push({ mat, role });
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
  let flame: Mesh | undefined;
  switch (kind) {
    case 'idea':
      add(new IcosahedronGeometry(0.34, 1), 'accent', 0, 0.12);
      add(new CylinderGeometry(0.15, 0.13, 0.26, 8), 'ink', 0, -0.32);
      add(new CylinderGeometry(0.1, 0.1, 0.06, 8), 'soft', 0, -0.48);
      break;
    case 'prd':
      add(box(0.72, 0.92, 0.04), 'soft', 0.1, 0.02, -0.12, 0, 0, -0.08);
      add(box(0.72, 0.92, 0.04), 'ink', 0, 0, 0);
      [0.3, 0.16, 0.02, -0.12].forEach((y, i) => add(box(i === 3 ? 0.32 : 0.5, 0.045, 0.02), 'soft', i === 3 ? -0.09 : 0, y, 0.03));
      add(box(0.26, 0.06, 0.02), 'accent', 0.12, -0.32, 0.03, 0, 0, 0.18);
      break;
    case 'flows':
      [-0.46, 0, 0.46].forEach((x, i) => {
        add(box(0.3, 0.52, 0.05), 'ink', x, i === 1 ? 0.18 : -0.12);
        add(box(0.22, 0.3, 0.02), 'soft', x, (i === 1 ? 0.18 : -0.12) + 0.04, 0.035);
      });
      add(box(0.2, 0.035, 0.03), 'accent', -0.23, 0.04, 0, 0, 0, 0.6);
      add(box(0.2, 0.035, 0.03), 'accent', 0.23, 0.04, 0, 0, 0, -0.6);
      break;
    case 'audience':
      [-0.38, 0, 0.38].forEach((x, i) => {
        const role: Role = i === 1 ? 'accent' : 'ink';
        const lift = i === 1 ? 0.08 : 0;
        add(new SphereGeometry(0.11, 10, 8), role, x, 0.16 + lift);
        add(new CylinderGeometry(0.06, 0.17, 0.4, 8), role, x, -0.17 + lift);
      });
      break;
    case 'api':
      add(box(0.72, 0.96, 0.5), 'ink', 0, 0);
      [0.3, 0.06, -0.18].forEach((y) => {
        add(box(0.6, 0.12, 0.02), 'soft', 0, y, 0.26);
        add(box(0.06, 0.05, 0.02), 'accent', 0.22, y, 0.28);
      });
      break;
    case 'database':
      [-0.3, 0, 0.3].forEach((y, i) => add(new CylinderGeometry(0.38, 0.38, 0.22, 16), i === 1 ? 'accent' : 'ink', 0, y));
      break;
    case 'signin':
      add(new TorusGeometry(0.2, 0.055, 8, 16, Math.PI), 'soft', 0, 0.12);
      add(box(0.62, 0.5, 0.26), 'ink', 0, -0.16);
      add(new CylinderGeometry(0.06, 0.06, 0.04, 10), 'accent', 0, -0.12, 0.14, Math.PI / 2);
      add(box(0.05, 0.14, 0.04), 'accent', 0, -0.24, 0.13);
      break;
    case 'web':
      add(box(1.06, 0.74, 0.05), 'soft', 0, 0);
      add(box(1.06, 0.13, 0.06), 'ink', 0, 0.31, 0.005);
      [-0.44, -0.36, -0.28].forEach((x) => add(new SphereGeometry(0.025, 6, 4), 'accent', x, 0.31, 0.04));
      add(box(0.44, 0.34, 0.02), 'accent', -0.22, -0.06, 0.035);
      [0.05, -0.05, -0.15].forEach((y) => add(box(0.36, 0.05, 0.02), 'ink', 0.24, y, 0.035));
      break;
    case 'payments':
      add(box(0.84, 0.54, 0.04), 'accent', -0.12, 0.04, 0, 0, 0, 0.12);
      add(box(0.84, 0.1, 0.02), 'ink', -0.11, 0.17, 0.03, 0, 0, 0.12);
      [0, 1, 2].forEach((i) => add(new CylinderGeometry(0.17, 0.17, 0.06, 14), 'soft', 0.4, -0.38 + i * 0.075));
      break;
    case 'booking':
      add(box(0.84, 0.78, 0.06), 'soft', 0, -0.04);
      add(box(0.84, 0.17, 0.07), 'accent', 0, 0.28);
      [-0.22, 0.22].forEach((x) => add(new TorusGeometry(0.06, 0.02, 6, 12), 'ink', x, 0.4, 0, Math.PI / 2));
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) add(box(0.11, 0.09, 0.02), r === 1 && c === 2 ? 'accent' : 'ink', -0.27 + c * 0.18, 0.06 - r * 0.17, 0.04);
      break;
    case 'chat':
      add(box(0.78, 0.48, 0.2), 'soft', -0.08, 0.14);
      add(new ConeGeometry(0.1, 0.2, 4), 'soft', -0.3, -0.16, 0, 0, 0, 0.5);
      [-0.26, -0.08, 0.1].forEach((x) => add(new SphereGeometry(0.05, 8, 6), 'accent', x, 0.14, 0.11));
      add(box(0.5, 0.3, 0.16), 'ink', 0.3, -0.3, -0.1);
      break;
    case 'analytics':
      [0.32, 0.5, 0.42, 0.78].forEach((h, i) => add(box(0.18, h, 0.18), i === 3 ? 'accent' : 'ink', -0.36 + i * 0.24, -0.45 + h / 2));
      add(box(1.0, 0.035, 0.24), 'soft', 0, -0.47);
      break;
    case 'ios':
      add(box(0.5, 0.98, 0.07), 'ink', 0, 0);
      add(box(0.42, 0.86, 0.02), 'soft', 0, 0, 0.04);
      add(box(0.14, 0.035, 0.02), 'ink', 0, 0.4, 0.055);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add(box(0.08, 0.08, 0.02), (r + c) % 4 === 0 ? 'accent' : 'ink', -0.12 + c * 0.12, 0.22 - r * 0.14, 0.055);
      break;
    case 'android':
      add(box(0.52, 0.94, 0.08), 'ink', 0, 0);
      add(box(0.44, 0.78, 0.02), 'soft', 0, 0.02, 0.045);
      add(new SphereGeometry(0.025, 8, 6), 'ink', 0, 0.38, 0.06);
      add(box(0.44, 0.08, 0.02), 'accent', 0, -0.3, 0.06);
      add(box(0.3, 0.2, 0.02), 'accent', 0, 0.12, 0.06);
      break;
    case 'mweb':
      add(new IcosahedronGeometry(0.4, 1), 'soft', 0, 0.02);
      add(new TorusGeometry(0.56, 0.025, 6, 40), 'accent', 0, 0.02, 0, Math.PI / 2.4, 0, 0.3);
      add(box(0.4, 0.06, 0.4), 'ink', 0, -0.47);
      break;
    case 'launch': {
      add(new CylinderGeometry(0.16, 0.17, 0.58, 10), 'soft', 0, 0);
      add(new ConeGeometry(0.16, 0.3, 10), 'accent', 0, 0.44);
      add(new CylinderGeometry(0.06, 0.06, 0.03, 10), 'ink', 0, 0.1, 0.16, Math.PI / 2);
      [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].forEach((a) => add(box(0.04, 0.22, 0.2), 'accent', Math.sin(a) * 0.16, -0.22, Math.cos(a) * 0.16, 0, a));
      flame = add(new ConeGeometry(0.11, 0.3, 8), 'accent', 0, -0.47, 0, Math.PI);
      flame.scale.setScalar(0.001);
      break;
    }
  }
  return { group, flame };
}

export function startFloor(root: HTMLElement): void {
  const holder = root.querySelector<HTMLElement>('[data-floor-canvas]');
  const stage = root.querySelector<HTMLElement>('.floor__stage');
  if (!holder || !stage) return;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    root.classList.add('floor--static');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 1.75));
  renderer.setClearAlpha(0);
  holder.append(renderer.domElement);

  let palette = readPalette();
  const scene = new Scene();
  const fog = new Fog(palette.page, 16, 38);
  scene.fog = fog;
  const hemi = new HemisphereLight(0xffffff, palette.page, 1.3);
  const sun = new DirectionalLight(0xffffff, 1.7);
  sun.position.set(4, 7, 9);
  scene.add(hemi, sun);
  const camera = new PerspectiveCamera(36, 1, 0.1, 80);

  // ---- The wall: a front frame around the openings and the inside of every bay, two merged meshes. ----
  const rows = Math.ceil(BAYS.length / COLUMNS);
  const pitchX = BAY_W + BAY_GAP;
  const pitchY = BAY_H + BAY_GAP;
  const wallW = COLUMNS * pitchX + 0.5;
  const wallH = rows * pitchY + 0.5;
  const frameParts: BufferGeometry[] = [];
  for (let c = 0; c <= COLUMNS; c++) {
    const w = c === 0 || c === COLUMNS ? BAY_GAP + 0.25 : BAY_GAP;
    const x = (c - COLUMNS / 2) * pitchX + (c === 0 ? -0.125 : c === COLUMNS ? 0.125 : 0);
    frameParts.push(new BoxGeometry(w, wallH, 0.24).translate(x, 0, D / 2));
  }
  for (let r = 0; r <= rows; r++) {
    const h = r === 0 || r === rows ? BAY_GAP + 0.25 : BAY_GAP;
    const y = (rows / 2 - r) * pitchY + (r === 0 ? 0.125 : r === rows ? -0.125 : 0);
    frameParts.push(new BoxGeometry(wallW, h, 0.24).translate(0, y, D / 2));
  }
  const innerParts: BufferGeometry[] = [];
  BAYS.forEach((_, i) => {
    const [x, y] = bayPosition(i);
    innerParts.push(
      new BoxGeometry(BAY_W, BAY_H, T).translate(x, y, -D / 2),
      new BoxGeometry(T, BAY_H, D).translate(x - BAY_W / 2, y, 0),
      new BoxGeometry(T, BAY_H, D).translate(x + BAY_W / 2, y, 0),
      new BoxGeometry(BAY_W, T, D).translate(x, y + BAY_H / 2, 0),
      new BoxGeometry(BAY_W, T, D).translate(x, y - BAY_H / 2, 0),
    );
  });
  const frameMat = standard(palette.frame);
  const innerMat = standard(palette.inner);
  scene.add(new Mesh(mergeGeometries(frameParts), frameMat), new Mesh(mergeGeometries(innerParts), innerMat));

  // A floor in front of the wall so it stands somewhere.
  const groundMat = standard(palette.inner);
  const ground = new Mesh(new BoxGeometry(wallW + 30, 0.1, 30), groundMat);
  ground.position.set(0, -wallH / 2 - 0.05, 13);
  scene.add(ground);

  // ---- Gates: every bar of every bay in one instanced mesh; a gate rolls up into its bay's top as it ships. ----
  const barMat = standard(palette.bar);
  barMat.metalness = 0.4;
  const bars = new InstancedMesh(new BoxGeometry(0.04, 1, 0.04), barMat, BAYS.length * (BARS + 1));
  scene.add(bars);
  const m = new Matrix4();
  const q = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const setGate = (i: number, s: number) => {
    const [x, y] = bayPosition(i);
    const top = y + BAY_H / 2 - T;
    const len = Math.max(0.02, (BAY_H - T * 2) * (1 - 0.97 * s));
    for (let b = 0; b < BARS; b++) {
      pos.set(x - BAY_W / 2 + ((b + 1) * BAY_W) / (BARS + 1), top - len / 2, D / 2 - 0.16);
      bars.setMatrixAt(i * (BARS + 1) + b, m.compose(pos, q, scl.set(1, len, 1)));
    }
    pos.set(x, top - len, D / 2 - 0.16);
    bars.setMatrixAt(i * (BARS + 1) + BARS, m.compose(pos, q, scl.set(BAY_W - 0.1, 0.06, 1.6)));
  };

  // ---- Bays: the part, its lamp and an invisible face the pointer can hit. ----
  const lampGeo = new BoxGeometry(0.42, 0.07, 0.08);
  const hitMat = new MeshBasicMaterial({ visible: false });
  const hitGeo = new BoxGeometry(BAY_W, BAY_H, 0.05);
  const hits: Mesh[] = [];
  const views: BayView[] = BAYS.map((bay, i) => {
    const [x, y] = bayPosition(i);
    const parts: Part[] = [];
    const { group, flame } = buildObject(bay.kind, parts, palette);
    group.position.set(x, y - 0.06, -0.15);
    scene.add(group);
    const lamp = new MeshStandardMaterial({ color: palette.wait, emissive: palette.wait, emissiveIntensity: 1.1 });
    const lampMesh = new Mesh(lampGeo, lamp);
    lampMesh.position.set(x, y + BAY_H / 2 + BAY_GAP / 2, D / 2 + 0.13);
    scene.add(lampMesh);
    const hit = new Mesh(hitGeo, hitMat);
    hit.position.set(x, y, D / 2);
    hit.userData['index'] = i;
    scene.add(hit);
    hits.push(hit);
    setGate(i, 0);
    return { object: group, parts, lamp, flame, s: -1 };
  });

  const tmp = new Color();
  const paint = (view: BayView, s: number) => {
    for (const { mat, role } of view.parts) {
      mat.color.copy(palette.dim[role]).lerp(palette.full[role], s);
      if (role === 'accent') mat.emissive.copy(palette.full.accent).multiplyScalar(0.35 * s);
    }
    tmp.copy(palette.wait).lerp(palette.ship, s);
    view.lamp.color.copy(tmp);
    view.lamp.emissive.copy(tmp);
  };

  const applyTheme = () => {
    palette = readPalette();
    fog.color.copy(palette.page);
    hemi.groundColor.copy(palette.page);
    frameMat.color.copy(palette.frame);
    innerMat.color.copy(palette.inner);
    groundMat.color.copy(palette.inner);
    barMat.color.copy(palette.bar);
    views.forEach((v) => paint(v, Math.max(0, v.s)));
  };
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---- HUD, steps and the pointer tooltip. ----
  const dayEl = root.querySelector<HTMLElement>('[data-floor-day]');
  const countEl = root.querySelector<HTMLElement>('[data-floor-count]');
  const barEl = root.querySelector<HTMLElement>('[data-floor-bar]');
  const tip = root.querySelector<HTMLElement>('[data-floor-tip]');
  const steps = [...root.querySelectorAll<HTMLElement>('[data-floor-step]')];
  let lastLabel = '';
  let lastStep = -1;

  const ray = new Raycaster();
  const pointer = new Vector2();
  let hover = -1;
  let pointerAt: { x: number; y: number } | null = null;
  const showTip = () => {
    if (!tip) return;
    if (hover < 0 || !pointerAt) {
      tip.hidden = true;
      return;
    }
    const bay = BAYS[hover];
    if (!bay) return;
    const shipped = (views[hover]?.s ?? 0) >= 1;
    const [name, desc, when] = [...tip.children] as HTMLElement[];
    if (name) name.textContent = bay.name;
    if (desc) desc.textContent = bay.desc;
    if (when) {
      when.textContent = shipped ? `Shipped · ${bay.when}` : `Ships · ${bay.when}`;
      when.dataset['state'] = shipped ? 'ship' : 'wait';
    }
    tip.hidden = false;
    const box = stage.getBoundingClientRect();
    const x = Math.min(pointerAt.x - box.left + 16, box.width - tip.offsetWidth - 8);
    const y = Math.min(pointerAt.y - box.top + 16, box.height - tip.offsetHeight - 8);
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  };
  const pick = () => {
    if (!pointerAt) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((pointerAt.x - rect.left) / rect.width) * 2 - 1, -((pointerAt.y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(hits, false)[0];
    hover = hit ? (hit.object.userData['index'] as number) : -1;
    stage.style.cursor = hover >= 0 ? 'help' : '';
    showTip();
  };
  stage.addEventListener('pointermove', (e) => {
    pointerAt = { x: e.clientX, y: e.clientY };
    pick();
  });
  stage.addEventListener('pointerleave', () => {
    pointerAt = null;
    hover = -1;
    showTip();
  });

  // ---- Size: the wall sits right of the text column on wide screens, and steps back on narrow ones. ----
  let narrow = false;
  const resize = () => {
    const w = holder.clientWidth;
    const h = holder.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    narrow = w < 960;
    // Wide: the wall sits right of the text column. Narrow: it sits above the step card at the bottom.
    if (narrow) camera.setViewOffset(w, h, 0, h * 0.11, w, h);
    else camera.setViewOffset(w, h, -w * 0.17, 0, w, h);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(holder);
  resize();

  // ---- Loop: runs only while the section is on screen. ----
  let target = 0;
  let current = -1;
  const readScroll = () => {
    const r = root.getBoundingClientRect();
    target = scrollProgress(r.top, r.height, window.innerHeight);
  };
  window.addEventListener('scroll', readScroll, { passive: true });
  readScroll();

  const look = new Vector3();
  const frame = (now: number) => {
    current = current < 0 ? target : current + (target - current) * 0.1;
    const t = dayAt(current);

    const shot = shotAt(current);
    look.set(...shot.look);
    if (narrow) {
      // Keep the whole width of the wall in view; the shots only choose the row.
      const fit = (wallW + 0.3) / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
      const dist = Math.max(fit, Math.hypot(...shot.pos));
      look.set(0, shot.look[1] * 0.5, 0);
      camera.position.set(shot.pos[0] * 0.15, look.y + 1.2, dist);
      fog.near = dist * 0.9;
      fog.far = dist * 2.2;
    } else {
      camera.position.set(...shot.pos);
      fog.near = 16;
      fog.far = 38;
    }
    camera.lookAt(look);

    let gates = false;
    views.forEach((v, i) => {
      const s = shipProgress(BAYS[i]?.day ?? 0, t);
      if (Math.abs(s - v.s) > 0.001) {
        paint(v, s);
        setGate(i, s);
        gates = true;
        v.s = s;
      }
      // Shipped parts turn slowly in their bays; the rocket lifts and fires.
      v.object.rotation.y = s * Math.sin(now / 1400 + i * 1.7) * 0.35;
      if (v.flame) {
        v.object.position.y = bayPosition(i)[1] - 0.06 + s * (0.1 + Math.sin(now / 260) * 0.015);
        v.flame.scale.setScalar(Math.max(0.001, s * (0.9 + Math.sin(now / 90) * 0.15)));
      }
    });
    if (gates) bars.instanceMatrix.needsUpdate = true;

    const label = dayLabel(t);
    const shipped = shippedCount(t);
    if (label + shipped !== lastLabel) {
      lastLabel = label + shipped;
      if (dayEl) dayEl.textContent = label;
      if (countEl) countEl.textContent = String(shipped);
      if (barEl) barEl.style.transform = `scaleX(${shipped / BAYS.length})`;
    }
    const step = stepAt(target);
    if (step !== lastStep) {
      lastStep = step;
      steps.forEach((s, i) => s.classList.toggle('is-active', i === step));
    }
    if (pointerAt) pick();

    renderer.render(scene, camera);
  };

  let visible = false;
  const tick = (now: number) => {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    frame(now);
    raf = requestAnimationFrame(tick);
  };
  let raf = 0;
  const run = () => {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(tick);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    run();
  }).observe(root);
  document.addEventListener('visibilitychange', run);

  frame(performance.now());
  root.classList.add('floor--ready');
}
