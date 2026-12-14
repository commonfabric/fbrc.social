"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { decide, CONFIG } = require("../src/route.js");

const UA = {
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0",
};

const SEARCH = "?host=https%3A%2F%2Festuary.example&space=did%3Akey%3Az6Mk1&invite=abc";
const HASH = "#code=s3cret";

function visit(over) {
  return decide(Object.assign({
    pathname: "/join",
    search: SEARCH,
    hash: HASH,
    host: "fbrc.social",
    fresh: true,
    ua: UA.mac,
    platform: "MacIntel",
    maxTouchPoints: 0,
    known: false,
  }, over));
}

const WEB = CONFIG.webWeaver + "/join" + SEARCH + HASH;
const WEAVER = "fbrc://join" + SEARCH + HASH;

test("someone without Weaver goes straight to Web Weaver, on every device", () => {
  for (const ua of [UA.mac, UA.iphone, UA.android, UA.windows]) {
    const d = visit({ ua });
    assert.equal(d.view, "redirect");
    assert.equal(d.redirect, WEB);
    assert.equal(d.launch, undefined);
  }
});

test("the redirect target is fixed, whatever host the link names", () => {
  const search = "?host=https%3A%2F%2Fevil.example&space=x&invite=y";
  const d = visit({ search, host: "evil.example" });
  assert.equal(d.redirect, CONFIG.webWeaver + "/join" + search + HASH);
  assert.equal(new URL(d.redirect).origin, new URL(CONFIG.webWeaver).origin);
});

test("a Mac browser known to have Weaver tries it at once, and claims nothing yet", () => {
  const d = visit({ known: true });
  assert.equal(d.view, "opening");
  assert.equal(d.launch, WEAVER);
  assert.equal(d.web, WEB);
  assert.equal(d.keepHash, undefined);
  assert.equal(d.remember, undefined);
  // Each launch must earn the remember again, so a wrong one lasts one link.
  assert.equal(d.rememberOnLeave, true);
});

test("a known Mac browser never relaunches on reload, back or restore", () => {
  for (const pathname of ["/join", "/open"]) {
    const d = visit({ pathname, known: true, fresh: false });
    assert.equal(d.view, "opening");
    assert.equal(d.launch, null);
  }
});

test("only a Mac is ever treated as having Weaver", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5], [UA.android, 5], [UA.windows, 0]]) {
    const d = visit({ ua, maxTouchPoints, known: true });
    assert.equal(d.view, "redirect", ua);
  }
});

test("/open on a Mac tries Weaver and remembers it only once the page is left", () => {
  const d = visit({ pathname: "/open" });
  assert.equal(d.view, "opening");
  assert.equal(d.launch, WEAVER);
  assert.equal(d.web, WEB);
  // Firing the scheme is no evidence Weaver took it.
  assert.equal(d.remember, undefined);
  assert.equal(d.rememberOnLeave, true);
});

test("nothing but /setup remembers Weaver before there is evidence", () => {
  const cases = [];
  for (const pathname of ["/join", "/open", "/setup", "/index-join", "/"]) {
    for (const [ua, maxTouchPoints] of [[UA.mac, 0], [UA.iphone, 5], [UA.android, 5], [UA.windows, 0]]) {
      for (const known of [true, false]) {
        const hash = pathname === "/setup" ? "#n=N1" : HASH;
        const d = visit({ pathname, ua, maxTouchPoints, known, hash });
        if (d.remember) cases.push(pathname + " " + ua);
      }
    }
  }
  assert.deepEqual(cases, ["/setup " + UA.mac, "/setup " + UA.mac]);
});

test("/open on an iPhone says Weaver didn't open, and never fires the scheme", () => {
  const d = visit({ pathname: "/open", ua: UA.iphone, maxTouchPoints: 5 });
  assert.equal(d.view, "not-opened");
  assert.equal(d.launch, undefined);
  assert.equal(d.remember, undefined);
  assert.equal(d.web, WEB);
});

test("/open on Android names the scheme, not an app, and hands the code over as an extra", () => {
  const d = visit({ pathname: "/open", ua: UA.android, maxTouchPoints: 5 });
  assert.equal(d.view, "not-opened");
  assert.equal(
    d.launch,
    "intent://join" + SEARCH + "#Intent;scheme=fbrc;S.code=s3cret;S.browser_fallback_url=" +
      encodeURIComponent(WEB) + ";end",
  );
  assert.equal(d.remember, undefined);
});

test("/open off Apple and Android goes to Web Weaver", () => {
  assert.equal(visit({ pathname: "/open", ua: UA.windows }).redirect, WEB);
});

test("an in-app browser is asked to open the link elsewhere, before anything else", () => {
  const d = visit({ ua: UA.instagram, known: true });
  assert.equal(d.view, "in-app");
  assert.equal(d.link, "https://fbrc.social/join" + SEARCH + HASH);
  // The app's "Open in Safari" takes the current address, code included.
  assert.equal(d.keepHash, true);
  assert.equal(d.redirect, undefined);
  assert.equal(d.launch, undefined);
});

