/* What the overlay does beyond the mark lifecycle in overlay.test.js: the
   keyboard mode, what the agent builds and the reviewer settles, the run as the
   server reports it, what is written to the browser, and the way out.

   Like that file, these drive the overlay from outside and assert on what the
   reviewer sees, what the page is told, and what the agent is handed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountOverlay, needsDom, delay } from './overlay-harness.js';

const STORE = 'tailr:http://localhost:4100';
const html = (o) => o.document.documentElement;
const text = (o, sel) => o.shadow().querySelector(sel)?.textContent ?? null;
const all = (o, sel) => [...o.shadow().querySelectorAll(sel)];
const stored = (o) => JSON.parse(o.window.localStorage.getItem(STORE));
const run = (over = {}) => ({ id: 'r1', phase: 'working', total: 1, served: [], ...over });
/** Every event of a kind the page is sent, as the host application hears it. */
function heard(o, type) {
  const got = [];
  o.document.addEventListener(type, (e) => got.push(JSON.parse(JSON.stringify(e.detail))));
  return got;
}
/** A mark that asked for something, sent, answered, and reloaded into. */
async function built(answer, ask) {
  const o = await mountOverlay();
  await o.comment('#cta');
  o.compose('Try this', ask);
  o.tailr.send();
  o.tailr.sync(run(answer));
  o.tailr.sync(run({ ...answer, phase: 'done', served: ['01'] }));
  await o.reload();
  return o;
}
const withVersions = () => built({ variants: { '01': { labels: ['Soft', 'Wide', 'Two up'] } } }, { versions: 3 });
const withSlider = (over) => built(
  { sliders: { '01': { min: 0, max: 20, step: 1, value: 8, label: 'Radius', unit: 'px', ...over } } }, { slider: true });

/* ── the keyboard ────────────────────────────────────────── */

test('latched, the arrows walk the page and letters mark what they land on', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.latch();
  assert.equal(o.state.latched, true);
  await o.hover('#row-1', { altKey: false });
  assert.equal(o.state.hover.id, 'row-1', 'the mode stays on with the key up');

  const walk = [['ArrowRight', 'row-2'], ['ArrowUp', 'list'], ['ArrowDown', 'row-1'], ['ArrowRight', 'row-2'], ['ArrowLeft', 'row-1']];
  for (const [k, id] of walk) {
    const e = o.key('keydown', k);
    assert.equal(o.state.hover.id, id, k);
    assert.ok(e.defaultPrevented, 'and the page does not scroll');
  }

  o.key('keydown', 'r');
  o.key('keydown', 'ArrowRight');
  o.key('keydown', 'c');
  o.compose('Bold this');
  assert.deepEqual(o.payload().marks.map((m) => [m.type, m.selector]),
    [['remove', '#row-1'], ['comment', '#row-2']]);

  // C on something already commented on reopens the note.
  o.key('keydown', 'c');
  assert.equal(o.shadow().querySelector('.composer textarea').value, 'Bold this');
  o.compose('Bold this row');
  assert.equal(o.payload().marks.length, 2);

  o.key('keydown', 'Escape');
  assert.equal(o.state.latched, false, 'Escape leaves it');
  assert.equal(o.state.armed, false);
});

test('letters typed into a field are typing', needsDom, async (t) => {
  const o = await mountOverlay({
    html: '<!doctype html><body><p id="p">Words</p><input id="i"><div id="r" role="textbox" tabindex="0"></div><input type="checkbox" id="b"></body>'
  });
  t.after(() => o.destroy());
  o.latch();
  await o.hover('#p', { altKey: false });
  for (const id of ['#i', '#r']) {
    assert.equal(o.key('keydown', 'r', {}, o.at(id)).defaultPrevented, false, id);
    o.key('keydown', 'h', {}, o.at(id));
  }
  assert.equal(o.state.marks.length, 0);
  assert.equal(o.state.hush, false);
  // A checkbox takes no text, so a letter there is still a verb.
  o.key('keydown', 'r', {}, o.at('#b'));
  assert.equal(o.state.marks.length, 1);
});

test('Escape backs out one thing at a time', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  await o.comment('#cta');
  o.compose('Say Download');
  o.act('[data-mark]');
  o.shadow().querySelector('.composer textarea').value = 'Changed my mind';
  o.key('keydown', 'Escape');
  assert.equal(o.shadow().querySelector('.composer'), null);
  assert.equal(o.payload().marks[0].comment, 'Say Download', 'a reopened note keeps what it said');

  await o.comment('#list');
  o.key('keydown', 'Escape', {}, o.shadow().querySelector('.composer textarea'));
  assert.equal(o.payload().marks.length, 1, 'a new one is dropped');

  await o.open();
  assert.equal(o.state.expanded, 'batch');
  o.act('[data-act="quit"]');
  o.key('keydown', 'Escape');
  assert.equal(o.state.ending, null, 'the question is answered no');
  o.key('keydown', 'Escape');
  assert.equal(o.state.expanded, null, 'then the panel closes');
});

test('the note’s own keys', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  await o.comment('#cta');
  const ta = () => o.shadow().querySelector('.composer textarea');
  ta().value = 'One line';
  assert.equal(o.key('keydown', 'Enter', { shiftKey: true }, ta()).defaultPrevented, false, 'Shift+Enter breaks the line');
  assert.ok(ta());
  o.key('keydown', 'Enter', {}, ta());
  assert.equal(ta(), null, 'Enter adds it');
  assert.equal(o.payload().marks[0].comment, 'One line');

  // 1× → 4× and round again.
  o.act('[data-mark]');
  const mult = () => text(o, '[data-act="mult"]');
  const seen = [mult()];
  for (let i = 0; i < 4; i++) { o.act('[data-act="mult"]'); seen.push(mult()); }
  assert.deepEqual(seen, ['1×', '2×', '3×', '4×', '1×']);
  o.act('.composer [data-act="cancel"]');
  assert.equal(o.payload().marks.length, 0, 'the reopened note’s other button is Delete');
});

