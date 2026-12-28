# Simgentic 0.5 accounts server: independent review (Kai)

Reviewed 2026-12-28. The reviewer did not write this code. No files under /home/user/sg/web were changed.

What was run:
- `node tests/server.mjs`: 29 passed (memory store).
- `node tests/server.mjs --table`: 29 passed (Azurite).
- `node tests/client.mjs`: 14 passed.
- My own probes, in /tmp/review/*.mjs. They use the memory store on 127.0.0.1, plus one Azurite probe on port 10112.

What I could not check:
- Real Azure Table Storage. That includes the batch conflict error shape and lone UTF-16 surrogates at chunk boundaries.
- Real App Service `client-ip` behaviour.
- ACS email timing.
- A real browser with the CSP applied.
- Real GPU and frame rate.

## Graded checks

| # | Check | Grade | Reason and evidence |
|---|---|---|---|
| 1 | Racing sign-ups for one handle or email: exactly one wins | PASS | The memory store checks and sets with no await between them (store-memory.mjs:16-23). The table store writes all three rows in one entity group transaction in partition `id` (store-table.mjs:58-62). The 12-way handle race and the 12-way email race pass on both stores (tests/server.mjs:160-169). Real Azure was not tested, and the research says to run it once there (accounts-research.md:143-150). |
| 2 | Only scrypt hashes; sign-in doesn't reveal which logins exist | FAIL (one leak) | Sign-in passes. Unknown logins run `dummyVerify` (accounts.mjs:94, app.mjs:280). A probe measured the medians at 184 ms (known handle) and 179 ms (unknown); the gap is noise. Both get `wrong_login`, and both lock after 5 tries. **Forgot-password leaks by timing**: it awaits the email send only when the account exists (app.mjs:351). In ACS mode that send includes `pollUntilDone` (mail.mjs:16-17), so it takes seconds against microseconds. On Azure, sign-in also does one extra Table read for existing logins (app.mjs:279), a small difference. |
| 3 | WebID uses the configured origin; serves Turtle, JSON-LD and HTML; never the email | PASS | URLs come from `cfg.origin` only (accounts.mjs:120-121, app.mjs:22). `pickFormat` picks the format (webid.mjs:243). A probe scanned `/id/<h>` with all 3 Accept types, and `/api/profile/<h>`, for the email: none found. Turtle escaping held against display names, bios and agent names containing `"`, `\`, newlines and `> . <x>` (probe p_ttl.mjs). |
| 4 | Cross-site writes refused; cookie flags | PASS | Every non-GET request is checked in `sameSiteWrite` (app.mjs:133-139). A probe got 403 for a foreign Origin, `Origin: null`, `Sec-Fetch-Site: same-site`, a missing header, and the preflight, which gets no ACAO. On https the cookie is `__Host-sg_session=…; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure` (probe p_https.mjs), and HSTS is sent. |
| 5 | Keys never reach a browser; relay for listed accounts only; scrubbing | PASS (with a scrubbing bug, M2) | `/relay/v1/platforms` returns only env *names* (relay-server.mjs:27). Unlisted accounts get `relay_off` (app.mjs:448). Output and errors are scrubbed against both the patterns and every `*_KEY/_TOKEN/_SECRET/CONNECTION_STRING` env value (relay-server.mjs:29-34). Office documents are scrubbed on the server (app.mjs:173). The scrub itself corrupts documents: see M2. |

## Findings

### High

**H1. One account can exhaust server memory: the office has no byte cap, and three paths load the whole office.**
- The office caps 5,000 documents of 400,000 characters each (app.mjs:20, 384), which is up to 2 billion characters, about 4 GB in UTF-16.
- `GET /api/office` (app.mjs:369) loads and stringifies everything in one response.
- `keysFor` (app.mjs:162) calls `officeList` just to read the row keys. The table store then downloads and parses every full document (store-table.mjs:128-135).
- `teamFor` (app.mjs:181) does the same on **unauthenticated** `/id/<handle>` and `/api/profile/<handle>` requests. The cache is set only after the await, so concurrent misses each load the whole office.
- Probe (p_big.mjs): 200 documents of 390k characters were accepted. One GET returned 78 MB in 603 ms, and RSS grew 230 MB.
- At the cap, `JSON.stringify` exceeds V8's string limit, and a B1 instance (1.75 GB) runs out of memory.

Fix:
- Add a per-office byte budget, for example 25 MB. Track it in the account row or a counter row.
- Make `keysFor` select `RowKey` only (`officeCount` already shows how).
- Have `teamFor` query only `RowKey ge 'agents|' and RowKey lt 'agents}'` with `select`.
- Store an in-flight promise in `teamCache` so concurrent misses share one load.
- Consider paging `GET /api/office`.

### Medium

**M1. Forgot-password timing reveals which emails have accounts (ACS mode)** (app.mjs:351). Don't await `sendLink`: fire it and catch, as sign-up does at line 263. Or answer first and send after.

**M2. Server-side scrubbing silently deletes other fields of a document.** `scrub` runs on the *serialized* JSON (app.mjs:173). The pattern `\bBearer\s+\S{12,}` (relay-server.mjs:28) runs past the closing quote, because compact JSON has no spaces.
- Probe: `{text:"…Authorization: Bearer abc", note:"second field", n:5}` saved as `{"text":"…Authorization: [key removed] field","n":5}`. The `note` field is gone, and the save answered 200.
- If no later space exists, `JSON.parse` throws and the save fails with a 500.
- The same pattern in `relayAsk` (relay-server.mjs:47) turns a proposal containing "Bearer x" into a 502.

Fix: scrub string values and keys by walking the object, like `scrubDeep` in js/platforms.js:193-197. Or limit the Bearer token to `[A-Za-z0-9._~+/=-]{12,}`.

**M3. Import bypasses the document cap.**
- The check counts only the incoming documents (app.mjs:399), and `replace:false` adds them to the existing ones.
- Probe: three imports of 4,000 left 12,000 documents in one office (cap 5,000).
- This feeds H1 and storage cost.

Fix: when `replace` isn't true, check `existing ∪ incoming`. Also apply the byte budget.

**M4. Relay access is keyed by handle, which is first come, first served** (accounts.mjs:117, app.mjs:448). If `RELAY_HANDLES=pena` is set before Mr. Pena registers `pena`, anyone who grabs that handle spends his keys. Email verification isn't required either. Fix: key on the account id (`RELAY_ACCOUNTS=a_…`), or also require `emailVerified` plus a configured email hash.

**M5. `EMAIL_PEPPER` is optional, and changing it breaks uniqueness.**
- server.mjs:24 only warns when it is missing.
- If it is set or changed after launch, every existing `e:` row stops matching. Sign-in by email then fails for existing accounts, and the same email can sign up again.
- The email is stored in plain text in the account row anyway (app.mjs:253), so the pepper protects little.

Fix: refuse to start when `WEBSITE_SITE_NAME` is set and the pepper is empty. Document that it can never change. Use HMAC-SHA256 with the pepper as key.

### Low

- **L1** `decodeURIComponent` is not guarded in `/api/profile/:handle` (app.mjs:410). `/api/profile/%E0%A4%A` returns a 500 and logs a server error (probe). Wrap it in try/catch and return 404.
- **L2** Agent WebIDs in a browser are broken.
  - `/id/<h>/agents/<id>` with `Accept: text/html` serves profile.html with status 200, even for a missing agent (app.mjs:428-431).
  - site/js/profile.js:5 only matches `/id/<h>`, so the page says "No such profile".
  - Fix: return 404 for unknown agents on the HTML path, and let profile.js show the person and highlight the agent.
- **L3** A token of the wrong kind is burned.
  - `takeLink` deletes the token before checking `kind` (app.mjs:152-153). A verify token posted to `/api/password/reset` is consumed (probe).
  - Password change and reset leave other outstanding reset links valid for their hour.
  - Fix: check the kind before deleting. Delete the account's reset tokens on password change or reset.
- **L4** CSP `connect-src 'self' https://api.anthropic.com` (app.mjs:53) blocks the 0.4 self-hosted relay and a custom `ANTHROPIC_BASE` on `/play`. Because `getRelay()` wins over the server relay (js/platforms.js:77), a listed user with an old relay address saved silently loses the server relay. Fix: prefer the server relay when signed in and listed, or document that `/play` on the public site uses only the server relay.
- **L5** Office writes also count against `api:<ip>` at 300 a minute (app.mjs:233), which is below the 600 a minute office limit, and people behind one NAT share it. `store.queue` doesn't retry a 429 (js/store.js:83-87), so that write is lost. Fix: exempt office writes from `apiIp`, or retry after `Retry-After`.
- **L6** Verify email body injection and mail quota.
  - The verify email includes the attacker-chosen display name ("Hi ${name}", mail.mjs:35). Sign-up can send it to any address, 5 per hour per IP.
  - On an Azure managed domain (10 per hour for the whole subscription), two IPs can use up the quota and block real resets.
  - Fix: leave the display name out of the mail, and add a global mail budget.
- **L7** Sign-in timing: a real account costs one more Table read than an unknown login (app.mjs:279). Fix: read a dummy account id on the unknown path.
- **L8** Per-account lockout (5 tries per 15 minutes) lets anyone lock a known handle out indefinitely. This is the plan's own trade-off; consider an IP-plus-account key or a CAPTCHA after the lock.
- **L9** Table storage behaviour that isn't verified on Azure.
  - (a) Batch conflict error shape: `isConflict` relies on 409 or EntityAlreadyExists.
  - (b) `pack` splits at 30,000 UTF-16 units and can split a surrogate pair across properties. Azurite round-trips it (probe p_azurite.mjs); real Azure was not tested. Fix: split on a code-point boundary, or store UTF-8 in `Edm.Binary`.
  - (c) Expired sessions and unused tokens are never removed.
  - (d) Every request reads partition `id`, whose throughput target is about 2,000 entities a second.
- **L10** `officeKeys` holds up to 2,000 sets of up to 5,000 keys each (app.mjs:163), which could reach hundreds of MB.
- **L11** `client-ip` trust (app.mjs:72-76) depends on App Service overwriting the header (research cites the Azure GitHub doc). Behind Front Door or App Gateway it would be the proxy's IP, and every user would share one bucket (5 sign-ups an hour site-wide). Check this on the real app before launch.
- **L12** Pages set `<meta name="referrer" content="strict-origin-when-cross-origin">`, which overrides the server's `same-origin` header. Tokens are in the fragment, so nothing leaks; this is noted only for consistency.
- **L13** Bidi control characters are stripped from display names but not from agent names or roles (webid.mjs:184), so profiles can show reversed text. The output is still escaped safely.

## Checked and found fine

- **Path traversal:** 14 variants returned 404, including encoded `..`, backslash, dotfiles, `/package.json`, `/server/`, `/tests/`, `/node_modules/` and `/relay/relay.mjs` (401, a route rather than a file).
- **Open redirect:** `safeNext` (site/js/api.js:179-191) rejects `//`, backslash, control characters and other origins.
- **XSS:** the public pages and `accountSettings` (js/ui.js:638-672) use `textContent` and text nodes only; `innerHTML` is used only for built-in icon SVGs.
- **Inline code:** no inline scripts or `on*=` handlers.
- **Fonts and vendor scripts:** Google Fonts and `vendor/three.min.js` are allowed by the CSP.
- **Sessions:** they end on password change (other devices), reset (all), sign-out and delete (probe and tests). There is no session fixation: the server makes the token, and `__Host-` blocks sibling-domain cookies.
- **Headers:** no user data reaches response headers.
- **Body limits:** 20 KB for account calls, 1 MB for the office, 8 MB for import.
- **Page and server agreement:** field names, error codes and statuses match between the pages and the server.
