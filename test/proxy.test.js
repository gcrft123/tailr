/* Tailr sits in front of an application it does not own. What it must never do
   is change anything but the HTML it injects into — and it must never take the
   review URL down, whatever the dev server does. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { startTailr, startUpstream } from './helpers.js';

const html = (body) => (req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
};

test('the overlay is injected into HTML, before </head>', async (t) => {
  const up = await startUpstream(html('<!doctype html><html><head><title>App</title></head><body>hi</body></html>'));
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const page = await (await fetch(s.base + '/')).text();
  assert.match(page, /<script src="\/__tailr\/overlay\.js\?v=[\w-]+" defer><\/script><\/head>/);
  assert.match(page, /hi<\/body>/, 'the rest of the page is left alone');
});

test('a page with no head takes the tag before </body>, and one with neither still gets it', async (t) => {
  const up = await startUpstream(html('<div>bare</div><body>x</body>'));
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  assert.match(await (await fetch(s.base + '/')).text(), /overlay\.js\?v=[\w-]+" defer><\/script><\/body>/);
});

test('the overlay is never injected twice', async (t) => {
  const already = '<html><head><script src="/__tailr/overlay.js" defer></script></head><body></body></html>';
  const up = await startUpstream(html(already));
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const page = await (await fetch(s.base + '/')).text();
  assert.equal(page.match(/overlay\.js/g).length, 1);
});

test('chunked HTML is rewritten without leaving a contradictory content-length', async (t) => {
  // A dev server streams its HTML, so the upstream response is chunked. It
  // goes out streamed too, so there is no length to give it — and a stale one
  // beside the new framing is a response strict clients refuse.
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'transfer-encoding': 'chunked' });
    res.write('<html><he');
    res.end('ad></he' + 'ad><body>streamed</body></html>');
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const res = await fetch(s.base + '/');
  const body = await res.text();
  // The tag lands before </head> even when </head> arrives split in two.
  assert.match(body, /<head><script src="\/__tailr\/overlay\.js\?v=[\w-]+" defer><\/script><\/head><body>streamed/);
  assert.equal(res.headers.get('content-length'), null, 'no length left over from the old body');
});

test('a page the dev server streams reaches the browser as it streams', async (t) => {
  // A framework that flushes its shell and then the rest as it renders must
  // not be held until the slowest part of the page is done. The shell is
  // asked for back while the upstream is still holding the rest of the page.
  let finish;
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<!doctype html><html><head><title>t</title></head><body><h1>Shell</h1>');
    finish = () => res.end('<p>late</p></body></html>');
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const res = await fetch(s.base + '/');
  const reader = res.body.getReader();
  let early = '';
  while (!early.includes('Shell')) {
    const { value } = await reader.read();
    early += Buffer.from(value).toString();
  }
  assert.match(early, /overlay\.js\?v=[\w-]+" defer><\/script><\/head><body><h1>Shell/,
    'the shell, with the overlay in it, before the page has finished');
  finish();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += Buffer.from(value).toString();
  }
  assert.match(early + rest, /<p>late<\/p><\/body><\/html>$/);
  assert.equal((early + rest).match(/overlay\.js/g).length, 1);
});

test('a page with a length is rewritten with a length that counts the tag', async (t) => {
  const pages = {
    '/split': ['<html><he', 'ad><title>t</title></he', 'ad><body>split</body></html>'],
    '/bare': ['<div>no head ', 'and no body</div>'],
    '/ours': ['<html><head><script src="/__tailr/overlay.js" defer></script></head><body>x</body></html>'],
    '/wide': ['<html><head><title>caf\u00e9 \u2014 \ud83c\udf70</title></head><body>\u00fcber</body></html>']
  };
  const up = await startUpstream((req, res) => {
    const parts = pages[req.url].map((p) => Buffer.from(p));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8',
      'content-length': parts.reduce((n, p) => n + p.length, 0) });
    let i = 0;
    const next = () => { if (i < parts.length - 1) { res.write(parts[i++]); setTimeout(next, 5); } else res.end(parts[i]); };
    next();
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  for (const path of Object.keys(pages)) {
    const res = await fetch(s.base + path);
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(Number(res.headers.get('content-length')), body.length, `${path} says how long it is`);
    assert.equal(body.toString().match(/overlay\.js/g).length, 1, `${path} has the overlay once`);
  }
  const wide = await (await fetch(s.base + '/wide')).text();
  assert.match(wide, /caf\u00e9 \u2014 \ud83c\udf70<\/title><script src="\/__tailr\/overlay\.js\?v=[\w-]+" defer><\/script><\/head><body>\u00fcber/,
    'text outside ASCII comes through as it was sent');
});

test('a streamed page the dev server drops is cut short, not left hanging', async (t) => {
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<!doctype html><html><head></head><body><h1>Shell</h1>');
    setTimeout(() => res.socket.destroy(), 50);
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const res = await fetch(s.base + '/');
  const outcome = await Promise.race([
    res.text().then(() => 'ended', () => 'ended'),
    new Promise((r) => setTimeout(() => r('hung'), 2000))
  ]);
  assert.equal(outcome, 'ended');
});

test('a browser that leaves mid-stream stops the read from the dev server', async (t) => {
  let closed;
  const gone = new Promise((r) => { closed = r; });
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write('<!doctype html><html><head></head><body>');
    const beat = setInterval(() => res.write('<p>more</p>'), 10);
    res.on('close', () => { clearInterval(beat); closed(); });
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const ctrl = new AbortController();
  const res = await fetch(s.base + '/', { signal: ctrl.signal });
  await res.body.getReader().read();
  ctrl.abort();
  const outcome = await Promise.race([gone.then(() => 'closed'), new Promise((r) => setTimeout(() => r('open'), 2000))]);
  assert.equal(outcome, 'closed');
});

test('an asset or compressed page the dev server drops is cut short, not left hanging', async (t) => {
  // Both promise a length and then stop. The browser waits on the rest of
  // it for as long as the connection stays open, so the proxy must not.
  for (const [type, encoding, start] of [
    ['text/javascript', null, 'export const a = 1;'],
    ['text/html', 'gzip', null]
  ]) {
    const { gzipSync } = await import('node:zlib');
    const up = await startUpstream((req, res) => {
      const headers = { 'content-type': type, 'content-length': '100000' };
      if (encoding) headers['content-encoding'] = encoding;
      res.writeHead(200, headers);
      res.write(start ?? gzipSync('<html><head></head><body>').subarray(0, 12));
      setTimeout(() => res.socket.destroy(), 50);
    });
    const s = await startTailr(up.url);

    const outcome = await Promise.race([
      fetch(s.base + '/x').then((res) => res.arrayBuffer()).then(() => 'ended', () => 'ended'),
      new Promise((r) => setTimeout(() => r('hung'), 2000))
    ]);
    assert.equal(outcome, 'ended', `${type}${encoding ? ' in ' + encoding : ''} was left hanging`);

    await s.close();
    await up.close();
  }
});

test('a browser that leaves an event stream closes it at the dev server', async (t) => {
  // esbuild and webpack-hot-middleware push reloads over an event stream
  // that each page load opens. Every reload leaves the last one behind.
  let open = 0, opened = 0;
  const up = await startUpstream((req, res) => {
    open++; opened++;
    res.on('close', () => { open--; });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: hello\n\n');
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  for (let i = 0; i < 3; i++) {
    const ctrl = new AbortController();
    const res = await fetch(s.base + '/esbuild', { signal: ctrl.signal });
    await res.body.getReader().read();
    ctrl.abort();
  }
  const deadline = Date.now() + 2000;
  while (open && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  assert.equal(opened, 3);
  assert.equal(open, 0, `${open} of 3 streams left open at the dev server`);
});

test('a response with no body is not handed a script tag', async (t) => {
  const up = await startUpstream((req, res) => {
    if (req.headers['if-none-match']) { res.writeHead(304, { 'content-type': 'text/html' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head></head><body>hi</body></html>');
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const head = await fetch(s.base + '/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  const notModified = await fetch(s.base + '/', { headers: { 'if-none-match': '"x"' } });
  assert.equal(notModified.status, 304);
  assert.equal(await notModified.text(), '');
});

test('the overlay bundle is revalidated rather than fetched again', async (t) => {
  const up = await startUpstream((req, res) => { res.end('ok'); });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const first = await fetch(s.base + '/__tailr/overlay.js');
  const tag = first.headers.get('etag');
  assert.ok(tag, 'it names its own version');
  assert.equal(first.headers.get('cache-control'), 'no-cache', 'and is always asked about, never assumed');
  await first.arrayBuffer();
  const again = await fetch(s.base + '/__tailr/overlay.js', { headers: { 'if-none-match': tag } });
  assert.equal(again.status, 304, 'unchanged, so nothing is sent');
});

test('the overlay a page asks for is pinned to its version and kept', async (t) => {
  const up = await startUpstream(html('<html><head></head><body>hi</body></html>'));
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const page = await (await fetch(s.base + '/')).text();
  const src = page.match(/src="(\/__tailr\/overlay\.js\?v=[\w-]+)"/)[1];
  const pinned = await fetch(s.base + src);
  assert.equal(pinned.status, 200);
  assert.match(pinned.headers.get('cache-control'), /immutable/, 'that address only ever holds one bundle');
  assert.equal(await pinned.text(), await (await fetch(s.base + '/__tailr/overlay.js')).text());

  const stale = await fetch(s.base + '/__tailr/overlay.js?v=old');
  assert.equal(stale.headers.get('cache-control'), 'no-cache', 'a version that is not current is not kept');
  await stale.arrayBuffer();
});

test('a dev server that compresses anyway still gets the overlay', async (t) => {
  /* Tailr asks for `identity`; plenty of dev servers compress regardless.
     That used to mean a page with no overlay and nothing anywhere saying so,
     which is the worst of the three outcomes available. */
  const { gzipSync, deflateSync, brotliCompressSync } = await import('node:zlib');
  const original = '<html><head></head><body>zipped</body></html>';
  for (const [encoding, compress] of [
    ['gzip', gzipSync], ['deflate', deflateSync], ['br', brotliCompressSync]
  ]) {
    const up = await startUpstream((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': encoding });
      res.end(compress(original));
    });
    const s = await startTailr(up.url);

    const res = await fetch(s.base + '/');
    const page = await res.text();
    assert.match(page, /overlay\.js\?v=[\w-]+" defer><\/script><\/head>/, `${encoding} was not injected into`);
    assert.match(page, /zipped<\/body>/, `${encoding} lost the page around the tag`);
    assert.equal(res.headers.get('content-encoding'), null,
      `${encoding} is no longer what the body is in, so it must not still be claimed`);
    assert.equal(Number(res.headers.get('content-length')), Buffer.byteLength(page));

    await s.close();
    await up.close();
  }
});

