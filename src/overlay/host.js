/* The overlay's element on the page, its shadow root, and the layers inside. */
var host = document.createElement('div');
host.setAttribute('data-tailr', '');
/* The host sits at the document's origin rather than over the viewport, so
   the marks inside it ride the page's own scroll. The browser scrolls a page
   off the main thread; anything placed by script over a fixed layer catches
   up a frame later at best, and on a busy dev build visibly swims behind
   what it marks. Everything that belongs to the viewport — the island, the
   composer — is position:fixed inside it, which an untransformed host does
   not capture.

   It is a viewport wide and no height. Clipping the width keeps a mark on
   something scrolled sideways out of a carousel from widening the page;
   nothing Tailr draws may give the host a scrollbar it did not have.

   These also undo the UA stylesheet for a popover. The attribute itself is
   added only while a modal is open — a popover that is not showing is
   display:none, and one that is showing on an ordinary page sits in the top
   layer, where Chromium can swallow the click that would have made the first
   mark.

   The reset comes first, and here as well as in the shadow root's own :host
   rule: that one loses to any rule of the page's that matches this element.
   Important, because the page's rule can be. */
host.style.cssText = ('all:initial;direction:ltr;position:absolute;top:0;left:0;right:auto;bottom:auto;margin:0;padding:0;' +
  'border:none;width:100%;height:0;background:transparent;overflow-x:clip;overflow-y:visible;' +
  'overflow-anchor:none;pointer-events:none;z-index:2147483647').replace(/;|$/g, ' !important$&');
var root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<div class="doc"></div><div class="layer"></div><div class="island" part="island"></div>';
/* A sheet made here is not the page's content, so a policy that refuses inline
   styles does not refuse this one. A <style> is for browsers without them. */
function dress() {
  try {
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT());
    root.adoptedStyleSheets = [sheet];
  } catch (e) {
    var style = document.createElement('style');
    style.textContent = CSS_TEXT();
    root.insertBefore(style, root.firstChild);
  }
}
dress();
var layer, docLayer, island;
function attachHost() {
  document.documentElement.appendChild(host);
  layer = root.querySelector('.layer');
  docLayer = root.querySelector('.doc');
  island = root.querySelector('.island');
}

/* A page that zooms itself with CSS `zoom` on <html> (or on the dialog the
   host is parked in) zooms the host too, by inheritance. The page's rects
   already come back zoomed, so every position written from them would be
   scaled a second time. Cancelling what the host inherits puts it back in
   the pixels the page is measured in. Browser zoom is not CSS zoom: it
   scales both sides alike and reads as 1 here. */
var inherited = 1;
function unzoom() {
  var z = zoomOf(host.parentElement);
  if (z === inherited) return;
  inherited = z;
  host.style.setProperty('zoom', z === 1 ? '' : String(1 / z), 'important');   // as the reset is
}

/* WebKit measures a page with its zoom in it, as the others do, and has no
   `currentCSSZoom` to ask. A browser from before rects had it measures an
   element as it is laid out, and there is nothing to cancel. */
function zoomOf(el) {
  if (!el) return 1;
  if (el.currentCSSZoom) return el.currentCSSZoom;
  var z = 1;
  for (var n = el; n; n = n.parentElement || n.getRootNode().host) z *= Number(getComputedStyle(n).zoom) || 1;
  return z !== 1 && Math.abs(el.getBoundingClientRect().width - el.offsetWidth) < 1 ? 1 : z;
}

function isOurs(el) { return !el || el === host || host.contains(el) || el.closest && el.closest('[data-tailr]'); }
