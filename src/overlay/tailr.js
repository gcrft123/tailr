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
  setTimeout(maybeWelcome, 400);
  // Built now, drawn on the first frame: whatever reaches for the island
  // before then finds it there.
  buildIsland();
  watchRoute();
  watchLayout();
  startReconcile();
  requestAnimationFrame(firstFrame);
}

/* ── island ──────────────────────────────────────────────
   Built once and updated in place. Rebuilding the nodes re-fired the
   pointer events that caused the render, which is what made it flicker. */
var IS = null, leaveT = null;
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