test('an encoding this Node cannot undo is passed through rather than corrupted', async (t) => {
  // Decoding a body Tailr cannot actually read, and injecting into the result,
  // would hand the reviewer a broken page. Intact and bare is the better half.
  const original = Buffer.from('\u0000\u0001 not really encoded this way \u0002', 'utf8');
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'exotic-v9' });
    res.end(original);
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const res = await fetch(s.base + '/');
  assert.equal(res.headers.get('content-encoding'), 'exotic-v9', 'still described as it arrived');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), original, 'byte for byte');
});

test('everything that is not HTML passes through untouched', async (t) => {
  const payload = JSON.stringify({ invoices: [1, 2, 3] });
  const up = await startUpstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'x-from-upstream': 'yes' });
    res.end(payload);
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  const res = await fetch(s.base + '/api/invoices');
  assert.equal(await res.text(), payload);
  assert.equal(res.headers.get('x-from-upstream'), 'yes', 'upstream headers survive the hop');
});

test('the request method, path and body reach the dev server intact', async (t) => {
  let seen = null;
  const up = await startUpstream((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seen = { method: req.method, url: req.url, body: raw };
      res.writeHead(204); res.end();
    });
  });
  const s = await startTailr(up.url);
  t.after(async () => { await s.close(); await up.close(); });

  await fetch(s.base + '/orders?page=2', { method: 'POST', body: 'q=1' });
  assert.deepEqual(seen, { method: 'POST', url: '/orders?page=2', body: 'q=1' });
});

