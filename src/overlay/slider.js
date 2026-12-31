/* Numerical slider.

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

function undecidedSlides() { return S.slides.filter(function (s) { return s.kept === undefined; }); }
var snodes = {};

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
    t.value = v;
    showSlide(cur, v);
    syncSlideInputs(n, cur, v);
  });
}

function syncSlideInputs(n, s, showing) {
  var range = n.querySelector('.slide-range');
  var num = n.querySelector('.slide-num');
  if (range && Number(range.value) !== showing) range.value = showing;
  if (num && root.activeElement !== num && Number(num.value) !== showing) num.value = showing;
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

function syncSliders(sliders) {
  if (!sliders) return;
  Object.keys(sliders).forEach(function (ref) {
    var v = sliders[ref];
    if (v && v.min != null && v.max != null) addSlide(ref, v);
  });
}