test('the key can be moved, and everything follows it', needsDom, async (t) => {
  const o = await mountOverlay({ tutorial: true });
  t.after(() => o.destroy());
  o.latch();
  o.tailr.config({ modifier: 'ctrl' });
  assert.equal(o.state.latched, false, 'a mode held by the old key ends');
  assert.match(text(o, '.teach'), /While (Ctrl|⌃) is held/);
  o.key('keydown', 'Alt', { altKey: true });
  assert.equal(o.state.armed, false, 'Alt is the page’s again');
  o.key('keydown', 'Control', { ctrlKey: true });
  assert.equal(o.state.armed, true);
  o.key('keyup', 'Control');
  o.mouse('contextmenu', '#row-1', { button: 2, altKey: false, ctrlKey: true });
  assert.equal(o.payload().marks[0].type, 'remove');
  o.tailr.config({ modifier: 'hyper' });
  assert.equal(o.state.cfg.modifier, 'ctrl', 'a key that does not exist changes nothing');
});

/* ── marking ─────────────────────────────────────────────── */

test('the page gets its own clicks back when the key is up', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  let clicks = 0;
  o.document.addEventListener('click', () => { clicks++; });
  assert.equal(o.mouse('click', '#cta', { altKey: false }).defaultPrevented, false);
  assert.equal(clicks, 1);
  assert.equal(o.mouse('click', '#list').defaultPrevented, true, 'and not while it is down');
  assert.equal(clicks, 1);
});

test('gestures on something already marked', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.remove('#row-1');
  assert.equal(o.state.marks.length, 0, 'removing a removal takes it back');

  // An aux click is a spot, and a comment on the same element opens its note.
  o.mouse('auxclick', '#list', { button: 1, clientX: 5, clientY: 6 });
  o.compose('Here');
  assert.equal(o.payload().marks.at(-1).type, 'point');
  o.mouse('click', '#list', { clientX: 30 });
  o.compose('Group these');
  o.mouse('click', '#list', { clientX: 60 });
  assert.equal(text(o, '.composer .paper'), 'Save', 'reopened rather than stacked');
  o.compose('Group these by month');
  assert.deepEqual(o.payload().marks.map((m) => m.comment), ['Here', 'Group these by month']);
});

test('editing text in place, and taking it back', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  const h = o.at('#title');
  h.setAttribute('style', 'color: red');

  o.mouse('dblclick', '#title');
  h.textContent = 'Nope';
  o.key('keydown', 'Escape', {}, h);
  assert.equal(h.textContent, 'Invoices');
  assert.equal(o.state.marks.length, 0);
  assert.equal(h.getAttribute('style'), 'color: red', 'the element is as it was found');
  assert.equal(h.hasAttribute('contenteditable'), false);
  assert.equal(h.hasAttribute('data-tailr-editing'), false);

  o.mouse('dblclick', '#title', { clientX: 90 });
  h.textContent = 'Unpaid';
  o.key('keydown', 'Enter', {}, h);
  assert.deepEqual(o.payload().marks.map((m) => [m.ref, m.before, m.after]), [['01', 'Invoices', 'Unpaid']]);

  // Its badge reopens the edit, with a way to finish and a way to undo it all.
  o.act('[data-mark]');
  assert.deepEqual(all(o, '.text-bar button').map((b) => b.textContent), ['Delete', 'Done']);
  h.textContent = 'Overdue';
  o.act('.text-bar [data-act="done"]');
  assert.equal(o.payload().marks[0].after, 'Overdue');
  o.act('[data-mark]');
  o.act('.text-bar [data-act="delete"]');
  assert.equal(h.textContent, 'Invoices');
  assert.equal(o.state.marks.length, 0);
});

test('an element is named by whatever the project’s tooling says about it', needsDom, async (t) => {
  const o = await mountOverlay({
    html: `<!doctype html><body>
      <i id="vue" data-v-inspector="src/components/Cart.vue:12:3"></i>
      <i id="react" data-inspector-relative-path="app/Nav.tsx" data-inspector-line="4"></i>
      <i id="astro" data-astro-source-file="/x/Page.astro" data-astro-source-loc="12:3"></i>
      <i id="src" data-source="Hero.tsx:12"></i>
      <div data-source="Hero.tsx:14"><b id="inside" class="big bold loud"></b></div>
      <i id="svelte"></i><i id="fiber"></i><i id="none" class="a b c"></i></body>`
  });
  t.after(() => o.destroy());
  o.at('#svelte').__svelte_meta = { loc: { file: 'src/App.svelte', line: 9 } };
  o.at('#fiber').__reactFiber$x = { return: { _debugSource: { fileName: 'C:\\app\\Row.jsx', lineNumber: 7 } } };
  const want = {
    vue: 'Cart.vue:12', react: 'Nav.tsx:4', astro: 'Page.astro:12', src: 'Hero.tsx:12',
    inside: 'Hero.tsx:14 › b.big.bold', svelte: 'App.svelte:9', fiber: 'Row.jsx:7', none: 'i.a.b'
  };
  for (const id of Object.keys(want)) o.remove('#' + id);
  assert.deepEqual(Object.fromEntries(o.payload().marks.map((m) => [m.selector.slice(1), m.address])), want);
});

/* ── versions ────────────────────────────────────────────── */

