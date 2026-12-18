#!/usr/bin/env python3
"""Real-browser QA (Chromium via Playwright). Drives the app in BOTH modes:
  * server mode  : backend/server.py + SQLite file
  * browser mode : index.html opened straight from disk (file://)
Checks console errors, CSP violations, every screen, the main flows, tamper handling,
horizontal overflow at phone/tablet/desktop widths, and basic accessibility.

Run:  python3 tests/e2e/browser_qa.py [--shots DIR]
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from server import MdimerApp, create_server  # noqa: E402

ROUTES = ["overview", "wallet", "explorer", "guardian", "activity", "network", "learn", "developer", "testnet", "market"]
SIZES = {"phone-360": (360, 740), "phone-390": (390, 844), "tablet-768": (768, 1024), "laptop-1280": (1280, 800), "wide-1600": (1600, 900)}
results: list[tuple[str, bool, str]] = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS  " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail and not ok else ""))


class Watch:
    """Collects everything a user would never want to see in the console."""

    def __init__(self, page, label):
        self.problems = []
        page.on("console", lambda m: self.problems.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: self.problems.append(f"pageerror: {e}"))
        page.on("requestfailed", lambda r: self.problems.append(f"requestfailed: {r.url} {r.failure}"))
        page.on("response", lambda r: self.problems.append(f"http {r.status}: {r.url}") if r.status >= 400 and "/api/" not in r.url and "favicon" not in r.url else None)
        self.label = label


def settle(page):
    page.wait_for_selector("#view[aria-busy='false']", timeout=8000)


def goto(page, base, route):
    page.goto(f"{base}#/{route}")
    page.wait_for_selector("h1", timeout=8000)
    settle(page)


def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")


def a11y_scan(page):
    return page.evaluate("""() => {
      const bad = [];
      const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent || el.getAttribute('title') || '').trim();
      document.querySelectorAll('button, a[href]').forEach(el => { if (!name(el)) bad.push('no name: ' + el.outerHTML.slice(0, 80)); });
      document.querySelectorAll('img').forEach(el => { if (!el.hasAttribute('alt')) bad.push('img without alt: ' + el.src); });
      document.querySelectorAll('input, select, textarea').forEach(el => {
        const id = el.id; const lab = id && document.querySelector('label[for="' + id + '"]');
        if (!lab && !el.closest('label') && !el.getAttribute('aria-label')) bad.push('unlabelled field: ' + el.outerHTML.slice(0, 80));
      });
      const h1 = document.querySelectorAll('h1').length; if (h1 !== 1) bad.push('h1 count = ' + h1);
      if (!document.documentElement.lang) bad.push('no lang');
      if (!document.querySelector('main')) bad.push('no main landmark');
      const ids = [...document.querySelectorAll('[id]')].map(e => e.id); const dup = ids.filter((x, i) => ids.indexOf(x) !== i); if (dup.length) bad.push('duplicate ids ' + dup);
      return bad;
    }""")


def click_text(page, role, name, exact=False):
    page.get_by_role(role, name=name, exact=exact).first.click()


def run_flows(browser, base, shots, mode, db_path=None):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
    page = ctx.new_page()
    watch = Watch(page, mode)
    goto(page, base, "overview")
    expected_mode = "Local server mode" if mode == "server" else "Browser mode"
    check(f"[{mode}] runs in the expected engine", expected_mode in page.inner_text("#railFoot"), page.inner_text("#railFoot")[:60])
    check(f"[{mode}] prototype banner is visible", "not a live blockchain" in page.inner_text(".protobar").lower())

    # ---------- every screen loads without console problems ----------
    for route in ROUTES:
        goto(page, base, route)
        check(f"[{mode}] screen '{route}' renders a heading", len(page.inner_text("h1")) > 3)
        problems = a11y_scan(page)
        check(f"[{mode}] screen '{route}' passes basic accessibility scan", not problems, "; ".join(problems[:3]))
    check(f"[{mode}] no console errors across all screens", not watch.problems, "; ".join(watch.problems[:3]))

    # ---------- learn: live hash demo and Urdu toggle ----------
    goto(page, base, "learn")
    page.fill("#hashIn", "abc")
    check(f"[{mode}] learn hash demo gives the known SHA-256 of 'abc'",
          page.inner_text("#hashOut1").strip() == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    check(f"[{mode}] learn shows the changed-text hash differs", page.inner_text("#hashOut1") != page.inner_text("#hashOut2"))
    page.get_by_role("button", name="اردو").click()
    page.wait_for_selector(".lessons[dir='rtl']")
    check(f"[{mode}] learn switches to right-to-left Urdu", page.locator(".lessons[lang='ur']").count() == 1 and "لیجر" in page.inner_text(".lessons"))
    page.reload()
    page.wait_for_selector(".lessons")
    check(f"[{mode}] learn remembers the Urdu choice", page.locator(".lessons[dir='rtl']").count() == 1)
    page.get_by_role("button", name="English").click()
    page.wait_for_selector(".lessons[dir='ltr']")
    check(f"[{mode}] learn returns to English", "What is a ledger?" in page.inner_text(".lessons"))

    # ---------- developer hub: read-only calls ----------
    goto(page, base, "developer")
    click_text(page, "button", "Try: Overview")
    page.wait_for_selector("pre.out:not([hidden])", timeout=6000)
    check(f"[{mode}] developer hub returns the fixed supply", "100000000" in page.inner_text("pre.out").replace(",", ""))
    check(f"[{mode}] developer hub names the engine used", ("local server" if mode == "server" else "in-browser engine") in page.inner_text("main"))
    check(f"[{mode}] developer hub lists endpoints", page.locator(".endpoint").count() >= 10)
    goto(page, base, "overview")
    check(f"[{mode}] overview links to Learn and Developer Hub", page.locator("a[href='#/learn']").count() >= 1 and page.locator("a[href='#/developer']").count() >= 1)

    # ---------- overview: empty state -> sample activity -> verify ----------
    goto(page, base, "overview")
    check(f"[{mode}] empty ledger offers sample activity", page.get_by_role("button", name="Create sample activity").count() == 1)
    if shots:
        page.screenshot(path=str(shots / f"{mode}-overview-empty-desktop.png"))
    click_text(page, "button", "Create sample activity")
    page.wait_for_selector(".gem[data-height='5']", timeout=6000)
    check(f"[{mode}] sample activity creates 6 blocks", page.locator(".gem").count() == 6)
    check(f"[{mode}] toast announces sample data", "demo data" in page.inner_text("#toasts").lower())
    click_text(page, "button", "Verify the chain")
    page.wait_for_selector(".gem[data-state='ok']", timeout=6000)
    check(f"[{mode}] verify marks every block as verified", page.locator(".gem[data-state='ok']").count() == 6)
    check(f"[{mode}] verified figure shown", "Verified" in page.inner_text(".figures"))
    if shots:
        page.screenshot(path=str(shots / f"{mode}-overview-desktop.png"))

    # ---------- block dialog ----------
    page.locator(".gem[data-height='2']").click()
    page.wait_for_selector("dialog[open]")
    text = page.inner_text("dialog")
    check(f"[{mode}] block dialog shows hashes and transfer", "Previous hash" in text and "DEMO-ALPHA" in text)
    page.keyboard.press("Escape")
    check(f"[{mode}] Escape closes the dialog", page.locator("dialog[open]").count() == 0)

    # ---------- wallet: send, validation, rename ----------
    goto(page, base, "wallet")
    check(f"[{mode}] wallet shows seeded history", page.locator(".rows .row").count() >= 3)
    before = page.inner_text(".balance")
    click_text(page, "button", "Send demo units")  # empty amount (a number field cannot hold letters)
    check(f"[{mode}] empty amount is rejected with a message", "Enter an amount" in page.inner_text("form .error-text:not([hidden])") if page.locator("form .error-text:not([hidden])").count() else False)
    page.fill("#amt", "99999999")
    click_text(page, "button", "Send demo units")
    check(f"[{mode}] overspend is rejected before sending", "only has" in page.inner_text("form .error-text:not([hidden])"))
    page.fill("#amt", "1.5")
    click_text(page, "button", "Send demo units")
    check(f"[{mode}] decimal amount is rejected", "whole number" in page.inner_text("form .error-text:not([hidden])"))
    page.fill("#amt", "10")
    click_text(page, "button", "Send demo units")
    page.wait_for_selector("#toasts :text('Sent 10')", timeout=6000)
    after = page.inner_text(".balance")
    check(f"[{mode}] transfer changes the balance", before != after, f"{before!r} -> {after!r}")
    page.fill("#label", "My renamed wallet")
    click_text(page, "button", "Save name")
    page.wait_for_selector("#selName:has-text('My renamed wallet')", timeout=6000)
    check(f"[{mode}] rename persists on screen", True)
    page.fill("#label", "   ")
    click_text(page, "button", "Save name")
    page.wait_for_selector("form .error-text:not([hidden])")
    check(f"[{mode}] blank name is rejected", "Label must contain" in page.inner_text("form .error-text:not([hidden])"))

    # ---------- explorer ----------
    goto(page, base, "explorer")
    page.fill("#q", "demo-alpha")
    click_text(page, "button", "Search", exact=True)
    page.wait_for_selector("text=Account DEMO-ALPHA")
    check(f"[{mode}] explorer finds an account", True)
    page.fill("#q", "2")
    click_text(page, "button", "Search", exact=True)
    page.wait_for_selector("text=Block 2")
    page.fill("#q", "zzzz-no-such-thing")
    click_text(page, "button", "Search", exact=True)
    page.wait_for_selector("text=No match for")
    check(f"[{mode}] explorer shows an empty state for no match", True)
    page.fill("#q", "<script>alert(1)</script>")
    click_text(page, "button", "Search", exact=True)
    page.wait_for_selector("#view :text('No match for \u201c<script>')")
    check(f"[{mode}] script text in search is shown as text, not run", "<script>" in page.inner_text("#view") and page.evaluate("window.__xss === undefined"))
    click_text(page, "button", "Try a tamper demo")
    page.wait_for_selector("text=The edit was caught")
    check(f"[{mode}] tamper demo catches the edit", True)
    click_text(page, "button", "Verify the chain")
    page.wait_for_selector("text=Chain verified")
    check(f"[{mode}] tamper demo left real data untouched", True)
    if shots:
        page.screenshot(path=str(shots / f"{mode}-explorer-desktop.png"), full_page=True)

    # ---------- guardian ----------
    goto(page, base, "guardian")
    click_text(page, "button", "Run self-checks")
    page.wait_for_selector(".check")
    check(f"[{mode}] guardian self-checks run and list limits", page.locator(".check").count() >= 6 and "does not check" in page.inner_text("#view").lower())
    check(f"[{mode}] self-checks pass on healthy data", "failed" not in page.inner_text("#view").split("Self-checks")[1][:300].lower() or "0 failed" in page.inner_text("#view"))
    click_text(page, "button", "Try: Script in text")
    page.wait_for_selector("text=High risk patterns found")
    check(f"[{mode}] inspector flags a script pattern", True)
    click_text(page, "button", "Try: Safe text")
    page.wait_for_selector("text=No findings")
    check(f"[{mode}] inspector says 'no findings' without claiming safety", "does not mean the text is safe" in page.inner_text("#view"))
    boxes = page.locator(".checklist input[type=checkbox]")
    boxes.first.check()
    page.reload(); settle(page)
    check(f"[{mode}] checklist tick is remembered", page.locator(".checklist input[type=checkbox]").first.is_checked())
    if shots:
        page.screenshot(path=str(shots / f"{mode}-guardian-desktop.png"), full_page=True)

    # ---------- activity ----------
    goto(page, base, "activity")
    page.wait_for_selector(".rows .row")
    total = page.locator(".rows .row").count()
    page.get_by_role("button", name="Transfers", exact=True).click()
    page.wait_for_selector(".rows .row")
    page.wait_for_timeout(300)
    check(f"[{mode}] activity filter narrows the list", 0 < page.locator(".rows .row").count() < total)
    page.get_by_role("button", name="All", exact=True).click()
    page.fill("#aq", "no-such-event-text")
    page.wait_for_selector("text=Nothing matches")
    check(f"[{mode}] activity search shows an empty state", True)
    page.fill("#aq", "")
    page.wait_for_selector(".rows .row")
    check(f"[{mode}] audit log chain reported intact", "intact" in page.inner_text("#view"))

    # ---------- network ----------
    goto(page, base, "network")
    click_text(page, "button", "Edit one node, then run")
    page.wait_for_selector("text=Rejected the chain")
    check(f"[{mode}] simulated tampered node is rejected", "not separate computers" in page.inner_text("#view") or "not independent" in page.inner_text("#view"))
    click_text(page, "button", "Run simulation")
    page.wait_for_selector("text=All 3 simulated nodes agree")
    check(f"[{mode}] clean simulation agrees", True)
    check(f"[{mode}] network page says peers = none", "no peer network" in page.inner_text("#view"))
    if shots:
        page.screenshot(path=str(shots / f"{mode}-network-desktop.png"), full_page=True)

    # ---------- persistence ----------
    goto(page, base, "overview")
    blocks_before = page.locator(".figure .v").nth(1).inner_text()
    page.reload(); settle(page)
    check(f"[{mode}] data survives a page reload", page.locator(".figure .v").nth(1).inner_text() == blocks_before)

    # ---------- tampered stored data is surfaced, not hidden ----------
    if mode == "server" and db_path:
        con = sqlite3.connect(db_path)
        payload = con.execute("SELECT payload FROM blocks WHERE height=2").fetchone()[0]
        con.execute("UPDATE blocks SET payload=? WHERE height=2", (payload.replace('"amount": 40', '"amount": 41'),))
        con.commit(); con.close()
    else:
        page.evaluate("""() => { const k = 'mdimer-dmd-educational-v1'; const s = JSON.parse(localStorage.getItem(k)); s.blocks[2].transfers[0].amount += 1; localStorage.setItem(k, JSON.stringify(s)); }""")
    page.reload(); settle(page)
    page.wait_for_selector("h1")
    txt = page.inner_text("#view")
    check(f"[{mode}] edited data shows 'Needs attention' on overview", "Needs attention" in txt)
    goto(page, base, "explorer")
    click_text(page, "button", "Verify the chain")
    page.wait_for_selector("text=Verification failed")
    check(f"[{mode}] verify reports the failing block", "block 2" in page.inner_text("#view").lower())
    goto(page, base, "wallet")
    page.wait_for_selector("text=Wallet paused")
    check(f"[{mode}] wallet is paused on a broken chain (no send form)", page.locator("#amt").count() == 0)
    ctx.close()
    return watch.problems


def run_responsive(browser, base, shots, mode):
    for label, (w, hgt) in SIZES.items():
        ctx = browser.new_context(viewport={"width": w, "height": hgt}, device_scale_factor=2 if w < 800 else 1, has_touch=w < 800, is_mobile=w < 800)
        page = ctx.new_page()
        watch = Watch(page, label)
        bad_routes = []
        for route in ROUTES:
            goto(page, base, route)
            if overflow(page) > 0:
                bad_routes.append(f"{route}(+{overflow(page)}px)")
            if shots and label in ("phone-390", "tablet-768", "wide-1600"):
                page.screenshot(path=str(shots / f"{mode}-{route}-{label}.png"), full_page=(label != "wide-1600"))
        check(f"[{mode}] {label}: no horizontal scrolling on any screen", not bad_routes, ", ".join(bad_routes))
        nav_visible = page.locator("#tabs").is_visible() if w <= 900 else page.locator("#nav").is_visible()
        check(f"[{mode}] {label}: navigation is visible", nav_visible)
        if w <= 900:
            tiny = page.evaluate("""() => [...document.querySelectorAll('#tabs a, .btn, .chip, .gem')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 36 || r.width < 36); }).length""")
            check(f"[{mode}] {label}: tap targets are at least 36px", tiny == 0, f"{tiny} too small")
        check(f"[{mode}] {label}: no console problems", not watch.problems, "; ".join(watch.problems[:2]))
        ctx.close()


def keyboard_check(browser, base, mode):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    goto(page, base, "overview")
    page.keyboard.press("Tab")
    check(f"[{mode}] first Tab stop is the skip link", page.evaluate("document.activeElement.className") == "skip")
    seen = set()
    for _ in range(14):
        page.keyboard.press("Tab")
        seen.add(page.evaluate("document.activeElement.tagName + ':' + (document.activeElement.textContent||'').trim().slice(0,20)"))
    check(f"[{mode}] keyboard can reach navigation and actions", any("Verify the chain" in s for s in seen) or len(seen) > 6, str(sorted(seen))[:120])
    outline = page.evaluate("""() => { const a = document.querySelector('.btn.primary'); a.focus(); return getComputedStyle(a).outlineStyle + ' ' + getComputedStyle(a).outlineWidth; }""")
    check(f"[{mode}] focus ring is visible", "solid" in outline and not outline.endswith(" 0px"), outline)
    ctx.close()


ACCT = "0x" + "12" * 20
TOKEN = "0x" + "ab" * 20


def _w(hexstr):
    return hexstr.replace("0x", "").rjust(64, "0")


def _str(text):
    return "0x" + _w("20") + _w(format(len(text), "x")) + text.encode().hex().ljust(64, "0")


def run_testnet(browser, base, mode):
    """Read-only wallet and transaction explainer, using a fake wallet that records every request it receives."""
    answers = {"0x06fdde03": _str("DMD Test Token"), "0x95d89b41": _str("tDMD"), "0x313ce567": "0x" + _w("12"),
               "0x18160ddd": "0x" + _w(format(100000000 * 10**18, "x"))}
    mock = """(() => { const answers = %s; window.__calls = [];
      window.ethereum = { request: async ({ method, params }) => { window.__calls.push(method);
        if (method === 'eth_requestAccounts') return ['%s'];
        if (method === 'eth_chainId') return '0x14a34';
        if (method === 'eth_call') { const d = params[0].data; return d.startsWith('0x70a08231') ? '0x%s' : answers[d]; }
        throw new Error('not allowed in this test: ' + method); } }; })();""" % (json.dumps(answers), ACCT, _w("3e8"))
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    ctx.add_init_script(mock)
    page = ctx.new_page()
    watch = Watch(page, mode + "-testnet")
    goto(page, base, "testnet")
    page.get_by_role("button", name="Connect wallet (read-only)").click()
    page.wait_for_selector("#acct", timeout=6000)
    check(f"[{mode}] testnet: connect shows the account and Base Sepolia", page.inner_text("#acct") == ACCT and "Base Sepolia" in page.inner_text("#walletStatus"))
    page.fill("#tokenAddr", TOKEN)
    page.get_by_role("button", name="Read token").click()
    page.wait_for_selector("#tokName", timeout=6000)
    check(f"[{mode}] testnet: token name, supply and balance are read", "DMD Test Token (tDMD)" in page.inner_text("#tokName") and page.inner_text("#tokSupply") == "100,000,000" and page.inner_text("#tokBal") == "0.000000000000001")
    page.fill("#tokenAddr", "0x12")
    page.get_by_role("button", name="Read token").click()
    page.wait_for_selector("#tokenErr", timeout=6000)
    check(f"[{mode}] testnet: bad token address gives a clear error", "valid contract address" in page.inner_text("#tokenErr"))
    calls = page.evaluate("window.__calls")
    check(f"[{mode}] testnet: the wallet only ever received read-only requests", set(calls) <= {"eth_requestAccounts", "eth_chainId", "eth_call"} and "eth_call" in calls, str(sorted(set(calls))))
    # explainer: unlimited approval
    page.fill("#txTo", TOKEN)
    page.fill("#txData", "0x095ea7b3" + _w("12" * 20) + "f" * 64)
    page.get_by_role("button", name="Explain this transaction").click()
    page.wait_for_selector("#explainTitle", timeout=6000)
    check(f"[{mode}] testnet: unlimited approval is flagged as high risk", "High risk" in page.inner_text("#explainOut") and "ALL of your tokens" in page.inner_text("#explainPlain"))
    page.fill("#txChain", "8453")
    page.get_by_role("button", name="Explain this transaction").click()
    page.wait_for_selector("#explainWarn", timeout=6000)
    check(f"[{mode}] testnet: mainnet is warned about", "MAINNET" in page.inner_text("#explainWarn"))
    check(f"[{mode}] testnet: no overflow on a phone", not overflow(page))
    check(f"[{mode}] testnet: no console errors", not [p for p in watch.problems if "Failed to load resource" not in p], "; ".join(watch.problems[:3]))
    ctx.close()
    # no wallet installed: helpful message, no crash
    ctx = browser.new_context(); page = ctx.new_page()
    goto(page, base, "testnet")
    page.get_by_role("button", name="Connect wallet (read-only)").click()
    page.wait_for_selector("#walletErr", timeout=6000)
    check(f"[{mode}] testnet: without a wallet the page explains what to do", "No browser wallet" in page.inner_text("#walletErr"))
    ctx.close()


def _csv(n):
    import math
    rows = ["time,open,high,low,close,volume"]
    price = 100.0
    for i in range(n):
        o = price; c = o * (1 + math.sin(i / 7) * 0.004 + 0.0007)
        rows.append(f"{i},{o:.4f},{max(o, c) * 1.002:.4f},{min(o, c) * 0.998:.4f},{c:.4f},{1000 + (i * 37) % 400}")
        price = c
    return "\n".join(rows)


def run_market(browser, base, mode):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}); page = ctx.new_page()
    watch = Watch(page, mode + "-market")
    goto(page, base, "market")
    check(f"[{mode}] market: says plainly that no live data is connected", "No live prices are connected" in page.inner_text("main"))
    page.get_by_role("button", name="Analyse").click()
    page.wait_for_selector("#mkConfidence", timeout=8000)
    check(f"[{mode}] market: synthetic data is shown as DATA UNAVAILABLE and unverified", "DATA UNAVAILABLE" in page.inner_text("#mkData") and "not verified" in page.inner_text("#mkData").lower())
    check(f"[{mode}] market: the report has all 16 sections", page.locator(".rsec").count() == 16, str(page.locator(".rsec").count()))
    check(f"[{mode}] market: synthetic data is rated insufficient and confidence is not profit odds", "Insufficient data" in page.inner_text("#mkConfidence") and "not the chance" in page.inner_text(".rsec:nth-of-type(16)"))
    check(f"[{mode}] market: no guarantee or advice wording", not re.search(r"guaranteed profit|you should buy|you should sell", page.inner_text("#mkReport"), re.I))
    check(f"[{mode}] market: volatility and liquidation risks are explained", "Volatility: ATR" in page.inner_text("#mkVol") and "liquidat" in page.inner_text("#mkReport").lower())
    check(f"[{mode}] market: breakouts and fakeouts section is present", "Breakouts and fakeouts" in page.inner_text("#mkReport"))
    page.get_by_role("button", name="Run paper trade").click()
    page.wait_for_selector("#ptOutcome", timeout=6000)
    check(f"[{mode}] market: paper trade gives a simulated outcome", re.search(r"Stop loss hit|Take profit hit|open", page.inner_text("#ptOutcome")) is not None and "Nothing was sent anywhere" in page.inner_text("#ptOut"))
    page.fill("#ptQty", "-1")
    page.get_by_role("button", name="Run paper trade").click()
    page.wait_for_selector("#ptOut .error-text", timeout=6000)
    check(f"[{mode}] market: bad paper trade input gives a clear error", "Quantity" in page.inner_text("#ptOut"))
    check(f"[{mode}] market: no overflow on a phone", not overflow(page))
    page.select_option("#mkSource", "pasted")
    page.fill("#mkCsv", "1,2,3")
    page.get_by_role("button", name="Analyse").click()
    page.wait_for_selector("#mkErr:not([hidden])", timeout=6000)
    check(f"[{mode}] market: too little pasted data gives a clear error", "30" in page.inner_text("#mkErr"))
    page.fill("#mkCsv", _csv(260))
    page.get_by_role("button", name="Analyse").click()
    page.wait_for_selector("#mkConfidence", timeout=8000)
    check(f"[{mode}] market: pasted data is still marked unverified", "not verified" in page.inner_text("#mkData").lower() and "DATA UNAVAILABLE" not in page.inner_text("#mkData"))
    check(f"[{mode}] market: no console errors", not [x for x in watch.problems if "Failed to load resource" not in x], "; ".join(watch.problems[:3]))
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", default=None)
    args = ap.parse_args()
    shots = Path(args.shots) if args.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch()
        # ---------- server mode ----------
        db = Path(tmp) / "qa.sqlite3"
        app = MdimerApp(db)
        server = create_server(app, "127.0.0.1", 0)
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://localhost:{port}/"
        run_responsive(browser, base, shots, "server")
        keyboard_check(browser, base, "server")
        run_testnet(browser, base, "server")
        run_market(browser, base, "server")
        # CSP is enforced by the server: a page-level inline script must be blocked.
        ctx = browser.new_context(); page = ctx.new_page(); goto(page, base, "overview")
        blocked = page.evaluate("""() => { try { const s = document.createElement('script'); s.textContent = 'window.__inline = 1'; document.body.appendChild(s); } catch (e) {} return window.__inline === undefined; }""")
        check("[server] CSP blocks injected inline scripts", blocked)
        sw = page.evaluate("navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(r => r.length) : -1")
        page.wait_for_timeout(600)
        sw = page.evaluate("navigator.serviceWorker.getRegistrations().then(r => r.length)")
        check("[server] service worker registers for offline use", sw == 1, str(sw))
        ctx.close()
        problems = run_flows(browser, base, shots, "server", db)
        # Chromium logs every 4xx answer to the console. This run triggers some on purpose (blank name, broken chain), so ignore only those.
        expected = re.compile(r"Failed to load resource: the server responded with a status of 4\d\d")
        unexpected = [p for p in problems if not expected.search(p)]
        check("[server] whole session: no unexpected console problems", not unexpected, "; ".join(unexpected[:3]))
        server.shutdown(); server.server_close()

        # ---------- browser mode (file://) ----------
        file_base = (ROOT / "frontend" / "index.html").as_uri()
        run_responsive(browser, file_base, shots, "browser")
        keyboard_check(browser, file_base, "browser")
        run_testnet(browser, file_base, "browser")
        run_market(browser, file_base, "browser")
        problems = run_flows(browser, file_base, shots, "browser")
        check("[browser] whole session: no unexpected console problems", not problems, "; ".join(problems[:3]))
        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
    for name, _, detail in failed:
        print("  FAILED:", name, detail)
    Path(ROOT / "tests" / "e2e" / "last_run.json").write_text(json.dumps([{"check": n, "ok": ok, "detail": d} for n, ok, d in results], indent=1))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
