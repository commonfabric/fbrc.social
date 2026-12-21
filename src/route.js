// The landing page's whole program. It runs only when the operating system did
// not hand a link to Weaver itself, and decides from what this browser has
// learned about its owner where the link goes next. `decide` is pure and is
// what the tests cover; `run` applies its answer to the page.
//
// Design: loom docs/development/projects/share-links/design.md.
"use strict";

// Fixed addresses, never taken from the link, so a crafted link cannot send
// the invitation's code anywhere else.
var CONFIG = {
  webWeaver: "https://web-weaver.saga-castor.ts.net",
  // The invitation scheme every Weaver answers, from any maker; the Mac's
  // default Weaver gets it.
  scheme: "fbrc",
  getWeaver: "https://commonfabric.com/",
  storageKey: "has-weaver",
  // Invitations written before the row runtime (host, space and invite in the
  // query, the code in "#code="). "forward" sends them on as before;
  // "expired" says to ask for a new one, once CFS mints only row links.
  legacyLinks: "forward",
};

// Apps whose built-in browsers lose the identity a guest makes once they
// close, and often refuse to open other apps.
var IN_APP = /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|musical_ly|BytedanceWebview|Pinterest|Line\/|; wv\)/;

function deviceOf(ua, platform, maxTouchPoints) {
  if (/Android/.test(ua)) return "android";
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  // iPadOS asks for desktop sites and reports itself as a Mac with touch.
  if (/Macintosh/.test(ua)) return maxTouchPoints > 1 ? "ios" : "mac";
  if (platform === "MacIntel" && maxTouchPoints > 1) return "ios";
  return "other";
}

// A canonical cf:// address, as labs' parseAddressStrict accepts it, narrowed
// to what a link here needs: a lowercase DNS name (or dotted IPv4; no
// brackets), a port only when it is not 443, a space's did:peer:3 (labs
// parseDid), an entity, and path tokens. Returns null
// for anything else; the service's shell checks the address again.
var ADDRESS = /^cf:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(?::([1-9][0-9]{0,4}))?\/(did:peer:3zQm[1-9A-HJ-NP-Za-km-z]{44})\/(~space|~root|cfrow1:[0-9a-f]{64}|[a-z0-9]+(?:-[a-z0-9]+)*)((?:\/[A-Za-z0-9._~%-]+)*)$/;

// A space's DID as labs' parseDid reads it: did:peer:3 and the base58btc of
// a SHA-256 multihash (0x12 0x20 and 32 bytes), written canonically. Weaver
// refuses any other, so this page must too.
var BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function peer3(did) {
  if (!/^did:peer:3zQm[1-9A-HJ-NP-Za-km-z]{44}$/.test(did)) return false;
  var n = BigInt(0);
  var digits = did.slice("did:peer:3z".length);
  for (var k = 0; k < digits.length; k++) {
    n = n * BigInt(58) + BigInt(BASE58.indexOf(digits.charAt(k)));
  }
  // No leading "1", so no leading zero byte: the multihash is exactly 34
  // bytes, starting 0x12 0x20, and its base58 is then the only one.
  var top = n >> BigInt(256);
  return top === BigInt(0x1220);
}

function rowAddress(text) {
  var m = text === null || text.length > 2048 ? null : ADDRESS.exec(text);
  if (!m || !peer3(m[3])) return null;
  var port = m[2] === undefined ? null : Number(m[2]);
  if (port !== null && (port > 65535 || port === 443)) return null;
  var tokens = m[5] ? m[5].slice(1).split("/") : [];
  for (var t = 0; t < tokens.length; t++) {
    if (tokens[t] === "." || tokens[t] === "..") return null;
    try {
      decodeURIComponent(tokens[t]);
    } catch (_) {
      return null;
    }
  }
  // A name is at most 80 characters; "~" and "cfrow1:" forms are not names.
  if (m[4].length > 80 && !/^~|^cfrow1:/.test(m[4])) return null;
  return {
    authority: m[1] + (port === null ? "" : ":" + port),
    entity: m[4],
    tokens: tokens,
  };
}

var ROUTES = ["join", "open", "setup", "space", "index-join", "pair"];

function routeOf(pathname) {
  var p = pathname.replace(/\.html$/, "").replace(/\/+$/, "").slice(1);
  return ROUTES.indexOf(p) === -1 ? "" : p;
}

