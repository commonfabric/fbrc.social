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
  assert.equal(d.keepAddress, true);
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
      { view: "index-join", weaver: INDEX_WEAVER, launch: INDEX_WEAVER, keepAddress: true });
  }
});

test("an index invitation is only offered to Weaver on reload, back or restore", () => {
  assert.deepEqual(visitIndex({ fresh: false, known: true }),
    { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepAddress: true });
});

test("an iPhone or iPad opens Weaver for an index invitation too", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5]]) {
    assert.deepEqual(visitIndex({ ua, maxTouchPoints }),
      { view: "index-join", weaver: INDEX_WEAVER, launch: INDEX_WEAVER, keepAddress: true }, ua);
    assert.equal(visitIndex({ ua, maxTouchPoints, fresh: false }).launch, null, ua);
  }
});

test("off Apple devices, an index invitation offers Weaver, launches nothing, and never goes to Web Weaver", () => {
  for (const [ua, maxTouchPoints] of [[UA.android, 5], [UA.windows, 0]]) {
    for (const known of [true, false]) {
      assert.deepEqual(visitIndex({ ua, maxTouchPoints, known }),
        { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepAddress: true }, ua);
    }
  }
});

test("an index invitation in an in-app browser offers Weaver without launching it, code and all", () => {
  assert.deepEqual(visitIndex({ ua: UA.instagram, maxTouchPoints: 5, known: true }),
    { view: "index-join", weaver: INDEX_WEAVER, launch: null, keepAddress: true });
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

const PAIR_HASH = "#code=7KQ2M-XH4RD&host=cfs-alice.saga-castor.ts.net&did=did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";

test("a pairing link that reaches a browser is handed to nothing, and its code is dropped from the address", () => {
  for (const [ua, maxTouchPoints] of [[UA.iphone, 5], [UA.ipad, 5], [UA.mac, 0], [UA.android, 5], [UA.windows, 0], [UA.instagram, 5]]) {
    for (const known of [true, false]) {
      // No launch, and no link to Weaver or the web.
      assert.deepEqual(visit({ pathname: "/pair", search: "", hash: PAIR_HASH, ua, maxTouchPoints, known }), { view: "pair" }, ua);
    }
  }
  assert.deepEqual(visit({ pathname: "/pair", search: "", hash: "" }), { view: "pair" });
});

// Row-runtime links, as CFS mints them on fbrc.social and labs' shell reads
// them.
const ROW_HOST = "cfs.example";
const SPACE_DID = "did:peer:3zQmNLkwzmdsicS9XYeY6Av9CLXwQGptM51831vYrorYSPda";
const ROW_ADDRESS = "cf://" + ROW_HOST + "/" + SPACE_DID + "/~space";
const ROW_ID = "0123456789abcdef0123456789abcdef";
const ROW_INSTANCE = "ab".repeat(32);
// As CFS mints it: token_urlsafe(32), 43 characters.
const ROW_SECRET = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdA";
const ROW_QUERY = "?" + new URLSearchParams({ address: ROW_ADDRESS, invite: ROW_ID, instance: ROW_INSTANCE });
const ROW_TAIL = ROW_QUERY + "#" + ROW_SECRET;
const ROW_WEB = CONFIG.webWeaver + "/join" + ROW_TAIL;
const ROW_WEAVER = "fbrc://join" + ROW_TAIL;

function visitRow(over) {
  return visit(Object.assign({ search: ROW_QUERY, hash: "#" + ROW_SECRET }, over));
}

function withConfig(over, fn) {
  const saved = Object.assign({}, CONFIG);
  Object.assign(CONFIG, over);
  try {
    fn();
  } finally {
    Object.assign(CONFIG, saved);
  }
}

test("a row invitation asks before going on, on every browser not known to have Weaver", () => {
  for (const [ua, maxTouchPoints] of [[UA.mac, 0], [UA.iphone, 5], [UA.ipad, 5], [UA.windows, 0]]) {
    for (const fresh of [true, false]) {
      assert.deepEqual(visitRow({ ua, maxTouchPoints, fresh }),
        { view: "row-join", weaver: ROW_WEAVER, web: ROW_WEB, launch: null }, ua);
    }
  }
});

test("a row invitation on a Mac known to have Weaver launches it, with the service's shell to continue in", () => {
  const d = visitRow({ known: true });
  assert.deepEqual(d, { view: "row-opening", weaver: ROW_WEAVER, rememberOnLeave: true, launch: ROW_WEAVER, web: ROW_WEB });
  assert.equal(visitRow({ known: true, fresh: false }).launch, null);
});

test("/open with a row invitation on a Mac launches Weaver whatever this browser knows", () => {
  for (const known of [true, false]) {
    const d = visitRow({ pathname: "/open", known });
    assert.equal(d.view, "row-opening");
    assert.equal(d.launch, ROW_WEAVER);
    assert.equal(d.web, ROW_WEB);
    assert.equal(d.remember, undefined);
  }
});

test("a row invitation on Android offers Weaver by intent, and only /open launches it, with no fallback", () => {
  const intent = "intent://join" + ROW_QUERY + "#Intent;scheme=fbrc;S.secret=" + ROW_SECRET + ";end";
  const join = visitRow({ ua: UA.android, maxTouchPoints: 5 });
  assert.deepEqual(join, { view: "row-join", weaver: intent, web: ROW_WEB, launch: null });
  const open = visitRow({ pathname: "/open", ua: UA.android, maxTouchPoints: 5 });
  assert.deepEqual(open, { view: "row-join", weaver: intent, web: ROW_WEB, launch: intent });
  assert.doesNotMatch(open.launch, /browser_fallback_url/);
  assert.equal(visitRow({ pathname: "/open", ua: UA.android, maxTouchPoints: 5, fresh: false }).launch, null);
});

test("a row invitation's onward link is rebuilt from address, invite and instance alone", () => {
  const search = "?fbclid=X1&" + ROW_QUERY.slice(1) + "&utm_source=chat";
  const d = visitRow({ search });
  assert.equal(d.web, ROW_WEB);
  assert.equal(d.weaver, ROW_WEAVER);
  // Reordered parameters come out in the shell's order.
  const shuffled = "?" + new URLSearchParams({ instance: ROW_INSTANCE, invite: ROW_ID, address: ROW_ADDRESS });
  assert.equal(visitRow({ search: shuffled }).web, ROW_WEB);
});

test("a canonical secret of any length from 16 bytes passes", () => {
  for (const hash of ["#" + "A".repeat(21) + "Q", "#" + "A".repeat(24), "#" + ROW_SECRET]) {
    assert.equal(visitRow({ hash }).view, "row-join", hash);
  }
});

test("a row invitation without an instance is valid, and none is added", () => {
  const search = "?" + new URLSearchParams({ address: ROW_ADDRESS, invite: ROW_ID });
  const d = visitRow({ search });
  assert.equal(d.web, CONFIG.webWeaver + "/join" + search + "#" + ROW_SECRET);
});

test("a row invitation goes on only to Web Weaver, whatever service or port the address names", () => {
  for (const host of ["evil.example", "cfs.example:8443", "web-weaver.example"]) {
    const address = "cf://" + host + "/" + SPACE_DID + "/~space";
    const search = "?" + new URLSearchParams({ address, invite: ROW_ID });
    const tail = search + "#" + ROW_SECRET;
    assert.deepEqual(visitRow({ search }),
      { view: "row-join", weaver: "fbrc://join" + tail, web: CONFIG.webWeaver + "/join" + tail, launch: null }, host);
    // A known Mac still launches Weaver for any well-formed address.
    assert.equal(visitRow({ search, known: true }).launch, "fbrc://join" + tail, host);
    for (const ua of [UA.mac, UA.windows, UA.android]) {
      const d = visitRow({ search, ua, known: true });
      assert.equal(new URL(d.web).origin, new URL(CONFIG.webWeaver).origin, host);
    }
  }
});

test("a row invitation that isn't one the shell would accept has nothing to open", () => {
  const bad = [
    { hash: "" },
    { hash: "#" },
    { hash: "#short" },
    { hash: "#code=" + ROW_SECRET },
    { hash: "#" + ROW_SECRET + "=" },
    // Not what base64url re-encodes to: a stray length, or stray low bits.
    { hash: "#" + ROW_SECRET + "AB" },
    { hash: "#" + ROW_SECRET.slice(0, -1) + "B" },
    { hash: "#" + "A".repeat(21) + "B" },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS, invite: "XYZ" }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS, invite: ROW_ID.toUpperCase() }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS, invite: ROW_ID, instance: "ab" }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace("~space", "~root"), invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS + "/title", invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace(ROW_HOST, ROW_HOST.toUpperCase()), invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace(ROW_HOST, ROW_HOST + ":443"), invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace(ROW_HOST, "user@" + ROW_HOST), invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: "https://" + ROW_HOST + "/" + SPACE_DID + "/~space", invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: "", invite: ROW_ID }) },
    // DIDs of the right shape whose base58 isn't a SHA-256 multihash: too
    // large (0x1222…) and too small (0x121e…).
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace(SPACE_DID, "did:peer:3zQm" + "1".repeat(44)), invite: ROW_ID }) },
    { search: "?" + new URLSearchParams({ address: ROW_ADDRESS.replace(SPACE_DID, "did:peer:3zQm" + "z".repeat(44)), invite: ROW_ID }) },
    // Repeated parameters, which the shell, Weaver and CFS refuse.
    { search: ROW_QUERY + "&address=" + encodeURIComponent(ROW_ADDRESS) },
    { search: ROW_QUERY + "&invite=" + ROW_ID },
    { search: ROW_QUERY + "&instance=" + ROW_INSTANCE },
  ];
  for (const over of bad) {
    for (const pathname of ["/join", "/open"]) {
      for (const [ua, known] of [[UA.mac, true], [UA.windows, false]]) {
        assert.deepEqual(visitRow(Object.assign({ pathname, ua, known }, over)), { view: "stale" }, JSON.stringify(over));
      }
    }
  }
});