test('reaching for a version shows it, and letting go puts the choice back', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  const showing = () => html(o).getAttribute('data-tailr-var-01');
  const told = heard(o, 'tailr:variant');
  assert.equal(showing(), '1', 'version one until someone chooses');

  const tab = o.shadow().querySelector('.vtab[data-i="3"]');
  const over = (n, type) => n.dispatchEvent(new o.window.MouseEvent(type, { bubbles: true }));
  over(tab, 'pointerover');
  assert.equal(showing(), '3');
  over(tab, 'pointerout');
  assert.equal(showing(), '3', 'not on the leave itself, which a growing tab also causes');
  await delay(180);
  assert.equal(showing(), '1');
  assert.deepEqual(told, [
    { ref: '01', variant: 3, label: 'Two up', total: 3 }, { ref: '01', variant: 1, label: 'Soft', total: 3 }]);

  o.act('.vtab[data-i="2"]');
  assert.equal(o.shadow().querySelector('.vtab.on').getAttribute('data-i'), '2');
  // A different one changes the choice already staged.
  o.act('.vtab[data-i="3"]');
  assert.deepEqual(o.payload().marks.map((m) => [m.type, m.variant, m.label]), [['choice', 3, 'Two up']]);
  // The same one takes it back.
  o.act('.vtab[data-i="3"]');
  assert.equal(o.payload().marks.length, 0);
  assert.equal(showing(), '1');

  // Named in the island too, where reaching for one also shows it.
  await o.open();
  assert.deepEqual(all(o, '.vli .vt-l').map((n) => n.textContent), ['Soft', 'Wide', 'Two up']);
  over(o.shadow().querySelector('.vt[data-i="2"]'), 'pointerover');
  assert.equal(showing(), '2');
  assert.equal(text(o, '.row .send'), 'Pick a value');
});

test('a choice that lands takes its switch off the page', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  o.act('.vtab[data-i="2"]');
  o.tailr.send();
  o.act('.vtab[data-i="1"]');
  assert.equal(o.payload().marks[0].variant, 2, 'a choice already sent does not change');
  o.remove('#row-1');
  assert.ok(o.shadow().querySelector('.vset.locked'));
  o.tailr.sync(run({ id: 'r2', served: ['02'] }));
  assert.equal(html(o).hasAttribute('data-tailr-var-01'), false);
  assert.equal(o.shadow().querySelector('.vset'), null);
  assert.deepEqual(stored(o).sets, []);
});

/* ── sliders ─────────────────────────────────────────────── */

test('a slider scrubs the page, and keeping a value is a mark', needsDom, async (t) => {
  const o = await withSlider();
  t.after(() => o.destroy());
  const value = () => html(o).getAttribute('data-tailr-slide-01');
  const told = heard(o, 'tailr:slide');
  const range = o.shadow().querySelector('.slide-range');
  assert.equal(value(), '8');
  assert.deepEqual([range.min, range.max, range.step, range.value], ['0', '20', '1', '8']);

  // Several values in one frame are one change to the page.
  for (const v of [9, 11, 14]) {
    range.value = v;
    range.dispatchEvent(new o.window.Event('input', { bubbles: true }));
  }
  await o.frame();
  assert.equal(value(), '14');
  assert.deepEqual(told, [{ ref: '01', value: 14, label: 'Radius', min: 0, max: 20, unit: 'px' }]);
  assert.equal(o.shadow().querySelector('.slide-num').value, '14');

  o.act('.slide [data-act="keep-slide"]');
  assert.deepEqual(o.payload().marks.map((m) => [m.type, m.sliderOf, m.value, m.label, m.comment]),
    [['choice', '01', 14, 'Radius', 'Keep Radius at 14px on 01.']]);
  assert.ok(o.shadow().querySelector('.slide.mini'), 'kept, it folds down to the value');
  assert.equal(text(o, '.smini-v'), '14px');

  o.act('.slide [data-act="open-slide"]');
  assert.equal(o.shadow().querySelector('.slide.mini'), null);
  o.act('.slide [data-act="keep-slide"]');
  assert.equal(o.payload().marks.length, 0, 'keeping the same value again takes it back');
  assert.equal(value(), '14', 'and leaves the page where it was put');

  o.act('.slide [data-act="reset-slide"]');
  assert.equal(value(), '8');

  await o.open();
  o.act('.sli [data-act="drop-slide"]');
  assert.deepEqual(o.payload().marks.map((m) => [m.variant, m.value, m.sliderOf]), [[0, null, '01']]);
  o.act('.sli [data-act="drop-slide"]');
  assert.equal(o.payload().marks.length, 0);
});

test('a number typed past the end of a slider stops at the end', needsDom, async (t) => {
  const o = await withSlider({ step: 0.25, unit: '' });
  t.after(() => o.destroy());
  const num = o.shadow().querySelector('.slide-num');
  const type = (v) => { num.value = v; num.dispatchEvent(new o.window.Event('change', { bubbles: true })); };
  type('99');
  assert.equal(html(o).getAttribute('data-tailr-slide-01'), '20');
  assert.equal(num.value, '20');
  type('-4');
  assert.equal(html(o).getAttribute('data-tailr-slide-01'), '0');
  type('3.25');
  o.act('.slide [data-act="keep-slide"]');
  assert.equal(o.payload().marks[0].comment, 'Keep Radius at 3.25 on 01.');

  await o.reload();
  assert.equal(html(o).getAttribute('data-tailr-slide-01'), '3.25', 'kept across a reload');
  assert.ok(o.shadow().querySelector('.slide.mini'));
  o.tailr.send();
  o.remove('#row-1');
  assert.ok(all(o, '.slide input, .slide button').every((n) => n.disabled), 'and shut once it is sent');
  o.tailr.sync(run({ id: 'r2', served: ['02'] }));
  assert.equal(html(o).hasAttribute('data-tailr-slide-01'), false);
});

