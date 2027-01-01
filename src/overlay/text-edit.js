/* Editing the page's text where it is. */
var textEdit = null;   // { mark, el, bar, start } while an inline text edit is open

/* What a double-click means to edit is the element that owns the whole
   visible string. Requiring a childless element missed most of the real web:
   a heading with one bold word, a button with an icon, a link inside a list
   item — all have element children and all are plainly text. Inline children
   are part of the string; a block-level descendant means this is a container,
   not a sentence. */
var BLOCK_SEL = 'address,article,aside,blockquote,canvas,dd,div,dl,dt,fieldset,figcaption,' +
  'figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,iframe,li,main,nav,ol,p,pre,section,' +
  'table,tbody,td,tfoot,th,thead,tr,ul,video';
/* Elements that hold a string rather than a layout. Climbing into one is how
   a click on a letter-span — the shape text animations and i18n wrappers
   leave behind — reaches the heading it belongs to, while a click on a label
   inside a flex row stays on the label instead of swallowing the row. */
var TEXT_TAG = /^(H1|H2|H3|H4|H5|H6|P|LI|DT|DD|TD|TH|CAPTION|FIGCAPTION|BLOCKQUOTE|LABEL|BUTTON|A|SUMMARY|LEGEND)$/;
function textHost(el) {
  if (!el || el.nodeType !== 1 || isOurs(el)) return null;
  var node = el;
  for (var hops = 0; hops < 4; hops++) {
    var p = node.parentElement;
    if (!p || p === document.body || p === document.documentElement || isOurs(p)) break;
    // a pure wrapper adds no text of its own; a text tag owns the line
    var wrapper = p.textContent.trim() === node.textContent.trim();
    if (!wrapper && !TEXT_TAG.test(p.tagName)) break;
    if (p.querySelector(BLOCK_SEL)) break;
    node = p;
  }
  if (!node.textContent.trim()) return null;
  if (node.querySelector(BLOCK_SEL)) return null;
  return node;
}

/* What is inside an element, and the way back to it. The nodes themselves and
   not copies: they are the application's, which may be listening to them and
   may go on to change them. */
function contentsOf(el) {
  return [].map.call(el.childNodes, function (n) {
    return n.nodeType === 1 ? { node: n, inside: contentsOf(n) } : { node: n, data: n.data };
  });
}
function putBack(el, was) {
  var same = el.childNodes.length === was.length && was.every(function (w, i) { return el.childNodes[i] === w.node; });
  if (!same) {
    while (el.firstChild) el.removeChild(el.firstChild);
    was.forEach(function (w) { el.appendChild(w.node); });
  }
  was.forEach(function (w) {
    if (w.inside) putBack(w.node, w.inside);
    else if (w.node.data !== w.data) w.node.data = w.data;
  });
}

function editText(el, existing) {
  // Re-opening an edit already in progress on this mark is a no-op, not a
  // second editor stacked on the first.
  if (textEdit && textEdit.mark.el === el) return;
  unpress();
  hideQuoteChip();
  closeTextEdit(false);
  settleComposer();

  var m = existing || markOn(el, 'text');
  var reopening = !!m;
  if (reopening) cue('page');
  var start;
  if (m) {
    // A reload puts the host's original string back. Put the staged after on
    // the element before editing so the reviewer sees what they already wrote,
    // and so Escape returns to that rather than wiping the mark.
    if (!m.was || m.was.el !== el) m.was = { el: el, inside: contentsOf(el) };
    if (m.after != null && el.textContent !== m.after) el.textContent = m.after;
    start = el.textContent;
  } else {
    start = el.textContent;
    m = addMark('text', el, { before: start, after: start });
    m.was = { el: el, inside: contentsOf(el) };
  }
  var was = contentsOf(el);

  el.setAttribute('data-tailr-editing', '');
  el.contentEditable = 'true';
  // App-like pages routinely set user-select:none, which leaves a
  // contenteditable element with no caret and no way to type into it. Tailr
  // is a guest and does not restyle the page, so this is scoped to the
  // element being edited and put back exactly as it was when editing ends.
  var priorStyle = el.getAttribute('style');
  // The mark's own ring already outlines what is being edited; the browser's
  // focus ring for a contenteditable would draw a second one over it.
  var priorRules = ['user-select', '-webkit-user-select', 'outline', 'outline-style', 'outline-width', 'outline-color'].map(function (k) {
    return [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)];
  });
  el.style.setProperty('user-select', 'text', 'important');
  el.style.setProperty('-webkit-user-select', 'text', 'important');
  el.style.setProperty('outline', 'none', 'important');
  el.focus();
  var sel = getSelection(); sel.selectAllChildren(el);

  // A first edit needs no chrome — the text is the answer. Reopening one
  // does: Escape alone cannot both cancel the tweak and delete the mark, so
  // a small bar carries Delete (revert to the original) and Done.
  var bar = null;
  if (reopening) {
    bar = document.createElement('div');
    bar.className = 'text-bar';
    bar.innerHTML =
      '<span class="c-badge">' + pad(m.n) + '</span>' +
      '<button class="ghost" data-act="delete" type="button">Delete</button>' +
      '<button class="paper" data-act="done" type="button">Done</button>';
    placeTextBar(bar, el.getBoundingClientRect());
    layer.appendChild(bar);
    if (!reduced) bar.animate([{ opacity: 0, transform: 'translateY(4px) scale(.98)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 200, easing: EASE });
    bar.addEventListener('mousedown', function (e) {
      // Keep focus on the editable; a mousedown on Done would blur first and
      // commit before the click handler runs.
      e.preventDefault();
    });
    bar.addEventListener('click', function (e) {
      var a = e.target.getAttribute && e.target.getAttribute('data-act');
      if (a === 'done') { e.preventDefault(); closeTextEdit(true); }
      if (a === 'delete') { e.preventDefault(); dropTextEdit(); }
    });
  }

  textEdit = { mark: m, el: el, bar: bar, start: start, was: was, priorStyle: priorStyle, priorRules: priorRules, fresh: !reopening };
  renderMarks();

  function onBlur() {
    // Clicks on the bar are handled above and never blur-commit.
    closeTextEdit(true);
  }
  function onKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      // Abandon this edit session: put the text back to how it began.
      closeTextEdit(false);
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeTextEdit(true); }
    // A button takes Space as a press of itself, and the space is lost.
    if (e.key === ' ' && !e.isComposing && el.closest('button, summary')) {
      e.preventDefault();
      document.execCommand('insertText', false, ' ');
    }
  }
  el.addEventListener('blur', onBlur);
  el.addEventListener('keydown', onKey);
  textEdit.onBlur = onBlur;
  textEdit.onKey = onKey;
}

