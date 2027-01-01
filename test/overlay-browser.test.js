/* The overlay in a real browser, in front of a real Tailr server: where its
   pieces land, what a real pointer and keyboard do to it, and what the page it
   is a guest on can do to it. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTailr, startUpstream } from './helpers.js';

// Chrome, unless overlay-webkit.test.js or overlay-firefox.test.js is asking.
const { launch, needsBrowser } = await import(process.env.ENGINE ? './playwright.js' : './chrome.js');

const CONTENT = `
  <header id="bar" style="position:sticky;top:0;height:40px;background:#eee"><b id="brand">Northwind</b></header>
  <main style="padding:20px 40px">
    <h1 id="title" style="font:600 28px/36px sans-serif;margin:0">Invoices</h1>
    <p id="terms" style="font:16px/24px sans-serif;margin:40px 0;width:260px">Pay within thirty days of the invoice date, or the invoice date plus ten.</p>
    <div id="card" style="width:200px;height:80px;background:#ddd"></div>
    <button id="cta" style="margin:60px 0">Export</button>
    <div style="height:1600px"></div><i id="end">End</i>
  </main>`;
const page = (body = CONTENT, head = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Northwind</title>${head}</head><body style="margin:0">${body}</body></html>`;

/* Resets, element rules and page-wide type, as strict as they come. */
const HOSTILE = `<style>
  *{box-sizing:content-box;margin:9px;padding:7px;border:3px solid red;background:yellow;border-radius:0}
  div,button,span,textarea{display:inline-block;position:relative;width:333px;height:99px;z-index:1}
  button,span,textarea,svg,style{opacity:.3;transform:rotate(2deg);pointer-events:none;visibility:hidden}
  html,body{font:40px/3 serif;color:red;letter-spacing:5px;text-transform:uppercase}
  html>div{font:40px/3 serif!important;letter-spacing:5px!important;text-transform:uppercase!important;direction:rtl!important;
    cursor:wait!important;opacity:.3!important;visibility:hidden!important;transform:rotate(2deg)!important;
    filter:blur(3px)!important;display:none!important;contain:strict!important}
</style>`;

/* path → [body, head, headers] */
const PAGES = {
  '/': [],
  '/hostile': [CONTENT, HOSTILE],
  '/csp': [CONTENT, '', { 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'" }],
  '/strict': [CONTENT, '', { 'content-security-policy': "default-src 'self'" }],
  '/late': [`<div id="head" style="height:50px;width:100%;top:0"><button id="cta2">Sign up</button></div>${CONTENT}
    <script>addEventListener('scroll', () => { document.querySelector('#head').style.position = scrollY > 100 ? 'fixed' : ''; });</script>`],
  '/shadow': [`<x-card id="host" style="display:block;margin:60px;width:300px"></x-card>
    <script>customElements.define('x-card', class extends HTMLElement { connectedCallback() {
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>div{all:unset;display:block;height:60px}</style><div id="in">Inside</div><input id="field">';
      this.shadowRoot.addEventListener('click', () => { window.hostClicks = (window.hostClicks || 0) + 1; }); } });</script>`],
  '/dialog': [`${CONTENT}<dialog id="dlg" style="transform:translate(10px,10px)"><h2 id="ask">Delete it?</h2><button id="yes">Yes</button></dialog>`],
  '/zoom': [CONTENT, '<style>html{zoom:1.5}</style>'],
  '/rtl': [CONTENT, '<script>document.documentElement.dir = "rtl"</script>'],
  '/far': ['<div style="height:5000px"></div><h2 id="far" style="margin:0;height:30px">Terms</h2><div style="height:600px"></div>']
};

let browser, upstream;
before(async () => {
  if (needsBrowser.skip) return;
  upstream = await startUpstream((req, res) => {
    const [body, head, headers] = PAGES[req.url.split('?')[0]] || PAGES['/'];
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers });
    res.end(page(body, head));
  });
  browser = await launch();
});
after(async () => {
  if (browser) await browser.close();
  if (upstream) await upstream.close();
});

