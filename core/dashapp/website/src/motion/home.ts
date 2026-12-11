// Home page choreography: wires the scroll engine to each section and to the <dash-scene> canvases.
import '../scene/dash-scene';
import type { DashScene } from '../scene/dash-scene';
import {
  coverProgress,
  easeInOut,
  enterProgress,
  pinProgress,
  segment,
  stepOf,
  stepScrollOffset,
  throughProgress,
} from '../scripts/motion-math';
import { bind, motionOn, rectOf, setVar, viewportHeight } from './engine';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
const $$ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

// ---------- Reveal on scroll (blocks and heading masks slide up once) ----------
function initReveal(): void {
  const targets = $$('[data-reveal], .mask');
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { threshold: 0.2, rootMargin: '0px 0px -8% 0px' },
  );
  targets.forEach((t) => io.observe(t));
}

// ---------- Intro: hero slides away, the band wipes across, the statement is revealed ----------
function initIntro(): void {
  const intro = $('[data-intro]');
  if (!intro || !motionOn) return;
  const hero = $('.hero', intro);
  const heroScene = $<DashScene>('.hero-scene', intro);
  bind(
    () => pinProgress(rectOf(intro).top, intro.offsetHeight, viewportHeight()),
    (p) => {
      const a = easeInOut(segment(p, 0, 0.2));
      setVar(intro, '--a', a);
      setVar(intro, '--b', easeInOut(segment(p, 0.12, 0.36)));
      setVar(intro, '--c', easeInOut(segment(p, 0.34, 0.56)));
      setVar(intro, '--m', segment(p, 0.36, 0.62));
      setVar(intro, '--d', easeInOut(segment(p, 0.58, 0.74)));
      setVar(intro, '--e', segment(p, 0.74, 1));
      if (heroScene) heroScene.progress = a;
      if (hero) hero.inert = a >= 1;
    },
    9,
  );
}

// ---------- Features: pinned scroll (or click) steps through the six features ----------
function initFeatures(): void {
  const section = $('[data-features]');
  if (!section) return;
  const tabs = $$<HTMLButtonElement>('.tab', section);
  const articles = $$('.feat', section);
  const count = $('.count-n', section);
  const scene = $<DashScene>('dash-scene', section);
  const n = articles.length;
  let active = -1;

  const setActive = (i: number): void => {
    if (i === active) return;
    active = i;
    tabs.forEach((t, k) => (k === i ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current')));
    articles.forEach((a, k) => (a.dataset['active'] = String(k === i)));
    if (count) count.textContent = String(i + 1).padStart(2, '0');
    if (scene) scene.step = i;
  };
  setActive(0);

  tabs.forEach((tab, i) =>
    tab.addEventListener('click', () => {
      if (!motionOn) return setActive(i);
      const top = window.scrollY + rectOf(section).top;
      window.scrollTo({ top: top + stepScrollOffset(section.offsetHeight, viewportHeight(), i, n), behavior: 'smooth' });
    }),
  );

  if (motionOn) bind(() => pinProgress(rectOf(section).top, section.offsetHeight, viewportHeight()), (p) => setActive(stepOf(p, n)));
}

// ---------- How it works: the box opens, the four columns rise and draw ----------
function initHow(): void {
  const how = $('[data-how]');
  if (!how) return;
  const box = $<DashScene>('dash-scene', how);
  const stage = $('[data-through]', how);
  if (!motionOn) {
    if (box) box.progress = 1;
    return;
  }
  if (stage && box) bind(() => segment(throughProgress(rectOf(stage).top, stage.offsetHeight, viewportHeight()), 0.18, 0.62), (p) => (box.progress = p), 8);
  $$('[data-col]', how).forEach((col, i) => {
    bind(
      () => enterProgress(rectOf(col).top, viewportHeight(), 0.3 + i * 0.04),
      (p) => {
        setVar(col, '--rise', easeInOut(p));
        setVar(col, '--p', segment(p, 0.35, 1));
      },
      7,
    );
  });
}

// ---------- Contact: wires draw in and the stack rises ----------
function initContact(): void {
  const section = $('[data-contact]');
  if (!section || !motionOn) return;
  const scene = $<DashScene>('.contact-scene', section);
  bind(
    () => coverProgress(rectOf(section).top, section.offsetHeight, viewportHeight()),
    (p) => {
      setVar(section, '--p', easeInOut(p));
      if (scene) scene.progress = 0.15;
    },
    7,
  );
}

initReveal();
initIntro();
initFeatures();
initHow();
initContact();