/* ── the run ─────────────────────────────────────────────── */

test('the agent pill says how the run is going', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.remove('#row-2');
  assert.equal(text(o, '.row'), '2Send batch');
  o.act('[data-pill="batch"] .row');
  assert.equal(o.sent.length, 1, 'pressing the pill sends');
  assert.equal(text(o, '.row'), '2Sent');
  const spinner = o.shadow().querySelector('.loader');
  o.tailr.sync(run({ total: 2, served: ['01'] }));
  assert.equal(o.shadow().querySelector('.loader'), spinner, 'progress does not restart the spinner');
  await o.open('agent');
  assert.equal(text(o, '.bmeta'), '1 of 2 applied');
  assert.ok(o.shadow().querySelector('.mark.served'));
  o.tailr.sync(run({ total: 2, served: ['01', '02'], phase: 'done' }));
  assert.equal(text(o, '.btitle'), '2 changes applied');
  assert.equal(text(o, '.row .send'), 'Needs reload');

  await o.reload();
  assert.equal(o.state.marks.length, 0, 'what was applied is gone after the reload');
  o.tailr.sync(run({ total: 2, served: ['01', '02'], phase: 'done' }));
  assert.equal(o.state.agent, null, 'and a run that finished before it is not news');
});

test('a batch that cannot be handed over comes straight back', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.tailr.transport.send = () => { throw new Error('gone'); };
  o.tailr.send();
  assert.equal(o.state.locked, false);
  await o.open('agent');
  assert.equal(text(o, '.btitle'), 'Returned incomplete');
  assert.match(text(o, '.bmeta'), /could not reach the agent bridge/);
  assert.equal(text(o, '[data-act="resend"]'), 'Re-send 1');
});

test('the reviewer can take a batch back, and so can a server that forgot it', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.tailr.send();
  await o.open('agent');
  o.act('[data-act="abandon"]');
  assert.equal(o.state.locked, false);
  assert.equal(o.state.agent, null);
  o.tailr.send();
  o.tailr.sync(run());
  o.tailr.sync(null);
  assert.equal(o.state.locked, false);
  assert.equal(o.payload().marks.length, 1);
});

/* ── what is kept in the browser ─────────────────────────── */

test('marks come back after a reload, on the elements they were made on', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  await o.comment('#cta');
  o.compose('Say Download', { versions: 2, slider: true });
  o.point({ clientX: 33, clientY: 44 });
  o.compose('A filter');
  const before = o.payload().marks;
  assert.equal(stored(o).v, 4, 'the version of the store, which older ones are migrated from');
  await o.reload();
  assert.deepEqual(o.payload().marks, before);
  assert.equal(o.state.marks[0].el, o.at('#cta'));
  assert.equal(all(o, '[data-mark]').length, 2);
  o.remove('#row-1');
  assert.equal(o.payload().marks.at(-1).ref, '03', 'and numbering carries on');
});

test('a store an older version wrote is read, not trusted', needsDom, async (t) => {
  const mark = (n, over) => ({ id: 'm' + n, n, type: 'comment', route: '/', selector: '#cta', tag: 'BUTTON',
    snippet: 'Export', comment: 'c' + n, status: 'staged', ...over });
  const o = await mountOverlay({
    before: (w) => w.localStorage.setItem(STORE, JSON.stringify({ v: 3, sessionId: 's1', seq: 5, marks: [
      mark(1, { status: 'orphan' }), mark(2, { status: 'served' }), mark(3, { type: 'insert', selector: null, x: 1, y: 2 }),
      mark(4, { snippet: 'Something else' })] }))
  });
  t.after(() => o.destroy());
  assert.deepEqual([...o.state.marks].map((m) => [m.n, m.type, m.status]),
    [[1, 'comment', 'staged'], [3, 'point', 'staged'], [4, 'comment', 'staged']]);
  assert.equal(o.state.marks[0].el, o.at('#cta'));
  assert.equal(o.state.marks[2].el, null, 'an element that no longer matches is not adopted');
});

test('a browser that will not store anything is said out loud', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  const real = o.window.Storage.prototype.setItem;
  o.window.Storage.prototype.setItem = () => { throw new Error('blocked'); };
  o.remove('#row-1');
  await o.open();
  assert.match(text(o, '.grp.bad'), /Not being saved/);
  o.window.Storage.prototype.setItem = real;
  o.remove('#row-2');
  assert.equal(o.shadow().querySelector('.grp.bad'), null, 'until it can be');
});

test('a new Tailr process starts the numbers over', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  o.tailr.bindSession('s1');
  assert.equal(html(o).hasAttribute('data-tailr-var-01'), false, 'an old switch cannot answer to a new 01');
  o.remove('#row-1');
  assert.equal(o.payload().marks[0].ref, '01');
  o.tailr.bindSession('s1');
  assert.equal(o.payload().marks.length, 1, 'the same process again changes nothing');
  o.tailr.bindSession('s2');
  assert.equal(o.payload().marks.length, 0);
});

/* ── routes ──────────────────────────────────────────────── */

