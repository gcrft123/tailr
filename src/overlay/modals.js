/* Above modals.

   A modal dialog is in the top layer, and the rest of the document is inert.
   The host has to be in that layer or the reviewer never sees the hover, and
   it has to be inside the dialog or the caret cannot leave the dialog — a
   focus trap asks `contains`, and a node in the top layer that is not a
   descendant is still inert. `showPopover` is what escapes a transformed
   dialog: fixed positioning alone would be trapped in its box. */
var openedModals = [], parking = false, parkFrame = 0, modalObs = null;
function shown(el) {
  if (!el || !el.isConnected || el.hidden) return false;
  if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
  return !!el.getClientRects().length;
}
function focusShell(el) {
  if (!el || el.tagName !== 'DIALOG') return el;
  var nodes = el.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]');
  var best = el;
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i] === host || host.contains(nodes[i]) || !shown(nodes[i])) continue;
    best = nodes[i];
  }
  return best;
}
function modalFrom(el) {
  var n = el;
  while (n && n !== host) {
    if (n.nodeType === 1) {
      if (n.tagName === 'DIALOG' && n.open) {
        var modal = false;
        try { modal = n.matches(':modal'); } catch (e) { modal = true; }
        if (modal) return focusShell(n);
      }
      if (n.getAttribute && n.getAttribute('aria-modal') === 'true' && shown(n)) return n;
    }
    var root = n.getRootNode && n.getRootNode();
    n = n.parentElement || (root && root.host) || null;
  }
  return null;
}
function modalShell() {
  for (var i = openedModals.length - 1; i >= 0; i--) {
    var d = openedModals[i];
    if (d && d.isConnected && d.open && d.tagName === 'DIALOG') return focusShell(d);
  }
  var dialogs = document.querySelectorAll('dialog[open]');
  for (var j = dialogs.length - 1; j >= 0; j--) {
    var dlg = dialogs[j];
    if (dlg === host || host.contains(dlg)) continue;
    var isModal = false;
    try { isModal = dlg.matches(':modal'); } catch (e) { isModal = true; }
    if (isModal) return focusShell(dlg);
  }
  var nodes = document.querySelectorAll('[aria-modal="true"]');
  for (var k = nodes.length - 1; k >= 0; k--) {
    var n = nodes[k];
    if (n === host || host.contains(n) || !shown(n)) continue;
    return n;
  }
  return null;
}
function currentModal() {
  return modalFrom(document.activeElement) || (S.hover && modalFrom(S.hover)) || modalShell();
}
function raised() {
  try { return typeof host.showPopover === 'function' && host.matches(':popover-open'); }
  catch (e) { return false; }
}
function raise() {
  if (typeof host.showPopover !== 'function') { host.removeAttribute('popover'); return; }
  var ta = composer && composer.el && composer.el.querySelector('textarea');
  if (!host.hasAttribute('popover')) host.setAttribute('popover', 'manual');
  try {
    if (host.matches(':popover-open')) host.hidePopover();
    host.showPopover();
  } catch (e) {
    try { host.removeAttribute('popover'); } catch (e2) {}
    return;
  }
  if (ta) setTimeout(function () { try { ta.focus({ preventScroll: true }); } catch (err) {} }, 0);
}
/* Back to a normal fixed box. A closed popover is display:none, so the
   attribute has to come off, not merely hide. */
function sink() {
  try { if (host.matches(':popover-open')) host.hidePopover(); } catch (e) {}
  host.removeAttribute('popover');
}
function park() {
  if (parking) return;
  parking = true;
  try {
    var shell = currentModal();
    var parent = shell || document.documentElement;
    if (parent === host || host.contains(parent)) parent = document.documentElement;
    if (!parent) return;   // between one <html> and the next
    var moved = !host.isConnected || host.parentNode !== parent;
    if (moved) {
      parent.appendChild(host); unzoom();
      // Taken off the page before its first frame, which then had nothing to draw on.
      if (!drawn) requestAnimationFrame(firstFrame);
    }
    if (shell) { if (moved || !raised()) raise(); }
    else if (host.hasAttribute('popover')) sink();
  } finally {
    parking = false;
  }
}
function parkSoon() {
  if (parkFrame) return;
  parkFrame = requestAnimationFrame(function () { parkFrame = 0; park(); });
}
function rememberModal(d) {
  openedModals = openedModals.filter(function (x) { return x !== d && x.isConnected; });
  openedModals.push(d);
}
function onBeforeToggle(e) {
  if (!e.target || e.target === host || e.newState !== 'closed') return;
  if (e.target.contains && e.target.contains(host)) {
    parking = true;
    document.documentElement.appendChild(host);
    parking = false;
  }
}
function onToggle(e) {
  if (!e.target || e.target === host) return;
  if (e.target.tagName === 'DIALOG') {
    if (e.newState === 'open') rememberModal(e.target);
    else openedModals = openedModals.filter(function (d) { return d !== e.target; });
  }
  park();
}
/* An application can open a modal without a toggle event: an aria-modal box, or
   a <dialog> that arrives already open. */
function watchModals() {
  if (typeof MutationObserver === 'function') {
    modalObs = new MutationObserver(function (records) {
      if (!host.isConnected) { parkSoon(); return; }
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (rec.type === 'attributes') {
          var t = rec.target;
          if (t && t !== host && (t.tagName === 'DIALOG' || t === host.parentNode ||
              (t.getAttribute && t.getAttribute('aria-modal') === 'true'))) {
            parkSoon(); return;
          }
          continue;
        }
        var lists = [rec.addedNodes, rec.removedNodes];
        for (var a = 0; a < lists.length; a++) {
          var nodes = lists[a];
          for (var j = 0; j < nodes.length; j++) {
            var n = nodes[j];
            if (!n || n.nodeType !== 1 || n === host) continue;
            if (n.tagName === 'DIALOG' || (n.getAttribute && n.getAttribute('aria-modal') === 'true') ||
                (n.querySelector && n.querySelector('dialog[open], [aria-modal="true"]'))) {
              parkSoon(); return;
            }
          }
        }
      }
    });
    // The document and not <html>, which an application can replace.
    modalObs.observe(document, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['open', 'aria-modal', 'aria-hidden', 'hidden']
    });
  }
}
function unwatchModals() {
  if (modalObs) { modalObs.disconnect(); modalObs = null; }
  if (parkFrame) { cancelAnimationFrame(parkFrame); parkFrame = 0; }
}
