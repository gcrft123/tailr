/* WebKit and Firefox, for the overlay tests. Playwright drives both; chrome.js
 * drives the Chrome that is already installed, and runs on Node 18, which
 * Playwright does not.
 *
 *   npx playwright-core install firefox webkit
 *
 * ENGINE is which. A machine that cannot start it skips its tests and says why,
 * unless BROWSERS=required, which is how CI runs them.
 */
import { drive } from './page.js';

const ENGINE = process.env.ENGINE;
let browser, why;
try {
  // It ends the process on an older one, rather than throwing.
  if (parseInt(process.versions.node) < 20) throw new Error('Playwright needs Node 20');
  const { default: playwright } = await import('playwright-core');
  // WEBKIT or FIREFOX is a path to use in place of the one Playwright installed.
  browser = await playwright[ENGINE].launch({ executablePath: process.env[ENGINE.toUpperCase()] });
} catch (e) {
  if (process.env.BROWSERS === 'required') throw e;
  why = `${ENGINE} did not start: ${e.message.split('\n')[0]}`;
}
export const needsBrowser = browser ? {} : { skip: why };

export async function launch({ width = 1000, height = 700 } = {}) {
  return {
    /** A page with storage of its own, so no test sees another's marks. */
    async page() {
      const context = await browser.newContext({ viewport: { width, height } });
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (e) => errors.push(e.stack || e.message));
      return drive({
        errors,
        run: (fn, ...args) => tab.evaluate(`(${fn})(...${JSON.stringify(args)})`),
        close: () => context.close(),
        navigate: (url) => tab.goto(url),
        refresh: () => tab.reload(),
        move: (x, y) => tab.mouse.move(x, y),
        down: (button = 'left', clickCount = 1) => tab.mouse.down({ button, clickCount }),
        up: (button = 'left', clickCount = 1) => tab.mouse.up({ button, clickCount }),
        keyDown: (key) => tab.keyboard.down(key),
        keyUp: (key) => tab.keyboard.up(key),
        type: (text) => tab.keyboard.insertText(text),
        screenshot: () => tab.screenshot()
      });
    },
    close: () => browser.close()
  };
}