test('marks belong to the route they were made on', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  const badges = () => all(o, '[data-mark]').map((n) => n.textContent);
  o.remove('#row-1');
  o.window.history.pushState({}, '', '/orders');
  await delay(20);
  assert.deepEqual(badges(), []);
  o.remove('#row-2');
  o.window.history.replaceState({}, '', '/orders#/late');
  await delay(20);
  o.remove('#cta');
  o.window.location.hash = '#/late';
  o.window.history.pushState({}, '', '/orders#totals');
  await delay(20);
  assert.deepEqual(badges(), ['02'], 'an anchor is the same page; a route in the hash is not');
  assert.deepEqual(o.payload().marks.map((m) => m.route), ['/', '/orders', '/orders#/late']);

  await o.open();
  assert.deepEqual(all(o, '.list .grp').map((n) => n.textContent), ['/', '/orders', '/orders#/late']);
  assert.deepEqual(all(o, '.li').map((n) => n.classList.contains('editable')), [false, true, false],
    'only a mark on this route can be opened from here');
  o.act('.li [data-act="drop"]');
  assert.equal(o.payload().marks.length, 2, 'any of them can be dropped');
});

/* ── ending ──────────────────────────────────────────────── */

test('ending a session with nothing built asks, then goes', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.tailr.session({ target: 'http://localhost:3000', spawned: false });
  o.remove('#row-1');
  await o.open();
  o.act('[data-act="quit"]');
  const card = text(o, '.teach');
  assert.match(card, /1 mark you have not sent will be discarded/);
  assert.match(card, /Your app keeps running at http:\/\/localhost:3000/);
  o.act('[data-act="stay"]');
  assert.equal(o.state.ending, null);
  o.act('[data-act="quit"]');
  o.act('[data-act="quit-go"]');
  assert.equal(o.exits.length, 1);
  assert.equal(o.state.ending, 'ending');
  o.tailr.shutdown();
  assert.match(text(o, '.teach'), /Tailr has ended/);
  assert.equal(o.window.localStorage.length, 0, 'nothing is left in the browser');
  o.remove('#row-2');
  assert.equal(o.state.marks.length, 0, 'and nothing more can be marked');
  o.act('[data-act="dismiss"]');
  assert.equal(o.document.querySelector('[data-tailr]'), null);
  assert.equal(o.window.__tailr, undefined);
});

test('ending with versions and sliders unsettled has the agent take them out', needsDom, async (t) => {
  const o = await built({
    variants: { '01': { labels: ['Soft', 'Wide'] } },
    sliders: { '01': { min: 0, max: 1, value: 0.5 } }
  }, { versions: 2, slider: true });
  t.after(() => o.destroy());
  await o.open();
  assert.equal(text(o, '.row .send'), 'Pick values');
  o.act('[data-act="quit"]');
  assert.match(text(o, '.teach'), /take the version and slider it left out of your source/);
  o.act('[data-act="quit-go"]');
  assert.equal(o.state.ending, 'cleaning');
  assert.deepEqual(o.sent.at(-1).marks.map((m) => [m.type, m.variant, m.variantOf, m.sliderOf]),
    [['choice', 0, '01', undefined], ['choice', 0, undefined, '01']]);
  assert.equal(o.exits.length, 0, 'not before it has been done');
  o.tailr.sync(run({ id: 'r2', total: 2 }));
  o.tailr.sync(run({ id: 'r2', total: 2, served: ['02', '03'], phase: 'done' }));
  assert.equal(o.exits.length, 1);
  o.tailr.shutdown();
  assert.doesNotMatch(text(o, '.teach'), /did not finish/);
  assert.deepEqual([...html(o).attributes].filter((a) => /tailr/.test(a.name)), []);
});

test('a cleanup that fails is not reported as done', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  await o.open();
  o.act('[data-act="quit"]');
  o.act('[data-act="quit-go"]');
  o.tailr.sync(run({ id: 'r2' }));
  o.tailr.sync(run({ id: 'r2', phase: 'failed' }));
  o.tailr.shutdown({ target: 'http://localhost:3000', spawned: true });
  assert.match(text(o, '.teach'), /The cleanup did not finish, so the version may still be guarded/);
  assert.match(text(o, '.teach'), /dev server Tailr started has stopped too/);
});

/* ── the page it is a guest on ───────────────────────────── */

test('the overlay arrives once and leaves nothing behind', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.window.close());
  const first = o.tailr;
  const host = o.document.querySelector('[data-tailr]');
  assert.equal(host.parentNode, html(o));
  assert.deepEqual([...host.shadowRoot.children].map((n) => n.className || n.tagName), 
    ['STYLE', 'doc', 'layer', 'island c-br bottom right']);
  o.key('keydown', 'Alt', { altKey: true });
  assert.ok(html(o).hasAttribute('data-tailr-armed'));
  first.destroy();
  assert.equal(o.document.querySelector('[data-tailr]'), null);
  assert.equal(html(o).hasAttribute('data-tailr-armed'), false);
  assert.equal(o.mouse('click', '#cta').defaultPrevented, false, 'its gestures are gone with it');
});

test('one sound for one thing done', needsDom, async (t) => {
  const played = [];
  const o = await mountOverlay({ before: (w) => { w.__tailrCue = { play: (n) => played.push(n) }; } });
  t.after(() => o.destroy());
  const { now } = o.window.Date;
  o.window.Date.now = () => 1e12;   // the two land in the same moment, however busy the machine
  o.remove('#row-1');
  o.remove('#row-2');
  o.window.Date.now = now;
  assert.deepEqual(played, ['tick'], 'a burst of the same thing is heard once');
  o.tailr.send();
  o.tailr.sync(run({ total: 2 }));
  o.tailr.sync(run({ total: 2, served: ['01', '02'], phase: 'done' }));
  assert.deepEqual(played, ['tick', 'bloom', 'success']);
  o.tailr.config({ sfx: false });
  o.act('[data-pill="batch"]');
  o.tailr.finish(false);
  assert.equal(played.length, 3, 'and none of it once it is turned off');
});

