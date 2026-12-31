/* Bridge: wires the overlay to the Tailr server.
 *
 * The server puts this after the overlay's own files, which know nothing of how
 * a batch travels, so the overlay can still run without a server.
 *
 * The server is authoritative about whether a run is open. This file only
 * carries messages: it never decides the state itself.
 */
(function () {
  'use strict';
  if (!window.__tailr || window.__tailr.__bridged) return;
  window.__tailr.__bridged = true;

  var API = '/__tailr/';
  var T = window.__tailr;

  var ending = false;
  var last = null;   // the run as the stream last told it

  /* What opens or closes a run is asked one at a time, in the order it was
     pressed: the server refuses a batch while a run is open, and a Cancel has
     to follow the batch it takes back. Until it is answered the stream may
     still be telling of the run before, so what it says is held. A request that
     hangs is given up on, or it could land after the next one. */
  var queue = Promise.resolve(), waiting = 0, press = 0, held = [];
  function inTurn(ask) {
    waiting++;
    var stop = new AbortController();
    var patience = 0;
    function over() { clearTimeout(patience); if (!--waiting) held = []; }
    queue = queue.then(function () {
      patience = setTimeout(function () { stop.abort(new Error('The Tailr server did not answer.')); }, 10000);
      return ask(stop.signal);
    }).then(over, over);
  }
  function replay(from) { held.splice(0).slice(from).forEach(function (run) { T.sync(run); }); }

  T.transport = {
    /* The reviewer taking a batch back. If the server refuses or never answers,
       the run is still open and the page goes back to showing it, unless the
       stream is down too and there is no server to be held up by. If it does as
       asked, its answer says what is open now; the stream may not have. */
    cancel: function () {
      var mine = ++press;
      inTurn(function (signal) {
        return fetch(API + 'reset', { method: 'POST', signal: signal }).then(function (r) {
          return r.ok ? r.json().catch(function () { return null; }) : null;
        }, function () { return null; }).then(function (now) {
          if (now && last && last.id === now.closed) { held.push(now.run); last = now.run; }
          if (mine !== press) return;
          if (now || es) replay(0);
          if (!now && last && es) T.sync(last);
        });
      });
    },

    /* The last call of a session, and the only one whose failure means the same
       thing as its success: the server is gone either way, so the page ends
       regardless of what comes back. */
    exit: function () {
      ending = true;
      var done = function () { T.shutdown(); };
      fetch(API + 'exit', { method: 'POST' }).then(done, done);
      // A server that dies without answering must not leave the page mid-exit.
      setTimeout(done, 4000);
    },

    /* The walkthrough turning itself off, on the reviewer's first mark. A
       preference rather than a message: if it never lands, they see a card one
       more time, so nothing here reports failure. */
    tutorialDone: function () {
      fetch(API + 'tutorial-done', { method: 'POST' }).catch(function () {});
    },

    send: function (payload) {
      var mine = ++press;
      inTurn(function (signal) {
        if (mine !== press) return;   // taken back before it left
        return fetch(API + 'batch', {
          method: 'POST',
          signal: signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (b) {
            if (!r.ok) throw new Error(b.error || ('Tailr server returned ' + r.status));
            if (!b.id || mine !== press) return;
            T.sent(b.id);
            // The stream can be ahead of this answer, with the run already over.
            var at = held.findIndex(function (run) { return run && run.id === b.id; });
            if (at >= 0) replay(at);
          });
        }).catch(function (err) {
          if (mine !== press) return;
          // Report through the overlay's own failure path so the batch comes back
          // to the user instead of hanging on a send that never landed.
          if (T.state.agent) T.state.agent.error = err.message;
          T.finish(false);
          if (last) replay(0);   // it may have been taken all the same
        });
      });
    }
  };

  /* ── live run state ────────────────────────────────────── */
  var es = null, retry = 0, retryTimer = null;

  function connect() {
    if (es) { try { es.close(); } catch (e) {} }
    try { es = new EventSource(API + 'events'); } catch (e) { return schedule(); }

    es.onopen = function () { retry = 0; };
    es.onmessage = function (ev) {
      var data;
      try { data = JSON.parse(ev.data); } catch (e) { return; }
      T.session(data.app);
      // Before anything is drawn or judged: the key the reviewer holds is in
      // here, and every hint on screen names it.
      T.config(data.config);
      // Bind before sync: a new session clears leftover marks, and those must
      // not be what a replayed run then tries to serve against.
      if (data.sessionId) T.bindSession(data.sessionId);
      // Another page in this browser ended the session, or this one did and the
      // server is confirming. Either way there is nothing left to listen to.
      if (data.ending) { ending = true; close(); return T.shutdown(data.app); }
      last = data.run;
      if (waiting) held.push(data.run); else T.sync(data.run);
    };
    es.onerror = function () {
      // The dev server restarting takes the stream with it; back off and return.
      close();
      schedule();
    };
  }

  function close() { try { if (es) es.close(); } catch (e) {} es = null; }

  function schedule() {
    if (ending || retryTimer) return;
    var wait = Math.min(1000 * Math.pow(2, retry++), 15000);
    retryTimer = setTimeout(function () { retryTimer = null; connect(); }, wait);
  }

  connect();
  addEventListener('pagehide', function () { if (es) try { es.close(); } catch (e) {} });
})();
