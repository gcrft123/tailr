/* Comments on selected text.

   Selecting text is something a reviewer already does without thinking, and
   it needs no key: selecting moves no focus and follows no link, so the app
   is untouched by it. Once a selection settles, a small Comment button
   offers itself beside it. Taking it makes an ordinary comment on the
   element that owns those words, narrowed to them: the batch carries the
   words as `quote`, and the page underlines them rather than outlining the
   whole element.

   The words are held as a Range while the page keeps the nodes, and found
   again by their text when it doesn't — after a reload, or a re-render.
   `qoff` is where they started in the element's text, which is what tells
   two copies of the same phrase apart. */
var QUOTE_MAX = 2000;
var quoteChip = null;    // { el: button, q } while the button is offered
var selecting = false;   // a pointer is down and may be dragging out a selection
var offerT = null;
var QUOTE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
  '<path d="M2.5 3.75A1.75 1.75 0 0 1 4.25 2h5.5a1.75 1.75 0 0 1 1.75 1.75v3.5A1.75 1.75 0 0 1 9.75 9H6.5L4 11.25V9h0A1.75 1.75 0 0 1 2.5 7.25Z" ' +
  'stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';

/** The element's text, as one string, with the text node each part came from. */
function textMap(el) {
  var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), parts = [], text = '', n;
  while ((n = w.nextNode())) { parts.push({ node: n, at: text.length }); text += n.data; }
  return { parts: parts, text: text };
}
function boundary(parts, i, end) {
  for (var k = 0; k < parts.length; k++) {
    var p = parts[k], len = p.node.data.length;
    // An end that falls between two nodes belongs to the first, a start to the second.
    if (end ? i <= p.at + len : i < p.at + len) return { node: p.node, off: i - p.at };
  }
  return null;
}
function findQuote(el, quote, off) {
  var map = textMap(el);
  var at = (typeof off === 'number' && map.text.substr(off, quote.length) === quote)
    ? off : map.text.indexOf(quote);
  if (at < 0) return null;
  var a = boundary(map.parts, at, false), b = boundary(map.parts, at + quote.length, true);
  if (!a || !b) return null;
  var r = document.createRange();
  r.setStart(a.node, a.off);
  r.setEnd(b.node, b.off);
  return r;
}
/** Where a quote mark's words are now, or null when the page no longer has them. */
function quoteRange(m) {
  var r = m.range;
  if (r && !r.collapsed && r.startContainer.isConnected && r.endContainer.isConnected) return r;
  m.range = null;
  if (!(m.el && m.el.isConnected) || m.rangeMiss === m.el) return null;
  m.range = findQuote(m.el, m.quote, m.qoff);
  // A miss is remembered against the element, so a page that has changed the
  // words is not searched again every frame. Reconcile clears it.
  m.rangeMiss = m.range ? null : m.el;
  return m.range;
}
/* A range follows edits to its nodes, so one that is still connected can be
   holding different words. Checked on reconcile's beat, not every frame. */
function recheckQuote(m) {
  if (!m.quote) return;
  if (m.range && m.range.toString() !== m.quote) m.range = null;
  m.rangeMiss = null;
  var has = !!quoteRange(m);
  var n = nodes[m.id];
  if (!n) return;
  // Lines can re-wrap inside the same box; the next frame draws them again.
  n.__w = null;
  wake();
  if (n.classList.contains('quote') !== has) renderMarks();
}