async function review(t, path = '/') {
  const s = await startTailr(upstream.url, { config: { tutorial: false } });
  const p = await browser.page();
  t.after(async () => {
    assert.deepEqual(p.errors, [], 'nothing threw in the page');
    await p.close();
    await s.close();
  });
  await p.review(s.base + path);
  return Object.assign(p, {
    s,
    marks: () => p.run(() => window.__tailr.payload().marks),
    in: (sel, prop = 'textContent') => p.run((q, k) => document.querySelector('[data-tailr]').shadowRoot.querySelector(q)?.[k] ?? null, sel, prop),
    shows: (sel) => p.until(sel, (q) => !!document.querySelector('[data-tailr]').shadowRoot.querySelector(q), sel),
    gone: (sel) => p.until(`${sel} to go`, (q) => !document.querySelector('[data-tailr]').shadowRoot.querySelector(q), sel),
    /** Wait for whatever is animating in the overlay to land. */
    async still() {
      await p.until('the overlay to settle', () =>
        document.querySelector('[data-tailr]').shadowRoot.getAnimations().every((a) => a.effect.getTiming().iterations === Infinity || a.playState !== 'running'));
      await p.frame();   // WebKit says so a frame before it draws the end of one
    },
    async write(text) {
      await p.until('the note to take the caret', () =>
        document.querySelector('[data-tailr]')?.shadowRoot.activeElement?.tagName === 'TEXTAREA');
      await p.type(text);
      await p.press('Enter');
      await p.gone('.composer');
    },
    async comment(sel, text) {
      await p.keyDown('Alt');
      await p.clickOn(sel);
      await p.shows('.composer');
      await p.keyUp('Alt');
      await p.write(text);
    },
    /** Open the batch pill and wait for it to stop growing. */
    async open() {
      const b = await p.box('.batch .row', true);
      await p.move(b.cx, b.cy);
      await p.shows('.batch.open');
      await p.still();
    },
    html: (name) => p.run((n) => document.documentElement.getAttribute(n), name)
  });
}
const near = (a, b, what, by = 1.01) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);

test('hold the key, point, click, write, send, and hear back', needsBrowser, async (t) => {
  const p = await review(t);
  await p.keyDown('Alt');
  const card = await p.box('#card');
  await p.move(card.cx, card.cy);
  await p.until('the outline', () => window.__tailr.state.hover?.id === 'card');
  await p.frame();
  assert.equal(await p.in('.hover .addr'), 'div');
  const top = await p.box('.he.t', true), left = await p.box('.he.l', true);
  near(top.y + top.h, card.y, 'the outline sits on the top edge');
  near(left.x + left.w, card.x, 'and on the left one');

  await p.click(card.cx, card.cy);
  await p.shows('.composer');
  await p.still();
  const c = await p.box('.composer', true);
  near(c.x, card.x, 'the note opens under the element');
  near(c.y, card.y + card.h + 8, 'eight pixels clear of it');
  await p.keyUp('Alt');
  await p.gone('.hover');
  await p.write('Make this a chart');
  await p.still();
  const badge = await p.box('[data-mark]', true);
  near(badge.x, card.x - 1, 'the badge is on the element’s corner');
  near(badge.y, card.y - 9, 'half over its top edge');

  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the server to have it', () => window.__tailr.state.watched === 'r1');
  const batch = (await p.s.api('pull')).body;
  assert.deepEqual(batch.marks.map((m) => [m.ref, m.type, m.selector, m.comment]), [['01', 'comment', '#card', 'Make this a chart']]);
  await p.s.api('progress', { ref: '01' });
  await p.shows('.mark.served');
  await p.s.api('done');
  await p.until('the reload prompt', () => /Needs reload/.test(document.querySelector('[data-tailr]').shadowRoot.querySelector('.row').textContent));
  await p.reload();
  assert.deepEqual(await p.marks(), []);
  assert.equal(await p.in('.row'), 'Hold Alt to mark');
});

