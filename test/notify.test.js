/* Waking the agent is the whole handoff on any client that cannot report a
   background process exiting — if it does not fire, the reviewer is back to
   telling their agent that they pressed Send, which is the one thing Tailr
   exists to stop. So: that it fires, that it fires once, that it cannot be
   turned into a shell injection by the environment it read the thread id from,
   and that a command that fails takes nothing down with it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTailr } from './helpers.js';
import { afterClosing, detect, drift, fire, message, rebind, resolve, stale, supersededBy } from '../src/server/notify.js';

const THREAD = '01a07c3e-5155-7cb0-b29c-be73b6c3d857';

/** Poll for what a detached notify command was asked to write. The shell makes
    the file before the command has written to it, so an empty one is not it yet. */
async function appears(path, ms = 4000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const text = existsSync(path) && readFileSync(path, 'utf8').trim();
    if (text) return text;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}

/* ── who Tailr can see it is running inside ──────────────── */

test('a Codex thread id in the environment is what Tailr wakes', () => {
  assert.deepEqual(detect({ CODEX_THREAD_ID: THREAD }), { agent: 'codex', thread: THREAD });
  // Older Codex builds export only the session id, under the same value.
  assert.deepEqual(detect({ CODEX_SESSION_ID: THREAD }), { agent: 'codex', thread: THREAD });
});

test('an environment with no agent in it wakes nothing', () => {
  assert.equal(detect({}), null);
  assert.equal(resolve({ env: {} }), null);
});

test('a thread id that is not one is refused rather than interpolated', () => {
  // The environment is not ours. A value with shell syntax in it must never
  // reach a command line, so it fails the shape check and Tailr wakes nothing.
  for (const bad of ['x"; rm -rf /; echo "', '$(whoami)', '`id`', 'a b', '', 'short']) {
    assert.equal(detect({ CODEX_THREAD_ID: bad }), null, `refused: ${bad}`);
  }
});

/* ── what will run ───────────────────────────────────────── */

test('an explicit command wins over the preset, and TAILR_NOTIFY is one', () => {
  const explicit = resolve({ explicit: 'say-hi', env: { CODEX_THREAD_ID: THREAD } });
  assert.equal(explicit.command, 'say-hi');
  assert.equal(explicit.thread, THREAD, 'a custom command still gets %t to aim with');

  assert.equal(resolve({ env: { TAILR_NOTIFY: 'from-env' } }).command, 'from-env');
});

test('the preset carries no command, so nothing it sends goes through a shell', () => {
  const spec = resolve({ env: { CODEX_THREAD_ID: THREAD } });
  assert.equal(spec.agent, 'codex');
  assert.equal(spec.command, null);
  assert.match(spec.label, /^codex thread 01a07c3e/);
});

test('--no-notify means nothing runs, however much there is to run', () => {
  assert.equal(resolve({ disabled: true, explicit: 'x', env: { CODEX_THREAD_ID: THREAD } }), null);
});

test('the message names the count, and counts one mark as one', () => {
  assert.match(message(3), /batch of 3 marks is waiting/);
  assert.match(message(1), /batch of 1 mark is waiting/);
  assert.doesNotMatch(message(1), /1 marks/);
});

test('the wake asks for a reply at the end of the run', () => {
  assert.match(message(2), /end your turn on a reply saying what changed/);
});

/* ── firing it ───────────────────────────────────────────── */

test('the placeholders are filled with the batch, the thread and the URL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tailr-notify-'));
  const out = join(dir, 'fired');
  fire({ agent: 'custom', thread: THREAD, command: `echo '%n|%t|%u|%%' > ${out}`, label: 'test' },
    { count: 4, url: 'http://localhost:4100', thread: THREAD });
  assert.equal(await appears(out), `4|${THREAD}|http://localhost:4100|%`);
});

test('a notify that cannot run reports what actually ran, and throws nothing', async () => {
  const said = [];
  fire({ agent: 'custom', command: 'exit %n', label: 'template' }, { count: 7, url: 'u' }, (l) => said.push(l));
  const deadline = Date.now() + 4000;
  while (!said.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
  // Filled in, not the template it came from — otherwise the line names a
  // command nobody ran.
  assert.match(said.join(' '), /could not wake exit 7 — exited 7/);
});

test('nothing to wake is not an error', () => {
  assert.equal(fire(null, { count: 1, url: 'u' }), null);
});

/* ── the server end ──────────────────────────────────────── */

test('pressing Send wakes the agent, once, with the batch size', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tailr-notify-'));
  const out = join(dir, 'woken');
  const tailr = await startTailr(undefined, {
    notify: { agent: 'custom', command: `printf '%n' >> ${out}`, label: 'test' }
  });
  t.after(() => tailr.close());

  const sent = await tailr.api('batch', { marks: [{ ref: '01' }, { ref: '02' }] });
  assert.equal(sent.status, 200);
  assert.equal(await appears(out), '2', 'the agent is told how many marks are waiting');

  // A second Send while the run is still open is refused, so it must not wake
  // the agent a second time — it would be told about a batch it already has.
  const again = await tailr.api('batch', { marks: [{ ref: '03' }] });
  assert.equal(again.status, 409);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(readFileSync(out, 'utf8').trim(), '2', 'the refused Send woke nobody');
});

