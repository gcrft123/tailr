/* What the overlay knows: its constants, the state everything else reads, the
   reviewer's settings, and what is kept in the browser between page loads. */
var ORIGIN_KEY = 'tailr:' + location.origin;
var LEARN_KEY = 'tailr:learned:' + location.origin;
var STORE_V = 4;            // bumped when a stored verdict stops being trustworthy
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
function welcomeAgain() { welcomeTried = false; learned('welcomed', false); }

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

function flat(t) { return String(t).replace(/\s+/g, ' ').trim(); }

function px(v) { return Math.round(v * 100) / 100; }
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function esc(s) { return String(s == null ? '' : s).replace(/[<>&"]/g, function (c) { return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]; }); }
