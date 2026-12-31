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

/* Drawing measures the island and every restored mark, and the first
   measurement on a page that has never been laid out lays out all of it.
   Run while the overlay loads, that held the page's DOMContentLoaded and
   load events for as long as the whole page took to lay out. The first
   frame lays the page out anyway, so the first drawing waits for it and
   shares its layout. Versions are still applied before then: those change
   what the page shows, and the page must not paint the wrong one first. */
var drawn = false, welcomeTimer = 0;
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
  attachHost();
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
  welcomeTimer = setTimeout(maybeWelcome, 400);
  // Built now, drawn on the first frame: whatever reaches for the island
  // before then finds it there.
  buildIsland();
  watchRoute();
  watchLayout();
  startReconcile();
  requestAnimationFrame(firstFrame);
}

document.addEventListener('keydown', onKeyDown, true);
document.addEventListener('keyup', onKeyUp, true);
document.addEventListener('mousemove', onMove, true);
document.addEventListener('pointermove', onMove, true);
document.addEventListener('pointerrawupdate', notePointer, true);
document.addEventListener('beforetoggle', onBeforeToggle, true);
document.addEventListener('toggle', onToggle, true);
watchModals();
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
addEventListener('blur', onWindowBlur);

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
      if (cfg.tutorial) welcomeAgain();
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
  /* The server's name for the batch this page has just sent. */
  sent: function (id) { S.watched = id; },
  sync: function (run) {
    if (!run) {
      // the server forgot the run (restarted, or it was reset) — give the
      // batch back rather than sitting locked against nothing
      if (S.agent && S.agent.phase === 'working') { if (S.ending === 'cleaning') quit(true); else abandon(); }
      return;
    }
    // Variations first: a set is built from the mark that asked for it, and
    // reporting that mark applied is what eventually takes the mark away.
    syncVariants(run.variants);
    syncSliders(run.sliders);
    if (run.phase === 'working') {
      lock(true);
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
    stopReconcile();
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('keyup', onKeyUp, true);
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerrawupdate', notePointer, true);
    document.removeEventListener('beforetoggle', onBeforeToggle, true);
    document.removeEventListener('toggle', onToggle, true);
    unwatchModals();
    unwatchLayout();
    if (unwatchRoute) unwatchRoute();
    clearTimeout(welcomeTimer);
    document.removeEventListener('DOMContentLoaded', mount);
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
    removeEventListener('blur', onWindowBlur);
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
    // No run was opened anywhere but on this page.
    cancel: function () {},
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

