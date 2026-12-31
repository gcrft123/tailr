/* The overlay's files are pieces of one function (see src/server/overlay.js), so
   nothing but this keeps them apart. Joined, a name declared twice is silently
   the last one, a name nobody declares is an error only once that line runs, and
   a variable read before the file that sets it is undefined. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { FILES, overlaySource } from '../src/server/overlay.js';

let acorn = null;
try {
  acorn = await import('acorn');
} catch {
  if (process.env.CI) throw new Error('acorn is missing in CI, so nothing would have checked the overlay’s files.');
}
const needsAcorn = acorn ? {} : { skip: 'acorn is not installed — run npm install' };

/** What the overlay takes from the browser. A name that is neither one of these
    nor declared in one of its files is a mistake, or belongs on this list. */
const BROWSER = new Set(`Array CSS CSSStyleSheet CustomEvent Date JSON Math MutationObserver NaN Node NodeFilter Number Object String WeakMap
  addEventListener arguments cancelAnimationFrame clearInterval clearTimeout document getComputedStyle
  getSelection history innerHeight innerWidth isFinite localStorage location matchMedia navigator performance
  removeEventListener requestAnimationFrame scrollX scrollY setInterval setTimeout undefined window`.split(/\s+/));

const isFn = (n) => /Function/.test(n.type);
const children = (n) => Object.values(n).flat().filter((c) => c && typeof c.type === 'string');

/** The names a pattern binds. */
function bound(p) {
  if (!p) return [];
  if (p.type === 'Identifier') return [p.name];
  if (p.type === 'Property') return bound(p.value);
  if (p.type === 'AssignmentPattern') return bound(p.left);
  if (p.type === 'RestElement') return bound(p.argument);
  return (p.properties || p.elements || []).flatMap(bound);
}
/** The names declared in a function's body, not counting the functions inside it. */
function declared(n, out = new Set()) {
  for (const c of children(n)) {
    if (c.type === 'FunctionDeclaration') out.add(c.id.name);
    if (c.type === 'VariableDeclarator') bound(c.id).forEach((x) => out.add(x));
    if (!isFn(c)) declared(c, out);
  }
  return out;
}
/** Every name `n` uses that is not its own: { name, writes, calls, line }. */
function uses(n, local = new Set(), out = []) {
  const add = (id, how) => { if (!local.has(id.name)) out.push({ name: id.name, line: id.loc.start.line, ...how }); };
  if (n.type === 'Identifier') { add(n); return out; }
  if (isFn(n)) {
    local = new Set([...local, ...n.params.flatMap(bound), ...declared(n.body)]);
    if (n.type === 'FunctionExpression' && n.id) local.add(n.id.name);
    [...n.params, n.body].forEach((c) => uses(c, local, out));
    return out;
  }
  if (n.type === 'CatchClause') local = new Set([...local, ...bound(n.param)]);
  if (n.type === 'AssignmentExpression') bound(n.left).forEach((name) => add({ name, loc: n.loc }, { writes: true }));
  if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier') add(n.argument, { writes: true });
  if (n.type === 'CallExpression' && n.callee.type === 'Identifier') add(n.callee, { calls: true });
  for (const [key, value] of Object.entries(n)) {
    if ((key === 'property' || key === 'key') && !n.computed) continue;
    if (key === 'label') continue;
    for (const c of [value].flat()) if (c && typeof c.type === 'string') uses(c, local, out);
  }
  return out;
}

/** Everything wrong with `files` ([name, source], in join order), a line each. */
function problems(files) {
  const found = [];
  const owner = new Map();       // name → file
  const at = new Map();          // variable → its place in the order things run
  const fns = new Map();         // function → what it uses
  const parsed = files.map(([file, src]) => {
    const { body } = acorn.parse(src, { ecmaVersion: 2020, locations: true });
    return [file, body];
  });
  let place = 0;
  for (const [file, body] of parsed) for (const n of body) {
    place++;
    const names = n.type === 'FunctionDeclaration' ? [n.id.name] : [...declared({ type: 'Program', body: [n] })];
    for (const name of names) {
      if (owner.has(name)) found.push(`${name} is declared in both ${owner.get(name)} and ${file}`);
      owner.set(name, file);
      if (n.type === 'FunctionDeclaration') fns.set(name, uses(n)); else at.set(name, place);
    }
  }
  place = 0;
  for (const [file, body] of parsed) for (const n of body) {
    place++;
    const used = uses(n);
    for (const u of used) {
      const where = `${file}:${u.line}`;
      if (!owner.has(u.name) && !BROWSER.has(u.name)) found.push(`${where} uses ${u.name}, which no file declares`);
      if (u.writes && owner.has(u.name) && owner.get(u.name) !== file) {
        found.push(`${where} assigns ${u.name}, which belongs to ${owner.get(u.name)}`);
      }
    }
    if (n.type === 'FunctionDeclaration') continue;
    // It runs as the file loads, and so does whatever it calls.
    const seen = new Set();
    const early = (list, line) => list.forEach((u) => {
      if (at.get(u.name) > place) found.push(`${file}:${line || u.line} needs ${u.name} from ${owner.get(u.name)} before it is set`);
      if (u.calls && fns.has(u.name) && !seen.has(u.name)) { seen.add(u.name); early(fns.get(u.name), line || u.line); }
    });
    early(used);
  }
  return [...new Set(found)];
}

test('every file in src/overlay is on the page, once', () => {
  const listed = FILES.map((f) => basename(f));
  const there = readdirSync(dirname(FILES[0])).filter((f) => f !== 'cuelume.js');   // a script of its own
  assert.deepEqual([...listed].sort(), there.sort());
  assert.equal(new Set(listed).size, listed.length);
});

test('the files fit together as one function', needsAcorn, () => {
  assert.deepEqual(problems(FILES.map((f) => [basename(f), readFileSync(f, 'utf8')])), []);
  const { body } = acorn.parse(overlaySource(), { ecmaVersion: 2020 });
  assert.equal(body.length, 1, 'and nothing of them is outside it');
});

test('what would go wrong between two files is caught', needsAcorn, () => {
  const of = (...sources) => problems(sources.map((src, i) => [`${'ab'[i]}.js`, src]));
  assert.deepEqual(of('function go() { stop(); }', 'function stop() { go(); }'), []);
  assert.deepEqual(of('function go() {}', 'function go() {}'), ['go is declared in both a.js and b.js']);
  assert.deepEqual(of('var n = 0;', 'function up() { n++; }'), ['b.js:1 assigns n, which belongs to a.js']);
  assert.deepEqual(of('var n = 0;', 'function up(n) { n = 1; return { n: n }; }'), [], 'a name of its own is its own');
  assert.deepEqual(of('function go() { return staph.x; }'), ['a.js:1 uses staph, which no file declares']);
  assert.deepEqual(of('var css = "ease " + EASE;', 'var EASE = 1;'), ['a.js:1 needs EASE from b.js before it is set']);
  assert.deepEqual(of('var css = CSS();\nfunction CSS() { return EASE; }', 'var EASE = 1;'),
    ['a.js:1 needs EASE from b.js before it is set'], 'however many calls away');
  assert.deepEqual(of('addEventListener("load", go);\nfunction go() { return EASE; }', 'var EASE = 1;'), [], 'later is fine');
});
