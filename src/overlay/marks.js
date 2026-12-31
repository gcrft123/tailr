/* The marks: making and removing them, drawing them on the page, and finding their
   elements again when the application re-renders or changes route. */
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
  if (m && m.type === 'text' && m.el && m.before != null) {
    // Only over what the edit left there. The application may have drawn it
    // again since, in nodes of its own.
    if (m.was && m.was.el === m.el && m.el.textContent === m.after) putBack(m.el, m.was.inside);
    else if (m.el.textContent !== m.before) m.el.textContent = m.before;
  }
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

function staged() { return S.marks.filter(function (m) { return m.status !== 'served'; }); }

// Marks carry it as a type; a variation set carries it as a flag copied from
// the mark that asked for it.
function isPoint(m) { return m.point === true || m.type === 'point' || m.type === 'insert'; }

/* Frameworks replace nodes, so a spot's element is looked up again the same
   way a mark's is. A different tag at that address is a different thing. */
function findAnchor(o) {
  if (!o.spot || o.route !== routeKey()) return;
  if (o.anchor && o.anchor.isConnected) return;
  var hit = safeQuery(o.spot.sel);
  o.anchor = (hit && hit.tagName === o.spot.tag) ? hit : null;
}

function kindLabel(t) {
  return { comment: 'Comment', remove: 'Remove', text: 'Text', point: 'Spot', insert: 'Spot',
    choice: 'Version' }[t] || t;
}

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
var nodes = {};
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

var SETTLE_MS = 1500;       // grace for a route to render before it is judged
var enteredAt = Date.now(); // when the current route came on screen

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
  // an element without saying so. One look here catches them, and whether the
  // element still moves with the page is looked at afresh.
  forgetPins();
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

var reconcileTimer = null;
function startReconcile() { reconcileTimer = setInterval(reconcile, 700); }
function stopReconcile() { if (reconcileTimer) { clearInterval(reconcileTimer); reconcileTimer = null; } }

/* A single-page app changes route without a reload, so marks belonging to the
   new route must appear and the old ones must leave. */
var unwatchRoute = null;
function watchRoute() {
  var last = routeKey(), over = false;
  function check() {
    if (over || routeKey() === last) return;
    last = routeKey();
    // A route the reviewer has just walked into is rendering, not missing:
    // start its marks on a clean count inside a fresh settle window.
    enteredAt = Date.now();
    S.marks.forEach(function (m) { if (m.route === last) m.misses = 0; });
    settleComposer();
    closeTextEdit(false);
    reconcile(); renderMarks(); renderIsland();
  }
  function soon() { setTimeout(check, 0); }
  var undo = ['pushState', 'replaceState'].map(function (k) {
    var orig = history[k];
    if (typeof orig !== 'function') return function () {};
    var own = Object.prototype.hasOwnProperty.call(history, k);
    var ours = history[k] = function () { var r = orig.apply(this, arguments); soon(); return r; };
    // Something that wrapped it after Tailr did still calls this one, so then it stays.
    return function () {
      if (history[k] !== ours) return;
      if (own) history[k] = orig; else delete history[k];
    };
  });
  addEventListener('popstate', soon);
  addEventListener('hashchange', soon);
  unwatchRoute = function () {
    over = true;
    undo.forEach(function (f) { f(); });
    removeEventListener('popstate', soon);
    removeEventListener('hashchange', soon);
  };
}
