/* The overlay, put back together.
 *
 * The files in src/overlay are pieces of one function, not modules: every name
 * at the top of one is visible in all of them, as if they were one file. They
 * are joined here, when a page asks, so there is no build step and an edit is on
 * the page at the next reload.
 *
 * What a file runs as it loads happens in this order. Functions can be called
 * from anywhere, whichever file they are in. A variable is only assigned in the
 * file that declares it. test/overlay-files.test.js holds the files to that.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'overlay');

export const FILES = [
  'styles', 'state', 'marks', 'address', 'host', 'modals', 'quote', 'variants', 'slider',
  'follow', 'hover', 'composer', 'text-edit', 'island', 'panel', 'session', 'gestures',
  'tailr'
].map((name) => join(DIR, name + '.js'));

const OPEN = "(function () {\n'use strict';\nif (window.__tailr) return;\n\n";
const CLOSE = '})();\n';

export const overlaySource = () => OPEN + FILES.map((f) => readFileSync(f, 'utf8')).join('\n') + CLOSE;
