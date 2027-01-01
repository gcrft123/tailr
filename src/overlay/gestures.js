/* The keyboard and the pointer: when marking is armed, what the pointer is over,
   and which gesture makes which mark. */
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
    walked = false;
    hoverEl.remove(); hideGhost(); showHover(true);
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

var PX = 0, PY = 0, seenPointer = false;
/* keydown/keyup, not the flag on the mouse event. macOS often delivers the
   move while Alt is held with altKey false, or not as mousemove at all, and
   trusting the flag disarmed the outline or left it on the first element. */
var keyHeld = false, aimedX = NaN, aimedY = NaN;
var walked = false;   // the outline is where the arrows put it, not under the pointer

function notePointer(e) {
  if (!e || typeof e.clientX !== 'number') return;
  if (e.clientX !== PX || e.clientY !== PY) walked = false;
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
  aimedX = x; aimedY = y; walked = false;
  var el = underPointer(x, y);
  if (el) S.hover = el;
}
/* Whether the outline is somewhere the arrows put it, and that is still there. */
function strayed() { return !!(walked && S.hover && S.hover.isConnected); }
/* Ask again what is under the pointer at the next frame, though it is where it
   was. Not after a walk: the reviewer has moved on from the pointer. */
function reaim() { if (!strayed()) aimedX = NaN; }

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
    if (seenPointer && !strayed()) aim(PX, PY);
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
    // Pressed in Tailr and answered there, it does not also close the
    // application's <dialog> around it.
    if (isOurs(e.target) && (composer || S.ending === 'confirm' || S.latched || S.expanded)) e.preventDefault();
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
  var chord = e.ctrlKey || e.metaKey;   // the browser's, unless it is the reviewer's own key
  if (e.code === 'KeyH' && !e.repeat && ((S.latched && !chord) || keyHeld || modDown(e)) &&
      !composer && !textEdit && !into && !S.ending) {
    e.preventDefault();
    hush(!S.hush);
    return;
  }
  if (!S.latched || chord || composer || textEdit || into) return;
  // latched-mode verbs + structural walking
  var el = S.hover;
  if (!el) return;
  var k = e.key.toLowerCase();
  var to = k === 'arrowup' ? el.parentElement : k === 'arrowdown' ? el.firstElementChild
    : k === 'arrowright' ? el.nextElementSibling : k === 'arrowleft' ? el.previousElementSibling : null;
  // Tailr's own element is among them, and is not the page's.
  while (to && isOurs(to)) to = k === 'arrowleft' ? to.previousElementSibling : k === 'arrowup' ? null : to.nextElementSibling;
  if (to) { S.hover = to; e.preventDefault(); }
  // Nothing is left to ask about the pointer: this is the answer to it.
  if (S.hover !== el) { walked = true; aimedX = PX; aimedY = PY; wake(); }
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
  if (e.key === 'Shift') { hideGhost(); showHover(true); }
}
function onWindowBlur() { keyHeld = false; if (!S.latched) arm(false); }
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
  reaim();
  wake();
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
  if (strayed() && e.clientX === PX && e.clientY === PY) return S.hover;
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
