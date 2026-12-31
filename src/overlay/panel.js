/* What the island says when it is open, as HTML. The rows for a set of versions
   and for a slider are with their features. */

/* An eye with a stroke through it: what the pill wears while marks are hidden. */
var HIDDEN_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
  '<path d="M1.5 7S3.5 3.25 7 3.25 12.5 7 12.5 7 10.5 10.75 7 10.75 1.5 7 1.5 7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>' +
  '<circle cx="7" cy="7" r="1.6" fill="currentColor"/>' +
  '<path d="M2.5 11.5l9-9" stroke="#0B0B0C" stroke-width="3" stroke-linecap="round"/>' +
  '<path d="M2.5 11.5l9-9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

function agentIcon(a) {
  if (a.phase === 'working') return '<span class="loader"></span>';
  if (a.phase === 'done') return '<span class="ico ok">✓</span>';
  return '<span class="ico bad">!</span>';
}
function agentBody(a) {
  if (a.phase === 'working')
    return '<div class="btitle">Agent is working</div>' +
      '<div class="bmeta">' + a.served.length + ' of ' + a.total + ' applied</div>' +
      '<div class="bact"><button class="ghost" data-act="abandon">Cancel</button></div>';
  if (a.phase === 'done')
    return '<div class="btitle">' + a.total + (a.total === 1 ? ' change' : ' changes') + ' applied</div>' +
      '<div class="bmeta">Reload to see them.</div>' +
      '<div class="bact"><button class="paper" data-act="reload">Reload</button></div>';
  return '<div class="btitle bad">Returned incomplete</div>' +
    '<div class="bmeta">' + (a.error ? esc(a.error) + ' ' : '') +
      a.served.length + ' of ' + a.total + ' applied.' + (a.error ? '' : ' Check your agent session.') + '</div>' +
    '<div class="bact"><button class="paper" data-act="resend">Re-send ' + (a.total - a.served.length) + '</button></div>';
}
/* The gestures are only usable while Alt is held, so the moment Alt goes down
   with nothing yet marked is the honest place to teach them. It lives in the
   island because a modal over an application Tailr does not own would break
   the one rule the whole design rests on. */
function keyHtml(welcome) {
  var rows = [
    ['Click', 'Comment on an element'],
    ['Right-click', 'Remove an element'],
    ['Double-click', 'Edit text'],
    [SHIFT + ' Click', 'Comment on a spot']
  ];
  // ⌘H hides the browser on a Mac before the page ever hears it.
  if (!(MAC && S.cfg.modifier === 'meta')) rows.push(['H', 'Hide or show marks']);
  var h = '<div class="teach">';
  if (welcome) {
    h += '<div class="t-head">Mark up this page</div>' +
         '<div class="t-sub">Hold ' + modLabel() + ' and click anything that should change, ' +
         'then send the batch to your agent.</div>';
  }
  h += '<div class="t-when">While ' + modLabel() + ' is held</div><dl class="t-key">';
  rows.forEach(function (r) {
    h += '<div class="t-row"><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>';
  });
  // The one gesture that needs no key, so it is listed apart from the ones that do.
  h += '</dl><div class="t-when t-also">Without it</div><dl class="t-key">' +
    '<div class="t-row"><dt>Select text</dt><dd>Comment on those words</dd></div></dl>';
  return h + '</div>';
}

/* The way out. It sits under the panel rather than on the pill: leaving is
   never the thing a reviewer is reaching for, and a control that ends the
   session has no business being one pixel from the one that sends a batch. */
function footerHtml(marks) {
  return '<div class="pfoot">' +
    (marks ? '<button class="ghost" data-act="hush">' + (S.hush ? 'Show marks' : 'Hide marks') + '</button>' : '') +
    '<button class="ghost" data-act="quit">End session</button></div>';
}

function endingHtml() {
  var h = '<div class="teach">';
  if (S.ending === 'confirm') {
    var unsent = staged().filter(function (m) { return m.type !== 'choice'; }).length;
    var work = cleanupWork();
    h += '<div class="t-head">End this session?</div><div class="qlist">';
    if (unsent) {
      h += '<div class="qli bad">' + unsent + (unsent === 1 ? ' mark you have not sent' : ' marks you have not sent') +
           ' will be discarded.</div>';
    }
    if (work) {
      h += '<div class="qli">Tailr hands the agent one last batch to take the ' +
           leftBehindNoun() + ' it left out of your source.</div>';
    }
    h += '<div class="qli">' + (S.app && S.app.spawned
      ? 'Tailr stops, and the dev server it started stops with it.'
      : 'Tailr stops proxying. Your app keeps running at ' +
        esc((S.app && S.app.target) || 'its own address') + '.') + '</div>';
    h += '<div class="qli">Everything Tailr keeps in this browser is cleared.</div>';
    h += '</div><div class="bact"><button class="ghost" data-act="stay">Cancel</button>' +
         '<button class="paper" data-act="quit-go">End session</button></div>';
  } else if (S.ending === 'cleaning') {
    h += '<div class="t-head">Cleaning up</div>' +
         '<div class="t-sub">The agent is taking the ' + (S.leftBehind || 'versions') +
         ' it left out of your source. ' +
         (S.agent ? S.agent.served.length + ' of ' + S.agent.total + ' done.' : '') + '</div>' +
         '<div class="bact"><button class="ghost" data-act="quit-now">End anyway</button></div>';
  } else if (S.ending === 'ending') {
    h += '<div class="t-head">Ending…</div>';
  } else {
    h += '<div class="t-head">Tailr has ended</div>';
    h += '<div class="t-sub">' + (S.dirty
      ? 'The cleanup did not finish, so the ' + (S.leftBehind || 'versions') +
        ' may still be guarded in your source — ask your agent to take out what Tailr left. '
      : '') + (S.app && S.app.spawned
      ? 'The dev server Tailr started has stopped too.'
      : 'Your app is still running at ' + esc((S.app && S.app.target) || 'its own address') + '.') +
      '</div><div class="bact">';
    if (!(S.app && S.app.spawned) && S.app && S.app.target) {
      h += '<button class="ghost" data-act="dismiss">Dismiss</button>' +
           '<button class="paper" data-act="goto">Go to the app</button>';
    } else {
      h += '<button class="paper" data-act="dismiss">Dismiss</button>';
    }
    h += '</div>';
  }
  return h + '</div>';
}