test('a mark rides its element: the page scrolling, a sticky header, a reflow', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#title', 'Bigger');
  await p.comment('#brand', 'Smaller');
  const on = async () => {
    await p.frame(); await p.frame();
    for (const [ref, sel] of [['01', '#title'], ['02', '#brand']]) {
      const [el, ring] = [await p.box(sel), await p.run((r) => {
        const n = [...document.querySelector('[data-tailr]').shadowRoot.querySelectorAll('.mark')].find((m) => m.textContent === r);
        const b = n.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, layer: n.parentNode.className };
      }, ref)];
      near(ring.x, el.x, `${ref} x`); near(ring.y, el.y, `${ref} y`); near(ring.w, el.w, `${ref} width`);
      assert.equal(ring.layer, ref === '01' ? 'doc' : 'layer', 'drawn where it will hold still with its element');
    }
  };
  await on();
  await p.run(() => scrollTo(0, 300));
  await on();
  await p.run(() => { scrollTo(0, 0); document.querySelector('#title').style.marginTop = '90px'; });
  await on();
});

test('select words with the mouse and comment on them', needsBrowser, async (t) => {
  const p = await review(t);
  const b = await p.box('#terms');
  await p.drag({ x: b.x + 2, y: b.y + 12 }, { x: b.x + 80, y: b.y + 36 });
  await p.shows('.qchip');
  await p.still();
  const picked = await p.run(() => getSelection().toString());
  const chip = await p.box('.qchip', true);
  assert.ok(chip.y >= b.y + 48, 'dragged downward, it is offered below the last line');
  await p.clickOn('.qchip', { tailr: true });
  await p.shows('.composer');
  assert.equal(await p.in('.c-quote'), picked);
  await p.write('Say it shorter');
  assert.equal(await p.run(() => document.querySelector('[data-tailr]').shadowRoot.querySelectorAll('.qlines i').length), 2, 'a stroke under each line');
  const [m] = await p.marks();
  assert.deepEqual([m.type, m.selector, m.quote], ['comment', '#terms', picked]);
});

test('double-click edits the text on the page itself', needsBrowser, async (t) => {
  const p = await review(t);
  await p.keyDown('Alt');
  await p.clickOn('#title', { count: 2 });
  await p.keyUp('Alt');
  await p.until('the caret', () => document.activeElement.id === 'title');
  // Verbs are letters, and so is what is being typed.
  await p.press('r'); await p.press('h');
  assert.equal(await p.run(() => document.querySelector('#title').textContent), 'rh');
  await p.press('Escape');
  assert.equal(await p.run(() => document.querySelector('#title').textContent), 'Invoices');
  assert.deepEqual(await p.marks(), []);
});

test('spaces typed into the page’s text are spaces', needsBrowser, async (t) => {
  const p = await review(t);
  const edit = async (sel, ...keys) => {
    await p.keyDown('Alt');
    await p.clickOn(sel, { count: 2 });
    await p.keyUp('Alt');
    await p.until('the caret', () => !!document.querySelector('[data-tailr-editing]'));
    for (const k of keys) await p.press(k);
    await p.press('Enter');
    return p.run((q) => [window.__tailr.payload().marks.at(-1).after, document.querySelector(q).textContent], sel);
  };
  await p.run(() => {
    document.querySelector('#cta').onclick = () => { window.pressed = true; };
    document.querySelector('#title').textContent = 'Due 30\u00a0days';
  });
  assert.deepEqual(await edit('#cta', 'a', ' ', 'b', ' '), ['a b ', 'a b ']);
  assert.equal(await p.run(() => window.pressed), undefined, 'and not presses of the button they are in');
  assert.deepEqual(await edit('#title', 'ArrowRight', ' ', '0', ' '), ['Due 30\u00a0days 0 ', 'Due 30\u00a0days 0 '], 'one the text already had is kept');
});

test('real keys: latch, walk, mark, hide', needsBrowser, async (t) => {
  const p = await review(t);
  await p.press('Alt'); await p.press('Alt');
  assert.equal(await p.run(() => window.__tailr.state.latched), true);
  const title = await p.box('#title');
  await p.move(title.cx, title.cy);
  await p.until('the outline', () => window.__tailr.state.hover?.id === 'title');
  await p.press('r');
  await p.press('ArrowRight');
  assert.equal(await p.run(() => window.__tailr.state.hover.id), 'terms', 'one along from it');
  await p.press('c');
  await p.write('Shorter');
  assert.deepEqual((await p.marks()).map((m) => [m.type, m.selector]), [['remove', '#title'], ['comment', '#terms']]);
  await p.press('h');
  assert.equal(await p.run(() => getComputedStyle(document.querySelector('[data-tailr]').shadowRoot.querySelector('.mark')).visibility), 'hidden');
  await p.press('Escape');
  assert.equal(await p.run(() => window.__tailr.state.latched), false);
  await p.keyDown('Alt'); await p.press('h'); await p.keyUp('Alt');
  assert.equal(await p.run(() => window.__tailr.state.hush), false);
});

