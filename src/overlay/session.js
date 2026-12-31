/* A batch going out, what comes back about it, and the end of the session.

   The reviewer has no terminal, so the only way out of Tailr that exists for
   them is this one. Leaving has to take Tailr's own residue with it: the
   versions still guarded in their source, the switches on the page, what is
   in this browser, and the process in front of their dev server. */
function send() {
  var batch = staged();
  if (!batch.length || S.locked) return;
  lock(true);
  S.watched = null;   // until the server names it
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
/* The pills on the page stop taking changes with the island, so they are drawn
   again whenever this changes. */
function lock(on) {
  if (S.locked === on) return;
  S.locked = on;
  renderMarks();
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

function abandon() {
  // Nothing guarantees the agent ever answers. The user must always be able
  // to take their batch back rather than sit in a permanent locked state.
  S.agent = null; S.locked = false; S.expanded = null;
  S.marks.forEach(function (m) { if (m.status !== 'served') m.status = 'staged'; });
  save(); renderMarks(); renderIsland();
}
/* The reviewer's own Cancel. The server holds one run at a time, so it has to
   hear of this as well or it refuses the next batch. */
function takeBack() {
  abandon();
  window.__tailr.transport.cancel();
}
function finish(ok) {
  if (!S.agent) return;
  // The server repeats a closed run on every update; it is heard the once.
  if (S.agent.phase === 'working') cue(ok ? 'success' : 'error');
  S.agent.phase = ok ? 'done' : 'failed';
  lock(!!ok);
  if (!ok) S.marks.forEach(function (m) { if (m.status === 'served') return; m.status = 'staged'; });
  // The last batch of a session is the cleanup one. There is nothing to
  // reload into afterwards — the reviewer is leaving.
  if (S.ending === 'cleaning') return quit(!ok);
  renderIsland();
}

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
  // A run that has finished holds the lock only until the reload.
  if (S.agent && S.agent.phase === 'done') S.locked = false;
  undecided().forEach(function (s) { choose(s.id, 0); });
  undecidedSlides().forEach(function (s) { keepSlide(s.id, null); });
  var batch = staged().filter(function (m) { return m.type === 'choice'; });
  // shutdown() empties the lists this is read from, and the card that reports
  // an unfinished cleanup renders after that. Name it while it can be named.
  S.leftBehind = leftBehindNoun();
  if (!batch.length || S.locked) {
    // A run already open means the batch cannot be handed over. Say so on the
    // way out rather than quietly leaving the guards behind.
    return quit(cleanupWork() > 0);
  }
  S.ending = 'cleaning';
  lock(true);
  S.watched = null;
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
  stopReconcile();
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
