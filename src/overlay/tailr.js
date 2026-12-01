/* Tailr — markup overlay
 * World: Island. One small dark object at the corner of someone else's app,
 * which changes shape to match its state. See DESIGN.md.
 *
 * THESIS: mark the running app, hand the agent one batch. The tool is a guest:
 *   it never dims, insets, pads, resizes or restyles the page under it.
 * OWN-WORLD: near-black opaque pills, paper-cream for the one committed action,
 *   halo-paired outlines on the page, small corner reference badges. No glass,
 *   no leaders, no callout balloons, no second bar.
 * STORY: hold Alt, mark what's wrong, press Send once, reload into the result.
 * FIRST VIEWPORT: the host app untouched; one capsule at bottom-right.
 * FORM: user-pinned (Wispr Flow reference) — beats the roll. Motion is the
 *   identity: shape morphs 320-420ms, content cross-fades a beat behind.
 */
(function () {
  'use strict';
  if (window.__tailr) return;

  var ORIGIN_KEY = 'tailr:' + location.origin;
  var LEARN_KEY = 'tailr:learned:' + location.origin;
  var STORE_V = 4;            // bumped when a stored verdict stops being trustworthy
  var SETTLE_MS = 1500;       // grace for a route to render before it is judged
  var enteredAt = Date.now(); // when the current route came on screen
  var EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MAC = /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  var SHIFT = MAC ? '⇧' : 'Shift';
  /* The key held to arm marking. Alt is the default because it is the modifier
     no browser spends on ordinary clicking, but an app or an OS can want it
     back — so the reviewer can move it, and every hint on screen names
     whichever one is theirs rather than a hardcoded ⌥. */
  var MODS = {
    alt:  { prop: 'altKey',  key: 'Alt',     label: MAC ? '⌥' : 'Alt' },
    ctrl: { prop: 'ctrlKey', key: 'Control', label: MAC ? '⌃' : 'Ctrl' },
    meta: { prop: 'metaKey', key: 'Meta',    label: MAC ? '⌘' : 'Win' }
  };
  function mod() { return MODS[S.cfg.modifier] || MODS.alt; }
  function modLabel() { return mod().label; }
  function modDown(e) { return !!e[mod().prop]; }
  function isModKey(e) { return e.key === mod().key; }

  /* ── state ─────────────────────────────────────────────── */
  var S = {
    marks: [],
    sets: [],           // variations the agent built, waiting to be chosen between
    slides: [],         // numerical parameters the agent built, waiting to be kept
    seq: 1,
    sessionId: null,    // the Tailr process this store belongs to; null until bound
    armed: false,
    latched: false,
    hover: null,        // element under cursor while armed
    agent: null,        // null | {phase:'working'|'done'|'failed', served:[], total:n}
    locked: false,
    expanded: null,     // 'batch' | 'agent' | null
    teach: false,       // the key is being shown rather than the staged list
    hush: false,        // the marks are out of sight so the page can be looked at
    ending: null,       // null | 'confirm' | 'cleaning' | 'ending' | 'ended'
    app: null,          // { target, spawned } — where the application is without Tailr
    dirty: false,       // ended before the cleanup the agent was given finished
    leftBehind: null,   // what that cleanup was for, named while the lists still exist
    /* `tutorialDone` is this origin's copy of a setting that lives with the
       reviewer's others; the rest is only ever true of this origin. */
    learn: { welcomed: false, sent: false, tutorialDone: false },
    /* The reviewer's own settings. They belong to the person, not to this page,
       so they are not stored here — the server holds them and the bridge hands
       them over. These are what Tailr ships with, and what the demo runs on. */
    cfg: { sfx: true, modifier: 'alt', tutorial: true }
  };

  /* Sound is the one thing Tailr does that a reviewer cannot see coming, so it
     is deliberately sparse: one short cue for a moment that changes what is
     staged or what the agent is doing, and never a pile of them at once. */

  var lastCue = 0, lastCueName = null;
  function cue(name) {
    if (!S.cfg.sfx || !window.__tailrCue) return;
    var now = Date.now();
    /* A batch of marks landing at once is one sound, not ten. Only a repeat of
       the same sound is dropped, and only for long enough to swallow a burst
       that arrived in one tick: the cue that says the run is over follows the
       last mark that landed, and two taps by a person are never this close. */
    if (name === lastCueName && now - lastCue < 60) return;
    lastCue = now;
    lastCueName = name;
    window.__tailrCue.play(name);
  }

  function loadLearn() {
    try { Object.assign(S.learn, JSON.parse(localStorage.getItem(LEARN_KEY) || '{}')); } catch (e) {}
    /* The settings answer this, and they arrive over the stream a moment after
       here. This is the last answer that reached this origin, so a page comes up
       without a walkthrough rather than flashing one and taking it back. */
    if (S.learn.tutorialDone) S.cfg.tutorial = false;
  }
  function learned(key, value) {
    var v = value === undefined ? true : !!value;
    if (S.learn[key] === v) return;
    S.learn[key] = v;
    try { localStorage.setItem(LEARN_KEY, JSON.stringify(S.learn)); } catch (e) {}
  }
  /* Marking is learned once, not once per dev server, so the first mark on any
     origin is the last time the walkthrough appears on any of them. The fact
     goes to the reviewer's own settings; the copy kept here is only so the next
     page load need not wait to be told. */
  function tutorialDone() {
    if (!S.cfg.tutorial) return;
    S.cfg.tutorial = false;
    learned('tutorialDone');
    try { window.__tailr.transport.tutorialDone(); } catch (e) {}
  }
  /* Opening the walkthrough unasked, which is only ever done once. Called when
     the settings land and again on a timer, so it opens as soon as there is an
     answer and still opens when nothing answers. */
  var welcomeTried = false;
  function maybeWelcome() {
    if (welcomeTried || !S.cfg.tutorial || S.learn.welcomed) return;
    welcomeTried = true;
    S.teach = true;
    S.expanded = 'batch';
    renderIsland();
  }

  /* ── persistence ───────────────────────────────────────── */
  function save() {
    // Nothing is written after the session has ended: what was there has just
    // been deliberately cleared, and a stray save would put it back.
    if (S.ending === 'ended') return;
    try {
      localStorage.setItem(ORIGIN_KEY, JSON.stringify({
        v: STORE_V,
        sessionId: S.sessionId,
        seq: S.seq,
        marks: S.marks.map(function (m) {
          return {
            id: m.id, n: m.n, type: m.type, route: m.route, selector: m.selector,
            address: m.address, comment: m.comment, before: m.before, after: m.after,
            x: m.x, y: m.y, spot: m.spot, snippet: m.snippet, tag: m.tag, status: m.status,
            variations: m.variations, slider: m.slider, setId: m.setId, variantOf: m.variantOf,
            variant: m.variant, sliderOf: m.sliderOf, value: m.value, label: m.label,
            quote: m.quote, qoff: m.qoff
          };
        }),
        /* A variation set outlives the batch that asked for it: the agent
           builds the versions, the reviewer reloads into them, and only then
           chooses. It has to survive that reload or the choice is unreachable. */
        sets: S.sets.map(function (s) {
          return {
            id: s.id, ref: s.ref, route: s.route, selector: s.selector, address: s.address,
            snippet: s.snippet, tag: s.tag, x: s.x, y: s.y, spot: s.spot, point: s.point,
            labels: s.labels, choice: s.choice
          };
        }),
        /* Same for a numerical slider: the agent wires the parameter, the
           reviewer reloads into it, then keeps a value. */
        slides: S.slides.map(function (s) {
          return {
            id: s.id, ref: s.ref, route: s.route, selector: s.selector, address: s.address,
            snippet: s.snippet, tag: s.tag, x: s.x, y: s.y, spot: s.spot, point: s.point,
            min: s.min, max: s.max, step: s.step, value: s.value, label: s.label,
            unit: s.unit, kept: s.kept, open: s.open
          };
        })
      }));
      if (S.storageFailed) { S.storageFailed = false; renderIsland(); }
    } catch (e) {
      // Private mode, a full quota, or blocked site data. The whole loop rests
      // on staged markup surviving, so a silent failure here is the worst kind.
      if (!S.storageFailed) { S.storageFailed = true; renderIsland(); }
    }
  }
  function load() {
    try {
      var raw = localStorage.getItem(ORIGIN_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      S.sessionId = d.sessionId || null;
      S.seq = d.seq || 1;
      // A mark that cannot be found is `hidden`, and older stores spelled that
      // state differently and meant something harsher by it. Whatever the file
      // says, an out-of-date verdict is not this version's — drop it and let
      // reconcile decide again from what is actually on the page.
      var trustHidden = d.v >= STORE_V;
      // Marks the agent already applied are history once the page reloads.
      S.marks = (d.marks || []).filter(function (m) { return m.status !== 'served'; }).map(function (m) {
        if (m.type === 'insert') m.type = 'point';   // the two were merged
        if (m.status === 'orphan' || (m.status === 'hidden' && !trustHidden)) m.status = 'staged';
        m.el = null;
        // Only the route on screen can be looked at, and even it may still be
        // rendering. Adopt an element when one is already there; everything
        // else is left to reconcile, which counts misses before it calls
        // anything hidden. Deciding that here would dim every mark made on a
        // page the reviewer has since navigated away from.
        if (m.selector && m.route === routeKey()) {
          var hit = safeQuery(m.selector);
          if (hit && sameElement(m, hit)) {
            m.el = hit;
            if (m.status === 'hidden') m.status = 'staged';
          }
        }
        findAnchor(m);
        return m;
      });
      /* A set is anchored by selector alone. The agent has just rewritten the
         element it points at, so its text is expected to have changed — holding
         a set to the snippet check marks use would unanchor every one of them
         the moment the variations landed. */
      S.sets = (d.sets || []).map(function (s) {
        s.el = (s.selector && s.route === routeKey()) ? safeQuery(s.selector) : null;
        findAnchor(s);
        return s;
      });
      S.slides = (d.slides || []).map(function (s) {
        s.el = (s.selector && s.route === routeKey()) ? safeQuery(s.selector) : null;
        findAnchor(s);
        return s;
      });
    } catch (e) {}
  }
  function safeQuery(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }

  /* Which page a mark belongs to. A hash router changes the view without ever
     touching the pathname, so a route-shaped hash (#/orders, #!/orders) is part
     of the address; a plain anchor (#pricing) is not — it is the same page. */
  function routeKey() {
    var h = location.hash;
    return location.pathname + (/^#!?\//.test(h) ? h : '');
  }

  /* Frameworks replace nodes on every render, so a live element reference goes
     stale without the mark being gone. Re-resolve before calling it hidden, and
     only do so after it has stayed missing across a few checks. */
  /* Re-anchoring to the wrong element would move the mark to something the
     reviewer never touched. Adopt a re-resolved node only when its identity
     still matches; otherwise let the mark go quiet and say where it was. */
  function sameElement(m, el) {
    if (m.tag && el.tagName !== m.tag) return false;
    // A text mark changes the string it is anchored to. Match either the
    // original or the staged after so a reload into the host's source still
    // finds it, and a page that kept the edit finds it too.
    if (m.type === 'text') {
      var now = snippetOf(el);
      if (now === m.snippet) return true;
      if (m.after != null && now === snippetOf({ textContent: m.after })) return true;
      if (m.before != null && now === snippetOf({ textContent: m.before })) return true;
      return false;
    }
    return snippetOf(el) === m.snippet;
  }
  /* Calling a mark hidden is a claim about the element, so it may only be made
     about the page the mark was made on, once that page has had a chance to
     render. Off the route, or before it settles, absence is not evidence.

     Hidden is a display state and nothing more: the mark keeps its number, its
     comment and its address, and reaches the agent indistinguishable from any
     other, because in the source — where the agent works — it is one. What it
     has lost is somewhere on screen to pin a badge to. */
  function reconcile() {
    // A tab nobody is looking at has nothing on screen to judge.
    if (document.hidden) return;
    // With nothing moving no frame runs, and the island is still on screen
    // when the page changes its own zoom.
    unzoom();
    // The tracking loop sleeps when nothing moves, and a few things can move
    // an element without saying so. One look here catches them.
    nudge();
    var changed = false;
    var settling = document.readyState === 'loading' || Date.now() - enteredAt < SETTLE_MS;
    S.marks.forEach(function (m) {
      findAnchor(m);
      if (!m.selector || m.status === 'served') return;
      // Not the page this mark was made on — nothing here says anything about it.
      if (m.route !== routeKey()) return;
      if (m.el && m.el.isConnected) { m.misses = 0; recheckQuote(m); return; }
      var found = safeQuery(m.selector);
      if (found && sameElement(m, found)) {
        m.el = found; m.misses = 0;
        if (m.status === 'hidden') { m.status = 'staged'; changed = true; }
        return;
      }
      m.el = null;
      // A client-rendered route arrives after the overlay does. Keep looking
      // rather than counting an element that has not been drawn yet as gone.
      if (settling) return;
      m.misses = (m.misses || 0) + 1;
      if (m.misses >= 3 && m.status !== 'hidden') { m.status = 'hidden'; changed = true; }
    });
    /* A set is never dimmed. Losing its element costs it the pill on the page,
       not the choice itself — that stays reachable in the island, which is the
       only thing standing between the reviewer and scaffolding left in their
       source forever. */
    S.sets.forEach(function (s) {
      findAnchor(s);
      if (s.point || s.route !== routeKey()) return;
      if (s.el && s.el.isConnected) return;
      s.el = s.selector ? safeQuery(s.selector) : null;
    });
    S.slides.forEach(function (s) {
      findAnchor(s);
      if (s.point || s.route !== routeKey()) return;
      if (s.el && s.el.isConnected) return;
      s.el = s.selector ? safeQuery(s.selector) : null;
    });
    if (changed) { save(); renderMarks(); renderIsland(); }
  }

  /* A single-page app changes route without a reload, so marks belonging to the
     new route must appear and the old ones must leave. */
  function watchRoute() {
    var last = routeKey();
    function check() {
      if (routeKey() === last) return;
      last = routeKey();
      // A route the reviewer has just walked into is rendering, not missing:
      // start its marks on a clean count inside a fresh settle window.
      enteredAt = Date.now();
      S.marks.forEach(function (m) { if (m.route === last) m.misses = 0; });
      closeComposer();
      closeTextEdit(false);
      reconcile(); renderMarks(); renderIsland();
    }
    ['pushState', 'replaceState'].forEach(function (k) {
      var orig = history[k];
      if (typeof orig !== 'function') return;
      history[k] = function () { var r = orig.apply(this, arguments); setTimeout(check, 0); return r; };
    });
    addEventListener('popstate', function () { setTimeout(check, 0); });
    addEventListener('hashchange', function () { setTimeout(check, 0); });
  }

  /* ── element addressing (best-effort source resolution) ── */
  /* Nothing standard says where an element came from, so Tailr reads whatever
     the project's own dev tooling already emits and returns null rather than
     guessing when none of it is there. This is the proof only Tailr has — the
     resolved address, on hover, on the running page — so it is worth reading
     every dialect rather than one.

     Attributes come before framework internals: a build plugin writes an exact
     file and line, where a runtime only ever carried one in a development
     build — and React dropped even that in 19. */
  function nodeSource(node) {
    // Vue — vite-plugin-vue-inspector: "src/components/Cart.vue:12:3"
    var vue = node.getAttribute('data-v-inspector');
    if (vue) return fileLine(vue);

    // React — react-dev-inspector, and anything else emitting its attributes
    var reactPath = node.getAttribute('data-inspector-relative-path');
    if (reactPath) {
      var line = node.getAttribute('data-inspector-line');
      return baseName(reactPath) + (line ? ':' + line : '');
    }

    // Astro — its dev toolbar splits the file from the location
    var astro = node.getAttribute('data-astro-source-file');
    if (astro) {
      var loc = node.getAttribute('data-astro-source-loc');    // "12:3"
      return baseName(astro) + (loc ? ':' + String(loc).split(':')[0] : '');
    }

    // Tailr's own, and the generic spelling several toolchains settled on
    var generic = node.getAttribute('data-tailr-source') || node.getAttribute('data-source');
    if (generic) return fileLine(generic);

    // Svelte — vite-plugin-svelte hangs its inspector meta on the node itself
    // rather than on an attribute, so it is read here and not from getAttribute.
    var svelte = node.__svelte_meta;
    if (svelte && svelte.loc && svelte.loc.file) {
      return baseName(svelte.loc.file) + (svelte.loc.line ? ':' + svelte.loc.line : '');
    }
    return null;
  }

  /* React 18 and earlier, development builds only: 19 removed _debugSource and
     a production build never carried it. Last resort, after the attributes. */
  function reactSource(el) {
    for (var k in el) {
      if (k.indexOf('__reactFiber$') !== 0 && k.indexOf('__reactInternalInstance$') !== 0) continue;
      var f = el[k];
      while (f) {
        var s = f._debugSource;
        if (s && s.fileName) return baseName(s.fileName) + ':' + s.lineNumber;
        f = f._debugOwner || f.return;
      }
    }
    return null;
  }

  function sourceAddress(el) {
    // Source attributes usually sit on the component root rather than the leaf
    // that was clicked, so walk up for the nearest one and name the element
    // inside it that was actually marked.
    var node = el, hops = 0;
    while (node && node.nodeType === 1 && hops < 8) {
      var hit = nodeSource(node);
      if (hit) return hit + (node === el ? '' : ' › ' + describe(el));
      node = node.parentElement; hops++;
    }
    return reactSource(el);
  }

  /* Resolving an address can walk a framework's whole fiber chain, and the
     hover outline asks for one every time the pointer crosses into a new
     element. Where an element came from does not change under it, so it is
     worked out once per element. */
  var addrCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function addressOf(el) {
    var a = addrCache && addrCache.get(el);
    if (a) return a;
    a = sourceAddress(el) || describe(el);
    if (addrCache) addrCache.set(el, a);
    return a;
  }

  /* "src/components/Cart.vue:12:3" → "Cart.vue:12". A column is more precision
     than a source address can carry, and it reads as noise in the batch. */
  function fileLine(raw) {
    var s = String(raw).trim();
    var m = s.match(/^(.*?):(\d+)(?::\d+)?$/);
    return m ? baseName(m[1]) + ':' + m[2] : baseName(s);
  }
  function baseName(p) { var parts = String(p).split(/[\\/]/); return parts[parts.length - 1]; }

  function selectorFor(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.id) return '#' + CSS.escape(el.id);
    var parts = [], node = el, depth = 0;
    while (node && node.nodeType === 1 && depth < 6) {
      var part = node.tagName.toLowerCase();
      if (node.id) { parts.unshift('#' + CSS.escape(node.id)); break; }
      var p = node.parentElement;
      if (p) {
        var same = Array.prototype.filter.call(p.children, function (c) { return c.tagName === node.tagName; });
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      node = p; depth++;
    }
    return parts.join(' > ');
  }

  function describe(el) {
    var t = el.tagName.toLowerCase();
    var cls = (el.className && typeof el.className === 'string')
      ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return t + cls;
  }
  function snippetOf(el) {
    var txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return txt.length > 70 ? txt.slice(0, 70) + '…' : txt;
  }

  /* ── shadow root + styles ──────────────────────────────── */
  var host = document.createElement('div');
  host.setAttribute('data-tailr', '');
  /* The host sits at the document's origin rather than over the viewport, so
     the marks inside it ride the page's own scroll. The browser scrolls a page
     off the main thread; anything placed by script over a fixed layer catches
     up a frame later at best, and on a busy dev build visibly swims behind
     what it marks. Everything that belongs to the viewport — the island, the
     composer — is position:fixed inside it, which an untransformed host does
     not capture.

     It is a viewport wide and no height. Clipping the width keeps a mark on
     something scrolled sideways out of a carousel from widening the page;
     nothing Tailr draws may give the host a scrollbar it did not have.

     These also undo the UA stylesheet for a popover. The attribute itself is
     added only while a modal is open — a popover that is not showing is
     display:none, and one that is showing on an ordinary page sits in the top
     layer, where Chromium can swallow the click that would have made the first
     mark. */
  host.style.cssText = 'position:absolute;top:0;left:0;right:auto;bottom:auto;margin:0;padding:0;' +
    'border:none;width:100%;height:0;background:transparent;overflow-x:clip;overflow-y:visible;' +
    'overflow-anchor:none;pointer-events:none;z-index:2147483647';
  var root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' + CSS_TEXT() + '</style><div class="doc"></div><div class="layer"></div>' +
    '<div class="island" part="island"></div>';
  var layer, docLayer, island;

  /* A page that zooms itself with CSS `zoom` on <html> (or on the dialog the
     host is parked in) zooms the host too, by inheritance. The page's rects
     already come back zoomed, so every position written from them would be
     scaled a second time. Cancelling what the host inherits puts it back in
     the pixels the page is measured in. Browser zoom is not CSS zoom: it
     scales both sides alike and reads as 1 here. `currentCSSZoom` is missing
     where zoom is not standardized, and then this leaves the host alone. */
  var inherited = 1;
  function unzoom() {
    var p = host.parentElement;
    var z = p && p.currentCSSZoom;
    if (typeof z !== 'number' || !(z > 0)) z = 1;
    if (z === inherited) return;
    inherited = z;
    host.style.zoom = z === 1 ? '' : String(1 / z);
  }

  /* Drawing measures the island and every restored mark, and the first
     measurement on a page that has never been laid out lays out all of it.
     Run while the overlay loads, that held the page's DOMContentLoaded and
     load events for as long as the whole page took to lay out. The first
     frame lays the page out anyway, so the first drawing waits for it and
     shares its layout. Versions are still applied before then: those change
     what the page shows, and the page must not paint the wrong one first. */
  var drawn = false;
  function firstFrame() {
    if (drawn || !host.isConnected) return;
    drawn = true;
    unzoom();
    renderIsland();
    renderMarks();
    park();
    wake();
  }

  function mount() {
    document.documentElement.appendChild(host);
    layer = root.querySelector('.layer');
    docLayer = root.querySelector('.doc');
    island = root.querySelector('.island');
    // A mark lives in whichever layer moves the way its element does, so both
    // answer the same gestures.
    [layer, docLayer].forEach(function (l) {
      l.addEventListener('pointerover', onLayerOver);
      l.addEventListener('pointerout', onLayerOut);
      l.addEventListener('click', onLayerClick, true);
    });
    // Usually the settings have already landed and opened it, and this does
    // nothing. The wait is for the run where they are slow, and for the demo,
    // where there is no stream to carry them.
    setTimeout(maybeWelcome, 400);
    // Built now, drawn on the first frame: whatever reaches for the island
    // before then finds it there.
    buildIsland();
    watchRoute();
    watchLayout();
    reconcileTimer = setInterval(reconcile, 700);
    requestAnimationFrame(firstFrame);
  }

  // hovering a version shows it on the page, so the comparison is between the
  // real things rather than between two words about them
  function onLayerOver(e) {
    var t = e.target.closest && e.target.closest('.vtab');
    if (!t) return;
    var id = t.getAttribute('data-set');
    if (!setFor(id)) return;
    clearTimeout(vLeaveT);
    // Every other set goes back to its own choice, so crossing straight from
    // one pill to another cannot leave the first one previewing.
    var i = Number(t.getAttribute('data-i'));
    S.sets.forEach(function (s) { showVariant(s, s.id === id ? i : 0); });
    renderSets();
  }
  /* A tab that grows under the pointer hands back a leave and an enter while
     the pointer has not moved. Reverting on the leave itself made the page
     flicker between versions, so the revert waits to be contradicted. */
  function onLayerOut(e) {
    if (!(e.target.closest && e.target.closest('.vtab'))) return;
    clearTimeout(vLeaveT);
    vLeaveT = setTimeout(function () {
      S.sets.forEach(function (s) { showVariant(s); });
      renderSets();
    }, 140);
  }
  // clicking a reference number reopens that mark for editing or deletion
  function onLayerClick(e) {
    var tab = e.target.closest && e.target.closest('.vtab');
    if (tab) {
      e.preventDefault(); e.stopPropagation();
      return choose(tab.getAttribute('data-set'), Number(tab.getAttribute('data-i')));
    }
    var slideAct = e.target.closest && e.target.closest(
      '[data-act="keep-slide"], [data-act="drop-slide"], [data-act="reset-slide"], [data-act="open-slide"]');
    if (slideAct) {
      e.preventDefault(); e.stopPropagation();
      var sid = slideAct.getAttribute('data-slide');
      var act = slideAct.getAttribute('data-act');
      if (act === 'drop-slide') return keepSlide(sid, null);
      if (act === 'reset-slide') return resetSlide(sid);
      if (act === 'open-slide') return openSlide(sid);
      var sl = slideFor(sid);
      return keepSlide(sid, sl ? sl.showing : null);
    }
    var b = e.target.closest && e.target.closest('[data-mark]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var m = S.marks.find(function (x) { return x.id === b.getAttribute('data-mark'); });
    if (!m || m.status === 'served') return;
    // A text mark has no comment to reopen — the edit is the text itself.
    if (m.type === 'text') {
      if (m.el && m.el.isConnected) editText(m.el, m);
      return;
    }
    openComposer(m, markRect(m), true);
  }

  /* ── marks ─────────────────────────────────────────────── */
  function addMark(type, el, extra) {
    var m = Object.assign({
      id: 'm' + Date.now() + Math.random().toString(36).slice(2, 6),
      n: S.seq++,
      type: type,
      route: routeKey(),
      el: el || null,
      selector: el ? selectorFor(el) : null,
      address: el ? addressOf(el) : routeKey(),
      snippet: el ? snippetOf(el) : '',
      tag: el ? el.tagName : null,
      comment: '',
      status: 'staged'
    }, extra || {});
    S.marks.push(m);
    if (S.cfg.tutorial) { tutorialDone(); S.teach = false; }
    // A mark made while the others are hidden would land out of sight too.
    hush(false);
    cue('tick');
    save(); renderMarks(); renderIsland();
    return m;
  }
  /* A mark that was never made — a note opened and left empty, an edit that
     never changed the text — gives its number back, so the next mark the
     reviewer does make is not numbered past one they never saw land. Only
     while nothing has gone from this page: a number a batch has carried is
     the agent's to refer to, and must not come back as a different mark. */
  function discard(m, quiet) {
    if (m.n === S.seq - 1 && !S.agent && !S.locked) S.seq--;
    removeMark(m.id, quiet);
  }
  /* `quiet` is for the bookkeeping removal only — the choice mark that goes
     with a version or a slider when the reviewer settles one. That moment has
     already made its own sound; this would be a second one for the same act. */
  function removeMark(id, quiet) {
    var m = S.marks.find(function (x) { return x.id === id; });
    if (m && m.type === 'text' && m.el && m.before != null) m.el.textContent = m.before;
    // Dropping the choice puts the set back to undecided rather than leaving a
    // highlighted version nothing is going to keep.
    if (m && m.type === 'choice') {
      var s = setFor(m.setId);
      if (s) { s.choice = null; showVariant(s); }
      var sl = S.slides.find(function (x) { return x.ref === m.sliderOf; });
      if (sl) { delete sl.kept; showSlide(sl); }
    }
    S.marks = S.marks.filter(function (x) { return x.id !== id; });
    if (!quiet) cue('tick');
    save(); renderMarks(); renderIsland();
  }
  function markOnRoute(m) { return m.route === routeKey(); }
  /* One staged mark of a given type per element. Re-gesturing the same spot
     reopens what is already there rather than stacking a second number on it. */
  function markOn(el, type) {
    if (!el) return null;
    return S.marks.find(function (m) {
      // A comment on some of an element's words is not a comment on the element.
      return m.type === type && m.status !== 'served' && m.el === el && !m.quote;
    }) || null;
  }

  /* ── comments on selected text ─────────────────────────────
     Selecting text is something a reviewer already does without thinking, and
     it needs no key: selecting moves no focus and follows no link, so the app
     is untouched by it. Once a selection settles, a small Comment button
     offers itself beside it. Taking it makes an ordinary comment on the
     element that owns those words, narrowed to them: the batch carries the
     words as `quote`, and the page underlines them rather than outlining the
     whole element.

     The words are held as a Range while the page keeps the nodes, and found
     again by their text when it doesn't — after a reload, or a re-render.
     `qoff` is where they started in the element's text, which is what tells
     two copies of the same phrase apart. */
  var QUOTE_MAX = 2000;
  var quoteChip = null;    // { el: button, q } while the button is offered
  var selecting = false;   // a pointer is down and may be dragging out a selection
  var offerT = null;
  var QUOTE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<path d="M2.5 3.75A1.75 1.75 0 0 1 4.25 2h5.5a1.75 1.75 0 0 1 1.75 1.75v3.5A1.75 1.75 0 0 1 9.75 9H6.5L4 11.25V9h0A1.75 1.75 0 0 1 2.5 7.25Z" ' +
    'stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';

  function flat(t) { return String(t).replace(/\s+/g, ' ').trim(); }

  /** The element's text, as one string, with the text node each part came from. */
  function textMap(el) {
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), parts = [], text = '', n;
    while ((n = w.nextNode())) { parts.push({ node: n, at: text.length }); text += n.data; }
    return { parts: parts, text: text };
  }
  function boundary(parts, i, end) {
    for (var k = 0; k < parts.length; k++) {
      var p = parts[k], len = p.node.data.length;
      // An end that falls between two nodes belongs to the first, a start to the second.
      if (end ? i <= p.at + len : i < p.at + len) return { node: p.node, off: i - p.at };
    }
    return null;
  }
  function findQuote(el, quote, off) {
    var map = textMap(el);
    var at = (typeof off === 'number' && map.text.substr(off, quote.length) === quote)
      ? off : map.text.indexOf(quote);
    if (at < 0) return null;
    var a = boundary(map.parts, at, false), b = boundary(map.parts, at + quote.length, true);
    if (!a || !b) return null;
    var r = document.createRange();
    r.setStart(a.node, a.off);
    r.setEnd(b.node, b.off);
    return r;
  }
  /** Where a quote mark's words are now, or null when the page no longer has them. */
  function quoteRange(m) {
    var r = m.range;
    if (r && !r.collapsed && r.startContainer.isConnected && r.endContainer.isConnected) return r;
    m.range = null;
    if (!(m.el && m.el.isConnected) || m.rangeMiss === m.el) return null;
    m.range = findQuote(m.el, m.quote, m.qoff);
    // A miss is remembered against the element, so a page that has changed the
    // words is not searched again every frame. Reconcile clears it.
    m.rangeMiss = m.range ? null : m.el;
    return m.range;
  }
  /* A range follows edits to its nodes, so one that is still connected can be
     holding different words. Checked on reconcile's beat, not every frame. */
  function recheckQuote(m) {
    if (!m.quote) return;
    if (m.range && m.range.toString() !== m.quote) m.range = null;
    m.rangeMiss = null;
    var has = !!quoteRange(m);
    var n = nodes[m.id];
    if (!n) return;
    // Lines can re-wrap inside the same box; the next frame draws them again.
    n.__w = null;
    wake();
    if (n.classList.contains('quote') !== has) renderMarks();
  }

  /** One rect per line of the range's text, in viewport pixels. */
  function lineRects(r) {
    var raw = [], root = r.commonAncestorContainer;
    if (root.nodeType === 3) raw = Array.prototype.slice.call(r.getClientRects());
    else {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (!r.intersectsNode(n) || !n.data.trim()) continue;
        var sub = document.createRange();
        sub.selectNodeContents(n);
        if (n === r.startContainer) sub.setStart(n, r.startOffset);
        if (n === r.endContainer) sub.setEnd(n, r.endOffset);
        raw = raw.concat(Array.prototype.slice.call(sub.getClientRects()));
      }
    }
    var lines = [];
    raw.filter(function (x) { return x.width > 0.5 && x.height > 0.5; })
      .sort(function (a, b) { return a.top - b.top || a.left - b.left; })
      .forEach(function (x) {
        var l = lines[lines.length - 1];
        var overlap = l ? Math.min(l.bottom, x.bottom) - Math.max(l.top, x.top) : 0;
        if (l && overlap > Math.min(l.bottom - l.top, x.height) / 2) {
          l.left = Math.min(l.left, x.left); l.right = Math.max(l.right, x.right);
          l.top = Math.min(l.top, x.top); l.bottom = Math.max(l.bottom, x.bottom);
        } else lines.push({ left: x.left, right: x.right, top: x.top, bottom: x.bottom });
      });
    return lines;
  }
  /* The words are underlined, a halo-paired stroke under each line, and the
     number sits where they start rather than at the corner of their box —
     which, for words that begin mid-line, is somewhere they are not. It sits
     clear above the first line: half over it, as an element's badge sits on
     its corner, it would cover the first letters it labels. */
  function drawQuote(n, o, box) {
    var lines = n.__lines;
    if (!lines) {
      lines = n.__lines = document.createElement('div');
      lines.className = 'qlines';
      n.insertBefore(lines, n.firstChild);
    }
    var r = quoteRange(o);
    var rects = r ? lineRects(r) : [];
    var h = '';
    rects.forEach(function (x) {
      h += '<i style="transform:translate(' + px(x.left - box.left) + 'px,' + px(x.bottom - box.top) +
        'px);width:' + px(x.right - x.left) + 'px"></i>';
    });
    if (lines.innerHTML !== h) lines.innerHTML = h;
    var first = rects[0];
    n.__badge.style.left = first ? px(first.left - box.left - 1) + 'px' : '';
    n.__badge.style.top = first ? px(first.top - box.top - 15) + 'px' : '';
  }

  /* The range shrunk to the words in it. A triple-click selects a paragraph by
     ending just past it, in its parent, and a double-click can take the space
     after a word; either way the element that owns the words is the one the
     words are in, not the one the selection happened to end in. */
  function trimRange(r) {
    var root = r.commonAncestorContainer, texts = [];
    if (root.nodeType === 3) texts = [root];
    else {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) if (r.intersectsNode(n)) texts.push(n);
    }
    var first = null, last = null;
    texts.forEach(function (t) {
      var a = t === r.startContainer ? r.startOffset : 0;
      var b = t === r.endContainer ? r.endOffset : t.data.length;
      var seg = t.data.slice(a, b), lead = seg.search(/\S/);
      if (lead < 0) return;
      if (!first) first = { node: t, off: a + lead };
      last = { node: t, off: a + seg.replace(/\s+$/, '').length };
    });
    if (!first) return null;
    var out = document.createRange();
    out.setStart(first.node, first.off);
    out.setEnd(last.node, last.off);
    return out;
  }

  /* What the current selection would make a mark of, or null when it is not
     something to offer a comment on. */
  function selectionQuote() {
    if (S.ending || S.armed || composer || textEdit) return null;
    var sel = document.getSelection ? document.getSelection() : null;
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    // Text being typed is the app's, or Tailr's own.
    var act = document.activeElement;
    if (act && (isOurs(act) || act.tagName === 'INPUT' || act.tagName === 'TEXTAREA' ||
        act.isContentEditable)) return null;
    var r = trimRange(sel.getRangeAt(0));
    if (!r) return null;
    var text = r.toString();
    if (text.length > QUOTE_MAX) return null;
    var c = r.commonAncestorContainer;
    var el = c.nodeType === 1 ? c : c.parentElement;
    // A selection across the whole page is not a passage of it.
    if (!el || el === document.body || el === document.documentElement || isOurs(el)) return null;
    if (el.isContentEditable) return null;
    var target = textHost(el) || el;
    var pre = document.createRange();
    pre.setStart(target, 0);
    pre.setEnd(r.startContainer, r.startOffset);
    var backward = false;
    try {
      backward = sel.anchorNode !== sel.focusNode
        ? !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING)
        : sel.focusOffset < sel.anchorOffset;
    } catch (e) {}
    return { el: target, text: text, offset: pre.toString().length, range: r, backward: backward };
  }

  function hideQuoteChip() {
    clearTimeout(offerT); offerT = null;
    if (!quoteChip) return;
    quoteChip.el.remove();
    quoteChip = null;
  }
  function offerSoon(ms) {
    clearTimeout(offerT);
    offerT = setTimeout(offerQuote, ms);
  }
  function offerQuote() {
    offerT = null;
    if (selecting || !drawn) return;
    var q = selectionQuote();
    if (!q) return hideQuoteChip();
    // Already offered for these words: leave it where it is.
    if (quoteChip && quoteChip.q.el === q.el && quoteChip.q.text === q.text &&
        quoteChip.q.offset === q.offset) return;
    hideQuoteChip();
    var lines = lineRects(q.range);
    if (!lines.length) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'qchip';
    b.setAttribute('aria-label', 'Comment on the selected text');
    b.innerHTML = QUOTE_ICON + '<span>Comment</span>';
    // Pressing it must not first take the selection it is about to comment on.
    b.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      quoteSelected(q);
    });
    var want = pinned(q.el) ? layer : docLayer;
    want.appendChild(b);
    quoteChip = { el: b, q: q };
    // Centred on the end the reviewer let go of, and outside the selection on
    // that side: below a selection dragged downward, above one dragged up, so
    // it lands by the pointer and never over the words it is offering.
    var first = lines[0], last = lines[lines.length - 1];
    var x = q.backward ? first.left : last.right;
    var w = b.offsetWidth || 96, h = b.offsetHeight || 28;
    var left = Math.min(Math.max(EDGE, x - w / 2), innerWidth - EDGE - w);
    var above = first.top - GAP - h, below = last.bottom + GAP;
    var top = q.backward ? (above >= EDGE ? above : below) : (below + h <= innerHeight - EDGE ? below : above);
    var off = want === docLayer ? docLayer.getBoundingClientRect() : ZERO;
    b.style.transform = 'translate(' + px(left - off.left) + 'px,' + px(top - off.top) + 'px)';
    // The rise is added to the transform that places it; on its own, the
    // scale would scale that offset too and slide the button in from the
    // page's corner. The fade is separate, because added to 1 it is no fade.
    if (!reduced) {
      b.animate([{ transform: 'translateY(4px) scale(.96)' }, { transform: 'translateY(0) scale(1)' }],
        { duration: 140, easing: EASE, composite: 'add' });
      b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: EASE });
    }
  }
  function quoteSelected(q) {
    hideQuoteChip();
    try { document.getSelection().removeAllRanges(); } catch (e) {}
    var existing = S.marks.find(function (m) {
      return m.quote && m.status !== 'served' && m.el === q.el && m.quote === q.text && m.qoff === q.offset;
    });
    if (existing) return openComposer(existing, markRect(existing), true);
    var m = addMark('comment', q.el, { quote: q.text, qoff: q.offset, range: q.range });
    openComposer(m, markRect(m));
  }
  function onSelDown(e) {
    if (e.button !== 0 || isOurs(e.target)) return;
    selecting = true;
    hideQuoteChip();
  }
  function onSelUp() {
    if (!selecting) return;
    selecting = false;
    // The selection is final once the press that made it has let go.
    offerSoon(0);
  }
  // Keyboard selection, a double-click on a word, and the selection going away.
  function onSelChange() {
    if (selecting) return;
    offerSoon(120);
  }

  /* ── variations ────────────────────────────────────────────
     A mark can ask for several versions of the same change. The agent builds
     them all behind one switch — an attribute on <html> that only Tailr sets —
     and reports what to call them. The reviewer then flips between the real
     versions on the real page and keeps one; keeping it is itself a mark, so
     the losing versions and the switch leave the source through the same round
     trip everything else does. */
  var VAR_MAX = 4;
  function varAttr(ref) { return 'data-tailr-var-' + ref; }
  function setFor(id) { return S.sets.find(function (s) { return s.id === id; }); }
  function setLabel(s, i) { return (i && s.labels[i - 1]) || 'Version ' + i; }

  /** Show one version of a set. `i` omitted means whatever is chosen, or the first. */
  function showVariant(s, i) {
    var v = i || s.choice || 1;
    if (v < 1) v = 1;                       // discarding has no preview: the original is gone
    if (s.showing === v) return;
    s.showing = v;
    document.documentElement.setAttribute(varAttr(s.ref), String(v));
    // Style-only variations need nothing but the attribute; anything that has
    // to re-render gets told, rather than being left to poll for it.
    try {
      document.dispatchEvent(new CustomEvent('tailr:variant', {
        detail: { ref: s.ref, variant: v, label: setLabel(s, v), total: s.labels.length }
      }));
    } catch (e) {}
  }
  function showAllVariants() { S.sets.forEach(function (s) { showVariant(s); }); }

  /** The agent reporting what it built. Idempotent: the run replays on reconnect. */
  function addSet(ref, labels, selector) {
    var s = S.sets.find(function (x) { return x.ref === ref; });
    if (s) {
      s.labels = labels;
      if (selector) { s.selector = selector; s.el = null; }
      save(); showVariant(s); renderMarks(); renderIsland();
      return s;
    }
    // The set inherits the mark's address, so it must be built while that mark
    // is still staged — which is why the agent reports variations before it
    // reports the mark as applied.
    var m = S.marks.find(function (x) { return pad(x.n) === ref; });
    if (!m) return null;
    s = {
      id: 'v' + Date.now() + Math.random().toString(36).slice(2, 6),
      ref: ref, route: m.route, selector: selector || m.selector, address: m.address,
      snippet: m.snippet, tag: m.tag, x: m.x, y: m.y, point: isPoint(m),
      spot: m.spot, anchor: m.anchor,
      labels: labels, choice: null, el: selector ? null : (m.el || null)
    };
    S.sets.push(s);
    hush(false);
    save(); showVariant(s); renderMarks(); renderIsland();
    return s;
  }

  /** Keep version `i` of a set — or, at 0, keep none of them. */
  function choose(id, i) {
    var s = setFor(id);
    if (!s || S.locked) return;
    cue('toggle');
    var existing = S.marks.find(function (m) {
      return m.type === 'choice' && m.setId === s.id && m.status !== 'served';
    });
    // Clicking the version already chosen takes the choice back, so a misclick
    // costs nothing and an undecided set stays undecided.
    if (s.choice === i) {
      s.choice = null;
      if (existing) removeMark(existing.id, true);
      showVariant(s); save(); renderMarks(); renderIsland();
      return;
    }
    s.choice = i;
    showVariant(s);
    var comment = i === 0
      ? 'Discard every version of ' + s.ref + ' and put the element back as it was.'
      : 'Keep version ' + i + ' (' + setLabel(s, i) + ') of ' + s.ref + '.';
    if (existing) {
      existing.variant = i;
      existing.label = i ? setLabel(s, i) : null;
      existing.comment = comment;
      save(); renderMarks(); renderIsland();
    } else {
      addMark('choice', s.el, {
        setId: s.id, variantOf: s.ref, variant: i, label: i ? setLabel(s, i) : null,
        comment: comment, route: s.route, selector: s.selector, address: s.address,
        snippet: s.snippet, tag: s.tag, x: s.x, y: s.y
      });
    }
  }

  /** The choice landed: the versions are gone from the source, so the switch goes too. */
  function dropSet(id) {
    var s = setFor(id);
    if (!s) return;
    document.documentElement.removeAttribute(varAttr(s.ref));
    S.sets = S.sets.filter(function (x) { return x.id !== id; });
  }

  /* ── numerical slider ──────────────────────────────────────
     A mark can ask for a continuous parameter instead of (or as well as)
     discrete versions — glow intensity, a bevel depth, anything the reviewer
     wants to scrub. The agent wires one number behind a switch Tailr sets,
     reports its range, and the reviewer keeps a value the same way they keep
     a version: as a mark in the next batch. */
  function slideAttr(ref) { return 'data-tailr-slide-' + ref; }
  function slideFor(id) { return S.slides.find(function (s) { return s.id === id; }); }

  function showSlide(s, value) {
    var v = value != null ? value : (typeof s.kept === 'number' ? s.kept : s.value);
    if (v < s.min) v = s.min;
    if (v > s.max) v = s.max;
    s.showing = v;
    document.documentElement.setAttribute(slideAttr(s.ref), String(v));
    try {
      document.dispatchEvent(new CustomEvent('tailr:slide', {
        detail: { ref: s.ref, value: v, label: s.label || null, min: s.min, max: s.max, unit: s.unit || null }
      }));
    } catch (e) {}
  }
  function showAllSlides() { S.slides.forEach(function (s) { showSlide(s); }); }

  /** The agent reporting the parameter it wired. Idempotent on reconnect. */
  function addSlide(ref, opts) {
    opts = opts || {};
    var min = Number(opts.min);
    var max = Number(opts.max);
    if (!isFinite(min) || !isFinite(max) || max <= min) return null;
    var step = Number(opts.step);
    if (!isFinite(step) || step <= 0) step = (max - min) / 100;
    var value = opts.value != null ? Number(opts.value) : (min + max) / 2;
    if (!isFinite(value)) value = min;
    if (value < min) value = min;
    if (value > max) value = max;
    var label = opts.label ? String(opts.label).trim().slice(0, 32) : '';
    var unit = opts.unit ? String(opts.unit).trim().slice(0, 8) : '';
    var selector = opts.selector ? String(opts.selector).slice(0, 400) : '';

    var s = S.slides.find(function (x) { return x.ref === ref; });
    if (s) {
      s.min = min; s.max = max; s.step = step; s.value = value;
      s.label = label; s.unit = unit;
      if (selector) { s.selector = selector; s.el = null; }
      if (typeof s.kept !== 'number') showSlide(s, value);
      save(); renderMarks(); renderIsland();
      return s;
    }
    var m = S.marks.find(function (x) { return pad(x.n) === ref; });
    if (!m) return null;
    s = {
      id: 's' + Date.now() + Math.random().toString(36).slice(2, 6),
      ref: ref, route: m.route, selector: selector || m.selector, address: m.address,
      snippet: m.snippet, tag: m.tag, x: m.x, y: m.y, point: isPoint(m),
      spot: m.spot, anchor: m.anchor,
      min: min, max: max, step: step, value: value, label: label, unit: unit,
      el: selector ? null : (m.el || null)
    };
    S.slides.push(s);
    hush(false);
    save(); showSlide(s); renderMarks(); renderIsland();
    return s;
  }

  /** Keep value `v` of a slider — or, at null, keep none of it. */
  function keepSlide(id, v) {
    var s = slideFor(id);
    if (!s || S.locked) return;
    cue('toggle');
    var existing = S.marks.find(function (m) {
      return m.type === 'choice' && m.sliderOf === s.ref && m.status !== 'served';
    });
    // Keeping the value already kept takes the keep back, the way clicking the
    // version already chosen does: a misclick costs nothing and an undecided
    // slider stays undecided. The value stays where the reviewer put it —
    // reverting to the default is what Reset is for.
    if (typeof v === 'number' && s.kept === v) {
      delete s.kept; delete s.open;
      if (existing) removeMark(existing.id, true);
      showSlide(s, v); save(); renderMarks(); renderIsland();
      return;
    }
    if (v == null) {
      // Discarding when already discarded takes the discard back.
      if (s.kept === null) {
        delete s.kept;
        if (existing) removeMark(existing.id, true);
        showSlide(s); save(); renderMarks(); renderIsland();
        return;
      }
      s.kept = null;
      delete s.open;
      showSlide(s, s.value);
      var discard = 'Discard the slider on ' + s.ref + ' and put the element back as it was.';
      if (existing) {
        existing.value = null; existing.variant = 0; existing.label = null; existing.comment = discard;
        save(); renderMarks(); renderIsland();
      } else {
        addMark('choice', s.el, {
          setId: null, sliderOf: s.ref, value: null, variant: 0, label: null,
          comment: discard, route: s.route, selector: s.selector, address: s.address,
          snippet: s.snippet, tag: s.tag, x: s.x, y: s.y
        });
      }
      return;
    }
    s.kept = v;
    s.open = false;
    showSlide(s, v);
    var name = s.label || 'value';
    var comment = 'Keep ' + name + ' at ' + formatSlide(s, v) + ' on ' + s.ref + '.';
    if (existing) {
      existing.value = v; existing.variant = undefined; existing.label = name; existing.comment = comment;
      save(); renderMarks(); renderIsland();
    } else {
      addMark('choice', s.el, {
        setId: null, sliderOf: s.ref, value: v, label: name,
        comment: comment, route: s.route, selector: s.selector, address: s.address,
        snippet: s.snippet, tag: s.tag, x: s.x, y: s.y
      });
    }
  }

  /** Put the parameter back to the default the agent reported, undecided. */
  function resetSlide(id) {
    var s = slideFor(id);
    if (!s || S.locked) return;
    cue('tick');
    var existing = S.marks.find(function (m) {
      return m.type === 'choice' && m.sliderOf === s.ref && m.status !== 'served';
    });
    // The reset is the sound; the choice mark going with it is bookkeeping.
    if (existing) removeMark(existing.id, true);
    delete s.kept; delete s.open;
    showSlide(s, s.value);
    save(); renderMarks(); renderIsland();
  }

  /* Minimized is a view, not a decision, so it belongs to the page rather than
     to the island — but it survives a reload, because a pill that reopened
     itself every time the agent's changes landed would undo the point of it. */
  function openSlide(id) {
    var s = slideFor(id);
    if (!s || S.locked) return;
    cue('scan');
    s.open = true;
    save(); renderMarks();
  }

  function formatSlide(s, v) {
    var n = Number(v);
    var text = (Math.abs(s.step) >= 1 && n === Math.round(n)) ? String(Math.round(n))
      : String(Math.round(n * 1000) / 1000);
    return s.unit ? text + s.unit : text;
  }

  function dropSlide(id) {
    var s = slideFor(id);
    if (!s) return;
    document.documentElement.removeAttribute(slideAttr(s.ref));
    S.slides = S.slides.filter(function (x) { return x.id !== id; });
  }

  /* ── on-page rendering ─────────────────────────────────── */
  /* Out of sight, not off the page. Every mark, version pill and slider stays
     where it is and keeps being placed, so showing them again is one class and
     not a re-render; the hover outline is left alone, so marking still works
     while they are hidden. Not saved: it lasts as long as the reviewer looks. */
  function hush(on) {
    on = !!on;
    if (S.hush === on) return;
    S.hush = on;
    if (layer) [layer, docLayer].forEach(function (l) { l.classList.toggle('hush', on); });
    announce(on ? 'Marks hidden.' : 'Marks shown.');
    renderIsland();
  }
  var nodes = {}, vnodes = {}, snodes = {}, reconcileTimer = null, vLeaveT = null;
  function renderMarks() {
    if (!drawn) return;
    wake();
    var seen = {};
    S.marks.forEach(function (m) {
      // A choice is shown by which version of the pill is lit, so a badge on
      // top of that pill would be the same fact said twice.
      if (m.type === 'choice') return;
      if (!markOnRoute(m) || m.status === 'hidden') return;
      // Nothing to point at yet — the route is still rendering. Don't plant a
      // badge at the origin. One already on screen stays: a re-render is not a
      // disappearance, and it holds its place until reconcile rules either way.
      if (!isPoint(m) && !(m.el && m.el.isConnected) && !nodes[m.id]) return;
      seen[m.id] = 1;
      var n = nodes[m.id], fresh = !n;
      if (fresh) {
        n = document.createElement('div');
        n.className = 'mark';
        n.innerHTML = '<div class="ring"></div><div class="pt"></div>' +
                      '<div class="badge" data-mark="' + m.id + '"></div>';
        n.__badge = n.querySelector('.badge');
        layerFor(m).appendChild(n);
        nodes[m.id] = n;
        // Added to the transform that puts the node on its element rather
        // than replacing it, which put every new mark in the corner of the
        // page for the length of its landing.
        if (!reduced) n.animate(
          [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 180, easing: EASE, composite: 'add' });
      }
      var cls = 'mark t-' + m.type + (m.status === 'served' ? ' served' : '') +
        (isPoint(m) ? ' point' : '') +
        // Words found: the words are underlined. Not found, because the page
        // has changed them since, and the mark falls back to its element.
        (m.quote && quoteRange(m) ? ' quote' : '') +
        // the reference number is redundant while its own composer or inline
        // editor is open, where the number is already in the chrome
        (composer && composer.mark.id === m.id ? ' composing' : '') +
        (textEdit && textEdit.mark.id === m.id ? ' composing' : '');
      if (n.className !== cls) { n.className = cls; n.__w = null; }
      var num = pad(m.n);
      if (n.__badge.textContent !== num) n.__badge.textContent = num;
      // A new mark is placed before it is painted. One already on the page is
      // the loop's, which places every mark in one pass of reads then writes.
      if (fresh) position(n, m);
    });
    Object.keys(nodes).forEach(function (id) {
      if (!seen[id]) { nodes[id].remove(); delete nodes[id]; }
    });
    renderSets();
    renderSlides();
    observeLayout();
  }

  /* The chooser sits on the element it belongs to, because the whole point is
     comparing versions of that element rather than of a description of it. */
  function renderSets() {
    var seen = {};
    S.sets.forEach(function (s) {
      if (s.route !== routeKey()) return;
      if (!s.point && !(s.el && s.el.isConnected)) return;
      seen[s.id] = 1;
      var n = vnodes[s.id];
      if (!n) {
        n = document.createElement('div');
        n.className = 'vset';
        n.innerHTML = '<div class="ring"></div><div class="pt"></div><div class="vpill"></div>';
        layerFor(s).appendChild(n);
        vnodes[s.id] = n;
        n.__pill = n.querySelector('.vpill');
        if (!reduced) n.animate(
          [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 200, easing: EASE, composite: 'add' });
      }
      // Rewriting the pill under the pointer would tear out the tab being
      // hovered, so which version is lit is a class toggle, never a rebuild.
      if (n.__sig !== s.labels.join('|')) {
        n.__sig = s.labels.join('|');
        n.__pill.innerHTML = tabsHtml(s, 'vtab');
        unfit(n);
      }
      var tabs = n.querySelectorAll('.vtab');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('on', s.choice === i + 1);
        tabs[i].classList.toggle('peek', s.showing === i + 1 && s.choice !== i + 1);
      }
      n.className = 'vset' + (s.point ? ' point' : '') + (S.locked ? ' locked' : '');
      position(n, s);
    });
    Object.keys(vnodes).forEach(function (id) {
      if (!seen[id]) { vnodes[id].remove(); delete vnodes[id]; }
    });
  }

  /* A continuous parameter sits on its element the way a version pill does:
     clear above it, scrubbing live into the page, Keep committing a value. */
  function renderSlides() {
    var seen = {};
    S.slides.forEach(function (s) {
      if (s.route !== routeKey()) return;
      if (!s.point && !(s.el && s.el.isConnected)) return;
      seen[s.id] = 1;
      var n = snodes[s.id];
      var fresh = !n;
      var showing = s.showing != null ? s.showing : (typeof s.kept === 'number' ? s.kept : s.value);
      if (fresh) {
        n = document.createElement('div');
        n.className = 'slide';
        n.innerHTML = '<div class="ring"></div><div class="pt"></div><div class="spill"></div>';
        layerFor(s).appendChild(n);
        snodes[s.id] = n;
        n.__pill = n.querySelector('.spill');
        if (!reduced) n.animate(
          [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 200, easing: EASE, composite: 'add' });
        bindSlidePill(n, s);
      }
      /* Only the range the agent reported is structural. Every state the
         reviewer can reach — kept, minimized, the value showing — is a class
         or a text node, because rewriting the pill would tear out the control
         under the pointer. That is the same reason the version pill above is
         never rebuilt for a choice. */
      var sig = [s.min, s.max, s.step, s.label, s.unit].join('|');
      if (n.__sig !== sig) {
        n.__sig = sig;
        n.__pill.innerHTML = slidePillHtml(s, showing);
        unfit(n);
      }
      n.__slide = s;
      var mini = typeof s.kept === 'number' && !s.open;
      var was = n.classList.contains('mini');
      var from = (!fresh && was !== mini && !reduced) ? n.__pill.getBoundingClientRect() : null;
      // Measured from the shape on screen, then stopped: a toggle caught
      // mid-morph resumes from where it got to, and the shape the pill is
      // about to be placed at is the settled one rather than a frame of the
      // animation it interrupted.
      if (from && n.__pill.__anim) { n.__pill.__anim.cancel(); n.__pill.__anim = null; }
      var stacked = S.sets.some(function (v) { return v.ref === s.ref && v.route === s.route; });
      var wasStacked = n.classList.contains('stacked');
      n.className = 'slide' + (s.point ? ' point' : '') + (S.locked ? ' locked' : '') +
        (mini ? ' mini' : '') + (stacked ? ' stacked' : '');
      // Flipped under the element, it clears the version pill there as well.
      n.__stack = stacked ? STACK : 0;
      if (was !== mini || wasStacked !== stacked) unfit(n);
      syncSlideInputs(n, s, showing);
      // Placed at its final shape first, so the morph grows into a position
      // that is already correct rather than dragging the pill across the page.
      position(n, s);
      if (from) morph(n.__pill, from);
    });
    Object.keys(snodes).forEach(function (id) {
      if (!seen[id]) { snodes[id].remove(); delete snodes[id]; }
    });
  }

  var RESET_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<path d="M2.6 7a4.4 4.4 0 1 0 1.3-3.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '<path d="M2.6 2.8v2.8h2.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  /* Both faces are built once and swapped by class. The minimized one carries
     the reference number as an inline chip, the way the composer header does —
     an overhanging corner badge is for naming an element, and this names a
     value the reviewer has already committed to. */
  function slidePillHtml(s, showing) {
    var lab = s.label ? '<span class="slide-lab">' + esc(s.label) + '</span>' : '';
    return '<div class="sfull">' + lab +
      '<input class="slide-range" type="range" min="' + s.min + '" max="' + s.max +
      '" step="' + s.step + '" value="' + showing + '"' +
      ' aria-label="' + esc(s.label || 'Value') + '">' +
      '<input class="slide-num" type="number" min="' + s.min + '" max="' + s.max +
      '" step="' + s.step + '" value="' + showing + '"' +
      ' aria-label="' + esc(s.label || 'Value') + ' number">' +
      (s.unit ? '<span class="slide-unit">' + esc(s.unit) + '</span>' : '') +
      '<button class="slide-keep" data-act="keep-slide" data-slide="' + s.id + '"' +
      ' type="button">Keep</button>' +
      '<button class="slide-reset" data-act="reset-slide" data-slide="' + s.id + '"' +
      ' type="button" title="Reset to default" aria-label="Reset slider ' +
      esc(s.ref) + ' to default">' + RESET_ICON + '</button></div>' +
      '<button class="smini" data-act="open-slide" data-slide="' + s.id + '" type="button">' +
      '<span class="c-badge">' + esc(s.ref) + '</span>' +
      '<span class="smini-v"></span></button>';
  }

  function bindSlidePill(n, s) {
    n.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || (!t.classList.contains('slide-range') && !t.classList.contains('slide-num'))) return;
      var v = Number(t.value);
      if (!isFinite(v)) return;
      /* A range reports every pixel the thumb crosses, several to a frame, and
         each value rewrites an attribute on <html> that restyles the page
         under it. Only the last one a frame is ever seen, so only it is shown. */
      n.__want = v;
      if (n.__frame) return;
      n.__frame = requestAnimationFrame(function () {
        n.__frame = 0;
        var cur = n.__slide || s;
        showSlide(cur, n.__want);
        syncSlideInputs(n, cur, n.__want);
      });
    });
    n.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.classList.contains('slide-num')) return;
      var cur = n.__slide || s;
      var v = Number(t.value);
      if (!isFinite(v)) { t.value = cur.showing; return; }
      if (v < cur.min) v = cur.min;
      if (v > cur.max) v = cur.max;
      showSlide(cur, v);
      syncSlideInputs(n, cur, v);
    });
  }

  function syncSlideInputs(n, s, showing) {
    var range = n.querySelector('.slide-range');
    var num = n.querySelector('.slide-num');
    if (range && Number(range.value) !== showing) range.value = showing;
    if (num && document.activeElement !== num && Number(num.value) !== showing) num.value = showing;
    var keep = n.querySelector('.slide-keep');
    if (keep) keep.classList.toggle('on', typeof s.kept === 'number' && s.kept === showing);
    // The minimized face states the value that was committed, not the one the
    // range happens to be resting on.
    var mv = n.querySelector('.smini-v');
    var text = formatSlide(s, typeof s.kept === 'number' ? s.kept : showing);
    if (mv && mv.textContent !== text) {
      mv.textContent = text;
      var mb = n.querySelector('.smini');
      if (mb) {
        mb.title = 'Reopen ' + (s.label || 'this slider');
        mb.setAttribute('aria-label', 'Reopen slider ' + s.ref + ', kept at ' + text);
      }
      // A new number is a new shape, but only while that face is the one
      // being measured — scrubbing an open pill must not re-measure anything.
      if (n.classList.contains('mini')) unfit(n);
    }
    /* A sent batch locks the page. The pill is no longer rebuilt when that
       happens, so the disabled state has to be written rather than baked into
       the markup — where it used to go stale and leave the controls live to
       anything that did not go through the pointer. */
    var ctl = n.querySelectorAll('input,button');
    for (var i = 0; i < ctl.length; i++) ctl[i].disabled = !!S.locked;
  }

  /* One tab per version. The number is always there; the words the agent gave
     it arrive on hover, widening the pill rather than covering the page. */
  function tabsHtml(s, cls, focusable) {
    var h = '';
    for (var i = 1; i <= s.labels.length; i++) {
      h += '<button class="' + cls + (s.choice === i ? ' on' : '') +
        (s.showing === i && s.choice !== i ? ' peek' : '') + '"' +
        (focusable ? '' : ' tabindex="-1"') +
        ' data-act="pick" data-set="' + s.id + '" data-i="' + i + '"' +
        ' aria-label="Version ' + i + ': ' + esc(setLabel(s, i)).replace(/"/g, '&quot;') + '">' +
        '<span class="vt-n">' + i + '</span>' +
        '<span class="vt-l"><span>' + esc(setLabel(s, i)) + '</span></span></button>';
    }
    return h;
  }
  // Marks carry it as a type; a variation set carries it as a flag copied from
  // the mark that asked for it.
  function isPoint(m) { return m.point === true || m.type === 'point' || m.type === 'insert'; }

  /* A spot is held by the element under it, as a fraction of that element's
     box. Page coordinates stop naming the same place as soon as the page
     reflows, and a zoom (Cmd +) reflows the whole page; the element moves with
     what the reviewer pointed at. Where no element holds it, the spot stays
     where it was put. `x`/`y` are kept either way: they are what the batch
     carries. */
  function spotAt(cx, cy) {
    var spot = { x: cx + scrollX, y: cy + scrollY };
    var el = underPointer(cx, cy);
    var r = el && el.getBoundingClientRect();
    if (r && r.width && r.height) {
      spot.anchor = el;
      spot.spot = { sel: selectorFor(el), tag: el.tagName,
                    fx: (cx - r.left) / r.width, fy: (cy - r.top) / r.height };
    }
    return spot;
  }
  function spotRect(m) {
    var x = m.x - scrollX, y = m.y - scrollY;
    var a = m.spot && m.anchor && m.anchor.isConnected ? m.anchor : null;
    var r = a && a.getBoundingClientRect();
    if (r && (r.width || r.height)) { x = r.left + m.spot.fx * r.width; y = r.top + m.spot.fy * r.height; }
    return { left: x, top: y, bottom: y, right: x };
  }
  /* Frameworks replace nodes, so a spot's element is looked up again the same
     way a mark's is. A different tag at that address is a different thing. */
  function findAnchor(o) {
    if (!o.spot || o.route !== routeKey()) return;
    if (o.anchor && o.anchor.isConnected) return;
    var hit = safeQuery(o.spot.sel);
    o.anchor = (hit && hit.tagName === o.spot.tag) ? hit : null;
  }
  /* Where a mark's composer opens: on its spot, on its element, or, with the
     element gone, in the middle of the viewport. */
  function markRect(m) {
    if (isPoint(m)) return spotRect(m);
    return rectOf(m) || centerRect();
  }

  /* ── following elements ────────────────────────────────────
     A mark has to stay on its element through scrolling, reflow, re-renders
     and zoom, inside somebody else's application, so the work is arranged
     around doing as little of it as possible.

     A mark on the page itself lives in the document layer and scrolls with
     the page for free: the browser moves it in the same frame as the content,
     with no script involved, however busy the app keeps the main thread. Only
     an element that holds still while the page scrolls under it — inside
     something fixed or sticky — is drawn over the viewport instead, because
     the page's own scroll would carry its mark away from it.

     Placing is every read first, then every write, and only the writes that
     change something. Interleaving them forced a layout per mark per frame.
     And nothing runs on a frame where nothing moved: the loop wakes on what
     can move an element, and sleeps once nothing has. */
  var ZERO = { left: 0, top: 0 };
  var pinCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  var rtl = null;
  function pinned(el) {
    /* A right-to-left page grows leftward, past the edge the host's clipped
       width can draw to, so everything on one stays over the viewport. */
    if (rtl === null) {
      try { rtl = getComputedStyle(document.documentElement).direction === 'rtl'; } catch (e) { rtl = false; }
    }
    if (rtl) return true;
    if (!el || el.nodeType !== 1) return false;
    var known = pinCache && pinCache.get(el);
    if (known !== undefined) return known;
    var out = false, n = el;
    try {
      while (n && n.nodeType === 1) {
        var pos = getComputedStyle(n).position;
        if (pos === 'fixed' || pos === 'sticky') { out = true; break; }
        var r = n.getRootNode && n.getRootNode();
        n = n.parentElement || (r && r.host) || null;
      }
    } catch (e) {}
    if (pinCache) pinCache.set(el, out);
    return out;
  }
  /* The element a mark is held by: its own, or for a spot the one it was
     dropped on. A spot held by nothing is a place on the page. */
  function anchorEl(o) {
    if (isPoint(o)) return (o.spot && o.anchor && o.anchor.isConnected) ? o.anchor : null;
    return o.el;
  }
  function layerFor(o) { return pinned(anchorEl(o)) ? layer : docLayer; }
  /* Where an object is this frame, in viewport pixels, or null when there is
     nothing on screen to hold it. */
  function rectOf(o) {
    if (isPoint(o)) return spotRect(o);
    if (!(o.el && o.el.isConnected)) return null;
    var q = o.quote && quoteRange(o);
    return q ? q.getBoundingClientRect() : o.el.getBoundingClientRect();
  }
  function px(v) { return Math.round(v * 100) / 100; }

  /** Write one node's place. `origin` is where the document layer is on
      screen, read in the same pass. Returns whether anything moved. */
  function put(n, o, r, origin, want) {
    if (n.parentNode !== want) want.appendChild(n);
    var off = want === docLayer ? origin : ZERO;
    var point = isPoint(o);
    var x = px(r.left - off.left), y = px(r.top - off.top);
    var w = point ? 0 : px(r.width), h = point ? 0 : px(r.height);
    var moved = false;
    if (n.__x !== x || n.__y !== y) {
      n.__x = x; n.__y = y;
      n.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      moved = true;
    }
    if (n.__w !== w || n.__h !== h) {
      n.__w = w; n.__h = h;
      n.style.width = w + 'px'; n.style.height = h + 'px';
      // The lines are redrawn when the words' box changes; a re-wrap inside the
      // same box waits for reconcile, which asks for this again.
      if (o.quote) drawQuote(n, o, r);
      moved = true;
    }
    if (n.__pill && fitPill(n, r.left, r.top, w, h)) moved = true;
    return moved;
  }
  /* One node, now — for a render that has just created or changed it. */
  function position(n, o) {
    var r = rectOf(o);
    if (!r) return;
    var want = layerFor(o);
    put(n, o, r, want === docLayer ? docLayer.getBoundingClientRect() : ZERO, want);
  }

  /* A pill sits clear above its element; against a viewport edge it flips below
     or slides along, the way the composer does. Its shape is measured once and
     then only arithmetic: measuring every frame costs a forced layout in
     someone else's page, and it would feed the version pill's hover growth back
     into its own position — the exact loop the width rule exists to prevent.
     The edges are the viewport's, so this takes the element's place on screen
     whichever layer its node is in. */
  var EDGE = 8, GAP = 8;
  // A version pill's height and the gap above it: what a slider on the same
  // element steps over.
  var STACK = 26;
  function unfit(n) { n.__box = null; n.__l = n.__t = null; }
  function fitPill(n, hl, ht, hw, hh) {
    var pill = n.__pill;
    // The element moving is what the transform above handles; the element
    // changing size means the page re-laid out, and a re-layout is the one
    // thing that can have changed the pill's own shape without going through
    // a render. Measured shapes do not survive it.
    if (n.__hw !== hw || n.__hh !== hh) { n.__hw = hw; n.__hh = hh; unfit(n); }
    var box = n.__box;
    if (!box) {
      // Cleared, not restored: the write below lands in this same frame, so
      // the preferred offsets are never painted.
      pill.style.left = ''; pill.style.top = '';
      var w = pill.offsetWidth, h = pill.offsetHeight;
      if (!w || !h) return false;
      box = n.__box = { left: pill.offsetLeft, top: pill.offsetTop, w: w, h: h };
    }
    var left = box.left, top = box.top, moved = false;
    if (hl + left + box.w > innerWidth - EDGE) left = innerWidth - EDGE - box.w - hl;
    if (hl + left < EDGE) left = EDGE - hl;
    if (ht + top < EDGE) {
      var below = hh + GAP + (n.__stack || 0);
      top = (ht + below + box.h <= innerHeight - EDGE) ? below : EDGE - ht;
    } else if (ht + top + box.h > innerHeight - EDGE) {
      top = Math.max(EDGE - ht, innerHeight - EDGE - box.h - ht);
    }
    if (n.__l !== left) { n.__l = left; pill.style.left = left + 'px'; moved = true; }
    if (n.__t !== top) { n.__t = top; pill.style.top = top + 'px'; moved = true; }
    return moved;
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /** Every read, then every write. Returns whether anything moved. */
  function trackAll(now) {
    var origin = docLayer.getBoundingClientRect();
    var jobs = [], i, o, n, r;
    for (i = 0; i < S.marks.length; i++) {
      o = S.marks[i]; n = nodes[o.id];
      if (n && (r = rectOf(o))) jobs.push(n, o, r, layerFor(o));
    }
    for (i = 0; i < S.sets.length; i++) {
      o = S.sets[i]; n = vnodes[o.id];
      if (n && (r = rectOf(o))) jobs.push(n, o, r, layerFor(o));
    }
    for (i = 0; i < S.slides.length; i++) {
      o = S.slides[i]; n = snodes[o.id];
      if (n && (r = rectOf(o))) jobs.push(n, o, r, layerFor(o));
    }
    var hover = S.armed && S.hover && S.hover.isConnected ? S.hover : null;
    var hr = hover ? hover.getBoundingClientRect() : null;
    var hl = hover ? (pinned(hover) ? layer : docLayer) : null;
    // The element under a reopened text edit grows as the reviewer types, and
    // a bar placed once under its first line ends up on top of the new ones.
    var te = textEdit && textEdit.bar && textEdit.el.isConnected ? textEdit : null;
    var tr = te ? te.el.getBoundingClientRect() : null;

    var moved = false;
    for (i = 0; i < jobs.length; i += 4) {
      if (put(jobs[i], jobs[i + 1], jobs[i + 2], origin, jobs[i + 3])) moved = true;
    }
    if (hr && drawHover(hover, hr, origin, hl, now)) moved = true;
    if (tr && placeTextBar(te.bar, tr)) moved = true;
    return moved;
  }
  function tracking() {
    if (S.armed || textEdit) return true;
    for (var a in nodes) return true;
    for (var b in vnodes) return true;
    for (var c in snodes) return true;
    return false;
  }

  /* This runs inside somebody else's application, so it must not hold a frame
     open when there is nothing to draw — and with marks on the page, nothing
     to draw is most frames. A few still frames in a row put it to sleep. */
  var raf = null, quiet = 0, QUIET = 8;
  function tick(now) {
    raf = null;
    if (typeof now !== 'number') now = performance.now();
    unzoom();
    if (S.armed && seenPointer && (PX !== aimedX || PY !== aimedY)) aim(PX, PY);
    if (!tracking()) return;
    quiet = trackAll(now) ? 0 : quiet + 1;
    if (quiet < QUIET) raf = requestAnimationFrame(tick);
  }
  function wake() { quiet = 0; if (raf === null) raf = requestAnimationFrame(tick); }
  /* One look rather than a watch: if something has moved, the loop stays up. */
  function nudge() { if (raf === null && tracking()) { quiet = QUIET - 1; raf = requestAnimationFrame(tick); } }

  /* What can move an element without anything here hearing about it: the page
     scrolling (any scroller), a transition or animation, an image or a font
     arriving, and the application changing its own DOM. Each of these only
     wakes the loop; the loop finds out what, if anything, moved. Anything that
     slips past all of them is caught by reconcile, a moment later. */
  var LAYOUT_EVENTS = ['scroll', 'transitionrun', 'transitionstart', 'transitionend', 'transitioncancel',
    'animationstart', 'animationiteration', 'animationend', 'load', 'pointerup', 'keyup'];
  var layoutObs = null, observing = false;
  function onLayoutEvent() {
    if (!tracking()) return;
    // What is under a pointer that has not moved changes as the page moves.
    if (S.armed) aimedX = NaN;
    wake();
  }
  function watchLayout() {
    LAYOUT_EVENTS.forEach(function (t) {
      document.addEventListener(t, onLayoutEvent, { capture: true, passive: true });
    });
    try { if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', unfitAll); } catch (e) {}
    observeLayout();
  }
  function unwatchLayout() {
    LAYOUT_EVENTS.forEach(function (t) {
      document.removeEventListener(t, onLayoutEvent, { capture: true, passive: true });
    });
    try { if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', unfitAll); } catch (e) {}
    if (layoutObs) layoutObs.disconnect();
    layoutObs = null; observing = false;
  }
  /* The application's DOM is only watched while there is something on it to
     follow. A page with nothing marked pays nothing for it. */
  function observeLayout() {
    if (typeof MutationObserver !== 'function' || !docLayer) return;
    var want = tracking();
    if (want === observing) return;
    if (!layoutObs) layoutObs = new MutationObserver(onLayoutEvent);
    if (want) {
      layoutObs.observe(document.documentElement,
        { subtree: true, childList: true, attributes: true, characterData: true });
    } else layoutObs.disconnect();
    observing = want;
  }

  /* A measured shape is only as good as the layout it was measured in. The
     viewport resizing changes the room the pill has; the page finishing its
     load, or a webfont arriving, changes the pill itself — and Tailr mounts
     early enough to be measured before either. */
  function unfitAll() {
    Object.keys(vnodes).forEach(function (id) { unfit(vnodes[id]); });
    Object.keys(snodes).forEach(function (id) { unfit(snodes[id]); });
    wake();
  }
  /* A zoom arrives as a resize, and the page reflows under an open composer
     that was placed against where its element used to be. */
  function follow() {
    if (composer) place(composer.el, markRect(composer.mark));
  }
  addEventListener('resize', unfitAll);
  addEventListener('resize', follow);
  addEventListener('load', unfitAll);
  try { if (document.fonts) document.fonts.ready.then(unfitAll); } catch (e) {}

  /* ── hover inspector ───────────────────────────────────── */
  /* The outline is drawn in pieces that never change size: four rounded
     corners, and four one-pixel strips stretched to length by a transform.
     Resizing a drawn outline repaints, and Chrome answers a repaint anywhere
     by walking the whole page's paint — about 2ms a frame on a few thousand
     elements, more on a real app, for as long as the pointer moves. Moved and
     stretched instead, it is the compositor's work alone, and it paints only
     when the key goes down. */
  var hoverEl = document.createElement('div');
  hoverEl.className = 'hover';
  hoverEl.innerHTML =
    '<i class="hc tl"><b></b></i><i class="hc tr"><b></b></i>' +
    '<i class="hc bl"><b></b></i><i class="hc br"><b></b></i>' +
    '<i class="he t"></i><i class="he b"></i><i class="he l"></i><i class="he r"></i>' +
    '<div class="addr"></div>';
  var addrEl = hoverEl.querySelector('.addr');
  var ringEls = ['.hc.tl', '.hc.tr', '.hc.bl', '.hc.br', '.he.t', '.he.b', '.he.l', '.he.r']
    .map(function (q) { return hoverEl.querySelector(q); });
  var RING_R = 3;   // rounded.ring
  function snap(v) { var d = window.devicePixelRatio || 1; return Math.round(v * d) / d; }
  function setT(el, t) { if (el.__t !== t) { el.__t = t; el.style.transform = t; return true; } return false; }
  /** The outline around a box, in its layer's pixels. Returns whether it moved. */
  function ring(x, y, w, h) {
    // The halo pair, normal or pressed: ink then halo, outward from the edge.
    var T = hoverEl.classList.contains('press') ? 3.5 : 2, R = RING_R;
    x = snap(x); y = snap(y); w = snap(w); h = snap(h);
    var sw = Math.max(0, w - 2 * R), sh = Math.max(0, h - 2 * R);
    var e = ringEls, moved = false;
    if (setT(e[0], 'translate(' + (x - T) + 'px,' + (y - T) + 'px)')) moved = true;
    if (setT(e[1], 'translate(' + (x + w - R) + 'px,' + (y - T) + 'px)')) moved = true;
    if (setT(e[2], 'translate(' + (x - T) + 'px,' + (y + h - R) + 'px)')) moved = true;
    if (setT(e[3], 'translate(' + (x + w - R) + 'px,' + (y + h - R) + 'px)')) moved = true;
    if (setT(e[4], 'translate(' + (x + R) + 'px,' + (y - T) + 'px) scale(' + sw + ',1)')) moved = true;
    if (setT(e[5], 'translate(' + (x + R) + 'px,' + (y + h) + 'px) scale(' + sw + ',1)')) moved = true;
    if (setT(e[6], 'translate(' + (x - T) + 'px,' + (y + R) + 'px) scale(1,' + sh + ')')) moved = true;
    if (setT(e[7], 'translate(' + (x + w) + 'px,' + (y + R) + 'px) scale(1,' + sh + ')')) moved = true;
    if (setT(addrEl, 'translate(' + x + 'px,' + (y - 19) + 'px)')) moved = true;
    return moved;
  }
  /* The outline glides from the element it was on to the one under the
     pointer instead of jumping there, so the eye follows it to the next box
     rather than finding it again. Short and front-loaded, so it never trails a
     pointer that has stopped. It travels in viewport pixels, which lets it
     cross from the page into a fixed header without a seam. */
  var GLIDE = 110;
  /* The address is read once the pointer rests, not while it travels, so it
     steps aside on the way and comes back with the new one on arrival. New
     text is the one thing in the outline that repaints, and repainting on
     every element crossed was most of what holding the key still cost. */
  var SETTLE = 70;
  var hov = { el: null, from: null, t0: 0, cur: null, addrAt: 0 };
  function resetHover() { hov.el = null; hov.from = null; hov.cur = null; hov.addrAt = 0; }
  function drawHover(el, r, origin, want, now) {
    if (hov.el !== el) {
      var first = !(hov.cur && hoverEl.isConnected);
      hov.from = (!first && !reduced) ? hov.cur : null;
      hov.t0 = now; hov.el = el;
      if (first) { setAddr(addressOf(el)); hov.addrAt = 0; }
      else {
        if (!addrEl.classList.contains('stale')) addrEl.classList.add('stale');
        hov.addrAt = now + SETTLE;
      }
    }
    var settling = false;
    if (hov.addrAt) {
      if (now >= hov.addrAt) {
        hov.addrAt = 0;
        setAddr(addressOf(el));
        addrEl.classList.remove('stale');
      } else settling = true;
    }
    var x = r.left, y = r.top, w = r.width, h = r.height, gliding = false;
    if (hov.from) {
      var p = (now - hov.t0) / GLIDE;
      if (p < 1) {
        var k = 1 - Math.pow(1 - Math.max(0, p), 3);
        x = hov.from.l + (x - hov.from.l) * k;
        y = hov.from.t + (y - hov.from.t) * k;
        w = hov.from.w + (w - hov.from.w) * k;
        h = hov.from.h + (h - hov.from.h) * k;
        gliding = true;
      } else hov.from = null;
    }
    hov.cur = { l: x, t: y, w: w, h: h };
    if (hoverEl.parentNode !== want) want.appendChild(hoverEl);
    var off = want === docLayer ? origin : ZERO;
    var moved = ring(x - off.left, y - off.top, w, h);
    return gliding || settling || moved;
  }
  function setAddr(a) { if (addrEl.textContent !== a) addrEl.textContent = a; }
  var ghostEl = document.createElement('div');
  ghostEl.className = 'pindot';

  /* ── above modals ──────────────────────────────────────── */
  /* A modal dialog is in the top layer, and the rest of the document is inert.
     The host has to be in that layer or the reviewer never sees the hover, and
     it has to be inside the dialog or the caret cannot leave the dialog — a
     focus trap asks `contains`, and a node in the top layer that is not a
     descendant is still inert. `showPopover` is what escapes a transformed
     dialog: fixed positioning alone would be trapped in its box. */
  var openedModals = [], parking = false, parkFrame = 0, modalObs = null;
  function shown(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    return !!el.getClientRects().length;
  }
  function focusShell(el) {
    if (!el || el.tagName !== 'DIALOG') return el;
    var nodes = el.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]');
    var best = el;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i] === host || host.contains(nodes[i]) || !shown(nodes[i])) continue;
      best = nodes[i];
    }
    return best;
  }
  function modalFrom(el) {
    var n = el;
    while (n && n !== host) {
      if (n.nodeType === 1) {
        if (n.tagName === 'DIALOG' && n.open) {
          var modal = false;
          try { modal = n.matches(':modal'); } catch (e) { modal = true; }
          if (modal) return focusShell(n);
        }
        if (n.getAttribute && n.getAttribute('aria-modal') === 'true' && shown(n)) return n;
      }
      var root = n.getRootNode && n.getRootNode();
      n = n.parentElement || (root && root.host) || null;
    }
    return null;
  }
  function modalShell() {
    for (var i = openedModals.length - 1; i >= 0; i--) {
      var d = openedModals[i];
      if (d && d.isConnected && d.open && d.tagName === 'DIALOG') return focusShell(d);
    }
    var dialogs = document.querySelectorAll('dialog[open]');
    for (var j = dialogs.length - 1; j >= 0; j--) {
      var dlg = dialogs[j];
      if (dlg === host || host.contains(dlg)) continue;
      var isModal = false;
      try { isModal = dlg.matches(':modal'); } catch (e) { isModal = true; }
      if (isModal) return focusShell(dlg);
    }
    var nodes = document.querySelectorAll('[aria-modal="true"]');
    for (var k = nodes.length - 1; k >= 0; k--) {
      var n = nodes[k];
      if (n === host || host.contains(n) || !shown(n)) continue;
      return n;
    }
    return null;
  }
  function currentModal() {
    return modalFrom(document.activeElement) || (S.hover && modalFrom(S.hover)) || modalShell();
  }
  function raised() {
    try { return typeof host.showPopover === 'function' && host.matches(':popover-open'); }
    catch (e) { return false; }
  }
  function raise() {
    if (typeof host.showPopover !== 'function') { host.removeAttribute('popover'); return; }
    var ta = composer && composer.el && composer.el.querySelector('textarea');
    if (!host.hasAttribute('popover')) host.setAttribute('popover', 'manual');
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch (e) {
      try { host.removeAttribute('popover'); } catch (e2) {}
      return;
    }
    if (ta) setTimeout(function () { try { ta.focus({ preventScroll: true }); } catch (err) {} }, 0);
  }
  /* Back to a normal fixed box. A closed popover is display:none, so the
     attribute has to come off, not merely hide. */
  function sink() {
    try { if (host.matches(':popover-open')) host.hidePopover(); } catch (e) {}
    host.removeAttribute('popover');
  }
  function park() {
    if (parking) return;
    parking = true;
    try {
      var shell = currentModal();
      var parent = shell || document.documentElement;
      if (parent === host || host.contains(parent)) parent = document.documentElement;
      var moved = !host.isConnected || host.parentNode !== parent;
      if (moved) { parent.appendChild(host); unzoom(); }
      if (shell) { if (moved || !raised()) raise(); }
      else if (host.hasAttribute('popover')) sink();
    } finally {
      parking = false;
    }
  }
  function parkSoon() {
    if (parkFrame) return;
    parkFrame = requestAnimationFrame(function () { parkFrame = 0; park(); });
  }
  function rememberModal(d) {
    openedModals = openedModals.filter(function (x) { return x !== d && x.isConnected; });
    openedModals.push(d);
  }
  function onBeforeToggle(e) {
    if (!e.target || e.target === host || e.newState !== 'closed') return;
    if (e.target.contains && e.target.contains(host)) {
      parking = true;
      document.documentElement.appendChild(host);
      parking = false;
    }
  }
  function onToggle(e) {
    if (!e.target || e.target === host) return;
    if (e.target.tagName === 'DIALOG') {
      if (e.newState === 'open') rememberModal(e.target);
      else openedModals = openedModals.filter(function (d) { return d !== e.target; });
    }
    park();
  }

  /* ── arming ────────────────────────────────────────────── */
  function arm(on) {
    if (S.ending) on = false;         // a session on its way out marks nothing
    /* Climb above a modal before the hover is drawn. Doing it only after the
       click is too late: the first frame is the one the reviewer is waiting on. */
    if (on) park();
    if (S.armed === on) return;
    S.armed = on;
    // reinforcement at the point of use, and only until they have marked once
    if (on && S.cfg.tutorial) S.teach = true;
    else if (!on && !S.expanded) S.teach = false;
    if (on) {
      // The key's gestures take over; the selection is offered again on release.
      hideQuoteChip();
      // Placed by the next frame, in whichever layer its element needs, and
      // never from wherever it was the last time the key went down.
      resetHover();
      wake();
      document.documentElement.setAttribute('data-tailr-armed', '');
    } else {
      hoverEl.remove(); hideGhost();
      hoverEl.classList.remove('press');
      // Redrawn from scratch next time; the cached transforms belong to a
      // ring that is no longer on the page.
      ringEls.concat(addrEl).forEach(function (el) { el.__t = null; });
      resetHover();
      S.hover = null;
      document.documentElement.removeAttribute('data-tailr-armed');
      offerSoon(120);
    }
    renderIsland();
    observeLayout();
  }

  function isOurs(el) { return !el || el === host || host.contains(el) || el.closest && el.closest('[data-tailr]'); }

  // Modifier+Shift pins a dot to the cursor; it can be dropped anywhere on screen.
  function updateGhost(x, y) {
    if (!ghostEl.isConnected) layer.appendChild(ghostEl);
    ghostEl.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }
  function hideGhost() { if (ghostEl.isConnected) ghostEl.remove(); }

  /* ── composer (a textbox ON the element) ───────────────── */
  var composer = null;
  var textEdit = null;   // { mark, el, bar, start } while an inline text edit is open
  var SLIDER_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    /* end stops + track read as a range; the thumb sits on top so it stays sharp at 14px */
    '<path d="M2 4.5v5M12 4.5v5M2 7h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '<circle cx="8.5" cy="7" r="2.75" fill="currentColor"/>' +
    '<circle cx="8.5" cy="7" r="1.1" fill="#0B0B0C"/></svg>';

  /* An eye with a stroke through it: what the pill wears while marks are hidden. */
  var HIDDEN_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<path d="M1.5 7S3.5 3.25 7 3.25 12.5 7 12.5 7 10.5 10.75 7 10.75 1.5 7 1.5 7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>' +
    '<circle cx="7" cy="7" r="1.6" fill="currentColor"/>' +
    '<path d="M2.5 11.5l9-9" stroke="#0B0B0C" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M2.5 11.5l9-9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

  function openComposer(m, anchorRect, editing) {
    unpress();
    hideQuoteChip();
    closeTextEdit(true);
    closeComposer();
    // Editing is reopening: this mark was already made, and the reviewer has
    // come back to it rather than started another.
    if (editing) cue('page');
    var c = document.createElement('div');
    c.className = 'composer';
    c.innerHTML =
      '<div class="c-head"><span class="c-badge">' + pad(m.n) + '</span>' +
      '<span class="c-kind">' + kindLabel(m.type) + '</span>' +
      (isPoint(m) ? '' : '<span class="c-addr">' + esc(m.address) + '</span>') + '</div>' +
      // The words it is about, since the selection that showed them is gone.
      (m.quote ? '<div class="c-quote">' + esc(flat(m.quote)) + '</div>' : '') +
      '<div class="c-ta"><textarea rows="2" placeholder="' + placeholderFor(m.type) + '"></textarea>' +
      '<div class="c-sb"><div class="c-sb-t"></div></div></div>' +
      '<div class="c-foot">' +
      (canVary(m) ? '<button class="mult" data-act="mult" type="button"></button>' +
        '<button class="mult slide-tog" data-act="slide" type="button" aria-pressed="false">' +
        SLIDER_ICON + '</button>' : '') +
      '<button class="ghost" data-act="cancel">' + (editing ? 'Delete' : 'Discard') + '</button>' +
      '<button class="paper" data-act="save">' + (editing ? 'Save' : 'Add') + '</button></div>';
    // Position before it is in the document, so it never flashes at the origin.
    place(c, anchorRect);
    layer.appendChild(c);
    var original = m.comment;
    var returnFocus = document.activeElement;
    composer = { el: c, mark: m, editing: !!editing, original: original,
                 returnFocus: returnFocus, commit: function () { commit(); } };
    renderMarks();
    /* A new mark is drawn a moment before its composer exists, so its badge
       is already on screen when this hides it. Fading it out from there
       flashed the number the composer's header is about to show. */
    var mn = nodes[m.id];
    if (!editing && mn && mn.__badge.getAnimations) mn.__badge.getAnimations().forEach(function (a) { a.finish(); });
    var ta = c.querySelector('textarea');
    ta.value = m.comment || '';
    bindScrollbar(ta, c.querySelector('.c-sb'), c.querySelector('.c-sb-t'));
    setTimeout(function () { ta.focus({ preventScroll: true }); }, 20);
    if (!reduced) c.animate([{ opacity: 0, transform: 'translateY(4px) scale(.98)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 200, easing: EASE });

    // How many versions of this change to ask for. It cycles rather than opening
    // a menu: four is the whole range, and a menu over someone else's page for
    // a number between one and four is more chrome than the number is worth.
    var want = Math.min(VAR_MAX, Math.max(1, m.variations || 1));
    var wantSlide = !!m.slider;
    var mult = c.querySelector('.mult:not(.slide-tog)');
    var slideTog = c.querySelector('.slide-tog');
    drawMult();
    drawSlide();
    function drawMult() {
      if (!mult) return;
      mult.className = 'mult' + (want > 1 ? ' on' : '');
      mult.textContent = want + '×';
      mult.setAttribute('aria-label', want === 1
        ? 'One version. Click for more.'
        : want + ' versions to choose between');
      mult.title = want === 1
        ? 'The agent makes one change. Click to ask for versions to choose between.'
        : 'The agent builds ' + want + ' versions and you pick one on the page.';
    }
    function drawSlide() {
      if (!slideTog) return;
      slideTog.className = 'mult slide-tog' + (wantSlide ? ' on' : '');
      slideTog.setAttribute('aria-pressed', wantSlide ? 'true' : 'false');
      slideTog.setAttribute('aria-label', wantSlide
        ? 'Slider on. The agent makes this numerically variable.'
        : 'Ask for a slider. The agent makes this numerically variable.');
      slideTog.title = wantSlide
        ? 'On — the agent wires a number you can scrub on the page. Click to turn off.'
        : 'Off — click to ask the agent for a continuous parameter (glow, depth, scale…).';
    }

    c.addEventListener('click', function (e) {
      var a = e.target.getAttribute && e.target.getAttribute('data-act');
      if (!a && e.target.closest) {
        var btn = e.target.closest('[data-act]');
        a = btn && btn.getAttribute('data-act');
      }
      if (a === 'mult') { cue('tick'); want = want >= VAR_MAX ? 1 : want + 1; drawMult(); return; }
      if (a === 'slide') { cue('tick'); wantSlide = !wantSlide; drawSlide(); return; }
      if (a === 'save') commit();
      if (a === 'cancel') { editing ? removeMark(m.id) : cancel(); if (editing) closeComposer(); }
    });
    ta.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { cancel(); }
      // Enter submits; Shift+Enter breaks the line.
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); }
    });
    // Escape abandons the edit; it never destroys a mark that already existed.
    function cancel() {
      if (editing) { m.comment = original; closeComposer(); }
      else { discard(m); closeComposer(); }
    }
    function commit() {
      if (!composer || composer.mark.id !== m.id) return;
      m.comment = ta.value.trim();
      // Committing nothing is discarding it by another route, and sounds like it.
      if (!m.comment && m.type !== 'remove') {
        if (editing) removeMark(m.id); else discard(m);
        closeComposer();
        return;
      }
      if (canVary(m)) {
        m.variations = want > 1 ? want : undefined;
        m.slider = wantSlide || undefined;
      }
      // Add, and the Enter in the field that means the same thing. Handing the
      // agent something to do is the one keystroke that answers.
      cue('tick');
      save(); closeComposer(); renderMarks(); renderIsland();
    }
  }
  /* Only a described change can be made several ways. A deletion has one
     outcome, and an inline text edit is the reviewer writing the answer
     themselves — there is nothing left to offer versions of. */
  function canVary(m) { return m.type === 'comment' || isPoint(m); }
  /* The composer's own scrollbar, over a textarea whose native one is
     suppressed. It appears only when there is somewhere to scroll, and it
     drags; grabbing the track jumps the thumb to the pointer. */
  function bindScrollbar(ta, bar, thumb) {
    if (!bar || !thumb) return;
    var MIN = 18;
    function sync() {
      var over = ta.scrollHeight - ta.clientHeight;
      if (over <= 1) { bar.classList.remove('on'); return; }
      bar.classList.add('on');
      var track = bar.clientHeight;
      var h = Math.max(MIN, Math.round(track * (ta.clientHeight / ta.scrollHeight)));
      thumb.style.height = h + 'px';
      thumb.style.top = Math.round((ta.scrollTop / over) * (track - h)) + 'px';
    }
    ta.addEventListener('scroll', sync);
    ta.addEventListener('input', sync);
    bar.addEventListener('pointerdown', function (e) {
      // The composer sits over a page Tailr does not own; a drag that starts
      // here belongs to the bar and to nothing underneath it.
      e.preventDefault(); e.stopPropagation();
      var track = bar.clientHeight, h = thumb.offsetHeight, span = track - h;
      var over = ta.scrollHeight - ta.clientHeight;
      if (span <= 0 || over <= 0) return;
      var box = bar.getBoundingClientRect();
      // Grabbing the thumb keeps the point under the pointer; grabbing the
      // track centres it there.
      var grab = e.target === thumb ? e.clientY - thumb.getBoundingClientRect().top : h / 2;
      function to(y) {
        var pos = Math.min(Math.max(0, y - box.top - grab), span);
        ta.scrollTop = (pos / span) * over;
        sync();
      }
      function up() {
        bar.classList.remove('grabbing');
        try { bar.releasePointerCapture(e.pointerId); } catch (err) {}
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
      }
      function move(ev) { to(ev.clientY); }
      bar.classList.add('grabbing');
      to(e.clientY);
      try { bar.setPointerCapture(e.pointerId); } catch (err) {}
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });
    sync();
  }

  /* A hidden mark has no element to sit on, so its composer opens in the middle
     of the viewport instead of being pinned to a place that isn't there. */
  function centerRect() {
    var top = Math.max(8, innerHeight / 2 - 96);
    return { left: Math.max(8, (innerWidth - 268) / 2), top: top, bottom: top, right: 0 };
  }
  function place(c, r) {
    var w = 268, gap = 8;
    var left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    var top = r.bottom + gap;
    if (top + 150 > innerHeight) top = Math.max(8, r.top - 150 - gap);
    // left/top, not transform: the entry animation animates transform and would
    // otherwise stomp the position, flashing the composer at the origin.
    c.style.left = left + 'px';
    c.style.top = top + 'px';
  }
  function closeComposer() {
    if (!composer) return;
    var back = composer.returnFocus;
    composer.el.remove(); composer = null;
    renderMarks();
    if (back && back.isConnected && typeof back.focus === 'function') {
      try { back.focus({ preventScroll: true }); } catch (e) {}
    }
  }
  function kindLabel(t) {
    return { comment: 'Comment', remove: 'Remove', text: 'Text', point: 'Spot', insert: 'Spot',
      choice: 'Version' }[t] || t;
  }
  function placeholderFor(t) {
    return { comment: 'What should change here?', remove: 'Why remove it? (optional)',
      point: 'What should happen here?', insert: 'What should happen here?' }[t] || '';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[<>&]/g, function (c) { return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]; }); }

  /* ── inline text editing ───────────────────────────────── */
  /* What a double-click means to edit is the element that owns the whole
     visible string. Requiring a childless element missed most of the real web:
     a heading with one bold word, a button with an icon, a link inside a list
     item — all have element children and all are plainly text. Inline children
     are part of the string; a block-level descendant means this is a container,
     not a sentence. */
  var BLOCK_SEL = 'address,article,aside,blockquote,canvas,dd,div,dl,dt,fieldset,figcaption,' +
    'figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,iframe,li,main,nav,ol,p,pre,section,' +
    'table,tbody,td,tfoot,th,thead,tr,ul,video';
  /* Elements that hold a string rather than a layout. Climbing into one is how
     a click on a letter-span — the shape text animations and i18n wrappers
     leave behind — reaches the heading it belongs to, while a click on a label
     inside a flex row stays on the label instead of swallowing the row. */
  var TEXT_TAG = /^(H1|H2|H3|H4|H5|H6|P|LI|DT|DD|TD|TH|CAPTION|FIGCAPTION|BLOCKQUOTE|LABEL|BUTTON|A|SUMMARY|LEGEND)$/;
  function textHost(el) {
    if (!el || el.nodeType !== 1 || isOurs(el)) return null;
    var node = el;
    for (var hops = 0; hops < 4; hops++) {
      var p = node.parentElement;
      if (!p || p === document.body || p === document.documentElement || isOurs(p)) break;
      // a pure wrapper adds no text of its own; a text tag owns the line
      var wrapper = p.textContent.trim() === node.textContent.trim();
      if (!wrapper && !TEXT_TAG.test(p.tagName)) break;
      if (p.querySelector(BLOCK_SEL)) break;
      node = p;
    }
    if (!node.textContent.trim()) return null;
    if (node.querySelector(BLOCK_SEL)) return null;
    return node;
  }

  function editText(el, existing) {
    // Re-opening an edit already in progress on this mark is a no-op, not a
    // second editor stacked on the first.
    if (textEdit && textEdit.mark.el === el) return;
    unpress();
    hideQuoteChip();
    closeTextEdit(false);
    closeComposer();

    var m = existing || markOn(el, 'text');
    var reopening = !!m;
    if (reopening) cue('page');
    var start;
    if (m) {
      // A reload puts the host's original string back. Put the staged after on
      // the element before editing so the reviewer sees what they already wrote,
      // and so Escape returns to that rather than wiping the mark.
      if (m.after != null && el.textContent !== m.after) el.textContent = m.after;
      start = el.textContent;
    } else {
      start = el.textContent;
      m = addMark('text', el, { before: start, after: start });
    }

    el.setAttribute('data-tailr-editing', '');
    el.contentEditable = 'true';
    // App-like pages routinely set user-select:none, which leaves a
    // contenteditable element with no caret and no way to type into it. Tailr
    // is a guest and does not restyle the page, so this is scoped to the
    // element being edited and put back exactly as it was when editing ends.
    var priorStyle = el.getAttribute('style');
    el.style.setProperty('user-select', 'text', 'important');
    el.style.setProperty('-webkit-user-select', 'text', 'important');
    // The mark's own ring already outlines what is being edited; the browser's
    // focus ring for a contenteditable would draw a second one over it.
    el.style.setProperty('outline', 'none', 'important');
    el.focus();
    var sel = getSelection(); sel.selectAllChildren(el);

    // A first edit needs no chrome — the text is the answer. Reopening one
    // does: Escape alone cannot both cancel the tweak and delete the mark, so
    // a small bar carries Delete (revert to the original) and Done.
    var bar = null;
    if (reopening) {
      bar = document.createElement('div');
      bar.className = 'text-bar';
      bar.innerHTML =
        '<span class="c-badge">' + pad(m.n) + '</span>' +
        '<button class="ghost" data-act="delete" type="button">Delete</button>' +
        '<button class="paper" data-act="done" type="button">Done</button>';
      placeTextBar(bar, el.getBoundingClientRect());
      layer.appendChild(bar);
      if (!reduced) bar.animate([{ opacity: 0, transform: 'translateY(4px) scale(.98)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 200, easing: EASE });
      bar.addEventListener('mousedown', function (e) {
        // Keep focus on the editable; a mousedown on Done would blur first and
        // commit before the click handler runs.
        e.preventDefault();
      });
      bar.addEventListener('click', function (e) {
        var a = e.target.getAttribute && e.target.getAttribute('data-act');
        if (a === 'done') { e.preventDefault(); closeTextEdit(true); }
        if (a === 'delete') { e.preventDefault(); dropTextEdit(); }
      });
    }

    textEdit = { mark: m, el: el, bar: bar, start: start, priorStyle: priorStyle, fresh: !reopening };
    renderMarks();

    function onBlur() {
      // Clicks on the bar are handled above and never blur-commit.
      closeTextEdit(true);
    }
    function onKey(e) {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        // Abandon this edit session: put the text back to how it began.
        el.textContent = start;
        closeTextEdit(false);
      }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeTextEdit(true); }
    }
    el.addEventListener('blur', onBlur);
    el.addEventListener('keydown', onKey);
    textEdit.onBlur = onBlur;
    textEdit.onKey = onKey;
  }

  function placeTextBar(bar, r) {
    var w = 168, gap = 8;
    var left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    var top = r.bottom + gap;
    if (top + 44 > innerHeight) top = Math.max(8, r.top - 44 - gap);
    // Called every frame while the bar is open; most frames nothing moved.
    var moved = false;
    if (bar.__l !== left) { bar.__l = left; bar.style.left = left + 'px'; moved = true; }
    if (bar.__t !== top) { bar.__t = top; bar.style.top = top + 'px'; moved = true; }
    return moved;
  }

  /** Finish an inline text edit. `keep` false abandons the session without
      writing a new after — Delete uses dropTextEdit to revert the original. */
  function closeTextEdit(keep) {
    if (!textEdit) return;
    var te = textEdit;
    var el = te.el;
    var m = te.mark;
    el.removeEventListener('blur', te.onBlur);
    el.removeEventListener('keydown', te.onKey);
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-tailr-editing');
    if (te.priorStyle === null) el.removeAttribute('style');
    else el.setAttribute('style', te.priorStyle);
    if (te.bar) te.bar.remove();
    textEdit = null;
    if (!keep) {
      el.textContent = te.start;
      // A brand-new mark that never left the original string is not a mark.
      // Quiet because this is the Escape/blur way out, and a key going down is
      // not something Tailr answers.
      if (te.start === m.before) { if (te.fresh) discard(m, true); else removeMark(m.id, true); }
      else { m.after = te.start; m.snippet = snippetOf(el); save(); renderMarks(); renderIsland(); }
      return;
    }
    m.after = el.textContent;
    // Done pressed on a string that never changed: the mark goes, and says so.
    if (m.after === m.before) { if (te.fresh) discard(m); else removeMark(m.id); }
    else { cue('tick'); m.snippet = snippetOf(el); save(); renderMarks(); renderIsland(); }
  }

  /** Delete an existing text mark from its reopen bar: restore the original. */
  function dropTextEdit() {
    if (!textEdit) return;
    var id = textEdit.mark.id;
    var te = textEdit;
    var el = te.el;
    el.removeEventListener('blur', te.onBlur);
    el.removeEventListener('keydown', te.onKey);
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-tailr-editing');
    if (te.priorStyle === null) el.removeAttribute('style');
    else el.setAttribute('style', te.priorStyle);
    if (te.bar) te.bar.remove();
    textEdit = null;
    // removeMark restores before onto the element.
    removeMark(id);
  }

  /* ── island ──────────────────────────────────────────────
     Built once and updated in place. Rebuilding the nodes re-fired the
     pointer events that caused the render, which is what made it flicker. */
  function staged() { return S.marks.filter(function (m) { return m.status !== 'served'; }); }

  var IS = null, leaveT = null, PX = 0, PY = 0, seenPointer = false;
  /* keydown/keyup, not the flag on the mouse event. macOS often delivers the
     move while Alt is held with altKey false, or not as mousemove at all, and
     trusting the flag disarmed the outline or left it on the first element. */
  var keyHeld = false, aimedX = NaN, aimedY = NaN;
  var CORNER_KEY = 'tailr:corner:' + location.origin;
  var drag = null, clickSuppressed = false;
  try { S.corner = localStorage.getItem(CORNER_KEY) || 'br'; } catch (e) { S.corner = 'br'; }

  function applyCorner() {
    island.className = 'island c-' + S.corner +
      (S.corner[0] === 't' ? ' top' : ' bottom') +
      (S.corner[1] === 'l' ? ' left' : ' right');
  }

  function bindDrag() {
    island.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      drag = { sx: e.clientX, sy: e.clientY, moved: false, samples: [], id: e.pointerId, captured: false };
    });
    island.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.sqrt(dx * dx + dy * dy) > 4) {
        drag.moved = true;
        island.classList.add('dragging');
        // Capture only once a drag is real. Capturing on pointerdown retargets
        // the click that follows to the island, so every button inside it dies.
        try { island.setPointerCapture(drag.id); drag.captured = true; } catch (err) {}
        if (S.expanded) { S.expanded = null; renderIsland(); }
      }
      if (!drag.moved) return;
      island.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      drag.samples.push({ t: performance.now(), x: e.clientX, y: e.clientY });
      if (drag.samples.length > 6) drag.samples.shift();
    });
    ['pointerup', 'pointercancel'].forEach(function (t) {
      island.addEventListener(t, function (e) {
        if (!drag) return;
        var d = drag; drag = null;
        if (d.captured) { try { island.releasePointerCapture(d.id); } catch (err) {} }
        if (!d.moved) { island.classList.remove('dragging'); return; }
        // a drag must never also fire Send
        clickSuppressed = true;
        setTimeout(function () { clickSuppressed = false; }, 0);

        // Throw it: project the release velocity forward, then snap to whichever
        // quadrant it would have landed in.
        var vx = 0, vy = 0;
        if (d.samples.length >= 2) {
          var a = d.samples[0], b = d.samples[d.samples.length - 1];
          var dt = Math.max(1, b.t - a.t);
          vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt;
        }
        var r = island.getBoundingClientRect();
        var cx = r.left + r.width / 2 + vx * 160;
        var cy = r.top + r.height / 2 + vy * 160;
        settle((cy < innerHeight / 2 ? 't' : 'b') + (cx < innerWidth / 2 ? 'l' : 'r'), r);
      });
    });
  }

  function settle(corner, fromRect) {
    var A = fromRect || island.getBoundingClientRect();
    cue('press');
    S.corner = corner;
    try { localStorage.setItem(CORNER_KEY, corner); } catch (e) {}
    island.style.transform = '';
    island.classList.remove('dragging');
    applyCorner();
    var B = island.getBoundingClientRect();
    if (reduced) return;
    island.animate(
      [{ transform: 'translate(' + (A.left - B.left) + 'px,' + (A.top - B.top) + 'px)' },
       { transform: 'translate(0,0)' }],
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }
  function notePointer(e) {
    if (!e || typeof e.clientX !== 'number') return;
    PX = e.clientX; PY = e.clientY; seenPointer = true;
  }
  /* elementFromPoint retargets a shadow hit to the host. Walk past anything
     Tailr painted so the outline tracks the page under the cursor. */
  function underPointer(x, y) {
    // The top element is nearly always the page's. The whole stack is a
    // deeper hit test, so it is only asked for when Tailr is what is on top.
    var top = document.elementFromPoint(x, y);
    if (!top || !isOurs(top)) return top || null;
    var list;
    try { list = document.elementsFromPoint(x, y); }
    catch (err) { list = null; }
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (!isOurs(list[i])) return list[i];
    return null;
  }
  function aim(x, y) {
    if (!S.armed || S.ending) return;
    aimedX = x; aimedY = y;
    var el = underPointer(x, y);
    if (el) S.hover = el;
  }

  var IS_live = null, lastAnnounce = '';
  function announce(msg) {
    if (!IS_live || msg === lastAnnounce) return;
    lastAnnounce = msg; IS_live.textContent = msg;
  }
  function buildIsland() {
    island.innerHTML = '';
    var agent = document.createElement('div');
    agent.className = 'pill agent'; agent.hidden = true;
    agent.innerHTML = '<div class="ainner"><div class="aico"></div><div class="body"></div></div>';
    var batch = document.createElement('div');
    batch.className = 'pill batch';
    batch.setAttribute('role', 'button');
    batch.innerHTML = '<div class="list"></div><div class="row"></div>';
    agent.setAttribute('role', 'status');
    var live = document.createElement('div');
    live.className = 'sr'; live.setAttribute('aria-live', 'polite');
    island.appendChild(agent);   // the agent pill sits to the LEFT
    island.appendChild(batch);
    island.appendChild(live);
    IS_live = live;
    // Focus opens the panel too, so the list is reachable without a pointer.
    island.addEventListener('focusin', function (e) {
      var p = e.target.closest && e.target.closest('[data-pill]');
      if (p) setExpanded(p.getAttribute('data-pill'));
      peek(e.target);
    });
    // Reaching a version — by pointer or by focus — shows it on the page. The
    // list rebuilds on state changes, so previewing only ever touches classes.
    island.addEventListener('pointerover', function (e) { peek(e.target); });
    island.addEventListener('pointerout', function (e) {
      if (e.target.closest && e.target.closest('.vt')) peek(null);
    });
    island.addEventListener('focusout', function (e) {
      if (e.target.closest && e.target.closest('.vt')) peek(null);
    });
    island.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && S.expanded) { e.stopPropagation(); setExpanded(null); island.blur(); return; }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // a version button is an ordinary button; let it fire its own click
      if (e.target.closest && e.target.closest('[data-act="pick"]')) return;
      var row = e.target.closest && e.target.closest('.li[data-act="edit"]');
      if (row) { e.preventDefault(); e.stopPropagation(); return editMark(row.getAttribute('data-id')); }
      var p = e.target.closest && e.target.closest('[data-pill]');
      if (!p) return;
      e.preventDefault(); e.stopPropagation();
      if (p.getAttribute('data-pill') === 'batch') islandClick({ target: p.querySelector('.row') || p });
      else setExpanded(S.expanded === 'agent' ? null : 'agent');
    });
    agent.setAttribute('data-pill', 'agent');
    batch.setAttribute('data-pill', 'batch');
    IS = { agent: agent, aico: agent.querySelector('.aico'), abody: agent.querySelector('.body'),
           batch: batch, list: batch.querySelector('.list'), row: batch.querySelector('.row') };
    bindHover(batch, 'batch'); bindHover(agent, 'agent');
    applyCorner(); bindDrag();
  }
  function bindHover(node, name) {
    node.addEventListener('pointerenter', function () {
      if (drag) return;
      clearTimeout(leaveT); setExpanded(name);
    });
    node.addEventListener('pointerleave', function () {
      // Confirm against real bounds: removing a row can fire leave while the
      // pointer is still over the pill, which used to snap it shut.
      clearTimeout(leaveT);
      leaveT = setTimeout(function () {
        if (S.expanded === name && !inside(node)) setExpanded(null);
      }, 140);
    });
  }
  /* Preview from the island. Every set on screen goes back to its chosen
     version and the one being reached for shows instead, so leaving a row never
     depends on catching the matching leave event. */
  function peek(target) {
    if (!S.sets.length) return;
    var t = target && target.closest && target.closest('.vt');
    var id = t && t.getAttribute('data-set');
    var i = t ? Number(t.getAttribute('data-i')) : 0;
    S.sets.forEach(function (s) { showVariant(s, s.id === id ? i : 0); });
    if (!IS) return;
    var tabs = IS.list.querySelectorAll('.vt');
    for (var k = 0; k < tabs.length; k++) tabs[k].classList.toggle('peek', tabs[k] === t);
    renderSets();
  }
  function inside(node) {
    var r = node.getBoundingClientRect();
    return PX >= r.left - 2 && PX <= r.right + 2 && PY >= r.top - 2 && PY <= r.bottom + 2;
  }
  function setExpanded(v) {
    if (S.ending || S.expanded === v) return;
    S.expanded = v; renderIsland();
  }

  function renderIsland() {
    if (!drawn) return;
    if (!IS) buildIsland();
    var count = staged().length;
    var undecided = S.sets.filter(function (s) { return s.choice == null; }).length +
      S.slides.filter(function (s) { return s.kept === undefined; }).length;
    var needsReload = !!(S.agent && S.agent.phase === 'done');
    var sig = [count, S.locked, S.armed, S.expanded, needsReload, S.teach, S.learn.welcomed, S.hush,
      S.cfg.tutorial,
      S.ending, S.dirty, S.app && S.app.target, S.cfg.modifier,
      S.agent ? S.agent.phase : '-', S.agent ? S.agent.served.length : 0,
      /* What each row draws, not merely which rows there are. Reopening a mark
         to change its note, its versions or its slider leaves the list the same
         length with every status where it was, and the panel would go on
         showing the old text underneath the composer that just changed it. */
      S.marks.map(function (m) {
        return m.id + m.status + '\u0001' + (m.comment || '') + '\u0001' + (m.after || '') +
          '\u0001' + (m.variations || '') + (m.slider ? 's' : '');
      }).join(','),
      S.sets.map(function (s) { return s.id + s.choice; }).join(','),
      S.slides.map(function (s) { return s.id + s.kept; }).join(',')].join('|');
    if (sig === renderIsland._sig) return;
    renderIsland._sig = sig;

    var b0 = IS.batch.getBoundingClientRect();
    var a0 = IS.agent.hidden ? null : IS.agent.getBoundingClientRect();

    // A set nobody has chosen between is unfinished work: the island cannot go
    // back to resting on it, or the versions sit in the source unmentioned.
    var dormant = count === 0 && !needsReload && !S.sets.length && !S.slides.length;
    var teaching = S.teach || (S.expanded === 'batch' && count === 0 && !S.sets.length && !S.slides.length);
    var welcoming = teaching && !S.learn.welcomed;
    // The dismiss belongs to the welcome, not to any one row state — a reviewer
    // arriving while a finished run is still on the server must still be able
    // to put the card away.
    var dismiss = welcoming ? '<button class="paper row-dismiss" data-act="gotit">Got it</button>' : '';
    // Being asked is not the same as having answered: the row only changes once
    // the session is actually on its way out. From then on the card above it
    // says everything the row would, so the row steps out of the way.
    var leaving = !!S.ending && S.ending !== 'confirm';
    IS.row.className = 'row' + (welcoming ? ' has-dismiss' : '') + (leaving ? ' gone' : '');
    if (leaving) {
      IS.row.innerHTML = '';
    } else if (dormant) {
      IS.row.innerHTML = dismiss +
        '<span class="dot ' + (S.armed ? 'live' : '') + '"></span>' +
        '<span class="hint">' + (S.armed ? 'Marking' : 'Hold ' + modLabel() + ' to mark') + '</span>';
    } else {
      var label = needsReload ? 'Needs reload'
        : S.locked ? 'Sent'
        : count === 0 ? (undecided === 1 ? 'Pick a value' : 'Pick values')
        : count === 1 ? 'Send' : 'Send batch';
      IS.row.innerHTML = dismiss +
        (count ? '<span class="count">' + count + '</span>' : '') +
        '<span class="send">' + label + '</span>' +
        (S.hush ? '<span class="hushed" title="Marks hidden">' + HIDDEN_ICON + '</span>' : '');
    }

    // Ending holds the panel open on its own: it is a question being asked, and
    // it must not close because the pointer wandered off the pill.
    var open = !!S.ending || (S.expanded === 'batch' && (count > 0 || S.sets.length > 0 || S.slides.length > 0)) || teaching;
    IS.batch.className = 'pill batch ' +
      // nothing staged but versions waiting: the pill is a prompt, not a Send
      (S.ending ? 'locked ending' : dormant ? 'dormant' : (needsReload || S.locked || count === 0) ? 'locked' : 'ready') +
      (open ? ' open' : '') + (teaching && !S.ending ? ' teaching' : '');
    IS.list.innerHTML = S.ending ? endingHtml()
      : teaching ? keyHtml(!S.learn.welcomed) + footerHtml()
      : open ? listHtml() + footerHtml(true) : '';

    if (S.agent && S.ending !== 'ended') {
      var wasHidden = IS.agent.hidden;
      IS.agent.hidden = false;
      // Rewriting this node restarts the CSS animation, so the spinner would
      // reset every time a mark came back. Only touch it when the phase changes.
      if (IS.aicoPhase !== S.agent.phase) {
        IS.aico.innerHTML = agentIcon(S.agent);
        IS.aicoPhase = S.agent.phase;
      }
      IS.abody.innerHTML = S.expanded === 'agent' ? agentBody(S.agent) : '';
      IS.agent.className = 'pill agent ' + S.agent.phase + (S.expanded === 'agent' ? ' open' : '');
      if (wasHidden) a0 = { width: 0, height: 38 };
    } else {
      IS.agent.hidden = true;
      IS.aicoPhase = null;
    }

    morph(IS.batch, b0);
    if (!IS.agent.hidden) morph(IS.agent, a0);

    /* Ending replaces the control that started it, so the reviewer who got here
       from the keyboard would otherwise be dropped back to the top of the page
       with a question open behind them. Land them on the safe answer. */
    if (S.ending !== renderIsland._phase) {
      renderIsland._phase = S.ending;
      if (S.ending === 'confirm') {
        announce('End this session? Cancel, or end session.');
        focusIn('[data-act="stay"]');
      } else if (S.ending === 'cleaning') {
        announce('Cleaning up. The agent is taking the versions it left out of your source.');
        focusIn('[data-act="quit-now"]');
      } else if (S.ending === 'ended') {
        announce('Tailr has ended.');
        focusIn('[data-act="dismiss"]');
      }
    }
  }
  function focusIn(sel) {
    var el = IS && IS.list.querySelector(sel);
    if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
  }

  /* one object, many shapes — measure, swap, animate both axes */
  function morph(el, from) {
    if (reduced || !from) return;
    // `from` was measured while the previous animation was still running, so a
    // re-hover mid-close resumes from the current shape rather than snapping.
    if (el.__anim) { el.__anim.cancel(); el.__anim = null; }
    if (el.__fades) { el.__fades.forEach(function (a) { a.cancel(); }); }
    var to = el.getBoundingClientRect();
    if (Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1) return;
    // Shorten the travel when the shape is already part-way there.
    var span = Math.max(Math.abs(to.width - from.width), Math.abs(to.height - from.height));
    var full = Math.max(to.width, from.width, to.height, from.height, 1);
    var dur = Math.max(140, Math.min(380, 380 * (span / full) + 140));
    el.__anim = el.animate(
      [{ width: from.width + 'px', height: from.height + 'px' },
       { width: to.width + 'px', height: to.height + 'px' }],
      { duration: dur, easing: EASE });
    el.__fades = [];
    var inner = el.querySelectorAll('.list, .body, .sfull, .smini');
    for (var i = 0; i < inner.length; i++) {
      if (!inner[i].firstChild) continue;
      el.__fades.push(inner[i].animate(
        [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 140, delay: Math.min(90, dur * 0.25), easing: EASE, fill: 'backwards' }));
    }
  }

  function agentIcon(a) {
    if (a.phase === 'working') return '<span class="loader"></span>';
    if (a.phase === 'done') return '<span class="ico ok">✓</span>';
    return '<span class="ico bad">!</span>';
  }
  function agentBody(a) {
    if (a.phase === 'working')
      return '<div class="btitle">Agent is working</div>' +
        '<div class="bmeta">' + a.served.length + ' of ' + a.total + ' applied</div>' +
        '<div class="bact"><button class="ghost" data-act="abandon">Cancel</button></div>';
    if (a.phase === 'done')
      return '<div class="btitle">' + a.total + (a.total === 1 ? ' change' : ' changes') + ' applied</div>' +
        '<div class="bmeta">Reload to see them.</div>' +
        '<div class="bact"><button class="paper" data-act="reload">Reload</button></div>';
    return '<div class="btitle bad">Returned incomplete</div>' +
      '<div class="bmeta">' + (a.error ? esc(a.error) + ' ' : '') +
        a.served.length + ' of ' + a.total + ' applied.' + (a.error ? '' : ' Check your agent session.') + '</div>' +
      '<div class="bact"><button class="paper" data-act="resend">Re-send ' + (a.total - a.served.length) + '</button></div>';
  }
  /* The gestures are only usable while Alt is held, so the moment Alt goes down
     with nothing yet marked is the honest place to teach them. It lives in the
     island because a modal over an application Tailr does not own would break
     the one rule the whole design rests on. */
  function keyHtml(welcome) {
    var rows = [
      ['Click', 'Comment on an element'],
      ['Right-click', 'Remove an element'],
      ['Double-click', 'Edit text'],
      [SHIFT + ' Click', 'Comment on a spot']
    ];
    // ⌘H hides the browser on a Mac before the page ever hears it.
    if (!(MAC && S.cfg.modifier === 'meta')) rows.push(['H', 'Hide or show marks']);
    var h = '<div class="teach">';
    if (welcome) {
      h += '<div class="t-head">Mark up this page</div>' +
           '<div class="t-sub">Hold ' + modLabel() + ' and click anything that should change, ' +
           'then send the batch to your agent.</div>';
    }
    h += '<div class="t-when">While ' + modLabel() + ' is held</div><dl class="t-key">';
    rows.forEach(function (r) {
      h += '<div class="t-row"><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>';
    });
    // The one gesture that needs no key, so it is listed apart from the ones that do.
    h += '</dl><div class="t-when t-also">Without it</div><dl class="t-key">' +
      '<div class="t-row"><dt>Select text</dt><dd>Comment on those words</dd></div></dl>';
    return h + '</div>';
  }

  /* The way out. It sits under the panel rather than on the pill: leaving is
     never the thing a reviewer is reaching for, and a control that ends the
     session has no business being one pixel from the one that sends a batch. */
  function footerHtml(marks) {
    return '<div class="pfoot">' +
      (marks ? '<button class="ghost" data-act="hush">' + (S.hush ? 'Show marks' : 'Hide marks') + '</button>' : '') +
      '<button class="ghost" data-act="quit">End session</button></div>';
  }

  function endingHtml() {
    var h = '<div class="teach">';
    if (S.ending === 'confirm') {
      var unsent = staged().filter(function (m) { return m.type !== 'choice'; }).length;
      var work = cleanupWork();
      h += '<div class="t-head">End this session?</div><div class="qlist">';
      if (unsent) {
        h += '<div class="qli bad">' + unsent + (unsent === 1 ? ' mark you have not sent' : ' marks you have not sent') +
             ' will be discarded.</div>';
      }
      if (work) {
        h += '<div class="qli">Tailr hands the agent one last batch to take the ' +
             leftBehindNoun() + ' it left out of your source.</div>';
      }
      h += '<div class="qli">' + (S.app && S.app.spawned
        ? 'Tailr stops, and the dev server it started stops with it.'
        : 'Tailr stops proxying. Your app keeps running at ' +
          esc((S.app && S.app.target) || 'its own address') + '.') + '</div>';
      h += '<div class="qli">Everything Tailr keeps in this browser is cleared.</div>';
      h += '</div><div class="bact"><button class="ghost" data-act="stay">Cancel</button>' +
           '<button class="paper" data-act="quit-go">End session</button></div>';
    } else if (S.ending === 'cleaning') {
      h += '<div class="t-head">Cleaning up</div>' +
           '<div class="t-sub">The agent is taking the ' + (S.leftBehind || 'versions') +
           ' it left out of your source. ' +
           (S.agent ? S.agent.served.length + ' of ' + S.agent.total + ' done.' : '') + '</div>' +
           '<div class="bact"><button class="ghost" data-act="quit-now">End anyway</button></div>';
    } else if (S.ending === 'ending') {
      h += '<div class="t-head">Ending…</div>';
    } else {
      h += '<div class="t-head">Tailr has ended</div>';
      h += '<div class="t-sub">' + (S.dirty
        ? 'The cleanup did not finish, so the ' + (S.leftBehind || 'versions') +
          ' may still be guarded in your source — ask your agent to take out what Tailr left. '
        : '') + (S.app && S.app.spawned
        ? 'The dev server Tailr started has stopped too.'
        : 'Your app is still running at ' + esc((S.app && S.app.target) || 'its own address') + '.') +
        '</div><div class="bact">';
      if (!(S.app && S.app.spawned) && S.app && S.app.target) {
        h += '<button class="ghost" data-act="dismiss">Dismiss</button>' +
             '<button class="paper" data-act="goto">Go to the app</button>';
      } else {
        h += '<button class="paper" data-act="dismiss">Dismiss</button>';
      }
      h += '</div>';
    }
    return h + '</div>';
  }

  function listHtml() {
    var byRoute = {}, hid = [];
    staged().forEach(function (m) {
      if (m.status === 'hidden') hid.push(m);
      else (byRoute[m.route] = byRoute[m.route] || []).push(m);
    });
    var h = '';
    if (S.storageFailed) {
      h += '<div class="grp bad note">Not being saved — this browser is blocking site data. ' +
           'Send before you reload.</div>';
    }
    if (S.sets.length) {
      h += '<div class="grp note">Versions — keep one</div>';
      S.sets.forEach(function (s) { h += setRowHtml(s); });
    }
    if (S.slides.length) {
      h += '<div class="grp note">Sliders — keep a value</div>';
      S.slides.forEach(function (s) { h += slideRowHtml(s); });
    }
    /* A route header earns its line by telling routes apart. Every mark on the
       page being looked at, under nothing else, needs no header to say so. */
    var routes = Object.keys(byRoute);
    var headed = routes.length > 1 || S.sets.length || S.slides.length ||
      (routes.length === 1 && routes[0] !== routeKey());
    routes.forEach(function (r) {
      if (headed) h += '<div class="grp">' + esc(r) + '</div>';
      byRoute[r].forEach(function (m) { h += rowHtml(m, false); });
    });
    /* Last, and stated rather than warned about: the element is off screen,
       which costs the mark its badge and nothing else. */
    if (hid.length) {
      h += '<div class="grp note">Hidden — not on screen. Open one to edit it.</div>';
      hid.forEach(function (m) { h += rowHtml(m, true); });
    }
    return h;
  }
  /* The pill on the page is small enough not to cover what it labels, which
     leaves it under the minimum target size and out of the tab order. This row
     is its equivalent: the same versions, named rather than hovered, reachable
     from the keyboard, and the only place a set can be turned down entirely. */
  function setRowHtml(s) {
    return '<div class="li vli">' +
      '<span class="li-n">' + esc(s.ref) + '</span>' +
      '<span class="li-a">' + esc(s.address) + '</span>' +
      '<span class="vtabs">' + tabsHtml(s, 'vt', true) + '</span>' +
      '<button class="li-x' + (s.choice === 0 ? ' on' : '') + '" data-act="pick" data-set="' + s.id +
      '" data-i="0" title="Keep none of them" aria-label="Keep none of the versions of ' +
      esc(s.ref) + '">×</button></div>';
  }
  /* The row carries what the pill on the page carries, plus the one thing the
     page deliberately leaves out: turning the slider down altogether, which
     lives here for the same reason a version set's × does. */
  function slideRowHtml(s) {
    var showing = s.showing != null ? s.showing : (typeof s.kept === 'number' ? s.kept : s.value);
    return '<div class="li sli">' +
      '<span class="li-n">' + esc(s.ref) + '</span>' +
      '<span class="li-a' + (s.label ? ' lab' : '') + '">' + esc(s.label || s.address) + '</span>' +
      '<span class="slide-row-val">' + esc(formatSlide(s, showing)) + '</span>' +
      '<button class="slide-keep' + (typeof s.kept === 'number' && s.kept === showing ? ' on' : '') +
      '" data-act="keep-slide" data-slide="' + s.id + '" type="button">Keep</button>' +
      '<button class="slide-reset" data-act="reset-slide" data-slide="' + s.id +
      '" type="button" title="Reset to default" aria-label="Reset slider ' +
      esc(s.ref) + ' to default">' + RESET_ICON + '</button>' +
      '<button class="li-x' + (s.kept === null ? ' on' : '') + '" data-act="drop-slide" data-slide="' +
      s.id + '" title="Keep none of it" aria-label="Discard the slider on ' +
      esc(s.ref) + '">×</button></div>';
  }
  /* `hidden` is a fact about the element, not a problem with the mark. The row
     is dimmed because there is no badge on the page to match it to, and for no
     other reason. */
  function rowHtml(m, hidden) {
    var text = m.type === 'text' ? '“' + esc(m.before) + '” → “' + esc(m.after) + '”' : esc(m.comment || m.snippet);
    // The words a comment is about lead it, set apart the way the composer sets them.
    var quote = m.quote ? '<q>' + esc(flat(m.quote)) + '</q>' : '';
    var title = (m.quote ? '“' + esc(flat(m.quote)) + '” ' : '') + text;
    // The on-page badge is deliberately small so it never covers what it labels,
    // which leaves it under the minimum target size. The row is its equivalent —
    // and the only route to editing a mark without a pointer.
    // A choice has no comment of its own to reopen: the version pill above it in
    // this same list is where it is changed, and the × is how it is dropped.
    // An inline text edit is the one thing a hidden element really does block —
    // the reviewer types into the element, so there has to be one to type into.
    var editable = m.type !== 'choice' && m.route === routeKey() &&
      (isPoint(m) || (m.el && m.el.isConnected) || (hidden && m.type !== 'text'));
    var attrs = editable
      ? ' role="button" tabindex="0" data-act="edit" data-id="' + m.id + '" title="Edit mark ' + pad(m.n) + '"'
      : '';
    var flags = (m.variations > 1 ? '<span class="li-v">' + m.variations + '×</span>' : '') +
      // The same mark as the composer's toggle that asked for it, named for
      // anyone not looking.
      (m.slider ? '<span class="li-v ico" title="Slider">' + SLIDER_ICON +
        '<span class="sr">slider</span></span>' : '');
    return '<div class="li' + (hidden ? ' dim' : '') + (editable ? ' editable' : '') + '"' + attrs + '>' +
      '<span class="li-n ' + m.type + '">' + pad(m.n) + '</span>' +
      '<span class="li-k">' + kindLabel(m.type) + '</span>' +
      // A spot's address is its route, which the header above already names.
      '<span class="li-a">' + (isPoint(m) ? '' : esc(m.address)) + '</span>' +
      '<span class="li-c" title="' + title.replace(/"/g, '&quot;') + '">' + quote + text + '</span>' +
      (flags ? '<span class="li-f">' + flags + '</span>' : '') +
      '<button class="li-x" data-act="drop" data-id="' + m.id +
      '" aria-label="Remove mark ' + pad(m.n) + '">×</button></div>';
  }

  /* ── send flow ─────────────────────────────────────────── */
  function send() {
    var batch = staged();
    if (!batch.length || S.locked) return;
    S.locked = true;
    learned('sent');
    S.agent = { phase: 'working', served: [], total: batch.length };
    S.expanded = null;
    cue('bloom');
    renderIsland();
    try {
      window.__tailr.transport.send(payload(batch));
    } catch (e) {
      // The bridge is the one thing Tailr cannot see inside. If handing off
      // throws, say so immediately rather than locking on a run that never began.
      S.agent.error = 'Tailr could not reach the agent bridge.';
      finish(false);
    }
  }
  function payload(batch) {
    return {
      origin: location.origin,
      sentAt: new Date().toISOString(),
      marks: batch.map(function (m) {
        return { ref: pad(m.n), type: m.type, route: m.route, address: m.address,
          selector: m.selector, element: m.snippet, comment: m.comment,
          before: m.before, after: m.after, x: m.x, y: m.y,
          variations: m.variations > 1 ? m.variations : undefined,
          slider: m.slider || undefined,
          variantOf: m.variantOf, variant: m.variant, label: m.label,
          sliderOf: m.sliderOf, value: m.value,
          quote: m.quote ? flat(m.quote) : undefined };
      })
    };
  }
  /* Idempotent: the bridge replays the full served list on every update, so
     this must be safe to call repeatedly with the same ref. */
  function served(ref) {
    var m = S.marks.find(function (x) { return pad(x.n) === ref; });
    if (!m || m.status === 'served') return;
    m.status = 'served';
    // The versions have been settled in the source, so the switch that chose
    // between them is not a thing on this page any more.
    if (m.type === 'choice') {
      if (m.setId) dropSet(m.setId);
      if (m.sliderOf) {
        var sl = S.slides.find(function (x) { return x.ref === m.sliderOf; });
        if (sl) dropSlide(sl.id);
      }
    }
    if (S.agent && S.agent.served.indexOf(ref) === -1) S.agent.served.push(ref);
    /* No cue for one mark landing. The marks empty out on screen as they go,
       and the run closing is the moment worth hearing. */
    save(); renderMarks(); renderIsland();
  }
  /* ── ending the session ────────────────────────────────────
     The reviewer has no terminal, so the only way out of Tailr that exists for
     them is this one. Leaving has to take Tailr's own residue with it: the
     versions still guarded in their source, the switches on the page, what is
     in this browser, and the process in front of their dev server. */
  function undecided() { return S.sets.filter(function (s) { return s.choice == null; }); }
  function undecidedSlides() { return S.slides.filter(function (s) { return s.kept === undefined; }); }
  function cleanupWork() {
    return staged().filter(function (m) { return m.type === 'choice'; }).length +
      undecided().length + undecidedSlides().length;
  }

  /* What that cleanup is for, in the reviewer's words. Versions and sliders are
     both scaffolding the agent was asked to build, and both come out the same
     way — but a card that says "versions" to someone who only ever asked for a
     slider is describing a session they did not have. */
  function leftBehindNoun() {
    var choices = staged().filter(function (m) { return m.type === 'choice'; });
    var v = undecided().length + choices.filter(function (m) { return m.variantOf; }).length;
    var s = undecidedSlides().length + choices.filter(function (m) { return m.sliderOf; }).length;
    if (!v && !s) return null;
    if (v && s) return (v === 1 ? 'version' : 'versions') + ' and ' + (s === 1 ? 'slider' : 'sliders');
    if (s) return s === 1 ? 'slider' : 'sliders';
    return v === 1 ? 'version' : 'versions';
  }

  function endSession() {
    // Versions nobody chose between, and sliders nobody kept a value on, are
    // switches sitting in the source. Ending is the last chance to say what
    // happens to them, and the only answer Tailr can give on the reviewer's
    // behalf without guessing is: take them all out.
    undecided().forEach(function (s) { choose(s.id, 0); });
    undecidedSlides().forEach(function (s) { keepSlide(s.id, null); });
    var batch = staged().filter(function (m) { return m.type === 'choice'; });
    // shutdown() empties the lists this is read from, and the card that reports
    // an unfinished cleanup renders after that. Name it while it can be named.
    S.leftBehind = leftBehindNoun();
    if (!batch.length || S.locked) {
      // A run already open means the batch cannot be handed over. Say so on the
      // way out rather than quietly leaving the guards behind.
      return quit(batch.length > 0);
    }
    S.ending = 'cleaning';
    S.locked = true;
    S.agent = { phase: 'working', served: [], total: batch.length };
    renderIsland();
    try { window.__tailr.transport.send(payload(batch)); }
    catch (e) { quit(true); }
  }

  /** Tell the server to go. Whatever happens next, this page is done. */
  function quit(dirty) {
    S.dirty = !!dirty;
    S.ending = 'ending';
    renderIsland();
    try { window.__tailr.transport.exit(); }
    catch (e) { shutdown(); }
  }

  /** Tailr, off the page and out of this browser. */
  function shutdown(app) {
    if (app) S.app = app;
    if (S.ending === 'ended') return;
    closeComposer();
    closeTextEdit(false);
    S.latched = false; arm(false);
    if (reconcileTimer) { clearInterval(reconcileTimer); reconcileTimer = null; }
    S.sets.forEach(function (s) { document.documentElement.removeAttribute(varAttr(s.ref)); });
    S.slides.forEach(function (s) { document.documentElement.removeAttribute(slideAttr(s.ref)); });
    S.ending = 'ended';
    S.marks = []; S.sets = []; S.slides = []; S.seq = 1; S.sessionId = null; S.agent = null; S.locked = false; S.expanded = null;
    hush(false);
    try {
      localStorage.removeItem(ORIGIN_KEY);
      localStorage.removeItem(LEARN_KEY);
      localStorage.removeItem(CORNER_KEY);
    } catch (e) {}
    renderMarks(); renderIsland();
  }

  function syncVariants(variants) {
    if (!variants) return;
    Object.keys(variants).forEach(function (ref) {
      var v = variants[ref];
      var labels = (v && v.labels) || [];
      if (labels.length > 1) addSet(ref, labels, v.selector);
    });
  }
  function syncSliders(sliders) {
    if (!sliders) return;
    Object.keys(sliders).forEach(function (ref) {
      var v = sliders[ref];
      if (v && v.min != null && v.max != null) addSlide(ref, v);
    });
  }
  function abandon() {
    // Nothing guarantees the agent ever answers. The user must always be able
    // to take their batch back rather than sit in a permanent locked state.
    S.agent = null; S.locked = false; S.expanded = null;
    S.marks.forEach(function (m) { if (m.status !== 'served') m.status = 'staged'; });
    save(); renderMarks(); renderIsland();
  }
  function finish(ok) {
    if (!S.agent) return;
    S.agent.phase = ok ? 'done' : 'failed';
    cue(ok ? 'success' : 'error');
    S.locked = !ok ? false : true;
    if (!ok) S.marks.forEach(function (m) { if (m.status === 'served') return; m.status = 'staged'; });
    // The last batch of a session is the cleanup one. There is nothing to
    // reload into afterwards — the reviewer is leaving.
    if (S.ending === 'cleaning') return quit(!ok);
    renderIsland();
  }

  /* ── events ────────────────────────────────────────────── */
  /* Where a keystroke is actually going. A caret owns the keyboard: Tailr's
     verbs are bare letters and it walks the tree with the arrows, so anything
     typed into a field — the app's own, or the one Tailr opens to edit text in
     place — is typing and never a shortcut. composedPath is what sees the field
     itself when the app keeps it inside a component of its own. */
  var NOT_TEXT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;
  var TEXT_ROLE = /^(textbox|searchbox|combobox)$/;
  function field(e) {
    var el = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === 'INPUT') return NOT_TEXT.test((el.type || 'text').toLowerCase()) ? null : el;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return el;
    if (el.isContentEditable) return el;
    return TEXT_ROLE.test((el.getAttribute('role') || '').toLowerCase()) ? el : null;
  }
  function onKeyDown(e) {
    var into = field(e);
    if (isModKey(e)) {
      // Holding the key must not also reach the OS: Alt focuses the menu bar on
      // Windows and Linux, and the Windows key opens the Start menu. This is the
      // bare modifier's own keydown, so combinations through it still work.
      e.preventDefault();
      /* Windows and Linux repeat a held modifier. A repeat is the same press,
         not a second tap: counting it latched the mode half a second into an
         ordinary hold, and re-armed (re-scanning the page for modals) on every
         one. */
      if (e.repeat) return;
      keyHeld = true;
      if (!S.latched) arm(true);
      if (seenPointer) aim(PX, PY);
      wake();
      var now = Date.now();
      if (now - (onKeyDown._t || 0) < 320) { S.latched = true; arm(true); }
      onKeyDown._t = now;
    }
    // Escape still reaches Tailr from a field of the app's — it is never
    // swallowed, so the field answers it too. Tailr's own inline editor is the
    // exception: it answers Escape by putting the text back, and one press
    // should not also drop the mode the reviewer was editing from.
    if (e.key === 'Escape' && !(into && into.closest('[data-tailr-editing]'))) {
      if (quoteChip) hideQuoteChip();
      else if (composer) {
        if (composer.editing) composer.mark.comment = composer.original;
        else discard(composer.mark);
        closeComposer();
      }
      // Escape backs out of the question, never out of the answer: once the
      // session is actually going there is nothing left to cancel.
      else if (S.ending === 'confirm') { S.ending = null; renderIsland(); }
      else if (S.latched) { S.latched = false; arm(false); }
      else if (S.expanded) { S.expanded = null; renderIsland(); }
    }
    // H with the key held, or alone once the mode is latched. By code, because
    // Alt turns the letter into another one on a Mac.
    if (e.code === 'KeyH' && !e.repeat && (S.latched || keyHeld || modDown(e)) &&
        !composer && !textEdit && !into && !S.ending) {
      e.preventDefault();
      hush(!S.hush);
      return;
    }
    if (!S.latched || composer || textEdit || into) return;
    // latched-mode verbs + structural walking
    var el = S.hover;
    if (!el) return;
    var k = e.key.toLowerCase();
    if (k === 'arrowup' && el.parentElement && !isOurs(el.parentElement)) { S.hover = el.parentElement; e.preventDefault(); }
    if (k === 'arrowdown' && el.firstElementChild) { S.hover = el.firstElementChild; e.preventDefault(); }
    if (k === 'arrowright' && el.nextElementSibling) { S.hover = el.nextElementSibling; e.preventDefault(); }
    if (k === 'arrowleft' && el.previousElementSibling) { S.hover = el.previousElementSibling; e.preventDefault(); }
    if (S.hover !== el) wake();
    if (k === 'c') {
      e.preventDefault();
      var existing = markOn(el, 'comment');
      if (existing) openComposer(existing, el.getBoundingClientRect(), true);
      else openComposer(addMark('comment', el), el.getBoundingClientRect());
    }
    if (k === 'r') { e.preventDefault(); addMark('remove', el); }
    if (k === 'e') {
      e.preventDefault();
      var h = textHost(el);
      if (h) editText(h);
    }
  }
  function onKeyUp(e) {
    if (isModKey(e)) {
      e.preventDefault();
      keyHeld = false;
      // Released before mouseup: that press is not a mark.
      if (press) press.armed = false;
      if (!S.latched) arm(false);
    }
    if (e.key === 'Shift') hideGhost();
  }
  /* The pointer is recorded here and hit-tested once per frame, in tick.
     mousemove and pointermove both land here for the same motion, and a fast
     mouse delivers several of each between two frames; testing on every one
     of them was most of what holding the key cost. */
  function onMove(e) {
    notePointer(e);
    var down = modDown(e) || keyHeld || S.latched;
    if (down && !S.armed) arm(true);
    else if (!down && S.armed && !S.latched) arm(false);
    if (!S.armed) return;
    if ((modDown(e) || keyHeld) && e.shiftKey) { updateGhost(e.clientX, e.clientY); showHover(false); return; }
    showHover(true);
    hideGhost();
    // Asked again next frame even at the same point: a move can be the
    // browser re-reporting a still pointer after the page scrolled under it.
    aimedX = NaN;
    wake();
  }
  function showHover(on) {
    var v = on ? '' : '0';
    if (hoverEl.style.opacity !== v) hoverEl.style.opacity = v;
  }
  /* Arming derives from the event's own modifier state, not only from a keydown we
     happened to see. A focus change, a swallowed keydown, or a synthetic click
     must never leave a gesture unrecognised. */
  function guard(e) {
    // The mouse event often arrives without the modifier flag while the key is
    // still down. keyHeld is cleared on keyup and on blur, so a click after
    // the key is released is the host app's again.
    var live = (modDown(e) || keyHeld || S.latched) && !S.ending;
    if (S.armed !== live) arm(live);
    if (!live || isOurs(e.target)) return false;
    e.preventDefault(); e.stopPropagation(); return true;
  }
  function targetAt(e) {
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (el && !isOurs(el)) return el;
    return (S.hover && S.hover.isConnected) ? S.hover : e.target;
  }
  /* The press that armed, so mouseup can still mark when the click event
     never arrives. Chromium on macOS does that for Alt-click: mousedown and
     mouseup fire, click often does not, and the same chord is sometimes
     delivered as contextmenu. Until one of those landed, nothing stuck. */
  var press = null;
  function onDown(e) {
    upNoted = false;
    if (!guard(e)) { press = null; return; }
    press = { x: e.clientX, y: e.clientY, button: e.button, armed: true };
    // The outline takes the press at once. On text the note waits to learn
    // whether this is a double-click, and this is what says it registered.
    if (e.button === 0 && !hoverEl.classList.contains('press')) { hoverEl.classList.add('press'); wake(); }
  }
  function unpress() {
    if (!hoverEl.classList.contains('press')) return;
    hoverEl.classList.remove('press');
    wake();
  }
  function onUp(e) {
    var p = press;
    press = null;
    if (!p || e.button !== 0 || p.button !== 0) return unpress();
    if (Math.abs(e.clientX - p.x) > 5 || Math.abs(e.clientY - p.y) > 5) return unpress();
    if (S.ending || isOurs(e.target)) return unpress();
    // mouseup can omit altKey even when the mousedown had it. The press is
    // the record of the chord; keyup clears it if they let go first.
    if (!p.armed && !modDown(e) && !S.latched) return unpress();
    e.preventDefault();
    e.stopPropagation();
    note(e);
    upNoted = true;
  }
  function onCtx(e) {
    if (!guard(e)) return;
    /* A primary Alt-click can arrive here instead of as click. That is still
       a comment — mouseup places it. Only a real secondary click deletes. */
    var secondary = e.button === 2 || (e.button === 0 && e.ctrlKey && mod().prop !== 'ctrlKey');
    if (!secondary) return;
    var rel = targetAt(e);
    var existing = S.marks.find(function (m) {
      return m.type === 'remove' && m.el === rel && m.status !== 'served';
    });
    if (existing) removeMark(existing.id); else addMark('remove', rel);
  }
  function onAux(e) {
    if (!guard(e)) return;
    if (e.button !== 1) return;
    // hidden alias for the same mark — a shortcut for anyone with a middle button,
    // never taught, because Shift-click already reaches every pointing device
    placePoint(e);
  }
  /* A double-click also delivers two single clicks. Hold the comment briefly so
     a dblclick on the same target wins instead of stacking marks. */
  var clickTimer = null;
  /* A mark anchored to a place rather than a thing. Whether the reviewer wants
     something new there or is just noting the spot is carried by what they
     write, not by which gesture they used. */
  function placePoint(e) {
    hideGhost();
    var m = addMark('point', null, spotAt(e.clientX, e.clientY));
    openComposer(m, spotRect(m));
  }

  /* mouseup and click both report one press. The second one, a millisecond
     later and at the same point, must not start a second note. A click
     somewhere else is a new gesture even when it lands inside that window. */
  var notedAt = 0, notedX = 0, notedY = 0, upNoted = false;
  function onClick(e) {
    if (e.button !== 0) return;
    if (!guard(e)) return;
    /* The press its mouseup already answered. Telling the two apart by time
       held only while answering took nothing; a note that opens on the press
       does real work first, and its own click arrived late enough to look
       like a second gesture and replace it. */
    if (upNoted && e.clientX === notedX && e.clientY === notedY) { upNoted = false; return; }
    upNoted = false;
    note(e);
  }
  function note(e) {
    var now = Date.now();
    if (now - notedAt < 40 && e.clientX === notedX && e.clientY === notedY) return;
    notedAt = now;
    notedX = e.clientX;
    notedY = e.clientY;
    var el = targetAt(e);
    if (composer) {
      var ta = composer.el.querySelector('textarea');
      var typed = !!(ta && ta.value.trim());
      // The second press of a double-click on something with no text to edit.
      // The note the first press opened is still the one being asked for.
      if (e.detail > 1 && !composer.editing && !typed && composer.mark.el === el) return;
      /* An empty composer is not a note they finished. Committing it here
         deleted the mark and swallowed the click, which is why the first
         one never seemed to stick. A note they actually wrote still commits
         and stays; this click is then done. */
      if (composer.editing || typed) {
        composer.commit();
        return;
      }
      var lost = composer.mark;
      closeComposer();
      discard(lost, true);
    }
    if (textEdit) { closeTextEdit(true); return; }
    if (e.shiftKey) {
      placePoint(e);
      return;
    }
    var rect = el.getBoundingClientRect();
    clearTimeout(clickTimer);
    clickTimer = null;
    function open() {
      clickTimer = null;
      var existing = markOn(el, 'comment');
      if (existing) openComposer(existing, rect, true);
      else openComposer(addMark('comment', el), rect);
    }
    /* A double-click on text edits it in place, so a click on text waits a
       beat to learn whether it was the first half of one; the pressed outline
       says it landed in the meantime. On anything else a double-click has
       nothing to mean, and the note opens on the press itself. */
    if (textHost(el)) clickTimer = setTimeout(open, 260);
    else open();
  }
  function onDbl(e) {
    if (!guard(e)) return;
    var host = textHost(targetAt(e));
    // Nothing here is a string — a container, an image, a gap between blocks.
    // Leave the pending click alone so the gesture still lands as a comment
    // rather than being answered with nothing at all.
    if (!host) return;
    clearTimeout(clickTimer); clickTimer = null;
    // An element that already carries a text mark is reopened, not stacked.
    editText(host);
  }

  function editMark(id) {
    var m = S.marks.find(function (x) { return x.id === id; });
    if (!m || m.status === 'served') return;
    setExpanded(null);
    if (m.type === 'text') {
      if (m.el && m.el.isConnected) reveal(m.el, function () { editText(m.el, m); });
      return;
    }
    var open = function () { openComposer(m, markRect(m), true); };
    if (!isPoint(m) && m.el && m.el.isConnected) reveal(m.el, open);
    else open();
  }
  /* Bring an element into view, then act on it. One already on screen is
     acted on at once; waiting out a scroll that is not going to happen was a
     third of a second on every row. One that has to travel is acted on when
     the scroll lands, so the composer opens on the element where it ended up
     rather than where it was mid-flight. */
  function reveal(el, then) {
    var r = el.getBoundingClientRect();
    if (r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth) return then();
    if (reduced) { el.scrollIntoView({ block: 'center' }); return then(); }
    var done = false, timer;
    function go() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('scrollend', go, true);
      then();
    }
    addEventListener('scrollend', go, true);
    // A browser without scrollend, or a scroll that had nowhere to go.
    timer = setTimeout(go, 700);
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* island interaction */
  function islandClick(e) {
    if (clickSuppressed) return;
    var b = e.target.closest && e.target.closest('[data-act]');
    if (b) {
      e.stopPropagation();
      var a = b.getAttribute('data-act');
      if (a === 'drop') { clearTimeout(leaveT); removeMark(b.getAttribute('data-id')); }
      if (a === 'edit') editMark(b.getAttribute('data-id'));
      if (a === 'pick') { clearTimeout(leaveT); choose(b.getAttribute('data-set'), Number(b.getAttribute('data-i'))); }
      if (a === 'keep-slide') {
        clearTimeout(leaveT);
        var ks = slideFor(b.getAttribute('data-slide'));
        keepSlide(b.getAttribute('data-slide'), ks ? ks.showing : null);
      }
      if (a === 'drop-slide') { clearTimeout(leaveT); keepSlide(b.getAttribute('data-slide'), null); }
      if (a === 'reset-slide') { clearTimeout(leaveT); resetSlide(b.getAttribute('data-slide')); }
      if (a === 'open-slide') { clearTimeout(leaveT); openSlide(b.getAttribute('data-slide')); }
      /* Anything that leaves the page takes its own sound with it, so the two
         that navigate get a short one that finishes before the unload does. */
      if (a === 'reload') { cue('release'); location.reload(); }
      if (a === 'resend') { cue('bloom'); S.agent = null; S.locked = false; renderIsland(); }
      if (a === 'abandon') { cue('page'); abandon(); }
      if (a === 'gotit') { cue('release'); learned('welcomed'); S.teach = false; S.expanded = null; renderIsland(); }
      if (a === 'hush') { clearTimeout(leaveT); hush(!S.hush); }
      if (a === 'quit') { cue('scan'); S.ending = 'confirm'; renderIsland(); }
      if (a === 'stay') { cue('release'); S.ending = null; renderIsland(); }
      if (a === 'quit-go') { cue('tick'); endSession(); }
      if (a === 'quit-now') { cue('tick'); quit(true); }
      if (a === 'goto') { cue('release'); location.href = (S.app && S.app.target) || '/'; }
      if (a === 'dismiss') { cue('tick'); window.__tailr.destroy(); }
      return;
    }
    if (S.ending) return;
    if (e.target.closest('.batch') && !S.locked && !(S.agent && S.agent.phase === 'done') && staged().length) send();
  }

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerrawupdate', notePointer, true);
  document.addEventListener('beforetoggle', onBeforeToggle, true);
  document.addEventListener('toggle', onToggle, true);
  if (typeof MutationObserver === 'function') {
    modalObs = new MutationObserver(function (records) {
      if (!host.isConnected) { parkSoon(); return; }
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (rec.type === 'attributes') {
          var t = rec.target;
          if (t && t !== host && (t.tagName === 'DIALOG' || t === host.parentNode ||
              (t.getAttribute && t.getAttribute('aria-modal') === 'true'))) {
            parkSoon(); return;
          }
          continue;
        }
        var lists = [rec.addedNodes, rec.removedNodes];
        for (var a = 0; a < lists.length; a++) {
          var nodes = lists[a];
          for (var j = 0; j < nodes.length; j++) {
            var n = nodes[j];
            if (!n || n.nodeType !== 1 || n === host) continue;
            if (n.tagName === 'DIALOG' || (n.getAttribute && n.getAttribute('aria-modal') === 'true') ||
                (n.querySelector && n.querySelector('dialog[open], [aria-modal="true"]'))) {
              parkSoon(); return;
            }
          }
        }
      }
    });
    modalObs.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['open', 'aria-modal', 'aria-hidden', 'hidden']
    });
  }
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('mouseup', onUp, true);
  document.addEventListener('contextmenu', onCtx, true);
  document.addEventListener('auxclick', onAux, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('dblclick', onDbl, true);
  document.addEventListener('mousedown', onSelDown, true);
  document.addEventListener('mouseup', onSelUp, true);
  document.addEventListener('pointerup', onSelUp, true);
  document.addEventListener('pointercancel', onSelUp, true);
  document.addEventListener('selectionchange', onSelChange);
  addEventListener('resize', hideQuoteChip);
  addEventListener('blur', function () { keyHeld = false; if (!S.latched) arm(false); });

  /* ── public ────────────────────────────────────────────── */
  window.__tailr = {
    state: S,
    send: send,
    served: served,
    finish: finish,
    payload: function () { return payload(staged()); },
    /* Reflect authoritative run state from the bridge. The server is the only
       thing that knows whether a run is still open, so the overlay follows it
       rather than keeping its own idea of the truth. */
    /* Where the application lives without Tailr in front of it, and whether the
       dev server is Tailr's to stop. The ending card is the last thing the
       reviewer sees, and it is the only place they can be told. */
    session: function (app) {
      if (!app || (S.app && S.app.target === app.target && S.app.spawned === app.spawned)) return;
      S.app = app; renderIsland();
    },
    /* The reviewer's settings, as the server last read them. They are theirs
       rather than this page's, so they arrive over the stream and are applied
       live: a modifier changed from the agent has to be the one that works
       here, and the hints on screen have to be naming it. */
    config: function (cfg) {
      if (!cfg) return;
      var was = S.cfg.modifier;
      if (typeof cfg.sfx === 'boolean') S.cfg.sfx = cfg.sfx;
      if (MODS[cfg.modifier]) S.cfg.modifier = cfg.modifier;
      if (typeof cfg.tutorial === 'boolean' && cfg.tutorial !== S.cfg.tutorial) {
        S.cfg.tutorial = cfg.tutorial;
        learned('tutorialDone', !cfg.tutorial);
        // Asked for back from the agent side, it comes back whole — including
        // the welcome this origin had already been dismissed out of.
        if (cfg.tutorial) { welcomeTried = false; learned('welcomed', false); }
        else if (S.teach) { S.teach = false; S.expanded = null; }
      }
      maybeWelcome();
      if (S.cfg.modifier !== was) {
        // A mode armed with the old key is over the moment the new one lands:
        // nothing on the page would release it.
        S.latched = false;
        arm(false);
      }
      renderIsland();
    },
    /* The server names each process. Marks and their numbers belong to that
       process: a new Tailr session must not continue a previous one's count. */
    bindSession: function (id) {
      if (!id || S.sessionId === id) return;
      var had = S.sessionId != null || S.marks.length || S.sets.length || S.slides.length || S.seq > 1;
      S.sessionId = id;
      if (had) {
        closeComposer();
        closeTextEdit(false);
        S.sets.slice().forEach(function (s) { dropSet(s.id); });
        S.slides.slice().forEach(function (s) { dropSlide(s.id); });
        S.marks = []; S.seq = 1; S.agent = null; S.locked = false; S.expanded = null;
      }
      save(); renderMarks(); renderIsland();
    },
    shutdown: shutdown,
    sync: function (run) {
      if (!run) {
        // the server forgot the run (restarted, or it was reset) — give the
        // batch back rather than sitting locked against nothing
        if (S.agent && S.agent.phase === 'working') abandon();
        return;
      }
      // Variations first: a set is built from the mark that asked for it, and
      // reporting that mark applied is what eventually takes the mark away.
      syncVariants(run.variants);
      syncSliders(run.sliders);
      if (run.phase === 'working') {
        S.locked = true;
        S.watched = run.id;
        if (!S.agent || S.agent.phase !== 'working') S.agent = { phase: 'working', served: [], total: run.total };
        S.agent.total = run.total;
        S.agent.served = (run.served || []).slice();
        (run.served || []).forEach(served);
        renderIsland();
        return;
      }
      /* A run that closed while this page was not on screen is history. The
         server keeps the last one indefinitely, so a reviewer who reloads is
         handed it again — and prompting them to reload into changes they are
         already looking at would hold Send shut against nothing. Take what it
         says about the marks; leave the prompt to the page that watched it. */
      if (S.watched !== run.id) {
        (run.served || []).forEach(function (ref) { served(ref); });
        return;
      }
      if (!S.agent) S.agent = { phase: 'working', served: (run.served || []).slice(), total: run.total };
      (run.served || []).forEach(function (ref) { served(ref); });
      S.agent.served = (run.served || []).slice();
      S.agent.total = run.total;
      if (run.error) S.agent.error = run.error;
      finish(run.phase === 'done');
    },
    clear: function () {
      closeComposer();
      closeTextEdit(false);
      // Reference numbers start over, so every switch keyed to an old one has to
      // go with them or the next mark 03 inherits a stranger's versions.
      S.sets.slice().forEach(function (s) { dropSet(s.id); });
      S.slides.slice().forEach(function (s) { dropSlide(s.id); });
      S.marks = []; S.seq = 1; S.agent = null; S.locked = false;
      save(); renderMarks(); renderIsland();
    },
    destroy: function () {
      if (raf !== null) cancelAnimationFrame(raf);
      if (reconcileTimer) clearInterval(reconcileTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerrawupdate', notePointer, true);
      document.removeEventListener('beforetoggle', onBeforeToggle, true);
      document.removeEventListener('toggle', onToggle, true);
      if (modalObs) { modalObs.disconnect(); modalObs = null; }
      unwatchLayout();
      if (parkFrame) { cancelAnimationFrame(parkFrame); parkFrame = 0; }
      try { if (host.matches(':popover-open')) host.hidePopover(); } catch (err) {}
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mouseup', onUp, true);
      document.removeEventListener('contextmenu', onCtx, true);
      document.removeEventListener('auxclick', onAux, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('dblclick', onDbl, true);
      document.removeEventListener('mousedown', onSelDown, true);
      document.removeEventListener('mouseup', onSelUp, true);
      document.removeEventListener('pointerup', onSelUp, true);
      document.removeEventListener('pointercancel', onSelUp, true);
      document.removeEventListener('selectionchange', onSelChange);
      removeEventListener('resize', hideQuoteChip);
      hideQuoteChip();
      document.documentElement.removeAttribute('data-tailr-armed');
      S.sets.forEach(function (s) { document.documentElement.removeAttribute(varAttr(s.ref)); });
      S.slides.forEach(function (s) { document.documentElement.removeAttribute(slideAttr(s.ref)); });
      host.remove();
      delete window.__tailr;
    },
    // Replaced by the CLI with the real local-server bridge. Left unreplaced,
    // a Send would otherwise disappear silently — so it fails where the user
    // can see it, through the same path a dead bridge takes.
    transport: {
      send: function () {
        if (S.agent) S.agent.error = 'Tailr is not connected to a session.';
        finish(false);
      },
      // Nothing to tell, so the page is the only thing left to end.
      exit: function () { shutdown(); },
      // No settings file to reach, so this origin's copy is the whole record.
      tutorialDone: function () {}
    }
  };

  loadLearn();
  load();
  // Before anything is drawn: the page has to come up in the version the
  // reviewer left it on, not flash version one and then correct itself.
  showAllVariants();
  showAllSlides();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  root.addEventListener('click', islandClick);

  /* ── styles ────────────────────────────────────────────── */
  function CSS_TEXT() { return `
:host{all:initial;direction:ltr}
/* user-authored text keeps its own direction inside our LTR chrome */
.li-c,.bmeta,.composer textarea,.c-addr{unicode-bidi:plaintext}
*{box-sizing:border-box;margin:0;padding:0;font-family:ui-sans-serif,-apple-system,'SF Pro Text','Segoe UI',system-ui,sans-serif}
.layer{position:fixed;inset:0;pointer-events:none}
.hush > .mark,.hush > .vset,.hush > .slide{visibility:hidden}
/* Marks on the page itself, in document pixels: the page's scroll carries them */
.doc{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none}

/* halo-paired outlines: read on white, black, or a photograph */
.mark{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.mark .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px #0B0B0C, 0 0 0 2px rgba(255, 255, 255, 0.92)}
/* The hover outline, as pieces that only ever move: see ring(). Each strip is
   the halo pair one pixel long, stretched; each corner is the same pair round
   a 3px radius, clipped to the quadrant it turns. */
.hover{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none}
.hc,.he{position:absolute;top:0;left:0;transform-origin:0 0;will-change:transform;display:block}
.he.t,.he.b{width:1px;height:2px}
.he.l,.he.r{width:2px;height:1px}
.he.t{background:linear-gradient(to bottom,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.b{background:linear-gradient(to top,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.l{background:linear-gradient(to right,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.r{background:linear-gradient(to left,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.hc{width:5px;height:5px;overflow:hidden}
.hc b{position:absolute;width:24px;height:24px;border-radius:3px;
  box-shadow:0 0 0 1px #0B0B0C, 0 0 0 2px rgba(255, 255, 255, 0.92)}
.hc.tl b{left:2px;top:2px}.hc.tr b{right:2px;top:2px}.hc.bl b{left:2px;bottom:2px}.hc.br b{right:2px;bottom:2px}
/* the press registered: the outline takes the weight of a finger on it */
.hover.press .he.t,.hover.press .he.b{height:3.5px}
.hover.press .he.l,.hover.press .he.r{width:3.5px}
.hover.press .he.t{background:linear-gradient(to bottom,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.b{background:linear-gradient(to top,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.l{background:linear-gradient(to right,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.r{background:linear-gradient(to left,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .hc{width:6.5px;height:6.5px}
.hover.press .hc b{box-shadow:0 0 0 2px #0B0B0C, 0 0 0 3.5px rgba(255, 255, 255, 0.92)}
.hover.press .hc.tl b{left:3.5px;top:3.5px}.hover.press .hc.tr b{right:3.5px;top:3.5px}
.hover.press .hc.bl b{left:3.5px;bottom:3.5px}.hover.press .hc.br b{right:3.5px;bottom:3.5px}
.mark.t-remove .ring{box-shadow:0 0 0 1.5px #E8483C, 0 0 0 2.5px rgba(255, 255, 255, 0.92)}
.mark.served .ring{box-shadow:0 0 0 1px rgba(11, 11, 12, 0.28), 0 0 0 2px rgba(255, 255, 255, 0.5)}
.hover .addr.stale{opacity:0;transition-duration:60ms}
.hover .addr{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform,opacity;
  transition:opacity 90ms ease;
  height:17px;display:flex;align-items:center;
  padding:0 6px;background:#0B0B0C;color:#fff;border-radius:5px;
  font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;letter-spacing:-.01em;
  white-space:nowrap;box-shadow:0 0 0 1px rgba(255, 255, 255, 0.5);
  max-width:min(340px,90vw);overflow:hidden;text-overflow:ellipsis}
.mark .badge{position:absolute;left:-1px;top:-9px;pointer-events:auto;cursor:pointer;transition:opacity .12s;min-width:17px;height:17px;padding:0 4px;
  display:flex;align-items:center;justify-content:center;background:#0B0B0C;color:#fff;
  border-radius:5px;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.65)}
.mark.t-remove .badge{background:#E8483C}
.mark.served .badge{background:rgba(11, 11, 12, 0.35)}
.mark .pt{display:none}
.mark.point .ring{display:none}
.mark.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
.mark.point .badge{left:10px;top:-8px}
.mark.composing .badge{opacity:0}
/* A comment on some of an element's words underlines them instead of outlining
   the element: the halo pair as a stroke under each line. */
.mark.quote .ring{display:none}
.mark.served .qlines i{background:rgba(11, 11, 12, 0.28);box-shadow:0 0 0 1px rgba(255, 255, 255, 0.5)}
.qlines{position:absolute;top:0;left:0;width:0;height:0}
.mark:not(.quote) .qlines{display:none}
.qlines i{position:absolute;top:0;left:0;display:block;height:2px;border-radius:1px;background:#0B0B0C;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.92)}
/* offered beside a selection: comment on those words */
.qchip{position:absolute;top:0;left:0;pointer-events:auto;display:flex;align-items:center;gap:5px;
  height:28px;padding:0 11px 0 9px;background:#0B0B0C;color:#fff;font-size:12px;font-weight:650;
  border-radius:999px;white-space:nowrap;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.qchip:hover{background:#1A1B1E}
.qchip:active{scale:.97}
.qchip svg{display:block;flex:none}
.pindot{position:absolute;top:0;left:0;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92);pointer-events:none}

/* the version chooser — one pill per set, sitting on its own element */
.vset{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.vset .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px rgba(11, 11, 12, 0.30), 0 0 0 2px rgba(255, 255, 255, 0.65)}
.vset .pt{display:none}
.vset.point .ring{display:none}
.vset.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
/* Clear of the element rather than half over it, the way the reference badges
   sit: this one is a control, and it is large enough to hide the thing it is
   offering versions of. Near a viewport edge, fitPill flips or slides it. */
.vpill{position:absolute;left:-1px;top:-26px;display:flex;align-items:center;gap:2px;padding:2px;
  pointer-events:auto;background:#0B0B0C;border-radius:999px;
  box-shadow:0 4px 14px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.vset.point .vpill{left:10px;top:-11px}
.vset.locked .vpill{pointer-events:none}
.vset.locked .vpill > *{opacity:.45}
.vtab,.vt{display:flex;align-items:center;background:transparent;color:rgba(255, 255, 255, 0.56);
  height:18px;padding:0;border-radius:999px;font-size:10px;font-weight:700;
  font-variant-numeric:tabular-nums;overflow:hidden}
.vtab .vt-n,.vt .vt-n{width:18px;flex:0 0 18px;text-align:center;line-height:18px}
/* the words the agent gave a version: no width until it is reached for, then
   the pill grows to make room rather than putting anything over the page */
.vtab .vt-l,.vt .vt-l{display:grid;grid-template-columns:0fr;
  transition:grid-template-columns 340ms ${EASE},opacity 140ms ease}
.vtab .vt-l > span,.vt .vt-l > span{overflow:hidden;white-space:nowrap;font-size:10.5px;font-weight:650;
  letter-spacing:-.005em;max-width:150px;text-overflow:ellipsis}
.vtab.peek,.vtab.on,.vt.peek,.vt.on{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.vtab.on,.vt.on{background:#F2EDE1;color:#0B0B0C}
/* On the page the width follows the pointer alone. Tying it to state as well
   let a class the pointer had just caused feed back into the geometry the
   pointer was standing on. */
.vtab:hover .vt-l,.vt:hover .vt-l,.vt.peek .vt-l,.vt:focus-visible .vt-l{
  grid-template-columns:1fr;padding-right:7px}
.vtab:hover,.vt:hover{color:#FFFFFF}
.vtab.on:hover,.vt.on:hover{color:#0B0B0C}

/* numerical slider — continuous parameter on the element, like a version pill.
   Preferred clear above it; fitPill flips or slides it against a viewport edge. */
.slide{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.slide .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px rgba(11, 11, 12, 0.30), 0 0 0 2px rgba(255, 255, 255, 0.65)}
.slide .pt{display:none}
.slide.point .ring{display:none}
.slide.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
/* One object that changes width. Both faces are 32px tall, so the gap above
   the element stays 8px whichever one is showing, and the morph is width only.
   It clips like the island's pills do, so content never overhangs the shape
   while that width is travelling. */
.spill{position:absolute;left:-1px;top:-40px;transform:none;display:flex;align-items:center;
  pointer-events:auto;background:#0B0B0C;border-radius:999px;color:#fff;overflow:hidden;
  box-shadow:0 4px 14px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10);
  white-space:nowrap}
.slide.point .spill{left:10px}
.slide.stacked .spill{top:-62px}
.slide.point.stacked .spill{top:-47px}
.slide.locked .spill{pointer-events:none}
.slide.locked .spill > *{opacity:.45}
.sfull{display:flex;align-items:center;gap:6px;height:32px;padding:0 5px 0 12px}
.smini{display:none;align-items:center;gap:6px;height:32px;padding:0 12px 0 8px;
  border:none;border-radius:999px;background:transparent;color:#fff;font:inherit;cursor:pointer}
.smini:hover{background:rgba(255, 255, 255, 0.06)}
.smini-v{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.slide.mini .sfull{display:none}
.slide.mini .smini{display:flex}
.slide-lab{font-size:10.5px;font-weight:650;letter-spacing:-.005em;color:rgba(255,255,255,0.56);
  max-width:72px;overflow:hidden;text-overflow:ellipsis}
/* Track and thumb are drawn here rather than left to the platform, so the
   control reads as Tailr's on every browser and on any host page. */
.slide-range{-webkit-appearance:none;appearance:none;width:104px;height:18px;margin:0;padding:0;
  background:transparent;cursor:pointer;vertical-align:middle}
.slide-range:focus{outline:none}
.slide-range:focus-visible{outline:2px solid #2FD4A8;outline-offset:1px;border-radius:999px}
.slide-range::-webkit-slider-runnable-track{height:4px;border-radius:999px;
  background:rgba(255,255,255,0.18)}
.slide-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;
  margin-top:-5px;border-radius:50%;background:#F2EDE1;border:none;
  box-shadow:0 1px 3px rgba(0,0,0,0.35)}
.slide-range::-moz-range-track{height:4px;border-radius:999px;background:rgba(255,255,255,0.18);
  border:none}
.slide-range::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:#F2EDE1;
  border:none;box-shadow:0 1px 3px rgba(0,0,0,0.35)}
.slide-num{width:44px;height:22px;border:none;outline:none;border-radius:999px;padding:0 6px;
  background:rgba(255,255,255,0.12);color:#fff;font-size:11px;font-weight:700;
  font-variant-numeric:tabular-nums;text-align:center;
  -moz-appearance:textfield;appearance:textfield}
.slide-num::-webkit-outer-spin-button,.slide-num::-webkit-inner-spin-button{
  -webkit-appearance:none;margin:0}
.slide-num:focus{box-shadow:0 0 0 1px rgba(47, 212, 168, 0.6)}
.slide-unit{font-size:10px;font-weight:650;color:rgba(255,255,255,0.56)}
/* Keep goes paper once it is the value being kept, the way the chosen version
   tab does: before that it is an offer, not a commitment. */
.slide-keep{height:22px;padding:0 10px;font-size:11px;
  background:rgba(255, 255, 255, 0.12);color:#fff;transition:background .12s,color .12s}
.slide-keep:hover{background:rgba(255, 255, 255, 0.18)}
.slide-keep.on{background:#F2EDE1;color:#0B0B0C}
.slide-reset{width:22px;height:22px;border:none;border-radius:999px;background:transparent;
  color:rgba(255,255,255,0.56);cursor:pointer;padding:0;display:inline-flex;
  align-items:center;justify-content:center;flex:0 0 auto}
.slide-reset:hover{color:#fff;background:rgba(255,255,255,0.12)}
.slide-reset svg{display:block}
.slide-row-val{font-size:12px;font-weight:650;font-variant-numeric:tabular-nums;flex:1 1 0;min-width:36px}
.sli .slide-keep{flex:0 0 auto}
.sli .slide-reset{flex:0 0 auto;color:rgba(255, 255, 255, 0.56)}
.slide-tog{display:inline-flex;align-items:center;justify-content:center;padding:6px 9px;min-width:34px}
.slide-tog svg{display:block;flex:0 0 auto}

/* composer — a textbox ON the element */
.composer{position:absolute;width:268px;pointer-events:auto;background:#0B0B0C;
  border-radius:16px;padding:10px;color:#fff;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.c-head{display:flex;align-items:center;gap:6px;margin-bottom:8px}
.c-badge{min-width:17px;height:17px;padding:0 4px;display:flex;align-items:center;justify-content:center;
  background:rgba(255, 255, 255, 0.12);border-radius:5px;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums}
.c-kind{font-size:11px;font-weight:650;letter-spacing:-.005em}
.c-addr{margin-left:auto;font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;
  color:rgba(255, 255, 255, 0.56);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.c-quote{margin:-2px 0 8px;padding-left:8px;border-left:2px solid rgba(255, 255, 255, 0.28);
  color:rgba(255, 255, 255, 0.56);font-size:12px;line-height:1.4;overflow-wrap:break-word;
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;unicode-bidi:plaintext}
.c-ta{position:relative}
.composer textarea{display:block;width:100%;background:rgba(255, 255, 255, 0.06);border:none;outline:none;
  color:#fff;border-radius:6px;padding:8px 14px 8px 8px;font-size:12.5px;line-height:1.45;resize:none;
  max-height:180px;overflow-y:auto;overflow-wrap:break-word;
  scrollbar-width:none;-ms-overflow-style:none}
.composer textarea::-webkit-scrollbar{width:0;height:0;display:none}
/* The host browser's scrollbar is the host browser's chrome — a light track and
   platform metrics dropped into a dark panel Tailr drew every other pixel of.
   This is the island's own bar: a thumb, no track, and only while there is
   something to scroll. */
.c-sb{position:absolute;top:6px;right:4px;bottom:6px;width:6px;border-radius:999px;
  opacity:0;transition:opacity .14s ease;pointer-events:none;touch-action:none}
.c-sb.on{opacity:1;pointer-events:auto}
.c-sb-t{position:absolute;left:1px;width:4px;border-radius:999px;
  background:rgba(255, 255, 255, 0.28);transition:background .12s ease}
.c-sb:hover .c-sb-t,.c-sb.grabbing .c-sb-t{background:rgba(255, 255, 255, 0.52)}

.composer textarea::placeholder{color:rgba(255, 255, 255, 0.56)}
.composer textarea:focus{box-shadow:0 0 0 1px rgba(47, 212, 168, 0.6)}

/* text reopen bar — Delete + Done when an existing text mark is reopened.
   A full pill, with the reference number as a corner badge the way a comment
   mark wears it — not an inline chip inside the bar. */
.text-bar{position:absolute;display:flex;align-items:center;gap:6px;padding:5px;
  pointer-events:auto;background:#0B0B0C;color:#fff;border-radius:999px;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.text-bar .c-badge{position:absolute;left:-1px;top:-9px;margin:0;background:#0B0B0C;color:#fff;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.65)}
.text-bar button{height:26px;padding:0 12px;font-size:12px}
.c-foot{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}
.c-foot .ghost{margin-left:auto}
/* how many versions to ask for — one tap apart from the send that commits it */
.mult{background:rgba(255, 255, 255, 0.06);color:rgba(255, 255, 255, 0.56);padding:6px 10px;
  font-variant-numeric:tabular-nums;transition:background .12s,color .12s}
.mult:hover{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.mult.on{background:rgba(255, 255, 255, 0.18);color:#FFFFFF}
button{border:none;cursor:pointer;font-size:12px;font-weight:650;border-radius:999px;padding:6px 14px;
  font-family:inherit;letter-spacing:-.005em}
button.paper{background:#F2EDE1;color:#0B0B0C}
button.ghost{background:transparent;color:rgba(255, 255, 255, 0.56)}
button.ghost:hover{color:#fff}
:focus-visible{outline:2px solid #2FD4A8;outline-offset:2px}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;
  clip:rect(0 0 0 0);white-space:nowrap;border:0}

/* the island */
.island{position:fixed;display:flex;gap:8px;pointer-events:auto;overflow:visible;
  max-width:calc(100vw - 40px);
  touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none}
.island textarea,.island input{user-select:text;-webkit-user-select:text}
.island.dragging{cursor:grabbing}
/* the island lives in a corner; the second pill always sits outboard of the first */
.island.c-br{right:20px;bottom:20px;flex-direction:row;align-items:flex-end}
.island.c-bl{left:20px;bottom:20px;flex-direction:row-reverse;align-items:flex-end}
.island.c-tr{right:20px;top:20px;flex-direction:row;align-items:flex-start}
.island.c-tl{left:20px;top:20px;flex-direction:row-reverse;align-items:flex-start}
/* A pill grows away from the edge it is anchored to, so its content must be
   packed against that edge — otherwise it overflows past the anchor while the
   box catches up, and the icon visibly flies out and slides back. */
.island.top .pill{justify-content:flex-start}
.island.top .batch{flex-direction:column-reverse;justify-content:flex-end}
.island.top .list{padding:0 6px 6px}
.island.left .row{justify-content:flex-start}
/* the icon keeps the anchored corner — the one point that does not move */
.island.right .ainner{flex-direction:row-reverse}
.island.left .ainner{flex-direction:row}
.island.bottom .ainner{align-items:flex-end}
.island.top .ainner{align-items:flex-start}
.island.right .body{padding-left:14px;padding-right:0}
.island.left .body{padding-left:0;padding-right:14px}
.island.right .bact{justify-content:flex-start;margin-left:-4px}
.island.left .bact{justify-content:flex-end;margin-right:-4px}
.pill{background:#0B0B0C;border-radius:19px;color:#fff;overflow:hidden;cursor:pointer;
  max-width:calc(100vw - 40px);
  box-shadow:0 8px 30px rgba(0, 0, 0, 0.30),0 0 0 1px rgba(255, 255, 255, 0.10);
  display:flex;flex-direction:column;justify-content:flex-end}
.pill[hidden]{display:none}
.list:empty{display:none}
.row{display:flex;align-items:center;justify-content:flex-end;gap:8px;height:38px;padding:0 14px;
  white-space:nowrap;flex:0 0 auto;min-width:0}
.row.gone{display:none}
.dot{width:7px;height:7px;border-radius:50%;background:rgba(255, 255, 255, 0.28);flex:0 0 auto;transition:background .12s}
.dot.live{background:#2FD4A8;box-shadow:0 0 8px rgba(47, 212, 168, 0.7)}
.hint{font-size:12.5px;font-weight:500;color:rgba(255, 255, 255, 0.56);letter-spacing:-.005em}
.count{min-width:20px;height:20px;padding:0 6px;display:flex;align-items:center;justify-content:center;
  background:#F2EDE1;color:#0B0B0C;border-radius:999px;font-size:11.5px;font-weight:700;
  font-variant-numeric:tabular-nums}
.row > .count:first-child{margin-left:-5px}
.send{font-size:13px;font-weight:650;letter-spacing:-.005em}
.hushed{display:flex;color:rgba(255, 255, 255, 0.56)}
.hushed svg{display:block}
.batch.locked{cursor:default}
.batch.locked .count{background:rgba(255, 255, 255, 0.14);color:rgba(255, 255, 255, 0.56)}
.batch.locked .send{color:rgba(255, 255, 255, 0.56)}

.list{max-height:min(280px,60vh);overflow-y:auto;padding:6px 6px 0;
  min-width:min(430px,calc(100vw - 56px));max-width:min(560px,calc(100vw - 56px));
  scrollbar-width:none;-ms-overflow-style:none}
.list::-webkit-scrollbar{width:0;height:0;display:none}
.batch.teaching .list{max-height:min(440px,78vh)}
.batch.teaching .list,.batch.ending .list{min-width:0}
/* With the row gone the card meets the pill's edge on every side, so its
   buttons sit as far in from the corner as the agent pill's do. */
.island .batch.ending .list{padding:6px 6px 0}
.teach{padding:4px 10px 10px;width:min(328px,calc(100vw - 68px))}
.t-head{font-size:13px;font-weight:650;letter-spacing:-.005em;margin:6px 0 4px}
.t-sub{font-size:12.5px;line-height:1.45;color:rgba(255, 255, 255, 0.56);margin-bottom:14px;
  overflow-wrap:break-word}
.t-when{font-size:11px;font-weight:650;color:rgba(255, 255, 255, 0.56);margin-bottom:6px}
.t-when:first-child{margin-top:6px}
.t-key{margin:0}
.t-when.t-also{margin-top:10px}
.t-row{display:flex;align-items:baseline;gap:10px;padding:4px 0;min-width:0}
.t-row dt{flex:0 0 96px;font-size:11.5px;font-weight:650;color:rgba(255, 255, 255, 0.56);
  white-space:nowrap}
.t-row dd{margin:0;font-size:12.5px;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap}
/* the way out, under everything else and never beside the Send */
.pfoot{display:flex;justify-content:flex-end;padding:4px 0 2px;margin-top:2px;
  border-top:1px solid rgba(255, 255, 255, 0.10)}
.pfoot .ghost{font-size:11.5px;padding:5px 8px}
.island.left .pfoot{justify-content:flex-start}
/* Hide marks sits across from End session, which keeps the anchored corner */
.pfoot [data-act="hush"]{margin-right:auto}
.island.left .pfoot [data-act="hush"]{order:1;margin-right:0;margin-left:auto}
.qlist{margin:8px 0 2px}
.qli{position:relative;padding:3px 0 3px 14px;font-size:12.5px;line-height:1.45;
  color:rgba(255, 255, 255, 0.56);overflow-wrap:break-word}
.qli::before{content:'';position:absolute;left:3px;top:10px;width:4px;height:4px;border-radius:50%;
  background:rgba(255, 255, 255, 0.28)}
.qli.bad{color:#FFFFFF}
.qli.bad::before{background:#E8483C}
.row-dismiss{margin-right:auto}
/* The pill's corner is 19px, so a button tucked 6px into it comes out fused to
   the curve. This clears the arc and lines the button's left edge up with the
   card's own text margin above it; the row grows to keep the air even. */
.row.has-dismiss{padding-left:10px;height:46px}
.grp{padding:6px 8px 4px;font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10px;
  color:rgba(255, 255, 255, 0.56);overflow-wrap:anywhere}
.grp.bad{color:#E8483C}
/* A sentence, not a route. The path headers own the monospace; prose that
   happens to sit in the same slot should not have to wear it. */
.grp.note{font-family:inherit;font-size:11px;line-height:1.45;letter-spacing:-.005em;
  padding-bottom:6px;overflow-wrap:break-word}
.li{display:flex;align-items:center;gap:8px;padding:4px 6px 4px 8px;border-radius:9px;min-width:0}
.li.editable{cursor:pointer}
.li.editable:hover,.li.editable:focus-visible{background:rgba(255, 255, 255, 0.06)}
.li-n{min-width:19px;height:19px;padding:0 4px;display:flex;align-items:center;justify-content:center;
  background:rgba(255, 255, 255, 0.12);border-radius:5px;font-size:10px;font-weight:700;
  font-variant-numeric:tabular-nums;flex:0 0 auto}
.li-n.remove{background:#E8483C}
.li-k{font-size:11px;font-weight:650;flex:0 0 58px;min-width:0;color:rgba(255, 255, 255, 0.56);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Its own column. Nested inside .li-k these spilled out of a 52px box that
   "Comment" already fills and painted over the address beside it. Trailing,
   after the comment, so the address and comment columns line up row to row. */
.li-f{display:flex;align-items:center;gap:4px;flex:0 0 auto;min-width:0}
.li-a{font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;color:rgba(255, 255, 255, 0.56);
  width:118px;flex:0 1 118px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.li-c{font-size:12.5px;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.li-c q{color:rgba(255, 255, 255, 0.56);margin-right:5px}
/* Off screen, so there is no badge on the page for this number to match: it is
   drawn hollow instead of filled. Dimmed, never coloured — the mark is intact,
   it just has nowhere to point. */
.li.dim .li-n{background:transparent;color:rgba(255, 255, 255, 0.72);
  box-shadow:inset 0 0 0 1px rgba(255, 255, 255, 0.24)}
.li.dim .li-c{color:rgba(255, 255, 255, 0.72)}
.li-x{background:transparent;color:rgba(255, 255, 255, 0.56);font-size:13px;font-weight:400;
  width:26px;height:26px;flex:0 0 26px;display:flex;align-items:center;justify-content:center;
  padding:0;border-radius:999px}
.li-x:hover{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.li-x.on{background:#F2EDE1;color:#0B0B0C}
.li-v{display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:18px;padding:0 6px;
  border-radius:5px;background:rgba(255, 255, 255, 0.06);color:rgba(255, 255, 255, 0.56);
  font-size:10.5px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.li-v.ico{padding:0 3px}
.li-v svg{display:block;width:12px;height:12px}
/* the same versions as the pill on the page, named rather than hovered */
.vli .li-a{flex:0 0 118px}
.li-a.lab{font-family:inherit;font-size:11.5px}
.vtabs{display:flex;align-items:center;gap:3px;flex:1 1 0;min-width:0;overflow:hidden}
.vt{flex:0 0 auto;height:20px;background:rgba(255, 255, 255, 0.06)}
.vt .vt-n{width:20px;flex:0 0 20px;line-height:20px}
.vt .vt-l > span{max-width:120px}

.ainner{display:flex}
.aico{flex:0 0 auto;width:38px;height:38px;display:flex;align-items:center;justify-content:center}
.aico > *{width:18px;height:18px;box-sizing:border-box;flex:0 0 auto}
.loader{border-radius:50%;border:2px solid rgba(255, 255, 255, 0.18);
  border-top-color:#F0A93B;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.ico{border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:700;line-height:1}
.ico.ok{background:#2FD4A8;color:#04231B}
.ico.bad{background:#E8483C;color:#fff}
.body{min-width:232px;max-width:286px;padding:10px 0}
.agent:not(.open) .body{display:none}
.btitle{font-size:13px;font-weight:650;letter-spacing:-.005em;margin-bottom:4px;overflow-wrap:break-word}
.btitle.bad{color:#E8483C}
.bmeta{font-size:12px;line-height:1.45;color:rgba(255, 255, 255, 0.56);overflow-wrap:break-word}
.bact{display:flex;gap:6px;margin-top:10px}
.island.right .teach .bact{justify-content:flex-end;margin-left:0;margin-right:-6px}
.island.left .teach .bact{justify-content:flex-start;margin-right:0;margin-left:-6px}
/* a ghost has no fill to align, so its label meets the text column above it */
.island.right .body .bact .ghost:first-child{margin-left:-10px}
.island.left .body .bact .ghost:last-child{margin-right:-10px}
@media (prefers-reduced-motion:reduce){
  .loader{animation-duration:1.6s}
  .vtab .vt-l,.vt .vt-l{transition:none}
}
`; }
})();
