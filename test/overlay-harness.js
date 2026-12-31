/* A DOM for the overlay to run in.
 *
 * These tests are about the mark lifecycle — what a gesture stages, what the
 * send lock refuses, what choosing a version commits — and none of that needs
 * layout or paint. jsdom has neither, which is exactly why the three shims
 * below exist, and why what does need them (the morph, where a pill lands, how
 * any of it looks) is not tested here and should not be faked into looking
 * tested. The overlay is the one part of Tailr a person sees; a green suite
 * here is not a substitute for opening it.
 *
 * jsdom is a devDependency, so a clone with no node_modules still runs the
 * rest of the suite: `available` is false there and the overlay tests skip,
 * loudly in CI, where skipping would mean nobody is running them at all.
 */
import { overlaySource } from '../src/server/overlay.js';

const SOURCE = overlaySource();

let JSDOM = null;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  if (process.env.CI) {
    throw new Error(
      'jsdom is missing in CI, so the overlay tests would have skipped silently. ' +
      'The workflow installs devDependencies before running the suite; that step has failed.'
    );
  }
}

export const available = !!JSDOM;
export const needsDom = available ? {} : { skip: 'jsdom is not installed — run npm install' };

/** The page a reviewer is marking up: ordinary content, none of it Tailr's. */
const PAGE = `<!doctype html><html><head><title>Northwind</title></head><body>
  <header id="top"><h1 id="title">Invoices</h1></header>
  <main>
    <section id="list">
      <div id="row-1" class="row">Bellweather Ltd</div>
      <div id="row-2" class="row">Kestrel &amp; Co</div>
    </section>
    <button id="cta">Export</button>
  </main>
</body></html>`;

/**
 * Boot the overlay over a sample page and hand back the seams a test drives it
 * through: the same public object the CLI talks to, and a transport that
 * records batches instead of sending them.
 */
