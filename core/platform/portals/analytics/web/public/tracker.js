/*
 * Website tracking for the Analytics portal. One tag on every page:
 *
 *   <script defer src="https://<portal>/tracker.js" data-key="pak_…"></script>
 *
 * Counts page views (also in single-page apps), clicks, rage clicks, script errors and time in front, with where the
 * visit came from. No cookie is set and nothing is read from form fields. A browser that sends Do Not Track or Global
 * Privacy Control is never tracked; with data-consent="required" nothing is stored or sent before
 * dashapp.consent(true).
 *
 *   dashapp.track('purchase', { value: 499 })   an event of your own (snake_case)
 *   dashapp.identify('customer-17')             who signed in; dashapp.reset() when they sign out
 *   dashapp.consent(true)                       the visitor agreed; false forgets them and stops
 *
 * data-track="buy-button" names an element, data-private on an element keeps its clicks out.
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var key = script && script.getAttribute('data-key');
  if (!key || (window.dashapp && window.dashapp.track)) return;

  var ENDPOINT = script.getAttribute('data-endpoint') || new URL('/api/analytics/ingest', script.src).href;
  var ASKS = script.getAttribute('data-consent') === 'required';
  var IDLE_MS = 30 * 60 * 1000;
  var SEND_MS = 5000;
  var RETRY_MS = 30000;
  var BATCH = 20;
  var MAX_WAITING = 200;
  var MAX_ERRORS = 10;

  var memory = {};
  function read(name) {
    try { return localStorage.getItem('dashapp.' + name); } catch { return memory[name] || null; }
  }
  function write(name, value) {
    memory[name] = value;
    try {
      if (value === null) localStorage.removeItem('dashapp.' + name);
      else localStorage.setItem('dashapp.' + name, value);
    } catch { /* A browser that keeps nothing: this page's memory does. */ }
  }

  function id() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  var refused = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  function allowed() {
    var said = read('consent');
    return !refused && said !== 'no' && (!ASKS || said === 'yes');
  }

  // ---- The visit ----

  function host(address) {
    try { return new URL(address).hostname; } catch { return ''; }
  }

  function tags() {
    var q = new URLSearchParams(location.search);
    var t = {
      utmSource: q.get('utm_source'), utmMedium: q.get('utm_medium'), utmCampaign: q.get('utm_campaign'),
      utmTerm: q.get('utm_term'), utmContent: q.get('utm_content'),
    };
    if (!t.utmSource && !t.utmMedium) {
      if (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) { t.utmSource = 'google'; t.utmMedium = 'cpc'; }
      else if (q.get('msclkid')) { t.utmSource = 'bing'; t.utmMedium = 'cpc'; }
    }
    var out = {};
    Object.keys(t).forEach(function (k) { if (t[k]) out[k] = t[k].slice(0, 120); });
    return out;
  }

  function newContext() {
    var c = tags();
    if (document.referrer && host(document.referrer) !== location.hostname) c.referrer = document.referrer.slice(0, 2000);
    c.landingPath = location.pathname.slice(0, 600);
    c.language = (navigator.language || '').slice(0, 35);
    try { c.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* Not told. */ }
    return c;
  }

  /** The visit now: the stored one, or a new one after half an hour of quiet or when another campaign brought them. */
  function visit(arriving) {
    var s = null;
    try { s = JSON.parse(read('session')); } catch { /* Not ours: a new one. */ }
    var t = arriving ? tags() : {};
    var other = s && (t.utmSource || t.utmCampaign) && (t.utmSource !== s.context.utmSource || t.utmCampaign !== s.context.utmCampaign);
    if (!s || !s.id || !s.context || Date.now() - s.at > IDLE_MS || other) s = { id: id(), context: newContext() };
    s.at = Date.now();
    write('session', JSON.stringify(s));
    return s;
  }

  function visitor() {
    var v = read('visitor');
    if (!v) { v = id(); write('visitor', v); }
    return v;
  }

  // ---- Sending ----

  var waiting = [];
  var timer = null;
  var sending = false;

  function plan(ms) {
    if (!timer) timer = setTimeout(function () { timer = null; send(); }, ms);
  }

  function send() {
    if (!waiting.length || sending || !allowed()) return;
    // One batch is one visit's: what the context says is true of every event in it.
    var first = waiting[0];
    var n = 0;
    while (n < waiting.length && n < BATCH && waiting[n].visit.id === first.visit.id && waiting[n].user === first.user) n += 1;
    var batch = waiting.splice(0, n);
    var body = { deviceId: first.device, context: first.visit.context, events: batch.map(function (w) { return w.event; }) };
    if (first.user) body.userId = first.user;
    sending = true;
    fetch(ENDPOINT, {
      method: 'POST', mode: 'cors', credentials: 'omit', keepalive: true,
      headers: { 'content-type': 'application/json', 'x-analytics-key': key },
      body: JSON.stringify(body),
    }).then(function (res) {
      return res.status === 429 || res.status >= 500;
    }, function () { return true; }).then(function (again) {
      sending = false;
      // Every event has its own id, so one that did arrive is not counted twice.
      if (again) { waiting = batch.concat(waiting).slice(0, MAX_WAITING); plan(RETRY_MS); }
      else if (waiting.length) send();
    });
  }

  function add(name, fields, arriving) {
    if (!allowed()) return;
    var s = visit(arriving);
    var event = {
      eventName: name, clientEventId: id(), sessionId: s.id, occurredAt: new Date().toISOString(),
      platform: /Mobi/.test(navigator.userAgent) ? 'mweb' : 'web',
      screenName: screen, path: location.pathname.slice(0, 600), title: document.title.slice(0, 180),
    };
    Object.keys(fields || {}).forEach(function (k) { if (fields[k] !== undefined && fields[k] !== '') event[k] = fields[k]; });
    if (waiting.length < MAX_WAITING) waiting.push({ event: event, visit: s, device: visitor(), user: read('user') });
    if (waiting.length >= BATCH) send(); else plan(SEND_MS);
  }

  // ---- Pages and time in front ----

  var screen = '';
  var since = document.visibilityState === 'hidden' ? null : Date.now();

  /** The time this page was in front since it was last asked. */
  function spent() {
    var ms = since === null ? 0 : Date.now() - since;
    since = document.visibilityState === 'hidden' ? null : Date.now();
    return Math.max(0, Math.round(ms));
  }

  function page() {
    var next = location.pathname.slice(0, 120);
    if (next === screen) return;
    var before = screen;
    var ms = spent();
    screen = next;
    add('screen_view', before ? { previousScreen: before, durationMs: ms } : {}, !before);
  }

  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function () {
      var out = original.apply(this, arguments);
      // The app sets the new title right after the address.
      setTimeout(page, 0);
      return out;
    };
  });
  addEventListener('popstate', function () { setTimeout(page, 0); });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      add('app_background', { durationMs: spent() });
      send();
    } else {
      since = Date.now();
    }
  });
  addEventListener('pagehide', send);

  // ---- Clicks and errors ----

  var last = { el: null, at: 0, times: 0 };
  document.addEventListener('click', function (e) {
    var el = e.target instanceof Element && e.target.closest('[data-track], a, button, [role="button"], [role="menuitem"], [role="tab"], input[type="submit"], summary');
    if (!el || el.closest('[data-private]')) return;
    var href = el.tagName === 'A' && /^(https?|mailto|tel):/.test(el.href) ? el.href.split(/[?#]/)[0].slice(0, 2000) : undefined;
    var fields = {
      elementId: (el.getAttribute('data-track') || el.id || '').slice(0, 120),
      elementType: el.tagName.toLowerCase(),
      elementName: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
      targetHref: href,
    };
    add('element_click', fields);
    var now = Date.now();
    last = last.el === el && now - last.at < 1000 ? { el: el, at: now, times: last.times + 1 } : { el: el, at: now, times: 1 };
    if (last.times === 3) add('rage_click', fields);
  }, true);

  var errors = 0;
  function failed(error, where) {
    if (errors >= MAX_ERRORS) return;
    errors += 1;
    add('render_error', { properties: { error_name: (error && error.name) || 'Error', where: where } });
  }
  addEventListener('error', function (e) {
    // A picture that did not load also ends here, without an error.
    if (e.error || e.lineno) failed(e.error, (e.filename || '').split(/[?#]/)[0].split('/').pop() + ':' + (e.lineno || 0));
  });
  addEventListener('unhandledrejection', function (e) { failed(e.reason, 'promise'); });

  // ---- What the website may call ----

  function forget() {
    waiting = [];
    ['visitor', 'session', 'user'].forEach(function (name) { write(name, null); });
  }

  window.dashapp = {
    track: function (name, properties) {
      if (/^[a-z][a-z0-9_]{1,63}$/.test(name)) add(name, { properties: properties || {} });
      else console.warn('dashapp.track: event names are snake_case, like "purchase".');
    },
    identify: function (user) { if (allowed() && user) write('user', String(user).slice(0, 120)); },
    reset: function () { send(); forget(); },
    consent: function (yes) {
      write('consent', yes ? 'yes' : 'no');
      if (!yes) { forget(); return; }
      screen = '';
      page();
    },
  };
  page();
})();
