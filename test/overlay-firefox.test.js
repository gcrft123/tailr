/* The overlay's browser tests again, in Firefox. See playwright.js. */
process.env.ENGINE = 'firefox';
await import('./overlay-browser.test.js');
