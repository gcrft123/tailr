/* Scaffolding shared by the suite: a Tailr server on an ephemeral port, and a
   JSON caller for its bridge API. Nothing here talks to a real dev server —
   the default target is a port deliberately left dead, so the proxy's failure
   path is what answers unless a test says otherwise. */
import { createServer } from '../src/server/server.js';

const DEAD = 'http://127.0.0.1:1';

export async function startTailr(target = DEAD, { spawned = false, config, notify = null, port: wanted = 0 } = {}) {
  // The real CLI shuts the process down here. A test needs to see that it was
  // asked to, and to still have a server to make assertions against.
  const exits = [];
  const { server, state } = createServer({
    target, spawned, config, notify, onReady() {}, onExit() { exits.push(Date.now()); },
    // Silent, not cosmetic. node:test reads results off this file's stdout,
    // and Node 18's runner takes bytes 2-5 of text that follows a result in
    // the same read as a message length. "  ⌁ …" puts 0xE2 at byte 2, the
    // length goes negative, and the whole file fails with "Unable to
    // deserialize cloned data". Whether it lands that way depends on how the
    // pipe happened to split, which is why it only failed sometimes.
    say() { return true; }
  });
  await new Promise((resolve) => server.listen(wanted, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  return {
    port, base, state, server, exits,

    /** Wait for the deferred onExit the server fires after its last frame. */
    async exited(ms = 1000) {
      const deadline = Date.now() + ms;
      while (!exits.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
      return exits.length > 0;
    },

    /** Call the bridge and return status + parsed body. */
    async api(path, body, method = 'POST') {
      const res = await fetch(`${base}/__tailr/${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: res.status, body: json, text };
    },

    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

/* Self-signed, for localhost, and made for these tests: it guards nothing. */
const LOCAL = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgAp98RFe+s3yCF0MG
YlC0BUfhjLCZ0/gGoYayJOycZWWhRANCAATYXEnLJnASl2+oQ/P6dXBgOWGLmlzy
wLFcfAni7nTt0WQqHvaun+NM/Zgj0FrrLMpwXD0YmOvWNw3SX8GMlP81
-----END PRIVATE KEY-----
-----BEGIN CERTIFICATE-----
MIIBfzCCASWgAwIBAgIUees72MOvTots62vXdHowFXFBWyQwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI3MDEwMTAwMTc0MFoYDzIxMjYxMjA4
MDAxNzQwWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAATYXEnLJnASl2+oQ/P6dXBgOWGLmlzywLFcfAni7nTt0WQqHvaun+NM
/Zgj0FrrLMpwXD0YmOvWNw3SX8GMlP81o1MwUTAdBgNVHQ4EFgQUvleVJrrxSvSH
2e0Lzx2ZSxCA9P8wHwYDVR0jBBgwFoAUvleVJrrxSvSH2e0Lzx2ZSxCA9P8wDwYD
VR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiAPl8ezvzG51sTfOV+sXQcL
sfNgfAztRPjuwCv+L7LN/AIhANt2dyZOxsF4/ee4aHCaXepRgGDozrxfciWvl7zM
DCMK
-----END CERTIFICATE-----`;

/** A stand-in dev server, so the proxy has something real to sit in front of. */
export async function startUpstream(handler, { secure = false } = {}) {
  const { createServer: serve } = await import(secure ? 'node:https' : 'node:http');
  const server = serve(secure ? { key: LOCAL, cert: LOCAL } : {}, handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `${secure ? 'https' : 'http'}://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

export const oneMark = (ref = '01') => ({
  marks: [{ ref, type: 'comment', route: '/', comment: 'make it blue' }]
});

/* `init` narrates what it did on stdout, which is the point of it at a
   terminal and noise under a test reporter. It is fully synchronous, so
   nothing else can write while it is muted. */
export function silently(fn) {
  const write = process.stdout.write;
  const err = process.stderr.write;
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try { return fn(); } finally { process.stdout.write = write; process.stderr.write = err; }
}

/** The same, but keeping what was written — for the times the output is the
 *  thing under test rather than noise to be got out of the way. */
export function captured(fn) {
  const write = process.stdout.write;
  const err = process.stderr.write;
  let out = '';
  process.stdout.write = (chunk) => { out += chunk; return true; };
  process.stderr.write = () => true;
  try { return { result: fn(), out }; }
  finally { process.stdout.write = write; process.stderr.write = err; }
}
