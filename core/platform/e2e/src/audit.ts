/**
 * The accessibility check of one state of a page (a page, an open dialog, a record), in light and dark at phone,
 * tablet and desktop width: axe's WCAG 2.0 to 2.2 A and AA rules with `target-size` on, plus three checks axe does not
 * have: nothing is cut off at the side, touch targets on a phone are large enough, and nothing works by mouse only.
 */
import { AxeBuilder } from '@axe-core/playwright';
import { test, type TestInfo } from '@playwright/test';
import { settled, type Signed } from './fixtures.ts';

export const SIZES = [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;
export const MODES = ['light', 'dark'] as const;
type View = readonly [size: (typeof SIZES)[number]['name'], mode: (typeof MODES)[number]];
/** How people may see a page: every size in both modes. */
export const EVERY_VIEW: readonly View[] = SIZES.flatMap((size) => MODES.map((mode): View => [size.name, mode]));
/** For what opens inside a page whose frame was checked in every view: the narrowest size, both modes, and a wide one. */
export const INNER_VIEWS: readonly View[] = [['phone', 'light'], ['phone', 'dark'], ['desktop', 'dark']];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export type Finding = { rule: string; state: string; where: string[]; target: string; help: string; html: string };
/** `unsure`: what axe could not decide by itself (text over a picture), for a person to look at. */
export type AuditResult = { state: string; findings: Finding[]; unsure: Finding[] };

/** WCAG 2.5.8 (AA) for every target, and the platform's own 44 px for the buttons people tap most. */
const LEAST = 24;
const LARGE = 44;

type Problem = { rule: string; target: string; help: string; html: string };

/** Runs in the page. */
function layoutProblems({ least, large, phone }: { least: number; large: number; phone: boolean }): Problem[] {
  const problems: Problem[] = [];
  const describe = (el: Element): string => {
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? '';
    const own = `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}`;
    const mui = [...el.classList].find((c) => /^Mui\w+-root$/.test(c));
    return `${own}${mui ? `.${mui}` : ''} "${name}"`;
  };
  const add = (rule: string, el: Element, help: string) => problems.push({ rule, target: describe(el), help, html: el.outerHTML.slice(0, 300) });
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true }) && !el.closest('[aria-hidden="true"], [inert]');
  };

  // Content wider than its frame. The shell hides the overflow, so the page itself never scrolls: look at the frames.
  const frames = [document.documentElement, ...document.querySelectorAll('main, [role="dialog"], .MuiDialogContent-root, .MuiDialogActions-root, .MuiDrawer-paper')];
  for (const frame of frames) {
    if (frame.scrollWidth > frame.clientWidth + 1 && (frame === document.documentElement || shown(frame))) {
      const edge = frame.getBoundingClientRect().left + frame.clientWidth;
      const scrollsItself = (el: Element) => {
        for (let up = el.parentElement; up && up !== frame; up = up.parentElement) {
          if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(up).overflowX)) return true;
        }
        return false;
      };
      const wide = [...frame.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > edge + 1 && !scrollsItself(el));
      add('no-sideways-scroll', wide.at(-1) ?? frame, `${frame.scrollWidth}px of content in a ${frame.clientWidth}px wide ${frame.tagName.toLowerCase()}`);
    }
  }
  if (!phone) return problems;

  // Something that shows a hand and answers a click must also be reachable by keyboard: itself, or a control in it.
  const CONTROLS = 'a[href], button, input, select, textarea, summary, label, [tabindex]';
  for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
    const hand = (node: Element | null) => !!node && getComputedStyle(node).cursor === 'pointer';
    if (!hand(el) || hand(el.parentElement) || !shown(el) || el.closest(CONTROLS) || el.querySelector(CONTROLS)) continue;
    add('mouse-only', el, 'opens by a click only: give it a button, a link or a tab stop');
  }

  const selector = 'a[href], button, input:not([type=hidden]), select, textarea, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="slider"], [tabindex="0"][aria-label][role]';
  const seen = new Set<Element>();
  for (const el of document.querySelectorAll(selector)) {
    if (!shown(el) || el.matches(':disabled, [aria-disabled="true"]') || el.getAttribute('aria-hidden') === 'true') continue;
    // A field is tapped anywhere in its frame, a labelled box or switch anywhere in its label.
    const field = el.matches('input, textarea, select, [role="combobox"]') ? el.closest('.MuiInputBase-root') : null;
    const target = field ?? (el.matches('input') ? el.closest('label') : null) ?? el;
    if (seen.has(target)) continue;
    seen.add(target);
    // WCAG 2.5.8 "Inline": a link within a sentence is as tall as its line.
    const inSentence = el.matches('a') && getComputedStyle(el).display === 'inline' && (el.parentElement?.textContent?.trim().length ?? 0) > (el.textContent?.trim().length ?? 0);
    if (inSentence) continue;
    const box = target.getBoundingClientRect();
    const words = el.textContent?.trim() ?? '';
    // Icon buttons have no words, or a sign such as "X"; a link that is a number is a link in the text, not an icon.
    const icon = words.length <= (el.matches('a') ? 0 : 2) && el.matches('button, a, [role="button"]');
    const primary = icon || el.matches('[role^="menuitem"], [aria-haspopup="menu"], .MuiButton-contained');
    const wanted = primary ? large : least;
    if (box.width >= wanted - 0.5 && box.height >= wanted - 0.5) continue;
    // A pseudo-element can make the place that takes the tap larger than the drawing: ask the browser who gets the tap.
    target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const now = target.getBoundingClientRect();
    const middle = { x: now.left + now.width / 2, y: now.top + now.height / 2 };
    const half = wanted / 2 - 1;
    const takes = ([dx, dy]: [number, number]) => {
      const hit = document.elementFromPoint(middle.x + dx, middle.y + dy);
      return !!hit && (target.contains(hit) || hit.contains(el) && hit.matches('label'));
    };
    if (([[half, 0], [-half, 0], [0, half], [0, -half]] as [number, number][]).every(takes)) continue;
    add(primary ? 'tap-area-44' : 'tap-area-24', el, `${Math.round(box.width)}x${Math.round(box.height)} px, at least ${wanted}x${wanted}`);
  }
  return problems;
}