/** One rect per line of the range's text, in viewport pixels. */
function lineRects(r) {
  var raw = [], root = r.commonAncestorContainer;
  if (root.nodeType === 3) raw = Array.prototype.slice.call(r.getClientRects());
  else {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      if (!r.intersectsNode(n) || !n.data.trim()) continue;
      var sub = document.createRange();
      sub.selectNodeContents(n);
      if (n === r.startContainer) sub.setStart(n, r.startOffset);
      if (n === r.endContainer) sub.setEnd(n, r.endOffset);
      raw = raw.concat(Array.prototype.slice.call(sub.getClientRects()));
    }
  }
  var lines = [];
  raw.filter(function (x) { return x.width > 0.5 && x.height > 0.5; })
    .sort(function (a, b) { return a.top - b.top || a.left - b.left; })
    .forEach(function (x) {
      var l = lines[lines.length - 1];
      var overlap = l ? Math.min(l.bottom, x.bottom) - Math.max(l.top, x.top) : 0;
      if (l && overlap > Math.min(l.bottom - l.top, x.height) / 2) {
        l.left = Math.min(l.left, x.left); l.right = Math.max(l.right, x.right);
        l.top = Math.min(l.top, x.top); l.bottom = Math.max(l.bottom, x.bottom);
      } else lines.push({ left: x.left, right: x.right, top: x.top, bottom: x.bottom });
    });
  return lines;
}
/* The words are underlined, a halo-paired stroke under each line, and the
   number sits where they start rather than at the corner of their box —
   which, for words that begin mid-line, is somewhere they are not. It sits
   clear above the first line: half over it, as an element's badge sits on
   its corner, it would cover the first letters it labels. */
function drawQuote(n, o, box) {
  var lines = n.__lines;
  if (!lines) {
    lines = n.__lines = document.createElement('div');
    lines.className = 'qlines';
    n.insertBefore(lines, n.firstChild);
  }
  var r = quoteRange(o);
  var rects = r ? lineRects(r) : [];
  while (lines.children.length > rects.length) lines.lastChild.remove();
  rects.forEach(function (x, i) {
    var line = lines.children[i] || lines.appendChild(document.createElement('i'));
    // Compared first: most frames nothing moved. Set from script, because a
    // page's policy can refuse a style attribute written in HTML.
    var css = 'transform:translate(' + px(x.left - box.left) + 'px,' + px(x.bottom - box.top) +
      'px);width:' + px(x.right - x.left) + 'px';
    if (line.__css !== css) { line.__css = css; line.style.cssText = css; }
  });
  var first = rects[0];
  n.__badge.style.left = first ? px(first.left - box.left - 1) + 'px' : '';
  n.__badge.style.top = first ? px(first.top - box.top - 15) + 'px' : '';
}

/* The range shrunk to the words in it. A triple-click selects a paragraph by
   ending just past it, in its parent, and a double-click can take the space
   after a word; either way the element that owns the words is the one the
   words are in, not the one the selection happened to end in. */
function trimRange(r) {
  var root = r.commonAncestorContainer, texts = [];
  if (root.nodeType === 3) texts = [root];
  else {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) if (r.intersectsNode(n)) texts.push(n);
  }
  var first = null, last = null;
  texts.forEach(function (t) {
    var a = t === r.startContainer ? r.startOffset : 0;
    var b = t === r.endContainer ? r.endOffset : t.data.length;
    var seg = t.data.slice(a, b), lead = seg.search(/\S/);
    if (lead < 0) return;
    if (!first) first = { node: t, off: a + lead };
    last = { node: t, off: a + seg.replace(/\s+$/, '').length };
  });
  if (!first) return null;
  var out = document.createRange();
  out.setStart(first.node, first.off);
  out.setEnd(last.node, last.off);
  return out;
}

/* What the current selection would make a mark of, or null when it is not
   something to offer a comment on. */
function selectionQuote() {
  if (S.ending || S.armed || composer || textEdit) return null;
  var sel = document.getSelection ? document.getSelection() : null;
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  // Text being typed is the app's, or Tailr's own.
  var act = document.activeElement;
  if (act && (isOurs(act) || act.tagName === 'INPUT' || act.tagName === 'TEXTAREA' ||
      act.isContentEditable)) return null;
  var r = trimRange(sel.getRangeAt(0));
  if (!r) return null;
  var text = r.toString();
  if (text.length > QUOTE_MAX) return null;
  var c = r.commonAncestorContainer;
  var el = c.nodeType === 1 ? c : c.parentElement;
  // A selection across the whole page is not a passage of it.
  if (!el || el === document.body || el === document.documentElement || isOurs(el)) return null;
  if (el.isContentEditable) return null;
  var target = textHost(el) || el;
  var pre = document.createRange();
  pre.setStart(target, 0);
  pre.setEnd(r.startContainer, r.startOffset);
  var backward = false;
  try {
    backward = sel.anchorNode !== sel.focusNode
      ? !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING)
      : sel.focusOffset < sel.anchorOffset;
  } catch (e) {}
  return { el: target, text: text, offset: pre.toString().length, range: r, backward: backward };
}