// in: { pathname, search, hash, host, fresh, ua, platform, maxTouchPoints,
//       known }
// out: { view, redirect?, launch?, remember?, rememberOnLeave?, keepAddress?,
//        web?, weaver?, link? }
//
// remember: Weaver itself sent the browser here, so it has Weaver.
// rememberOnLeave: forget Weaver, fire the launch, and remember it again only
// if the window then loses focus, the one sign a browser gives that an app
// took the link. Opening "fbrc:" with no app to answer it fails silently in
// most browsers, so the launch alone proves nothing, and each launch has to
// earn the remember afresh: a browser wrongly known to have Weaver learns
// otherwise on its next link. It is a heuristic: a browser's own "Open
// Weaver?" prompt or "can't open" alert also takes focus, and so does
// switching tabs by hand. Being hidden is not counted, since closing the tab
// or going Back hides the page too.
function decide(i) {
  var route = routeOf(i.pathname);
  var device = deviceOf(i.ua, i.platform, i.maxTouchPoints);
  var fragment = new URLSearchParams(i.hash.replace(/^#/, ""));

  if (route === "setup") {
    var nonce = fragment.get("n");
    if (device !== "mac" || !nonce) return { view: "setup-failed" };
    var reply = new URLSearchParams({ n: nonce });
    return {
      view: "setup",
      remember: true,
      launch: i.fresh ? CONFIG.scheme + "://setup?" + reply.toString() : null,
    };
  }
  if (route === "") return { view: "home" };

  if (route === "space") {
    // A link to a loom, which grants nothing (the SDK's space link): it names
    // the service and the space, and carries no code, so nothing is kept
    // from the fragment and any reload may open it again. It goes where an
    // invitation would, Weaver or Web Weaver; the app says whether this
    // person has access.
    var query = new URLSearchParams(i.search);
    if (query.has("address")) {
      var spaceAddress = query.getAll("address");
      return spaceAddress.length === 1 ? rowSpace(i, device, spaceAddress[0]) : { view: "home" };
    }
    if (!query.has("host") && !query.has("space")) return { view: "home" };
    if (CONFIG.legacyLinks === "expired") return { view: "expired" };
    if (IN_APP.test(i.ua)) {
      return { view: "in-app", link: "https://" + i.host + "/space" + i.search, keepAddress: true };
    }
    var webSpace = CONFIG.webWeaver + "/space" + i.search;
    if (device === "mac" && i.known) {
      return {
        view: "opening",
        rememberOnLeave: true,
        launch: i.fresh ? CONFIG.scheme + "://space" + i.search : null,
        web: webSpace,
      };
    }
    return { view: "redirect", redirect: webSpace };
  }

  if (route === "pair") {
    // A paired Weaver shows this address as a QR code, with a pairing code
    // after the "#". Whoever redeems that code first receives the person's
    // identity key, so this page hands it to nothing: Weaver takes the
    // address from the operating system or from its own scanner, and a
    // browser that lands here drops the code from the address and says
    // where to scan.
    return { view: "pair" };
  }

  if (route !== "index-join") {
    var params = new URLSearchParams(i.search);
    if (params.has("address")) return rowJoin(i, route, device, params);
    if (CONFIG.legacyLinks === "expired" && (params.has("host") || params.has("space"))) {
      return { view: "expired" };
    }
  }

  var code = fragment.get("code");
  var link = "https://" + i.host + "/join" + i.search + i.hash;
  var web = CONFIG.webWeaver + "/join" + i.search + i.hash;
  var weaver = CONFIG.scheme + "://join" + i.search + i.hash;

  // The code is removed from the address after the first visit to /join or
  // /open, so a reload, a back button or a restored tab has nothing left to
  // open; a link that lost it on the way has nothing either.
  if (!code) return { view: "stale" };

  if (route === "index-join") {
    // The pattern index's invitations are redeemed by Weaver alone, through
    // the person's Common Fabric service, and nothing on the web can redeem
    // them. So a browser on a Mac, iPhone or iPad tries Weaver when the link
    // is opened, though one without Weaver may then say it can't open the
    // address. An app's built-in browser often refuses to open other apps, so
    // it only offers Weaver, as every browser does. The code stays in the
    // address for a retry or another device.
    var index = CONFIG.scheme + "://index-join" + i.search + i.hash;
    return {
      view: "index-join",
      weaver: index,
      launch: (device === "mac" || device === "ios") && i.fresh && !IN_APP.test(i.ua) ? index : null,
      keepAddress: true,
    };
  }

  // Nothing is launched here, and the app's own "Open in Safari/Chrome" menu
  // item takes the current address, so the code stays in it.
  if (IN_APP.test(i.ua)) return { view: "in-app", link: link, keepAddress: true };

  if (route === "join") {
    if (device === "mac" && i.known) {
      return {
        view: "opening",
        rememberOnLeave: true,
        launch: i.fresh ? weaver : null,
        web: web,
      };
    }
    return { view: "redirect", redirect: web };
  }

  // route === "open": the person asked for Weaver.
  if (device === "mac") {
    return {
      view: "opening",
      rememberOnLeave: true,
      launch: i.fresh ? weaver : null,
      web: web,
    };
  }
  if (device === "android") {
    // Names the scheme and no app, so Android hands it to whichever Weaver
    // answers it, or to the fallback when none does.
    var intent = "intent://join" + i.search + "#Intent;" +
      "scheme=" + CONFIG.scheme + ";" +
      "S.code=" + encodeURIComponent(code) + ";" +
      "S.browser_fallback_url=" + encodeURIComponent(web) + ";end";
    return { view: "not-opened", launch: i.fresh ? intent : null, web: web };
  }
  if (device === "ios") return { view: "not-opened", web: web };
  return { view: "redirect", redirect: web };
}

// Unpadded base64url of at least 16 bytes that re-encodes to itself, as the
// shell requires: no length of 1 mod 4, and no stray bits in the last digit.
function canonicalSecret(text) {
  if (!/^[A-Za-z0-9_-]{22,}$/.test(text) || text.length % 4 === 1) return false;
  var last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    .indexOf(text.charAt(text.length - 1));
  var spare = { 0: 0, 2: 15, 3: 3 }[text.length % 4];
  return (last & spare) === 0;
}

// A row-era invitation: /join?address=cf://<service>/<space>/~space
// &invite=<32 hex>[&instance=<64 hex>]#<base64url secret>, checked as labs'
// consumeRowJoin checks it. Continuing in the browser creates a new identity
// on the inviter's service and spends the invitation, which a person with a
// Weaver would rather redeem there, so nothing goes on to the web without a
// click: a known Mac launches Weaver, and every other browser asks.
function rowJoin(i, route, device, params) {
  // A repeated parameter is refused, as the shell, Weaver and CFS refuse it.
  var repeated = ["address", "invite", "instance"].some(function (k) {
    return params.getAll(k).length > 1;
  });
  if (repeated) return { view: "stale" };
  var address = params.get("address");
  var id = params.get("invite");
  var instance = params.get("instance");
  var secret = i.hash.replace(/^#/, "");
  var target = rowAddress(address);
  if (
    !target || target.entity !== "~space" || target.tokens.length ||
    !/^[0-9a-f]{32}$/.test(id || "") ||
    (instance !== null && !/^[0-9a-f]{64}$/.test(instance)) ||
    !canonicalSecret(secret)
  ) return { view: "stale" };

  // Only these, in this order: the shell refuses any other parameter, and a
  // chat app's fbclid or utm_ would otherwise reach it.
  var rebuilt = new URLSearchParams({ address: address, invite: id });
  if (instance !== null) rebuilt.set("instance", instance);
  var tail = "?" + rebuilt.toString() + "#" + secret;
  var weaver = CONFIG.scheme + "://join" + tail;

  if (IN_APP.test(i.ua)) {
    return { view: "in-app", link: "https://" + i.host + "/join" + tail, keepAddress: true };
  }
  // Web Weaver, fixed here, decides which services it supports; the
  // address's host is never where this page sends anyone.
  var web = CONFIG.webWeaver + "/join" + tail;

  if (device === "mac" && (i.known || route === "open")) {
    // Its own view: continuing spends the invitation, so it says so and
    // Weaver stays the primary choice.
    return {
      view: "row-opening",
      weaver: weaver,
      rememberOnLeave: true,
      launch: i.fresh ? weaver : null,
      web: web,
    };
  }
  if (device === "android") {
    // Names the scheme and no app. The secret rides as an extra, since an
    // intent: URL's own "#" is taken; no fallback URL, which would spend the
    // invitation in the browser without asking.
    weaver = "intent://join?" + rebuilt.toString() + "#Intent;" +
      "scheme=" + CONFIG.scheme + ";" +
      "S.secret=" + encodeURIComponent(secret) + ";end";
  }
  return {
    view: "row-join",
    weaver: weaver,
    web: web,
    // Only /open, where the person asked for Weaver, launches it unasked.
    launch: device === "android" && route === "open" && i.fresh ? weaver : null,
  };
}

// A row-era link to a loom: /space?address=cf://<service>/<space>/<entity>.
// It grants nothing, so it goes on without asking, to Weaver on a known Mac
// and otherwise to Web Weaver's /space.
function rowSpace(i, device, address) {
  var target = rowAddress(address);
  if (!target) return { view: "home" };
  var tail = "?" + new URLSearchParams({ address: address }).toString();
  if (IN_APP.test(i.ua)) {
    return { view: "in-app", link: "https://" + i.host + "/space" + tail, keepAddress: true };
  }
  var web = CONFIG.webWeaver + "/space" + tail;
  if (device === "mac" && i.known) {
    return {
      view: "opening",
      rememberOnLeave: true,
      launch: i.fresh ? CONFIG.scheme + "://space" + tail : null,
      web: web,
    };
  }
  return { view: "redirect", redirect: web };
}

function run(w) {
  var store = null;
  try {
    store = w.localStorage;
  } catch (_) { /* storage blocked: nothing is known or remembered */ }
  function read() {
    try {
      return store !== null && store.getItem(CONFIG.storageKey) === "1";
    } catch (_) {
      return false;
    }
  }
  function write(on) {
    try {
      if (store === null) return;
      if (on) store.setItem(CONFIG.storageKey, "1");
      else store.removeItem(CONFIG.storageKey);
    } catch (_) { /* best effort; the page still routes */ }
  }

  var nav = w.performance && w.performance.getEntriesByType
    ? w.performance.getEntriesByType("navigation")[0]
    : null;
  // A framed page does nothing, so no other site can drive it (SHARE-26).
  if (w.top !== w.self) return;
  var loc = w.location;
  var pathname = loc.pathname;
  var search = loc.search;
  var hash = loc.hash;
  var d = decide({
    pathname: pathname,
    search: search,
    hash: hash,
    host: loc.host,
    fresh: !nav || nav.type === "navigate",
    ua: w.navigator.userAgent,
    platform: w.navigator.platform || "",
    maxTouchPoints: w.navigator.maxTouchPoints || 0,
    known: read(),
  });

  // decide() is pure, so this still comes before the page acts on anything.
  // Every link, refused and stale ones too, leaves the address bar and this
  // history entry and is kept only in memory, so a reload, the back button,
  // a restored tab or a look over the shoulder has nothing left to open
  // (SHARE-27, SHARE-28). Two keep it: an app's built-in browser, whose own
  // "Open in Safari/Chrome" takes the current address and is the main way
  // out of it, and a pattern-index invitation, which nothing on the web
  // redeems and which stays for a retry or another device.
  if ((search || hash) && !d.keepAddress) w.history.replaceState(null, "", pathname);

  // Set before the body draws: hides the fallback that shows only if this
  // script never runs.
  w.document.documentElement.className = "js";
  if (d.redirect) {
    loc.replace(d.redirect);
    return;
  }
  if (d.remember) write(true);

  function show() {
    var doc = w.document;
    var section = doc.querySelector('[data-view="' + d.view + '"]');
    if (section) section.hidden = false;
    doc.querySelectorAll("[data-web]").forEach(function (a) {
      a.href = d.web || CONFIG.webWeaver;
      a.addEventListener("click", function () {
        // Focus leaving after a choice of the browser is not the app.
        disarm();
        // Continuing in the browser is a choice for this link, and often
        // follows Weaver having opened: it keeps what the launch earned,
        // since the page can't tell that from the false evidence below,
        // and a browser that forgets has no way back on a link to a loom.
        // Only "Weaver didn't open?" forgets, which also undoes a remember
        // made on misleading evidence (a "can't open" alert takes focus).
        if (!a.hasAttribute("data-keep")) write(false);
      });
    });
    if (d.weaver) {
      doc.querySelectorAll("[data-weaver]").forEach(function (a) {
        a.href = d.weaver;
      });
    }
    doc.querySelectorAll("[data-get-weaver]").forEach(function (a) {
      a.href = CONFIG.getWeaver;
    });
    doc.querySelectorAll("[data-link]").forEach(function (el) {
      el.textContent = d.link || "";
    });
    doc.querySelectorAll("[data-copy]").forEach(function (b) {
      b.addEventListener("click", function () {
        var copied = w.navigator.clipboard
          ? w.navigator.clipboard.writeText(d.link)
          : Promise.reject(new Error("no clipboard"));
        copied.then(function () {
          b.textContent = "Copied";
        }, function () {
          // Many in-app browsers refuse the clipboard: select the link
          // instead, so a long-press copies it.
          var shown = doc.querySelector("[data-link]");
          var range = doc.createRange();
          range.selectNodeContents(shown);
          var sel = w.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          b.textContent = "Press and hold the link to copy it";
        });
      });
    });
    if (d.launch) {
      if (d.rememberOnLeave) {
        write(false);
        // Armed before the launch, so an app that comes forward at once is
        // seen.
        w.addEventListener("blur", left);
        // Leaving the page is no evidence; nor is focus moving after it has
        // gone or been put away in the back-forward cache.
        w.addEventListener("pagehide", disarm);
      }
      loc.href = d.launch;
    }
  }
  function left() {
    disarm();
    write(true);
  }
  function disarm() {
    w.removeEventListener("blur", left);
    w.removeEventListener("pagehide", disarm);
  }
  if (w.document.readyState === "loading") {
    w.document.addEventListener("DOMContentLoaded", show);
  } else show();
}

if (typeof module !== "undefined") {
  module.exports = { decide: decide, CONFIG: CONFIG };
} else {
  run(window);
}