test('the keyboard alone: into the island, through the list, send, and out', needsBrowser, async (t) => {
  const p = await review(t);
  const on = () => p.run(() => document.querySelector('[data-tailr]').shadowRoot.activeElement?.className ?? null);
  const open = () => p.in('.batch', 'className').then((c) => / open/.test(c));
  const tabIn = async () => { await p.run(() => document.querySelector('#cta').focus()); await p.press('Tab'); };
  await tabIn();
  assert.equal(await on(), null, 'with nothing staged it is not a stop');

  for (const sel of ['#title', '#card']) await p.comment(sel, 'Bolder');
  await p.move(500, 20);
  await p.still();
  await tabIn();
  assert.match(await on(), /batch/);
  assert.equal(await open(), true, 'reaching it opens the list');
  await p.still();
  assert.equal(await p.run(() => getComputedStyle(document.querySelector('[data-tailr]').shadowRoot.activeElement).outlineStyle), 'solid', 'and it shows where the keyboard is');
  await p.press('Tab');
  assert.match(await on(), /\bli\b/);
  await p.press('Enter');
  await p.write(' and blue');
  assert.match(await on(), /batch/, 'the keyboard comes back from the note');
  await tabIn();
  await p.still();
  await p.press('Tab'); await p.press('Tab');
  assert.match(await on(), /li-x/);
  await p.press('Enter');
  assert.equal((await p.marks()).length, 1, 'the row’s × was pressed');
  assert.match(await on(), /batch/, 'and the keyboard is still in the island');
  await p.press('Tab');
  await p.press('Escape');
  assert.equal(await open(), false);
  assert.match(await on(), /batch/, 'closing the list keeps it there too');
  await p.press('Enter');
  await p.until('the server to have it', () => window.__tailr.state.watched === 'r1');

  await p.run(() => document.querySelector('#cta').focus());
  await p.clickOn('.batch .row', { tailr: true });
  assert.equal(await on(), null, 'a click leaves the keyboard with the page');
  await p.move(500, 20);
  await tabIn();
  assert.match(await on(), /agent/, 'the run is a stop as well');
  await p.press('Tab');
  assert.match(await p.in('.agent', 'className'), / open/);
  await p.press('Enter');
  await p.until('Cancel to take the batch back', () => !window.__tailr.state.agent);
  assert.match(await on(), /batch/);
  await tabIn();
  assert.equal(await open(), true);
  await p.run(() => document.querySelector('#cta').focus());
  await p.gone('.batch.open');
});

test('versions: reach for one, keep one, and it is still kept after a reload', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'Three ways');
  await p.run(() => { window.__tailr.state.marks[0].variations = 3; });
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the run', () => window.__tailr.state.watched === 'r1');
  await p.s.api('variants', { ref: '01', labels: ['Soft edges', 'Full width', 'Two up'] });
  await p.s.api('done');
  await p.until('the end of it', () => window.__tailr.state.agent?.phase === 'done');
  await p.reload();
  await p.shows('.vpill'); await p.still();
  const card = await p.box('#card'), pill = await p.box('.vpill', true);
  near(pill.y + pill.h, card.y - 4, 'the pill sits clear above the element', 3);

  await p.move(...Object.values(await p.box('.vtab[data-i="3"]', true)).slice(4));
  await p.until('version three', () => document.documentElement.getAttribute('data-tailr-var-01') === '3');
  await p.move(500, 600);
  await p.until('version one again', () => document.documentElement.getAttribute('data-tailr-var-01') === '1');
  await p.still();
  await p.clickOn('.vtab[data-i="2"]', { tailr: true });
  assert.deepEqual((await p.marks()).map((m) => [m.variantOf, m.variant, m.label]), [['01', 2, 'Full width']]);
  await p.reload();
  assert.equal(await p.html('data-tailr-var-01'), '2');
  assert.ok(await p.in('.vtab.on'));
});

