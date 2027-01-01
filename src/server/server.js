/* Tailr local server.
 *
 * It is two things at once:
 *   1. a transparent proxy in front of the user's dev server, injecting the
 *      overlay into HTML responses and passing everything else through
 *      untouched — including the WebSocket upgrade that hot reload rides on;
 *   2. the bridge that holds one batch at a time and lets the agent lease it,
 *      report progress, and close the run.
 *
 * The send lock the product promises is only real because this process exists:
 * it is the single place that knows whether a run is still open.
 */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliDecompressSync, gunzipSync, gzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { defaults, KEYS, SETTINGS, writeConfig } from './config.js';
import { fire as wake, rebind, stale } from './notify.js';
import { FILES as OVERLAY, overlaySource } from './overlay.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUE = join(HERE, '..', 'overlay', 'cuelume.js');
const BRIDGE = join(HERE, '..', 'bridge', 'client.js');

const API = '/__tailr/';

/* `say` is where the terminal narration goes. The CLI leaves it on stdout; the
   test suite turns it off, because a test file's stdout is also the channel
   node:test reports results on, and text written between two results can be
   misread as one of them. */
const toTerminal = (text) => process.stdout.write(text);

export function createServer({ target, onReady, onExit, spawned = false, config = defaults(), notify = null, notifyDisabled = false, say = toTerminal }) {
  /* Who to wake, as it stands. The agent's own calls move it: a thread id only
     lasts until the conversation is cleared, and nothing but the agent knows
     what replaced it. */
  let waking = notify;
  const upstream = new URL(target);
  /* A dev server on https is still a dev server, and its certificate is nearly
     always self-signed or locally-minted. Refusing one would make https targets
     unusable for exactly the people who need them, so the proxy accepts what
     the user pointed it at — it is their own machine at the other end. */
  const secure = upstream.protocol === 'https:';
  const transport = secure ? https : http;
  const upstreamPort = Number(upstream.port || (secure ? 443 : 80));

  /* ── run state ─────────────────────────────────────────── */
  /* One id per process. The overlay keys its mark numbers to it, so a new
     Tailr session starts the reference count over rather than continuing
     whatever a previous process left in the browser. */
  const sessionId = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const state = {
    batch: null,      // { id, sentAt, marks }  — waiting or in flight
    recalled: false,  // the agent holds a batch the reviewer took back
    run: null,        // { id, phase, served:[], total, error, leasedAt }
    seq: 0,
    ending: false     // the reviewer has ended the session; this process is going
  };
  const listeners = new Set();
  /* The reviewer's preferences, as this process last heard them. They are read
     from disk once at startup and replaced when the agent changes them, so a
     `tailr config` lands on the open page instead of waiting for a restart. */
  let settings = { ...defaults(), ...(config || {}) };

  function publish() {
    const payload = `data: ${JSON.stringify(publicState())}\n\n`;
    for (const res of listeners) { try { res.write(payload); } catch {} }
  }
  function publicState() {
    return {
      sessionId,
      run: state.run && {
        id: state.run.id, phase: state.run.phase, served: state.run.served,
        total: state.run.total, error: state.run.error || null,
        variants: state.run.variants,
        sliders: state.run.sliders
      },
      pending: !!(state.batch && state.run && state.run.phase === 'working' && !state.run.leasedAt),
      ending: state.ending,
      /* Whether Send reaches the agent on its own. An agent that has just been
         woken, or has just lost its context, needs to know this to know whether
         it has to arm `wait` — and it is the difference between a loop the
         reviewer has to nudge and one they don't. */
      wakesAgent: !!waking,
      config: { ...settings },
      /* Ending the session takes the review URL down with it, so the overlay has
         to be able to say where the application went — it is the last thing on
         screen, and the reviewer has no terminal to ask. */
      app: { target, spawned }
    };
  }

  /* ── the overlay, with its cues and the bridge appended ── */
  /* Order matters: the cue player defines the global the overlay plays through,
     and the bridge needs the overlay it binds to. Three plain scripts glued
     together, the middle one from files of its own (see overlay.js) — there is
     no bundler here, and none of them is a module. */
  const PARTS = [CUE, ...OVERLAY, BRIDGE];
  /* Cached, but keyed on file mtime so an edit to the overlay is picked up
     without restarting the session. Every page view asks for the bundle's
     version, so the files are looked at no more than once every STAT_MS; an
     edit is saved and then reloaded, which takes longer than that. */
  const STAT_MS = 250;
  let bundle = null, bundleStamp = '', checkedAt = 0;
  function overlayBundle() {
    const now = Date.now();
    if (bundle && now - checkedAt < STAT_MS) return bundle;
    checkedAt = now;
    let stamp = '';
    try { stamp = PARTS.map((p) => statSync(p).mtimeMs).join(':'); } catch {}
    if (bundle && stamp === bundleStamp) return bundle;
    let text;
    try {
      text = [readFileSync(CUE, 'utf8'), overlaySource(), readFileSync(BRIDGE, 'utf8')].join('\n');
    } catch (e) {
      // Caught halfway through a checkout. The last whole one will do until
      // the next look; without one there is nothing to serve.
      if (bundle) return bundle;
      throw e;
    }
    bundleStamp = stamp;
    const body = Buffer.from(text);
    const version = createHash('sha1').update(body).digest('base64url').slice(0, 20);
    bundle = {
      body, version,
      gz: gzipSync(body),
      etag: 'W/"' + version + '"',
      /* The page names the version it wants, so that address only ever holds
         one thing and the browser can keep it without asking again. */
      tag: Buffer.from(`<script src="${API}overlay.js?v=${version}" defer></script>`)
    };
    return bundle;
  }

  /* ── api ───────────────────────────────────────────────── */
  function json(res, code, body) {
    const s = JSON.stringify(body);
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(s);
  }
  function readBody(req) {
    return new Promise((resolve) => {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 4e6) req.destroy(); });
      req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
    });
  }

  /* Every page load and every hot reload asks for this. It used to be
     no-store, so the browser fetched and compiled all of it each time. The
     tag injected into a page carries the bundle's version, so a load after
     the first one makes no request for it at all; an address with no
     version, or one that is no longer current, is asked about every time and
     nearly always answered with a 304. Either way an edit lands on the next
     load, because the version is the content's own. */
  function serveOverlay(req, res, query) {
    const b = overlayBundle();
    const headers = [
      'Content-Type', 'text/javascript; charset=utf-8',
      'Cache-Control', query === `v=${b.version}` ? 'public, max-age=31536000, immutable' : 'no-cache',
      'ETag', b.etag, 'Vary', 'Accept-Encoding'
    ];
    if (header(req.rawHeaders, 'if-none-match') === b.etag) { res.writeHead(304, headers); return res.end(); }
    const gz = /\bgzip\b/.test(header(req.rawHeaders, 'accept-encoding'));
    const body = gz ? b.gz : b.body;
    if (gz) headers.push('Content-Encoding', 'gzip');
    headers.push('Content-Length', String(body.length));
    res.writeHead(200, headers);
    res.end(body);
  }

  /* Why a report from the agent cannot be taken, if it can't. Nothing is known
     of a batch before it is pulled, so while one waits a report can only be
     about the one the reviewer took back. */
  function unreportable() {
    const open = state.run && state.run.phase === 'working';
    if (state.recalled && !(open && state.run.leasedAt)) {
      return { ...publicState(), recalled: true, error: 'The reviewer took that batch back. Stop working on it.' };
    }
    return open ? null : { error: 'No open run.' };
  }

  async function api(req, res, path) {
    if (path === 'events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-store',
        connection: 'keep-alive', 'x-accel-buffering': 'no'
      });
      res.write(`data: ${JSON.stringify(publicState())}\n\n`);
      listeners.add(res);
      const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch {} }, 25000);
      req.on('close', () => { clearInterval(beat); listeners.delete(res); });
      return;
    }

    if (path === 'state') return json(res, 200, publicState());

    /* The reviewer's preferences, changed while the session is up. The agent
       side has already written them to disk; this only tells the page, so the
       new modifier or a muted cue takes effect without a reload. Values are
       re-parsed here rather than trusted: the overlay is what has to live with
       them, and a wrong one would break marking outright. */
    if (path === 'config' && req.method === 'POST') {
      const body = await readBody(req);
      const given = (body && body.config) || body || {};
      const next = {};
      for (const key of KEYS) {
        if (!(key in given)) continue;
        const parsed = SETTINGS[key].parse(given[key]);
        if (parsed.error) return json(res, 400, { error: parsed.error });
        next[key] = parsed.value;
      }
      settings = { ...settings, ...next };
      publish();
      return json(res, 200, publicState());
    }

    /* The reviewer has made their first mark, so the walkthrough has done its
       job. The page is the only thing that knows this happened, and the fact is
       about the person rather than this project, so it is written through to
       their own settings from here. It is the one preference the overlay may
       change on its own, and only ever in this direction. */
    if (path === 'tutorial-done' && req.method === 'POST') {
      settings = { ...settings, tutorial: false };
      // A home directory that cannot be written to costs a card shown again
      // next time. It is not worth failing a reviewer's first mark over.
      try { writeConfig({ tutorial: false }); } catch {}
      publish();
      return json(res, 200, publicState());
    }

    /* The reviewer ending the session from the page. Everything that was going
       to be cleaned up has been sent by now; this is the last call, and the
       process goes with it. */
    if (path === 'exit' && req.method === 'POST') {
      if (state.ending) return json(res, 200, publicState());
      state.ending = true;
      publish();
      json(res, 200, publicState());
      // Let the last frame reach every open page before the socket dies under it.
      setTimeout(() => {
        for (const l of listeners) { try { l.end(); } catch {} }
        listeners.clear();
        if (onExit) onExit();
      }, 120);
      return;
    }

    if (path === 'batch' && req.method === 'POST') {
      if (state.ending) return json(res, 409, { error: 'The session is ending.' });
      if (state.run && state.run.phase === 'working') {
        return json(res, 409, { error: 'A run is already open. Wait for it to finish.' });
      }
      const body = await readBody(req);
      const marks = Array.isArray(body.marks) ? body.marks : [];
      if (!marks.length) return json(res, 400, { error: 'Empty batch.' });
      state.seq += 1;
      const id = 'r' + state.seq;
      state.batch = { id, sentAt: body.sentAt || new Date().toISOString(), origin: body.origin, marks };
      state.run = { id, phase: 'working', served: [], total: marks.length, leasedAt: null, variants: {}, sliders: {} };
      publish();
      say(`\n  ⌁ batch ${id} — ${marks.length} mark${marks.length === 1 ? '' : 's'} waiting. Run: tailr pull\n`);
      /* On an agent that cannot be told a background `wait` exited, this is the
         only thing that gets the batch looked at without the reviewer asking.
         It is fired after the batch is recorded and the response is not held
         for it: waking the agent is best effort, the batch is not. */
      /* Never wake a conversation that has been cleared. The old thread is not
         dead — it stays on Codex's daemon and will run this batch out of sight,
         editing the reviewer's repository where they cannot see it happen. */
      const gone = stale(waking, process.cwd());
      if (gone) {
        say(
          `  ⌁ not waking ${waking.label} — that conversation was cleared, and ${gone.slice(0, 8)}…\n` +
          `    replaced it. Waking it would apply this batch where you cannot see it.\n` +
          `    Ask your agent for anything; its next Tailr command re-registers it.\n`);
      }
      const woken = gone ? null
        : wake(waking, { count: marks.length, url: `http://localhost:${server.address()?.port ?? ''}` },
          (line) => say(`  ⌁ ${line}\n`));
      /* A wake that goes to a thread nobody is on still reports success — Codex
         queues it against the dead id and says so. The only evidence that it
         landed is the agent turning up, so if it hasn't, say that rather than
         leave a terminal claiming the agent was told. */
      if (woken) {
        const waited = id;
        setTimeout(() => {
          if (state.run && state.run.id === waited && state.run.phase === 'working' && !state.run.leasedAt) {
            say(
              `  ⌁ ${waited} not picked up. If the agent's conversation was cleared it is on a new
` +
              `    thread now — ask it for anything and it will re-register itself.
`);
          }
        }, 45000).unref?.();
      }
      return json(res, 200, { id, total: marks.length });
    }

    /* The agent naming the thread it is on. Every agent-side command sends it,
       so a conversation that was cleared repairs the wake as soon as the agent
       does anything at all. */
    if (path === 'notify' && req.method === 'POST') {
      const body = await readBody(req);
      const before = waking && waking.thread;
      waking = rebind(waking, { thread: body.thread, agent: body.agent || 'codex' },
        { disabled: notifyDisabled });
      const after = waking && waking.thread;
      if (after && after !== before) {
        say(`  ⌁ waking ${waking.label} from now on\n`);
        publish();
      }
      return json(res, 200, { wakesAgent: !!waking, thread: after || null });
    }

    if (path === 'pull' && req.method === 'POST') {
      if (!state.batch || !state.run || state.run.phase !== 'working') {
        return json(res, 404, { error: 'No batch waiting.' });
      }
      state.run.leasedAt = new Date().toISOString();
      state.recalled = false;
      publish();
      return json(res, 200, state.batch);
    }

    /* The labels for a set of variations the agent has built. They are the only
       thing the reviewer has to choose between, so they arrive over the same
       stream the run does and the overlay keeps them from there. */
    if (path === 'variants' && req.method === 'POST') {
      const body = await readBody(req);
      if (unreportable()) return json(res, 409, unreportable());
      const ref = String(body.ref || '').trim();
      const labels = (Array.isArray(body.labels) ? body.labels : [])
        .map((l) => String(l).trim().replace(/\s+/g, ' ').slice(0, 32)).filter(Boolean);
      if (!ref) return json(res, 400, { error: 'Give the ref of the mark the variations belong to.' });
      if (labels.length < 2) return json(res, 400, { error: 'A set of variations needs at least two labels.' });
      state.run.variants[ref] = { labels: labels.slice(0, 4) };
      if (body.selector) state.run.variants[ref].selector = String(body.selector).slice(0, 400);
      publish();
      return json(res, 200, publicState());
    }

    /* A continuous parameter the agent wired for a mark that asked for a
       slider. Min/max are required; the overlay turns them into the control
       the reviewer scrubs after reload. */
    if (path === 'slider' && req.method === 'POST') {
      const body = await readBody(req);
      if (unreportable()) return json(res, 409, unreportable());
      const ref = String(body.ref || '').trim();
      const min = Number(body.min);
      const max = Number(body.max);
      if (!ref) return json(res, 400, { error: 'Give the ref of the mark the slider belongs to.' });
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
        return json(res, 400, { error: 'A slider needs finite min and max, with max greater than min.' });
      }
      let step = Number(body.step);
      if (!Number.isFinite(step) || step <= 0) step = (max - min) / 100;
      let value = body.value != null ? Number(body.value) : (min + max) / 2;
      if (!Number.isFinite(value)) value = min;
      if (value < min) value = min;
      if (value > max) value = max;
      const entry = {
        min, max, step, value,
        label: body.label ? String(body.label).trim().replace(/\s+/g, ' ').slice(0, 32) : '',
        unit: body.unit ? String(body.unit).trim().slice(0, 8) : ''
      };
      if (body.selector) entry.selector = String(body.selector).slice(0, 400);
      state.run.sliders[ref] = entry;
      publish();
      return json(res, 200, publicState());
    }

    if (path === 'progress' && req.method === 'POST') {
      const { ref } = await readBody(req);
      if (unreportable()) return json(res, 409, unreportable());
      // A ref that is not in the batch is a typo or a stale number from an
      // earlier run. Saying so beats quietly counting it as landed.
      if (ref && state.batch && !state.batch.marks.some((m) => m.ref === ref)) {
        return json(res, 400, { error: `No mark "${ref}" in this batch. Its refs are ${state.batch.marks.map((m) => m.ref).join(', ')}.` });
      }
      if (ref && !state.run.served.includes(ref)) state.run.served.push(ref);
      publish();
      return json(res, 200, publicState());
    }

    if ((path === 'done' || path === 'fail') && req.method === 'POST') {
      const body = await readBody(req);
      // A run that is already closed is not an open run. An agent retrying
      // `done` after a dropped connection has to be told that plainly; the
      // alternative is a 500 it cannot tell apart from a real failure.
      if (unreportable()) return json(res, 409, unreportable());
      state.run.phase = path === 'done' ? 'done' : 'failed';
      if (path === 'done' && state.batch) {
        // finishing implies everything landed unless the agent said otherwise
        for (const m of state.batch.marks) if (!state.run.served.includes(m.ref)) state.run.served.push(m.ref);
      } else if (path === 'fail' && body.error) state.run.error = String(body.error).slice(0, 300);
      state.batch = null;
      publish();
      say(`  ⌁ run ${state.run.id} ${state.run.phase}\n`);
      return json(res, 200, publicState());
    }

    if (path === 'reset' && req.method === 'POST') {
      if (state.run && state.run.phase === 'working' && state.run.leasedAt) state.recalled = true;
      const closed = state.run && state.run.id;
      state.batch = null; state.run = null; publish();
      return json(res, 200, { ...publicState(), closed });
    }

    return json(res, 404, { error: 'Unknown endpoint.' });
  }

  /* ── proxy ─────────────────────────────────────────────── */
  /* Headers cross both ways as the raw [name, value, …] lists Node read them
     into. Building and validating an object of them on each side was most of
     what an asset cost to pass through, and the list keeps every repeated
     header, and each name's case, as the other end sent it. */
  function proxy(req, res) {
    const raw = req.rawHeaders;
    const headers = [];
    for (let i = 0; i < raw.length; i += 2) {
      const name = raw[i].toLowerCase();
      if (name === 'host' || name === 'accept-encoding') continue;
      headers.push(raw[i], secure && name === 'cookie' ? ownNames(raw[i + 1]) : raw[i + 1]);
    }
    // ask for plain text so HTML can be rewritten without decompressing
    headers.push('Host', upstream.host, 'Accept-Encoding', 'identity');
    const opts = {
      protocol: upstream.protocol, hostname: upstream.hostname, port: upstreamPort,
      path: req.url, method: req.method,
      rejectUnauthorized: false,
      headers
    };
    const up = transport.request(opts, (ur) => {
      // The dev server dropping a response mid-way leaves it cut short in the
      // browser, not hung on a length that will never arrive.
      ur.on('close', () => { if (!ur.complete) res.destroy(); });
      // Read off the raw list: touching `ur.headers` builds the whole object,
      // which a response that is only passed through never needs.
      const type = header(ur.rawHeaders, 'content-type');
      const encoding = header(ur.rawHeaders, 'content-encoding').trim().toLowerCase();
      const status = ur.statusCode || 502;
      const sent = secure && isWebKit(raw) ? overHttp(ur.rawHeaders) : ur.rawHeaders;
      // Only HTML gets rewritten, and only a response that has a body. A HEAD,
      // a 204 or a 304 handed a script tag would be a body where none may be.
      const bodyless = req.method === 'HEAD' || status === 204 || status === 304 || status < 200;
      // Everything else is somebody else's bytes.
      if (!type.includes('text/html') || bodyless) {
        res.writeHead(status, sent);
        return ur.pipe(res);
      }
      /* A dev server that streams its HTML — a framework flushing the shell
         and then each part as it resolves — sends it without a length. Held
         until the last byte, the reviewer saw nothing until the slowest part
         of the page had rendered. It is passed through as it arrives instead,
         with the tag let in on the way past. A page with a length goes the
         same way, held only until the tag is in, and keeps a length. */
      if (encoding === '' || encoding === 'identity') {
        const length = header(ur.rawHeaders, 'content-length');
        return relay(ur, res, status, sent, injector(), length === '' ? -1 : Number(length));
      }
      const chunks = [];
      ur.on('data', (c) => chunks.push(c));
      ur.on('end', () => {
        const raw = Buffer.concat(chunks);
        const plain = decompress(raw, encoding);
        // An encoding this process cannot undo is passed through whole: a page
        // without the overlay beats a page decoded into nonsense.
        if (plain === null) {
          res.writeHead(status, sent);
          return res.end(raw);
        }
        const html = inject(plain);
        // The body is being replaced, so every header describing the old one
        // goes with it. A fresh content-length left beside the upstream's
        // `transfer-encoding: chunked` is a response strict clients refuse,
        // and the body no longer arrives in whatever encoding it named.
        const headers = without(sent, ['transfer-encoding', 'content-length', 'content-encoding']);
        headers.push('Content-Length', String(html.length));
        res.writeHead(status, headers);
        res.end(html);
      });
    });
    up.on('error', (err) => {
      if (res.headersSent || res.destroyed) return res.destroy();
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
      res.end(downPage(target, err));
    });
    /* The browser going away, by a reload or a closed tab, closes the request
       to the dev server. A pipe does not: each page load used to leave its hot
       reload event stream (esbuild's, webpack-hot-middleware's) open upstream
       for as long as the session ran. */
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  }

  /* The proxy asks for `identity` and most dev servers oblige. The ones that
     compress anyway — Django's GZipMiddleware, a local nginx, a framework with
     its own opinion — used to have their HTML passed through unrewritten,
     which put the reviewer on a page with no overlay and told nobody why. zlib
     is in the standard library, so undoing it costs Tailr no dependency it was
     not already carrying. Anything this Node cannot undo, including a chain of
     encodings, still passes through untouched rather than being guessed at. */
  function decompress(body, encoding) {
    try {
      if (encoding === '' || encoding === 'identity') return body;
      if (encoding === 'gzip' || encoding === 'x-gzip') return gunzipSync(body);
      if (encoding === 'br') return brotliDecompressSync(body);
      if (encoding === 'deflate') {
        // `deflate` names two things in the wild: zlib-wrapped, and raw.
        try { return inflateSync(body); } catch { return inflateRawSync(body); }
      }
    } catch { return null; }
    return null;
  }

  /* Both of these work on the bytes as they came. A page is searched far more
     often than it is changed, and decoding it to a string to look for one tag,
     then encoding it again to send, was most of what a page view cost. */
  const MARK = `${API}overlay.js`;
  const overlayTag = () => { try { return overlayBundle().tag; } catch { return Buffer.alloc(0); } };
  function inject(html) {
    if (html.includes(MARK)) return html;
    const TAG = overlayTag();
    const text = html.toString('latin1');
    let at = text.search(HEAD);
    if (at === -1) at = text.search(BODY);
    if (at === -1) return Buffer.concat([html, TAG]);
    return Buffer.concat([html.subarray(0, at), TAG, html.subarray(at)]);
  }

  /* inject(), for a page that is still arriving. Same places in the same
     order: before </head>, or before </body> once the page is past its head
     without one, or at the very end. The last few bytes are held back each
     time in case a tag is split across two chunks. */
  const HOLD = '</head>'.length - 1;
  function injector() {
    let carry = null, inBody = false;
    const TAG = overlayTag();
    const feed = {
      // Whether the page's own tag has been seen or ours put in; and which.
      done: false, added: 0,
      push(chunk) {
        if (feed.done) return chunk;
        const bytes = carry ? Buffer.concat([carry, chunk]) : chunk;
        const text = bytes.toString('latin1');
        carry = null;
        if (OURS.test(text)) { feed.done = true; return bytes; }
        let at = text.search(HEAD);
        if (at === -1) {
          if (!inBody && OPENS_BODY.test(text)) inBody = true;
          if (inBody) at = text.search(BODY);
        }
        if (at !== -1) {
          feed.done = true; feed.added = TAG.length;
          return Buffer.concat([bytes.subarray(0, at), TAG, bytes.subarray(at)]);
        }
        const keep = Math.min(bytes.length, HOLD);
        carry = Buffer.from(bytes.subarray(bytes.length - keep));
        return bytes.subarray(0, bytes.length - keep);
      },
      end() {
        if (feed.done) return carry;
        feed.done = true; feed.added = TAG.length;
        return carry ? Buffer.concat([carry, TAG]) : TAG;
      }
    };
    return feed;
  }

  /* Upstream to browser through an injector, with the backpressure a pipe
     gives and without a stream in the middle: a Transform
     costs more per chunk than the search it would be carrying.

     `length` is the page's own length, or -1 when it has none. A page with
     one is held until the injector has decided — on nearly every page that
     is the first chunk, which has </head> in it — and then goes out with a
     length that counts the tag. */
  function relay(ur, res, status, sent, feed, length) {
    const headers = without(sent, ['transfer-encoding', 'content-length']);
    let held = null;
    if (length < 0) res.writeHead(status, headers);
    else held = [];
    const release = () => {
      headers.push('Content-Length', String(length + feed.added));
      res.writeHead(status, headers);
      for (const b of held) res.write(b);
      held = null;
    };
    ur.on('data', (chunk) => {
      const out = feed.push(chunk);
      if (held) {
        if (out.length) held.push(out);
        if (!feed.done) return;
        release();
      } else if (out.length) res.write(out);
      if (res.writableNeedDrain) { ur.pause(); res.once('drain', () => ur.resume()); }
    });
    ur.on('end', () => {
      const last = feed.end();
      if (held) { if (last) held.push(last); release(); res.end(); }
      else last ? res.end(last) : res.end();
    });
  }

  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith(API)) {
      const rest = url.slice(API.length);
      const q = rest.indexOf('?');
      const path = q === -1 ? rest : rest.slice(0, q);
      if (path === 'overlay.js') {
        try { return serveOverlay(req, res, q === -1 ? '' : rest.slice(q + 1)); }
        catch { return json(res, 500, { error: 'Server error.' }); }
      }
      return api(req, res, path).catch(() => json(res, 500, { error: 'Server error.' }));
    }
    // The review URL staying up is the whole job of this process. A proxy that
    // throws synchronously must surface as one dead page, never as a dead
    // session that takes the reviewer's staged markup out of reach.
    try { proxy(req, res); }
    catch (err) {
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
      res.end(downPage(target, err));
    }
  });

  /* Hot reload rides a WebSocket upgrade; drop it and the dev server the user
     is reviewing stops updating, which would be worse than not proxying at all. */
  server.on('upgrade', (req, socket, head) => {
    const relay = () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i], name = k.toLowerCase(), v = req.rawHeaders[i + 1];
        lines.push(`${k}: ${name === 'host' ? upstream.host : secure && name === 'cookie' ? ownNames(v) : v}`);
      }
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    };
    const up = secure
      ? tls.connect({ host: upstream.hostname, port: upstreamPort,
                      servername: upstream.hostname, rejectUnauthorized: false }, relay)
      : net.connect(upstreamPort, upstream.hostname, relay);
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
  });

  server.on('listening', () => onReady && onReady(server.address().port));
  return { server, state };
}