test("a link with no code left has nothing to open", () => {
  for (const known of [true, false]) {
    const d = visit({ hash: "", known, fresh: false });
    assert.equal(d.view, "stale");
    assert.equal(d.redirect, undefined);
    assert.equal(d.launch, undefined);
  }
});

test("/setup on a Mac remembers Weaver and replies with only the nonce", () => {
  const d = visit({ pathname: "/setup", search: "", hash: "#n=N1&b=chrome" });
  assert.equal(d.view, "setup");
  assert.equal(d.remember, true);
  assert.equal(d.launch, "fbrc://setup?n=N1");
});

test("/setup without a nonce, or off a Mac, changes nothing", () => {
  for (const over of [{ hash: "#b=chrome" }, { ua: UA.iphone, maxTouchPoints: 5 }]) {
    const d = visit(Object.assign({ pathname: "/setup", search: "", hash: "#n=N1" }, over));
    assert.equal(d.view, "setup-failed");
    assert.equal(d.remember, undefined);
    assert.equal(d.launch, undefined);
  }
});

test("pages are reached with or without .html or a trailing slash", () => {
  for (const pathname of ["/join", "/join.html", "/join/"]) {
    assert.equal(visit({ pathname }).view, "redirect", pathname);
  }
  assert.equal(visit({ pathname: "/" }).view, "home");
  assert.equal(visit({ pathname: "/joinx" }).view, "home");
});

// A space link names a loom and grants nothing: no code, nothing secret.
const SPACE = "?host=https%3A%2F%2Festuary.example&space=did%3Akey%3Az6Mk1";
const WEB_SPACE = CONFIG.webWeaver + "/space" + SPACE;

function visitSpace(over) {
  return visit(Object.assign({ pathname: "/space", search: SPACE, hash: "" }, over));
}

test("a space link without Weaver goes straight to Web Weaver's /space, on every device", () => {
  for (const ua of [UA.mac, UA.iphone, UA.android, UA.windows]) {
    const d = visitSpace({ ua });
    assert.equal(d.view, "redirect", ua);
    assert.equal(d.redirect, WEB_SPACE);
    assert.equal(d.launch, undefined);
  }
});

test("a space link on a Mac known to have Weaver opens Weaver, with Web Weaver to continue in", () => {
  const d = visitSpace({ known: true });
  assert.equal(d.view, "opening");
  assert.equal(d.launch, "fbrc://space" + SPACE);
  assert.equal(d.web, WEB_SPACE);
  assert.equal(d.redirect, undefined);
  // As for an invitation, each launch earns the remember again.
  assert.equal(d.rememberOnLeave, true);
  assert.equal(d.remember, undefined);
});

test("a space link never relaunches Weaver on reload, back or restore", () => {
  const d = visitSpace({ known: true, fresh: false });
  assert.equal(d.view, "opening");
  assert.equal(d.launch, null);
  assert.equal(d.web, WEB_SPACE);
});

test("only a Mac known to have Weaver is sent a space link's fbrc://", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5], [UA.android, 5], [UA.windows, 0]]) {
    const d = visitSpace({ ua, maxTouchPoints, known: true });
    assert.equal(d.view, "redirect", ua);
    assert.equal(d.redirect, WEB_SPACE, ua);
  }
});

test("a space link never needs a code, and drops any fragment it carries", () => {
  for (const known of [true, false]) {
    const d = visitSpace({ known, fresh: false });
    assert.notEqual(d.view, "stale");
  }
  assert.equal(visitSpace({ hash: "#code=s3cret" }).redirect, WEB_SPACE);
  const known = visitSpace({ hash: "#code=s3cret", known: true });
  assert.equal(known.launch, "fbrc://space" + SPACE);
  assert.equal(known.web, WEB_SPACE);
  assert.equal(known.keepHash, undefined);
});

test("a space link's redirect target is fixed, whatever host the link names", () => {
  const d = visitSpace({ host: "evil.example" });
  assert.equal(new URL(d.redirect).origin, new URL(CONFIG.webWeaver).origin);
});

test("a space link in an in-app browser asks to be opened elsewhere", () => {
  const d = visitSpace({ ua: UA.instagram, known: true });
  assert.equal(d.view, "in-app");
  assert.equal(d.link, "https://fbrc.social/space" + SPACE);
  assert.equal(d.launch, undefined);
  assert.equal(d.redirect, undefined);
});

test("/space naming no loom goes home rather than to Web Weaver", () => {
  for (const search of ["", "?utm_source=chat"]) {
    const d = visitSpace({ search });
    assert.equal(d.view, "home", search);
    assert.equal(d.redirect, undefined);
  }
});

test("/space is reached with or without .html or a trailing slash", () => {
  for (const pathname of ["/space", "/space.html", "/space/"]) {
    assert.equal(visitSpace({ pathname }).view, "redirect", pathname);
  }
});

// An invitation to the pattern index, as `createInvite` writes it.
const INDEX = "?invite=AbCdEfGhIjKlMnOpQrStUv&inviter=alice";

function visitIndex(over) {
  return visit(Object.assign({ pathname: "/index-join", search: INDEX }, over));
}

const INDEX_WEAVER = "fbrc://index-join" + INDEX + HASH;