test('Enter on a button in the island is that button’s', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  await o.comment('#cta');
  o.compose('Smaller');
  await o.open();
  for (const act of ['quit', 'hush', 'drop']) {
    for (const k of ['Enter', ' ']) {
      const e = o.key('keydown', k, {}, o.shadow().querySelector(`.batch [data-act="${act}"]`));
      assert.equal(e.defaultPrevented, false, `${act} is left to be pressed`);
    }
  }
  assert.equal(o.sent.length, 0, 'and nothing is sent instead');
  assert.equal(o.shadow().querySelector('.composer'), null, 'or opened');
  o.key('keydown', 'Enter', {}, o.shadow().querySelector('.batch .row'));
  assert.equal(o.sent.length, 1, 'the pill still answers for itself');
});

test('Re-send sends what did not land', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.remove('#row-2');
  o.tailr.send();
  o.tailr.sync(run({ total: 2, served: ['01'] }));
  o.tailr.sync(run({ total: 2, served: ['01'], phase: 'failed' }));
  await o.open('agent');
  assert.equal(o.act('[data-act="resend"]').textContent, 'Re-send 1');
  assert.deepEqual(o.sent.map((b) => b.marks.map((m) => m.ref)), [['01', '02'], ['02']]);
  assert.equal(o.state.agent.phase, 'working');
  assert.equal(o.state.locked, true);
});

test('a batch in flight locks the pills on the page, and one that fails lets them go', needsDom, async (t) => {
  const o = await withSlider();
  t.after(() => o.destroy());
  const live = () => [!o.shadow().querySelector('.slide.locked'), !o.shadow().querySelector('.slide-range').disabled];
  assert.deepEqual(live(), [true, true]);
  o.remove('#row-1');
  o.tailr.send();
  assert.deepEqual(live(), [false, false]);
  o.tailr.finish(false);
  assert.deepEqual(live(), [true, true]);
  o.tailr.sync(run({ id: 'r9' }));
  assert.deepEqual(live(), [false, false], 'a run another tab sent locks this one too');
});

test('where the arrows walk to holds until the pointer moves', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.latch();
  await o.hover('#row-1', { altKey: false });
  o.key('keydown', 'ArrowRight');
  o.key('keyup', 'ArrowRight');
  await o.frame(); await o.frame();
  assert.equal(o.state.hover.id, 'row-2', 'the key coming up changes nothing');
  o.document.body.dispatchEvent(new o.window.Event('transitionend', { bubbles: true }));
  await o.hover('#row-1', { altKey: false });
  assert.equal(o.state.hover.id, 'row-2', 'nor does the page moving under a still pointer');
  await o.hover('#row-1', { altKey: false, clientX: 14 });
  assert.equal(o.state.hover.id, 'row-1');
});

test('ending before the reload still has the new versions taken out', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  await o.comment('#cta');
  o.compose('Try this', { versions: 2 });
  o.tailr.send();
  const answer = { variants: { '01': { labels: ['Soft', 'Wide'] } } };
  o.tailr.sync(run(answer));
  o.tailr.sync(run({ ...answer, phase: 'done', served: ['01'] }));
  await o.open();
  o.act('[data-act="quit"]');
  o.act('[data-act="quit-go"]');
  assert.deepEqual(o.sent.at(-1).marks.map((m) => [m.type, m.variantOf, m.variant]), [['choice', '01', 0]]);
  assert.equal(o.exits.length, 0, 'it waits for that');
  o.tailr.sync(run({ id: 'r2', phase: 'working' }));
  o.tailr.sync(run({ id: 'r2', phase: 'done', served: ['02'] }));
  assert.equal(o.exits.length, 1);
  assert.equal(o.state.dirty, false);
});

test('ending with a run open says what it could not take out', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.tailr.send();
  o.tailr.sync(run({ id: 'r2' }));
  await o.open();
  o.act('[data-act="quit"]');
  o.act('[data-act="quit-go"]');
  assert.equal(o.sent.length, 2, 'one run at a time');
  assert.equal(o.exits.length, 1);
  o.tailr.shutdown();
  assert.match(text(o, '.batch .list'), /the version may still be guarded in your source/);
});

test('text that is put back keeps the markup inside it', needsDom, async (t) => {
  const was = 'Pay <b>within</b> 30 days';
  const o = await mountOverlay({ html: `<!doctype html><body><p id="p">${was}</p></body>` });
  t.after(() => o.destroy());
  const p = o.at('#p'), bold = o.at('b');
  const edit = (x) => o.mouse('dblclick', '#p', { clientX: x });

  edit(10);
  o.key('keydown', 'Escape', {}, p);
  assert.equal(p.innerHTML, was);
  assert.equal(o.at('b'), bold, 'untouched text is left alone, down to the node');
  edit(60);
  o.key('keydown', 'Enter', {}, p);
  assert.equal(o.at('b'), bold, 'whichever way the edit is left');

  edit(110);
  p.textContent = 'Pay now';
  o.key('keydown', 'Escape', {}, p);
  assert.equal(p.innerHTML, was);
  assert.equal(o.state.marks.length, 0);

  edit(160);
  p.textContent = 'Pay now';
  o.key('keydown', 'Enter', {}, p);
  assert.equal(o.payload().marks[0].after, 'Pay now');
  await o.open();
  o.act('.li [data-act="drop"]');
  assert.equal(p.innerHTML, was, 'and dropping the mark from the list puts it back too');
});

