/* MDIMER API adapter. The views talk to ONE interface. Behind it there are two engines:
   - "server": the Python backend (SQLite file) when this page is served by backend/server.py
   - "browser": the JavaScript engine, with data kept in this browser only (works when you just open index.html)
   Both return the same shapes, so every screen behaves the same either way. */
(function (root) {
  'use strict';
  var DMD = root.DMD;
  var E = DMD.engine;

  function ApiError(status, code, message) { return E.ApiError(status, code, message); }

  function HttpBackend() {
    this.mode = 'server';
    this.storageKind = 'sqlite-file';
  }
  HttpBackend.prototype._call = function (method, path, body) {
    var opts = { method: method, headers: { 'Accept': 'application/json' }, cache: 'no-store' };
    if (method === 'POST') {
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['X-DMD-Client'] = 'web';
      opts.body = JSON.stringify(body || {});
    }
    return root.fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = (data && data.error) || {};
          throw ApiError(res.status, err.code || 'error', err.message || 'The local server returned an error (' + res.status + ').');
        }
        return data;
      });
    }, function () {
      throw ApiError(0, 'unreachable', 'Cannot reach the local server. Check that it is still running, then try again.');
    });
  };
  function qs(obj) {
    var parts = [];
    Object.keys(obj).forEach(function (k) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }
  var H = HttpBackend.prototype;
  H.health = function () { return this._call('GET', '/api/health'); };
  H.overview = function () { return this._call('GET', '/api/overview'); };
  H.accounts = function () { return this._call('GET', '/api/accounts'); };
  H.account = function (id) { return this._call('GET', '/api/accounts/' + encodeURIComponent(id)); };
  H.history = function (id) { return this._call('GET', '/api/accounts/' + encodeURIComponent(id) + '/history'); };
  H.blocks = function (limit, offset) { return this._call('GET', '/api/blocks' + qs({ limit: limit, offset: offset })); };
  H.block = function (h) { return this._call('GET', '/api/blocks/' + encodeURIComponent(h)); };
  H.transactions = function (o) { o = o || {}; return this._call('GET', '/api/transactions' + qs({ limit: o.limit, offset: o.offset, account: o.account })); };
  H.search = function (q) { return this._call('GET', '/api/search' + qs({ q: q })); };
  H.activity = function (o) { o = o || {}; return this._call('GET', '/api/activity' + qs({ category: o.category, q: o.q, limit: o.limit })); };
  H.verify = function () { return this._call('POST', '/api/verify'); };
  H.transfer = function (s, r, a) { return this._call('POST', '/api/transfer', { sender: s, recipient: r, amount: a }); };
  H.setLabel = function (id, label) { return this._call('POST', '/api/accounts/' + encodeURIComponent(id) + '/label', { label: label }); };
  H.seed = function () { return this._call('POST', '/api/demo/seed'); };
  H.reset = function (confirm) { return this._call('POST', '/api/demo/reset', { confirm: confirm }); };
  H.guardianChecks = function () { return this._call('POST', '/api/guardian/checks'); };
  H.guardianInspect = function (text) { return this._call('POST', '/api/guardian/inspect', { text: text }); };
  H.simulate = function (tamper) { return this._call('POST', '/api/network/simulate', { tamper: !!tamper }); };
  H.tamperDemo = function () { return this._call('POST', '/api/network/tamper-demo'); };

  /* Wraps the synchronous browser engine so every method returns a Promise, like the HTTP backend. */
  function BrowserAdapter(engine) {
    this.engine = engine;
    this.mode = 'browser';
    Object.defineProperty(this, 'storageKind', { get: function () { return engine.storageKind; } });
  }
  ['health', 'overview', 'accounts', 'account', 'history', 'blocks', 'block', 'transactions', 'search', 'activity', 'verify', 'transfer',
    'setLabel', 'seed', 'reset', 'guardianChecks', 'guardianInspect', 'simulate', 'tamperDemo'].forEach(function (name) {
    BrowserAdapter.prototype[name] = function () {
      var args = arguments, self = this;
      return new Promise(function (resolve, reject) {
        try { resolve(self.engine[name].apply(self.engine, args)); } catch (e) { reject(e); }
      });
    };
  });

  /* Picks the engine: use the local server when one answers, otherwise run in the browser. */
  function connect() {
    var onHttp = root.location && /^https?:$/.test(root.location.protocol);
    if (!onHttp || !root.fetch) return Promise.resolve(new BrowserAdapter(new E.BrowserBackend()));
    var timer = null, controller = root.AbortController ? new root.AbortController() : null;
    var timeout = new Promise(function (_, reject) { timer = setTimeout(function () { if (controller) controller.abort(); reject(new Error('timeout')); }, 2500); });
    var probe = root.fetch('/api/health', { cache: 'no-store', signal: controller ? controller.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('no api')); })
      .then(function (d) { if (!d || d.is_demo !== true) throw new Error('not mdimer'); return new HttpBackend(); });
    return Promise.race([probe, timeout]).then(function (b) { clearTimeout(timer); return b; }, function () {
      clearTimeout(timer);
      return new BrowserAdapter(new E.BrowserBackend());
    });
  }

  DMD.api = { connect: connect, HttpBackend: HttpBackend, BrowserAdapter: BrowserAdapter };
  if (typeof module !== 'undefined' && module.exports) module.exports = DMD;
})(typeof window !== 'undefined' ? window : globalThis);