test("a Mac opens Weaver for an index invitation whatever this browser knows, keeps the code, and remembers nothing", () => {
  for (const known of [true, false]) {
    assert.deepEqual(visitIndex({ known }),
      { view: "index-join", weaver: INDEX_WEAVER, launch: INDEX_WEAVER, keepHash: true });
  }
});

test("an index invitation is only offered to Weaver on reload, back or restore", () => {
  assert.deepEqual(visitIndex({ fresh: false, known: true }),
    { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepHash: true });
});

test("an iPhone or iPad opens Weaver for an index invitation too", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5]]) {
    assert.deepEqual(visitIndex({ ua, maxTouchPoints }),
      { view: "index-join", weaver: INDEX_WEAVER, launch: INDEX_WEAVER, keepHash: true }, ua);
    assert.equal(visitIndex({ ua, maxTouchPoints, fresh: false }).launch, null, ua);
  }
});

test("off Apple devices, an index invitation offers Weaver, launches nothing, and never goes to Web Weaver", () => {
  for (const [ua, maxTouchPoints] of [[UA.android, 5], [UA.windows, 0]]) {
    for (const known of [true, false]) {
      assert.deepEqual(visitIndex({ ua, maxTouchPoints, known }),
        { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepHash: true }, ua);
    }
  }
});

test("an index invitation in an in-app browser offers Weaver without launching it, code and all", () => {
  assert.deepEqual(visitIndex({ ua: UA.instagram, maxTouchPoints: 5, known: true }),
    { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepHash: true });
});

test("an index invitation with no code has nothing to open", () => {
  for (const hash of ["", "#other=1"]) {
    assert.deepEqual(visitIndex({ hash }), { view: "stale" }, hash);
  }
});

test("/index-join is reached with or without .html or a trailing slash, and nothing near it is", () => {
  for (const pathname of ["/index-join", "/index-join.html", "/index-join/"]) {
    assert.equal(visitIndex({ pathname }).view, "index-join", pathname);
  }
  for (const pathname of ["/index-joinx", "/index", "/index-join/x", "/join/index-join"]) {
    assert.equal(visitIndex({ pathname }).view, "home", pathname);
  }
});

const PAIR_HOST = "cfs-alice.saga-castor.ts.net";
const PAIR_CODE = "7KQ2M-XH4RD";
const PAIR_DID = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const PAIR_HASH = "#code=" + PAIR_CODE + "&host=" + PAIR_HOST + "&did=" + PAIR_DID;
const PAIR_WEAVER = "fbrc://pair?host=" + PAIR_HOST + "&code=" + PAIR_CODE + "&did=" + PAIR_DID;

function visitPair(over) {
  return visit(Object.assign({ pathname: "/pair", search: "", hash: PAIR_HASH, ua: UA.iphone, maxTouchPoints: 5 }, over));
}

test("a pairing link opens Weaver on a phone or a Mac, keeps its code for the retry, and goes nowhere on the web", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5], [UA.mac, 0]]) {
    assert.deepEqual(visitPair({ ua, maxTouchPoints }),
      { view: "pair", weaver: PAIR_WEAVER, launch: PAIR_WEAVER, keepHash: true }, ua);
    assert.equal(visitPair({ ua, maxTouchPoints, fresh: false }).launch, null, ua);
  }
  for (const ua of [UA.android, UA.windows, UA.instagram]) {
    assert.deepEqual(visitPair({ ua, platform: "" }), { view: "pair", weaver: PAIR_WEAVER, launch: null, keepHash: true }, ua);
  }
  assert.deepEqual(visitPair({ hash: "#did=" + PAIR_DID + "&host=" + PAIR_HOST + "&code=" + PAIR_CODE }).weaver, PAIR_WEAVER,
    "the fields in any order");
});

test("a pairing link with anything more, less or misshapen is handed to nothing", () => {
  const evil = "evil.example.com";
  for (const over of [
    { hash: "" }, { hash: "#code=" + PAIR_CODE }, { hash: PAIR_HASH + "&next=https://example.com" },
    { hash: PAIR_HASH + "&host=" + evil }, { search: "?x=1" },
    { hash: PAIR_HASH.replace(PAIR_HOST, evil) }, { hash: PAIR_HASH.replace(PAIR_HOST, PAIR_HOST + ":9901") },
    { hash: PAIR_HASH.replace(PAIR_HOST, "CFS.saga-castor.ts.net") }, { hash: PAIR_HASH.replace(PAIR_HOST, "ts.net") },
    { hash: PAIR_HASH.replace(PAIR_HOST, PAIR_HOST + "%26x%3D1") },
    { hash: PAIR_HASH.replace(PAIR_CODE, "7kq2m-xh4rd") }, { hash: PAIR_HASH.replace(PAIR_CODE, "7KQ2M-XH4RU") },
    { hash: PAIR_HASH.replace(PAIR_DID, "did:web:example.com") }, { hash: PAIR_HASH.replace(PAIR_DID, PAIR_DID + "%26a") },
  ]) {
    assert.deepEqual(visitPair(over), { view: "stale" }, JSON.stringify(over));
  }
});
