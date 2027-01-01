/* What the browser tests do to a page, on top of the few things a driver has to
   know how to do in its own browser. See chrome.js and playwright.js. */
export function drive(driver) {
  const { run } = driver;

  /** Wait for something to become true in the page, rather than for a while. */
  async function until(what, fn, ...args) {
    const deadline = Date.now() + 5000;
    for (;;) {
      let v;
      // A page that is navigating has no context to ask in yet.
      try { v = await run(fn, ...args); } catch (e) { if (Date.now() > deadline) throw e; }
      if (v) return v;
      if (Date.now() > deadline) throw new Error(`waited 5s for ${what}`);
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  const page = {
    ...driver, until,

    async goto(url) {
      await driver.navigate(url);
      await until('the page to load', (u) => document.readyState === 'complete' && location.href.startsWith(u), url);
    },
    /** Load a page and wait for the overlay on it to have drawn itself. */
    async review(url) {
      await page.goto(url);
      await page.ready();
    },
    async reload() {
      await run(() => { window.__stale = true; });
      await driver.refresh();
      await until('the reload', () => !window.__stale && document.readyState === 'complete');
      await page.ready();
    },
    ready: () => until('the overlay to draw', () => {
      const h = document.querySelector('[data-tailr]');
      return h && window.__tailr.state.sessionId && h.shadowRoot.querySelector('.row')?.childElementCount;
    }),

    /** Two frames: one for the overlay's loop to run, one to see what it did. */
    frame: () => run(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))),

    /** Where something is on screen. `tailr` looks inside the overlay. */
    box: (sel, tailr = false) => run((s, inside) => {
      const root = inside ? document.querySelector('[data-tailr]').shadowRoot : document;
      const n = root.querySelector(s);
      if (!n) return null;
      const r = n.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    }, sel, tailr),

    async click(x, y, { button = 'left', count = 1 } = {}) {
      await page.move(x, y);
      for (let i = 1; i <= count; i++) { await page.down(button, i); await page.up(button, i); }
    },
    async clickOn(sel, { tailr = false, ...opts } = {}) {
      const b = await page.box(sel, tailr);
      if (!b) throw new Error(`nothing on the page matches ${sel}`);
      await page.click(b.cx, b.cy, opts);
    },
    async drag(from, to, steps = 6) {
      await page.move(from.x, from.y);
      await page.down();
      // A hand starts slowly: the first move is still on the thing it grabbed.
      await page.move(from.x + Math.sign(to.x - from.x) * 6, from.y + Math.sign(to.y - from.y) * 6);
      for (let i = 1; i <= steps; i++) {
        await page.move(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
      }
      await page.up();
    },
    async press(key) { await page.keyDown(key); await page.keyUp(key); }
  };
  return page;
}