/* The page the reviewer gets when their dev server goes away.
 *
 * They have a browser and nothing else — no terminal, no logs — and this page
 * replaces the application overlay and all. So the thing it must not do is let
 * them conclude that Tailr died: it is the only page they can see, and if it
 * only talks about the dev server, the obvious reading of a blank screen where
 * the app used to be is that the whole session went with it. It says whose
 * fault it is, that the session is still up, that their marks are safe — and
 * then it watches for the dev server itself, so coming back costs them nothing.
 */
function downPage(target, err) {
  return `<!doctype html><meta charset="utf-8"><title>Tailr — your dev server stopped answering</title>
<style>body{font:13px/1.6 ui-sans-serif,-apple-system,system-ui,sans-serif;background:#0B0B0C;color:#FFFFFF;
display:grid;place-items:center;height:100vh;margin:0}main{max-width:34rem;padding:2rem}
code{background:rgba(255, 255, 255, 0.12);padding:2px 6px;border-radius:5px;font-family:ui-monospace,Menlo,monospace}
h1{font-size:19px;margin:0 0 .6rem;letter-spacing:-0.01em}p{color:rgba(255, 255, 255, 0.56);margin:.4rem 0}
b{color:#FFFFFF;font-weight:500}
.live{margin-top:1.4rem;font-size:13px;color:rgba(255,255,255,.4);display:flex;align-items:center;gap:.5rem}
.dot{width:6px;height:6px;border-radius:50%;background:#4ADE80;animation:p 1.6s ease-in-out infinite}
@keyframes p{0%,100%{opacity:.25}50%{opacity:1}}</style>
<main><h1>Your dev server stopped answering</h1>
<p>Nothing is answering at <code>${escapeHtml(target)}</code>.</p>
<p><b>Tailr is still running.</b> This session is up, and every mark you have made is
still saved in this browser — none of it is lost, and you do not need to start Tailr again.</p>
<p>Start your dev server back up and this page returns on its own.</p>
<p class="live"><span class="dot"></span>Watching for it — <span id="s">checking…</span></p>
<p style="margin-top:1.2rem;font-size:13px;opacity:.35">${escapeHtml(err && err.code || 'connection failed')}</p></main>
<script>
/* Poll the app through the proxy. Anything but another down page means the dev
   server is back, and the reviewer should not have to know to press reload. */
let n = 0;
setInterval(async () => {
  n++;
  document.getElementById('s').textContent = 'checked ' + n + (n === 1 ? ' time' : ' times');
  try {
    const r = await fetch(location.href, { cache: 'no-store', headers: { 'x-tailr-probe': '1' } });
    if (r.status !== 502) location.reload();
  } catch {}
}, 2000);
</script>`;
}
/* Pages are searched as latin1, where each byte is one character, so an offset
   in the string is the same offset in the buffer and nothing is decoded. V8's
   regex on a one-byte string beats any search that walks the buffer from JS. */