test('latched, a shortcut is still the browser’s', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.latch();
  await o.hover('#row-1', { altKey: false });
  for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
    for (const k of ['r', 'c', 'e', 'h', 'ArrowLeft', 'ArrowRight']) {
      assert.equal(o.key('keydown', k, held).defaultPrevented, false, `${Object.keys(held)} ${k}`);
    }
  }
  assert.equal(o.state.marks.length, 0);
  assert.equal(o.state.hush, false);
  assert.equal(o.state.hover.id, 'row-1');

  // Unless it is the key the reviewer marks with.
  o.tailr.config({ modifier: 'ctrl' });
  o.key('keydown', 'Control', { ctrlKey: true });
  o.key('keydown', 'h', { ctrlKey: true });
  assert.equal(o.state.hush, true);
});

test('text that is put back is in the nodes the application made', needsDom, async (t) => {
  const was = 'Pay <b>within</b> thirty days';
  const o = await mountOverlay({ html: `<!doctype html><body><p id="p">${was}</p></body>` });
  t.after(() => o.destroy());
  const p = o.at('#p'), nodes = [...p.childNodes], word = o.at('b').firstChild;
  const edit = (x) => o.mouse('dblclick', '#p', { clientX: x });
  const whole = () => {
    assert.equal(p.innerHTML, was);
    assert.deepEqual([...p.childNodes].map((n) => nodes.indexOf(n)), [0, 1, 2]);
    assert.equal(o.at('b').firstChild, word);
  };
  edit(10);
  word.data = 'withi';
  o.key('keydown', 'Escape', {}, p);
  whole();
  edit(60);
  p.textContent = 'Pay now';
  o.key('keydown', 'Escape', {}, p);
  whole();
  edit(110);
  p.textContent = 'Pay now';
  o.key('keydown', 'Enter', {}, p);
  assert.equal(o.payload().marks[0].after, 'Pay now');
  await o.open();
  o.act('.li [data-act="drop"]');
  whole();
});

test('a finished run said again is not heard again', needsDom, async (t) => {
  const played = [];
  const o = await mountOverlay({ before: (w) => { w.__tailrCue = { play: (n) => played.push(n) }; } });
  t.after(() => o.destroy());
  o.remove('#row-1');
  o.tailr.send();
  o.tailr.sync(run());
  for (let i = 0; i < 3; i++) {
    o.tailr.sync(run({ served: ['01'], phase: 'done' }));
    await delay(70);
  }
  assert.deepEqual(played, ['tick', 'bloom', 'success']);
});

test('a cleanup batch taken back elsewhere does not hold the session', needsDom, async (t) => {
  const o = await withVersions();
  t.after(() => o.destroy());
  await o.open();
  o.act('[data-act="quit"]');
  o.act('[data-act="quit-go"]');
  o.tailr.sync(run({ id: 'r2' }));
  assert.equal(o.state.ending, 'cleaning');
  o.tailr.sync(null);
  assert.equal(o.exits.length, 1);
  assert.equal(o.state.dirty, true, 'and says the versions are still there');
});

test('a label with a quote in it is still one label', needsDom, async (t) => {
  const o = await withSlider({ label: '24" glow' });
  t.after(() => o.destroy());
  assert.equal(o.shadow().querySelector('.slide-range').getAttribute('aria-label'), '24" glow');
  assert.equal(text(o, '.slide-lab'), '24" glow');
});

test('a number being typed is not written over', needsDom, async (t) => {
  const o = await withSlider();
  t.after(() => o.destroy());
  const num = o.shadow().querySelector('.slide-num');
  num.focus();
  num.value = '1';
  o.remove('#row-1');
  assert.equal(num.value, '1');
  num.blur();
  o.remove('#row-2');
  assert.equal(num.value, '8', 'and goes back to the value showing once it is left');
  num.focus();
  num.value = '999';
  num.dispatchEvent(new o.window.Event('change', { bubbles: true }));
  assert.equal(num.value, '20', 'a number past the end is put right there and then');
});

test('the outline comes back when Shift comes up', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  const outline = () => o.shadow().querySelector('.hover')?.style.opacity;
  o.key('keydown', 'Alt', { altKey: true });
  await o.hover('#row-1');
  assert.equal(outline(), '');
  await o.hover('#row-1', { shiftKey: true });
  assert.equal(outline(), '0');
  assert.ok(o.shadow().querySelector('.pindot'));
  o.key('keyup', 'Shift', { altKey: true });
  assert.equal(outline(), '');
  assert.equal(o.shadow().querySelector('.pindot'), null);

  await o.hover('#row-1', { shiftKey: true });
  o.key('keyup', 'Alt', { shiftKey: true });
  o.key('keydown', 'Alt', { altKey: true });
  await o.frame(); await o.frame();
  assert.equal(outline(), '', 'and is there the next time the key goes down');
});

test('nothing of it is still listening once it has gone', needsDom, async (t) => {
  const on = [];
  const o = await mountOverlay({ before: (w) => {
    for (const target of [w, w.document]) {
      const { addEventListener: add, removeEventListener: remove } = target;
      const same = (type, fn, opts) => (x) => x[0] === target && x[1] === type && x[2] === fn && x[3] === !!(opts?.capture ?? opts);
      target.addEventListener = (type, fn, opts) => { on.push([target, type, fn, !!(opts?.capture ?? opts)]); add.call(target, type, fn, opts); };
      target.removeEventListener = (type, fn, opts) => {
        const i = on.findIndex(same(type, fn, opts));
        if (i >= 0) on.splice(i, 1);
        remove.call(target, type, fn, opts);
      };
    }
  } });
  t.after(() => o.window.close());
  const { pushState } = o.window.History.prototype;
  assert.ok(on.length > 20);
  assert.notEqual(o.window.history.pushState, pushState);
  o.tailr.destroy();
  // jsdom's own selector engine listens for these two, to answer :hover.
  assert.deepEqual(on.map((x) => x[1]).filter((type) => !['mouseover', 'mouseout'].includes(type)), []);
  assert.equal(o.window.history.pushState, pushState, 'the application has its own history back');
});