test("a row invitation in an in-app browser asks to be opened elsewhere, with a clean link", () => {
  const d = visitRow({ ua: UA.instagram, search: ROW_QUERY + "&fbclid=X1" });
  assert.deepEqual(d, { view: "in-app", link: "https://fbrc.social/join" + ROW_TAIL, keepAddress: true });
});

test("legacy invitations go on as before while legacyLinks is forward", () => {
  assert.equal(CONFIG.legacyLinks, "forward");
  assert.equal(visit({}).redirect, WEB);
});

test("legacy invitations say to ask for a new one once legacyLinks is expired", () => {
  withConfig({ legacyLinks: "expired" }, () => {
    for (const pathname of ["/join", "/open"]) {
      for (const [ua, known] of [[UA.mac, true], [UA.windows, false], [UA.instagram, false]]) {
        assert.deepEqual(visit({ pathname, ua, known }), { view: "expired" }, pathname);
      }
    }
    // Row links and pattern-index invitations are not legacy.
    assert.equal(visitRow({}).view, "row-join");
    assert.equal(visitIndex({}).view, "index-join");
    // Nothing named at all is still just stale.
    assert.deepEqual(visit({ search: "", hash: "" }), { view: "stale" });
  });
});

const ROW_LOOM = "cf://" + ROW_HOST + "/" + SPACE_DID + "/~root";
const ROW_SPACE = "?" + new URLSearchParams({ address: ROW_LOOM });
const ROW_SHELL = CONFIG.webWeaver + "/space" + ROW_SPACE;

