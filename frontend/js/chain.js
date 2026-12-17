/* MDIMER testnet helpers: read-only wallet connection and plain-language transaction explanations.
   Safety design:
   - ReadOnlyWallet only allows four wallet methods (account list, chain id, eth_call, nothing else).
     Anything that could sign or send (eth_sendTransaction, personal_sign, eth_signTypedData, ...) throws.
   - This file never sees a private key or recovery phrase; the user's own wallet holds those.
   - explain() is a set of readable rules, not AI. It cannot catch every risky transaction. */
(function (root) {
  'use strict';
  var DMD = root.DMD = root.DMD || {};

  var BASE_SEPOLIA = 84532, BASE_MAINNET = 8453;
  var ZERO = '0x0000000000000000000000000000000000000000';
  var MAX_UINT = (1n << 256n) - 1n;
  var SELECTORS = {
    '0xa9059cbb': 'transfer', '0x095ea7b3': 'approve', '0x23b872dd': 'transferFrom',
    '0x39509351': 'increaseAllowance', '0xa22cb465': 'setApprovalForAll'
  };
  var READ_SELECTORS = { name: '0x06fdde03', symbol: '0x95d89b41', decimals: '0x313ce567', totalSupply: '0x18160ddd', balanceOf: '0x70a08231' };
  var ALLOWED_METHODS = ['eth_requestAccounts', 'eth_accounts', 'eth_chainId', 'eth_call'];

  function isAddress(s) { return typeof s === 'string' && /^0x[0-9a-fA-F]{40}$/.test(s); }
  function isHex(s) { return typeof s === 'string' && /^0x([0-9a-fA-F]{2})*$/.test(s); }
  function short(a) { return isAddress(a) ? a.slice(0, 6) + '…' + a.slice(-4) : String(a); }
  function pad32(hexNo0x) { return ('0'.repeat(64) + hexNo0x).slice(-64); }
  function wordAddress(word) { return '0x' + word.slice(24); }
  function wordUint(word) { return BigInt('0x' + word); }

  function formatUnits(value, decimals) {
    var neg = value < 0n; if (neg) value = -value;
    var base = 10n ** BigInt(decimals), whole = value / base, frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    var w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + w + (frac ? '.' + frac : '');
  }

  /* ---- ABI reading helpers ---- */
  function encodeBalanceOf(holder) { return READ_SELECTORS.balanceOf + pad32(holder.slice(2).toLowerCase()); }
  function decodeUint(hex) {
    if (!isHex(hex) || hex.length < 66) throw new Error('The contract gave an unexpected answer.');
    return BigInt('0x' + hex.slice(2, 66));
  }
  function decodeString(hex) {
    if (!isHex(hex) || hex.length < 130) throw new Error('The contract gave an unexpected answer.');
    var body = hex.slice(2), offset = Number(BigInt('0x' + body.slice(0, 64))) * 2, len = Number(BigInt('0x' + body.slice(offset, offset + 64)));
    if (len > 200) throw new Error('The contract gave an unexpected answer.');
    var bytes = body.slice(offset + 64, offset + 64 + len * 2), out = '', i;
    for (i = 0; i < bytes.length; i += 2) out += String.fromCharCode(parseInt(bytes.substr(i, 2), 16));
    return out.replace(/[^\x20-\x7e]/g, '?');
  }

  /* ---- read-only wallet ---- */
  function ReadOnlyWallet(provider) { this.provider = provider; this.account = null; this.chainId = null; }
  ReadOnlyWallet.prototype.request = function (method, params) {
    if (ALLOWED_METHODS.indexOf(method) === -1) return Promise.reject(new Error('Blocked: this app never asks your wallet to sign or send (' + method + ').'));
    if (!this.provider || typeof this.provider.request !== 'function') return Promise.reject(new Error('No browser wallet found. Install a wallet extension or use a wallet browser, then reload.'));
    return this.provider.request({ method: method, params: params || [] });
  };
  ReadOnlyWallet.prototype.connect = function () {
    var self = this;
    return this.request('eth_requestAccounts').then(function (accts) {
      if (!accts || !isAddress(accts[0])) throw new Error('The wallet did not share an account.');
      self.account = accts[0];
      return self.request('eth_chainId');
    }).then(function (id) { self.chainId = parseInt(id, 16); return { account: self.account, chainId: self.chainId }; });
  };
  ReadOnlyWallet.prototype.call = function (to, data) { return this.request('eth_call', [{ to: to, data: data }, 'latest']); };
  ReadOnlyWallet.prototype.readToken = function (token, holder) {
    var self = this;
    if (!isAddress(token)) return Promise.reject(new Error('That is not a valid contract address. It starts with 0x and has 40 more characters.'));
    return Promise.all([self.call(token, READ_SELECTORS.name), self.call(token, READ_SELECTORS.symbol), self.call(token, READ_SELECTORS.decimals), self.call(token, READ_SELECTORS.totalSupply),
      holder ? self.call(token, encodeBalanceOf(holder)) : Promise.resolve(null)]).then(function (r) {
      var decimals = Number(decodeUint(r[2]));
      if (decimals > 36) throw new Error('The contract gave an unexpected answer.');
      var supply = decodeUint(r[3]);
      return { name: decodeString(r[0]), symbol: decodeString(r[1]), decimals: decimals, totalSupply: supply, totalSupplyText: formatUnits(supply, decimals),
        balance: r[4] === null ? null : decodeUint(r[4]), balanceText: r[4] === null ? null : formatUnits(decodeUint(r[4]), decimals) };
    });
  };

  /* ---- plain-language transaction explanation (rules, not AI) ---- */
  function explain(tx) {
    var warnings = [], details = [], title, plain, risk = 'info';
    function warn(level, text) { warnings.push({ level: level, text: text }); if (level === 'high') risk = 'high'; else if (risk !== 'high') risk = 'caution'; }
    var chainId = tx.chainId === undefined || tx.chainId === '' ? BASE_SEPOLIA : Number(tx.chainId);
    var to = (tx.to || '').trim(), data = (tx.data || '').trim() || '0x', value = 0n;

    if (!Number.isInteger(chainId)) return { title: 'Cannot read this', plain: 'The network number must be a whole number.', details: [], warnings: [{ level: 'caution', text: 'Check the network number.' }], risk: 'caution' };
    try { value = tx.value ? BigInt(String(tx.value).trim()) : 0n; if (value < 0n) throw new Error('neg'); } catch (e) {
      return { title: 'Cannot read this', plain: 'The value must be a whole number in wei (the smallest unit), for example 0.', details: [], warnings: [{ level: 'caution', text: 'Check the value.' }], risk: 'caution' };
    }
    if (!isAddress(to)) return { title: 'Cannot read this', plain: 'The "to" address must start with 0x and have 40 more letters or digits.', details: [], warnings: [{ level: 'caution', text: 'A wrong address can send value to nobody. Check it character by character.' }], risk: 'caution' };
    if (!isHex(data)) return { title: 'Cannot read this', plain: 'The data must be hexadecimal: 0x followed by pairs of 0-9 and a-f.', details: [], warnings: [{ level: 'caution', text: 'Check the data field.' }], risk: 'caution' };

    if (chainId === BASE_MAINNET) warn('high', 'This is Base MAINNET. Real money is at stake. This project is a learning prototype and has no mainnet release. Do not continue unless you fully understand and trust this.');
    else if (chainId !== BASE_SEPOLIA) warn('caution', 'Network ' + chainId + ' is not Base Sepolia (84532), the practice network this project uses.');
    if (to.toLowerCase() === ZERO) warn('high', 'The destination is the zero address. Anything sent there is permanently lost.');

    var sel = data.length >= 10 ? data.slice(0, 10).toLowerCase() : '', name = SELECTORS[sel], args = data.slice(10), words = [], i;
    for (i = 0; i + 64 <= args.length; i += 64) words.push(args.slice(i, i + 64));

    if (data === '0x') {
      title = 'Send the network\'s coin';
      plain = value === 0n ? 'This does nothing visible: no value and no instructions.' : 'Sends ' + formatUnits(value, 18) + ' of the network\'s own coin to ' + short(to) + '.';
      details.push('To: ' + to);
      if (value > 0n && chainId === BASE_MAINNET) warn('high', 'This moves real coin.');
    } else if (data.length < 10) {
      return { title: 'Cannot read this', plain: 'The data is too short to contain a function call.', details: [], warnings: [{ level: 'caution', text: 'Do not approve something you cannot read.' }], risk: 'caution' };
    } else if (!name) {
      title = 'Unknown contract call';
      plain = 'This calls function ' + sel + ' on ' + short(to) + '. This tool does not know it, so it cannot tell you what it does.';
      details.push('Function id: ' + sel, 'Contract: ' + to);
      warn('caution', 'Unknown actions are where scams hide. Only continue if the project is one you trust and its code is public and verified.');
    } else if (name === 'transfer' && words.length === 2 && args.length === 128) {
      var rcpt = wordAddress(words[0]), amt = wordUint(words[1]);
      title = 'Send tokens';
      plain = 'Sends ' + amt.toString() + ' token base units to ' + short(rcpt) + ' (divide by 10^decimals to get whole tokens; the contract decides the decimals).';
      details.push('Token contract: ' + to, 'Recipient: ' + rcpt, 'Amount (raw): ' + amt.toString());
      if (rcpt.toLowerCase() === ZERO) warn('high', 'The recipient is the zero address. These tokens would be lost.');
      if (rcpt.toLowerCase() === to.toLowerCase()) warn('caution', 'The recipient is the token contract itself. Tokens sent there are usually stuck.');
    } else if ((name === 'approve' || name === 'increaseAllowance') && words.length === 2 && args.length === 128) {
      var spender = wordAddress(words[0]), allow = wordUint(words[1]);
      title = name === 'approve' ? 'Let someone spend your tokens' : 'Raise how much someone may spend';
      if (name === 'approve' && allow === 0n) { title = 'Cancel a spending permission'; plain = 'Removes the permission ' + short(spender) + ' had to spend your tokens. This is a safe thing to do.'; }
      else if (allow >= (1n << 255n)) { plain = 'Lets ' + short(spender) + ' spend ALL of your tokens of this kind, now and later, with no limit.'; warn('high', 'Unlimited permission. If that address is malicious or gets hacked, it can empty your balance. Prefer a limited amount.'); }
      else plain = 'Lets ' + short(spender) + ' spend up to ' + allow.toString() + ' token base units from your balance.';
      details.push('Token contract: ' + to, 'Spender: ' + spender, 'Allowance (raw): ' + (allow === MAX_UINT ? 'maximum possible' : allow.toString()));
      if (allow !== 0n) warn('caution', 'Approving gives another address power over your tokens. Check who the spender is.');
    } else if (name === 'transferFrom' && words.length === 3 && args.length === 192) {
      title = 'Move tokens from one address to another';
      plain = 'Moves ' + wordUint(words[2]).toString() + ' token base units from ' + short(wordAddress(words[0])) + ' to ' + short(wordAddress(words[1])) + ', using a spending permission.';
      details.push('Token contract: ' + to, 'From: ' + wordAddress(words[0]), 'To: ' + wordAddress(words[1]));
    } else if (name === 'setApprovalForAll' && words.length === 2 && args.length === 128) {
      var on = wordUint(words[1]) !== 0n;
      title = on ? 'Let someone control ALL your collectibles' : 'Cancel control over your collectibles';
      plain = on ? 'Gives ' + short(wordAddress(words[0])) + ' control of every item you own in this collection.' : 'Removes the control ' + short(wordAddress(words[0])) + ' had over your collection.';
      if (on) warn('high', 'This is a common way wallets get drained. Only continue if you fully trust this address.');
      details.push('Collection contract: ' + to, 'Operator: ' + wordAddress(words[0]));
    } else {
      title = 'Unreadable ' + name + ' call';
      plain = 'The data does not have the shape this function expects, so it cannot be explained safely.';
      warn('high', 'Malformed or unusual data. Do not approve it.');
    }

    if (value > 0n && data !== '0x') { warn('caution', 'This also sends ' + formatUnits(value, 18) + ' of the network\'s coin with the call.'); }
    if (!warnings.length) details.push('No known risks found by these rules. That is not a guarantee: the rules cannot see everything.');
    return { title: title, plain: plain, details: details, warnings: warnings, risk: risk };
  }

  DMD.chain = {
    BASE_SEPOLIA: BASE_SEPOLIA, BASE_MAINNET: BASE_MAINNET, ALLOWED_METHODS: ALLOWED_METHODS,
    isAddress: isAddress, short: short, formatUnits: formatUnits, encodeBalanceOf: encodeBalanceOf,
    decodeUint: decodeUint, decodeString: decodeString, ReadOnlyWallet: ReadOnlyWallet, explain: explain
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = DMD.chain;
})(typeof window !== 'undefined' ? window : globalThis);
