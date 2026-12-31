/* The composer: a textbox on the element a comment is about. */
var composer = null;

var SLIDER_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
  /* end stops + track read as a range; the thumb sits on top so it stays sharp at 14px */
  '<path d="M2 4.5v5M12 4.5v5M2 7h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<circle cx="8.5" cy="7" r="2.75" fill="currentColor"/>' +
  '<circle cx="8.5" cy="7" r="1.1" fill="#0B0B0C"/></svg>';

function openComposer(m, anchorRect, editing) {
  // Asked for by the row of the note that is open.
  if (composer && composer.mark === m) { composer.el.querySelector('textarea').focus({ preventScroll: true }); return; }
  unpress();
  hideQuoteChip();
  closeTextEdit(true);
  settleComposer();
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
/* The open note, when something else is about to take its place. What was
   written is kept; a new mark with nothing written was never made. */
function settleComposer() {
  if (!composer) return;
  var c = composer;
  if (c.el.querySelector('textarea').value.trim()) return c.commit();
  closeComposer();
  if (!c.editing) discard(c.mark, true);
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
function placeholderFor(t) {
  return { comment: 'What should change here?', remove: 'Why remove it? (optional)',
    point: 'What should happen here?', insert: 'What should happen here?' }[t] || '';
}
