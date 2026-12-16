/* magik-design-system 0.4.0 */
/* Magik Design System · magik.js (optional behaviours)
   Plain script, no dependencies, no build step. The only global is window.Magik.

   - Adds class "mg-js" to <html> as soon as it runs (.mg-js-only elements stay hidden without it).
   - Runs on DOMContentLoaded (or at once if the document is already parsed).
   - Clicks, keys and dialogs are delegated from document, so markup rendered later (React, Vue,
     innerHTML) works without any call. Things that need to touch the DOM once (sliding indicators,
     ASCII renderers, spinners, character bars, registration marks) are set up by Magik.init(root):
     call it after rendering new markup, for example in a React effect. It is idempotent.
   - Sliding indicators re-measure by themselves after clicks, keys, change/input events, mutations
     and resizes. If state changes with none of those (a controlled radio's checked property set
     from a store), call Magik.refresh(root) after the render.
   - Without this file every component still works with CSS alone, except opening <dialog> modals
     and filtering the command palette.
   - All motion stops under prefers-reduced-motion: ASCII and spinners stay on their first frame,
     dialogs close without the fade.

   Data attributes:  data-mg-set-theme="light|dark|toggle"  data-mg-set-temp="cool|warm|toggle"
   data-mg-remember (on <html>)  data-mg-open="#id"  data-mg-close[="value"]  data-mg-hotkey="mod+k"
   data-mg-toast="message" (+ data-mg-toast-tone)  data-mg-copy="#id|text"  data-mg-select (table)
   data-mg-indicator="off"  data-mg-ascii="field|plate|trace"  data-mg-target  data-mg-live
   data-mg-bar="0..100|indeterminate"  data-mg-cells  data-mg-spark="1,2,3"  data-mg-blockchart
   data-mg-plan  data-mg-colors (bars)  data-mg-spinner="sand|braille|line|arrows|letters|eq|dots"
   data-mg-reg  data-mg-frames  data-mg-interval  data-mg-paused  data-mg-backdrop="static"
   data-mg-step="-1|1" (stepper buttons)  data-mg-autofocus (focused when its dialog opens)
   data-mg-busy (on a dialog or drawer: Escape, backdrop, data-mg-close and submit do not close it)
   data-mg-keep-open (a menu, or a part of it, whose items do not close it)
   data-mg-place="off" (a menu the script does not keep inside the window)
   data-mg-scroll="start" (a dialog or drawer that opens at its start, even when the focused field
   is further down)  data-mg-token="--mg-frame|off" (on <meta name="theme-color">: what it follows)
   data-mg-confirm="what to announce" (a button that acts on its second click; data-mg-armed while it
   waits)  data-mg-opened="up|down" (set on an open menu list: the side it opened on; read only)

   Events (all bubble):  magik:theme (on document)  magik:tabchange  magik:select  magik:command
   magik:toggle  magik:open                                                                         */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.Magik) return;

  var doc = document;
  var html = doc.documentElement;
  html.classList.add('mg-js');
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(mq && mq.matches); }

  /* ---------------------------------------------------------------- utilities */
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function safe(name, fn) {
    try { return fn(); } catch (e) { if (window.console) console.error('[magik:' + name + ']', e); }
  }
  function num(el, attr, def) {
    var v = parseFloat(el.getAttribute(attr));
    return isFinite(v) ? v : def;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rep(ch, n) { return n > 0 ? new Array(n + 1).join(ch) : ''; }
  function emit(el, name, detail) {
    el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: detail || {} }));
  }
  function isDisabled(el) {
    return !!el && (el.disabled === true || el.getAttribute('aria-disabled') === 'true');
  }
  function isEditable(el) {
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }
  /* "#id", ".class", "[attr]" or a bare id */
  function resolve(ref) {
    if (!ref) return null;
    if (ref.nodeType === 1) return ref;
    ref = String(ref).trim();
    try {
      return doc.querySelector(/^[#.\[]/.test(ref) ? ref : '#' + (window.CSS && CSS.escape ? CSS.escape(ref) : ref));
    } catch (e) { return null; }
  }
  /* deterministic random numbers, so ASCII art is the same on every load */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /* advance width and line height of the monospace text inside el (transform-proof) */
  function metrics(el) {
    var s = doc.createElement('span');
    s.textContent = rep('0', 100);
    s.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:pre;font:inherit;letter-spacing:inherit';
    el.appendChild(s);
    var w = s.offsetWidth / 100;
    s.remove();
    var lh = parseFloat(getComputedStyle(el).lineHeight);
    return { cw: w > 0 ? w : 7.2, lh: lh > 0 ? lh : 14 };
  }

  /* per-feature "already initialised" sets: Magik.init can run any number of times */
  var seen = {};
  function each(root, sel, key, fn) {
    var set = seen[key] || (seen[key] = new WeakSet());
    var list = $$(sel, root);
    if (root.nodeType === 1 && root.matches(sel)) list.unshift(root);
    list.forEach(function (el) {
      if (set.has(el)) return;
      set.add(el);
      safe(key, function () { fn(el); });
    });
  }

  /* ---------------------------------------------------------------- size + fonts */
  /* run fn (once per frame at most) when el changes size, and once the web fonts have loaded */
  var sizeFns = new Map();
  var ro = 'ResizeObserver' in window ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var fns = sizeFns.get(e.target);
      if (fns) fns.forEach(function (f) { f(); });
    });
  }) : null;
  function onSize(el, fn) {
    var queued = false;
    function run() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        if (el.isConnected) safe('resize', fn);
      });
    }
    if (ro) {
      var fns = sizeFns.get(el);
      if (!fns) { fns = []; sizeFns.set(el, fns); ro.observe(el); }
      fns.push(run);
    } else {
      window.addEventListener('resize', run);
    }
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(run, function () {});
    return run;
  }
  function prune() {
    sizeFns.forEach(function (fns, el) {
      if (!el.isConnected) { if (ro) ro.unobserve(el); sizeFns.delete(el); }
    });
    indicators.forEach(function (rec) { if (!rec.box.isConnected) indicators.delete(rec); });
  }

  /* ---------------------------------------------------------------- live clock */
  /* One scheduler for everything that moves. An item ticks only while its element is on screen,
     the tab is visible and reduced motion is off. It sleeps between ticks (setTimeout), so a page
     with a spinner at 8 fps does not run a 60 fps loop. Disconnected elements drop out. */
  var Live = (function () {
    var items = [];
    var timer = 0, frame = 0;
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        items.forEach(function (it) { if (it.el === e.target) it.vis = e.isIntersecting; });
      });
      schedule();
    }, { rootMargin: '64px' }) : null;

    function running() { return !reduced() && !doc.hidden; }
    function schedule() {
      if (frame) return;
      clearTimeout(timer);
      timer = 0;
      if (!running()) return;
      var now = performance.now(), wait = Infinity;
      items.forEach(function (it) { if (it.vis) wait = Math.min(wait, it.last + it.ms - now); });
      if (wait === Infinity) return;
      timer = setTimeout(function () {
        timer = 0;
        frame = requestAnimationFrame(tick);
      }, Math.max(0, wait));
    }
    function tick(t) {
      frame = 0;
      if (!running()) return;
      items.slice().forEach(function (it) {
        if (!it.el.isConnected) { remove(it); return; }
        if (it.vis && t - it.last >= it.ms - 8) {
          var dt = Math.min(it.ms * 3, t - it.last);
          it.last = t;
          safe('live', function () { it.fn(t, dt); });
        }
      });
      schedule();
    }
    function remove(it) {
      var i = items.indexOf(it);
      if (i >= 0) items.splice(i, 1);
      if (io && !items.some(function (o) { return o.el === it.el; })) io.unobserve(it.el);
    }
    doc.addEventListener('visibilitychange', schedule);
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', schedule);
      else if (mq.addListener) mq.addListener(schedule);
    }
    return {
      /* fn(t, dt) runs every ms milliseconds while el is visible */
      add: function (el, ms, fn) {
        var it = { el: el, ms: Math.max(50, ms), fn: fn, last: performance.now(), vis: !io };
        items.push(it);
        if (io) io.observe(el);
        schedule();
        return it;
      },
      remove: function (it) { remove(it); schedule(); }
    };
  })();

  /* ---------------------------------------------------------------- theme */
  /* Default (no attributes) is dark + cool. data-theme="light" and data-mg-temp="warm" go on <html>.
     With data-mg-remember on <html> the choice is kept in localStorage and restored here, before
     first paint if this script is loaded in <head> without defer. */
  var KEY_THEME = 'magik.theme', KEY_TEMP = 'magik.temp';
  function store(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage off */ } }
  function load(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  var theme = {
    get: function () {
      return {
        theme: html.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
        temp: html.getAttribute('data-mg-temp') === 'warm' ? 'warm' : 'cool'
      };
    },
    /* Magik.theme.set({ theme: 'light' | 'dark' | 'toggle', temp: 'cool' | 'warm' | 'toggle' }) */
    set: function (o) {
      o = o || {};
      var cur = theme.get(), keep = html.hasAttribute('data-mg-remember');
      if (o.theme) {
        var t = o.theme === 'toggle' ? (cur.theme === 'light' ? 'dark' : 'light') : (o.theme === 'light' ? 'light' : 'dark');
        html.setAttribute('data-theme', t);
        if (keep) store(KEY_THEME, t);
      }
      if (o.temp) {
        var w = o.temp === 'toggle' ? (cur.temp === 'warm' ? 'cool' : 'warm') : (o.temp === 'warm' ? 'warm' : 'cool');
        if (w === 'warm') html.setAttribute('data-mg-temp', 'warm');
        else html.removeAttribute('data-mg-temp');
        if (keep) store(KEY_TEMP, w);
      }
      return theme.get();
    },
    toggle: function () { return theme.set({ theme: 'toggle' }); }
  };
  if (html.hasAttribute('data-mg-remember')) {
    var savedTheme = load(KEY_THEME), savedTemp = load(KEY_TEMP);
    if (savedTheme === 'light' || savedTheme === 'dark') html.setAttribute('data-theme', savedTheme);
    if (savedTemp === 'warm') html.setAttribute('data-mg-temp', 'warm');
    else if (savedTemp === 'cool') html.removeAttribute('data-mg-temp');
  }
  /* light/dark (cool/warm) buttons are pressed when they match; a toggle is pressed while the
     theme is light (the temperature warm), so label it "Light theme" ("Warm greys") */
  function syncThemeButtons() {
    var s = theme.get();
    $$('[data-mg-set-theme]').forEach(function (b) {
      var v = b.getAttribute('data-mg-set-theme');
      if (v === 'light' || v === 'dark') b.setAttribute('aria-pressed', String(v === s.theme));
      else if (v === 'toggle') b.setAttribute('aria-pressed', String(s.theme === 'light'));
    });
    $$('[data-mg-set-temp]').forEach(function (b) {
      var v = b.getAttribute('data-mg-set-temp');
      if (v === 'cool' || v === 'warm') b.setAttribute('aria-pressed', String(v === s.temp));
      else if (v === 'toggle') b.setAttribute('aria-pressed', String(s.temp === 'warm'));
    });
  }
  /* <meta name="theme-color"> (the browser's toolbar colour) follows the theme: on load and on every
     change it gets the page background, --mg-bg, or the token named in its data-mg-token
     (data-mg-token="--mg-frame" for an app shell drawn on the frame plane). A meta with a media
     attribute (a light/dark pair) or data-mg-token="off" is left alone. */
  function syncThemeColor() {
    $$('meta[name="theme-color"]:not([media])', doc.head || doc).forEach(function (m) {
      var tok = m.getAttribute('data-mg-token') || '--mg-bg';
      if (tok === 'off' || tok.indexOf('--') !== 0) return;
      var raw = getComputedStyle(m).getPropertyValue(tok).trim();
      if (!raw) return;
      /* resolve through the colour property, so a token written as color-mix() or var() becomes rgb() */
      var old = m.style.color;
      m.style.color = 'var(' + tok + ')';
      var c = getComputedStyle(m).color, n = /^rgba?\(/.test(c) ? c.match(/[\d.]+/g) : null;
      m.style.color = old;
      if (!m.getAttribute('style')) m.removeAttribute('style');
      var val = raw;
      if (n && n.length >= 3) {
        if (n.length > 3 && +n[3] < 1) return;
        val = '#' + n.slice(0, 3).map(function (v) { return ('0' + Math.round(+v).toString(16)).slice(-2); }).join('');
      }
      if (m.getAttribute('content') !== val) m.setAttribute('content', val);
    });
  }

  /* ---------------------------------------------------------------- toast */
  /* Magik.toast('Saved.', { tone: 'ok' | 'warn' | 'error' | 'info', timeout: 4000 }) */
  var TOAST_GLYPH = { ok: '✓', warn: '!', error: '×', info: 'i' };
  function toastRegion() {
    var region = doc.querySelector('.mg-toasts');
    if (!region && doc.body) {
      region = doc.createElement('div');
      region.className = 'mg-toasts';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      doc.body.appendChild(region);
    }
    return region;
  }
  function dismissToast(t) {
    if (!t.isConnected || t.classList.contains('is-leaving')) return;
    if (reduced()) { t.remove(); return; }
    t.classList.add('is-leaving');
    t.addEventListener('animationend', function () { t.remove(); }, { once: true });
    setTimeout(function () { t.remove(); }, 400);
  }
  function toast(message, opts) {
    opts = typeof opts === 'string' ? { tone: opts } : (opts || {});
    var region = toastRegion();
    if (!region) return null;
    var tone = TOAST_GLYPH[opts.tone] ? opts.tone : '';
    var t = doc.createElement('div');
    t.className = 'mg-toast' + (tone ? ' mg-toast--' + tone : '');
    if (tone) {
      var g = doc.createElement('span');
      g.className = 'mg-toast__glyph';
      g.setAttribute('aria-hidden', 'true');
      g.textContent = TOAST_GLYPH[tone];
      t.appendChild(g);
    }
    var m = doc.createElement('span');
    m.textContent = String(message);
    t.appendChild(m);
    region.appendChild(t);
    var max = opts.max || 3;
    while (region.children.length > max) region.firstElementChild.remove();
    var ms = opts.timeout == null ? 4000 : opts.timeout;
    if (ms > 0) setTimeout(function () { dismissToast(t); }, ms);
    return { el: t, dismiss: function () { dismissToast(t); } };
  }

  /* ---------------------------------------------------------------- sliding indicator */
  /* One element per group slides between positions: the accent line under tabs, the selected box
     in a segmented control, the hover/current box in the sidebar. CSS styles each group without it;
     :has(> .mg-indicator) switches the CSS over once it is inserted. Opt out: data-mg-indicator="off". */
  function offsetWithin(el, box) {
    var x = 0, y = 0, n = el;
    while (n && n !== box) {
      x += n.offsetLeft;
      y += n.offsetTop;
      var p = n.offsetParent;
      if (!p || (p !== box && !box.contains(p))) {
        var a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
        return { x: a.left - b.left - box.clientLeft + box.scrollLeft, y: a.top - b.top - box.clientTop + box.scrollTop };
      }
      if (p !== box) { x += p.clientLeft; y += p.clientTop; }
      n = p;
    }
    return { x: x, y: y };
  }
  var KINDS = {
    tabs: {
      inset: function (el) { return parseFloat(getComputedStyle(el).paddingLeft) || 0; },
      current: function (box) {
        return box.querySelector('[role="tab"][aria-selected="true"], .mg-tabs__tab[aria-current]:not([aria-current="false"]), .mg-tabs__tab.is-selected');
      }
    },
    seg: {
      box: true,
      current: function (box) {
        var i = box.querySelector('.mg-seg__item > input:checked');
        return i ? i.parentNode : null;
      }
    },
    side: {
      box: true,
      current: function (box) {
        return box.querySelector('.mg-sidebar__link[aria-current]:not([aria-current="false"])');
      }
    }
  };
  /* Frameworks (React, Vue) often change state through DOM properties (input.checked) or after the
     event, so the indicator re-measures on the next frame after any click/key/change/input inside
     the group, on any relevant mutation, on resize, and whenever Magik.refresh() is called. */
  var indicators = new Set();
  function initIndicator(box, kind) {
    if (box.getAttribute('data-mg-indicator') === 'off') return;
    var cfg = KINDS[kind];
    var ind = box.querySelector(':scope > .mg-indicator');
    if (!ind) {
      ind = doc.createElement('span');
      ind.className = 'mg-indicator';
      ind.setAttribute('aria-hidden', 'true');
      box.appendChild(ind);
    }
    var first = true, hover = null, queued = false;
    function later() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        if (box.isConnected) safe('indicator', function () { sync(false); });
      });
    }
    function place(el, instant) {
      if (!el || !el.getClientRects().length) { ind.style.opacity = '0'; return; }
      var jump = instant || first || reduced();
      if (jump) ind.setAttribute('data-mg-instant', '');
      var o = offsetWithin(el, box), inset = cfg.inset ? cfg.inset(el) : 0;
      ind.style.width = Math.max(0, el.offsetWidth - 2 * inset) + 'px';
      if (cfg.box) ind.style.height = el.offsetHeight + 'px';
      ind.style.transform = 'translate(' + (o.x + inset) + 'px,' + (cfg.box ? o.y : 0) + 'px)';
      ind.style.opacity = '1';
      if (jump) {
        void ind.offsetWidth;
        ind.removeAttribute('data-mg-instant');
        first = false;
      }
    }
    function sync(instant) {
      if (ind.parentNode !== box) box.appendChild(ind); /* a re-render dropped it */
      place(hover && hover.isConnected ? hover : cfg.current(box), instant);
    }
    sync(true);
    indicators.add({ box: box, sync: sync });
    onSize(box, function () { sync(true); });
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        if (records[i].target !== ind) { later(); return; }
      }
    }).observe(box, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['aria-selected', 'aria-current', 'aria-checked', 'aria-pressed', 'checked', 'class', 'hidden', 'disabled']
    });
    ['click', 'keyup', 'change', 'input'].forEach(function (t) { box.addEventListener(t, later); });
    if (kind === 'side') {
      box.addEventListener('mouseover', function (e) {
        var a = e.target.closest('.mg-sidebar__link');
        if (a && a !== hover) { hover = a; sync(false); }
      });
      box.addEventListener('mouseleave', function () { hover = null; sync(false); });
      box.addEventListener('focusin', function (e) {
        var a = e.target.closest('.mg-sidebar__link');
        if (a) { hover = a; sync(false); }
      });
      box.addEventListener('focusout', function (e) {
        if (!box.contains(e.relatedTarget)) { hover = null; sync(false); }
      });
    }
  }

  /* ---------------------------------------------------------------- tabs */
  /* role="tablist" > role="tab" with aria-selected and aria-controls. Click or arrow keys select a
     tab, show its panel and hide the others (tabs may share one panel). Links with aria-current
     need no script beyond the indicator. */
  function tabsOf(list) {
    return $$('[role="tab"]', list).filter(function (t) { return t.closest('[role="tablist"]') === list; });
  }
  function initTablist(list) {
    var tabs = tabsOf(list);
    if (!tabs.length) return;
    var sel = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0];
    tabs.forEach(function (t) {
      t.setAttribute('aria-selected', String(t === sel));
      t.tabIndex = t === sel ? 0 : -1;
    });
  }
  function selectTab(tab, focus) {
    var list = tab.closest('[role="tablist"]');
    if (!list || isDisabled(tab)) return;
    var tabs = tabsOf(list), changed = tab.getAttribute('aria-selected') !== 'true', panel = null;
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      var p = doc.getElementById(t.getAttribute('aria-controls') || '');
      if (p && !on) p.hidden = true;
      if (on) panel = p;
    });
    if (panel) panel.hidden = false;
    if (focus) tab.focus();
    if (changed) emit(list, 'magik:tabchange', { tab: tab, index: tabs.indexOf(tab), panel: panel });
  }
  function tabKey(e, tab) {
    var list = tab.closest('[role="tablist"]');
    var tabs = tabsOf(list).filter(function (t) { return !isDisabled(t); });
    var vertical = list.getAttribute('aria-orientation') === 'vertical';
    var i = tabs.indexOf(tab), j = -1;
    if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) j = (i + 1) % tabs.length;
    else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabs.length - 1;
    if (j < 0 || !tabs[j]) return false;
    selectTab(tabs[j], true);
    return true;
  }

  /* ---------------------------------------------------------------- dialog + palette */
  /* <dialog class="mg-dialog|mg-palette|mg-drawer">: data-mg-open="#id" opens it with showModal().
     Every close (data-mg-close, form method="dialog", Escape, backdrop click, Magik.dialog.close)
     plays the exit animation first via data-mg-closing, then calls dialog.close(), so the native
     "close" event and returnValue work as usual. Reduced motion closes at once.
     On open, focus goes to [data-mg-autofocus] (or [autofocus]) inside; else to the first text
     field; else to the data-mg-close button; else to the first other button or link; else to the
     dialog itself. It never starts on a select, a radio, a checkbox, a number field or a range
     (arrow keys would change a value) and never on a scrolling body. Focus does not scroll: the
     body opens at its top, and moves only as far as needed to show a target below the fold; when
     the target's first line already shows, it stays at the top (see reveal). data-mg-scroll="start"
     on the dialog keeps the body at its top even when the target is below the fold.
     While data-mg-busy is set, the user cannot close it (Escape, backdrop, data-mg-close, form
     submit); Magik.dialog.close() from code still can. */
  var closing = new WeakMap(), openers = new WeakMap();
  function isOverlay(el) {
    return !!el && el.nodeType === 1 && el.tagName === 'DIALOG' &&
      (el.classList.contains('mg-dialog') || el.classList.contains('mg-palette') || el.classList.contains('mg-drawer'));
  }
  function isBusy(d) { return !!d && d.hasAttribute('data-mg-busy'); }
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), ' +
    'textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  var SCROLL_BODY = '.mg-dialog__body, .mg-drawer__body';
  /* text entry: typing there changes nothing by accident */
  var TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"], ' +
    'input[type="email"], input[type="url"], input[type="tel"], input[type="password"]';
  /* controls whose arrow keys (or wheel) change a value: never the first stop */
  var VALUE_KEYS = 'select, input[type="radio"], input[type="checkbox"], input[type="range"], input[type="number"], ' +
    '[role="radio"], [role="slider"], [role="spinbutton"], [role="switch"], [role="combobox"], [role="listbox"], [role="option"]';
  function focusInto(d) {
    var t = d.querySelector('[data-mg-autofocus]') || d.querySelector('[autofocus]');
    if (!t || typeof t.focus !== 'function') {
      var all = $$(FOCUSABLE, d).filter(function (el) {
        return !el.matches(SCROLL_BODY) && el.getClientRects().length && !el.closest('[hidden], [inert]');
      });
      t = all.filter(function (el) { return el.matches(TEXT_FIELD) && !el.readOnly; })[0] ||
        all.filter(function (el) { return el.matches('[data-mg-close]'); })[0] ||
        all.filter(function (el) { return !el.matches(VALUE_KEYS); })[0] || null;
    }
    if (!t) { if (!d.hasAttribute('tabindex')) d.tabIndex = -1; t = d; }
    t.focus({ preventScroll: true });
    /* showModal() may already have scrolled to its own pick: open the body at the top, then
       scroll only as far as the focused control needs (not at all with data-mg-scroll="start") */
    var start = d.getAttribute('data-mg-scroll') === 'start', inBody = false;
    d.scrollTop = 0;
    $$(SCROLL_BODY, d).forEach(function (b) {
      b.scrollTop = 0;
      if (t === d || !b.contains(t)) return;
      inBody = true;
      if (!start) reveal(b, t);
    });
    if (t !== d && !inBody && !start && d.scrollHeight > d.clientHeight) reveal(d, t);
  }
  /* Scroll box b down as little as needed to show the focused control t. The start of the dialog
     (its title) stays in view when it can: if the control's first line already shows at the top
     (the first text line of a textarea, the whole of any other control), nothing scrolls and
     typing brings the rest into view. Otherwise the whole control is shown, or its top when it is
     taller than the box. */
  function reveal(b, t) {
    var br = b.getBoundingClientRect(), tr = t.getBoundingClientRect();
    if (tr.bottom <= br.bottom) return;
    var first = tr.height;
    if (t.matches('textarea, [contenteditable="true"]')) {
      var cs = getComputedStyle(t), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 || 20;
      first = Math.min(tr.height, (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0) + lh);
    }
    if (tr.top + first <= br.bottom) return;
    b.scrollTop += Math.min(tr.top - br.top - 8, tr.bottom - br.bottom + 8);
  }
  function topModal() {
    var open = $$('dialog[open]').filter(function (d) {
      try { return d.matches(':modal'); } catch (e) { return true; }
    });
    return open[open.length - 1] || null;
  }
  function openDialog(ref, opener) {
    var d = resolve(ref);
    if (!d) return null;
    var c = closing.get(d);
    if (c) c.cancel();
    if (d.open) return d;
    var from = opener && opener.nodeType === 1 ? opener : doc.activeElement;
    if (from && from !== doc.body) openers.set(d, from);
    if ('returnValue' in d) d.returnValue = '';
    if (d.classList.contains('mg-palette')) palReset(d);
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
    var input = d.classList.contains('mg-palette') ? d.querySelector('.mg-palette__input') : null;
    if (input) input.focus();
    else safe('autofocus', function () { focusInto(d); });
    emit(d, 'magik:open');
    return d;
  }
  /* byUser: Escape, backdrop, data-mg-close, submit, hotkey. These respect data-mg-busy. */
  function closeDialog(ref, value, byUser) {
    var d = resolve(ref);
    if (!d || !d.open || closing.has(d)) return;
    if (byUser && isBusy(d)) return;
    if (value != null && 'returnValue' in d) d.returnValue = String(value);
    var finished = false, timer = 0;
    function stop() {
      finished = true;
      clearTimeout(timer);
      d.removeEventListener('animationend', onEnd);
      closing.delete(d);
      d.removeAttribute('data-mg-closing');
    }
    function finish() {
      if (finished) return;
      stop();
      if (d.open) {
        if (typeof d.close === 'function') d.close();
        else d.removeAttribute('open');
      }
      var o = openers.get(d);
      openers.delete(d);
      var a = doc.activeElement;
      if (o && o.isConnected && typeof o.focus === 'function' && (!a || a === doc.body || d.contains(a))) {
        o.focus({ preventScroll: true });
      }
    }
    function onEnd(e) { if (e.target === d) finish(); }
    if (reduced() || !isOverlay(d)) { finish(); return; }
    closing.set(d, { cancel: stop });
    d.addEventListener('animationend', onEnd);
    timer = setTimeout(finish, 320);
    d.setAttribute('data-mg-closing', '');
  }

  var optionSeq = 0;
  /* case- and diacritic-insensitive: "zolw" finds "Żółw" */
  function fold(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  }
  function palOptions(p) { return $$('.mg-palette__option', p); }
  function palLabel(o) {
    var l = o.getAttribute('data-mg-label');
    if (l) return l;
    var e = o.querySelector('.mg-palette__label');
    return (e || o).textContent;
  }
  function palCurrent(p) {
    return palOptions(p).filter(function (o) { return o.getAttribute('aria-selected') === 'true' && !o.hidden; })[0] || null;
  }
  function palSetActive(p, o) {
    var input = p.querySelector('.mg-palette__input');
    palOptions(p).forEach(function (x) { x.setAttribute('aria-selected', String(x === o)); });
    if (!input) return;
    if (o) {
      if (!o.id) o.id = 'mg-option-' + (++optionSeq);
      input.setAttribute('aria-activedescendant', o.id);
      if (p.open && o.scrollIntoView) o.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }
  function palFilter(p) {
    var input = p.querySelector('.mg-palette__input'), empty = p.querySelector('.mg-palette__empty');
    var q = fold(input ? input.value.trim() : '');
    var first = null, n = 0;
    palOptions(p).forEach(function (o) {
      var hit = !q || fold(palLabel(o)).indexOf(q) >= 0;
      o.hidden = !hit;
      if (hit) { n++; if (!first && !isDisabled(o)) first = o; }
    });
    if (empty) empty.hidden = n > 0;
    palSetActive(p, first);
  }
  function palReset(p) {
    var input = p.querySelector('.mg-palette__input');
    if (input) input.value = '';
    palFilter(p);
  }
  /* run an option: close the palette, then fire magik:command (detail.command = data-mg-command)
     and any data-mg-* action the option carries (data-mg-open, data-mg-set-theme, ...) */
  function palRun(p, o) {
    if (!o || o.hidden || isDisabled(o)) return;
    var cmd = o.getAttribute('data-mg-command') || '';
    closeDialog(p, cmd || null);
    setTimeout(function () {
      emit(o, 'magik:command', { command: cmd, option: o, palette: p });
      actions(o, null);
    }, 0);
  }
  function palKey(e, input) {
    var p = input.closest('.mg-palette');
    if (!p) return false;
    var vis = palOptions(p).filter(function (o) { return !o.hidden && !isDisabled(o); });
    var i = vis.indexOf(palCurrent(p));
    if (e.key === 'ArrowDown') { if (vis.length) palSetActive(p, vis[(i + 1) % vis.length]); }
    else if (e.key === 'ArrowUp') { if (vis.length) palSetActive(p, vis[(i - 1 + vis.length) % vis.length]); }
    else if (e.key === 'Enter' && !e.isComposing) palRun(p, palCurrent(p));
    else return false;
    return true;
  }

  /* ---------------------------------------------------------------- menus */
  /* <details class="mg-menu"> works without script; a .mg-menu whose first child is a button with
     aria-controls toggles that [hidden] list. Script adds: one menu open at a time, outside click,
     Escape, arrow keys, Home/End, and closing after an item is chosen (not inside an element with
     data-mg-keep-open: a picker that stays open while you switch group or effort).
     Keyboard inside the open list: Tab and Shift+Tab move through everything focusable in it
     (items and controls of its own, such as an mg-seg); the menu closes when focus leaves the menu.
     Arrow keys, Home and End move between items when focus is on an item (or on a plain button
     or link of the list); on a control whose keys change a value or move a caret (radios, a
     segmented control, selects, text fields) they belong to that control.
     The list is kept inside the window and inside any clipping ancestor (a dialog body, inside its
     scrollbars): on open it shifts sideways, opens upward when there is more room above, and caps
     its height (lists with panes cap the panes through --mg-menu-pane-max) and, on a narrow screen,
     its width. data-mg-opened="up" or "down" on the list says which way it went (read only: the
     script sets it on open and removes it on close).
     While it is open it is placed again when its size changes (another pane shown), when the page
     or a scrolling ancestor scrolls and when the window is resized. Its rows must not slide under a
     pointer that rests on them, so its top-left corner stays where it was on open, relative to the
     button: a list that grows (a taller pane) grows downward, over its button if it opened upward,
     and is capped at the bottom of the visible box (one that already had to scroll on open keeps
     its height and scrolls); a wider one is capped at its right edge. Only a window resize places
     it afresh, on the side it opened on. Its own scroll position is kept.
     Magik.menu.place(menu) places it again on demand, by the same rule.
     A list that fits and hangs from its top-left corner gets no inline style (an upward or --end
     list holds its corner in inline top and left); on close its own inline values come back.
     data-mg-place="off" on the .mg-menu turns this off. Placement applies to menus this script
     opens (and to Magik.menu.place); a popup opened by a framework positions itself. */
  var placed = new WeakMap(); /* list -> the inline values it had before placement */
  var sides = new WeakMap(); /* list -> 'up' | 'down': the side chosen when it opened */
  var pins = new WeakMap(); /* list -> { top, left }: its corner on open, in px from the menu's box */
  function placeSet(l, prop, value) {
    var saved = placed.get(l);
    if (!saved) placed.set(l, saved = {});
    if (!(prop in saved)) saved[prop] = [l.style.getPropertyValue(prop), l.style.getPropertyPriority(prop)];
    l.style.setProperty(prop, value);
  }
  function menuUnplace(l) {
    var saved = l && placed.get(l);
    if (!saved) return;
    placed.delete(l);
    Object.keys(saved).forEach(function (p) {
      if (saved[p][0]) l.style.setProperty(p, saved[p][0], saved[p][1]);
      else l.style.removeProperty(p);
    });
  }
  /* the visible box: the window without its scrollbars, narrowed by the client area (inside the
     borders and scrollbars) of every ancestor that clips (overflow other than visible) */
  function clipBox(el) {
    var b = { left: 0, top: 0, right: html.clientWidth || window.innerWidth, bottom: html.clientHeight || window.innerHeight };
    for (var p = el.parentElement; p && p !== doc.body && p !== html; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      var r = p.getBoundingClientRect(), x = r.left + p.clientLeft, y = r.top + p.clientTop;
      b = {
        left: Math.max(b.left, x), top: Math.max(b.top, y),
        right: Math.min(b.right, x + p.clientWidth), bottom: Math.min(b.bottom, y + p.clientHeight)
      };
    }
    return b;
  }
  /* again: a re-place of an open list. It keeps the side it opened on and, unless fresh (a window
     resize), the corner it opened at, so its rows stay under a resting pointer; and the scroll
     position of the list and its panes. */
  function menuPlace(m, again, fresh, box) {
    var l = menuList(m);
    if (!l || l.hidden || m.classList.contains('mg-menu--static') || m.getAttribute('data-mg-place') === 'off') return;
    var scrolls = [l].concat($$(':scope > .mg-menu__pane', l)).map(function (p) { return [p, p.scrollTop]; });
    try { placeList(m, l, again ? sides.get(l) : null, again && !fresh ? pins.get(l) : null, box); } finally {
      scrolls.forEach(function (s) { if (s[1] && s[0].scrollTop !== s[1]) s[0].scrollTop = s[1]; });
    }
  }
  /* height past the room: lists with panes cap the panes (the list's own padding and border stay),
     the others scroll */
  function capList(l, h, room) {
    if (h <= room) return;
    room = Math.max(120, Math.floor(room));
    var panes = $$(':scope > .mg-menu__pane', l);
    if (panes.length) {
      var tallest = Math.max.apply(null, panes.map(function (p) { return p.offsetHeight; }));
      placeSet(l, '--mg-menu-pane-max', Math.max(80, room - (h - tallest)) + 'px');
    } else {
      placeSet(l, 'max-height', room + 'px');
      placeSet(l, 'overflow-y', 'auto');
    }
  }
  /* box: the clip box measured before the list was shown. Measure it while the list is hidden or
     placed: at its natural place it can overflow a scrolling ancestor and add a scrollbar for a
     moment, which would narrow the box. */
  function placeList(m, l, keep, pin, box) {
    var b = box || clipBox(m);
    menuUnplace(l);
    if (getComputedStyle(l).position !== 'absolute' || l.offsetParent !== m) return;
    var gap = 8, a = m.getBoundingClientRect();
    if (pin) {
      /* open already: the corner stays, the list grows or shrinks at its bottom and right edges */
      if (keep === 'up' || l.offsetTop !== pin.top) { placeSet(l, 'top', pin.top + 'px'); placeSet(l, 'bottom', 'auto'); }
      if (l.classList.contains('mg-menu__list--end') || l.offsetLeft !== pin.left) { placeSet(l, 'left', pin.left + 'px'); placeSet(l, 'right', 'auto'); }
      var roomW = Math.floor(b.right - gap - (a.left + pin.left));
      if (l.offsetWidth > roomW) placeSet(l, 'max-width', Math.max(160, roomW) + 'px');
      /* a list that had to scroll on open keeps that height; one that fitted may grow down to the
         bottom of the visible box */
      capList(l, l.offsetHeight, pin.room != null ? pin.room : b.bottom - gap - (a.top + pin.top));
      return;
    }
    /* layout box, not getBoundingClientRect: the opening animation scales the list */
    var avail = Math.floor(b.right - b.left - 2 * gap);
    if (l.offsetWidth > avail && avail >= 160) placeSet(l, 'max-width', avail + 'px');
    var w = l.offsetWidth, h = l.offsetHeight, x = a.left + l.offsetLeft, y = a.top + l.offsetTop;
    var dx = 0;
    if (x + w > b.right - gap) dx = b.right - gap - (x + w);
    if (x + dx < b.left + gap) dx = b.left + gap - x;
    dx = Math.round(dx);
    if (dx) placeSet(l, 'translate', dx + 'px 0');
    var natural = y < a.top ? 'up' : 'down', below = b.bottom - gap - (a.bottom + 6), above = a.top - 6 - (b.top + gap);
    var side = keep || natural;
    if (!keep && h > (natural === 'up' ? above : below) && (natural === 'up' ? below > above : above > below)) {
      side = natural === 'up' ? 'down' : 'up';
    }
    sides.set(l, side);
    if (l.getAttribute('data-mg-opened') !== side) l.setAttribute('data-mg-opened', side);
    if (side !== natural) {
      if (side === 'up') { placeSet(l, 'top', 'auto'); placeSet(l, 'bottom', 'calc(100% + 6px)'); }
      else { placeSet(l, 'top', 'calc(100% + 6px)'); placeSet(l, 'bottom', 'auto'); }
    }
    var room = side === 'up' ? above : below;
    capList(l, h, room);
    var pin = { top: l.offsetTop, left: l.offsetLeft + dx, room: h > room ? room : null };
    pins.set(l, pin);
    /* a list anchored by its bottom or right edge holds its corner in its inline style as well, so
       content that grows before the next placement (a frame later) cannot move it either */
    if (side === 'up') { placeSet(l, 'top', pin.top + 'px'); placeSet(l, 'bottom', 'auto'); }
    if (l.classList.contains('mg-menu__list--end')) {
      placeSet(l, 'left', pin.left + 'px');
      placeSet(l, 'right', 'auto');
      if (dx) l.style.removeProperty('translate');
    }
  }
  /* open menus whose lists are placed again on resize and scroll: menu -> its list */
  var watched = new Map(), placeQueued = false, placeFresh = false;
  var placeRO = 'ResizeObserver' in window ? new ResizeObserver(function () { queuePlace(); }) : null;
  function queuePlace(e) {
    if (e && e.type === 'resize') placeFresh = true;
    if (placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(function () {
      var fresh = placeFresh;
      placeQueued = placeFresh = false;
      watched.forEach(function (l, m) {
        /* closed, removed or re-rendered by someone else: stop watching */
        if (!m.isConnected || !l.isConnected || menuList(m) !== l || !menuIsOpen(m)) { menuUnwatch(m); return; }
        safe('place', function () { menuPlace(m, true, fresh); });
      });
    });
  }
  function placeOnScroll(e) {
    var t = e.target;
    /* the list or a pane scrolling is not a reason to move the list */
    if (t && t.nodeType === 1) {
      var inside = false;
      watched.forEach(function (l) { if (l.contains(t)) inside = true; });
      if (inside) return;
    }
    queuePlace();
  }
  function menuWatch(m) {
    var l = menuList(m);
    if (!l || watched.has(m)) return;
    watched.set(m, l);
    if (placeRO) placeRO.observe(l);
    if (watched.size === 1) {
      window.addEventListener('resize', queuePlace);
      doc.addEventListener('scroll', placeOnScroll, true);
    }
  }
  function menuUnwatch(m) {
    var l = watched.get(m) || menuList(m);
    if (!l) return;
    sides.delete(l);
    pins.delete(l);
    if (l.hasAttribute('data-mg-opened')) l.removeAttribute('data-mg-opened');
    if (!watched.has(m)) return;
    watched.delete(m);
    if (placeRO) placeRO.unobserve(l);
    if (!watched.size) {
      window.removeEventListener('resize', queuePlace);
      doc.removeEventListener('scroll', placeOnScroll, true);
    }
  }
  function menuButton(m) {
    return m.tagName === 'DETAILS' ? m.querySelector(':scope > summary') : m.querySelector(':scope > [aria-controls]');
  }
  function menuList(m) {
    if (m.tagName !== 'DETAILS') {
      var b = menuButton(m);
      var l = b && doc.getElementById(b.getAttribute('aria-controls'));
      if (l) return l;
    }
    return m.querySelector('.mg-menu__list');
  }
  function menuIsOpen(m) {
    if (m.tagName === 'DETAILS') return m.open;
    var b = menuButton(m), l = menuList(m);
    return !!b && !!l && !l.hidden;
  }
  function menuItems(m) {
    var l = menuList(m);
    return l ? $$('.mg-menu__item', l).filter(function (i) { return !isDisabled(i) && !i.hidden; }) : [];
  }
  function menuSet(m, open, focus) {
    var b = menuButton(m), l = menuList(m);
    var box = open && l && l.hidden ? clipBox(m) : null;
    if (m.tagName === 'DETAILS') m.open = open;
    else if (b && l) { l.hidden = !open; b.setAttribute('aria-expanded', String(open)); }
    if (!open) { menuUnwatch(m); menuUnplace(l); }
    if (open) {
      closeMenus(m, null);
      safe('place', function () { menuPlace(m, false, false, box); menuWatch(m); });
      var it = menuItems(m);
      if (focus === 'first' && it.length) it[0].focus();
      else if (focus === 'last' && it.length) it[it.length - 1].focus();
    } else if (focus === 'button' && b) {
      b.focus();
    }
  }
  /* the .mg-menu of a menu, its button or its list (also a list outside it, found by aria-controls) */
  function menuOf(el) {
    var m = el.closest('.mg-menu');
    if (m) return m;
    var l = el.closest('.mg-menu__list');
    var b = l && l.id ? doc.querySelector('.mg-menu > [aria-controls="' + (window.CSS && CSS.escape ? CSS.escape(l.id) : l.id) + '"]') : null;
    return b ? b.parentNode : null;
  }
  /* inside the menu, or inside its list where aria-controls points outside the .mg-menu */
  function menuHas(m, node) {
    if (m.contains(node)) return true;
    var l = menuList(m);
    return !!l && l.contains(node);
  }
  function closeMenus(except, target) {
    $$('.mg-menu').forEach(function (m) {
      if (m === except || m.classList.contains('mg-menu--static')) return;
      if (except && (m.contains(except) || except.contains(m))) return;
      if (target && menuHas(m, target)) return;
      if (menuIsOpen(m)) menuSet(m, false, null);
    });
  }
  /* keys that change a value or move a caret: they stay with the control that has focus */
  function ownsArrows(el) {
    return isEditable(el) || el.matches(VALUE_KEYS) ||
      !!el.closest('[role="radiogroup"], [role="slider"], [role="spinbutton"], [role="tablist"], [role="grid"], [role="tree"]');
  }
  function menuKey(e) {
    var m = e.target.closest('.mg-menu');
    if (!m || m.classList.contains('mg-menu--static')) return false;
    var b = menuButton(m), l = menuList(m), t = e.target;
    if (b && t === b) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { menuSet(m, true, e.key === 'ArrowDown' ? 'first' : 'last'); return true; }
      if (e.key === 'Escape' && menuIsOpen(m)) { menuSet(m, false, 'button'); return true; }
      return false;
    }
    if (!l || !l.contains(t)) return false;
    if (e.key === 'Escape') { menuSet(m, false, 'button'); return true; }
    /* Tab is not handled: focus moves through the list, and leaving the menu closes it (focusin) */
    var k = e.key;
    if ((k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') || e.altKey || e.ctrlKey || e.metaKey) return false;
    var it = menuItems(m);
    if (!it.length) return false;
    var item = t.closest('.mg-menu__item'), i = item ? it.indexOf(item) : -1, next = null;
    if (i >= 0) {
      /* on an item (role="option" items in a listbox included): move between items */
      if (k === 'ArrowDown') next = it[(i + 1) % it.length];
      else if (k === 'ArrowUp') next = it[(i - 1 + it.length) % it.length];
    } else {
      if (ownsArrows(t)) return false;
      /* a plain button or link of the list: to the nearest item after or before it */
      if (k === 'ArrowDown') next = it.filter(function (x) { return t.compareDocumentPosition(x) & 4; })[0] || it[0];
      else if (k === 'ArrowUp') next = it.filter(function (x) { return t.compareDocumentPosition(x) & 2; }).pop() || it[it.length - 1];
    }
    if (k === 'Home') next = it[0];
    else if (k === 'End') next = it[it.length - 1];
    if (!next) return false;
    next.focus();
    return true;
  }

  /* ---------------------------------------------------------------- tooltip */
  /* CSS shows the bubble on hover and focus. Script hides it on Escape (data-mg-dismissed) and flips
     it to the other edge when it would leave the viewport (data-mg-align / data-mg-side). */
  var flipped = new WeakMap();
  function tipEnter(tip) {
    var b = tip.querySelector(':scope > .mg-tooltip__bubble');
    if (!b) return;
    tip.removeAttribute('data-mg-dismissed');
    var was = flipped.get(tip);
    if (was) { was.forEach(function (a) { tip.removeAttribute(a); }); flipped.delete(tip); }
    var r = b.getBoundingClientRect(), set = [];
    if (r.right > window.innerWidth - 8 && !tip.hasAttribute('data-mg-align')) {
      tip.setAttribute('data-mg-align', 'end');
      set.push('data-mg-align');
    }
    if (r.top < 8 && !tip.hasAttribute('data-mg-side')) {
      tip.setAttribute('data-mg-side', 'bottom');
      set.push('data-mg-side');
    }
    if (set.length) flipped.set(tip, set);
  }
  function tipLeave(tip) {
    requestAnimationFrame(function () {
      if (!tip.matches(':hover') && !tip.contains(doc.activeElement)) tip.removeAttribute('data-mg-dismissed');
    });
  }
  function dismissTips() {
    var any = false;
    $$('.mg-tooltip').forEach(function (tip) {
      if (tip.hasAttribute('data-mg-dismissed')) return;
      if (tip.matches(':hover') || tip.contains(doc.activeElement)) {
        tip.setAttribute('data-mg-dismissed', '');
        any = true;
      }
    });
    return any;
  }

  /* ---------------------------------------------------------------- switch, table, copy */
  /* <button class="mg-switch__track" role="switch" aria-checked> toggles; the checkbox form needs no script */
  function toggleSwitch(b) {
    if (isDisabled(b)) return;
    var on = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(on));
    emit(b, 'magik:toggle', { checked: on });
  }

  /* <table class="mg-table" data-mg-select>: click a row or press ↑ ↓ j k to move aria-current */
  function tableRows(table) {
    var rows = [];
    Array.prototype.forEach.call(table.tBodies, function (tb) {
      Array.prototype.forEach.call(tb.rows, function (r) { rows.push(r); });
    });
    return rows;
  }
  function selectRow(table, tr, focus) {
    var prev = table.querySelector(':scope > tbody > tr[aria-current="true"]');
    tableRows(table).forEach(function (r) {
      if (r === tr) r.setAttribute('aria-current', 'true');
      else r.removeAttribute('aria-current');
    });
    if (focus) {
      var f = tr.querySelector('.mg-table__rowbtn') || tr.querySelector('a[href], button, [tabindex]');
      if (f) f.focus();
      else if (tr.tabIndex >= 0) tr.focus();
    }
    if (prev !== tr) emit(table, 'magik:select', { row: tr, previous: prev });
  }
  function tableKey(e, tr) {
    var dir = e.key === 'ArrowDown' || e.key === 'j' ? 1 : (e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0);
    if (!dir) return false;
    var table = tr.closest('table');
    var rows = tableRows(table).filter(function (r) { return !r.hidden; });
    var i = rows.indexOf(tr);
    var next = rows[clamp(i + dir, 0, rows.length - 1)];
    if (next) selectRow(table, next, true);
    return true;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (ok, fail) {
      var ta = doc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      doc.body.appendChild(ta);
      ta.select();
      var done = false;
      try { done = doc.execCommand('copy'); } catch (e) { done = false; }
      ta.remove();
      if (done) ok(); else fail(new Error('copy'));
    });
  }
  /* data-mg-copy="#id" copies that element's text (or value); any other value is copied as is.
     A text-only button reads data-mg-copied (default "Copied") for 1.6 s; otherwise a toast says so. */
  var copyLabels = new WeakMap();
  function copyFrom(b) {
    var ref = b.getAttribute('data-mg-copy') || '';
    var el = /^[#.\[]/.test(ref) ? resolve(ref) : null;
    var text = el ? (/^(INPUT|TEXTAREA)$/.test(el.tagName) ? el.value : el.textContent) : ref;
    var said = b.getAttribute('data-mg-copied') || 'Copied';
    copyText(text).then(function () {
      if (b.children.length) { toast(said, 'ok'); return; }
      if (!copyLabels.has(b)) copyLabels.set(b, b.textContent);
      b.textContent = said;
      clearTimeout(b._mgCopyTimer);
      b._mgCopyTimer = setTimeout(function () {
        b.textContent = copyLabels.get(b);
        copyLabels.delete(b);
      }, 1600);
    }, function () { toast('Could not copy. Select the text by hand.', 'error'); });
  }

  /* ---------------------------------------------------------------- stepper */
  /* .mg-stepper buttons with data-mg-step="-1" / "1" step the group's number input, then fire input
     and change (bubbling), so framework onChange handlers see it. */
  function step(btn) {
    var box = btn.closest('.mg-stepper');
    var input = box && box.querySelector('input.mg-stepper__value');
    if (!input || input.disabled || input.readOnly) return;
    var by = num(btn, 'data-mg-step', 1), n = Math.round(Math.abs(by)) || 1, before = input.value;
    try {
      if (by < 0) input.stepDown(n); else input.stepUp(n);
    } catch (e) { return; } /* step="any" or a non-number input */
    if (input.value === before) return; /* already at min / max */
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------------------------------------------------------------- actions + hotkeys */
  var ACTIONS = '[data-mg-open], [data-mg-close], [data-mg-set-theme], [data-mg-set-temp], [data-mg-toast], [data-mg-copy]';
  function actions(el, e) {
    if (!el || isDisabled(el)) return;
    var v;
    if ((v = el.getAttribute('data-mg-set-theme'))) theme.set({ theme: v });
    if ((v = el.getAttribute('data-mg-set-temp'))) theme.set({ temp: v });
    if (el.hasAttribute('data-mg-toast')) toast(el.getAttribute('data-mg-toast'), { tone: el.getAttribute('data-mg-toast-tone') });
    if (el.hasAttribute('data-mg-copy')) copyFrom(el);
    if (el.hasAttribute('data-mg-close')) {
      var d = el.closest('dialog');
      if (d) closeDialog(d, el.getAttribute('data-mg-close') || null, true);
    }
    if ((v = el.getAttribute('data-mg-open'))) {
      if (e && el.tagName === 'A') e.preventDefault();
      openDialog(v, el);
    }
  }
  /* data-mg-hotkey="mod+k" (mod = Ctrl or ⌘), "ctrl+j", "shift+?", "n"; several: "mod+k, /".
     On a dialog or on a data-mg-open button it toggles the dialog; on anything else it clicks it.
     Keys without a modifier are ignored while typing; nothing outside an open modal reacts. */
  function hotkeyMatches(spec, e) {
    var k = (e.key || '').toLowerCase();
    return spec.toLowerCase().split(/\s*,\s*/).some(function (one) {
      var parts = one.split('+'), key = parts.pop(), want = {};
      if (key === '' && parts.length) key = '+';
      parts.forEach(function (p) { want[p] = true; });
      if (key === 'space') key = ' ';
      if (key === 'esc') key = 'escape';
      if (!key || k !== key) return false;
      if (want.mod) { if (!(e.ctrlKey || e.metaKey)) return false; }
      else if (e.ctrlKey !== !!want.ctrl || e.metaKey !== !!(want.meta || want.cmd)) return false;
      if (e.altKey !== !!want.alt) return false;
      if (want.shift ? !e.shiftKey : (e.shiftKey && /^[a-z0-9]$/.test(key))) return false;
      return true;
    });
  }
  function hotkey(e) {
    var list = $$('[data-mg-hotkey]');
    if (!list.length) return false;
    var plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && isEditable(e.target)) return false;
    var modal = topModal();
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (isDisabled(el) || !hotkeyMatches(el.getAttribute('data-mg-hotkey'), e)) continue;
      var dlg = el.tagName === 'DIALOG' ? el : (el.hasAttribute('data-mg-open') ? resolve(el.getAttribute('data-mg-open')) : null);
      if (dlg && dlg.tagName === 'DIALOG') {
        if (dlg.open) { closeDialog(dlg, 'cancel', true); return true; }
        if (modal) continue;
        openDialog(dlg, null);
        return true;
      }
      if (modal && !modal.contains(el)) continue;
      if (el.hasAttribute('data-mg-confirm')) {
        if (e.repeat || (armed === el && Date.now() - armAt < 250)) return true;
        if (armed !== el) { confirmArm(el); return true; }
      }
      el.click();
      return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- ASCII */
  /* Only glyphs that Source Code Pro (or Magik Glyphs, for braille and ▪▫) contains. Three tones come from CSS classes bound to tokens
     (.mg-ascii__far / __mid / __near), so a theme change recolours everything with no redraw. */
  var RAMP = ' .:-=+*#%@';
  var BLOCKS = '▁▂▃▄▅▆▇█';
  var EIGHTHS = ' ▁▂▃▄▅▆▇█';
  var SQ = '▪', SQ_OPEN = '▫';
  var INDET = 3;
  /* Spinner presets. Frames are strings of equal length, so a multi-cell spinner does not shift
     the text after it. Every preset stays at or under 12 fps. Sand fill is the default. */
  function eqFrames() {
    var out = [], E = ' ▁▂▃▄▅▆▇█';
    for (var t = 0; t < 12; t++) {
      var f = '';
      for (var k = 0; k < 3; k++) f += E.charAt(Math.max(1, Math.round((Math.sin(2 * Math.PI * t / 12 - k * 0.9) + 1) / 2 * 8)));
      out.push(f);
    }
    return out;
  }
  var SPINNERS = {
    sand: { ms: 84, start: 17, frames: Array.from('⠁⠂⠄⡀⡈⡐⡠⣀⣁⣂⣄⣌⣔⣤⣥⣦⣮⣶⣷⣿⡿⠿⢟⠟⡛⠛⠫⢋⠋⠍⡉⠉⠑⠡⢁') },
    braille: { ms: 84, frames: Array.from('⣾⣽⣻⢿⡿⣟⣯⣷') },
    line: { ms: 130, frames: Array.from('|/-\\') },
    arrows: { ms: 100, frames: Array.from('←↖↑↗→↘↓↙') },
    letters: { ms: 100, frames: Array.from('dqpb') },
    eq: { ms: 110, frames: eqFrames() },
    dots: { ms: 300, frames: ['·  ', '·· ', '···', '   '] }
  };
  var TONES = ['mg-ascii__far', 'mg-ascii__mid', 'mg-ascii__near'];

  function artOf(el) {
    if (el.tagName === 'PRE') return el;
    var p = el.querySelector(':scope > pre.mg-ascii__art');
    if (!p) {
      p = doc.createElement('pre');
      p.className = 'mg-ascii__art';
      p.setAttribute('aria-hidden', 'true');
      el.appendChild(p);
    }
    return p;
  }
  function line(cls, text) { return '<span class="' + cls + '">' + text + '</span>'; }
  /* Markup rendered ahead (by a server, a build step or by hand) is frame 0: a renderer keeps it
     until it animates, or until the container no longer fits its column count. Returns the
     widest line of the pre-rendered text, or 0 when there is none. */
  function preCols(pres) {
    var w = 0;
    pres.forEach(function (p) {
      p.textContent.split('\n').forEach(function (s) { w = Math.max(w, s.length); });
    });
    return w;
  }

  /* Field: density rises toward the frame of data-mg-target (or the centre), ripples run outward.
     Cheap by construction: at most data-mg-cells cells (default 6000; the font grows to 14px first,
     then the field narrows around the target with soft edges), every per-cell constant is computed
     once per layout, ≤10 fps (data-mg-fps, default 8), each cell eases one ramp step per frame,
     unchanged frames are skipped, and a frame is at most one text write per tone <pre>.
     data-mg-speed (default 0.4) scales time; at the default about 3–5% of cells change per frame. */
  function fieldBuild(o) {
    var cols = o.cols, rows = o.rows, box = o.box, n = cols, c0 = 0;
    if (cols * rows > o.cap) {
      n = Math.max(10, Math.floor(o.cap / rows));
      var cx = box ? (box.x0 + box.x1) / 2 : cols / 2;
      c0 = Math.round(clamp(cx - n / 2, 0, cols - n));
    }
    var free = !box;
    if (free) box = { x0: cols / 2, x1: cols / 2, y0: rows / 2, y1: rows / 2 };
    var N = n * rows, asp = o.lh / o.cw, r = rng(o.seed);
    var g = {
      n: n, rows: rows, c0: c0,
      near: new Float32Array(N), dk: new Float32Array(N), ph: new Float32Array(N), gr: new Float32Array(N),
      wv: new Float32Array(N), hole: new Uint8Array(N), cur: new Uint8Array(N),
      sx: new Float32Array(n), sy: new Float32Array(rows)
    };
    var fadeRows = Math.max(4, rows - box.y0);
    var edge = n < cols ? Math.max(4, Math.min(14, n / 6)) : 0;
    for (var y = 0, idx = 0; y < rows; y++) {
      var ry = y + 0.5;
      var dy = (ry < box.y0 ? box.y0 - ry : (ry > box.y1 ? ry - box.y1 : 0)) * asp;
      var vf = !free && ry > box.y0 ? Math.max(0, 1 - (ry - box.y0) / fadeRows) : 1;
      for (var i = 0; i < n; i++, idx++) {
        var x = c0 + i;
        var dx = x < box.x0 ? box.x0 - x : (x > box.x1 ? x - box.x1 : 0);
        var d = Math.sqrt(dx * dx + dy * dy);
        g.gr[idx] = (r() - 0.5) * 0.14;
        if (d <= 2.2) { g.hole[idx] = 1; continue; }
        g.near[idx] = Math.exp(-(d - 2.2) / 15);
        g.dk[idx] = d * 0.52;
        g.ph[idx] = x * 0.06 + y * 0.21;
        g.wv[idx] = vf * (edge ? Math.min(1, (i + 0.5) / edge, (n - i - 0.5) / edge) : 1);
      }
    }
    return g;
  }
  /* advance to time T; ease = move each cell at most one ramp step. Returns the number of changed cells. */
  function fieldStep(g, T, ease) {
    var n = g.n, rows = g.rows, i, y, idx, changed = 0;
    for (i = 0; i < n; i++) g.sx[i] = Math.sin((g.c0 + i) * 0.035 + T * 0.35);
    for (y = 0; y < rows; y++) g.sy[y] = Math.sin(y * 0.4 - T * 0.5);
    var a = T * 1.5, b = T * 0.25;
    for (y = 0, idx = 0; y < rows; y++) {
      var sy = g.sy[y];
      for (i = 0; i < n; i++, idx++) {
        if (g.hole[idx]) continue;
        var nr = g.near[idx];
        var rip = 0.5 + 0.5 * Math.sin(g.dk[idx] - a + 1.4 * Math.sin(g.ph[idx] + b));
        var v = (nr * (0.3 + 0.7 * rip) + (1 - nr) * 0.1 * (1 + g.sx[i] * sy)) * g.wv[idx] + g.gr[idx];
        var k = v <= 0 ? 0 : (v >= 0.999 ? 9 : (v * 10) | 0);
        var c = g.cur[idx];
        if (k !== c) {
          if (ease) k = k > c ? c + 1 : c - 1;
          g.cur[idx] = k;
          changed++;
        }
      }
    }
    return changed;
  }
  /* three strings, one per tone: ramp 1–3 far, 4–6 mid, 7–9 near */
  function fieldText(g) {
    var out = ['', '', ''], idx = 0;
    for (var y = 0; y < g.rows; y++) {
      var s0 = '', s1 = '', s2 = '';
      for (var i = 0; i < g.n; i++, idx++) {
        var k = g.cur[idx], ch = RAMP.charAt(k);
        if (!k) { s0 += ' '; s1 += ' '; s2 += ' '; }
        else if (k <= 3) { s0 += ch; s1 += ' '; s2 += ' '; }
        else if (k <= 6) { s0 += ' '; s1 += ch; s2 += ' '; }
        else { s0 += ' '; s1 += ' '; s2 += ch; }
      }
      out[0] += s0.replace(/ +$/, '') + '\n';
      out[1] += s1.replace(/ +$/, '') + '\n';
      out[2] += s2.replace(/ +$/, '') + '\n';
    }
    return out;
  }
  function initField(host) {
    if (!host.hasAttribute('aria-hidden')) host.setAttribute('aria-hidden', 'true');
    var L = TONES.map(function (tone) {
      var p = host.querySelector(':scope > pre.' + tone);
      if (!p) {
        p = doc.createElement('pre');
        p.className = 'mg-ascii__art ' + tone;
        host.appendChild(p);
      }
      return p;
    });
    var cap = Math.max(500, num(host, 'data-mg-cells', 6000));
    var fps = clamp(num(host, 'data-mg-fps', 8), 1, 10);
    var speed = clamp(num(host, 'data-mg-speed', 0.4), 0.05, 4);
    var seed = num(host, 'data-mg-seed', 412);
    var target = resolve(host.getAttribute('data-mg-target'));
    var g = null, T = 0, prev = ['', '', ''];
    var keep = preCols(L) > 0, keepGeo = ''; /* pre-rendered frame 0 stays until the first tick */

    function write() {
      var out = fieldText(g);
      for (var j = 0; j < 3; j++) {
        if (out[j] !== prev[j]) { L[j].textContent = out[j]; prev[j] = out[j]; }
      }
    }
    function layout() {
      var W = host.clientWidth, H = host.clientHeight;
      if (!W || !H) return null;
      L.forEach(function (p) { p.style.fontSize = ''; p.style.lineHeight = ''; p.style.left = ''; p.style.right = ''; });
      var m = metrics(L[0]);
      var cols = Math.ceil(W / m.cw), rows = Math.floor(H / m.lh);
      if (cols * rows > cap) {
        var fs = parseFloat(getComputedStyle(L[0]).fontSize) || 12;
        var k = Math.min(Math.max(1, 14 / fs), Math.sqrt(cols * rows / cap));
        if (k > 1.01) {
          L.forEach(function (p) {
            p.style.fontSize = (fs * k).toFixed(2) + 'px';
            p.style.lineHeight = (m.lh * k).toFixed(2) + 'px';
          });
          m = metrics(L[0]);
          cols = Math.ceil(W / m.cw);
          rows = Math.floor(H / m.lh);
        }
      }
      rows = clamp(rows, 1, 72);
      var box = null;
      if (target && target.getClientRects().length) {
        var hr = host.getBoundingClientRect(), wr = target.getBoundingClientRect();
        box = {
          x0: (wr.left - hr.left) / m.cw, x1: (wr.right - hr.left) / m.cw - 1,
          y0: (wr.top - hr.top) / m.lh, y1: (wr.bottom - hr.top) / m.lh
        };
      }
      var geo = fieldBuild({ cols: cols, rows: rows, cw: m.cw, lh: m.lh, box: box, cap: cap, seed: seed });
      if (geo.n < cols) {
        L.forEach(function (p) { p.style.left = (geo.c0 * m.cw).toFixed(2) + 'px'; p.style.right = 'auto'; });
      }
      prev = ['', '', ''];
      return geo;
    }
    function redraw() {
      g = layout();
      if (!g) return;
      fieldStep(g, T, false);
      if (keep) {
        var geo = g.n + 'x' + g.rows + '@' + g.c0;
        if (!keepGeo) keepGeo = geo;
        if (geo === keepGeo) { prev = L.map(function (p) { return p.textContent; }); return; }
        keep = false;
      }
      write();
    }
    redraw();
    onSize(host, redraw);
    if (target) onSize(target, redraw);
    Live.add(host, 1000 / fps, function (t, dt) {
      if (!g) return;
      T += dt / 1000 * speed;
      var moved = fieldStep(g, T, true);
      if (keep) { keep = false; write(); }
      else if (moved) write();
    });
  }

  /* Plate: the quiet "nothing here" figure: settling dust, a ▁ baseline, · ticks. Static. */
  function initPlate(el) {
    var pre = artOf(el);
    var cols = preCols([pre]); /* pre-rendered at this width: kept */
    function draw() {
      if (!pre.clientWidth) return;
      var c = Math.max(12, Math.floor(pre.clientWidth / metrics(pre).cw));
      if (c === cols) return;
      cols = c;
      var rows = Math.max(3, Math.round(num(el, 'data-mg-rows', 6)));
      var r = rng(num(el, 'data-mg-seed', 405)), out = [];
      for (var y = 0; y < rows; y++) {
        var s = '', x;
        if (y === rows - 2) s = rep('▁', cols);
        else if (y === rows - 1) for (x = 0; x < cols; x++) s += x % 6 === 0 ? '·' : ' ';
        else {
          var p = 0.02 + 0.15 * y / Math.max(1, rows - 3);
          for (x = 0; x < cols; x++) s += r() < p ? (r() < 0.25 ? ':' : '.') : ' ';
        }
        out.push(line(y === rows - 2 ? 'mg-ascii__mid' : 'mg-ascii__far', s));
      }
      pre.innerHTML = out.join('\n');
    }
    draw();
    onSize(pre, draw);
  }

  /* Trace: a noisy ridge (a footer signature, an uptime echo). data-mg-peak (0–1), data-mg-rows.
     Static unless data-mg-live, then the ridge drifts slowly at 6 fps. */
  function initTrace(el) {
    var pre = artOf(el), live = el.hasAttribute('data-mg-live');
    var cols = 0, T = 0, last = '';
    var keepCols = preCols([pre]); /* pre-rendered frame 0, kept while the width matches */
    function draw() {
      if (!cols) return;
      var rows = Math.max(1, Math.round(num(el, 'data-mg-rows', 2)));
      var peak = num(el, 'data-mg-peak', 0.62) + (live ? 0.06 * Math.sin(T * 0.45) : 0);
      var r = rng(num(el, 'data-mg-seed', 2026)), out = [];
      for (var y = 0; y < rows; y++) {
        var amp = rows === 1 ? 0.95 : 0.55 + 0.4 * y / (rows - 1), s = '';
        for (var x = 0; x < cols; x++) {
          var u = (x - cols * peak) / (cols * 0.16);
          var v = Math.exp(-u * u) * amp + (r() - 0.5) * 0.18;
          s += RAMP.charAt(Math.floor(clamp(v, 0, 0.999) * RAMP.length));
        }
        out.push(line(y === rows - 1 ? 'mg-ascii__mid' : 'mg-ascii__far', s));
      }
      var markup = out.join('\n');
      if (markup !== last) { pre.innerHTML = markup; last = markup; }
    }
    function layout() {
      if (!pre.clientWidth) return;
      cols = Math.max(16, Math.floor(pre.clientWidth / metrics(pre).cw));
      if (keepCols && cols === keepCols) return;
      keepCols = 0;
      draw();
    }
    layout();
    onSize(pre, layout);
    if (live) Live.add(el, 1000 / 6, function (t, dt) { T += dt / 1000; keepCols = 0; draw(); });
  }

  function initAscii(el) {
    var kind = el.getAttribute('data-mg-ascii');
    if (kind === 'field') initField(el);
    else if (kind === 'plate') initPlate(el);
    else if (kind === 'trace') initTrace(el);
  }

  /* Magik.ascii.animate(el, frame, { fps }): runs a piece of your own on the same clock as the
     ready-made ones. The layers are the element's <pre> children (one per tone), or the element
     itself if it is a <pre>. frame(t) gets the running time in seconds (0 is the first frame) and
     returns one string per layer (an array; a string for a single layer; null in a slot or for the
     whole frame keeps what is there). The markup is frame 0: nothing is written until the first
     tick, so a frame written at build time with the same function is what visitors without
     JavaScript, or with reduced motion, keep. Only when every layer is empty is frame(0) drawn at
     once. Ticks (fps 1–12, default 8) stop off-screen, in a hidden tab, under reduced motion and
     inside [data-mg-paused]; t then resumes where it stopped. A layer is written only when its
     text changed. Returns { stop(), stats() }: stats() is { frames, cells, last, mean, max }, the
     share of cells changed per frame (aim for a mean under 0.05). */
  function diffCells(a, b, seen) {
    var la = a.split('\n'), lb = b.split('\n');
    for (var y = 0, ny = Math.max(la.length, lb.length); y < ny; y++) {
      var sa = la[y] || '', sb = lb[y] || '';
      if (sa === sb) continue;
      for (var x = 0, nx = Math.max(sa.length, sb.length); x < nx; x++) {
        if ((sa.charAt(x) || ' ') !== (sb.charAt(x) || ' ')) seen[y + ':' + x] = 1;
      }
    }
  }
  function gridCells(texts) {
    var rows = 0, cols = 0;
    texts.forEach(function (s) {
      var l = s.split('\n');
      rows = Math.max(rows, l.length);
      l.forEach(function (r) { cols = Math.max(cols, r.length); });
    });
    return rows * cols;
  }
  function animateAscii(ref, frame, opts) {
    var el = resolve(ref);
    if (!el || typeof frame !== 'function') return null;
    opts = opts || {};
    var layers = el.tagName === 'PRE' ? [el] : $$(':scope > pre', el);
    if (!layers.length) return null;
    var fps = clamp(+opts.fps || 8, 1, 12);
    var prev = layers.map(function (p) { return p.textContent; });
    var T = 0, st = { frames: 0, cells: gridCells(prev), last: 0, sum: 0, max: 0 };
    function put(out, count) {
      if (out == null) return;
      if (typeof out === 'string') out = [out];
      var seen = {}, n = 0, k;
      for (var i = 0; i < layers.length && i < out.length; i++) {
        var s = out[i];
        if (s == null || s === prev[i]) continue;
        if (count) diffCells(prev[i], s, seen);
        layers[i].textContent = s;
        prev[i] = s;
      }
      if (!count) { st.cells = gridCells(prev); return; }
      for (k in seen) n++;
      st.cells = st.cells || gridCells(prev);
      st.last = st.cells ? n / st.cells : 0;
      st.frames++;
      st.sum += st.last;
      st.max = Math.max(st.max, st.last);
    }
    if (prev.every(function (s) { return !s; })) safe('ascii', function () { put(frame(0), false); });
    var it = Live.add(el, 1000 / fps, function (t, dt) {
      if (el.closest('[data-mg-paused]')) return;
      T += dt / 1000;
      put(frame(T), true);
    });
    return {
      stop: function () { Live.remove(it); },
      stats: function () {
        return { frames: st.frames, cells: st.cells, last: st.last, mean: st.frames ? st.sum / st.frames : 0, max: st.max };
      }
    };
  }

  /* ---------------------------------------------------------------- character bars, sparks, charts */
  /* Square cells: ▪ done in the bar colour, ▫ planned in the bar colour, ▫ empty in the line tone.
     data-mg-bar="64" (one value), "4,78,18" (segments, coloured by data-mg-colors="cyan,ink,violet"),
     or "indeterminate"; data-mg-plan="10" adds planned cells after the value. Whole cells only:
     a value above 0 shows at least one cell, and a value under 100 never fills the last one. */
  var BAR_COLORS = { red: 1, orange: 1, yellow: 1, green: 1, cyan: 1, blue: 1, violet: 1, ink: 1, mute: 1 };
  function barCells(v, n) {
    var c = Math.round(clamp(v, 0, 100) / 100 * n);
    if (v > 0 && c === 0) c = 1;
    if (v < 100 && c === n) c = n - 1;
    return c;
  }
  var barState = new WeakMap();
  function drawBar(el) {
    var st = barState.get(el);
    if (!st) { st = { frame: -1, markup: '', live: null }; barState.set(el, st); }
    var v = (el.getAttribute('data-mg-bar') || '').trim();
    var n = Math.max(1, Math.round(num(el, 'data-mg-cells', 24))), markup;
    if (v === 'indeterminate') {
      var W = INDET;
      if (st.frame < 0) st.frame = Math.floor((n - W) / 2) + W - 1;
      var pos = st.frame % (n + W) - (W - 1);
      var s = Math.max(0, pos), end = Math.min(n, pos + W);
      markup = line('mg-bar__empty', rep(SQ_OPEN, s)) + line('mg-bar__fill', rep(SQ, end - s)) +
        line('mg-bar__empty', rep(SQ_OPEN, n - end));
      if (!st.live) {
        st.live = Live.add(el, 100, function () {
          if (el.getAttribute('data-mg-bar') !== 'indeterminate') return;
          st.frame++;
          drawBar(el);
        });
      }
    } else {
      var parts = v.split(',').map(parseFloat).map(function (x) { return isFinite(x) ? Math.max(0, x) : 0; });
      var colors = (el.getAttribute('data-mg-colors') || '').split(',').map(function (c) { return c.trim(); });
      var total = parts.reduce(function (a, b) { return a + b; }, 0), used = 0, acc = 0;
      markup = '';
      if (parts.length > 1) {
        /* segments: cumulative rounding, so the cells add up to the rounded total */
        var all = barCells(total, n);
        parts.forEach(function (x, i) {
          acc += x;
          var to = i === parts.length - 1 ? all : Math.min(all, Math.round(clamp(acc, 0, 100) / 100 * n));
          if (x > 0 && to <= used && used < all) to = used + 1;
          var k = Math.max(0, to - used), c = BAR_COLORS[colors[i]] ? ' mg-bar__fill--' + colors[i] : '';
          if (k) markup += line('mg-bar__fill' + c, rep(SQ, k));
          used += k;
        });
      } else {
        used = barCells(total, n);
        markup = line('mg-bar__fill', rep(SQ, used));
      }
      var plan = Math.min(n - used, Math.round(clamp(num(el, 'data-mg-plan', 0), 0, 100) / 100 * n));
      if (plan > 0) markup += line('mg-bar__plan', rep(SQ_OPEN, plan));
      markup += line('mg-bar__empty', rep(SQ_OPEN, n - used - Math.max(0, plan)));
    }
    if (markup !== st.markup) { el.innerHTML = markup; st.markup = markup; }
  }
  /* ▁▂▃▄▅▆▇ from data-mg-spark="3,4,6,5"; data-mg-min / data-mg-max fix the scale */
  function drawSpark(el) {
    var v = (el.getAttribute('data-mg-spark') || '').split(',').map(Number).filter(isFinite);
    if (!v.length) return;
    var mn = num(el, 'data-mg-min', Math.min.apply(null, v)), mx = num(el, 'data-mg-max', Math.max.apply(null, v));
    el.textContent = v.map(function (x) {
      return BLOCKS.charAt(Math.round(clamp((x - mn) / ((mx - mn) || 1), 0, 1) * 6));
    }).join('');
  }
  /* block chart in a <pre>: one column per value, eighth blocks, a dotted top where a column is empty */
  function drawBlockchart(pre) {
    var v = (pre.getAttribute('data-mg-blockchart') || '').split(',').map(Number).filter(isFinite);
    if (!v.length || !pre.clientWidth) return;
    var max = num(pre, 'data-mg-max', Math.max.apply(null, v)) || 1;
    var R = Math.max(1, Math.round(num(pre, 'data-mg-rows', 5)));
    var chars = Math.max(v.length * 2, Math.floor(pre.clientWidth / metrics(pre).cw));
    var barW = Math.max(2, Math.floor(chars / v.length)) - 1, out = [];
    for (var r = 0; r < R; r++) {
      var s = '';
      v.forEach(function (x) {
        var cell = clamp(Math.round(x / max * R * 8) - (R - 1 - r) * 8, 0, 8);
        s += (cell > 0 ? rep(EIGHTHS.charAt(cell), barW) : line('mg-ascii__far', rep(r === 0 ? '·' : ' ', barW))) + ' ';
      });
      out.push(s);
    }
    pre.innerHTML = out.join('\n');
  }

  /* ---------------------------------------------------------------- spinner, registration marks */
  /* .mg-spinner plays a preset, data-mg-spinner="sand" (default) | braille | line | arrows | letters |
     eq | dots, or its own data-mg-frames (one character per frame); data-mg-interval overrides the
     preset's speed (ms per frame; below 84, the ≤ 12 fps floor, it is raised to 84). Magik.spinner.define(name, { frames, ms })
     adds a preset whose frames may be several characters wide. The text in the markup is the first
     frame (a frame of the preset, or anything else: it is then shown until the first tick); an empty
     spinner starts on the preset's fullest frame (⣶ for sand), so it is a mark under reduced motion.
     It edits its own text node, so a framework that rendered the first frame keeps its node.
     Stops inside [data-mg-paused] and when the element loses the class. */
  function initSpinner(el) {
    var preset = SPINNERS[el.getAttribute('data-mg-spinner') || 'sand'] || SPINNERS.sand;
    var own = el.getAttribute('data-mg-frames');
    var frames = own ? Array.from(own) : preset.frames;
    var cells = Array.from(frames[0]).length;
    if (cells > 1) el.style.width = (cells + 0.2) + 'ch';
    if (!el.firstChild) el.appendChild(doc.createTextNode(frames[own ? 0 : preset.start || 0]));
    var i = frames.indexOf(el.textContent);
    if (i < 0) i = Math.max(0, frames.indexOf(el.textContent.trim()));
    Live.add(el, Math.max(84, num(el, 'data-mg-interval', own ? 120 : preset.ms)), function () {
      if (!el.classList.contains('mg-spinner') || el.closest('[data-mg-paused]')) return;
      i = (i + 1) % frames.length;
      var t = el.firstChild;
      if (t && t.nodeType === 3 && !t.nextSibling) t.data = frames[i];
      else el.textContent = frames[i];
    });
  }
  function defineSpinner(name, o) {
    var frames = (o && o.frames || []).map(String);
    if (!name || !frames.length) return;
    SPINNERS[name] = { ms: Math.max(84, +(o.ms || 120)), frames: frames };
  }
  function initReg(el) {
    if (el.querySelector(':scope > .mg-reg__marks')) return;
    var s = doc.createElement('span');
    s.className = 'mg-reg__marks';
    s.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 4; i++) {
      var m = doc.createElement('span');
      m.className = 'mg-reg__mark';
      m.textContent = '+';
      s.appendChild(m);
    }
    el.appendChild(s);
  }

  /* ---------------------------------------------------------------- confirm once */
  /* [data-mg-confirm] (a button or link) acts on its second click. The first click is stopped in
     the capture phase, so it reaches no handler of yours or ours (no submit, no data-mg-close), and
     arms the button: data-mg-armed, and the attribute's value ("Click again to delete the
     message") is announced in a polite status region (inside the open modal dialog, which keeps the
     rest of the page inert). A second, separate click goes through untouched: it is the ordinary
     click your onClick or listener gets. Never counted: the second and third click of a double or
     triple click (event.detail > 1, someone selecting text), a click within 250ms of arming, an
     Enter held down (keyboard auto-repeat). It disarms after 4s, when the mouse leaves it (a pen or
     finger leaves on every lift), when focus leaves it, on a press anywhere else and on Escape (which
     then does nothing else). A data-mg-hotkey on it arms it too; pressed again, it acts. A click from
     code (el.click(), a test's synthetic event) is not stopped: code means it.
     Only data-mg-armed is written, never the text, class or children: safe under React. */
  var armed = null, armTimer = 0, armAt = 0;
  function confirmLive(btn, create) {
    var host = btn.closest('dialog[open]') || doc.body;
    var live = host && host.querySelector(':scope > .mg-sr[data-mg-confirm-live]');
    if (!live && create && host) {
      live = doc.createElement('span');
      live.className = 'mg-sr';
      live.setAttribute('role', 'status');
      live.setAttribute('data-mg-confirm-live', '');
      host.appendChild(live);
    }
    return live;
  }
  function confirmArm(btn) {
    confirmDisarm();
    armed = btn;
    armAt = Date.now();
    btn.setAttribute('data-mg-armed', '');
    armTimer = setTimeout(confirmDisarm, 4000);
    var live = confirmLive(btn, true), msg = btn.getAttribute('data-mg-confirm') || 'Press again to confirm';
    if (!live) return;
    live.textContent = '';
    /* a region that was just added, or text that did not change, is not read: set it a moment later */
    setTimeout(function () { if (armed === btn) live.textContent = msg; }, 50);
  }
  function confirmDisarm() {
    clearTimeout(armTimer);
    var btn = armed;
    if (!btn) return;
    armed = null;
    btn.removeAttribute('data-mg-armed');
    var live = confirmLive(btn, false);
    if (live) live.textContent = '';
  }
  doc.addEventListener('click', function (e) {
    var t = e.target && e.target.nodeType === 1 ? e.target : null;
    var btn = t && t.closest('[data-mg-confirm]');
    if (!btn || isDisabled(btn)) return;
    if (!e.isTrusted) { if (armed === btn) confirmDisarm(); return; }
    if (armed === btn && e.detail <= 1 && Date.now() - armAt >= 250) { confirmDisarm(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (armed !== btn && e.detail <= 1) safe('confirm', function () { confirmArm(btn); });
  }, true);
  doc.addEventListener('keydown', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-mg-confirm]') : null;
    if (!btn) return;
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
    else if (e.key === 'Escape' && armed === btn) { e.preventDefault(); e.stopImmediatePropagation(); confirmDisarm(); }
  }, true);
  doc.addEventListener('pointerout', function (e) {
    if (armed && e.pointerType === 'mouse' && armed.contains(e.target) && !armed.contains(e.relatedTarget)) confirmDisarm();
  }, true);
  doc.addEventListener('focusout', function (e) {
    if (armed && armed.contains(e.target) && !armed.contains(e.relatedTarget)) confirmDisarm();
  }, true);

  /* ---------------------------------------------------------------- delegated listeners */
  var downTarget = null;
  doc.addEventListener('pointerdown', function (e) {
    downTarget = e.target;
    if (armed && !armed.contains(e.target)) confirmDisarm();
    safe('menus', function () { closeMenus(null, e.target); });
  }, true);

  doc.addEventListener('click', function (e) {
    var t = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!t) return;
    safe('click', function () {
      /* backdrop: the press and the release both on the dialog box itself, outside its rectangle */
      if (isOverlay(t) && t.open) {
        if (t.getAttribute('data-mg-backdrop') !== 'static' && downTarget === t) {
          var r = t.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(t, 'cancel', true);
        }
        return;
      }
      var opt = t.closest('.mg-palette__option');
      if (opt) {
        var p = opt.closest('.mg-palette');
        if (p && p.open) { e.preventDefault(); palRun(p, opt); return; }
        if (p) palSetActive(p, opt);
      }
      actions(t.closest(ACTIONS), e);
      var tab = t.closest('[role="tab"]');
      if (tab && tab.closest('.mg-tabs')) selectTab(tab, false);
      var sw = t.closest('button.mg-switch__track[role="switch"]');
      if (sw) toggleSwitch(sw);
      var nt = t.closest('.mg-nav__toggle');
      if (nt) nt.setAttribute('aria-expanded', String(nt.getAttribute('aria-expanded') !== 'true'));
      var mb = t.closest('.mg-menu > [aria-controls]');
      if (mb && !isDisabled(mb)) {
        var m = mb.parentNode;
        menuSet(m, !menuIsOpen(m), null);
      }
      var item = t.closest('.mg-menu__item');
      if (item && !isDisabled(item)) {
        var mm = item.closest('.mg-menu'), keep = item.closest('[data-mg-keep-open]');
        if (keep && mm && keep !== mm && !mm.contains(keep)) keep = null;
        if (mm && !keep && !mm.classList.contains('mg-menu--static') && menuIsOpen(mm)) menuSet(mm, false, 'button');
      }
      var tr = t.closest('table[data-mg-select] > tbody > tr');
      if (tr && !tr.hidden) selectRow(tr.closest('table'), tr, false);
      var st = t.closest('[data-mg-step]');
      if (st && !isDisabled(st)) step(st);
    });
  });

  var busyEscape = null; /* an Escape we cancelled for a busy dialog still reaches menus and tips */
  doc.addEventListener('keydown', function (e) {
    if (e.defaultPrevented && e !== busyEscape) return;
    var t = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!t) return;
    var handled = safe('keys', function () {
      if (t.classList.contains('mg-palette__input') && palKey(e, t)) return true;
      if (e.key === 'Escape' && dismissTips()) return true;
      if (t.closest('.mg-menu') && menuKey(e)) return true;
      var mods = e.ctrlKey || e.metaKey || e.altKey;
      var tab = !mods ? t.closest('[role="tab"]') : null;
      if (tab && tab.closest('.mg-tabs') && tabKey(e, tab)) return true;
      var tr = !mods && !isEditable(t) ? t.closest('table[data-mg-select] > tbody > tr') : null;
      if (tr && tableKey(e, tr)) return true;
      return hotkey(e);
    });
    if (handled) e.preventDefault();
  });

  doc.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('mg-palette__input')) {
      var p = t.closest('.mg-palette');
      if (p) safe('palette', function () { palFilter(p); });
    }
  });

  doc.addEventListener('mousemove', function (e) {
    var o = e.target && e.target.closest ? e.target.closest('.mg-palette__option') : null;
    if (!o || o.getAttribute('aria-selected') === 'true' || o.hidden || isDisabled(o)) return;
    var p = o.closest('.mg-palette');
    if (p && p.open) palSetActive(p, o);
  });

  function tipFrom(e) {
    var tip = e.target && e.target.closest ? e.target.closest('.mg-tooltip') : null;
    return tip && !tip.contains(e.relatedTarget) ? tip : null;
  }
  doc.addEventListener('mouseover', function (e) { var tip = tipFrom(e); if (tip) safe('tooltip', function () { tipEnter(tip); }); });
  doc.addEventListener('focusin', function (e) { var tip = tipFrom(e); if (tip) safe('tooltip', function () { tipEnter(tip); }); });
  doc.addEventListener('mouseout', function (e) { var tip = tipFrom(e); if (tip) tipLeave(tip); });
  doc.addEventListener('focusout', function (e) { var tip = tipFrom(e); if (tip) tipLeave(tip); });

  /* Escape on a modal: animate the close instead of the instant native one. On a busy modal the
     Escape keydown itself is cancelled too: browsers close a dialog anyway on a second Escape
     whose cancel event was prevented without user activation in between. */
  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    var m = topModal();
    if (m && isOverlay(m) && isBusy(m)) { e.preventDefault(); busyEscape = e; }
  }, true);
  doc.addEventListener('cancel', function (e) {
    var d = e.target;
    if (!isOverlay(d)) return;
    e.preventDefault();
    closeDialog(d, 'cancel', true);
  }, true);
  /* closed natively while fading (or by dialog.close() elsewhere): drop the fade state */
  doc.addEventListener('close', function (e) {
    var c = closing.get(e.target);
    if (c) c.cancel();
  }, true);
  /* <form method="dialog"> inside a Magik dialog: keep the submitter's value as returnValue, fade out */
  doc.addEventListener('submit', function (e) {
    var form = e.target, s = e.submitter;
    var method = (s && s.getAttribute('formmethod')) || form.getAttribute('method') || '';
    if (method.toLowerCase() !== 'dialog') return;
    var d = form.closest('dialog');
    if (!isOverlay(d)) return;
    e.preventDefault();
    closeDialog(d, s && s.hasAttribute('value') ? s.value : null, true);
  }, true);

  /* one menu open at a time (details menus), kept inside the window */
  doc.addEventListener('toggle', function (e) {
    var m = e.target;
    if (!m || m.tagName !== 'DETAILS' || !m.classList.contains('mg-menu')) return;
    if (m.open) {
      closeMenus(m, null);
      safe('place', function () { menuPlace(m); menuWatch(m); });
    } else {
      menuUnwatch(m);
      menuUnplace(menuList(m));
    }
  }, true);
  /* focus leaving an open menu (Tab past its last control, a click elsewhere that focuses) closes it */
  doc.addEventListener('focusin', function (e) {
    var t = e.target;
    if (!t || t.nodeType !== 1 || t === doc.body || t === html) return;
    safe('menus', function () { closeMenus(null, t); });
  });

  /* theme attributes on <html>, and data-driven ASCII whose data changes after render */
  new MutationObserver(function (recs) {
    var themeChanged = false;
    recs.forEach(function (r) {
      var el = r.target, a = r.attributeName;
      if (el === html && (a === 'data-theme' || a === 'data-mg-temp')) { themeChanged = true; return; }
      if ((a === 'data-mg-bar' || a === 'data-mg-plan' || a === 'data-mg-colors') && seen.bar && seen.bar.has(el)) safe('bar', function () { drawBar(el); });
      else if (a === 'data-mg-spark' && seen.spark && seen.spark.has(el)) safe('spark', function () { drawSpark(el); });
      else if ((a === 'data-mg-blockchart' || a === 'data-mg-max') && seen.chart && seen.chart.has(el)) safe('chart', function () { drawBlockchart(el); });
    });
    if (themeChanged) {
      syncThemeButtons();
      safe('theme-color', syncThemeColor);
      emit(doc, 'magik:theme', theme.get());
    }
  }).observe(html, {
    subtree: true, attributes: true,
    attributeFilter: ['data-theme', 'data-mg-temp', 'data-mg-bar', 'data-mg-plan', 'data-mg-colors', 'data-mg-spark', 'data-mg-blockchart', 'data-mg-max']
  });

  /* ---------------------------------------------------------------- palette */
  /* The seven extended colours. Magik.palette.nearest('#e5604f') returns the closest name, for
     mapping colours stored by an older UI (tags, labels, calendars) onto the palette. Each name is
     matched by its fill and its dark and light text colours (css/tokens.css), in OKLab with
     lightness weighted down, so a dark red and a pale red both land on "red". Greys go to the
     nearest hue too, unless you ask: nearest(hex, { neutral: true }) returns 'neutral' for a
     colour whose OKLab chroma is below 0.04, about half that of the least saturated palette colour
     (or below a number you pass: { neutral: 0.06 }). Anything that is not a hex colour returns null.
     The grey to store for a neutral choice is --mg-c-neutral-fill (#8a8f98, chroma 0.015): it comes
     back as 'neutral' with the default limit. */
  var PALETTE = {
    red: ['#e06479', '#f17488', '#a62f49'],
    orange: ['#e5974c', '#8d5000'],
    yellow: ['#e0b85c', '#7b5c00'],
    green: ['#8db456', '#486900'],
    cyan: ['#6cc7d7', '#006b79'],
    blue: ['#599fd8', '#5fa5df', '#166297'],
    violet: ['#d387c2', '#d487c2', '#8c457d']
  };
  var PALETTE_NAMES = Object.freeze(Object.keys(PALETTE));
  function hexToLab(hex) {
    var h = String(hex == null ? '' : hex).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3,4}$/i.test(h)) h = h.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.substr(i, 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    var l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
    var m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
    var s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    ];
  }
  var paletteLab = null;
  var NEUTRAL_CHROMA = 0.04; /* the least saturated palette colour (dark cyan) sits at 0.084 */
  function nearest(hex, opts) {
    var p = hexToLab(hex);
    if (!p) return null;
    var n = opts && opts.neutral;
    if (n) {
      var limit = typeof n === 'number' && n > 0 ? n : NEUTRAL_CHROMA;
      if (Math.sqrt(p[1] * p[1] + p[2] * p[2]) < limit) return 'neutral';
    }
    if (!paletteLab) {
      paletteLab = PALETTE_NAMES.map(function (n) { return { name: n, labs: PALETTE[n].map(hexToLab) }; });
    }
    var best = null, bd = Infinity;
    paletteLab.forEach(function (e) {
      e.labs.forEach(function (q) {
        var dl = (p[0] - q[0]) * 0.35, da = p[1] - q[1], db = p[2] - q[2];
        var d = dl * dl + da * da + db * db;
        if (d < bd) { bd = d; best = e.name; }
      });
    });
    return best;
  }

  /* ---------------------------------------------------------------- init */
  function init(root) {
    root = typeof root === 'string' ? resolve(root) : (root || doc);
    if (!root) return api;
    prune();
    each(root, '.mg-tabs', 'indicator', function (el) { initIndicator(el, 'tabs'); });
    each(root, '.mg-seg', 'indicator', function (el) { initIndicator(el, 'seg'); });
    each(root, '.mg-sidebar__nav', 'indicator', function (el) { initIndicator(el, 'side'); });
    each(root, '.mg-tabs[role="tablist"]', 'tablist', initTablist);
    each(root, '.mg-nav__toggle', 'navtoggle', function (b) {
      if (!b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false');
    });
    each(root, '.mg-palette', 'palette', palFilter);
    each(root, '[data-mg-reg]', 'reg', initReg);
    each(root, '[data-mg-spark]', 'spark', drawSpark);
    each(root, '[data-mg-bar]', 'bar', drawBar);
    each(root, '[data-mg-blockchart]', 'chart', function (pre) {
      drawBlockchart(pre);
      onSize(pre, function () { drawBlockchart(pre); });
    });
    each(root, '.mg-spinner', 'spinner', initSpinner);
    each(root, '[data-mg-ascii]', 'ascii', initAscii);
    syncThemeButtons();
    if (root === doc) safe('theme-color', syncThemeColor);
    return api;
  }

  /* Re-measure after a framework changed state without an event or attribute the script can see
     (for example a controlled radio's checked property, or a group that was re-mounted). Runs init
     first, so new groups inside root are set up too. Omit root to refresh the whole document. */
  function refresh(root) {
    root = typeof root === 'string' ? resolve(root) : (root || doc);
    if (!root) return api;
    init(root);
    indicators.forEach(function (rec) {
      if (!rec.box.isConnected) { indicators.delete(rec); return; }
      if (root === doc || root.contains(rec.box) || rec.box.contains(root)) safe('refresh', function () { rec.sync(false); });
    });
    return api;
  }

  var api = {
    version: '0.4.0',
    init: init,
    refresh: refresh,
    toast: toast,
    theme: theme,
    dialog: {
      open: function (ref, opener) { return openDialog(ref, opener); },
      close: function (ref, value) { closeDialog(ref, value, false); }
    },
    palette: { names: PALETTE_NAMES, nearest: nearest },
    ascii: { animate: animateAscii },
    spinner: {
      define: defineSpinner,
      names: function () { return Object.keys(SPINNERS); },
      frames: function (name) { var p = SPINNERS[name]; return p ? p.frames.slice() : null; }
    },
    menu: {
      /* place an open menu's list again (inside the window and any clipping ancestor) */
      place: function (ref) {
        var el = resolve(ref), m = el && menuOf(el);
        if (!m) return null;
        safe('place', function () { menuPlace(m, watched.has(m)); });
        return menuList(m);
      }
    },
    reducedMotion: reduced
  };
  window.Magik = api;

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { init(doc); }, { once: true });
  else init(doc);
})();