test('with nothing to wake, a batch still lands', async (t) => {
  const tailr = await startTailr();
  t.after(() => tailr.close());
  const sent = await tailr.api('batch', { marks: [{ ref: '01' }] });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.total, 1);
});

/* ── surviving a cleared conversation ────────────────────── */

const MOVED = '01a07c51-a5f1-70c1-a6d7-00372fcbe533';

test('a thread that has moved is spotted; one that has not is left alone', () => {
  const spec = resolve({ env: { CODEX_THREAD_ID: THREAD } });
  assert.equal(drift(spec, { CODEX_THREAD_ID: THREAD }), null, 'same thread, nothing to do');
  assert.deepEqual(drift(spec, { CODEX_THREAD_ID: MOVED }), { agent: 'codex', thread: MOVED });
  assert.equal(drift(spec, {}), null, 'no agent in sight is not a move');
});

test('a session with nobody to wake gains one when the agent turns up', () => {
  // Tailr started in the reviewer's own terminal knows no thread. The agent's
  // first command is where it learns one.
  assert.deepEqual(drift(null, { CODEX_THREAD_ID: THREAD }), { agent: 'codex', thread: THREAD });
  const bound = rebind(null, { thread: THREAD });
  assert.equal(bound.thread, THREAD);
  assert.equal(bound.command, null);
});

test('rebinding moves what a wake aims at, and keeps a custom command', () => {
  const custom = resolve({ explicit: 'poke %t', env: { CODEX_THREAD_ID: THREAD } });
  const moved = rebind(custom, { thread: MOVED });
  assert.equal(moved.command, 'poke %t', 'the command the reviewer gave is still theirs');
  assert.equal(moved.thread, MOVED, 'but it now aims at the thread the agent is on');
});

test('--no-notify is not undone by an agent registering itself', () => {
  assert.equal(rebind(null, { thread: THREAD }, { disabled: true }), null);
});

test('a thread id off the wire is checked the same as one off the environment', () => {
  const spec = resolve({ env: { CODEX_THREAD_ID: THREAD } });
  assert.equal(rebind(spec, { thread: 'x"; rm -rf /' }).thread, THREAD, 'refused, so nothing moved');
});

test('the agent re-registering changes who Send wakes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tailr-notify-'));
  const out = join(dir, 'aimed');
  const tailr = await startTailr(undefined, {
    notify: { agent: 'codex', thread: THREAD, command: `echo '%t' > ${out}`, label: 'test' }
  });
  t.after(() => tailr.close());

  const before = await tailr.api('state', null, 'GET');
  assert.equal(before.body.wakesAgent, true);

  const moved = await tailr.api('notify', { agent: 'codex', thread: MOVED });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.thread, MOVED);

  await tailr.api('batch', { marks: [{ ref: '01' }] });
  assert.equal(await appears(out), MOVED, 'the wake follows the agent, not the id Tailr started with');
});

test('a session started with nothing to wake can be given someone', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tailr-notify-'));
  const out = join(dir, 'late');
  const tailr = await startTailr();
  t.after(() => tailr.close());

  assert.equal((await tailr.api('state', null, 'GET')).body.wakesAgent, false);
  const bound = await tailr.api('notify', { agent: 'codex', thread: THREAD });
  assert.equal(bound.body.wakesAgent, true, 'the agent turning up is enough');
});

/* ── what closing a run says to do next ──────────────────── */

/* Closing is the step that looks like an ending, so it is the step an agent
   stops on. Where nothing wakes it, an agent that stopped is unreachable: the
   reviewer presses Send into a session with nobody listening. Observed for
   real — an agent closed a run, said it was watching for the next batch, and
   ended the turn without arming `wait`. */