test('a note left for something else keeps what was written', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  const write = (v) => { o.shadow().querySelector('.composer textarea').value = v; };
  const notes = () => o.payload().marks.map((m) => [m.ref, m.comment]);
  const openRow = async (ref) => {
    await o.open();
    o.act(`.li[title="Edit mark ${ref}"]`);
    await delay(20);
  };
  await o.comment('#cta');
  o.compose('One');
  await o.comment('#top');
  write('Two, half');
  await openRow('01');
  assert.deepEqual(notes(), [['01', 'One'], ['02', 'Two, half']]);
  assert.equal(o.shadow().querySelector('.composer textarea').value, 'One');

  write('One, again');
  await openRow('02');
  assert.deepEqual(notes(), [['01', 'One, again'], ['02', 'Two, half']]);
  o.key('keydown', 'Escape');

  await o.comment('#list');
  await openRow('01');
  assert.equal(notes().length, 2, 'a note with nothing in it was never a mark');
  o.key('keydown', 'Escape');

  await o.comment('#list');
  const ref = o.payload().marks.at(-1).ref;
  await openRow(ref);
  o.compose('Its own row');
  assert.deepEqual(notes().at(-1), [ref, 'Its own row'], 'its own row brings the reviewer back to it');

  await o.comment('#row-1');
  write('Leaving');
  o.window.history.pushState({}, '', '/elsewhere');
  await delay(20);
  assert.equal(o.shadow().querySelector('.composer'), null);
  assert.deepEqual(o.payload().marks.map((m) => [m.route, m.comment]).at(-1), ['/', 'Leaving']);
});

test('the open list follows a reset, and a store that stops working', needsDom, async (t) => {
  const o = await withSlider();
  t.after(() => o.destroy());
  const range = o.shadow().querySelector('.slide-range');
  range.value = 14;
  range.dispatchEvent(new o.window.Event('input', { bubbles: true }));
  await o.frame();
  await o.open();
  assert.equal(text(o, '.slide-row-val'), '14px');
  const reset = o.shadow().querySelector('.sli [data-act="reset-slide"]');
  reset.focus();
  o.act('.sli [data-act="reset-slide"]');
  assert.equal(text(o, '.slide-row-val'), '8px');
  assert.equal(o.shadow().activeElement, o.shadow().querySelector('.sli [data-act="reset-slide"]'), 'the keyboard is still on it');

  const { setItem } = o.window.Storage.prototype;
  o.window.Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.doesNotMatch(text(o, '.batch .list'), /saved/);
  o.act('.sli [data-act="reset-slide"]');
  assert.match(text(o, '.batch .list'), /saved/);
  o.window.Storage.prototype.setItem = setItem;
  o.act('.sli [data-act="reset-slide"]');
  assert.doesNotMatch(text(o, '.batch .list'), /saved/);
});

test('an app that replaces the document as it starts still gets an island', needsDom, async (t) => {
  let once = true;
  const o = await mountOverlay({ before: (w) => {
    const raf = w.requestAnimationFrame;
    w.requestAnimationFrame = (f) => raf.call(w, (now) => {
      if (once) { once = false; w.document.querySelector('[data-tailr]').remove(); }
      f(now);
    });
  } });
  t.after(() => o.destroy());
  await delay(80);
  assert.ok(o.document.querySelector('[data-tailr]'), 'it is put back');
  assert.match(text(o, '.batch .row'), /to mark/, 'and drawn');

  const html = o.document.documentElement.cloneNode(true);
  html.querySelector('[data-tailr]').remove();
  o.document.documentElement.remove();
  await delay(40);
  o.document.appendChild(html);
  await delay(80);
  assert.equal(o.document.querySelectorAll('[data-tailr]').length, 1, 'and when it is <html> that is replaced');
  o.remove('#cta');
  assert.equal(o.payload().marks.length, 1);
});

test('Delete on a reopened edit that was typed in puts the markup back', needsDom, async (t) => {
  const was = 'Pay <b>within</b> thirty days';
  const o = await mountOverlay({ html: `<!doctype html><body><p id="p">${was}</p></body>` });
  t.after(() => o.destroy());
  const p = o.at('#p'), bold = o.at('b');
  o.mouse('dblclick', '#p', { clientX: 10 });
  bold.firstChild.data = 'in';
  o.key('keydown', 'Enter', {}, p);
  assert.equal(o.payload().marks[0].after, 'Pay in thirty days');
  o.mouse('dblclick', '#p', { clientX: 60 });
  bold.firstChild.data = 'inside';
  o.shadow().querySelector('.text-bar [data-act="delete"]')
    .dispatchEvent(new o.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(p.innerHTML, was);
  assert.equal(o.at('b'), bold);
  assert.equal(o.state.marks.length, 0);
});

test('the arrows step over Tailr’s own element', needsDom, async (t) => {
  const o = await mountOverlay();
  t.after(() => o.destroy());
  o.latch();
  await o.hover('body', { altKey: false });
  assert.equal(o.document.body.nextElementSibling.hasAttribute('data-tailr'), true);
  o.key('keydown', 'ArrowRight');
  assert.equal(o.state.hover, o.document.body, 'nothing after it is the page’s');
  const last = o.document.documentElement.appendChild(o.document.createElement('aside'));
  o.key('keydown', 'ArrowRight');
  assert.equal(o.state.hover, last);
  o.key('keydown', 'ArrowLeft');
  assert.equal(o.state.hover, o.document.body);
});
