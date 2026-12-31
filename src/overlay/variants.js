/* Variations.

   A mark can ask for several versions of the same change. The agent builds
   them all behind one switch — an attribute on <html> that only Tailr sets —
   and reports what to call them. The reviewer then flips between the real
   versions on the real page and keeps one; keeping it is itself a mark, so
   the losing versions and the switch leave the source through the same round
   trip everything else does. */
var VAR_MAX = 4;
function varAttr(ref) { return 'data-tailr-var-' + ref; }
function setFor(id) { return S.sets.find(function (s) { return s.id === id; }); }
function setLabel(s, i) { return (i && s.labels[i - 1]) || 'Version ' + i; }

/** Show one version of a set. `i` omitted means whatever is chosen, or the first. */
function showVariant(s, i) {
  var v = i || s.choice || 1;
  if (v < 1) v = 1;                       // discarding has no preview: the original is gone
  if (s.showing === v) return;
  s.showing = v;
  document.documentElement.setAttribute(varAttr(s.ref), String(v));
  // Style-only variations need nothing but the attribute; anything that has
  // to re-render gets told, rather than being left to poll for it.
  try {
    document.dispatchEvent(new CustomEvent('tailr:variant', {
      detail: { ref: s.ref, variant: v, label: setLabel(s, v), total: s.labels.length }
    }));
  } catch (e) {}
}
function showAllVariants() { S.sets.forEach(function (s) { showVariant(s); }); }

/** The agent reporting what it built. Idempotent: the run replays on reconnect. */
function addSet(ref, labels, selector) {
  var s = S.sets.find(function (x) { return x.ref === ref; });
  if (s) {
    s.labels = labels;
    if (selector) { s.selector = selector; s.el = null; }
    save(); showVariant(s); renderMarks(); renderIsland();
    return s;
  }
  // The set inherits the mark's address, so it must be built while that mark
  // is still staged — which is why the agent reports variations before it
  // reports the mark as applied.
  var m = S.marks.find(function (x) { return pad(x.n) === ref; });
  if (!m) return null;
  s = {
    id: 'v' + Date.now() + Math.random().toString(36).slice(2, 6),
    ref: ref, route: m.route, selector: selector || m.selector, address: m.address,
    snippet: m.snippet, tag: m.tag, x: m.x, y: m.y, point: isPoint(m),
    spot: m.spot, anchor: m.anchor,
    labels: labels, choice: null, el: selector ? null : (m.el || null)
  };
  S.sets.push(s);
  hush(false);
  save(); showVariant(s); renderMarks(); renderIsland();
  return s;
}

/** Keep version `i` of a set — or, at 0, keep none of them. */
function choose(id, i) {
  var s = setFor(id);
  if (!s || S.locked) return;
  cue('toggle');
  var existing = S.marks.find(function (m) {
    return m.type === 'choice' && m.setId === s.id && m.status !== 'served';
  });
  // Clicking the version already chosen takes the choice back, so a misclick
  // costs nothing and an undecided set stays undecided.
  if (s.choice === i) {
    s.choice = null;
    if (existing) removeMark(existing.id, true);
    showVariant(s); save(); renderMarks(); renderIsland();
    return;
  }
  s.choice = i;
  showVariant(s);
  var comment = i === 0
    ? 'Discard every version of ' + s.ref + ' and put the element back as it was.'
    : 'Keep version ' + i + ' (' + setLabel(s, i) + ') of ' + s.ref + '.';
  if (existing) {
    existing.variant = i;
    existing.label = i ? setLabel(s, i) : null;
    existing.comment = comment;
    save(); renderMarks(); renderIsland();
  } else {
    addMark('choice', s.el, {
      setId: s.id, variantOf: s.ref, variant: i, label: i ? setLabel(s, i) : null,
      comment: comment, route: s.route, selector: s.selector, address: s.address,
      snippet: s.snippet, tag: s.tag, x: s.x, y: s.y
    });
  }
}

/** The choice landed: the versions are gone from the source, so the switch goes too. */
function dropSet(id) {
  var s = setFor(id);
  if (!s) return;
  document.documentElement.removeAttribute(varAttr(s.ref));
  S.sets = S.sets.filter(function (x) { return x.id !== id; });
}

function undecided() { return S.sets.filter(function (s) { return s.choice == null; }); }

var vnodes = {}, vLeaveT = null;

/* The chooser sits on the element it belongs to, because the whole point is
   comparing versions of that element rather than of a description of it. */