/** Checks the page as it is now in every size and mode (or only `views`), and attaches what it finds for the report. */
export async function audit(signed: Signed, state: string, views: readonly View[] = EVERY_VIEW, info: TestInfo = test.info()): Promise<Finding[]> {
  const { page } = signed;
  const found = new Map<string, Finding>();
  const unsure = new Map<string, Finding>();
  const note = (into: Map<string, Finding>, problem: Problem, where: string) => {
    const key = `${problem.rule}|${problem.target}`;
    const known = into.get(key);
    if (known) known.where.push(where);
    else into.set(key, { ...problem, state, where: [where] });
  };
  // Colours fade for a quarter of a second after the mode changes; measure the colours people read, not the fade.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  for (const size of SIZES) {
    const modes = views.filter(([name]) => name === size.name).map(([, mode]) => mode);
    if (modes.length) await page.setViewportSize({ width: size.width, height: size.height });
    for (const mode of modes) {
      await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
      // The change reaches the page in the next frames: wait for it, so that half-changed colours are not measured.
      await page.waitForFunction(([wanted, width]) => document.documentElement.dataset.theme === wanted && innerWidth === width, [mode, size.width] as const);
      await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30))); }));
      await settled(signed);
      const where = `${size.name} ${mode}`;
      signed.watch.auditing = true;
      const result = await new AxeBuilder({ page })
        .options({ runOnly: { type: 'tag', values: TAGS }, rules: { 'target-size': { enabled: true } }, resultTypes: ['violations', 'incomplete'] })
        .analyze();
      signed.watch.auditing = false;
      const problems = (from: typeof result.violations): Problem[] => from.flatMap((rule) => rule.nodes.map((node) => ({
        rule: rule.id, target: node.target.flat().join(' '), help: (node.failureSummary ?? rule.help).replace(/\s+/g, ' ').slice(0, 400), html: node.html.slice(0, 300),
      })));
      problems(result.violations).forEach((p) => note(found, p, where));
      problems(result.incomplete).forEach((p) => note(unsure, p, where));
      if (mode === modes[0]) {
        const layout = await page.evaluate(layoutProblems, { least: LEAST, large: LARGE, phone: size.name === 'phone' });
        layout.forEach((p) => note(found, p, where));
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const result: AuditResult = { state, findings: [...found.values()], unsure: [...unsure.values()] };
  await info.attach('a11y', { body: JSON.stringify(result), contentType: 'application/json' });
  return result.findings;
}

/** Findings as lines a person can act on. */
export const readable = (findings: readonly Finding[]) => findings.map((f) => `${f.state} · ${f.rule} · ${f.target} · ${f.help} · ${f.where.join(', ')}\n    ${f.html}`);