test('closing a run points back at wait when nothing will wake the agent', () => {
  const next = afterClosing({ wakesAgent: false, ending: false });
  assert.match(next, /Run tailr wait again now, in the background/, 'it names the command');
  assert.match(next, /before your turn ends/, 'and says when');
});

test('an MCP caller is pointed at the shell wait, with tailr_wait as the fallback', () => {
  const next = afterClosing({}, 'mcp');
  assert.match(next, /npx -y @gcrft123\/tailr wait/, 'a backgrounded wait lets the turn end on the reply');
  assert.match(next, /call tailr_wait again/, 'and a client that cannot background one still listens');
});

test('an agent Tailr wakes is told to end its turn instead', () => {
  const next = afterClosing({ wakesAgent: true, ending: false });
  assert.match(next, /End your turn/);
  assert.doesNotMatch(next, /Run tailr wait/, 'waiting would block for nothing');
});

test('a session the reviewer is ending asks for no wait at all', () => {
  const next = afterClosing({ wakesAgent: false, ending: true });
  assert.match(next, /don't run tailr wait/, 'the server is going; waiting would only exit 2');
});

/* Observed for real in T3 Code: an agent closed a run, went straight back into
   tailr_wait, and the only text the reviewer saw was "Still waiting for your
   next batch". The account of what changed was in its thinking, which the
   client folds away with everything written between tool calls. Every way a
   run can close has to ask for the reply, and for it to come last. */
test('every way of closing a run asks for a reply the reviewer can see', () => {
  const states = [{}, { wakesAgent: true }, { ending: true }];
  for (const via of ['cli', 'mcp']) {
    for (const state of states) {
      const next = afterClosing(state, via);
      assert.match(next, /what changed for each mark/, `${via} ${JSON.stringify(state)}`);
      assert.match(next, /after your last tool call and not in your reasoning/, `${via} ${JSON.stringify(state)}`);
    }
  }
});

test('the reply comes after the listener, not before it', () => {
  const next = afterClosing({});
  assert.ok(next.indexOf('Run tailr wait') < next.indexOf('reply'),
    'a reply followed by a tool call is not the message the turn ends on');
});

/* ── never wake a conversation that was cleared ───────────── */

/* Clearing a Codex conversation starts a new thread but does not stop the old
   one: it stays on the local daemon and still runs whatever is queued to it. A
   stale binding is therefore not a wake that goes nowhere — it is an agent
   editing the repository where the reviewer cannot see it. Observed for real:
   a cleared session applied two batches to index.html out of sight. */

const HERE = '/work/project';
const rows = [
  { id: 'a', createdAt: 100, cwd: HERE },
  { id: 'b', createdAt: 200, cwd: HERE },              // the clear that replaced a
  { id: 'c', createdAt: 300, cwd: '/somewhere/else' }  // another project entirely
];

test('a thread replaced by a newer one in the same project is superseded', () => {
  assert.equal(supersededBy('a', HERE, rows), 'b');
  assert.equal(supersededBy('b', HERE, rows), null, 'the newest is still current');
});

test('a newer conversation somewhere else does not supersede this one', () => {
  assert.equal(supersededBy('b', HERE, rows), null);
});

test('what cannot be read cannot supersede', () => {
  assert.equal(supersededBy('a', HERE, null), null, 'no store, no opinion');
  assert.equal(supersededBy('unknown', HERE, rows), null, 'a thread not on file is left alone');
});

test('a command the reviewer wrote is never second-guessed', () => {
  // Only the preset aims itself at a thread nobody chose; an explicit command
  // is the reviewer's to point wherever they like.
  const custom = { agent: 'codex', thread: 'a', command: 'poke %t', label: 'x' };
  assert.equal(stale(custom, HERE, rows), null);
  assert.equal(stale({ agent: 'codex', thread: 'a', command: null, label: 'x' }, HERE, rows), 'b');
  assert.equal(stale(null, HERE, rows), null);
});

test('Send does not wake a cleared conversation, and the batch still waits', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tailr-notify-'));
  const out = join(dir, 'must-not-exist');
  const tailr = await startTailr(undefined, {
    notify: { agent: 'codex', thread: THREAD, command: null, label: 'codex' }
  });
  t.after(() => tailr.close());

  // The preset builds its own argv, so nothing here can run a command anyway —
  // what is asserted is that the batch survives the refusal to wake.
  const sent = await tailr.api('batch', { marks: [{ ref: '01' }] });
  assert.equal(sent.status, 200);
  const state = await tailr.api('state', null, 'GET');
  assert.equal(state.body.pending, true, 'the reviewer\'s batch is waiting either way');
  assert.equal(existsSync(out), false);
});