function renderSets() {
  var seen = {};
  S.sets.forEach(function (s) {
    if (s.route !== routeKey()) return;
    if (!s.point && !(s.el && s.el.isConnected)) return;
    seen[s.id] = 1;
    var n = vnodes[s.id];
    if (!n) {
      n = document.createElement('div');
      n.className = 'vset';
      n.innerHTML = '<div class="ring"></div><div class="pt"></div><div class="vpill"></div>';
      layerFor(s).appendChild(n);
      vnodes[s.id] = n;
      n.__pill = n.querySelector('.vpill');
      if (!reduced) n.animate(
        [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 200, easing: EASE, composite: 'add' });
    }
    // Rewriting the pill under the pointer would tear out the tab being
    // hovered, so which version is lit is a class toggle, never a rebuild.
    if (n.__sig !== s.labels.join('|')) {
      n.__sig = s.labels.join('|');
      n.__pill.innerHTML = tabsHtml(s, 'vtab');
      unfit(n);
    }
    var tabs = n.querySelectorAll('.vtab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('on', s.choice === i + 1);
      tabs[i].classList.toggle('peek', s.showing === i + 1 && s.choice !== i + 1);
    }
    n.className = 'vset' + (s.point ? ' point' : '') + (S.locked ? ' locked' : '');
    position(n, s);
  });
  Object.keys(vnodes).forEach(function (id) {
    if (!seen[id]) { vnodes[id].remove(); delete vnodes[id]; }
  });
}

/* One tab per version. The number is always there; the words the agent gave
   it arrive on hover, widening the pill rather than covering the page. */
function tabsHtml(s, cls, focusable) {
  var h = '';
  for (var i = 1; i <= s.labels.length; i++) {
    h += '<button class="' + cls + (s.choice === i ? ' on' : '') +
      (s.showing === i && s.choice !== i ? ' peek' : '') + '"' +
      (focusable ? '' : ' tabindex="-1"') +
      ' data-act="pick" data-set="' + s.id + '" data-i="' + i + '"' +
      ' aria-label="Version ' + i + ': ' + esc(setLabel(s, i)).replace(/"/g, '&quot;') + '">' +
      '<span class="vt-n">' + i + '</span>' +
      '<span class="vt-l"><span>' + esc(setLabel(s, i)) + '</span></span></button>';
  }
  return h;
}

// hovering a version shows it on the page, so the comparison is between the
// real things rather than between two words about them
function onLayerOver(e) {
  var t = e.target.closest && e.target.closest('.vtab');
  if (!t) return;
  var id = t.getAttribute('data-set');
  if (!setFor(id)) return;
  clearTimeout(vLeaveT);
  // Every other set goes back to its own choice, so crossing straight from
  // one pill to another cannot leave the first one previewing.
  var i = Number(t.getAttribute('data-i'));
  S.sets.forEach(function (s) { showVariant(s, s.id === id ? i : 0); });
  renderSets();
}
/* A tab that grows under the pointer hands back a leave and an enter while
   the pointer has not moved. Reverting on the leave itself made the page
   flicker between versions, so the revert waits to be contradicted. */
function onLayerOut(e) {
  if (!(e.target.closest && e.target.closest('.vtab'))) return;
  clearTimeout(vLeaveT);
  vLeaveT = setTimeout(function () {
    S.sets.forEach(function (s) { showVariant(s); });
    renderSets();
  }, 140);
}

/* The pill on the page is small enough not to cover what it labels, which
   leaves it under the minimum target size and out of the tab order. This row
   is its equivalent: the same versions, named rather than hovered, reachable
   from the keyboard, and the only place a set can be turned down entirely. */
function setRowHtml(s) {
  return '<div class="li vli">' +
    '<span class="li-n">' + esc(s.ref) + '</span>' +
    '<span class="li-a">' + esc(s.address) + '</span>' +
    '<span class="vtabs">' + tabsHtml(s, 'vt', true) + '</span>' +
    '<button class="li-x' + (s.choice === 0 ? ' on' : '') + '" data-act="pick" data-set="' + s.id +
    '" data-i="0" title="Keep none of them" aria-label="Keep none of the versions of ' +
    esc(s.ref) + '">×</button></div>';
}

function syncVariants(variants) {
  if (!variants) return;
  Object.keys(variants).forEach(function (ref) {
    var v = variants[ref];
    var labels = (v && v.labels) || [];
    if (labels.length > 1) addSet(ref, labels, v.selector);
  });
}
