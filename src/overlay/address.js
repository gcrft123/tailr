/* Where things are: the line of source an element came from, as far as the page
   can tell, a selector that finds it again, and which route the page is on. */

/* Nothing standard says where an element came from, so Tailr reads whatever
   the project's own dev tooling already emits and returns null rather than
   guessing when none of it is there. This is the proof only Tailr has — the
   resolved address, on hover, on the running page — so it is worth reading
   every dialect rather than one.

   Attributes come before framework internals: a build plugin writes an exact
   file and line, where a runtime only ever carried one in a development
   build — and React dropped even that in 19. */
function nodeSource(node) {
  // Vue — vite-plugin-vue-inspector: "src/components/Cart.vue:12:3"
  var vue = node.getAttribute('data-v-inspector');
  if (vue) return fileLine(vue);

  // React — react-dev-inspector, and anything else emitting its attributes
  var reactPath = node.getAttribute('data-inspector-relative-path');
  if (reactPath) {
    var line = node.getAttribute('data-inspector-line');
    return baseName(reactPath) + (line ? ':' + line : '');
  }

  // Astro — its dev toolbar splits the file from the location
  var astro = node.getAttribute('data-astro-source-file');
  if (astro) {
    var loc = node.getAttribute('data-astro-source-loc');    // "12:3"
    return baseName(astro) + (loc ? ':' + String(loc).split(':')[0] : '');
  }

  // Tailr's own, and the generic spelling several toolchains settled on
  var generic = node.getAttribute('data-tailr-source') || node.getAttribute('data-source');
  if (generic) return fileLine(generic);

  // Svelte — vite-plugin-svelte hangs its inspector meta on the node itself
  // rather than on an attribute, so it is read here and not from getAttribute.
  var svelte = node.__svelte_meta;
  if (svelte && svelte.loc && svelte.loc.file) {
    return baseName(svelte.loc.file) + (svelte.loc.line ? ':' + svelte.loc.line : '');
  }
  return null;
}

/* React 18 and earlier, development builds only: 19 removed _debugSource and
   a production build never carried it. Last resort, after the attributes. */
function reactSource(el) {
  for (var k in el) {
    if (k.indexOf('__reactFiber$') !== 0 && k.indexOf('__reactInternalInstance$') !== 0) continue;
    var f = el[k];
    while (f) {
      var s = f._debugSource;
      if (s && s.fileName) return baseName(s.fileName) + ':' + s.lineNumber;
      f = f._debugOwner || f.return;
    }
  }
  return null;
}

function sourceAddress(el) {
  // Source attributes usually sit on the component root rather than the leaf
  // that was clicked, so walk up for the nearest one and name the element
  // inside it that was actually marked.
  var node = el, hops = 0;
  while (node && node.nodeType === 1 && hops < 8) {
    var hit = nodeSource(node);
    if (hit) return hit + (node === el ? '' : ' › ' + describe(el));
    node = node.parentElement; hops++;
  }
  return reactSource(el);
}

/* Resolving an address can walk a framework's whole fiber chain, and the
   hover outline asks for one every time the pointer crosses into a new
   element. Where an element came from does not change under it, so it is
   worked out once per element. */
var addrCache = typeof WeakMap === 'function' ? new WeakMap() : null;
function addressOf(el) {
  var a = addrCache && addrCache.get(el);
  if (a) return a;
  a = sourceAddress(el) || describe(el);
  if (addrCache) addrCache.set(el, a);
  return a;
}

/* "src/components/Cart.vue:12:3" → "Cart.vue:12". A column is more precision
   than a source address can carry, and it reads as noise in the batch. */
function fileLine(raw) {
  var s = String(raw).trim();
  var m = s.match(/^(.*?):(\d+)(?::\d+)?$/);
  return m ? baseName(m[1]) + ':' + m[2] : baseName(s);
}
function baseName(p) { var parts = String(p).split(/[\\/]/); return parts[parts.length - 1]; }

function selectorFor(el) {
  if (!el || el.nodeType !== 1) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  var parts = [], node = el, depth = 0;
  while (node && node.nodeType === 1 && depth < 6) {
    var part = node.tagName.toLowerCase();
    if (node.id) { parts.unshift('#' + CSS.escape(node.id)); break; }
    var p = node.parentElement;
    if (p) {
      var same = Array.prototype.filter.call(p.children, function (c) { return c.tagName === node.tagName; });
      if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
    }
    parts.unshift(part);
    node = p; depth++;
  }
  return parts.join(' > ');
}

function describe(el) {
  var t = el.tagName.toLowerCase();
  var cls = (el.className && typeof el.className === 'string')
    ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
  return t + cls;
}
function snippetOf(el) {
  var txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
  return txt.length > 70 ? txt.slice(0, 70) + '…' : txt;
}

function safeQuery(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }

/* Which page a mark belongs to. A hash router changes the view without ever
   touching the pathname, so a route-shaped hash (#/orders, #!/orders) is part
   of the address; a plain anchor (#pricing) is not — it is the same page. */
function routeKey() {
  var h = location.hash;
  return location.pathname + (/^#!?\//.test(h) ? h : '');
}