test('a slider dragged on the page', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'How round?');
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the run', () => window.__tailr.state.watched === 'r1');
  await p.s.api('slider', { ref: '01', min: 0, max: 100, step: 1, value: 50, label: 'Radius', unit: 'px' });
  await p.s.api('done');
  await p.until('the end of it', () => window.__tailr.state.agent?.phase === 'done');
  await p.reload();
  await p.shows('.spill'); await p.still();
  const card = await p.box('#card'), pill = await p.box('.spill', true);
  near(pill.y + pill.h, card.y - 8, 'eight pixels above the element');
  const r = await p.box('.slide-range', true);
  await p.drag({ x: r.cx, y: r.cy }, { x: r.x + r.w - 1, y: r.cy });
  await p.until('the page to follow', () => document.documentElement.getAttribute('data-tailr-slide-01') === '100');
  await p.clickOn('.slide-keep', { tailr: true });
  await p.shows('.slide.mini'); await p.still();
  const mini = await p.box('.spill', true);
  assert.ok(mini.w < pill.w / 2, 'kept, it folds down');
  near(mini.y, pill.y, 'without moving');
  assert.equal((await p.marks())[0].value, 100);
});

/** Call the server after its connections were cut, which includes the ones this
    process had kept alive: each of those fails once before a new one is made. */
async function call(s, ...args) {
  for (let i = 0; ; i++) {
    try { return await s.api(...args); } catch (e) { if (i > 5) throw e; }
  }
}

test('the stream drops and comes back, with the marks and the run as they are', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'One');
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the run', () => window.__tailr.state.watched === 'r1');
  p.s.server.closeAllConnections();
  await call(p.s, 'progress', { ref: '01' });
  await p.shows('.mark.served');
  assert.equal(await p.run(() => window.__tailr.state.agent.served.length), 1);

  // A Tailr that was restarted on the same port is a different session.
  const { port } = p.s;
  await p.s.close();
  const next = await startTailr(upstream.url, { port, config: { tutorial: false } });
  t.after(() => next.close());
  const { sessionId } = (await call(next, 'state', null, 'GET')).body;
  await p.until('the new session', (id) => window.__tailr.state.sessionId === id, sessionId);
  assert.deepEqual(await p.marks(), []);
  assert.equal(await p.run(() => window.__tailr.state.locked), false);
  await p.comment('#title', 'First of the new one');
  assert.equal((await p.marks())[0].ref, '01');
});

/** What the reviewer would see of the overlay: every box, and how it is drawn.
    The address is left out, since it names the page and so differs between two. */
const LOOK = () => {
  const root = document.querySelector('[data-tailr]').shadowRoot;
  return [...root.querySelectorAll('.island *, .composer, .composer *:not(.c-addr)')].map((n) => {
    const r = n.getBoundingClientRect(), c = getComputedStyle(n);
    return [n.tagName + '.' + (n.getAttribute('class') || ''), r.width.toFixed(1), r.height.toFixed(1), c.color, c.backgroundColor, c.font, c.letterSpacing,
      c.padding, c.margin, c.border, c.borderRadius, c.opacity, c.visibility, c.textTransform, c.transform, c.pointerEvents].join(' ');
  });
};

test('the page’s own CSS does not reach the overlay, and it does not reach the page', needsBrowser, async (t) => {
  const looks = [];
  for (const path of ['/', '/hostile']) {
    const p = await review(t, path);
    const paint = () => p.run(() => [...document.body.querySelectorAll('*')].map((n) => {
      const r = n.getBoundingClientRect(); return [n.id, r.x, r.y, r.width, r.height, getComputedStyle(n).color].join();
    }).concat(document.documentElement.scrollWidth, document.documentElement.scrollHeight));
    const before = await paint();
    await p.run(() => { const m = document.querySelector('#card'); m.dispatchEvent(new MouseEvent('click', { altKey: true, bubbles: true, cancelable: true })); });
    await p.shows('.composer');
    await p.run(() => window.__tailr.state.expanded = null);
    await p.still();
    looks.push(await p.run(LOOK));
    assert.deepEqual(await paint(), before, `nothing on ${path} moved`);
    const isle = await p.box('.island', true);
    near(isle.x + isle.w, 980, 'twenty pixels from the right edge');
    near(isle.y + isle.h, 680, 'and from the bottom');
    await p.press('Escape');
  }
  assert.ok(looks[0].length > 20);
  assert.deepEqual(looks[1], looks[0]);
});

