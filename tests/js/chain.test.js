/* Tests for the read-only wallet and the transaction explainer. Run: node --test tests/js */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '..', '..', 'frontend', 'js', 'chain.js'));

const TOKEN = '0x' + 'ab'.repeat(20);
const SPENDER = '0x' + '12'.repeat(20);
const w = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const approve = (amount) => '0x095ea7b3' + w(SPENDER) + w(amount);

test('address validation', () => {
  assert.ok(C.isAddress(TOKEN));
  assert.ok(!C.isAddress('0x1234'));
  assert.ok(!C.isAddress('ab'.repeat(20)));
  assert.ok(!C.isAddress('0x' + 'zz'.repeat(20)));
});

test('formatUnits handles decimals and grouping', () => {
  assert.equal(C.formatUnits(100000000n * 10n ** 18n, 18), '100,000,000');
  assert.equal(C.formatUnits(1500000000000000000n, 18), '1.5');
  assert.equal(C.formatUnits(0n, 18), '0');
});

test('unlimited approval is flagged high risk', () => {
  const r = C.explain({ chainId: 84532, to: TOKEN, value: '0', data: approve('f'.repeat(64)) });
  assert.equal(r.risk, 'high');
  assert.match(r.plain, /ALL of your tokens/);
});

test('limited approval is caution, zero approval (revoke) is safe', () => {
  assert.equal(C.explain({ to: TOKEN, data: approve('64') }).risk, 'caution');
  const r = C.explain({ to: TOKEN, data: approve('0') });
  assert.equal(r.risk, 'info');
  assert.match(r.title, /Cancel/);
});

test('transfer is explained and zero-address burn is flagged', () => {
  const ok = C.explain({ to: TOKEN, data: '0xa9059cbb' + w(SPENDER) + w('5') });
  assert.match(ok.plain, /Sends 5 token base units/);
  assert.equal(ok.risk, 'info');
  const burn = C.explain({ to: TOKEN, data: '0xa9059cbb' + w('0') + w('5') });
  assert.equal(burn.risk, 'high');
});

test('mainnet is a high-risk warning, other chains a caution', () => {
  assert.equal(C.explain({ chainId: 8453, to: TOKEN, data: '0x' }).risk, 'high');
  assert.equal(C.explain({ chainId: 1, to: TOKEN, data: '0x' }).risk, 'caution');
});

test('unknown functions, malformed data and bad input never claim safety', () => {
  assert.equal(C.explain({ to: TOKEN, data: '0xdeadbeef' }).risk, 'caution');
  assert.equal(C.explain({ to: TOKEN, data: '0x095ea7b3' + 'ab' }).risk, 'high');
  assert.equal(C.explain({ to: 'nope', data: '0x' }).title, 'Cannot read this');
  assert.equal(C.explain({ to: TOKEN, data: '0xzz' }).title, 'Cannot read this');
  assert.equal(C.explain({ to: TOKEN, value: '-1', data: '0x' }).title, 'Cannot read this');
});

test('setApprovalForAll(true) is high risk', () => {
  assert.equal(C.explain({ to: TOKEN, data: '0xa22cb465' + w(SPENDER) + w('1') }).risk, 'high');
});

test('read-only wallet blocks every signing or sending method', async () => {
  const calls = [];
  const wallet = new C.ReadOnlyWallet({ request: async (a) => { calls.push(a.method); return '0x'; } });
  for (const m of ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'eth_sign', 'wallet_addEthereumChain', 'eth_sendRawTransaction']) {
    await assert.rejects(() => wallet.request(m, []), /Blocked/);
  }
  assert.deepEqual(calls, []);
});

test('read-only wallet connects and reads token info from a fake provider', async () => {
  const str = (s) => '0x' + w('20') + w(s.length.toString(16)) + Buffer.from(s).toString('hex').padEnd(64, '0');
  const answers = { '0x06fdde03': str('DMD Test Token'), '0x95d89b41': str('tDMD'), '0x313ce567': '0x' + w('12'), '0x18160ddd': '0x' + w((100000000n * 10n ** 18n).toString(16)) };
  const provider = { request: async ({ method, params }) => {
    if (method === 'eth_requestAccounts') return [SPENDER];
    if (method === 'eth_chainId') return '0x14a34';
    if (method === 'eth_call') { const d = params[0].data; return d.startsWith('0x70a08231') ? '0x' + w('3e8') : answers[d]; }
    throw new Error('unexpected ' + method);
  } };
  const wallet = new C.ReadOnlyWallet(provider);
  const s = await wallet.connect();
  assert.equal(s.chainId, 84532);
  const t = await wallet.readToken(TOKEN, s.account);
  assert.equal(t.name, 'DMD Test Token');
  assert.equal(t.symbol, 'tDMD');
  assert.equal(t.totalSupplyText, '100,000,000');
  assert.equal(t.balanceText, '0.000000000000001');
  await assert.rejects(() => wallet.readToken('0x12'), /valid contract address/);
});

test('no wallet present gives a helpful error', async () => {
  await assert.rejects(() => new C.ReadOnlyWallet(undefined).connect(), /No browser wallet/);
});