function listHtml() {
  var byRoute = {}, hid = [];
  staged().forEach(function (m) {
    if (m.status === 'hidden') hid.push(m);
    else (byRoute[m.route] = byRoute[m.route] || []).push(m);
  });
  var h = '';
  if (S.storageFailed) {
    h += '<div class="grp bad note">Not being saved — this browser is blocking site data. ' +
         'Send before you reload.</div>';
  }
  if (S.sets.length) {
    h += '<div class="grp note">Versions — keep one</div>';
    S.sets.forEach(function (s) { h += setRowHtml(s); });
  }
  if (S.slides.length) {
    h += '<div class="grp note">Sliders — keep a value</div>';
    S.slides.forEach(function (s) { h += slideRowHtml(s); });
  }
  /* A route header earns its line by telling routes apart. Every mark on the
     page being looked at, under nothing else, needs no header to say so. */
  var routes = Object.keys(byRoute);
  var headed = routes.length > 1 || S.sets.length || S.slides.length ||
    (routes.length === 1 && routes[0] !== routeKey());
  routes.forEach(function (r) {
    if (headed) h += '<div class="grp">' + esc(r) + '</div>';
    byRoute[r].forEach(function (m) { h += rowHtml(m, false); });
  });
  /* Last, and stated rather than warned about: the element is off screen,
     which costs the mark its badge and nothing else. */
  if (hid.length) {
    h += '<div class="grp note">Hidden — not on screen. Open one to edit it.</div>';
    hid.forEach(function (m) { h += rowHtml(m, true); });
  }
  return h;
}

/* `hidden` is a fact about the element, not a problem with the mark. The row
   is dimmed because there is no badge on the page to match it to, and for no
   other reason. */
function rowHtml(m, hidden) {
  var text = m.type === 'text' ? '“' + esc(m.before) + '” → “' + esc(m.after) + '”' : esc(m.comment || m.snippet);
  // The words a comment is about lead it, set apart the way the composer sets them.
  var quote = m.quote ? '<q>' + esc(flat(m.quote)) + '</q>' : '';
  var title = (m.quote ? '“' + esc(flat(m.quote)) + '” ' : '') + text;
  // The on-page badge is deliberately small so it never covers what it labels,
  // which leaves it under the minimum target size. The row is its equivalent —
  // and the only route to editing a mark without a pointer.
  // A choice has no comment of its own to reopen: the version pill above it in
  // this same list is where it is changed, and the × is how it is dropped.
  // An inline text edit is the one thing a hidden element really does block —
  // the reviewer types into the element, so there has to be one to type into.
  var editable = m.type !== 'choice' && m.route === routeKey() &&
    (isPoint(m) || (m.el && m.el.isConnected) || (hidden && m.type !== 'text'));
  var attrs = editable
    ? ' role="button" tabindex="0" data-act="edit" data-id="' + m.id + '" title="Edit mark ' + pad(m.n) + '"'
    : '';
  var flags = (m.variations > 1 ? '<span class="li-v">' + m.variations + '×</span>' : '') +
    // The same mark as the composer's toggle that asked for it, named for
    // anyone not looking.
    (m.slider ? '<span class="li-v ico" title="Slider">' + SLIDER_ICON +
      '<span class="sr">slider</span></span>' : '');
  return '<div class="li' + (hidden ? ' dim' : '') + (editable ? ' editable' : '') + '"' + attrs + '>' +
    '<span class="li-n ' + m.type + '">' + pad(m.n) + '</span>' +
    '<span class="li-k">' + kindLabel(m.type) + '</span>' +
    // A spot's address is its route, which the header above already names.
    '<span class="li-a">' + (isPoint(m) ? '' : esc(m.address)) + '</span>' +
    '<span class="li-c" title="' + title.replace(/"/g, '&quot;') + '">' + quote + text + '</span>' +
    (flags ? '<span class="li-f">' + flags + '</span>' : '') +
    '<button class="li-x" data-act="drop" data-id="' + m.id +
    '" aria-label="Remove mark ' + pad(m.n) + '">×</button></div>';
}
