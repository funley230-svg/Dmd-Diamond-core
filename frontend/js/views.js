/* MDIMER screens. Each view receives ctx = { api, rerender(), go(route) } and returns a Promise of a DOM node. */
(function (root) {
  'use strict';
  var DMD = root.DMD, ui = DMD.ui, h = ui.h, fmt = ui.fmt, E = DMD.engine;

  /* ---------- shared text helpers ---------- */
  var EVENT_LABEL = {
    ledger_initialized: 'Demo ledger created', ledger_reset: 'Demo ledger reset', sample_activity_created: 'Sample activity created',
    server_started: 'Local server started', transfer_confirmed: 'Demo transfer confirmed', transfer_rejected: 'Demo transfer rejected',
    request_rejected: 'Request rejected', server_error: 'Server error', label_updated: 'Wallet name changed', verify_run: 'Integrity check run',
    tamper_demo_run: 'Tamper demo run', node_simulation_run: 'Node simulation run', guardian_checks_run: 'Guardian self-checks run',
    guardian_input_inspected: 'Guardian inspected text'
  };
  var CATEGORY_LABEL = { transfer: 'Transfers', validation: 'Validation', guardian: 'Guardian', wallet: 'Wallet', system: 'System', error: 'Errors' };

  function summarize(e) {
    var d = e.detail || {};
    switch (e.event) {
      case 'transfer_confirmed': return fmt.int(d.amount) + ' units from ' + d.sender + ' to ' + d.recipient + ' (block ' + d.block_height + ')' + (d.sample ? ', sample' : '');
      case 'transfer_rejected': return (d.reason || 'Rejected') + (d.sender ? ' [' + d.sender + ' to ' + d.recipient + ']' : '');
      case 'verify_run': return d.ok ? 'Chain verified: ' + d.blocks + ' blocks replayed' : 'Failed at block ' + d.first_bad_height;
      case 'label_updated': return d.account_id;
      case 'guardian_checks_run': return d.pass + ' passed, ' + d.warn + ' warnings, ' + d.fail + ' failed';
      case 'guardian_input_inspected': return 'Verdict: ' + String(d.verdict || '').replace('_', ' ') + (d.rules && d.rules.length ? ' (' + d.rules.join(', ') + ')' : '') + '. The text itself was not saved.';
      case 'node_simulation_run': return d.tampered ? 'One simulated node was edited; ' + d.in_sync + ' of 3 stayed in sync' : 'All simulated nodes replayed the same chain';
      case 'tamper_demo_run': return d.detected ? 'An edited copy was rejected' : 'Edit was not detected';
      case 'sample_activity_created': return d.transfers + ' sample transfers';
      case 'ledger_initialized': case 'ledger_reset': return d.accounts + ' demo accounts, fixed supply';
      case 'request_rejected': return 'Code: ' + d.code;
      case 'server_error': return 'Type: ' + d.type;
      case 'server_started': return 'Listening on ' + d.host;
      default: return '';
    }
  }
  function accountName(accounts, id) {
    var a = accounts.filter(function (x) { return x.account_id === id; })[0];
    return a ? a.label : id;
  }
  function section(title, sub) {
    var kids = Array.prototype.slice.call(arguments, 2);
    return h('section', { class: 'section' }, h('h2', { text: title }), sub ? h('p', { class: 'sub', text: sub }) : null, kids);
  }
  function pageHead(title, lede) {
    return h('div', { class: 'page-head' }, h('h1', { text: title }), lede ? h('p', { class: 'lede', text: lede }) : null);
  }
  function hashLine(label, value, extra) {
    return h('div', { class: 'kv' }, h('span', { class: 'k', text: label }),
      h('div', { class: 'kv-line' }, h('span', { class: 'hash', text: value }),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Copy ' + label.toLowerCase(), onclick: function () { ui.copyText(value); }, text: 'Copy' })), extra || null);
  }
  function verdictBadge(ok) { return ok ? ui.badge('Verified', 'ok') : ui.badge('Needs attention', 'fail'); }

  /* ---------- the facet chain ---------- */
  function buildChain(blocksAsc, onOpen) {
    var gems = [];
    var list = h('ol', { class: 'chain', 'aria-label': 'Most recent blocks, oldest first' });
    blocksAsc.forEach(function (b, i) {
      var gem = h('button', { class: 'gem', type: 'button', 'data-height': b.height, 'aria-label': 'Open block ' + b.height + ', hash ' + fmt.short(b.block_hash), onclick: function () { onOpen(b.height); } },
        h('span', { class: 'gem-face' }, String(b.height)));
      gems.push(gem);
      list.appendChild(h('li', { style: null }, i ? h('span', { class: 'joiner', 'aria-hidden': 'true' }) : null,
        h('div', { class: 'gemcol' }, gem, h('span', { class: 'cap' }, b.height === 0 ? 'Genesis' : (b.transfer_count || b.transfers.length) + ' transfer', h('br'), h('code', { text: fmt.short(b.block_hash).slice(0, 6) })))));
    });
    Array.prototype.forEach.call(list.children, function (li, i) { li.style.setProperty('--i', i); });
    var timer = null;
    return {
      el: list,
      sweep: function () {
        list.classList.remove('verifying'); void list.offsetWidth; list.classList.add('verifying');
        clearTimeout(timer); timer = setTimeout(function () { list.classList.remove('verifying'); }, 1400);
      },
      mark: function (report) {
        gems.forEach(function (g) {
          var ht = Number(g.getAttribute('data-height'));
          g.removeAttribute('data-state');
          if (report.ok) g.setAttribute('data-state', 'ok');
          else if (report.first_bad_height === null || report.first_bad_height === undefined || ht === report.first_bad_height) g.setAttribute('data-state', 'bad');
        });
      }
    };
  }

  /* ---------- block + transaction dialogs ---------- */
  function showBlock(ctx, height) {
    return ctx.api.block(height).then(function (b) {
      var body = [
        h('p', { class: 'muted small', text: 'Sample data from the local educational ledger. This is not a public blockchain.' }),
        hashLine('Block hash', b.block_hash),
        b.height === 0
          ? h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Previous hash' }), h('span', { text: 'None. This is the genesis block, so its link is all zeros.' }), h('span', { class: 'hash', text: b.previous_hash }))
          : hashLine('Previous hash', b.previous_hash, h('div', { class: 'cluster' }, h('button', { class: 'btn small', type: 'button', onclick: function () { showBlock(ctx, b.height - 1).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); }, text: 'Open block ' + (b.height - 1) }))),
        hashLine('State hash (hash of every balance after this block)', b.state_hash),
        h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Transfers in this block' }),
          b.transfers.length ? h('ul', { class: 'rows' }, b.transfers.map(function (t) {
            return h('li', null, h('div', { class: 'row cols' },
              h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: t.sender + ' to ' + t.recipient }), h('span', { class: 'row-sub' }, 'Demo ID ', h('code', { text: fmt.short(t.demo_transaction_id) }))),
              h('span', { class: 'amount', text: fmt.int(t.amount) + ' units' })));
          })) : h('span', { class: 'muted', text: 'None. The genesis block only records the starting balances.' })),
        h('p', { class: 'muted small', text: 'The block hash is the SHA-256 of this block\'s height, previous hash, transfers and state hash. Change any of them and the hash no longer matches.' })
      ];
      ui.openDialog('Block ' + b.height, body);
    });
  }

  /* ======================= OVERVIEW ======================= */
  function overview(ctx) {
    return Promise.all([ctx.api.overview(), ctx.api.blocks(7, 0).catch(function () { return null; }), ctx.api.activity({ limit: 5 }).catch(function () { return { entries: [] }; })]).then(function (r) {
      var ov = r[0], bl = r[1], act = r[2];
      var onlyGenesis = ov.verified && ov.block_count === 1;
      var chainCtl = bl ? buildChain(bl.blocks.slice().reverse(), function (hh) { showBlock(ctx, hh).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); }) : null;
      var statusV = h('span', { class: 'v', text: ov.verified ? 'Verified' : 'Needs attention' });
      var primary = h('button', { class: 'btn primary', type: 'button', text: 'Verify the chain' });
      primary.addEventListener('click', function () {
        ui.busy(primary, function () {
          if (chainCtl) chainCtl.sweep();
          return ctx.api.verify().then(function (rep) {
            if (chainCtl) chainCtl.mark(rep);
            statusV.textContent = rep.ok ? 'Verified' : 'Needs attention';
            ui.toast(rep.ok ? 'Chain verified. Every one of ' + rep.block_count + ' blocks was recomputed and matched.' : 'Verification failed at block ' + rep.first_bad_height + ': ' + rep.reason, rep.ok ? 'ok' : 'fail');
          });
        });
      });
      var secondary = onlyGenesis
        ? h('button', { class: 'btn', type: 'button', text: 'Create sample activity' })
        : h('a', { class: 'btn', href: '#/explorer', text: 'Open the explorer' });
      if (onlyGenesis) secondary.addEventListener('click', function () {
        ui.busy(secondary, function () { return ctx.api.seed().then(function (res) { ui.toast('Created ' + res.created + ' sample transfers. All of it is demo data.', 'ok'); ctx.rerender(); }); });
      });
      var storageText = ov.mode === 'server'
        ? 'Running with the local Python server. Data is saved in a SQLite file on this device.'
        : (ov.storage === 'localStorage' ? 'Running in your browser. Data is saved in this browser only and clearing site data erases it.' : 'Running in your browser. Browser storage is unavailable, so data lasts only until you close this page.');

      return h('div', null,
        pageHead('A ledger that checks itself.', 'MDIMER is an educational prototype. Every block carries the SHA-256 hash of the block before it, so an edit anywhere shows up the moment you verify.'),
        h('div', { class: 'cluster' }, primary, secondary),
        h('div', { class: 'chain-wrap' }, chainCtl ? chainCtl.el : h('div', { class: 'panel bad', role: 'alert' }, h('h3', { text: 'The chain could not be read' }), h('p', { class: 'muted', text: 'The stored data failed verification: ' + ((ov.integrity && ov.integrity.reason) || 'unknown reason') + '. Open the Explorer to see details.' }))),
        h('p', { class: 'muted small', text: bl ? 'Latest blocks, oldest on the left. Select a block to read its hashes.' : '' }),
        h('div', { class: 'figures' },
          h('div', { class: 'figure' }, statusV, h('span', { class: 'k', text: 'Chain status' })),
          h('div', { class: 'figure' }, h('span', { class: 'v', text: fmt.int(ov.block_count) }), h('span', { class: 'k', text: 'Blocks' })),
          h('div', { class: 'figure' }, h('span', { class: 'v', text: fmt.int(ov.transaction_count) }), h('span', { class: 'k', text: 'Demo transfers' })),
          h('div', { class: 'figure' }, h('span', { class: 'v', text: fmt.int(ov.account_count) }), h('span', { class: 'k', text: 'Demo accounts' })),
          h('div', { class: 'figure' }, h('span', { class: 'v', text: fmt.int(ov.fixed_supply) }), h('span', { class: 'k', text: 'Fixed educational supply' }))),
        h('div', { class: 'split section' },
          h('div', null, h('h2', { text: 'Recent activity' }),
            act.entries.length ? h('ul', { class: 'rows' }, act.entries.map(function (e) {
              return h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: EVENT_LABEL[e.event] || e.event }), h('span', { class: 'row-sub', text: summarize(e) })), h('span', { class: 'row-sub', text: fmt.ago(e.ts) })));
            })) : ui.empty('No activity yet', 'Verify the chain or make a demo transfer and it will appear here.'),
            h('p', null, h('a', { href: '#/activity', text: 'See all activity' }))),
          h('div', null, h('h2', { text: 'Explore' }),
            h('ul', { class: 'rows' }, [
              ['#/wallet', 'Wallet concept', 'Demo accounts, balances and a safe way to learn about keys.'],
              ['#/explorer', 'Block explorer', 'Search blocks, read hashes and try a tamper demo.'],
              ['#/guardian', 'AI Guardian', 'Defensive checks and a text inspector. Readable rules, no magic.'],
              ['#/network', 'Network information', 'Block structure, agreement concepts and a node simulation.'],
              ['#/learn', 'Learn', 'Short lessons in English and Urdu, with a live hash demo.'],
              ['#/developer', 'Developer Hub', 'The API, with read-only calls you can try.'],
              ['#/testnet', 'Testnet wallet', 'Read-only wallet connection and a plain-language transaction explainer.'],
              ['#/market', 'Market Lab', 'Learn candles and indicators, and practise paper trading. Education only.']
            ].map(function (x) {
              return h('li', null, h('a', { class: 'row cols', href: x[0] }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: x[1] }), h('span', { class: 'row-sub', text: x[2] })), ui.icon('chev')));
            })))),
        h('p', { class: 'muted small section', text: storageText }));
    });
  }

  /* ======================= WALLET ======================= */
  function pausedWallet() {
    return h('div', null,
      pageHead('Wallet concept', 'Balances and transfers are paused because the ledger failed its integrity check.'),
      h('div', { class: 'panel bad', role: 'alert' },
        h('h2', { text: 'Wallet paused' }),
        h('p', { text: 'The saved blocks no longer match their hashes, so the balances cannot be trusted. Nothing can be sent until the ledger verifies again.' }),
        h('div', { class: 'cluster' }, h('a', { class: 'btn primary', href: '#/explorer', text: 'Find the problem in the explorer' }), h('a', { class: 'btn', href: '#/network', text: 'Reset the demo ledger' }))));
  }

  function wallet(ctx) {
    return ctx.api.accounts().then(function (res) {
      var accts = res.accounts;
      var saved = ui.prefs.get('account', null);
      var sel = accts.filter(function (a) { return a.account_id === saved; })[0] || accts.filter(function (a) { return a.account_id === 'DEMO-ALPHA'; })[0] || accts[0];
      return ctx.api.history(sel.account_id).then(function (hist) {
        var rows = hist.history;

        var nameInput = h('input', { type: 'text', id: 'label', value: sel.label, maxlength: '40', autocomplete: 'off', 'aria-describedby': 'labelHint' });
        var nameErr = h('p', { class: 'error-text', role: 'alert', hidden: true });
        var saveBtn = h('button', { class: 'btn small', type: 'submit', text: 'Save name' });
        var nameForm = h('form', { class: 'stack', novalidate: 'novalidate' },
          h('div', { class: 'field' }, h('label', { for: 'label', text: 'Display name' }), nameInput, h('span', { class: 'hint', id: 'labelHint', text: 'A nickname for this demo account, up to 40 characters.' }), nameErr),
          h('div', { class: 'cluster' }, saveBtn));
        nameForm.addEventListener('submit', function (ev) {
          ev.preventDefault(); nameErr.hidden = true; nameInput.removeAttribute('aria-invalid');
          ui.busy(saveBtn, function () {
            return ctx.api.setLabel(sel.account_id, nameInput.value).then(function () { ui.toast('Name saved.', 'ok'); ctx.rerender(); }, function (e) {
              nameErr.textContent = ui.errorMessage(e); nameErr.hidden = false; nameInput.setAttribute('aria-invalid', 'true'); nameInput.focus();
            });
          });
        });

        var others = accts.filter(function (a) { return a.account_id !== sel.account_id; });
        var recipient = h('select', { id: 'to' }, others.map(function (a) { return h('option', { value: a.account_id, text: a.label + ' (' + a.account_id + ')' }); }));
        var amount = h('input', { type: 'number', id: 'amt', min: '1', step: '1', inputmode: 'numeric', placeholder: 'Whole units, e.g. 25', 'aria-describedby': 'amtHint' });
        var sendErr = h('p', { class: 'error-text', role: 'alert', hidden: true });
        var sendBtn = h('button', { class: 'btn primary', type: 'submit', text: 'Send demo units' });
        var sendForm = h('form', { class: 'stack', novalidate: 'novalidate' },
          h('div', { class: 'form-grid' },
            h('div', { class: 'field' }, h('label', { for: 'to', text: 'To' }), recipient),
            h('div', { class: 'field' }, h('label', { for: 'amt', text: 'Amount' }), amount, h('span', { class: 'hint', id: 'amtHint', text: 'Available: ' + fmt.int(sel.balance) + ' units' }))),
          sendErr, h('div', { class: 'cluster' }, sendBtn));
        sendForm.addEventListener('submit', function (ev) {
          ev.preventDefault(); sendErr.hidden = true; amount.removeAttribute('aria-invalid');
          var raw = amount.value.trim(), n = Number(raw), problem = null;
          if (!raw) problem = 'Enter an amount.';
          else if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n)) problem = 'Amount must be a whole number such as 25.';
          else if (n < 1) problem = 'Amount must be at least 1.';
          else if (n > sel.balance) problem = 'This account only has ' + fmt.int(sel.balance) + ' units.';
          if (problem) { sendErr.textContent = problem; sendErr.hidden = false; amount.setAttribute('aria-invalid', 'true'); amount.focus(); return; }
          ui.busy(sendBtn, function () {
            return ctx.api.transfer(sel.account_id, recipient.value, n).then(function (out) {
              ui.toast('Sent ' + fmt.int(n) + ' demo units to ' + accountName(accts, recipient.value) + '. Block ' + out.block_height + ' was added.', 'ok'); ctx.rerender();
            }, function (e) { sendErr.textContent = ui.errorMessage(e); sendErr.hidden = false; amount.setAttribute('aria-invalid', 'true'); });
          });
        });

        var acctList = h('div', { class: 'acct-list', role: 'group', 'aria-label': 'Demo accounts' }, accts.map(function (a) {
          return h('button', { class: 'acct', type: 'button', 'aria-pressed': a.account_id === sel.account_id ? 'true' : 'false', onclick: function () { ui.prefs.set('account', a.account_id); ctx.rerender(); } },
            h('span', { class: 'row-title', text: a.label }), h('span', { class: 'amount', text: fmt.int(a.balance) }), h('span', { class: 'row-sub mono', text: a.account_id }), h('span', { class: 'row-sub', text: 'units' }));
        }));

        return h('div', null,
          pageHead('Wallet concept', 'A safe place to see how accounts, balances and transfers look. Everything here is demo data. No keys are created and no money moves.'),
          h('div', { class: 'split' },
            h('div', { class: 'stack' },
              h('section', { 'aria-labelledby': 'selName' },
                h('p', { class: 'muted small', text: 'Selected demo account' }),
                h('h2', { id: 'selName', text: sel.label }),
                h('p', { class: 'hash', text: sel.account_id }),
                h('p', { class: 'balance' }, fmt.int(sel.balance), h('small', { text: 'DEMO UNITS' }))),
              h('section', { class: 'section' }, h('h2', { text: 'Send demo units' }), h('p', { class: 'sub', text: 'Moves demo units to another demo account and adds a block to the sample ledger.' }), sendForm),
              h('section', { class: 'section' }, h('h2', { text: 'History' }),
                rows.length ? h('ul', { class: 'rows' }, rows.map(function (t) {
                  var other = t.direction === 'out' ? t.recipient : t.sender;
                  return h('li', null, h('button', { class: 'row cols', type: 'button', 'aria-label': (t.direction === 'out' ? 'Sent ' : 'Received ') + fmt.int(t.amount) + ' units, open block ' + t.block_height, onclick: function () { showBlock(ctx, t.block_height).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); } },
                    h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: (t.direction === 'out' ? 'Sent to ' : 'Received from ') + accountName(accts, other) }), h('span', { class: 'row-sub', text: 'Block ' + t.block_height + ' · ' + fmt.short(t.demo_transaction_id) })),
                    h('span', { class: 'amount ' + t.direction, text: (t.direction === 'out' ? '−' : '+') + fmt.int(t.amount) })));
                })) : ui.empty('No transfers for this account yet', 'Send some demo units above, or open Overview and choose Create sample activity.'))),
            h('div', { class: 'stack' },
              h('section', { 'aria-labelledby': 'acctsH' }, h('h2', { id: 'acctsH', text: 'Demo accounts' }), h('p', { class: 'sub', text: 'Choose an account to view it.' }), acctList),
              h('section', { class: 'section' }, h('h2', { text: 'Assets' }),
                h('ul', { class: 'rows' }, h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'DMD demo unit' }), h('span', { class: 'row-sub', text: 'Educational unit with no market value' })), h('span', { class: 'amount', text: fmt.int(sel.balance) })))),
                h('p', { class: 'muted small', text: 'No other assets exist here. Prices, charts and market data are intentionally not shown.' })),
              h('section', { class: 'section' }, h('h2', { text: 'Profile' }), nameForm,
                h('p', { class: 'muted small', text: 'Sign-in, recovery and real profiles are not part of this prototype.' })))),
          section('How real wallets stay safe', 'Short, plain explanations. This prototype does none of these things on purpose.',
            h('div', { class: 'stack' },
              h('details', null, h('summary', { text: 'Public address and private key' }), h('div', { class: 'body' },
                h('p', { text: 'A public address is like an account number: you can share it so others can send you something. A private key is the secret that proves you may spend from that account. Whoever holds the key controls the funds.' }),
                h('p', { text: 'Here, account names such as DEMO-ALPHA are plain labels. They are not addresses and there is no key behind them.' }))),
              h('details', null, h('summary', { text: 'Recovery phrases' }), h('div', { class: 'body' },
                h('p', { text: 'A recovery phrase is a list of words that can rebuild a wallet. Never type it into a website, chat or form, and never share it, even with someone who says they are support.' }))),
              h('details', null, h('summary', { text: 'Signing and confirming' }), h('div', { class: 'body' },
                h('p', { text: 'Real wallets sign each transaction with the private key and show you what you are approving first. This demo does not sign anything, so it cannot prove who made a transfer.' }))),
              h('details', null, h('summary', { text: 'Habits worth building now' }), h('div', { class: 'body' },
                h('p', { text: 'Check the full web address before you sign in. Use a different password for every service. Turn on two-step sign-in. Ask a trusted adult before you send money or share personal details. Treat guaranteed-profit promises as a warning.' })))))
        );
      });
    }, function (e) {
      if (/integrity/i.test(ui.errorMessage(e))) return pausedWallet();
      throw e;
    });
  }

  /* ======================= EXPLORER ======================= */
  function explorer(ctx) {
    return Promise.all([ctx.api.overview(), ctx.api.blocks(20, 0).catch(function (e) { return { error: e }; })]).then(function (r) {
      var ov = r[0], first = r[1];
      var loaded = first.error ? [] : first.blocks.slice();
      var total = first.error ? 0 : first.total;
      var listEl = h('ul', { class: 'rows' });
      var moreWrap = h('div', { class: 'cluster' });
      var resultBox = h('div', { 'aria-live': 'polite' });
      var tamperBox = h('div', { 'aria-live': 'polite' });
      var statusBox = h('div', { 'aria-live': 'polite' });

      function row(b) {
        return h('li', null, h('button', { class: 'row blk', type: 'button', 'aria-label': 'Open block ' + b.height, onclick: function () { showBlock(ctx, b.height).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); } },
          h('span', { class: 'row-title', text: '#' + b.height }),
          h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: b.height === 0 ? 'Genesis block' : 'Block ' + b.height }),
            h('span', { class: 'row-sub' }, h('code', { text: fmt.short(b.block_hash) }), ' · links to ', h('code', { text: b.height === 0 ? 'none' : fmt.short(b.previous_hash) }), ' · ' + b.transfer_count + (b.transfer_count === 1 ? ' transfer' : ' transfers'))),
          ui.icon('chev')));
      }
      function paint() {
        listEl.replaceChildren.apply(listEl, loaded.map(row));
        moreWrap.replaceChildren();
        if (loaded.length < total) {
          var more = h('button', { class: 'btn', type: 'button', text: 'Load older blocks' });
          more.addEventListener('click', function () {
            ui.busy(more, function () { return ctx.api.blocks(20, loaded.length).then(function (res) { loaded = loaded.concat(res.blocks); total = res.total; paint(); }); });
          });
          moreWrap.appendChild(more);
        }
      }
      paint();

      var q = h('input', { type: 'search', id: 'q', placeholder: 'Block number, hash, transfer ID or account', maxlength: '64', autocomplete: 'off', 'aria-describedby': 'qHint' });
      var searchBtn = h('button', { class: 'btn primary', type: 'submit', text: 'Search' });
      var searchForm = h('form', { class: 'stack', role: 'search', novalidate: 'novalidate' },
        h('div', { class: 'field' }, h('label', { for: 'q', text: 'Search the sample ledger' }), q, h('span', { class: 'hint', id: 'qHint', text: 'A block number such as 3, the first characters of a hash (at least 4), a transfer ID (at least 6), or an account like DEMO-ALPHA.' })),
        h('div', { class: 'cluster' }, searchBtn));
      searchForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        ui.busy(searchBtn, function () {
          return ctx.api.search(q.value).then(function (res) {
            if (!res.query) { resultBox.replaceChildren(ui.empty('Type something to search', 'Try 1 for the first transfer block, or DEMO-ALPHA for an account.')); return; }
            if (!res.results.length) { resultBox.replaceChildren(ui.empty('No match for “' + res.query + '”', 'Check the spelling, or use more characters of a hash. Only this local sample ledger is searched.')); return; }
            resultBox.replaceChildren(h('ul', { class: 'rows' }, res.results.map(function (x) {
              if (x.type === 'block') return h('li', null, h('button', { class: 'row cols', type: 'button', onclick: function () { showBlock(ctx, x.data.height).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); } },
                h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'Block ' + x.data.height }), h('span', { class: 'row-sub mono', text: fmt.short(x.data.block_hash) })), ui.icon('chev')));
              if (x.type === 'transaction') return h('li', null, h('button', { class: 'row cols', type: 'button', onclick: function () { showBlock(ctx, x.data.block_height).catch(function (e) { ui.toast(ui.errorMessage(e), 'fail'); }); } },
                h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'Transfer: ' + x.data.sender + ' to ' + x.data.recipient }), h('span', { class: 'row-sub', text: fmt.int(x.data.amount) + ' units · in block ' + x.data.block_height })), ui.icon('chev')));
              return h('li', null, h('button', { class: 'row cols', type: 'button', onclick: function () { ui.prefs.set('account', x.data.account_id); ctx.go('#/wallet'); } },
                h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'Account ' + x.data.account_id }), h('span', { class: 'row-sub', text: fmt.int(x.data.balance) + ' demo units · open in wallet' })), ui.icon('chev')));
            })));
          }, function (e) { resultBox.replaceChildren(h('p', { class: 'error-text', role: 'alert', text: ui.errorMessage(e) })); });
        });
      });

      var verifyBtn = h('button', { class: 'btn primary', type: 'button', text: 'Verify the chain' });
      verifyBtn.addEventListener('click', function () {
        ui.busy(verifyBtn, function () {
          return ctx.api.verify().then(function (rep) {
            statusBox.replaceChildren(rep.ok
              ? h('div', { class: 'panel good' }, h('h3', { text: 'Chain verified' }), h('p', { class: 'muted', text: 'Every block was recomputed from the starting balances. All ' + rep.block_count + ' hashes and links matched.' }))
              : h('div', { class: 'panel bad', role: 'alert' }, h('h3', { text: 'Verification failed' }), h('p', { text: 'First problem at block ' + (rep.first_bad_height === null ? '(whole ledger)' : rep.first_bad_height) + ': ' + rep.reason })));
          });
        });
      });
      var tamperBtn = h('button', { class: 'btn', type: 'button', text: 'Try a tamper demo' });
      tamperBtn.addEventListener('click', function () {
        ui.busy(tamperBtn, function () {
          return ctx.api.tamperDemo().then(function (d) {
            tamperBox.replaceChildren(h('div', { class: d.report.ok ? 'panel bad' : 'panel good' },
              h('h3', { text: d.report.ok ? 'The edit was not detected' : 'The edit was caught' }),
              h('p', { text: 'We changed block ' + d.change.height + ' (' + d.change.field + ': ' + d.change.from + ' to ' + d.change.to + ') on a copy.' }),
              h('p', { text: d.report.ok ? 'Verification passed on the edited copy. That should never happen.' : 'Verification failed at block ' + d.report.first_bad_height + ': ' + d.report.reason }),
              h('p', { class: 'muted small', text: d.note })));
          });
        });
      });

      return h('div', null,
        pageHead('Block explorer', 'Browse the blocks of the local sample ledger. Hashes are real SHA-256 values, but this is not a public blockchain.'),
        h('div', { class: 'cluster' }, ui.badge('Sample data', 'warn'), verdictBadge(ov.verified), ui.badge(fmt.int(ov.block_count) + ' blocks', 'plain')),
        section('Search', null, searchForm, resultBox),
        section('Check the ledger', 'Verifying replays every transfer from the starting balances and compares each stored hash.',
          h('div', { class: 'cluster' }, verifyBtn, tamperBtn), statusBox, tamperBox),
        section('Blocks', 'Newest first. Each block points back to the one before it.',
          first.error ? h('div', { class: 'panel bad', role: 'alert' }, h('h3', { text: 'Blocks could not be listed' }), h('p', { class: 'muted', text: ui.errorMessage(first.error) + ' The stored data may have been edited. Use Verify to see where.' }))
            : (loaded.length ? [listEl, moreWrap] : ui.empty('No blocks yet', 'The genesis block should always exist. Reset the demo ledger from the Network page if this looks wrong.')))
      );
    });
  }

  /* ======================= AI GUARDIAN ======================= */
  var CHECKLIST = [
    'I never type a recovery phrase or private key into a website, chat or form.',
    'I read the full web address before I sign in.',
    'I use a different password for every service.',
    'I turn on two-step sign-in wherever it is offered.',
    'I keep my phone and its apps updated.',
    'I ask a trusted adult before I send money or share personal details.',
    'I treat promises of guaranteed profit as a warning sign.',
    'I lock my phone and sign out on shared devices.'
  ];
  var EXAMPLES = [
    ['Link to a raw address', 'Claim your free reward now: http://192.168.4.7/login'],
    ['Script in text', '<img src=x onerror=alert(1)>'],
    ['Safe text', 'Please send 5 demo units to the Beta wallet.']
  ];
  function sevBadge(s) { return ui.badge(s, s === 'high' ? 'fail' : s === 'medium' ? 'warn' : ''); }

  function guardian(ctx) {
    var checksBox = h('div', { 'aria-live': 'polite' });
    var inspectBox = h('div', { 'aria-live': 'polite' });
    var runBtn = h('button', { class: 'btn primary', type: 'button', text: 'Run self-checks' });
    runBtn.addEventListener('click', function () {
      ui.busy(runBtn, function () {
        return ctx.api.guardianChecks().then(function (res) {
          var s = res.summary;
          checksBox.replaceChildren(
            h('p', { class: 'cluster' }, ui.badge(s.pass + ' passed', 'ok'), s.warn ? ui.badge(s.warn + ' warnings', 'warn') : null, s.fail ? ui.badge(s.fail + ' failed', 'fail') : null),
            h('div', null, res.checks.map(function (c) {
              return h('div', { class: 'check' }, ui.badge(c.status === 'pass' ? 'Pass' : c.status === 'warn' ? 'Warning' : 'Fail', c.status === 'pass' ? 'ok' : c.status === 'warn' ? 'warn' : 'fail'),
                h('div', null, h('h3', { text: c.title }), h('p', { class: 'muted small', text: c.evidence })),
                h('details', null, h('summary', { text: 'What this checks and what it cannot' }), h('div', { class: 'body' }, h('p', null, h('strong', { text: 'Covers: ' }), c.covers || '-'), h('p', null, h('strong', { text: 'Does not cover: ' }), c.limits || '-'))));
            })),
            h('details', null, h('summary', { text: 'What Guardian does not check at all' }), h('div', { class: 'body' }, h('ul', null, res.not_checked.map(function (t) { return h('li', { text: t }); })))),
            h('p', { class: 'callout warn small', text: res.disclaimer }));
        });
      });
    });

    var ta = h('textarea', { id: 'insp', maxlength: '4000', placeholder: 'Paste a message, link or form value to inspect', 'aria-describedby': 'inspHint', spellcheck: 'false' });
    var inspBtn = h('button', { class: 'btn primary', type: 'button', text: 'Inspect text' });
    function inspect() {
      return ui.busy(inspBtn, function () {
        return ctx.api.guardianInspect(ta.value).then(function (res) {
          var label = res.verdict === 'high_risk' ? 'High risk patterns found' : res.verdict === 'review' ? 'Worth a second look' : 'No findings';
          inspectBox.replaceChildren(
            h('div', { class: 'panel ' + (res.verdict === 'no_findings' ? 'good' : res.verdict === 'high_risk' ? 'bad' : 'quiet') },
              h('h3', { text: label }), h('p', { class: 'muted small', text: res.rules_applied + ' rules applied to ' + fmt.int(res.length) + ' characters. ' + res.disclaimer })),
            res.findings.length ? h('div', null, res.findings.map(function (f) {
              return h('div', { class: 'finding' }, h('div', { class: 'cluster' }, sevBadge(f.severity), h('h3', { text: f.title })), h('p', { class: 'muted', text: f.explanation }),
                f.excerpt ? h('p', { class: 'small' }, 'Matched: ', h('code', { text: f.excerpt })) : null);
            })) : null);
        });
      });
    }
    inspBtn.addEventListener('click', inspect);

    var ticks = ui.prefs.get('checklist', []);
    var bar = h('span'), pct = h('p', { class: 'muted small' });
    function paintProgress() { var n = ticks.filter(Boolean).length; bar.style.setProperty('width', Math.round(100 * n / CHECKLIST.length) + '%'); pct.textContent = n + ' of ' + CHECKLIST.length + ' habits ticked'; }
    var list = h('ul', { class: 'checklist' }, CHECKLIST.map(function (text, i) {
      var cb = h('input', { type: 'checkbox', checked: !!ticks[i] });
      cb.addEventListener('change', function () { ticks[i] = cb.checked; ui.prefs.set('checklist', ticks); paintProgress(); });
      return h('li', null, h('label', null, cb, h('span', { text: text })));
    }));
    paintProgress();

    return Promise.resolve(h('div', null,
      pageHead('AI Guardian', 'Defensive security education. Guardian is a set of readable local rules and real self-checks. It is not artificial intelligence, it cannot make anything unhackable, and it never touches funds.'),
      section('Self-checks', 'Runs real tests on this app\'s own data and settings, and tells you what each test can and cannot show.', h('div', { class: 'cluster' }, runBtn), checksBox),
      section('Inspect text', 'Paste anything suspicious to see which simple warning patterns it matches. The text stays in this app and is never saved; only rule names go in the activity log.',
        h('div', { class: 'stack' },
          h('div', { class: 'field' }, h('label', { for: 'insp', text: 'Text to inspect' }), ta, h('span', { class: 'hint', id: 'inspHint', text: 'Up to 4,000 characters. Secrets that match are hidden in the result.' })),
          h('div', { class: 'cluster' }, inspBtn, EXAMPLES.map(function (ex) { return h('button', { class: 'btn small', type: 'button', onclick: function () { ta.value = ex[1]; inspect(); }, text: 'Try: ' + ex[0] }); })),
          inspectBox)),
      section('Your safe habits', 'Tick the ones you already do. Your ticks are remembered on this device only.', h('div', { class: 'progress', role: 'presentation' }, bar), pct, list),
      section('Before you close this tab', null, h('ul', { class: 'checklist' },
        ['Sign out of any real service you opened in this browser.', 'Do not leave real secrets in notes or screenshots.', 'If you shared a device, clear its site data when you are done.'].map(function (t) { return h('li', null, h('p', { class: 'small', text: t })); }))),
      section('Safe setup for this prototype', null, h('ul', { class: 'checklist' },
        ['Keep the local server on 127.0.0.1 (the default) so only this device can reach it.', 'Do not host this demo publicly or ask anyone for real money, keys or personal details through it.', 'Back up the data file only if you want to keep your demo ledger.', 'Treat any “no findings” result as “these rules did not match”, never as proof of safety.'].map(function (t) { return h('li', null, h('p', { class: 'small', text: t })); })))
    ));
  }

  /* ======================= ACTIVITY ======================= */
  function activity(ctx) {
    var state = { category: '', q: '' };
    var listBox = h('div', { 'aria-live': 'polite' });
    var auditBox = h('span');
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by type' });
    var search = h('input', { type: 'search', id: 'aq', placeholder: 'Search events', maxlength: '64', autocomplete: 'off' });
    var timer = null;

    function chip(value, label) {
      var b = h('button', { class: 'chip', type: 'button', 'aria-pressed': state.category === value ? 'true' : 'false', text: label });
      b.addEventListener('click', function () { state.category = value; paintChips(); load(); });
      return b;
    }
    function paintChips() {
      chips.replaceChildren.apply(chips, [chip('', 'All')].concat(E.CATEGORIES.map(function (c) { return chip(c, CATEGORY_LABEL[c]); })));
    }
    function load() {
      listBox.replaceChildren(h('div', { class: 'skel line', 'aria-hidden': 'true' }), h('div', { class: 'skel line', 'aria-hidden': 'true' }));
      return ctx.api.activity({ category: state.category, q: state.q, limit: 100 }).then(function (res) {
        auditBox.replaceChildren(res.audit.ok ? ui.badge('Log chain intact (' + res.audit.count + ' entries)', 'ok') : ui.badge('Log chain broken at entry ' + res.audit.first_bad_seq, 'fail'));
        if (!res.entries.length) { listBox.replaceChildren(ui.empty('Nothing matches', state.category || state.q ? 'Choose All or clear the search to see every event.' : 'Verify the chain or make a demo transfer and it will show up here.')); return; }
        listBox.replaceChildren(h('p', { class: 'muted small', text: 'Showing ' + res.entries.length + ' of the most recent events, newest first.' }), h('ul', { class: 'rows' }, res.entries.map(function (e) {
          return h('li', null, h('div', { class: 'row cols' },
            h('div', { class: 'row-main' }, h('div', { class: 'cluster' }, h('span', { class: 'row-title', text: EVENT_LABEL[e.event] || e.event }), ui.badge(CATEGORY_LABEL[e.category] || e.category, e.category === 'error' ? 'fail' : 'plain')),
              h('span', { class: 'row-sub', text: summarize(e) }), h('span', { class: 'row-sub' }, fmt.time(e.ts) + ' · entry ' + e.seq + ' · ', h('code', { text: fmt.short(e.entry_hash) }))),
            null));
        })));
      }, function (e) { listBox.replaceChildren(ui.errorState(ui.errorMessage(e), load)); });
    }
    search.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { state.q = search.value; load(); }, 250); });
    paintChips();
    load();
    return Promise.resolve(h('div', null,
      pageHead('Activity', 'Every demo transfer, integrity check and Guardian run is written to a tamper-evident log. Each entry stores the hash of the one before it.'),
      h('div', { class: 'cluster' }, auditBox),
      section('Filter', null, chips, h('div', { class: 'field' }, h('label', { for: 'aq', class: 'sr', text: 'Search events' }), search)),
      h('section', { class: 'section' }, listBox),
      h('p', { class: 'muted small', text: 'Limit: deleting the newest entries cannot be detected without a copy of the latest hash kept somewhere else.' })));
  }

  /* ======================= NETWORK ======================= */
  function network(ctx) {
    return Promise.all([ctx.api.overview(), ctx.api.blocks(1, 0).catch(function () { return null; }), ctx.api.activity({ category: 'validation', limit: 1 }).catch(function () { return { entries: [] }; })]).then(function (r) {
      var ov = r[0], latest = r[1] && r[1].blocks[0], lastCheck = r[2].entries.filter(function (e) { return e.event === 'verify_run'; })[0];
      var simBox = h('div', { 'aria-live': 'polite' });
      function runSim(tamper, btn) {
        ui.busy(btn, function () {
          return ctx.api.simulate(tamper).then(function (res) {
            simBox.replaceChildren(
              h('p', { class: 'cluster' }, res.all_agree ? ui.badge('All 3 simulated nodes agree', 'ok') : ui.badge(res.in_sync + ' of ' + res.total + ' agree', 'warn'), ui.badge('Simulation', 'warn')),
              h('div', { class: 'nodes' }, res.nodes.map(function (n) {
                return h('div', { class: 'node' + (n.verified ? '' : ' rejected') }, h('h3', { text: n.name }), ui.badge(n.verified ? 'In sync' : 'Rejected the chain', n.verified ? 'ok' : 'fail'),
                  h('p', { class: 'small muted' }, 'Height ' + n.height + ' · head ', h('code', { text: fmt.short(n.head_hash) })), n.reason ? h('p', { class: 'small', text: n.reason }) : null);
              })),
              res.tampered ? h('p', { class: 'small', text: 'We edited ' + res.tampered.field + ' in block ' + res.tampered.height + ' on one copy (' + res.tampered.from + ' to ' + res.tampered.to + '). Its checks fail, so honest nodes would refuse it.' }) : null,
              h('p', { class: 'callout warn small', text: res.note }));
          });
        });
      }
      var runBtn = h('button', { class: 'btn primary', type: 'button', text: 'Run simulation' });
      var badBtn = h('button', { class: 'btn', type: 'button', text: 'Edit one node, then run' });
      runBtn.addEventListener('click', function () { runSim(false, runBtn); });
      badBtn.addEventListener('click', function () { runSim(true, badBtn); });

      var resetBtn = h('button', { class: 'btn danger', type: 'button', text: 'Reset demo ledger' });
      resetBtn.addEventListener('click', function () {
        if (!root.confirm('Erase all demo blocks and start again? This only affects demo data.')) return;
        ui.busy(resetBtn, function () { return ctx.api.reset('RESET').then(function () { ui.toast('Demo ledger reset to a fresh genesis block.', 'ok'); ctx.rerender(); }); });
      });

      function indicator(title, ok, text) {
        return h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: title }), h('span', { class: 'row-sub', text: text })), ok === null ? ui.badge('None', 'plain') : (ok ? ui.badge('Pass', 'ok') : ui.badge('Fail', 'fail'))));
      }
      return h('div', null,
        pageHead('Network information', 'How the pieces of a ledger network fit together, and which parts this prototype really implements.'),
        section('Health, from tests that ran just now', 'These come from real checks on local data, not from a live network.',
          h('ul', { class: 'rows' },
            indicator('Chain replays correctly', ov.verified, fmt.int(ov.block_count) + ' blocks recomputed from the starting balances'),
            indicator('Activity log chain intact', ov.audit.ok, fmt.int(ov.audit.count) + ' entries checked'),
            indicator('Saved data', ov.mode === 'server' ? true : ov.storage === 'localStorage', ov.mode === 'server' ? 'Local SQLite file' : (ov.storage === 'localStorage' ? 'This browser only' : 'Memory only, lost when the page closes')),
            indicator('Connected peers', null, 'There is no peer network, so the count is zero'),
            indicator('Last manual check', lastCheck ? !!lastCheck.detail.ok : null, lastCheck ? fmt.time(lastCheck.ts) : 'You have not run one in this session'))),
        section('Anatomy of a block', latest ? 'These are the real values of the latest block.' : null,
          h('dl', { class: 'anatomy' },
            h('div', null, h('dt', { text: 'height' }), h('dd', { text: latest ? String(latest.height) : 'Position in the chain, starting at 0.' })),
            h('div', null, h('dt', { text: 'previous_hash' }), h('dd', { text: latest ? latest.previous_hash : 'The hash of the block before. This is the link that forms the chain.' })),
            h('div', null, h('dt', { text: 'transfers' }), h('dd', { text: latest ? latest.transfer_count + ' in this block (this prototype allows exactly one per block)' : 'Who sent how many demo units to whom.' })),
            h('div', null, h('dt', { text: 'state_hash' }), h('dd', { text: latest ? latest.state_hash : 'A hash of every balance after the block.' })),
            h('div', null, h('dt', { text: 'block_hash' }), h('dd', { text: latest ? latest.block_hash : 'SHA-256 of the four fields above.' }))),
          h('p', { class: 'muted small', text: 'Change one character in any field and block_hash no longer matches, and every later block\'s previous_hash breaks too.' })),
        section('How a network agrees', 'Concepts only. None of these are implemented here.',
          h('ul', { class: 'rows' },
            h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'This prototype: one writer' }), h('span', { class: 'row-sub', text: 'One program on one device adds blocks. There is nothing to agree on, which is why it is not a blockchain network.' })))),
            h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'Proof of work' }), h('span', { class: 'row-sub', text: 'Many computers race to solve a hard puzzle; the longest valid chain wins. It is hard to rewrite but uses a lot of energy.' })))),
            h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'Proof of stake and voting' }), h('span', { class: 'row-sub', text: 'Validators lock up value and vote on blocks. Security depends on having many independent validators.' })))),
            h('li', null, h('div', { class: 'row cols' }, h('div', { class: 'row-main' }, h('span', { class: 'row-title', text: 'What is missing here' }), h('span', { class: 'row-sub', text: 'Signatures, peer-to-peer messaging, fees, validator rules and independent security review. A hash chain alone is not a production blockchain.' })))))),
        section('Node simulation', 'Three simulated nodes replay a copy of the same chain inside this one app. They are not separate computers.',
          h('div', { class: 'cluster' }, runBtn, badBtn), simBox),
        section('Demo data', 'Starting over is safe. It only erases the sample ledger and its saved blocks.', h('div', { class: 'cluster' }, resetBtn)));
    });
  }


  /* ======================= LEARN (English and Urdu) ======================= */
  var LESSONS = [
    { id: 'ledger',
      en: ['What is a ledger?', 'A ledger is a list of records, like a notebook that says who gave what to whom. In this project every entry moves demo units from one demo account to another.'],
      ur: ['لیجر کیا ہے؟', 'لیجر ریکارڈوں کی فہرست ہے، جیسے ایک کاپی جس میں لکھا ہو کہ کس نے کسے کیا دیا۔ اس پروجیکٹ میں ہر اندراج ایک ڈیمو اکاؤنٹ سے دوسرے ڈیمو اکاؤنٹ میں ڈیمو یونٹس منتقل کرتا ہے۔'] },
    { id: 'hash',
      en: ['What is a hash?', 'A hash is a fingerprint of data. The same text always gives the same fingerprint, and changing even one letter gives a completely different one. Try it below.'],
      ur: ['ہیش کیا ہے؟', 'ہیش ڈیٹا کی انگلی کے نشان جیسا ہے۔ ایک ہی متن ہمیشہ ایک ہی نشان دیتا ہے، اور صرف ایک حرف بدلنے سے بھی بالکل مختلف نشان بن جاتا ہے۔ نیچے آزما کر دیکھیں۔'] },
    { id: 'chain',
      en: ['Why is it called a chain?', 'Each block stores the fingerprint of the block before it. Change an old block and its fingerprint changes, so the next block no longer matches, and the break carries all the way along the chain.'],
      ur: ['اسے زنجیر کیوں کہتے ہیں؟', 'ہر بلاک اپنے سے پہلے بلاک کا نشان محفوظ رکھتا ہے۔ پرانا بلاک بدلیں تو اس کا نشان بدل جاتا ہے، اگلا بلاک اس سے میل نہیں کھاتا، اور یہ ٹوٹ پھوٹ آگے تک پھیل جاتی ہے۔'] },
    { id: 'keys',
      en: ['Addresses and keys', 'A public address is like an account number you can share. A private key is the secret that lets someone spend. Never share a private key or recovery phrase with anyone, for any reason. This app never asks for one.'],
      ur: ['ایڈریس اور چابیاں', 'پبلک ایڈریس اکاؤنٹ نمبر جیسا ہے جو آپ دوسروں کو دے سکتے ہیں۔ پرائیویٹ کی وہ راز ہے جس سے خرچ کرنے کا اختیار ملتا ہے۔ پرائیویٹ کی یا ریکوری فریز کسی کو، کسی بھی وجہ سے، کبھی نہ بتائیں۔ یہ ایپ ان میں سے کچھ نہیں مانگتی۔'] },
    { id: 'scams',
      en: ['Spotting scams', 'Promises of guaranteed profit, pressure to hurry, and requests for your secret words are warning signs. A real project never needs your recovery phrase. Slow down and check through an official channel.'],
      ur: ['دھوکے کی پہچان', 'یقینی منافع کے وعدے، جلدی کا دباؤ اور آپ کے خفیہ الفاظ مانگنا خطرے کی نشانیاں ہیں۔ کسی اصلی پروجیکٹ کو آپ کے ریکوری فریز کی کبھی ضرورت نہیں ہوتی۔ رک کر کسی سرکاری ذریعے سے تصدیق کریں۔'] },
    { id: 'testnet',
      en: ['Testnet and mainnet', 'A testnet is a practice network where tokens have no value. A mainnet holds real value, so mistakes cost real money. People who are learning should stay on a testnet.'],
      ur: ['ٹیسٹ نیٹ اور مین نیٹ', 'ٹیسٹ نیٹ مشق کا نیٹ ورک ہے جہاں ٹوکن کی کوئی قدر نہیں ہوتی۔ مین نیٹ میں اصلی قدر ہوتی ہے، اس لیے غلطی کا نقصان اصلی ہوتا ہے۔ سیکھنے والوں کو ٹیسٹ نیٹ پر ہی رہنا چاہیے۔'] },
    { id: 'notdmd',
      en: ['What DMD units are here', 'In this project DMD units are demo numbers. They are not money, not an investment, and they have no price. Nobody should be asked to pay for them.'],
      ur: ['یہاں DMD یونٹس کیا ہیں', 'اس پروجیکٹ میں DMD یونٹس صرف ڈیمو اعداد ہیں۔ یہ پیسہ نہیں، سرمایہ کاری نہیں، اور ان کی کوئی قیمت نہیں۔ کسی سے ان کے بدلے پیسے نہیں مانگنے چاہییں۔'] }
  ];
  var UI_TEXT = {
    en: { title: 'Learn', lede: 'Short lessons about how a ledger works and how to stay safe. Switch the language any time.', hashH: 'Try a hash', hashLabel: 'Text', out1: 'Fingerprint (SHA-256)', out2: 'Same text with the last letter changed', differ: function (n) { return n + ' of 64 characters are different.'; } },
    ur: { title: 'سیکھیں', lede: 'لیجر کیسے کام کرتا ہے اور محفوظ کیسے رہا جائے، اس پر مختصر اسباق۔ زبان کسی بھی وقت بدل سکتے ہیں۔', hashH: 'ہیش آزمائیں', hashLabel: 'متن', out1: 'نشان (SHA-256)', out2: 'وہی متن، آخری حرف بدلا ہوا', differ: function (n) { return '64 میں سے ' + n + ' حروف مختلف ہیں۔'; } }
  };
  function flipLast(text) {
    if (!text) return text;
    var last = text.slice(-1), other = last === last.toUpperCase() && last !== last.toLowerCase() ? last.toLowerCase() : (last.toUpperCase() !== last ? last.toUpperCase() : last + '!');
    return text.slice(0, -1) + other;
  }

  function learn(ctx) {
    var lang = ui.prefs.get('lang', 'en') === 'ur' ? 'ur' : 'en';
    var wrap = h('div');
    function paint() {
      var T = UI_TEXT[lang], rtl = lang === 'ur';
      var input = h('input', { type: 'text', id: 'hashIn', value: 'MDIMER', maxlength: '200', autocomplete: 'off', spellcheck: 'false' });
      var out1 = h('code', { class: 'hash', id: 'hashOut1' }), out2 = h('code', { class: 'hash', id: 'hashOut2' }), diff = h('p', { class: 'small muted', id: 'hashDiff', 'aria-live': 'polite' });
      function update() {
        var a = DMD.sha256Hex(input.value), b = DMD.sha256Hex(flipLast(input.value)), n = 0, i;
        for (i = 0; i < 64; i++) if (a[i] !== b[i]) n++;
        out1.textContent = a; out2.textContent = b; diff.textContent = T.differ(n);
      }
      input.addEventListener('input', update);
      var toggle = h('div', { class: 'chips', role: 'group', 'aria-label': 'Language' },
        [['en', 'English'], ['ur', 'اردو']].map(function (x) {
          return h('button', { class: 'chip', type: 'button', lang: x[0], 'aria-pressed': lang === x[0] ? 'true' : 'false', text: x[1], onclick: function () { lang = x[0]; ui.prefs.set('lang', lang); paint(); } });
        }));
      var lessons = h('div', { class: 'lessons', lang: lang, dir: rtl ? 'rtl' : 'ltr' },
        h('h1', { text: T.title }), h('p', { class: 'lede', text: T.lede }),
        LESSONS.map(function (l) {
          var item = h('div', { class: 'lesson', lang: lang }, h('h3', { text: l[lang][0] }), h('p', { text: l[lang][1] }));
          if (l.id === 'hash') {
            item.appendChild(h('div', { class: 'hash-demo' },
              h('h3', { text: T.hashH }),
              h('div', { class: 'field' }, h('label', { for: 'hashIn', text: T.hashLabel }), input),
              h('div', { class: 'kv' }, h('span', { class: 'k', text: T.out1 }), out1),
              h('div', { class: 'kv' }, h('span', { class: 'k', text: T.out2 }), out2), diff));
          }
          return item;
        }));
      wrap.replaceChildren(toggle, lessons);
      update();
    }
    paint();
    return Promise.resolve(wrap);
  }

  /* ======================= DEVELOPER HUB ======================= */
  var ENDPOINTS = [
    ['GET', '/api/overview', 'Chain status, counts and the fixed supply.'],
    ['GET', '/api/accounts', 'Demo accounts and balances.'],
    ['GET', '/api/accounts/{id}/history', 'Transfers for one account, newest first.'],
    ['GET', '/api/blocks?limit=20&offset=0', 'Blocks, newest first. Limit is 1 to 100.'],
    ['GET', '/api/blocks/{height}', 'One block with its transfers and demo IDs.'],
    ['GET', '/api/search?q=', 'Find a block, transfer or account.'],
    ['GET', '/api/activity?category=&q=&limit=', 'The tamper-evident event log.'],
    ['POST', '/api/verify', 'Replay the whole chain and report the first bad block.'],
    ['POST', '/api/transfer', 'Demo transfer. Body: sender, recipient, amount (whole number).'],
    ['POST', '/api/guardian/inspect', 'Check text against the Guardian rules. Body: text.'],
    ['POST', '/api/guardian/checks', 'Run the Guardian self-checks.'],
    ['POST', '/api/network/simulate', 'Simulated nodes. Body: tamper (true or false).']
  ];
  var TRIES = [
    ['Overview', function (api) { return api.overview(); }],
    ['Latest 3 blocks', function (api) { return api.blocks(3, 0); }],
    ['Accounts', function (api) { return api.accounts(); }],
    ['Search for 1', function (api) { return api.search('1'); }]
  ];
  function developer(ctx) {
    var out = h('pre', { class: 'code out', tabindex: '0', 'aria-label': 'Result', hidden: true });
    var status = h('p', { class: 'muted small', 'aria-live': 'polite' });
    var buttons = TRIES.map(function (t) {
      var b = h('button', { class: 'btn small', type: 'button', text: 'Try: ' + t[0] });
      b.addEventListener('click', function () {
        ui.busy(b, function () {
          return t[1](ctx.api).then(function (data) {
            out.hidden = false; out.textContent = JSON.stringify(data, null, 2);
            status.textContent = 'Result from ' + (ctx.api.mode === 'server' ? 'the local server' : 'the in-browser engine') + '. Read-only.';
          });
        });
      });
      return b;
    });
    var origin = ctx.api.mode === 'server' ? root.location.origin : 'http://localhost:8080';
    return Promise.resolve(h('div', null,
      pageHead('Developer Hub', 'The same interface the app uses. It is local-only, has no keys and no accounts, and every result is demo data.'),
      section('Try it', 'These calls only read data. The app also saves nothing when you run them.', h('div', { class: 'cluster' }, buttons), status, out),
      section('Endpoints', 'Available when you run python3 backend/server.py. Errors look like {"error": {"code", "message"}}.',
        h('div', null, ENDPOINTS.map(function (e) { return h('div', { class: 'endpoint' }, h('span', { class: 'm', text: e[0] }), h('code', { text: e[1] }), h('p', { text: e[2] })); }))),
      section('Calling it', 'POST requests need a JSON body, the header X-DMD-Client: web, and a same-origin request. Bodies are limited to 4,096 bytes.',
        h('pre', { class: 'code', tabindex: '0', 'aria-label': 'curl example' },
          'curl ' + origin + '/api/overview\n\ncurl -X POST ' + origin + '/api/transfer \\\n  -H "Content-Type: application/json" \\\n  -H "X-DMD-Client: web" \\\n  -d \'{"sender":"DEMO-ALPHA","recipient":"DEMO-BETA","amount":5}\'')),
      section('Use the engine in a web page', 'The browser engine behind this app is plain JavaScript with no dependencies.',
        h('pre', { class: 'code', tabindex: '0', 'aria-label': 'JavaScript example' },
          '<script src="js/sha256.js"></script>\n<script src="js/guardian-rules.js"></script>\n<script src="js/engine.js"></script>\n<script>\n  const ledger = new DMD.engine.BrowserBackend(DMD.engine.MemoryStore());\n  ledger.transfer("DEMO-ALPHA", "DEMO-BETA", 5);\n  console.log(ledger.overview().verified);\n</script>')),
      h('p', { class: 'muted small section', text: 'There is no SDK package, API key or hosted service. A contract ABI page will be added only after the token contract has been compiled and tested.' })));
  }


  /* ======================= TESTNET WALLET (read-only) AND TRANSACTION EXPLAINER ======================= */
  function testnet(ctx) {
    var C = DMD.chain, wallet = new C.ReadOnlyWallet(root.ethereum);
    var status = h('div', { 'aria-live': 'polite', id: 'walletStatus' }, h('p', { class: 'muted', text: 'Not connected. Connecting only shares your public address and network. It never allows spending.' }));
    var tokenOut = h('div', { 'aria-live': 'polite', id: 'tokenOut' });
    var tokenInput = h('input', { type: 'text', id: 'tokenAddr', placeholder: '0x… (your deployed test token)', autocomplete: 'off', spellcheck: 'false', maxlength: '42' });
    var connectBtn = h('button', { class: 'btn primary', type: 'button', id: 'connectBtn', text: 'Connect wallet (read-only)' });
    var readBtn = h('button', { class: 'btn', type: 'button', id: 'readBtn', text: 'Read token' });

    connectBtn.addEventListener('click', function () {
      ui.busy(connectBtn, function () {
        return wallet.connect().then(function (s) {
          var good = s.chainId === C.BASE_SEPOLIA;
          status.replaceChildren(
            h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Account' }), h('code', { class: 'hash', id: 'acct', text: s.account })),
            h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Network' }), h('span', null, ui.badge(good ? 'Base Sepolia (practice network)' : 'Network ' + s.chainId, good ? 'ok' : 'warn'))),
            good ? null : h('p', { class: 'error-text', role: 'alert', text: 'Switch your wallet to Base Sepolia (84532) before reading a test token. This app is for the practice network only.' }));
        }).catch(function (e) { status.replaceChildren(h('p', { class: 'error-text', role: 'alert', id: 'walletErr', text: ui.errorMessage(e) })); });
      });
    });
    readBtn.addEventListener('click', function () {
      ui.busy(readBtn, function () {
        return wallet.readToken(tokenInput.value.trim(), wallet.account).then(function (t) {
          tokenOut.replaceChildren(
            h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Name and symbol' }), h('span', { id: 'tokName', text: t.name + ' (' + t.symbol + ')' })),
            h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Total supply' }), h('span', { id: 'tokSupply', text: t.totalSupplyText })),
            t.balanceText === null ? null : h('div', { class: 'kv' }, h('span', { class: 'k', text: 'Your balance' }), h('span', { id: 'tokBal', text: t.balanceText })),
            h('p', { class: 'muted small', text: 'Read straight from the contract. Check the address on a block explorer before trusting it.' }));
        }).catch(function (e) { tokenOut.replaceChildren(h('p', { class: 'error-text', role: 'alert', id: 'tokenErr', text: ui.errorMessage(e) })); });
      });
    });

    /* ---- explainer ---- */
    var chainIn = h('input', { type: 'text', id: 'txChain', value: '84532', inputmode: 'numeric', autocomplete: 'off' });
    var toIn = h('input', { type: 'text', id: 'txTo', placeholder: '0x… contract or person', autocomplete: 'off', spellcheck: 'false', maxlength: '42' });
    var valueIn = h('input', { type: 'text', id: 'txValue', value: '0', inputmode: 'numeric', autocomplete: 'off' });
    var dataIn = h('textarea', { id: 'txData', rows: '4', placeholder: '0x095ea7b3…', spellcheck: 'false', maxlength: '4000' });
    var explainOut = h('div', { id: 'explainOut', 'aria-live': 'polite' });
    var explainBtn = h('button', { class: 'btn primary', type: 'button', id: 'explainBtn', text: 'Explain this transaction' });
    explainBtn.addEventListener('click', function () {
      var r = C.explain({ chainId: chainIn.value.trim(), to: toIn.value, value: valueIn.value, data: dataIn.value });
      var badge = r.risk === 'high' ? ui.badge('High risk', 'fail') : r.risk === 'caution' ? ui.badge('Be careful', 'warn') : ui.badge('No known risk found', 'ok');
      explainOut.replaceChildren(h('div', { class: 'panel' + (r.risk === 'high' ? ' bad' : ''), role: r.risk === 'high' ? 'alert' : null },
        h('div', { class: 'cluster' }, h('h3', { id: 'explainTitle', text: r.title }), badge),
        h('p', { id: 'explainPlain', text: r.plain }),
        r.details.length ? h('ul', { class: 'plain-list' }, r.details.map(function (d) { return h('li', { text: d }); })) : null,
        r.warnings.length ? h('div', { id: 'explainWarn' }, r.warnings.map(function (w) { return h('p', { class: w.level === 'high' ? 'error-text' : 'muted', text: (w.level === 'high' ? 'Warning: ' : 'Note: ') + w.text }); })) : null,
        h('p', { class: 'muted small', text: 'These are readable rules, not AI, and they cannot catch every trick. This app never sends the transaction.' })));
    });

    return Promise.resolve(h('div', null,
      pageHead('Testnet wallet', 'Connect your own wallet to read information from the practice network. Nothing here can spend, sign or send.'),
      h('div', { class: 'panel quiet' }, h('p', { text: 'This page never asks for a private key or recovery phrase, and it never asks your wallet to sign or send anything. Those requests are blocked in the code and covered by tests. Use a test wallet that holds no real money.' })),
      section('Connect', 'Uses your browser wallet (an extension or a wallet browser).', h('div', { class: 'cluster' }, connectBtn), status),
      section('Read a test token', 'Paste the address of a token you deployed on Base Sepolia. The app reads its name, supply and your balance.',
        h('div', { class: 'field' }, h('label', { for: 'tokenAddr', text: 'Token contract address' }), tokenInput), h('div', { class: 'cluster' }, readBtn), tokenOut),
      section('Explain a transaction', 'Paste what a site or app asks you to approve and get a plain-language reading and warnings, before you touch your wallet.',
        h('div', { class: 'field' }, h('label', { for: 'txChain', text: 'Network number (Base Sepolia is 84532)' }), chainIn),
        h('div', { class: 'field' }, h('label', { for: 'txTo', text: 'To address' }), toIn),
        h('div', { class: 'field' }, h('label', { for: 'txValue', text: 'Value in wei (usually 0)' }), valueIn),
        h('div', { class: 'field' }, h('label', { for: 'txData', text: 'Data' }), dataIn),
        h('div', { class: 'cluster' }, explainBtn), explainOut)));
  }


  /* ======================= MARKET LAB (education and paper trading only) ======================= */
  function marketLab(ctx) {
    var M = DMD.market, current = null;
    function num(x) { if (x === null || x === undefined || !isFinite(x)) return 'n/a'; var a = Math.abs(x); return Number(x).toFixed(a >= 100 ? 2 : a >= 1 ? 3 : 5); }
    var pair = h('input', { type: 'text', id: 'mkPair', value: 'SAMPLE/USD', maxlength: '20', autocomplete: 'off' });
    var source = h('select', { id: 'mkSource' }, h('option', { value: 'synthetic', text: 'Synthetic sample (not a real market)' }), h('option', { value: 'pasted', text: 'Paste my own candles (CSV)' }));
    var tf = h('select', { id: 'mkTf' }, [[5, '5-minute'], [15, '15-minute'], [60, '1-hour'], [240, '4-hour'], [1440, 'Daily']].map(function (x) { return h('option', { value: String(x[0]), text: x[1] }); }));
    var csv = h('textarea', { id: 'mkCsv', rows: '6', placeholder: 'time,open,high,low,close,volume\n2026-01-01 00:00,100,101,99,100.5,1200', spellcheck: 'false', maxlength: '300000', hidden: true });
    var csvField = h('div', { class: 'field', hidden: true }, h('label', { for: 'mkCsv', text: 'Candles, oldest first. At least 30 rows; 200 or more gives a fuller analysis. Volume is optional.' }), csv);
    source.addEventListener('change', function () { var p = source.value === 'pasted'; csv.hidden = !p; csvField.hidden = !p; });
    var msg = h('p', { class: 'error-text', role: 'alert', id: 'mkErr', hidden: true });
    var out = h('div', { id: 'mkReport', 'aria-live': 'polite' });
    var runBtn = h('button', { class: 'btn primary', type: 'button', id: 'mkRun', text: 'Analyse' });

    function sec(n, title) { var kids = Array.prototype.slice.call(arguments, 2); return h('section', { class: 'rsec' }, h('h3', { text: n + '. ' + title }), kids); }
    function p(t, cls) { return h('p', { class: cls || '', text: t }); }
    function list(items) { return h('ul', { class: 'plain-list' }, items.map(function (t) { return h('li', { text: t }); })); }
    function zoneList(zs, empty) { return zs.length ? list(zs.map(function (z) { return num(z.level) + ' (' + z.touches + ' touch' + (z.touches > 1 ? 'es' : '') + ', ' + (z.confirmed ? 'confirmed by 3 or more reactions' : 'uncertain: fewer than 3 reactions') + ')'; })) : p(empty, 'muted'); }
    function scen(label, s) { return h('div', null, list(s.evidence.length ? s.evidence : ['No supporting signals found.']), p('What would invalidate it: ' + s.invalid), p('Price zones: ' + s.zones), p('Data limits: this uses only the ' + current.length + ' candles provided.', 'muted')); }

    function render(r) {
      var ind = r.indicators;
      return h('div', null,
        h('div', { class: 'panel', role: 'note', id: 'mkData' }, h('strong', { text: r.verified ? 'Verified data' : 'Data not verified' }), p(r.dataStatus)),
        sec(1, 'Asset and trading pair', p(r.pair + ' (' + r.candles + ' candles)')),
        sec(2, 'Price and timestamp', p('Last close in the data: ' + num(r.price) + ' at ' + r.lastTime + '. ' + (r.source === 'synthetic' ? 'This is a synthetic number, not a market price.' : 'Not verified by this app.'))),
        sec(3, 'Market structure', p('Trend reading: ' + r.structure.trend + (r.structure.labels.length ? ' (recent swings: ' + r.structure.labels.join(', ') + ')' : ' (not enough swings yet)') + '.'), r.structure.events.length ? list(r.structure.events) : p('No break of structure or change of character on the last candle.', 'muted')),
        sec(4, 'Candlestick analysis', r.patterns.length ? list(r.patterns.slice(-6).map(function (x) { return 'Candle ' + (x.i + 1) + ': ' + x.name + '. ' + x.note; })) : p('No named pattern in the last 30 candles. A pattern never tells you the next candle.', 'muted'), h('p', { class: 'muted', text: 'Breakouts and fakeouts at known price zones (last 12 candles):' }), r.breakouts.length ? list(r.breakouts.map(function (x) { return 'Candle ' + (x.i + 1) + ': ' + x.kind + '. ' + x.note; })) : p('None found.', 'muted')),
        sec(5, 'Support zones', zoneList(r.zones.support, 'No support zone found below the price.')),
        sec(6, 'Resistance zones', zoneList(r.zones.resistance, 'No resistance zone found above the price.')),
        sec(7, 'RSI and MACD', list(['RSI (14): ' + num(ind.rsi), 'MACD line ' + num(ind.macd) + ', signal ' + num(ind.macdSignal) + ', histogram ' + num(ind.macdHist)])),
        sec(8, 'EMA analysis', list(['EMA 20: ' + num(ind.ema20), 'EMA 50: ' + num(ind.ema50), 'EMA 200: ' + num(ind.ema200), 'ATR (14): ' + num(ind.atr)]), h('p', { class: 'muted', text: 'What the signals say together:' }), list(r.signals), p(r.conflict ? 'These signals disagree. When they do, the picture is unclear and the honest answer is "mixed".' : 'The signals lean the same way, which still does not make a prediction.')),
        sec(9, 'Volume analysis', ind.volume ? list(['Latest volume: ' + num(ind.volume.latest), 'Average of the previous 20: ' + num(ind.volume.average20), 'VWAP over this data: ' + num(ind.vwap), ind.volume.latest > ind.volume.average20 * 1.5 ? 'Latest volume is well above average: the latest move had more participation.' : 'Latest volume is near or below average.']) : p('Volume was not provided, so volume and VWAP are not available.', 'muted')),
        sec(10, 'Multi-timeframe comparison', list(r.mtf.map(function (x) { return x.name + ': ' + (x.status === 'up' || x.status === 'down' || x.status === 'mixed' ? x.status + ' (' + x.candles + ' candles)' : x.status + '. ' + x.note); }))),
        sec(11, 'Bullish scenario', scen('bull', r.scenarios.bullish)),
        sec(12, 'Bearish scenario', scen('bear', r.scenarios.bearish)),
        sec(13, 'Neutral scenario', scen('neutral', r.scenarios.neutral)),
        sec(14, 'Main risks', r.volatility ? h('p', { id: 'mkVol', text: 'Volatility: ATR is ' + num(r.volatility.atr) + ' (' + r.volatility.atrPercent.toFixed(2) + '% of price), ' + r.volatility.level + ' compared with this data\'s typical level. Bigger swings mean bigger possible losses.' }) : null, list(r.risks.concat(['Largest fall from a peak in this data: ' + (r.drawdown * 100).toFixed(1) + '%.']))),
        sec(15, 'Paper-trading exercise', r.exercise && !r.exercise.error ? p('Example: a hypothetical long of 1 unit at candle ' + (r.exercise.entryIndex + 1) + ', stop 1.5 ATR below, target 3 ATR above, 0.1% fee each way. Result: ' + r.exercise.outcome + '. Simulated profit or loss ' + num(r.exercise.pnl) + ' after ' + num(r.exercise.fees) + ' fees.') : p('Not enough candles for the example.', 'muted'), p('Nothing here is advice or an order. Try your own exercise below.', 'muted'), tradeForm(r)),
        sec(16, 'Data quality and confidence', h('p', { id: 'mkConfidence', text: 'Evidence quality: ' + r.confidence.level }), p(r.confidence.meaning), r.confidence.notes.length ? list(r.confidence.notes) : null));
    }

    function tradeForm(r) {
      var idx = h('input', { type: 'number', id: 'ptIdx', value: String(Math.max(20, r.candles - 60)), min: '15', max: String(r.candles - 1), step: '1' });
      var side = h('select', { id: 'ptSide' }, h('option', { value: 'long', text: 'Long (profit if price rises)' }), h('option', { value: 'short', text: 'Short (profit if price falls)' }));
      var stop = h('input', { type: 'number', id: 'ptStop', value: '1.5', min: '0.5', max: '10', step: '0.1' });
      var tgt = h('input', { type: 'number', id: 'ptTgt', value: '3', min: '0.5', max: '20', step: '0.1' });
      var qty = h('input', { type: 'number', id: 'ptQty', value: '1', min: '0.0001', step: 'any' });
      var fee = h('input', { type: 'number', id: 'ptFee', value: '0.1', min: '0', max: '2', step: '0.01' });
      var res = h('div', { id: 'ptOut', 'aria-live': 'polite' });
      var go = h('button', { class: 'btn', type: 'button', id: 'ptRun', text: 'Run paper trade' });
      go.addEventListener('click', function () {
        var t = M.paperTrade(current, { side: side.value, entryIndex: Number(idx.value) - 1, qty: qty.value, stopAtr: stop.value, targetAtr: tgt.value, feePct: fee.value });
        if (t.error) { res.replaceChildren(h('p', { class: 'error-text', role: 'alert', text: t.error })); return; }
        res.replaceChildren(h('div', { class: 'panel quiet' },
          h('h4', { id: 'ptOutcome', text: t.outcome }),
          list(['Entry (close of candle ' + (t.entryIndex + 1) + '): ' + num(t.entry), 'Stop loss: ' + num(t.stop) + '. Take profit: ' + num(t.target), 'Exit: ' + num(t.exit) + ' at candle ' + (t.exitIndex + 1), 'Position value: ' + num(t.positionValue) + '. Most you could lose at the stop, with fees: ' + num(t.maxLossAtStop), 'Fees: ' + num(t.fees) + '. Simulated profit or loss after fees: ' + num(t.pnl) + (t.rMultiple === null ? '' : ' (' + t.rMultiple.toFixed(2) + ' times the risk)'), 'Reward-to-risk planned: ' + t.rewardToRisk.toFixed(2) + ' to 1']),
          p('Simulated on past candles only. If the stop and target were both reachable in one candle, the stop is counted first. Nothing was sent anywhere.', 'muted')));
      });
      return h('div', { class: 'hash-demo' }, h('h4', { text: 'Your paper trade (spot only, no leverage)' }),
        h('div', { class: 'field' }, h('label', { for: 'ptIdx', text: 'Entry candle number' }), idx), h('div', { class: 'field' }, h('label', { for: 'ptSide', text: 'Direction' }), side),
        h('div', { class: 'field' }, h('label', { for: 'ptStop', text: 'Stop loss distance (times ATR)' }), stop), h('div', { class: 'field' }, h('label', { for: 'ptTgt', text: 'Take profit distance (times ATR)' }), tgt),
        h('div', { class: 'field' }, h('label', { for: 'ptQty', text: 'Quantity (units)' }), qty), h('div', { class: 'field' }, h('label', { for: 'ptFee', text: 'Fee per side (%)' }), fee), h('div', { class: 'cluster' }, go), res);
    }

    runBtn.addEventListener('click', function () {
      msg.hidden = true; out.replaceChildren();
      var candles, errors = [];
      if (source.value === 'synthetic') candles = M.syntheticCandles(300, 11);
      else { var pr = M.parseCandles(csv.value); candles = pr.candles; errors = pr.errors; }
      var r = M.report(candles, { pair: (pair.value || 'UNSPECIFIED').trim().slice(0, 20), source: source.value, baseMinutes: Number(tf.value) });
      if (r.error) { msg.hidden = false; msg.textContent = r.error + (errors.length ? ' ' + errors.join(' ') : ''); return; }
      if (errors.length) { msg.hidden = false; msg.textContent = 'Some lines were skipped: ' + errors.join(' '); }
      current = candles; out.replaceChildren(render(r));
    });

    return Promise.resolve(h('div', null,
      pageHead('Market Lab', 'Learn to read candles, indicators and risk, and practise on paper. This is education. It does not tell you what to buy or sell.'),
      h('div', { class: 'panel quiet' }, p('No live prices are connected here, so nothing is a real market price. You can analyse a synthetic sample, or paste candles from a source you trust. It never places orders, never asks for passwords or API keys, and does not model leverage or futures, which can lose more than you put in.')),
      section('Choose data', 'Analysis is computed in your browser.',
        h('div', { class: 'field' }, h('label', { for: 'mkPair', text: 'Pair name (a label only)' }), pair), h('div', { class: 'field' }, h('label', { for: 'mkSource', text: 'Data' }), source),
        h('div', { class: 'field' }, h('label', { for: 'mkTf', text: 'Candle size of your data' }), tf), csvField, h('div', { class: 'cluster' }, runBtn), msg),
      out));
  }

  DMD.views = { overview: overview, wallet: wallet, explorer: explorer, guardian: guardian, activity: activity, network: network, learn: learn, developer: developer, testnet: testnet, market: marketLab };
})(typeof window !== 'undefined' ? window : globalThis);