test('a dev server that is down becomes one dead page, not a dead session', async (t) => {
  const s = await startTailr('http://127.0.0.1:1');
  t.after(() => s.close());

  const res = await fetch(s.base + '/');
  assert.equal(res.status, 502);
  const page = await res.text();
  assert.match(page, /Your dev server stopped answering/);
  /* The reviewer has no terminal. If this page only talked about the dev
     server, a blank screen where the app was reads as Tailr having died too —
     and they would go and restart a session that never stopped. */
  assert.match(page, /Tailr is still running/);
  assert.match(page, /still saved in this browser/);
  assert.match(page, /do not need to start Tailr again/);
  // And it comes back by itself, so getting back costs no knowledge.
  assert.match(page, /location\.reload\(\)/);

  const after = await s.api('state', null, 'GET');
  assert.equal(after.status, 200, 'the bridge is still answering');
});

test('an https target is proxied rather than crashing the process', async (t) => {
  // http.request throws synchronously on an https protocol, and that throw used
  // to leave the request handler and kill the session on the first page view.
  const s = await startTailr('https://127.0.0.1:1');
  t.after(() => s.close());

  const res = await fetch(s.base + '/');
  assert.equal(res.status, 502, 'nothing is listening, so the down page answers');

  const after = await s.api('state', null, 'GET');
  assert.equal(after.status, 200, 'and the session survived it');
});