test('a page whose policy allows only its own scripts', needsBrowser, async (t) => {
  const p = await review(t, '/csp');
  await p.comment('#card', 'Still works');
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the server to have it', () => window.__tailr.state.watched === 'r1');
  assert.equal(p.s.state.batch.marks[0].comment, 'Still works');
});

test('a web component is marked as the thing it is on the page', needsBrowser, async (t) => {
  const p = await review(t, '/shadow');
  await p.comment('#host', 'Rounder');
  assert.deepEqual((await p.marks()).map((m) => [m.selector, m.address]), [['#host', 'x-card']]);
  assert.equal(await p.run(() => window.hostClicks || 0), 0, 'its own handlers do not hear the gesture');

  // A field inside it is still a field.
  await p.press('Alt'); await p.press('Alt');
  const h = await p.box('#host');
  await p.move(h.cx, h.y + 20);
  await p.until('the outline', () => window.__tailr.state.hover?.id === 'host');
  await p.run(() => document.querySelector('#host').shadowRoot.querySelector('#field').focus());
  await p.press('r');
  assert.equal((await p.marks()).length, 1);
  assert.equal(await p.run(() => document.querySelector('#host').shadowRoot.querySelector('#field').value), 'r');
});

test('a modal dialog can be marked up, and gives the overlay back when it closes', needsBrowser, async (t) => {
  const p = await review(t, '/dialog');
  await p.run(() => document.querySelector('#dlg').showModal());
  await p.until('the overlay to climb into it', () => document.querySelector('#dlg [data-tailr]')?.matches(':popover-open'));
  await p.comment('#ask', 'Say what is deleted');
  assert.equal((await p.marks())[0].selector, '#ask');
  await p.still();
  const [el, ring] = [await p.box('#ask'), await p.box('.mark', true)];
  near(ring.x, el.x, 'on its element, though the dialog is transformed');
  near(ring.y, el.y, 'in both directions');

  await p.keyDown('Alt');
  await p.clickOn('#yes');
  await p.keyUp('Alt');
  await p.until('the note to take the caret', () => document.querySelector('[data-tailr]').shadowRoot.activeElement?.tagName === 'TEXTAREA');
  await p.press('Escape');
  await p.gone('.composer');
  assert.equal(await p.run(() => document.querySelector('#dlg').open), true, 'Escape in the note is for the note');
  await p.press('Escape');
  await p.until('the dialog to close on the next one', () => !document.querySelector('#dlg').open);
  await p.until('it to come back out', () => {
    const h = document.querySelector('[data-tailr]');
    return h.parentNode === document.documentElement && !h.hasAttribute('popover');
  });
});

test('zoomed and right-to-left pages', needsBrowser, async (t) => {
  for (const path of ['/zoom', '/rtl']) {
    const p = await review(t, path);
    await p.comment('#title', 'Here');
    await p.frame(); await p.still();
    const [el, ring, isle] = [await p.box('#title'), await p.box('.mark', true), await p.box('.island', true)];
    near(ring.x, el.x, path + ' x'); near(ring.y, el.y, path + ' y'); near(ring.w, el.w, path + ' width');
    near(isle.h, 38, 'the island keeps its size on ' + path);
    near(isle.x + isle.w, 980, 'and its corner');
  }
});

test('a row in the list scrolls a long way to its mark, and the note opens where that is', needsBrowser, async (t) => {
  const p = await review(t, '/far');
  await p.run(() => scrollTo(0, document.documentElement.scrollHeight));
  await p.frame();
  await p.comment('#far', 'Here');
  await p.run(() => scrollTo(0, 0));
  await p.frame();
  await p.open();
  await p.clickOn('.li', { tailr: true });
  await p.shows('.composer');
  await p.still();
  const [el, note] = [await p.box('#far'), await p.box('.composer', true)];
  near(note.y, el.y + el.h + 8, 'under the element');
});

