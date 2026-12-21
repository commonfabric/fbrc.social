# fbrc.social

The link domain for Common Fabric share links.

## Why

A share link to a loom should open in Weaver when the person has Weaver, and in
Web Weaver when they don't. Phones and Macs only hand a link to an app when the
link's domain is public and says which apps may open it, so share links need a
public domain that belongs to Common Fabric rather than to any one service or
Weaver. This repository is that domain's whole website: two association files
and one tiny landing page for the cases where the operating system doesn't
hand the link to Weaver itself.

The design, including the journeys it was graded against, is in the loom
repository at `docs/development/projects/share-links/design.md`.

## What it serves

| Path                                       | What it is                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `/.well-known/apple-app-site-association`  | Lets Weaver on iPhone, iPad and Mac claim `/join`, `/open`, `/space`, `/index-join` and `/pair`.        |
| `/join?host&space&invite#code`             | A share link. Without Weaver, goes straight on to Web Weaver; on a Mac browser known to have Weaver, tries Weaver and offers **Continue in browser**. |
| `/open?…#code`                             | The same link, reached from Web Weaver's **Open in Weaver**: the person asked for Weaver.      |
| `/setup#n`                                 | Opened by Weaver's onboarding card, so this browser remembers its owner has Weaver.            |
| `/index-join?invite&inviter#code`          | An invitation to the pattern index, which Weaver redeems through the person's Common Fabric service. A browser on a Mac, iPhone or iPad, other than an app's built-in one, tries to open Weaver (`fbrc://index-join`) when the link is opened; one without Weaver may say it can't open the address. Every browser offers **Open in Weaver** and **Get Weaver**. Nothing on the web redeems it, so the code stays in the address for a retry or another device, and the page opens no connection. |
| `/pair#code&host&did`                      | A pairing link, which a paired Weaver shows as a QR code for an iPhone or iPad to scan. Weaver takes it from the operating system, through the association file, or from its own scanner. Whoever redeems the code first receives the person's identity key, so a browser that lands here is handed nothing: the page drops the code from the address, says where to scan in Weaver, and offers **Get the Weaver**. It opens no connection and launches nothing. A Weaver released before it read this address says it can't open the link and to update. |
| `/space?host&space`                        | A link to a loom, which grants nothing: someone with access opens it, anyone else is told they have none. Goes to Web Weaver's `/space` for now: released Weavers refuse a link they don't know, so the association file claims it, and a Mac known to have Weaver opens `fbrc://space`, only once a released Weaver reads it. |
| `/join?address&invite[&instance]#secret`   | A row-runtime invitation, as CFS mints it: `address` is `cf://<service>/<space>/~space`, the fragment is the bare base64url secret. A malformed one, a repeated parameter, a space that isn't a well-formed `did:peer:3`, or no secret has nothing to open. Other parameters (`fbclid`, `utm_…`) are dropped, since the shell refuses them: the page rewrites the query from `address`, `invite` and `instance` alone, in that order, for Weaver and Web Weaver. Continuing in a browser makes a new identity on the inviter's service and uses the invitation up, so no browser goes on without a click: a Mac known to have Weaver launches `fbrc://join`, and every other browser asks, **Open in Weaver** or **Continue in this browser**. Continuing goes to Web Weaver's `/join` with only `address`, `invite` and `instance`; Web Weaver decides which services it supports. |
| `/open?address&invite[&instance]#secret`   | The same, where the person asked for Weaver: a Mac launches it whatever the browser knows, and Android launches `intent://join…;scheme=fbrc;S.secret=…` with no fallback address. |
| `/space?address`                           | A row-runtime link to a loom (`cf://<service>/<space>/<entity>`): a Mac known to have Weaver opens `fbrc://space?address=…`, any other browser goes to Web Weaver's `/space?address=…`. |

`CONFIG.legacyLinks` says what happens to invitations written before the row
runtime (`host`, `space` and `invite`, with `#code=`): `"forward"` sends them on
as the table says; `"expired"` says the invitation predates an upgrade and to
ask for a new one. Legacy `/space?host&space` links get the same page. It is flipped to `"expired"` when CFS mints only row links.

Android's `assetlinks.json` is added once the signing key's fingerprint is
known.

The invitation's code travels after the `#`, which browsers never send to a
server, so this site never sees it. Before it checks anything, the page takes
every link out of the address bar and its history entry, query and all, and
keeps it only in memory, so a reload, Back or a restored tab has nothing left
to open. Two keep their address: an app's built-in browser, because the app's
own **Open in Safari/Chrome** takes the current address and is the main way out
of it, and a pattern-index invitation, a legacy form outside the row spec that
nothing on the web redeems, so its code stays for a retry or another device. A
page loaded in a frame does nothing. Every page runs the same script,
`src/route.js`; only each page's preview differs. Its Content-Security-Policy allows only that one inline script
and style, by hash, and no network connections. Web Weaver's address is fixed
in the script and never taken from the link.

## Weavers

Every Weaver, from any maker, answers the `fbrc:` scheme for
invitations, so nothing here lists Weavers for the landing page; on a Mac the
default Weaver opens. The association files do list Weaver apps, because
that list is what lets iPhone, iPad, Mac and Android open a Weaver straight
from Messages, Mail or a chat app. Being on it is a speed-up, not a
requirement: a Weaver that isn't listed still works through the landing page.

To add a Weaver, open a pull request adding its Apple app ID (team ID and
bundle ID) to `APPLE_APP_IDS` in `build.py`, and, once Android is served, its
package name and signing certificate's SHA-256 fingerprint. Apple and Android
pick among several listed apps themselves, so the order of the list matters to
anyone with more than one Weaver installed.

## Working on it

```bash
npm install
npx playwright install chromium-headless-shell
npm test
```

`npm test` builds `site/` and runs the routing tests and the headless browser
tests. With Chrome installed, `PW_CHANNEL=chrome npm test` uses it (still
headless) instead of Playwright's download.

Pushing to `main` publishes `site/` to GitHub Pages.

## Knowing a browser has Weaver

A browser can't tell whether an app took an `fbrc:` link: with no app to
answer, most browsers fail silently. So the page never says Weaver opened. It
says **Opening Weaver…**, always with **Continue in browser**, and a Mac
browser learns its owner has Weaver only from:

- `/setup`, which Weaver itself opens.
- The window losing focus (`blur`) after the page fires the launch, which is
  what happens when an app comes forward. Each launch forgets Weaver first and
  must earn the remember again, so a wrong guess lasts one link at most.

Focus is a heuristic, not proof: a browser's own "Open Weaver?" prompt or
"can't open" alert takes focus too, as does switching tabs right after the
launch. Being hidden is not counted, because closing the tab or going Back
hides the page as well. **Continue in browser** forgets Weaver at once. Someone
who has Weaver and continues in the browser is sent to Web Weaver until they
next use **Open in Weaver**.

## Keep in mind

- Apple fetches the association file through its own CDN and refreshes it
  within about a day, so it must be right before a Weaver build claims the
  domain. Serve it directly: no redirect, no bot protection.
- Web Weaver must never live on this domain or a subdomain of it, or Safari
  would treat its **Open in Weaver** action as a same-site click and keep it in
  the browser.
