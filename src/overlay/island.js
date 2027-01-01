/* The island.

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
    // Let go of somewhere this could not hear it, before the drag had begun.
    if (!drag.moved && !(e.buttons & 1)) { drag = null; return; }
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
  agent.className = 'pill agent'; agent.hidden = true; agent.tabIndex = 0;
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
    // Pressed with the pointer, a pill does not keep the keyboard: the next
    // Space or Enter is the page's.
    if (e.target === p && !refocusing && !p.matches(':focus-visible')) return p.blur();
    if (p && !refocusing) setExpanded(p.getAttribute('data-pill'));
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
    // Tabbed out of, a panel closes as it does when the pointer leaves it.
    clearTimeout(leaveT);
    leaveT = setTimeout(function () {
      if (S.expanded && !root.activeElement && !inside(IS[S.expanded])) setExpanded(null);
    }, 0);
  });
  island.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && S.expanded) { e.stopPropagation(); setExpanded(null); island.blur(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // a button in here is an ordinary button; let it fire its own click
    if (e.target.closest && e.target.closest('button')) return;
    var row = e.target.closest && e.target.closest('.li[data-act="edit"]');
    if (row) { e.preventDefault(); e.stopPropagation(); return editMark(row.getAttribute('data-id')); }
    var p = e.target.closest && e.target.closest('[data-pill]');
    if (!p) return;
    e.preventDefault(); e.stopPropagation();
    // Held down on what was here before it: the focus came to the pill, the press did not.
    if (e.repeat) return;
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
    S.cfg.tutorial, S.storageFailed,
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
    S.slides.map(function (s) { return s.id + s.kept + '\u0001' + s.showing; }).join(',')].join('|');
  if (sig === renderIsland._sig) return;
  renderIsland._sig = sig;
  var focused = focusedIn();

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
    IS.abody.innerHTML = '';
    IS.aicoPhase = null;
  }

  // Nothing to do here, and it is not a stop on the way through the page.
  if (dormant) IS.batch.removeAttribute('tabindex');
  else IS.batch.tabIndex = 0;
  if (focused) refocus(focused);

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
/* The button the keyboard is on, as what finds it once the island has been
   written again, and the pill it is in. */
function focusedIn() {
  var el = root.activeElement;
  if (!el || !island.contains(el) || !el.hasAttribute('data-act')) return null;
  return {
    sel: ['data-act', 'data-id', 'data-slide', 'data-set', 'data-i'].map(function (a) {
      return el.hasAttribute(a) ? '[' + a + '="' + el.getAttribute(a) + '"]' : '';
    }).join(''),
    pill: el.matches(':focus-visible') && el.closest('.pill')
  };
}
/* Back where the keyboard was. What it was on can be gone, with its row or its
   panel, and then it is on the pill rather than at the top of the page. */
function refocus(was) {
  var el = island.querySelector(was.sel) || was.pill && (was.pill.hidden ? IS.batch : was.pill);
  if (el) giveBack(el);
}
/* Focus put back rather than moved: it opens nothing. */
var refocusing = false;
function giveBack(el) {
  refocusing = true;
  try { el.focus({ preventScroll: true }); } catch (e) {}
  refocusing = false;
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
    removeEventListener('scroll', moving, true);
    then();
  }
  // A long page takes Chromium a second and a half to cross.
  function moving() { clearTimeout(timer); timer = setTimeout(go, 200); }
  addEventListener('scrollend', go, true);
  addEventListener('scroll', moving, true);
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
    if (a === 'resend') { S.agent = null; S.locked = false; renderIsland(); send(); }
    if (a === 'abandon') { cue('page'); takeBack(); }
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