test('the island is dragged to a corner and stays there', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'One');
  await p.still();
  const b = await p.box('.batch .row', true);
  await p.drag({ x: b.cx, y: b.cy }, { x: 150, y: 120 }, 8);
  await p.shows('.island.c-tl');
  await p.still();
  const isle = await p.box('.island', true);
  near(isle.x, 20, 'left'); near(isle.y, 20, 'top');
  assert.equal(p.s.state.batch, null, 'letting go of it is not pressing Send');
  await p.reload();
  assert.ok(await p.in('.island.c-tl'));
});

test('ending the session takes everything of Tailr’s off the page', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'One');
  await p.open();
  await p.clickOn('[data-act="quit"]', { tailr: true });
  await p.shows('[data-act="quit-go"]');
  assert.equal(await p.run(() => document.querySelector('[data-tailr]').shadowRoot.activeElement.dataset.act), 'stay', 'the caret lands on Cancel');
  await p.still();
  await p.clickOn('[data-act="quit-go"]', { tailr: true });
  await p.shows('[data-act="dismiss"]'); await p.still();
  assert.ok(await p.s.exited(), 'the server was told');
  await p.clickOn('[data-act="dismiss"]', { tailr: true });
  assert.deepEqual(await p.run(() => [document.querySelectorAll('[data-tailr]').length, typeof window.__tailr, localStorage.length,
    [...document.documentElement.attributes].filter((a) => /tailr/.test(a.name)).length]), [0, 'undefined', 0, 0]);
});

test('a batch taken back can be sent again', needsBrowser, async (t) => {
  const p = await review(t);
  await p.comment('#card', 'One');
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the run', () => window.__tailr.state.watched === 'r1');
  await p.still();
  const a = await p.box('.agent', true);
  await p.move(a.cx, a.cy);
  await p.shows('[data-act="abandon"]');
  await p.still();
  await p.clickOn('[data-act="abandon"]', { tailr: true });
  await p.until('the page to be let go', () => !window.__tailr.state.locked);
  assert.equal((await p.s.api('progress', { ref: '01' })).status, 409, 'the agent is told when it next reports');
  await p.clickOn('.batch .row', { tailr: true });
  await p.until('the second run', () => window.__tailr.state.watched === 'r2');
  assert.equal(p.s.state.run.phase, 'working');
});

test('a press that slips off the island does not leave it on the pointer', needsBrowser, async (t) => {
  const p = await review(t);
  await p.still();
  const b = await p.box('.batch', true);
  await p.move(b.cx, b.cy);
  await p.down();
  await p.move(300, 200);
  await p.up();
  await p.still();
  await p.move(b.cx, b.cy);
  await p.move(b.cx - 12, b.cy - 6);
  await p.frame();
  assert.equal(await p.run(() => document.querySelector('[data-tailr]').shadowRoot.querySelector('.island').style.transform), '');
  assert.equal(await p.in('.island.dragging'), null);
});

