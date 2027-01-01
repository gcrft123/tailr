/* A real browser for the parts of the overlay jsdom has no answer for: where
 * things land, what is under the pointer, what the page's own CSS, dialogs and
 * security policy do to it.
 *
 * Headless Chrome, driven over the DevTools protocol through a pair of pipes.
 * Pipes rather than a socket because Node has no WebSocket client before 22,
 * and the suite runs on 18. Input goes through Input.dispatch*, so a click here
 * is a click: hit-tested by the browser, trusted, with every event it implies.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drive } from './page.js';

const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find((p) => p && existsSync(p));

if (!CHROME && process.env.CI) {
  throw new Error(
    'Chrome is missing in CI, so the browser tests would have skipped silently. ' +
    'Install it, or set CHROME to where it is.'
  );
}
export const needsBrowser = CHROME ? {} : { skip: 'Chrome is not installed (set CHROME to its path)' };

export const ALT = 1, CTRL = 2, META = 4, SHIFT = 8;

const KEYS = {
  Alt: ['AltLeft', 18], Shift: ['ShiftLeft', 16], Control: ['ControlLeft', 17],
  Enter: ['Enter', 13, '\r'], Escape: ['Escape', 27], Tab: ['Tab', 9], ' ': ['Space', 32, ' '],
  ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40],
  ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39]
};

export async function launch({ width = 1000, height = 700 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'tailr-chrome-'));
  const args = [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--mute-audio',
    '--force-color-profile=srgb', '--hide-scrollbars', `--window-size=${width},${height}`
  ];
  // CI runners do not all allow the user namespaces Chrome's sandbox needs.
  if (process.env.CI) args.push('--no-sandbox');
  const child = spawn(CHROME, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const gone = new Promise((r) => child.once('exit', r));
  // A test that dies must not leave a browser behind it.
  const reap = () => { try { child.kill('SIGKILL'); } catch {} };
  process.once('exit', reap);

  const [, , , to, from] = child.stdio;
  let id = 0, rest = '';
  const pending = new Map();
  const heard = new Set();
  from.setEncoding('utf8');
  from.on('data', (chunk) => {
    const parts = (rest + chunk).split('\0');
    rest = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject, method } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result);
      } else for (const fn of heard) fn(msg);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject, method });
    to.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  child.once('exit', () => {
    for (const p of pending.values()) p.reject(new Error(`Chrome exited during ${p.method}`));
    pending.clear();
  });
  to.on('error', () => {});

  return {
    /** A page with storage of its own, so no test sees another's marks. */
    async page() {
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, width, height });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const cdp = (method, params) => send(method, params, sessionId);
      const errors = [];
      heard.add((msg) => {
        if (msg.sessionId !== sessionId) return;
        if (msg.method === 'Runtime.exceptionThrown') {
          const d = msg.params.exceptionDetails;
          errors.push(d.exception?.description || d.text);
        }
      });
      await cdp('Page.enable');
      await cdp('Runtime.enable');
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      return makePage(cdp, errors, () => send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}));
    },
    async close() {
      send('Browser.close').catch(() => {});
      const slow = setTimeout(reap, 3000);
      await gone;
      clearTimeout(slow);
      process.removeListener('exit', reap);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };
}

function makePage(cdp, errors, dispose) {
  let mods = 0, at = { x: 0, y: 0 }, buttons = 0, held = 'none';

  /** Run a function in the page and bring back what it returns. */
  async function run(fn, ...args) {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  const mouse = (type, extra = {}) => cdp('Input.dispatchMouseEvent',
    { type, x: at.x, y: at.y, modifiers: mods, buttons, ...extra });

  return drive({
    cdp, run, errors,
    close: dispose,
    navigate: (url) => cdp('Page.navigate', { url }),
    refresh: () => cdp('Page.reload'),

    async move(x, y) { at = { x, y }; await mouse('mouseMoved', { button: held }); },
    async down(button = 'left', count = 1) {
      buttons = { left: 1, right: 2, middle: 4 }[button]; held = button;
      await mouse('mousePressed', { button, clickCount: count });
    },
    async up(button = 'left', count = 1) { buttons = 0; held = 'none'; await mouse('mouseReleased', { button, clickCount: count }); },

    async keyDown(key) {
      if (key === 'Alt') mods |= ALT;
      if (key === 'Shift') mods |= SHIFT;
      if (key === 'Control') mods |= CTRL;
      const [code, vk, text] = KEYS[key] || ['Key' + key.toUpperCase(), key.toUpperCase().charCodeAt(0), key];
      await cdp('Input.dispatchKeyEvent', {
        type: text && !(mods & (ALT | CTRL)) ? 'keyDown' : 'rawKeyDown',
        key, code, windowsVirtualKeyCode: vk, modifiers: mods,
        text: text && !(mods & (ALT | CTRL)) ? text : undefined
      });
    },
    async keyUp(key) {
      if (key === 'Alt') mods &= ~ALT;
      if (key === 'Shift') mods &= ~SHIFT;
      if (key === 'Control') mods &= ~CTRL;
      const [code, vk] = KEYS[key] || ['Key' + key.toUpperCase(), key.toUpperCase().charCodeAt(0)];
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: mods });
    },
    type: (text) => cdp('Input.insertText', { text }),

    async screenshot() {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      return Buffer.from(data, 'base64');
    }
  });
}