test("a row space link goes to Web Weaver's /space with the address, on every device", () => {
  for (const [ua, maxTouchPoints] of [[UA.mac, 0], [UA.iphone, 5], [UA.android, 5], [UA.windows, 0]]) {
    assert.deepEqual(visitSpace({ search: ROW_SPACE, ua, maxTouchPoints }),
      { view: "redirect", redirect: ROW_SHELL }, ua);
  }
});

test("a row space link on a Mac known to have Weaver opens fbrc://space with the address", () => {
  assert.deepEqual(visitSpace({ search: ROW_SPACE, known: true }), {
    view: "opening",
    rememberOnLeave: true,
    launch: "fbrc://space" + ROW_SPACE,
    web: ROW_SHELL,
  });
});

test("a row space link takes any canonical entity, and drops other parameters", () => {
  for (const entity of ["~space", "cfrow1:" + "0f".repeat(32), "notes", "notes/items/0"]) {
    const address = "cf://" + ROW_HOST + "/" + SPACE_DID + "/" + entity;
    const d = visitSpace({ search: "?utm_source=x&" + new URLSearchParams({ address }), known: true });
    assert.equal(d.launch, "fbrc://space?" + new URLSearchParams({ address }), entity);
    assert.equal(d.web, CONFIG.webWeaver + "/space?" + new URLSearchParams({ address }), entity);
  }
});

test("a row space link goes on only to Web Weaver, whatever service it names", () => {
  const search = "?" + new URLSearchParams({ address: "cf://evil.example/" + SPACE_DID + "/~root" });
  assert.equal(visitSpace({ search }).redirect, CONFIG.webWeaver + "/space" + search);
  assert.equal(visitSpace({ search, known: true }).launch, "fbrc://space" + search);
});

test("legacy space links say to ask for a new one once legacyLinks is expired", () => {
  withConfig({ legacyLinks: "expired" }, () => {
    for (const known of [true, false]) {
      assert.deepEqual(visitSpace({ known }), { view: "expired" });
    }
    assert.equal(visitSpace({ search: ROW_SPACE }).redirect, ROW_SHELL);
    assert.deepEqual(visitSpace({ search: "" }), { view: "home" });
  });
});

test("a row space link with its address repeated goes home", () => {
  assert.deepEqual(visitSpace({ search: ROW_SPACE + "&" + ROW_SPACE.slice(1) }), { view: "home" });
});

test("a row space link that isn't a canonical address goes home", () => {
  for (const address of ["", "cf://" + ROW_HOST, ROW_LOOM + "/../x", "cf://" + ROW_HOST + "/" + SPACE_DID + "/Bad", ROW_LOOM + "/%zz"]) {
    assert.deepEqual(visitSpace({ search: "?" + new URLSearchParams({ address }) }), { view: "home" }, address);
  }
});
