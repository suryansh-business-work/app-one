// <dash-scene kind="stack|blocks|box">: a custom element that owns one WebGL canvas.
// It loads three.js and its scene module only when it is near the viewport, renders only while visible,
// and follows `progress` / `step`, which the scroll choreography (src/motion) sets as plain properties.
import type { SceneContext, SceneInstance, SceneModule } from './core';

const loaders: Record<string, () => Promise<SceneModule>> = {
  stack: () => import('./stack'),
  blocks: () => import('./blocks'),
  box: () => import('./box'),
};

// Cheap support check that does not pull in three.js.
const webglAvailable = (): boolean => {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
};

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class DashScene extends HTMLElement {
  private _progress = 0;
  private _step = 0;
  private canvas: HTMLCanvasElement | undefined;
  private ctx: SceneContext | undefined;
  private core: typeof import('./core') | undefined;
  private instance: SceneInstance | undefined;
  private io?: IntersectionObserver;
  private ro?: ResizeObserver;
  private scheme?: MediaQueryList;
  private visible = false;
  private loading = false;
  private raf = 0;
  private dirty = true;
  private started = 0;
  private last = 0;

  get progress(): number { return this._progress; }
  set progress(v: number) { if (v !== this._progress) { this._progress = v; this.dirty = true; } }
  get step(): number { return this._step; }
  set step(v: number) { if (v !== this._step) { this._step = v; this.dirty = true; } }

  connectedCallback(): void {
    if (!webglAvailable()) return;
    this.io = new IntersectionObserver(
      ([entry]) => {
        this.visible = Boolean(entry?.isIntersecting);
        if (this.visible) void this.start();
        else this.stop();
      },
      { rootMargin: '200px' },
    );
    this.io.observe(this);
    this.scheme = matchMedia('(prefers-color-scheme: dark)');
    this.scheme.addEventListener('change', this.rebuild);
  }

  disconnectedCallback(): void {
    this.io?.disconnect();
    this.ro?.disconnect();
    this.scheme?.removeEventListener('change', this.rebuild);
    this.teardown();
  }

  private rebuild = (): void => {
    this.teardown();
    if (this.visible) void this.start();
  };

  private async start(): Promise<void> {
    if (this.instance) {
      this.loop();
      return;
    }
    if (this.loading) return;
    this.loading = true;
    const load = loaders[this.getAttribute('kind') ?? ''];
    if (!load) return;
    try {
      // three.js is loaded here, on demand, never with the page's own script.
      const [mod, core] = await Promise.all([load(), import('./core')]);
      this.core = core;
      this.canvas = document.createElement('canvas');
      this.append(this.canvas);
      const renderer = core.createRenderer(this.canvas);
      this.ctx = { renderer, palette: core.readPalette(this), env: core.createEnvironment(renderer) };
      this.instance = await mod.create(this.ctx);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this);
      if (!reduced()) core.bindPointer();
      this.resize();
      this.started = performance.now();
      this.last = this.started;
      this.dataset['ready'] = 'true';
      if (this.visible) this.loop();
    } finally {
      this.loading = false;
    }
  }

  private resize(): void {
    const { width, height } = this.getBoundingClientRect();
    if (!this.instance || !this.ctx || width < 2 || height < 2) return;
    this.ctx.renderer.setSize(width, height, false);
    this.instance.resize(width, height);
    this.dirty = true;
  }

  private loop = (): void => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((now) => {
      if (!this.instance || !this.ctx || !this.visible) return;
      const still = reduced();
      // Reduced motion: no idle animation, draw only when the scroll state changed.
      if (!still || this.dirty) {
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        this.instance.update({
          time: (now - this.started) / 1000,
          dt,
          progress: this._progress,
          step: this._step,
          pointerX: still || !this.core ? 0 : this.core.pointer.x,
          pointerY: still || !this.core ? 0 : this.core.pointer.y,
        });
        this.ctx.renderer.render(this.instance.scene, this.instance.camera);
        this.dirty = false;
      }
      this.loop();
    });
  };

  private stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private teardown(): void {
    this.stop();
    if (this.instance) this.core?.disposeScene(this.instance.scene);
    this.instance?.dispose();
    this.ctx?.env.dispose();
    this.ctx?.renderer.dispose();
    this.canvas?.remove();
    this.instance = undefined;
    this.ctx = undefined;
    this.canvas = undefined;
    delete this.dataset['ready'];
  }
}

if (!customElements.get('dash-scene')) customElements.define('dash-scene', DashScene);