const HEAD = /<\/head>/i, BODY = /<\/body>/i, OPENS_BODY = /<body[\s>]/i, OURS = /\/__tailr\/overlay\.js/i;
/** The first value of a header in a raw [name, value, …] list, or ''. */
function header(raw, name) {
  for (let i = 0; i < raw.length; i += 2) {
    if (raw[i].length === name.length && raw[i].toLowerCase() === name) return raw[i + 1];
  }
  return '';
}
/** A raw header list without the named headers (lowercase). */
function without(raw, names) {
  const out = [];
  for (let i = 0; i < raw.length; i += 2) {
    if (!names.includes(raw[i].toLowerCase())) out.push(raw[i], raw[i + 1]);
  }
  return out;
}

/* An https dev server writes its headers for an https page, and the reviewer's
   is on http://localhost. Chromium and Firefox count that as secure. WebKit
   does not: it drops every Secure cookie, and obeying
   upgrade-insecure-requests it asks Tailr for the page's assets, and for the
   overlay, over an https that is not there. So it, and only it, is sent them
   written for http. SameSite=None and the __Host- and __Secure- names are
   refused without Secure, so the one goes and the others are kept under a
   name the browser takes, until they are on their way back. */
const isWebKit = (raw) => /AppleWebKit\/(?!.*Chrom(e|ium)\/)/.test(header(raw, 'user-agent'));
function overHttp(raw) {
  return raw.map((v, i) => {
    const name = i % 2 ? raw[i - 1].toLowerCase() : '';
    if (name === 'set-cookie') {
      return v.replace(/;\s*(?:secure|partitioned|samesite\s*=\s*none)\s*(?=;|$)/gi, '')
        .replace(/^\s*(?=__(?:host|secure)-)/i, 'tailr');
    }
    if (name === 'content-security-policy') return v.replace(/(^|[;,])\s*upgrade-insecure-requests\s*(?=[;,]|$)/gi, '$1');
    return v;
  });
}
const ownNames = (cookie) => cookie.replace(/(^|;\s*)tailr(?=__(?:host|secure)-)/gi, '$1');
function escapeHtml(s) { return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }
