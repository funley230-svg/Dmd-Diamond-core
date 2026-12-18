/* MDIMER app shell: navigation, routing, start-up. */
(function (root) {
  'use strict';
  var DMD = root.DMD, ui = DMD.ui, h = ui.h;

  var ROUTES = [
    { id: 'overview', label: 'Overview', icon: 'overview' },
    { id: 'wallet', label: 'Wallet', icon: 'wallet' },
    { id: 'explorer', label: 'Explorer', icon: 'explorer' },
    { id: 'guardian', label: 'Guardian', icon: 'guardian' },
    { id: 'activity', label: 'Activity', icon: 'activity' },
    { id: 'network', label: 'Network', icon: 'network' },
    { id: 'learn', label: 'Learn', icon: 'learn', secondary: true },
    { id: 'developer', label: 'Developer Hub', icon: 'code', secondary: true },
    { id: 'testnet', label: 'Testnet wallet', icon: 'wallet', secondary: true },
    { id: 'market', label: 'Market Lab', icon: 'activity', secondary: true }
  ];
  var TITLES = { overview: 'Overview', wallet: 'Wallet', explorer: 'Explorer', guardian: 'AI Guardian', activity: 'Activity', network: 'Network', learn: 'Learn', developer: 'Developer Hub', testnet: 'Testnet wallet', market: 'Market Lab' };

  var api = null, current = null, token = 0;
  var viewEl = document.getElementById('view');
  var mainEl = document.getElementById('main');

  function routeFromHash() {
    var m = /^#\/([a-z]+)/.exec(root.location.hash || '');
    var id = m && ROUTES.some(function (r) { return r.id === m[1]; }) ? m[1] : 'overview';
    return id;
  }

  function buildNav() {
    var nav = document.getElementById('nav'), tabs = document.getElementById('tabs');
    ROUTES.forEach(function (r) {
      nav.appendChild(h('li', null, h('a', { href: '#/' + r.id, 'data-route': r.id }, ui.icon(r.icon), r.label)));
      if (!r.secondary) tabs.appendChild(h('li', null, h('a', { href: '#/' + r.id, 'data-route': r.id }, ui.icon(r.icon), r.label)));
    });
  }
  function markNav(id) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-route]'), function (a) {
      if (a.getAttribute('data-route') === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = TITLES[id] + ' · MDIMER educational prototype';
  }

  function render(opts) {
    opts = opts || {};
    var id = routeFromHash(), mine = ++token;
    current = id; markNav(id);
    viewEl.setAttribute('aria-busy', 'true');
    if (!opts.keepScroll) viewEl.replaceChildren(ui.skeleton());
    var ctx = { api: api, rerender: function () { render({ keepScroll: true }); }, go: function (hash) { root.location.hash = hash; } };
    return Promise.resolve().then(function () { return DMD.views[id](ctx); }).then(function (node) {
      if (mine !== token) return;
      var y = root.scrollY;
      viewEl.replaceChildren(node);
      if (opts.keepScroll) root.scrollTo(0, y);
    }, function (e) {
      if (mine !== token) return;
      viewEl.replaceChildren(ui.errorState(ui.errorMessage(e), function () { render(); }, true));
    }).then(function () { if (mine === token) viewEl.setAttribute('aria-busy', 'false'); });
  }

  function onRoute() {
    ui.closeDialog();
    render().then(function () { root.scrollTo(0, 0); mainEl.focus({ preventScroll: true }); });
  }

  function paintMode() {
    var server = api.mode === 'server';
    var foot = document.getElementById('railFoot');
    foot.replaceChildren(
      h('div', null, h('strong', { text: server ? 'Local server mode' : 'Browser mode' }), h('br'), server ? 'Saving to a SQLite file on this device.' : 'Saving in this browser only.'),
      h('div', null, 'Offline-capable demo. Nothing leaves this device.'));
    var tb = document.getElementById('topBadge');
    tb.textContent = server ? 'Local server' : 'Browser mode';
  }

  function registerWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(root.location.protocol)) return;
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline caching is optional */ });
  }

  function start() {
    buildNav();
    document.getElementById('dlgClose').addEventListener('click', ui.closeDialog);
    document.getElementById('dlg').addEventListener('click', function (ev) { if (ev.target === ev.currentTarget) ui.closeDialog(); });
    viewEl.replaceChildren(ui.skeleton());
    DMD.api.connect().then(function (a) {
      api = a; paintMode();
      root.addEventListener('hashchange', onRoute);
      if (!root.location.hash) root.history.replaceState(null, '', '#/overview');
      render();
      registerWorker();
    }, function (e) { viewEl.replaceChildren(ui.errorState(ui.errorMessage(e), function () { root.location.reload(); }, true)); });
  }

  DMD.app = { start: start };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
