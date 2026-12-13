// Runs before first paint (a file, because the CSP blocks inline scripts).
// html.js: JavaScript is on. html.motion: the visitor allows motion. data-theme: the saved choice, else the system's.
// The choice is shared with every portal (*.dashapp.cloud) through the dashapp_theme cookie, read first.
(function (d, w) {
  var e = d.documentElement;
  e.classList.add('js');
  if (!w.matchMedia('(prefers-reduced-motion: reduce)').matches) e.classList.add('motion');
  var saved = null;
  var shared = /(?:^|; )dashapp_theme=(system|light|dark)/.exec(d.cookie);
  if (shared) saved = shared[1];
  else try { saved = w.localStorage.getItem('theme'); } catch (err) { /* storage blocked */ }
  var theme = saved === 'light' || saved === 'dark' ? saved : (w.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  e.setAttribute('data-theme', theme);
})(document, window);
