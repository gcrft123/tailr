/* Bridge: wires the overlay to the Tailr server.
 *
 * Appended to the overlay by the CLI, so the overlay file stays a pure,
 * transport-agnostic artifact and the demo can still run without a server.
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
  var cancelled = Promise.resolve();
  var last = null;   // the run as the stream last told it

  T.transport = {
    /* The reviewer taking a batch back. The next one waits for this to be
       answered, because the server refuses a batch while a run is open. */
    cancel: function () {
      cancelled = fetch(API + 'reset', { method: 'POST' }).catch(function () {});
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
      cancelled.then(function () {
        return fetch(API + 'batch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (b) {
          if (!r.ok) throw new Error(b.error || ('Tailr server returned ' + r.status));
          if (!b.id) return;
          T.sent(b.id);
          // The stream can be ahead of this answer, with the run already over.
          if (last && last.id === b.id) T.sync(last);
        });
      }).catch(function (err) {
        // Report through the overlay's own failure path so the batch comes back
        // to the user instead of hanging on a send that never landed.
        if (T.state.agent) T.state.agent.error = err.message;
        T.finish(false);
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
      T.sync(data.run);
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