test('the served overlay bundle carries the bridge with it', async (t) => {
  const s = await startTailr();
  t.after(() => s.close());

  const bundle = await (await fetch(s.base + '/__tailr/overlay.js')).text();
  assert.match(bundle, /window\.__tailr/, 'the overlay');
  assert.match(bundle, /__tailr\/batch|API \+ 'batch'/, 'and the transport appended to it');
});

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
test('WebKit is sent an https dev server’s headers written for http, and no other browser is', async (t) => {
  const sent = {
    'content-security-policy': "default-src 'self'; upgrade-insecure-requests; img-src *",
    'set-cookie': ['a=Secure; Path=/; Secure; HttpOnly', 'b=2; SameSite=None; Secure; Partitioned; Max-Age=9', '__Host-c=3; Path=/; Secure; SameSite=Lax']
  };
  const cookies = [];
  const handler = (req, res) => {
    cookies.push(req.headers.cookie);
    const page = Buffer.from('<html><head></head><body>hi</body></html>');
    res.writeHead(200, { 'content-type': req.url === '/a.css' ? 'text/css' : 'text/html', ...sent,
      ...(req.url === '/gzip' && { 'content-encoding': 'gzip' }) });
    res.end(req.url === '/gzip' ? gzipSync(page) : page);
  };
  const [tls, plain] = [await startUpstream(handler, { secure: true }), await startUpstream(handler)];
  const [s, h] = [await startTailr(tls.url), await startTailr(plain.url)];
  t.after(async () => { for (const x of [s, h, tls, plain]) await x.close(); });

  const ask = (base, path, agent) => new Promise((resolve, reject) => {
    http.get(base + path, { headers: { 'user-agent': agent, cookie: 'a=1; tailr__Host-c=3' } }, (res) => {
      res.resume().on('end', () => resolve([res.headers['content-security-policy'], res.headers['set-cookie']]));
    }).on('error', reject);
  });
  for (const path of ['/', '/gzip', '/a.css']) {
    assert.deepEqual(await ask(s.base, path, SAFARI), ["default-src 'self';; img-src *",
      ['a=Secure; Path=/; HttpOnly', 'b=2; Max-Age=9', 'tailr__Host-c=3; Path=/; SameSite=Lax']], path);
    assert.equal(cookies.pop(), 'a=1; __Host-c=3', 'the app gets its cookie back under its own name');
    for (const [base, agent] of [[s.base, CHROME], [h.base, SAFARI]]) {
      assert.deepEqual(await ask(base, path, agent), Object.values(sent), `${path} as it was sent`);
    }
  }
});