export async function mountOverlay({ html = PAGE, url = 'http://localhost:4100/',
                                    tutorial = false, before } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const doc = window.document;

  /* Reduced motion is a real setting, and honouring it is the overlay's own
     answer to an environment that cannot animate. jsdom always reports false. */
  window.matchMedia = (q) => ({
    media: q,
    matches: /prefers-reduced-motion/.test(q),
    onchange: null,
    addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, dispatchEvent() { return false; }
  });
  /* No layout, so no hit-testing. The overlay already falls back to the event's
     own target when the point resolves to nothing, which is the path a
     dispatched event should take anyway. */
  doc.elementFromPoint = () => null;
  /* jsdom implements no `CSS` global, and the overlay wants CSS.escape when it
     builds the selector that addresses a mark. Escaping everything outside the
     identifier-safe set is enough for one, and keeps the selectors a test reads
     the same as the ones a browser would produce. */
  window.CSS = window.CSS || {
    escape: (v) => String(v).replace(/[^\w\u00A0-\uFFFF-]/g, (c) => '\\' + c)
                            .replace(/^(\d)/, '\\3$1 ')
  };
  /* No Web Animations. Every call is behind `reduced` or behind a zero-sized
     rect here, so nothing should reach this — it exists so that a change which
     does reach it fails on its assertion rather than on a missing API. */
  window.Element.prototype.animate = function () {
    return { cancel() {}, finish() {}, onfinish: null, finished: Promise.resolve() };
  };
  /* No layout, so a Range has no boxes either — jsdom leaves both methods out.
     A selection with no boxes is one the overlay cannot place a button beside,
     and it offers nothing for it, so every range here is given one line. */
  const LINE = { left: 10, top: 40, right: 80, bottom: 56, width: 70, height: 16, x: 10, y: 40 };
  window.Range.prototype.getClientRects = function () { return [LINE]; };
  window.Range.prototype.getBoundingClientRect = function () { return LINE; };

  /* The overlay defers mount() to DOMContentLoaded, so it is loaded into a
     document that has finished parsing — then mount() runs on the spot. */
  await new Promise((done) => {
    if (doc.readyState === 'complete') done();
    else window.addEventListener('load', done, { once: true });
  });
  // A test's chance to set the browser up before there is an overlay in it.
  if (before) before(window);
  const sent = [];
  const exits = [];
  const taught = [];
  /* Everything the overlay builds is built inside the jsdom realm, so its
     arrays and objects fail a strict deep-equal against Node's own. Round-trip
     them through JSON, which is what the bridge does to them anyway — so a
     test compares what the agent would actually read. */
  const plain = (v) => JSON.parse(JSON.stringify(v));

  let tailr;
  /* The overlay draws on the page's first frame after it mounts, so a test
     waits for one before it looks for the island. */
  const frame = () => new Promise((r) => window.requestAnimationFrame(() => r()));
  function boot() {
    window.eval(SOURCE);
    tailr = window.__tailr;
    tailr.transport = {
      send: (batch) => { sent.push(plain(batch)); },
      cancel: () => {},
      exit: () => { exits.push(Date.now()); },
      tutorialDone: () => { taught.push(Date.now()); }
    };
    /* Whether the walkthrough shows is one of the reviewer's settings, and a
       real session always has a server publishing them. Tests get a reviewer
       who has marked before, because that is who nearly every test is about;
       the ones about the walkthrough itself ask for the other. */
    if (!tutorial) tailr.config({ tutorial: false });
  }
  boot();
  await frame();

  const at = (sel) => {
    const el = doc.querySelector(sel);
    if (!el) throw new Error(`no element matches ${sel}`);
    return el;
  };
  /* Everything Tailr draws is inside one shadow root on one host, so a test
     reaches its controls where the reviewer's pointer does rather than
     through document. */
  const shadow = () => doc.querySelector('[data-tailr]').shadowRoot;

  function mouse(type, target, opts = {}) {
    const el = typeof target === 'string' ? at(target) : target;
    const e = new window.MouseEvent(type, {
      bubbles: true, cancelable: true, view: window,
      altKey: true, clientX: 10, clientY: 10, ...opts
    });
    el.dispatchEvent(e);
    return e;
  }

  /** A key going down or up, where the page's focus is unless told otherwise. */
  function key(type, k, init = {}, target = doc.activeElement || doc.body) {
    const e = new window.KeyboardEvent(type, {
      key: k, code: /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : k,
      bubbles: true, cancelable: true, composed: true, ...init
    });
    target.dispatchEvent(e);
    return e;
  }

  return {
    window, document: doc, sent, exits, taught, at, shadow, mouse, key, frame,
    get tailr() { return tailr; },
    get state() { return tailr.state; },

    /* What the reviewer does after the agent reports back. The overlay comes
       off the page and is loaded again into the same browser, so what survives
       is whatever it wrote to storage — which is the promise the README makes
       about marks, and the only state in which a version can be chosen. */
    async reload() {
      tailr.destroy();
      boot();
      await frame();
      return this;
    },

    /** Everything staged, in the shape the agent is handed. */
    payload: () => plain(tailr.payload()),

    /** Right-click with the key down: a removal, with no composer to answer.
        button 2 is the secondary click. A contextmenu with the default button
        is what an Alt-click becomes, and that one is a comment. */
    remove: (sel) => mouse('contextmenu', sel, { button: 2 }),

    /** Shift-click with the key down: a mark on a place rather than a thing. */
    point: (opts = {}) => mouse('click', doc.body, { shiftKey: true, ...opts }),

    /** Click with the key down. On text the comment waits 260ms for a double-click. */
    async comment(sel) {
      mouse('click', sel);
      await delay(300);
    },

    /** Select text the ordinary way, without the key: press, drag, let go.
        `from` and `to` are offsets into the element's text. */
    async select(sel, from, to) {
      const el = at(sel);
      const w = doc.createTreeWalker(el, window.NodeFilter.SHOW_TEXT);
      const r = doc.createRange();
      let n, seen = 0;
      while ((n = w.nextNode())) {
        const len = n.data.length;
        if (from >= seen && from < seen + len) r.setStart(n, from - seen);
        if (to > seen && to <= seen + len) r.setEnd(n, to - seen);
        seen += len;
      }
      mouse('mousedown', el, { altKey: false });
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
      mouse('mouseup', el, { altKey: false });
      // The button is offered 120ms after the selection settles, or not at all.
      for (let i = 0; i < 12 && !shadow().querySelector('.qchip'); i++) await delay(25);
    },

    /** Rest the pointer on an element, with the key held or the mode latched.
        jsdom cannot hit-test, so what is under the pointer is said outright. */
    async hover(sel, opts = {}) {
      const el = at(sel);
      doc.elementFromPoint = () => el;
      mouse('mousemove', el, opts);
      await frame(); await frame();
    },

    /** Double-tap the key, which keeps the mode on without holding it. */
    latch() {
      const was = { altKey: true };
      key('keydown', 'Alt', was); key('keyup', 'Alt'); key('keydown', 'Alt', was); key('keyup', 'Alt');
    },

    /** Point at a pill of the island, which opens it. */
    async open(pill = 'batch') {
      shadow().querySelector(`[data-pill="${pill}"]`)
        .dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: false }));
      await frame();
    },

    /** The button offered beside a selection, if there is one. */
    chip: () => shadow().querySelector('.qchip'),

    /** Answer whatever composer is open, the way Add does. */
    compose(text, { versions = 1, slider = false } = {}) {
      const root = shadow();
      const c = root && root.querySelector('.composer');
      if (!c) throw new Error('no composer is open');
      c.querySelector('textarea').value = text;
      for (let i = 1; i < versions; i++) click(c.querySelector('[data-act="mult"]'));
      if (slider) click(c.querySelector('[data-act="slide"]'));
      click(c.querySelector('[data-act="save"]'));
    },

    /** Click something in the island, by the action it carries. */
    act(selector) {
      const root = shadow();
      const n = root && root.querySelector(selector);
      if (!n) throw new Error(`nothing in the island matches ${selector}`);
      click(n);
      return n;
    },

    destroy() { try { tailr.destroy(); } catch {} window.close(); }
  };

  function click(n) {
    if (!n) throw new Error('nothing to click');
    n.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }
}

export const delay = (ms) => new Promise((r) => setTimeout(r, ms));
