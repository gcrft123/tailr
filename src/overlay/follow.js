/* Following elements.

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
function forgetPins() { if (pinCache) pinCache = new WeakMap(); }
/* The element a mark is held by: its own, or for a spot the one it was
   dropped on. A spot held by nothing is a place on the page. */
function anchorEl(o) {
  if (isPoint(o)) return (o.spot && o.anchor && o.anchor.isConnected) ? o.anchor : null;
  return o.el;
}
function layerFor(o) { return pinned(anchorEl(o)) ? layer : docLayer; }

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
/* Where a mark's composer opens: on its spot, on its element, or, with the
   element gone, in the middle of the viewport. */
function markRect(m) {
  if (isPoint(m)) return spotRect(m);
  return rectOf(m) || centerRect();
}

/* Where an object is this frame, in viewport pixels, or null when there is
   nothing on screen to hold it. */
function rectOf(o) {
  if (isPoint(o)) return spotRect(o);
  if (!(o.el && o.el.isConnected)) return null;
  var q = o.quote && quoteRange(o);
  return q ? q.getBoundingClientRect() : o.el.getBoundingClientRect();
}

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
  if (S.armed) reaim();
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
  removeEventListener('resize', unfitAll);
  removeEventListener('resize', follow);
  removeEventListener('load', unfitAll);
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
    layoutObs.observe(document,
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
