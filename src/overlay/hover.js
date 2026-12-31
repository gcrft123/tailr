/* The hover inspector: the outline and the address on what the pointer is over, and
   the dot that shows where a point would go. */

/* The outline is drawn in pieces that never change size: four rounded
   corners, and four one-pixel strips stretched to length by a transform.
   Resizing a drawn outline repaints, and Chrome answers a repaint anywhere
   by walking the whole page's paint — about 2ms a frame on a few thousand
   elements, more on a real app, for as long as the pointer moves. Moved and
   stretched instead, it is the compositor's work alone, and it paints only
   when the key goes down. */
var hoverEl = document.createElement('div');
hoverEl.className = 'hover';
hoverEl.innerHTML =
  '<i class="hc tl"><b></b></i><i class="hc tr"><b></b></i>' +
  '<i class="hc bl"><b></b></i><i class="hc br"><b></b></i>' +
  '<i class="he t"></i><i class="he b"></i><i class="he l"></i><i class="he r"></i>' +
  '<div class="addr"></div>';
var addrEl = hoverEl.querySelector('.addr');
var ringEls = ['.hc.tl', '.hc.tr', '.hc.bl', '.hc.br', '.he.t', '.he.b', '.he.l', '.he.r']
  .map(function (q) { return hoverEl.querySelector(q); });
var RING_R = 3;   // rounded.ring
function snap(v) { var d = window.devicePixelRatio || 1; return Math.round(v * d) / d; }
function setT(el, t) { if (el.__t !== t) { el.__t = t; el.style.transform = t; return true; } return false; }
/** The outline around a box, in its layer's pixels. Returns whether it moved. */
function ring(x, y, w, h) {
  // The halo pair, normal or pressed: ink then halo, outward from the edge.
  var T = hoverEl.classList.contains('press') ? 3.5 : 2, R = RING_R;
  x = snap(x); y = snap(y); w = snap(w); h = snap(h);
  var sw = Math.max(0, w - 2 * R), sh = Math.max(0, h - 2 * R);
  var e = ringEls, moved = false;
  if (setT(e[0], 'translate(' + (x - T) + 'px,' + (y - T) + 'px)')) moved = true;
  if (setT(e[1], 'translate(' + (x + w - R) + 'px,' + (y - T) + 'px)')) moved = true;
  if (setT(e[2], 'translate(' + (x - T) + 'px,' + (y + h - R) + 'px)')) moved = true;
  if (setT(e[3], 'translate(' + (x + w - R) + 'px,' + (y + h - R) + 'px)')) moved = true;
  if (setT(e[4], 'translate(' + (x + R) + 'px,' + (y - T) + 'px) scale(' + sw + ',1)')) moved = true;
  if (setT(e[5], 'translate(' + (x + R) + 'px,' + (y + h) + 'px) scale(' + sw + ',1)')) moved = true;
  if (setT(e[6], 'translate(' + (x - T) + 'px,' + (y + R) + 'px) scale(1,' + sh + ')')) moved = true;
  if (setT(e[7], 'translate(' + (x + w) + 'px,' + (y + R) + 'px) scale(1,' + sh + ')')) moved = true;
  if (setT(addrEl, 'translate(' + x + 'px,' + (y - 19) + 'px)')) moved = true;
  return moved;
}
/* The outline glides from the element it was on to the one under the
   pointer instead of jumping there, so the eye follows it to the next box
   rather than finding it again. Short and front-loaded, so it never trails a
   pointer that has stopped. It travels in viewport pixels, which lets it
   cross from the page into a fixed header without a seam. */
var GLIDE = 110;
/* The address is read once the pointer rests, not while it travels, so it
   steps aside on the way and comes back with the new one on arrival. New
   text is the one thing in the outline that repaints, and repainting on
   every element crossed was most of what holding the key still cost. */
var SETTLE = 70;
var hov = { el: null, from: null, t0: 0, cur: null, addrAt: 0 };
function resetHover() { hov.el = null; hov.from = null; hov.cur = null; hov.addrAt = 0; }
function drawHover(el, r, origin, want, now) {
  if (hov.el !== el) {
    var first = !(hov.cur && hoverEl.isConnected);
    hov.from = (!first && !reduced) ? hov.cur : null;
    hov.t0 = now; hov.el = el;
    if (first) { setAddr(addressOf(el)); hov.addrAt = 0; }
    else {
      if (!addrEl.classList.contains('stale')) addrEl.classList.add('stale');
      hov.addrAt = now + SETTLE;
    }
  }
  var settling = false;
  if (hov.addrAt) {
    if (now >= hov.addrAt) {
      hov.addrAt = 0;
      setAddr(addressOf(el));
      addrEl.classList.remove('stale');
    } else settling = true;
  }
  var x = r.left, y = r.top, w = r.width, h = r.height, gliding = false;
  if (hov.from) {
    var p = (now - hov.t0) / GLIDE;
    if (p < 1) {
      var k = 1 - Math.pow(1 - Math.max(0, p), 3);
      x = hov.from.l + (x - hov.from.l) * k;
      y = hov.from.t + (y - hov.from.t) * k;
      w = hov.from.w + (w - hov.from.w) * k;
      h = hov.from.h + (h - hov.from.h) * k;
      gliding = true;
    } else hov.from = null;
  }
  hov.cur = { l: x, t: y, w: w, h: h };
  if (hoverEl.parentNode !== want) want.appendChild(hoverEl);
  var off = want === docLayer ? origin : ZERO;
  var moved = ring(x - off.left, y - off.top, w, h);
  return gliding || settling || moved;
}
function setAddr(a) { if (addrEl.textContent !== a) addrEl.textContent = a; }
var ghostEl = document.createElement('div');
ghostEl.className = 'pindot';

// Modifier+Shift pins a dot to the cursor; it can be dropped anywhere on screen.
function updateGhost(x, y) {
  if (!ghostEl.isConnected) layer.appendChild(ghostEl);
  ghostEl.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}
function hideGhost() { if (ghostEl.isConnected) ghostEl.remove(); }

function showHover(on) {
  var v = on ? '' : '0';
  if (hoverEl.style.opacity !== v) hoverEl.style.opacity = v;
}

function unpress() {
  if (!hoverEl.classList.contains('press')) return;
  hoverEl.classList.remove('press');
  wake();
}