function hideQuoteChip() {
  clearTimeout(offerT); offerT = null;
  if (!quoteChip) return;
  quoteChip.el.remove();
  quoteChip = null;
}
function offerSoon(ms) {
  clearTimeout(offerT);
  offerT = setTimeout(offerQuote, ms);
}
function offerQuote() {
  offerT = null;
  if (selecting || !drawn) return;
  var q = selectionQuote();
  if (!q) return hideQuoteChip();
  // Already offered for these words: leave it where it is.
  if (quoteChip && quoteChip.q.el === q.el && quoteChip.q.text === q.text &&
      quoteChip.q.offset === q.offset) return;
  hideQuoteChip();
  var lines = lineRects(q.range);
  if (!lines.length) return;
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'qchip';
  b.setAttribute('aria-label', 'Comment on the selected text');
  b.innerHTML = QUOTE_ICON + '<span>Comment</span>';
  // Pressing it must not first take the selection it is about to comment on.
  b.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });
  b.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation();
    quoteSelected(q);
  });
  var want = pinned(q.el) ? layer : docLayer;
  want.appendChild(b);
  quoteChip = { el: b, q: q };
  // Centred on the end the reviewer let go of, and outside the selection on
  // that side: below a selection dragged downward, above one dragged up, so
  // it lands by the pointer and never over the words it is offering.
  var first = lines[0], last = lines[lines.length - 1];
  var x = q.backward ? first.left : last.right;
  var w = b.offsetWidth || 96, h = b.offsetHeight || 28;
  var left = Math.min(Math.max(EDGE, x - w / 2), innerWidth - EDGE - w);
  var above = first.top - GAP - h, below = last.bottom + GAP;
  var top = q.backward ? (above >= EDGE ? above : below) : (below + h <= innerHeight - EDGE ? below : above);
  var off = want === docLayer ? docLayer.getBoundingClientRect() : ZERO;
  b.style.transform = 'translate(' + px(left - off.left) + 'px,' + px(top - off.top) + 'px)';
  // The rise is added to the transform that places it; on its own, the
  // scale would scale that offset too and slide the button in from the
  // page's corner. The fade is separate, because added to 1 it is no fade.
  if (!reduced) {
    b.animate([{ transform: 'translateY(4px) scale(.96)' }, { transform: 'translateY(0) scale(1)' }],
      { duration: 140, easing: EASE, composite: 'add' });
    b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: EASE });
  }
}
function quoteSelected(q) {
  hideQuoteChip();
  try { document.getSelection().removeAllRanges(); } catch (e) {}
  var existing = S.marks.find(function (m) {
    return m.quote && m.status !== 'served' && m.el === q.el && m.quote === q.text && m.qoff === q.offset;
  });
  if (existing) return openComposer(existing, markRect(existing), true);
  var m = addMark('comment', q.el, { quote: q.text, qoff: q.offset, range: q.range });
  openComposer(m, markRect(m));
}
function onSelDown(e) {
  if (e.button !== 0 || isOurs(e.target)) return;
  selecting = true;
  hideQuoteChip();
}
function onSelUp() {
  if (!selecting) return;
  selecting = false;
  // The selection is final once the press that made it has let go.
  offerSoon(0);
}
// Keyboard selection, a double-click on a word, and the selection going away.
function onSelChange() {
  if (selecting) return;
  offerSoon(120);
}
