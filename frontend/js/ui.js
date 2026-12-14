/* MDIMER UI helpers. Everything is built with textContent and DOM nodes, never innerHTML,
   so stored or typed text can never run as markup. */
(function (root) {
  'use strict';
  var DMD = root.DMD;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }

  var ICONS = {
    overview: ['M12 3l8 6-8 12L4 9z', 'M4 9h16'],
    wallet: ['M4 7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v1', 'M4 7v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H6a2 2 0 0 1-2-1', 'M16 13.5h.01'],
    explorer: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
    guardian: ['M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z', 'M9 12l2 2 4-4'],
    activity: ['M4 12h4l2-6 4 12 2-6h4'],
    network: ['M12 5a2 2 0 1 0 0 .01', 'M5 18a2 2 0 1 0 0 .01', 'M19 18a2 2 0 1 0 0 .01', 'M12 7v4M7 16.5l4-4M17 16.5l-4-4'],
    learn: ['M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5z', 'M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 1 1.5 1.5z'],
    code: ['M8 8l-4 4 4 4', 'M16 8l4 4-4 4', 'M13.5 6l-3 12'],
    chev: ['M9 6l6 6-6 6'],
    info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8v5M12 16.5v.01'],
    check: ['M5 12.5l4.5 4.5L19 7'],
    copy: ['M9 9h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z', 'M5 15V5a1 1 0 0 1 1-1h9']
  };
  function icon(name) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    (ICONS[name] || []).forEach(function (d) { var p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); svg.appendChild(p); });
    return svg;
  }

  var fmt = {
    int: function (n) { return typeof n === 'number' ? n.toLocaleString('en-US') : '-'; },
    short: function (hash) { return hash ? hash.slice(0, 8) + '…' + hash.slice(-4) : '-'; },
    time: function (ts) {
      try { return new Date(ts * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }); } catch (e) { return String(ts); }
    },
    ago: function (ts) {
      var s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
      if (s < 60) return 'just now';
      if (s < 3600) return Math.floor(s / 60) + ' min ago';
      if (s < 86400) return Math.floor(s / 3600) + ' h ago';
      return Math.floor(s / 86400) + ' d ago';
    }
  };

  /* ---- toasts (announced to screen readers through the live region) ---- */
  function toast(message, kind) {
    var box = document.getElementById('toasts');
    if (!box) return;
    var node = h('div', { class: 'toast ' + (kind || ''), role: kind === 'fail' ? 'alert' : 'status' },
      h('p', { text: message }),
      h('button', { type: 'button', 'aria-label': 'Dismiss message', text: '×', onclick: function () { node.remove(); } }));
    box.appendChild(node);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(function () { if (node.parentNode) node.remove(); }, kind === 'fail' ? 9000 : 5000);
  }

  function copyText(text) {
    var done = function () { toast('Copied to the clipboard.', 'ok'); };
    var fail = function () { toast('Could not copy. Select the text and copy it by hand.', 'fail'); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail); else fail();
    } catch (e) { fail(); }
  }

  /* ---- small preferences (remembered ticks etc.); the app works fine if storage is blocked ---- */
  var prefs = {
    get: function (key, fallback) { try { var v = root.localStorage.getItem('mdimer-pref-' + key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set: function (key, value) { try { root.localStorage.setItem('mdimer-pref-' + key, JSON.stringify(value)); } catch (e) { /* ignore */ } }
  };

  function errorMessage(e) { return (e && (e.userMessage || e.message)) || 'Something went wrong. Try again.'; }

  /* Runs an async action on a button: shows a spinner, blocks double clicks, reports errors. */
  function busy(button, work) {
    if (button.getAttribute('aria-busy') === 'true') return Promise.resolve();
    var original = Array.prototype.slice.call(button.childNodes);
    button.setAttribute('aria-busy', 'true'); button.disabled = true;
    button.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Working…');
    return Promise.resolve().then(work).catch(function (e) { toast(errorMessage(e), 'fail'); }).then(function () {
      button.removeAttribute('aria-busy'); button.disabled = false; button.replaceChildren.apply(button, original);
    });
  }

  function skeleton() {
    return h('div', { 'aria-hidden': 'true' }, h('div', { class: 'skel h1' }), h('div', { class: 'skel line' }),
      h('div', { class: 'skel line' }), h('div', { class: 'skel block' }));
  }
  function errorState(message, retry, asPage) {
    return h('div', { class: 'panel bad', role: 'alert' },
      h(asPage ? 'h1' : 'h2', { text: 'This screen could not load' }), h('p', { class: 'muted', text: message }),
      h('div', { class: 'cluster' }, h('button', { class: 'btn', type: 'button', onclick: retry, text: 'Try again' }),
        asPage ? h('a', { class: 'btn', href: '#/overview', text: 'Go to Overview' }) : null));
  }
  function empty(title, text, action) {
    return h('div', { class: 'empty' }, h('h3', { text: title }), text ? h('p', { text: text }) : null, action || null);
  }
  function badge(text, kind) { return h('span', { class: 'badge ' + (kind || '') }, text); }

  /* ---- block detail dialog ---- */
  function openDialog(title, body) {
    var dlg = document.getElementById('dlg');
    document.getElementById('dlgTitle').textContent = title;
    var box = document.getElementById('dlgBody');
    box.replaceChildren.apply(box, [].concat(body));
    if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');
    box.scrollTop = 0;
  }
  function closeDialog() { var d = document.getElementById('dlg'); if (d.open) { if (d.close) d.close(); else d.removeAttribute('open'); } }

  DMD.ui = { h: h, icon: icon, fmt: fmt, toast: toast, copyText: copyText, prefs: prefs, errorMessage: errorMessage, busy: busy,
    skeleton: skeleton, errorState: errorState, empty: empty, badge: badge, openDialog: openDialog, closeDialog: closeDialog };
})(typeof window !== 'undefined' ? window : globalThis);
