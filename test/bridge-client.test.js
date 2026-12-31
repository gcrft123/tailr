/* The page's end of the bridge: what it asks the server for, and what it does
   when the server goes quiet. The overlay under it is the real one; the network
   is not, so a dropped stream can be dropped on cue. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountOverlay, needsDom, delay } from './overlay-harness.js';

const BRIDGE = readFileSync(new URL('../src/bridge/client.js', import.meta.url), 'utf8');
const APP = { target: 'http://localhost:3000', spawned: false };

async function bridged({ answer } = {}) {
  const o = await mountOverlay();
  const streams = [], calls = [], waits = [];
  o.window.EventSource = class {
    constructor(url) { this.url = url; this.open = true; streams.push(this); }
    close() { this.open = false; }
    say(state) { this.onmessage({ data: JSON.stringify({ sessionId: 's1', app: APP, run: null, ...state }) }); }
    drop() { this.onerror(); }
  };
  o.window.fetch = (url, init) => {
    calls.push([url, init.body ? JSON.parse(init.body) : null]);
    const { status = 200, body = {} } = (answer && answer(url)) || {};
    if (status === 0) return Promise.reject(new Error('Failed to fetch'));
    return Promise.resolve({ ok: status < 400, status, json: async () => body });
  };
  // Timers the bridge sets are recorded and fired by hand.
  const real = o.window.setTimeout;
  o.window.setTimeout = (fn, ms) => { waits.push({ fn, ms }); return waits.length; };
  o.window.eval(BRIDGE);
  o.window.setTimeout = real;
  return { ...o, o, streams, calls, waits,
    hold(fn) { o.window.setTimeout = (f, ms) => { waits.push({ fn: f, ms }); return waits.length; }; fn(); o.window.setTimeout = real; } };
}

test('a dropped stream is reopened, more patiently each time, and the marks wait for it', needsDom, async (t) => {
  const { o, streams, waits, hold } = await bridged();
  t.after(() => o.destroy());
  assert.equal(streams[0].url, '/__tailr/events');
  streams[0].say({});
  o.remove('#row-1');

  for (const want of [1000, 2000, 4000, 8000, 15000, 15000]) {
    const s = streams.at(-1);
    hold(() => { s.drop(); s.drop(); });
    assert.equal(s.open, false);
    assert.equal(waits.at(-1).ms, want);
    const n = streams.length;
    hold(waits.at(-1).fn);
    assert.equal(streams.length, n + 1, 'one new stream, however many times the old one failed');
  }
  streams.at(-1).onopen();
  hold(() => streams.at(-1).drop());
  assert.equal(waits.at(-1).ms, 1000, 'a stream that opened starts the count over');

  assert.equal(o.payload().marks.length, 1);
  hold(waits.at(-1).fn);
  streams.at(-1).say({ run: { id: 'r1', phase: 'working', total: 1, served: ['01'] } });
  assert.deepEqual([...o.state.agent.served], ['01'], 'what happened meanwhile arrives with the first frame');
});

test('a stream that says something unreadable is still listened to', needsDom, async (t) => {
  const { o, streams } = await bridged();
  t.after(() => o.destroy());
  streams[0].onmessage({ data: '{' });
  streams[0].say({ config: { modifier: 'meta' } });
  assert.equal(o.state.cfg.modifier, 'meta');
  assert.equal(o.state.sessionId, 's1');
});

test('a batch the server refuses comes back with its reason', needsDom, async (t) => {
  let answer = { status: 409, body: { error: 'A run is already open. Wait for it to finish.' } };
  const { o, streams, calls } = await bridged({ answer: () => answer });
  t.after(() => o.destroy());
  streams[0].say({});
  o.remove('#row-1');
  o.tailr.send();
  await delay(10);
  assert.deepEqual([calls[0][0], calls[0][1].marks.length], ['/__tailr/batch', 1]);
  assert.equal(o.state.agent.phase, 'failed');
  assert.equal(o.state.agent.error, 'A run is already open. Wait for it to finish.');
  assert.equal(o.state.locked, false);

  answer = { status: 0 };
  o.tailr.send();
  await delay(10);
  assert.equal(o.state.agent.error, 'Failed to fetch');
});

test('ending is final, whether or not the server answers', needsDom, async (t) => {
  const { o, streams, waits, hold, calls } = await bridged({ answer: () => ({ status: 0 }) });
  t.after(() => o.destroy());
  streams[0].say({});
  o.tailr.transport.exit();
  await delay(10);
  assert.equal(calls.at(-1)[0], '/__tailr/exit');
  assert.equal(o.state.ending, 'ended');
  const n = waits.length;
  hold(() => streams[0].drop());
  assert.equal(waits.length, n, 'and nothing tries to reconnect');
});

test('another tab ending the session ends this one', needsDom, async (t) => {
  const { o, streams } = await bridged();
  t.after(() => o.destroy());
  streams[0].say({});
  streams[0].say({ ending: true });
  assert.equal(o.state.ending, 'ended');
  assert.equal(streams[0].open, false);
  assert.match(o.shadow().querySelector('.teach').textContent, /still running at http:\/\/localhost:3000/);
});

test('the first mark tells the server the walkthrough is over', needsDom, async (t) => {
  const { o, streams, calls } = await bridged();
  t.after(() => o.destroy());
  streams[0].say({ config: { tutorial: true } });
  o.remove('#row-1');
  assert.deepEqual(calls.map((c) => c[0]), ['/__tailr/tutorial-done']);
});

test('Cancel closes the run on the server before the next batch goes', needsDom, async (t) => {
  const { o, streams, calls } = await bridged();
  t.after(() => o.destroy());
  streams[0].say({});
  o.remove('#row-1');
  o.tailr.send();
  streams[0].say({ run: { id: 'r1', phase: 'working', total: 1, served: [] } });
  await o.open('agent');
  o.act('[data-act="abandon"]');
  assert.equal(o.state.locked, false);
  o.tailr.send();
  await delay(10);
  assert.deepEqual(calls.map(([url]) => url), ['/__tailr/batch', '/__tailr/reset', '/__tailr/batch']);

  // The server forgetting the run is not the reviewer cancelling it.
  streams[0].say({ run: null });
  await delay(10);
  assert.equal(calls.length, 3);
});

test('a run that came and went while the stream was down is still this page’s', needsDom, async (t) => {
  const { o, streams, waits, hold } = await bridged({ answer: (url) => (/batch/.test(url) ? { body: { id: 'r2', total: 1 } } : {}) });
  t.after(() => o.destroy());
  const old = { id: 'r1', phase: 'done', total: 1, served: ['01'] };
  streams[0].say({ run: old });
  o.remove('#row-1');
  o.state.marks[0].n = 2;
  o.tailr.send();
  streams[0].say({ run: old });
  assert.equal(o.state.agent.phase, 'working', 'the last run, said again, is not this one');
  await delay(10);
  hold(() => streams[0].drop());
  hold(waits.at(-1).fn);
  streams[1].say({ run: { id: 'r2', phase: 'done', total: 1, served: ['02'] } });
  assert.equal(o.state.agent.phase, 'done');
});

test('a run that ends before the server’s answer to the batch arrives', needsDom, async (t) => {
  const { o, streams } = await bridged({ answer: (url) => (/batch/.test(url) ? { body: { id: 'r1', total: 1 } } : {}) });
  t.after(() => o.destroy());
  streams[0].say({});
  o.remove('#row-1');
  o.tailr.send();
  streams[0].say({ run: { id: 'r1', phase: 'failed', total: 1, served: [], error: 'No' } });
  await delay(10);
  assert.equal(o.state.agent.phase, 'failed');
  assert.equal(o.state.locked, false);
});

test('Send and Cancel pressed faster than the server answers', needsDom, async (t) => {
  const asked = [];
  const { o, streams } = await bridged();
  t.after(() => o.destroy());
  o.window.fetch = (url) => new Promise((done, fail) => {
    asked.push({ url: url.split('/').at(-1), fail,
      ok: (body = {}, status = 200) => { done({ ok: status < 400, status, json: async () => body }); return delay(5); } });
  });
  const urls = () => asked.map((a) => a.url);
  const cancel = async () => { await o.open('agent'); o.act('[data-act="abandon"]'); await delay(5); };
  streams[0].say({});
  o.remove('#row-1');

  // Taken back before the server has answered: the Cancel follows the batch.
  o.tailr.send(); await delay(5);
  await cancel();
  assert.deepEqual(urls(), ['batch']);
  streams[0].say({ run: { id: 'r1', phase: 'working', total: 1, served: [] } });
  assert.equal(o.state.locked, false, 'the run it opened is on its way out');
  await asked[0].ok({ id: 'r1', total: 1 });
  assert.deepEqual(urls(), ['batch', 'reset']);

  // Sent and taken back again before that lands: it never leaves.
  o.tailr.send(); await cancel();
  streams[0].say({ run: null });
  await asked[1].ok();
  assert.deepEqual(urls(), ['batch', 'reset', 'reset']);
  await asked[2].ok();
  assert.equal(o.state.locked, false);

  // The failure of one that was taken back is not the next one's.
  o.tailr.send(); await delay(5);
  await cancel();
  o.tailr.send(); await delay(5);
  asked[3].fail(new Error('Failed to fetch')); await delay(5);
  assert.equal(o.state.agent.phase, 'working');
  await asked[4].ok();
  await asked[5].ok({ id: 'r3', total: 1 });
  assert.deepEqual(urls().slice(3), ['batch', 'reset', 'batch']);
  assert.equal(o.state.watched, 'r3');

  // A Cancel the server refuses: the run is open, and the page says so.
  const open = { id: 'r3', phase: 'working', total: 1, served: [] };
  streams[0].say({ run: open });
  await cancel();
  assert.equal(o.state.locked, false);
  await asked[6].ok({}, 500);
  assert.equal(o.state.locked, true);
});

test('what the server says while Send or Cancel waits is not missed', needsDom, async (t) => {
  const asked = [];
  const { o, streams } = await bridged();
  t.after(() => o.destroy());
  o.window.fetch = (url, init) => new Promise((done, fail) => {
    asked.push({ url: url.split('/').at(-1), signal: init.signal, fail,
      ok: (body = {}, status = 200) => { done({ ok: status < 400, status, json: async () => body }); return delay(5); } });
  });
  const run = (id, over) => ({ id, phase: 'working', total: 1, served: [], ...over });
  const cancel = async () => { await o.open('agent'); o.act('[data-act="abandon"]'); await delay(5); };
  streams[0].say({});
  o.remove('#row-1');

  // Closed by another tab between the server taking it and the page hearing so.
  o.tailr.send(); await delay(5);
  streams[0].say({ run: run('r1') });
  streams[0].say({ run: null });
  await asked[0].ok({ id: 'r1', total: 1 });
  assert.equal(o.state.locked, false);
  assert.equal(o.state.agent, null);

  // Cancelled while the stream is down: the answer is enough.
  o.tailr.send(); await delay(5);
  await asked[1].ok({ id: 'r2', total: 1 });
  streams[0].say({ run: run('r2') });
  await cancel();
  await asked[2].ok({ run: null, closed: 'r2' });
  assert.equal(o.state.locked, false);
  assert.equal(o.state.agent, null);

  // Never answered: given up on, and the batch comes back.
  const real = o.window.setTimeout;
  let giveUp = () => {};
  o.window.setTimeout = (fn, ms) => (ms === 10000 ? (giveUp = fn, 0) : real.call(o.window, fn, ms));
  o.tailr.send(); await delay(5);
  o.window.setTimeout = real;
  giveUp();
  assert.equal(asked[3].signal.aborted, true);
  asked[3].fail(new Error('aborted')); await delay(5);
  assert.equal(o.state.agent.phase, 'failed');

  // The agent finishing just before the Cancel gets there.
  o.tailr.send(); await delay(5);
  await asked[4].ok({ id: 'r4', total: 1 });
  streams[0].say({ run: run('r4') });
  await cancel();
  streams[0].say({ run: run('r4', { phase: 'done', served: ['01'] }) });
  streams[0].say({ run: null });
  await asked[5].ok({ run: null, closed: 'r4' });
  assert.equal(o.state.agent.phase, 'done', 'the page asks for the reload the agent was promised');
});

test('a Send or Cancel that fails leaves the page on what the server last said', needsDom, async (t) => {
  const asked = [];
  const { o, streams } = await bridged();
  t.after(() => o.destroy());
  o.window.fetch = () => new Promise((done, fail) => {
    asked.push({ fail: () => { fail(new Error('gone')); return delay(5); } });
  });
  const run = { id: 'r1', phase: 'working', total: 1, served: [] };
  const cancel = async () => { await o.open('agent'); o.act('[data-act="abandon"]'); await delay(5); };
  streams[0].say({});
  o.remove('#row-1');

  // Taken by the server, though its answer never came.
  o.tailr.send(); await delay(5);
  streams[0].say({ run });
  await asked[0].fail();
  assert.equal(o.state.locked, true);
  assert.equal(o.state.agent.phase, 'working');

  // The run is still open while the server is there to say so.
  await cancel();
  await asked[1].fail();
  assert.equal(o.state.locked, true);

  // With the server gone, Cancel still frees the page.
  await cancel();
  streams[0].say({ run });
  streams[0].drop();
  await asked[2].fail();
  assert.equal(o.state.locked, false);
});