function placeTextBar(bar, r) {
  var w = 168, gap = 8;
  var left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
  var top = r.bottom + gap;
  if (top + 44 > innerHeight) top = Math.max(8, r.top - 44 - gap);
  // Called every frame while the bar is open; most frames nothing moved.
  var moved = false;
  if (bar.__l !== left) { bar.__l = left; bar.style.left = left + 'px'; moved = true; }
  if (bar.__t !== top) { bar.__t = top; bar.style.top = top + 'px'; moved = true; }
  return moved;
}

/* The rules one by one, because a page's policy can keep a style attribute
   from applying, and then the attribute, so it reads as it did. An outline set
   in part has no shorthand, and one set by a variable has only that. */
function unstyle(te) {
  te.priorRules.forEach(function (x) { te.el.style.removeProperty(x[0]); });
  te.priorRules.forEach(function (x) { if (x[1]) te.el.style.setProperty(x[0], x[1], x[2]); });
  // Read first. Chromium and WebKit write the attribute when it is asked for,
  // and removing one they have yet to write leaves an empty one.
  var now = te.el.getAttribute('style');
  if (te.priorStyle === null) te.el.removeAttribute('style');
  else if (now !== te.priorStyle) te.el.setAttribute('style', te.priorStyle);
}

/* A browser writes some of the spaces typed into a page as non-breaking ones,
   and leaves them so. The ones the text already had are before or after what
   was changed, or still between the same two letters; the rest were typed, and
   are ordinary spaces. */
function plainSpaces(el, was) {
  var all = el.textContent, at = 0, head = 0, tail = 0;
  if (all.indexOf('\u00a0') < 0) return;
  var most = Math.min(all.length, was.length);
  while (head < most && all[head] === was[head]) head++;
  while (tail < most - head && all[all.length - 1 - tail] === was[was.length - 1 - tail]) tail++;
  var plain = all.replace(/\u00a0/g, function (c, i) {
    var had = i < head || i >= all.length - tail ||
      i > 0 && i + 1 < all.length && was.indexOf(all.slice(i - 1, i + 2)) >= 0;
    return had ? c : ' ';
  });
  var texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n;
  while ((n = texts.nextNode())) {
    var now = plain.substr(at, n.data.length);
    at += n.data.length;
    if (n.data !== now) n.data = now;
  }
}

/** Finish an inline text edit. `keep` false abandons the session without
    writing a new after — Delete uses dropTextEdit to revert the original. */
function closeTextEdit(keep) {
  if (!textEdit) return;
  var te = textEdit;
  var el = te.el;
  var m = te.mark;
  el.removeEventListener('blur', te.onBlur);
  el.removeEventListener('keydown', te.onKey);
  el.removeAttribute('contenteditable');
  el.removeAttribute('data-tailr-editing');
  unstyle(te);
  if (te.bar) te.bar.remove();
  textEdit = null;
  if (!keep) {
    putBack(el, te.was);
    // A brand-new mark that never left the original string is not a mark.
    // Quiet because this is the Escape/blur way out, and a key going down is
    // not something Tailr answers.
    if (te.start === m.before) { if (te.fresh) discard(m, true); else removeMark(m.id, true); }
    else { m.after = te.start; m.snippet = snippetOf(el); save(); renderMarks(); renderIsland(); }
    return;
  }
  plainSpaces(el, m.before);
  m.after = el.textContent;
  // Done pressed on a string that never changed: the mark goes, and says so.
  if (m.after === m.before) { if (te.fresh) discard(m); else removeMark(m.id); }
  else { cue('tick'); m.snippet = snippetOf(el); save(); renderMarks(); renderIsland(); }
}

/** Delete an existing text mark from its reopen bar: restore the original. */
function dropTextEdit() {
  if (!textEdit) return;
  var id = textEdit.mark.id;
  var te = textEdit;
  var el = te.el;
  el.removeEventListener('blur', te.onBlur);
  el.removeEventListener('keydown', te.onKey);
  el.removeAttribute('contenteditable');
  el.removeAttribute('data-tailr-editing');
  unstyle(te);
  if (te.bar) te.bar.remove();
  textEdit = null;
  // removeMark restores before onto the element, if it reads as the edit left it.
  putBack(el, te.was);
  removeMark(id);
}
