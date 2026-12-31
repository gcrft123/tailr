/* Every style the overlay has, for inside its shadow root. They are in one file
   because their order matters from one feature to the next: of two rules that are
   equally specific, the later one wins. */
function CSS_TEXT() { return `
:host{all:initial;direction:ltr}
/* user-authored text keeps its own direction inside our LTR chrome */
.li-c,.bmeta,.composer textarea,.c-addr{unicode-bidi:plaintext}
*{box-sizing:border-box;margin:0;padding:0;font-family:ui-sans-serif,-apple-system,'SF Pro Text','Segoe UI',system-ui,sans-serif}
.layer{position:fixed;inset:0;pointer-events:none}
.hush > .mark,.hush > .vset,.hush > .slide{visibility:hidden}
/* Marks on the page itself, in document pixels: the page's scroll carries them */
.doc{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none}

/* halo-paired outlines: read on white, black, or a photograph */
.mark{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.mark .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px #0B0B0C, 0 0 0 2px rgba(255, 255, 255, 0.92)}
/* The hover outline, as pieces that only ever move: see ring(). Each strip is
   the halo pair one pixel long, stretched; each corner is the same pair round
   a 3px radius, clipped to the quadrant it turns. */
.hover{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none}
.hc,.he{position:absolute;top:0;left:0;transform-origin:0 0;will-change:transform;display:block}
.he.t,.he.b{width:1px;height:2px}
.he.l,.he.r{width:2px;height:1px}
.he.t{background:linear-gradient(to bottom,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.b{background:linear-gradient(to top,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.l{background:linear-gradient(to right,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.he.r{background:linear-gradient(to left,rgba(255, 255, 255, 0.92) 1px,#0B0B0C 1px)}
.hc{width:5px;height:5px;overflow:hidden}
.hc b{position:absolute;width:24px;height:24px;border-radius:3px;
  box-shadow:0 0 0 1px #0B0B0C, 0 0 0 2px rgba(255, 255, 255, 0.92)}
.hc.tl b{left:2px;top:2px}.hc.tr b{right:2px;top:2px}.hc.bl b{left:2px;bottom:2px}.hc.br b{right:2px;bottom:2px}
/* the press registered: the outline takes the weight of a finger on it */
.hover.press .he.t,.hover.press .he.b{height:3.5px}
.hover.press .he.l,.hover.press .he.r{width:3.5px}
.hover.press .he.t{background:linear-gradient(to bottom,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.b{background:linear-gradient(to top,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.l{background:linear-gradient(to right,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .he.r{background:linear-gradient(to left,rgba(255, 255, 255, 0.92) 1.5px,#0B0B0C 1.5px)}
.hover.press .hc{width:6.5px;height:6.5px}
.hover.press .hc b{box-shadow:0 0 0 2px #0B0B0C, 0 0 0 3.5px rgba(255, 255, 255, 0.92)}
.hover.press .hc.tl b{left:3.5px;top:3.5px}.hover.press .hc.tr b{right:3.5px;top:3.5px}
.hover.press .hc.bl b{left:3.5px;bottom:3.5px}.hover.press .hc.br b{right:3.5px;bottom:3.5px}
.mark.t-remove .ring{box-shadow:0 0 0 1.5px #E8483C, 0 0 0 2.5px rgba(255, 255, 255, 0.92)}
.mark.served .ring{box-shadow:0 0 0 1px rgba(11, 11, 12, 0.28), 0 0 0 2px rgba(255, 255, 255, 0.5)}
.hover .addr.stale{opacity:0;transition-duration:60ms}
.hover .addr{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform,opacity;
  transition:opacity 90ms ease;
  height:17px;display:flex;align-items:center;
  padding:0 6px;background:#0B0B0C;color:#fff;border-radius:5px;
  font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;letter-spacing:-.01em;
  white-space:nowrap;box-shadow:0 0 0 1px rgba(255, 255, 255, 0.5);
  max-width:min(340px,90vw);overflow:hidden;text-overflow:ellipsis}
.mark .badge{position:absolute;left:-1px;top:-9px;pointer-events:auto;cursor:pointer;transition:opacity .12s;min-width:17px;height:17px;padding:0 4px;
  display:flex;align-items:center;justify-content:center;background:#0B0B0C;color:#fff;
  border-radius:5px;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.65)}
.mark.t-remove .badge{background:#E8483C}
.mark.served .badge{background:rgba(11, 11, 12, 0.35)}
.mark .pt{display:none}
.mark.point .ring{display:none}
.mark.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
.mark.point .badge{left:10px;top:-8px}
.mark.composing .badge{opacity:0}
/* A comment on some of an element's words underlines them instead of outlining
   the element: the halo pair as a stroke under each line. */
.mark.quote .ring{display:none}
.mark.served .qlines i{background:rgba(11, 11, 12, 0.28);box-shadow:0 0 0 1px rgba(255, 255, 255, 0.5)}
.qlines{position:absolute;top:0;left:0;width:0;height:0}
.mark:not(.quote) .qlines{display:none}
.qlines i{position:absolute;top:0;left:0;display:block;height:2px;border-radius:1px;background:#0B0B0C;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.92)}
/* offered beside a selection: comment on those words */
.qchip{position:absolute;top:0;left:0;pointer-events:auto;display:flex;align-items:center;gap:5px;
  height:28px;padding:0 11px 0 9px;background:#0B0B0C;color:#fff;font-size:12px;font-weight:650;
  border-radius:999px;white-space:nowrap;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.qchip:hover{background:#1A1B1E}
.qchip:active{scale:.97}
.qchip svg{display:block;flex:none}
.pindot{position:absolute;top:0;left:0;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92);pointer-events:none}

/* the version chooser — one pill per set, sitting on its own element */
.vset{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.vset .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px rgba(11, 11, 12, 0.30), 0 0 0 2px rgba(255, 255, 255, 0.65)}
.vset .pt{display:none}
.vset.point .ring{display:none}
.vset.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
/* Clear of the element rather than half over it, the way the reference badges
   sit: this one is a control, and it is large enough to hide the thing it is
   offering versions of. Near a viewport edge, fitPill flips or slides it. */
.vpill{position:absolute;left:-1px;top:-26px;display:flex;align-items:center;gap:2px;padding:2px;
  pointer-events:auto;background:#0B0B0C;border-radius:999px;
  box-shadow:0 4px 14px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.vset.point .vpill{left:10px;top:-11px}
.vset.locked .vpill{pointer-events:none}
.vset.locked .vpill > *{opacity:.45}
.vtab,.vt{display:flex;align-items:center;background:transparent;color:rgba(255, 255, 255, 0.56);
  height:18px;padding:0;border-radius:999px;font-size:10px;font-weight:700;
  font-variant-numeric:tabular-nums;overflow:hidden}
.vtab .vt-n,.vt .vt-n{width:18px;flex:0 0 18px;text-align:center;line-height:18px}
/* the words the agent gave a version: no width until it is reached for, then
   the pill grows to make room rather than putting anything over the page */
.vtab .vt-l,.vt .vt-l{display:grid;grid-template-columns:0fr;
  transition:grid-template-columns 340ms ${EASE},opacity 140ms ease}
.vtab .vt-l > span,.vt .vt-l > span{overflow:hidden;white-space:nowrap;font-size:10.5px;font-weight:650;
  letter-spacing:-.005em;max-width:150px;text-overflow:ellipsis}
.vtab.peek,.vtab.on,.vt.peek,.vt.on{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.vtab.on,.vt.on{background:#F2EDE1;color:#0B0B0C}
/* On the page the width follows the pointer alone. Tying it to state as well
   let a class the pointer had just caused feed back into the geometry the
   pointer was standing on. */
.vtab:hover .vt-l,.vt:hover .vt-l,.vt.peek .vt-l,.vt:focus-visible .vt-l{
  grid-template-columns:1fr;padding-right:7px}
.vtab:hover,.vt:hover{color:#FFFFFF}
.vtab.on:hover,.vt.on:hover{color:#0B0B0C}

/* numerical slider — continuous parameter on the element, like a version pill.
   Preferred clear above it; fitPill flips or slides it against a viewport edge. */
.slide{position:absolute;top:0;left:0;pointer-events:none;will-change:transform}
.slide .ring{position:absolute;inset:0;border-radius:3px;
  box-shadow:0 0 0 1px rgba(11, 11, 12, 0.30), 0 0 0 2px rgba(255, 255, 255, 0.65)}
.slide .pt{display:none}
.slide.point .ring{display:none}
.slide.point .pt{display:block;position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;
  background:#0B0B0C;box-shadow:0 0 0 2px rgba(255, 255, 255, 0.92)}
/* One object that changes width. Both faces are 32px tall, so the gap above
   the element stays 8px whichever one is showing, and the morph is width only.
   It clips like the island's pills do, so content never overhangs the shape
   while that width is travelling. */
.spill{position:absolute;left:-1px;top:-40px;transform:none;display:flex;align-items:center;
  pointer-events:auto;background:#0B0B0C;border-radius:999px;color:#fff;overflow:hidden;
  box-shadow:0 4px 14px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10);
  white-space:nowrap}
.slide.point .spill{left:10px}
.slide.stacked .spill{top:-62px}
.slide.point.stacked .spill{top:-47px}
.slide.locked .spill{pointer-events:none}
.slide.locked .spill > *{opacity:.45}
.sfull{display:flex;align-items:center;gap:6px;height:32px;padding:0 5px 0 12px}
.smini{display:none;align-items:center;gap:6px;height:32px;padding:0 12px 0 8px;
  border:none;border-radius:999px;background:transparent;color:#fff;font:inherit;cursor:pointer}
.smini:hover{background:rgba(255, 255, 255, 0.06)}
.smini-v{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.slide.mini .sfull{display:none}
.slide.mini .smini{display:flex}
.slide-lab{font-size:10.5px;font-weight:650;letter-spacing:-.005em;color:rgba(255,255,255,0.56);
  max-width:72px;overflow:hidden;text-overflow:ellipsis}
/* Track and thumb are drawn here rather than left to the platform, so the
   control reads as Tailr's on every browser and on any host page. */
.slide-range{-webkit-appearance:none;appearance:none;width:104px;height:18px;margin:0;padding:0;
  background:transparent;cursor:pointer;vertical-align:middle}
.slide-range:focus{outline:none}
.slide-range:focus-visible{outline:2px solid #2FD4A8;outline-offset:1px;border-radius:999px}
.slide-range::-webkit-slider-runnable-track{height:4px;border-radius:999px;
  background:rgba(255,255,255,0.18)}
.slide-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;
  margin-top:-5px;border-radius:50%;background:#F2EDE1;border:none;
  box-shadow:0 1px 3px rgba(0,0,0,0.35)}
.slide-range::-moz-range-track{height:4px;border-radius:999px;background:rgba(255,255,255,0.18);
  border:none}
.slide-range::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:#F2EDE1;
  border:none;box-shadow:0 1px 3px rgba(0,0,0,0.35)}
.slide-num{width:44px;height:22px;border:none;outline:none;border-radius:999px;padding:0 6px;
  background:rgba(255,255,255,0.12);color:#fff;font-size:11px;font-weight:700;
  font-variant-numeric:tabular-nums;text-align:center;
  -moz-appearance:textfield;appearance:textfield}
.slide-num::-webkit-outer-spin-button,.slide-num::-webkit-inner-spin-button{
  -webkit-appearance:none;margin:0}
.slide-num:focus{box-shadow:0 0 0 1px rgba(47, 212, 168, 0.6)}
.slide-unit{font-size:10px;font-weight:650;color:rgba(255,255,255,0.56)}
/* Keep goes paper once it is the value being kept, the way the chosen version
   tab does: before that it is an offer, not a commitment. */
.slide-keep{height:22px;padding:0 10px;font-size:11px;
  background:rgba(255, 255, 255, 0.12);color:#fff;transition:background .12s,color .12s}
.slide-keep:hover{background:rgba(255, 255, 255, 0.18)}
.slide-keep.on{background:#F2EDE1;color:#0B0B0C}
.slide-reset{width:22px;height:22px;border:none;border-radius:999px;background:transparent;
  color:rgba(255,255,255,0.56);cursor:pointer;padding:0;display:inline-flex;
  align-items:center;justify-content:center;flex:0 0 auto}
.slide-reset:hover{color:#fff;background:rgba(255,255,255,0.12)}
.slide-reset svg{display:block}
.slide-row-val{font-size:12px;font-weight:650;font-variant-numeric:tabular-nums;flex:1 1 0;min-width:36px}
.sli .slide-keep{flex:0 0 auto}
.sli .slide-reset{flex:0 0 auto;color:rgba(255, 255, 255, 0.56)}
.slide-tog{display:inline-flex;align-items:center;justify-content:center;padding:6px 9px;min-width:34px}
.slide-tog svg{display:block;flex:0 0 auto}

/* composer — a textbox ON the element */
.composer{position:absolute;width:268px;pointer-events:auto;background:#0B0B0C;
  border-radius:16px;padding:10px;color:#fff;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.c-head{display:flex;align-items:center;gap:6px;margin-bottom:8px}
.c-badge{min-width:17px;height:17px;padding:0 4px;display:flex;align-items:center;justify-content:center;
  background:rgba(255, 255, 255, 0.12);border-radius:5px;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums}
.c-kind{font-size:11px;font-weight:650;letter-spacing:-.005em}
.c-addr{margin-left:auto;font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;
  color:rgba(255, 255, 255, 0.56);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.c-quote{margin:-2px 0 8px;padding-left:8px;border-left:2px solid rgba(255, 255, 255, 0.28);
  color:rgba(255, 255, 255, 0.56);font-size:12px;line-height:1.4;overflow-wrap:break-word;
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;unicode-bidi:plaintext}
.c-ta{position:relative}
.composer textarea{display:block;width:100%;background:rgba(255, 255, 255, 0.06);border:none;outline:none;
  color:#fff;border-radius:6px;padding:8px 14px 8px 8px;font-size:12.5px;line-height:1.45;resize:none;
  max-height:180px;overflow-y:auto;overflow-wrap:break-word;
  scrollbar-width:none;-ms-overflow-style:none}
.composer textarea::-webkit-scrollbar{width:0;height:0;display:none}
/* The host browser's scrollbar is the host browser's chrome — a light track and
   platform metrics dropped into a dark panel Tailr drew every other pixel of.
   This is the island's own bar: a thumb, no track, and only while there is
   something to scroll. */
.c-sb{position:absolute;top:6px;right:4px;bottom:6px;width:6px;border-radius:999px;
  opacity:0;transition:opacity .14s ease;pointer-events:none;touch-action:none}
.c-sb.on{opacity:1;pointer-events:auto}
.c-sb-t{position:absolute;left:1px;width:4px;border-radius:999px;
  background:rgba(255, 255, 255, 0.28);transition:background .12s ease}
.c-sb:hover .c-sb-t,.c-sb.grabbing .c-sb-t{background:rgba(255, 255, 255, 0.52)}

.composer textarea::placeholder{color:rgba(255, 255, 255, 0.56)}
.composer textarea:focus{box-shadow:0 0 0 1px rgba(47, 212, 168, 0.6)}

/* text reopen bar — Delete + Done when an existing text mark is reopened.
   A full pill, with the reference number as a corner badge the way a comment
   mark wears it — not an inline chip inside the bar. */
.text-bar{position:absolute;display:flex;align-items:center;gap:6px;padding:5px;
  pointer-events:auto;background:#0B0B0C;color:#fff;border-radius:999px;
  box-shadow:0 10px 34px rgba(0, 0, 0, 0.34),0 0 0 1px rgba(255, 255, 255, 0.10)}
.text-bar .c-badge{position:absolute;left:-1px;top:-9px;margin:0;background:#0B0B0C;color:#fff;
  box-shadow:0 0 0 1px rgba(255, 255, 255, 0.65)}
.text-bar button{height:26px;padding:0 12px;font-size:12px}
.c-foot{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}
.c-foot .ghost{margin-left:auto}
/* how many versions to ask for — one tap apart from the send that commits it */
.mult{background:rgba(255, 255, 255, 0.06);color:rgba(255, 255, 255, 0.56);padding:6px 10px;
  font-variant-numeric:tabular-nums;transition:background .12s,color .12s}
.mult:hover{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.mult.on{background:rgba(255, 255, 255, 0.18);color:#FFFFFF}
button{border:none;cursor:pointer;font-size:12px;font-weight:650;border-radius:999px;padding:6px 14px;
  font-family:inherit;letter-spacing:-.005em}
button.paper{background:#F2EDE1;color:#0B0B0C}
button.ghost{background:transparent;color:rgba(255, 255, 255, 0.56)}
button.ghost:hover{color:#fff}
:focus-visible{outline:2px solid #2FD4A8;outline-offset:2px}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;
  clip:rect(0 0 0 0);white-space:nowrap;border:0}

/* the island */
.island{position:fixed;display:flex;gap:8px;pointer-events:auto;overflow:visible;
  max-width:calc(100vw - 40px);
  touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none}
.island textarea,.island input{user-select:text;-webkit-user-select:text}
.island.dragging{cursor:grabbing}
/* the island lives in a corner; the second pill always sits outboard of the first */
.island.c-br{right:20px;bottom:20px;flex-direction:row;align-items:flex-end}
.island.c-bl{left:20px;bottom:20px;flex-direction:row-reverse;align-items:flex-end}
.island.c-tr{right:20px;top:20px;flex-direction:row;align-items:flex-start}
.island.c-tl{left:20px;top:20px;flex-direction:row-reverse;align-items:flex-start}
/* A pill grows away from the edge it is anchored to, so its content must be
   packed against that edge — otherwise it overflows past the anchor while the
   box catches up, and the icon visibly flies out and slides back. */
.island.top .pill{justify-content:flex-start}
.island.top .batch{flex-direction:column-reverse;justify-content:flex-end}
.island.top .list{padding:0 6px 6px}
.island.left .row{justify-content:flex-start}
/* the icon keeps the anchored corner — the one point that does not move */
.island.right .ainner{flex-direction:row-reverse}
.island.left .ainner{flex-direction:row}
.island.bottom .ainner{align-items:flex-end}
.island.top .ainner{align-items:flex-start}
.island.right .body{padding-left:14px;padding-right:0}
.island.left .body{padding-left:0;padding-right:14px}
.island.right .bact{justify-content:flex-start;margin-left:-4px}
.island.left .bact{justify-content:flex-end;margin-right:-4px}
.pill{background:#0B0B0C;border-radius:19px;color:#fff;overflow:hidden;cursor:pointer;
  max-width:calc(100vw - 40px);
  box-shadow:0 8px 30px rgba(0, 0, 0, 0.30),0 0 0 1px rgba(255, 255, 255, 0.10);
  display:flex;flex-direction:column;justify-content:flex-end}
.pill[hidden]{display:none}
.list:empty{display:none}
.row{display:flex;align-items:center;justify-content:flex-end;gap:8px;height:38px;padding:0 14px;
  white-space:nowrap;flex:0 0 auto;min-width:0}
.row.gone{display:none}
.dot{width:7px;height:7px;border-radius:50%;background:rgba(255, 255, 255, 0.28);flex:0 0 auto;transition:background .12s}
.dot.live{background:#2FD4A8;box-shadow:0 0 8px rgba(47, 212, 168, 0.7)}
.hint{font-size:12.5px;font-weight:500;color:rgba(255, 255, 255, 0.56);letter-spacing:-.005em}
.count{min-width:20px;height:20px;padding:0 6px;display:flex;align-items:center;justify-content:center;
  background:#F2EDE1;color:#0B0B0C;border-radius:999px;font-size:11.5px;font-weight:700;
  font-variant-numeric:tabular-nums}
.row > .count:first-child{margin-left:-5px}
.send{font-size:13px;font-weight:650;letter-spacing:-.005em}
.hushed{display:flex;color:rgba(255, 255, 255, 0.56)}
.hushed svg{display:block}
.batch.locked{cursor:default}
.batch.locked .count{background:rgba(255, 255, 255, 0.14);color:rgba(255, 255, 255, 0.56)}
.batch.locked .send{color:rgba(255, 255, 255, 0.56)}

.list{max-height:min(280px,60vh);overflow-y:auto;padding:6px 6px 0;
  min-width:min(430px,calc(100vw - 56px));max-width:min(560px,calc(100vw - 56px));
  scrollbar-width:none;-ms-overflow-style:none}
.list::-webkit-scrollbar{width:0;height:0;display:none}
.batch.teaching .list{max-height:min(440px,78vh)}
.batch.teaching .list,.batch.ending .list{min-width:0}
/* With the row gone the card meets the pill's edge on every side, so its
   buttons sit as far in from the corner as the agent pill's do. */
.island .batch.ending .list{padding:6px 6px 0}
.teach{padding:4px 10px 10px;width:min(328px,calc(100vw - 68px))}
.t-head{font-size:13px;font-weight:650;letter-spacing:-.005em;margin:6px 0 4px}
.t-sub{font-size:12.5px;line-height:1.45;color:rgba(255, 255, 255, 0.56);margin-bottom:14px;
  overflow-wrap:break-word}
.t-when{font-size:11px;font-weight:650;color:rgba(255, 255, 255, 0.56);margin-bottom:6px}
.t-when:first-child{margin-top:6px}
.t-key{margin:0}
.t-when.t-also{margin-top:10px}
.t-row{display:flex;align-items:baseline;gap:10px;padding:4px 0;min-width:0}
.t-row dt{flex:0 0 96px;font-size:11.5px;font-weight:650;color:rgba(255, 255, 255, 0.56);
  white-space:nowrap}
.t-row dd{margin:0;font-size:12.5px;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap}
/* the way out, under everything else and never beside the Send */
.pfoot{display:flex;justify-content:flex-end;padding:4px 0 2px;margin-top:2px;
  border-top:1px solid rgba(255, 255, 255, 0.10)}
.pfoot .ghost{font-size:11.5px;padding:5px 8px}
.island.left .pfoot{justify-content:flex-start}
/* Hide marks sits across from End session, which keeps the anchored corner */
.pfoot [data-act="hush"]{margin-right:auto}
.island.left .pfoot [data-act="hush"]{order:1;margin-right:0;margin-left:auto}
.qlist{margin:8px 0 2px}
.qli{position:relative;padding:3px 0 3px 14px;font-size:12.5px;line-height:1.45;
  color:rgba(255, 255, 255, 0.56);overflow-wrap:break-word}
.qli::before{content:'';position:absolute;left:3px;top:10px;width:4px;height:4px;border-radius:50%;
  background:rgba(255, 255, 255, 0.28)}
.qli.bad{color:#FFFFFF}
.qli.bad::before{background:#E8483C}
.row-dismiss{margin-right:auto}
/* The pill's corner is 19px, so a button tucked 6px into it comes out fused to
   the curve. This clears the arc and lines the button's left edge up with the
   card's own text margin above it; the row grows to keep the air even. */
.row.has-dismiss{padding-left:10px;height:46px}
.grp{padding:6px 8px 4px;font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10px;
  color:rgba(255, 255, 255, 0.56);overflow-wrap:anywhere}
.grp.bad{color:#E8483C}
/* A sentence, not a route. The path headers own the monospace; prose that
   happens to sit in the same slot should not have to wear it. */
.grp.note{font-family:inherit;font-size:11px;line-height:1.45;letter-spacing:-.005em;
  padding-bottom:6px;overflow-wrap:break-word}
.li{display:flex;align-items:center;gap:8px;padding:4px 6px 4px 8px;border-radius:9px;min-width:0}
.li.editable{cursor:pointer}
.li.editable:hover,.li.editable:focus-visible{background:rgba(255, 255, 255, 0.06)}
.li-n{min-width:19px;height:19px;padding:0 4px;display:flex;align-items:center;justify-content:center;
  background:rgba(255, 255, 255, 0.12);border-radius:5px;font-size:10px;font-weight:700;
  font-variant-numeric:tabular-nums;flex:0 0 auto}
.li-n.remove{background:#E8483C}
.li-k{font-size:11px;font-weight:650;flex:0 0 58px;min-width:0;color:rgba(255, 255, 255, 0.56);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Its own column. Nested inside .li-k these spilled out of a 52px box that
   "Comment" already fills and painted over the address beside it. Trailing,
   after the comment, so the address and comment columns line up row to row. */
.li-f{display:flex;align-items:center;gap:4px;flex:0 0 auto;min-width:0}
.li-a{font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:10.5px;color:rgba(255, 255, 255, 0.56);
  width:118px;flex:0 1 118px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.li-c{font-size:12.5px;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.li-c q{color:rgba(255, 255, 255, 0.56);margin-right:5px}
/* Off screen, so there is no badge on the page for this number to match: it is
   drawn hollow instead of filled. Dimmed, never coloured — the mark is intact,
   it just has nowhere to point. */
.li.dim .li-n{background:transparent;color:rgba(255, 255, 255, 0.72);
  box-shadow:inset 0 0 0 1px rgba(255, 255, 255, 0.24)}
.li.dim .li-c{color:rgba(255, 255, 255, 0.72)}
.li-x{background:transparent;color:rgba(255, 255, 255, 0.56);font-size:13px;font-weight:400;
  width:26px;height:26px;flex:0 0 26px;display:flex;align-items:center;justify-content:center;
  padding:0;border-radius:999px}
.li-x:hover{background:rgba(255, 255, 255, 0.12);color:#FFFFFF}
.li-x.on{background:#F2EDE1;color:#0B0B0C}
.li-v{display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:18px;padding:0 6px;
  border-radius:5px;background:rgba(255, 255, 255, 0.06);color:rgba(255, 255, 255, 0.56);
  font-size:10.5px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.li-v.ico{padding:0 3px}
.li-v svg{display:block;width:12px;height:12px}
/* the same versions as the pill on the page, named rather than hovered */
.vli .li-a{flex:0 0 118px}
.li-a.lab{font-family:inherit;font-size:11.5px}
.vtabs{display:flex;align-items:center;gap:3px;flex:1 1 0;min-width:0;overflow:hidden}
.vt{flex:0 0 auto;height:20px;background:rgba(255, 255, 255, 0.06)}
.vt .vt-n{width:20px;flex:0 0 20px;line-height:20px}
.vt .vt-l > span{max-width:120px}

.ainner{display:flex}
.aico{flex:0 0 auto;width:38px;height:38px;display:flex;align-items:center;justify-content:center}
.aico > *{width:18px;height:18px;box-sizing:border-box;flex:0 0 auto}
.loader{border-radius:50%;border:2px solid rgba(255, 255, 255, 0.18);
  border-top-color:#F0A93B;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.ico{border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:700;line-height:1}
.ico.ok{background:#2FD4A8;color:#04231B}
.ico.bad{background:#E8483C;color:#fff}
.body{min-width:232px;max-width:286px;padding:10px 0}
.agent:not(.open) .body{display:none}
.btitle{font-size:13px;font-weight:650;letter-spacing:-.005em;margin-bottom:4px;overflow-wrap:break-word}
.btitle.bad{color:#E8483C}
.bmeta{font-size:12px;line-height:1.45;color:rgba(255, 255, 255, 0.56);overflow-wrap:break-word}
.bact{display:flex;gap:6px;margin-top:10px}
.island.right .teach .bact{justify-content:flex-end;margin-left:0;margin-right:-6px}
.island.left .teach .bact{justify-content:flex-start;margin-right:0;margin-left:-6px}
/* a ghost has no fill to align, so its label meets the text column above it */
.island.right .body .bact .ghost:first-child{margin-left:-10px}
.island.left .body .bact .ghost:last-child{margin-right:-10px}
@media (prefers-reduced-motion:reduce){
  .loader{animation-duration:1.6s}
  .vtab .vt-l,.vt .vt-l{transition:none}
}
`; }