test('a page whose policy refuses inline styles', needsBrowser, async (t) => {
  const p = await review(t, '/strict');
  await p.comment('#title', 'Still looks right');
  assert.deepEqual(await p.run(() => {
    const c = getComputedStyle(document.querySelector('[data-tailr]').shadowRoot.querySelector('.batch'));
    return [c.backgroundColor, c.borderRadius, c.color];
  }), ['rgb(11, 11, 12)', '19px', 'rgb(255, 255, 255)']);

  await p.run(() => { const r = document.createRange(); r.setStart(document.querySelector('#terms').firstChild, 4); r.setEnd(document.querySelector('#terms').firstChild, 10);
    getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.shows('.qchip');
  await p.clickOn('.qchip', { tailr: true });
  await p.write('Before');
  await p.still();
  const words = await p.run(() => { const r = document.createRange(); r.setStart(document.querySelector('#terms').firstChild, 4); r.setEnd(document.querySelector('#terms').firstChild, 10);
    const b = r.getBoundingClientRect(); return { x: b.x, w: b.width }; });
  const line = await p.box('.qlines i', true);
  near(line.x, words.x, 'the underline starts with the words');
  near(line.w, words.w, 'and is as long as they are');
});

test('a walk holds until the pointer moves, and a click marks where it went', needsBrowser, async (t) => {
  const p = await review(t);
  await p.press('Alt'); await p.press('Alt');
  const title = await p.box('#title');
  await p.move(title.cx, title.cy);
  await p.until('the outline', () => window.__tailr.state.hover?.id === 'title');
  await p.run((x, y) => {
    const at = document.querySelector('#title');
    at.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
    at.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  }, title.cx, title.cy);
  await p.frame(); await p.frame();
  assert.equal(await p.run(() => window.__tailr.state.hover.id), 'terms', 'a move still waiting for its frame does not undo it');
  await p.press('ArrowRight');
  await p.click(title.cx, title.cy);
  await p.shows('.composer');
  await p.write('Wider');
  assert.deepEqual((await p.marks()).map((m) => m.selector), ['#card']);
  await p.move(title.cx + 3, title.cy);
  await p.until('the outline to follow the pointer again', () => window.__tailr.state.hover.id === 'title');
});

test('edited text gets its own styles back where the policy refuses inline ones', needsBrowser, async (t) => {
  const p = await review(t, '/strict');
  const now = () => p.run(() => { const e = document.querySelector('#title'); return [e.style.cssText, e.getAttribute('style')]; });
  const before = await now();
  // Firefox keeps a refused style attribute to itself.
  if (process.env.ENGINE !== 'firefox') assert.ok(before[1], 'it has a style attribute, which the policy keeps from applying');
  const b = await p.box('#title');
  await p.keyDown('Alt');
  await p.move(b.x + 10, b.cy);
  await p.click(b.x + 10, b.cy, { count: 2 });
  await p.keyUp('Alt');
  await p.until('the edit', () => document.querySelector('#title').isContentEditable);
  await p.press('Escape');
  assert.deepEqual(await now(), before);
});

test('a text edit leaves no style attribute where there was none', needsBrowser, async (t) => {
  const p = await review(t);
  assert.equal(await p.run(() => {
    const e = document.querySelector('#title');
    e.removeAttribute('style');
    const r = e.getBoundingClientRect();
    e.dispatchEvent(new MouseEvent('dblclick', { altKey: true, clientX: r.x + 5, clientY: r.y + 5, bubbles: true, cancelable: true }));
    if (!e.isContentEditable) return 'not being edited';
    e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return e.getAttribute('style');
  }), null);
});

test('a header that becomes fixed takes its mark with it', needsBrowser, async (t) => {
  const p = await review(t, '/late');
  await p.comment('#cta2', 'Shorter');
  const layer = () => p.run(() => document.querySelector('[data-tailr]').shadowRoot.querySelector('.mark').parentNode.className.split(' ')[0]);
  assert.equal(await layer(), 'doc');
  await p.run(() => scrollTo(0, 300));
  await p.until('it to be drawn over the viewport', () => document.querySelector('[data-tailr]').shadowRoot.querySelector('.layer > .mark'));
  await p.frame(); await p.frame();
  const [el, ring] = [await p.box('#cta2'), await p.box('.mark', true)];
  near(ring.y, el.y, 'on its element');
  await p.run(() => scrollTo(0, 0));
  await p.until('it to go back to the page', () => document.querySelector('[data-tailr]').shadowRoot.querySelector('.doc > .mark'));
});

for (const [how, set] of [
  ['set in part', () => { const s = document.querySelector('#title').style; s.outlineStyle = 'dotted'; s.outlineColor = 'red'; }],
  ['set by a variable', () => { const s = document.querySelector('#title').style; s.setProperty('--ring', 'dotted 2px red'); s.outline = 'var(--ring)'; }],
]) test(`an outline ${how} survives a text edit where the policy refuses inline styles`, needsBrowser, async (t) => {
  const p = await review(t, '/strict');
  const now = () => p.run(() => { const c = getComputedStyle(document.querySelector('#title')); return [c.outlineStyle, c.outlineColor]; });
  await p.run(set);
  const before = await now();
  assert.deepEqual(before, ['dotted', 'rgb(255, 0, 0)']);
  const b = await p.box('#title');
  await p.keyDown('Alt');
  await p.move(b.x + 10, b.cy);
  await p.click(b.x + 10, b.cy, { count: 2 });
  await p.keyUp('Alt');
  await p.until('the edit', () => document.querySelector('#title').isContentEditable);
  assert.equal((await now())[0], 'none');
  await p.press('Escape');
  await p.run(() => document.activeElement.blur());
  assert.deepEqual(await now(), before);
});
