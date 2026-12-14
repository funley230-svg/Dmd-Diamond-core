/* Browser-engine tests (Node's built-in runner). Run: node --test tests/js
   The engine must reproduce the PYTHON implementation exactly, using tests/vectors.json. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');

const web = path.join(__dirname, '..', '..', 'frontend', 'js');
require(path.join(web, 'sha256.js'));
require(path.join(web, 'guardian-rules.js'));
require(path.join(web, 'engine.js'));
const DMD = globalThis.DMD;
const E = DMD.engine;
const V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vectors.json'), 'utf8'));

function fresh() {
  let t = 1_700_000_000;
  return new E.BrowserBackend(E.MemoryStore(), () => ++t);
}

test('sha256 matches Node crypto on edge-case lengths and unicode', () => {
  for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(65), 'a'.repeat(5000), 'é☃\u{1F48E}']) {
    assert.equal(DMD.sha256Hex(s), crypto.createHash('sha256').update(s).digest('hex'));
  }
  for (const c of V.sha256) assert.equal(DMD.sha256Hex(c.in), c.out);
});

test('canonical JSON + digest match Python', () => {
  for (const c of V.digests) assert.equal(E.digest(c.in), c.out);
});

test('Python-built chain verifies in the browser engine and head hash matches', () => {
  const report = E.checkChain(V.allocations, V.blocks);
  assert.equal(report.ok, true);
  assert.equal(report.head_hash, V.head_hash);
  assert.equal(report.block_count, V.blocks.length);
});

test('browser engine rebuilds the identical chain from the same transfers', () => {
  const b = fresh();
  b.seed();
  assert.deepEqual(b.state.blocks, V.blocks);
  assert.equal(b.overview().head_hash, V.head_hash);
});

test('transaction IDs match Python', () => {
  assert.equal(E.digest(V.tx_example), V.tx_example_digest);
  assert.equal(E.demoTxId(2, 0, { sender: V.tx_example.sender, recipient: V.tx_example.recipient, amount: V.tx_example.amount }), V.txid_block2);
});

test('tamper is detected with the right height', () => {
  const edited = JSON.parse(JSON.stringify(V.blocks));
  edited[2].transfers[0].amount += 1;
  const r = E.checkChain(V.allocations, edited);
  assert.equal(r.ok, false);
  assert.equal(r.first_bad_height, 2);
  const missing = JSON.parse(JSON.stringify(V.blocks)); missing.splice(2, 1);
  assert.equal(E.checkChain(V.allocations, missing).ok, false);
  const forged = JSON.parse(JSON.stringify(V.blocks)); forged[3].block_hash = '0'.repeat(64);
  assert.equal(E.checkChain(V.allocations, forged).ok, false);
  assert.equal(E.checkChain(V.allocations, []).ok, false);
  assert.equal(E.checkChain(V.allocations, null).ok, false);
});

test('Guardian rules: same findings and verdicts as Python for every case', () => {
  for (const c of V.guardian) {
    const r = E.inspectText(c.text);
    assert.deepEqual(r.findings.map((f) => f.id), c.ids, c.text);
    assert.equal(r.verdict, c.verdict, c.text);
  }
  assert.throws(() => E.inspectText(5));
});

test('Guardian never echoes secret text and bounds slow input', () => {
  const r = E.inspectText('seed phrase ' + 'ab12'.repeat(16));
  assert.ok(!JSON.stringify(r).includes('ab12ab12'));
  const t = Date.now();
  E.inspectText('a '.repeat(1990)); E.inspectText('<'.repeat(3990)); E.inspectText('http://' + 'a'.repeat(3980));
  assert.ok(Date.now() - t < 2000);
});

test('network demos agree with Python', () => {
  const clean = E.simulateNodes(V.allocations, V.blocks, false);
  assert.equal(clean.in_sync, V.nodes_clean.in_sync);
  assert.equal(clean.all_agree, true);
  const bad = E.simulateNodes(V.allocations, V.blocks, true);
  assert.equal(bad.in_sync, V.nodes_tampered.in_sync);
  assert.deepEqual(bad.tampered, V.nodes_tampered.tampered);
  const demo = E.tamperDemo(V.allocations, V.blocks);
  assert.equal(demo.report.ok, false);
  assert.equal(demo.original_report.ok, true);
  assert.deepEqual(demo.change, V.tamper.change);
});

test('initial state, transfer, history, search', () => {
  const b = fresh();
  assert.equal(b.overview().verified, true);
  assert.equal(b.overview().total_educational_supply, 100000000);
  const r = b.transfer('DEMO-ALPHA', 'DEMO-BETA', 25);
  assert.equal(r.status, 'DEMO_CONFIRMED');
  assert.equal(b.account('DEMO-ALPHA').balance, 975);
  assert.equal(b.history('DEMO-BETA').history[0].direction, 'in');
  assert.equal(b.search(r.txid.slice(0, 12)).results[0].type, 'transaction');
  assert.equal(b.search('demo-alpha').results[0].type, 'account');
  assert.equal(b.search('1').results[0].type, 'block');
  assert.deepEqual(b.search('   ').results, []);
  assert.throws(() => b.search('x'.repeat(100)), /at most/);
  assert.equal(b.overview().verified, true);
});

test('rejected transfers throw 422, change nothing and are audited without raw input', () => {
  const b = fresh();
  const bad = [['DEMO-ALPHA', 'DEMO-BETA', 1e9], ['DEMO-ALPHA', 'DEMO-ALPHA', 1], ['DEMO-ALPHA', 'NOPE-NOPE', 1],
    ['DEMO-ALPHA', 'DEMO-BETA', 0], ['DEMO-ALPHA', 'DEMO-BETA', -1], ['DEMO-ALPHA', 'DEMO-BETA', 1.5], ['DEMO-ALPHA', 'DEMO-BETA', '5'],
    ['DEMO-ALPHA', 'DEMO-BETA', true], ['DEMO-ALPHA', 'DEMO-BETA', NaN], ['DEMO-ALPHA', 'DEMO-BETA', Infinity],
    [null, 'DEMO-BETA', 1], ['<script>alert(1)</script>', 'DEMO-BETA', 1], ['__proto__', 'DEMO-BETA', 1], ['constructor', 'DEMO-BETA', 1]];
  for (const [s, r, a] of bad) {
    assert.throws(() => b.transfer(s, r, a), (e) => e.status === 422 && e.code === 'transfer_rejected', JSON.stringify([s, r, a]));
  }
  assert.equal(b.state.blocks.length, 1);
  const log = JSON.stringify(b.activity({ category: 'error' }));
  assert.ok(!log.includes('<script>'));
  assert.equal(b.activity({ category: 'error' }).entries.length, bad.length);
  assert.equal(b.overview().verified, true);
});

test('labels: validation and persistence', () => {
  const b = fresh();
  for (const l of ['', '   ', 'x'.repeat(41), 'tab\there', null, 5]) assert.throws(() => b.setLabel('DEMO-ALPHA', l), (e) => e.status === 422);
  assert.throws(() => b.setLabel('NOPE-NOPE', 'ok'), (e) => e.status === 404);
  assert.equal(b.setLabel('DEMO-ALPHA', '  Mine  ').label, 'Mine');
});

test('seed only on empty ledger; reset needs confirmation', () => {
  const b = fresh();
  assert.equal(b.seed().created, 5);
  assert.throws(() => b.seed(), (e) => e.status === 409);
  assert.throws(() => b.reset('yes'), (e) => e.status === 400);
  b.reset('RESET');
  assert.equal(b.state.blocks.length, 1);
  assert.equal(b.overview().verified, true);
});

test('audit log: tamper detected, filters work', () => {
  const b = fresh();
  b.verify(); b.verify(); b.transfer('DEMO-ALPHA', 'DEMO-BETA', 1);
  assert.equal(b.overview().audit.ok, true);
  assert.equal(b.activity({ category: 'validation' }).entries.length, 2);
  assert.equal(b.activity({ q: 'transfer_confirmed' }).entries.length, 1);
  assert.throws(() => b.activity({ category: 'bogus' }), (e) => e.status === 400);
  assert.throws(() => b.activity({ limit: 0 }), (e) => e.status === 400);
  b.state.audit[1].detail = '{"ok":false}';
  const r = b.overview().audit;
  assert.equal(r.ok, false);
  assert.equal(r.first_bad_seq, b.state.audit[1].seq);
});

test('persistence round trip through a store; corrupt store recovers safely', () => {
  const store = E.MemoryStore();
  const a = new E.BrowserBackend(store, () => 1);
  a.transfer('DEMO-ALPHA', 'DEMO-GAMMA', 11);
  const again = new E.BrowserBackend(store, () => 2);
  assert.equal(again.account('DEMO-GAMMA').balance, 511);
  assert.equal(again.overview().verified, true);
  const broken = { kind: 'memory', persistent: false, load: () => ({ junk: true }), save() {} };
  const rec = new E.BrowserBackend(broken, () => 1);
  assert.equal(rec.recovered, true);
  assert.equal(rec.overview().verified, true);
  const throwing = { kind: 'memory', persistent: false, load() { throw new Error('boom'); }, save() {} };
  assert.equal(new E.BrowserBackend(throwing, () => 1).recovered, true);
});

test('tampered saved data is reported by verify and Guardian, and blocks new transfers', () => {
  const b = fresh();
  b.seed();
  b.state.blocks[2].transfers[0].amount = 41;
  assert.equal(b.verify().ok, false);
  assert.equal(b.verify().first_bad_height, 2);
  const g = b.guardianChecks();
  assert.ok(g.summary.fail >= 2);
  assert.throws(() => b.transfer('DEMO-ALPHA', 'DEMO-BETA', 1), (e) => e.status === 422);
  assert.equal(b.overview().verified, false);
  assert.equal(b.overview().total_educational_supply, null);
});

test('guardian checks pass on healthy browser state and list what is not checked', () => {
  const b = fresh();
  const g = b.guardianChecks();
  assert.equal(g.summary.fail, 0);
  assert.ok(g.checks.length >= 6);
  assert.ok(g.not_checked.length >= 4);
  assert.ok(g.checks.every((c) => c.covers !== undefined && c.limits !== undefined));
});

test('API-shaped errors: bad paging, unknown block/account', () => {
  const b = fresh();
  assert.throws(() => b.blocks(0), (e) => e.status === 400);
  assert.throws(() => b.blocks(101), (e) => e.status === 400);
  assert.throws(() => b.block(99), (e) => e.status === 404);
  assert.throws(() => b.account('NOPE-NOPE'), (e) => e.status === 404);
  assert.throws(() => b.transactions({ limit: 1000 }), (e) => e.status === 400);
  assert.throws(() => b.guardianInspect(5), (e) => e.status === 400);
  assert.throws(() => b.guardianInspect('a'.repeat(20000)), (e) => e.status === 413);
});

test('guardian-rules.js is in sync with shared/guardian_rules.json', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'guardian_rules.json'), 'utf8'));
  assert.deepEqual(DMD.GUARDIAN_RULES, json);
});
