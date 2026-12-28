# Simgentic 0.5 plan: accounts, WebIDs and the public server

Drafted by Ada (builder) with the whole team, Dec 28, 2026. Status: plan, building. Ines's sources: docs/accounts-research.md.

## What 0.5 adds

A public Simgentic site that anyone can sign up for. One small Node server does it all:

- serves the game, a front page, and the sign-up, sign-in and account pages;
- keeps accounts and each account's office (agents, objects, work orders and the rest) in Azure Table Storage;
- gives every account a WebID, a permanent web address that names the person and serves a public profile;
- runs the 0.4 relay on the server, so platform keys stay in Azure and never reach a browser.

The claude.ai page keeps working exactly as before. Accounts only exist on the public site.

## Decisions (defaults until Mr. Pena says otherwise)

| Question | Default | Why |
| --- | --- | --- |
| Sign-in method | Email and password, hashed with scrypt; passkeys in 0.6 | Needs no outside service on day one. Passwords never leave the server unhashed. |
| Email (verify, reset) | Azure Communication Services Email; until it is set up, links are printed to the server log. An Azure managed domain sends only 10 emails an hour for the whole subscription, so launch needs his own domain | Reset and verify need an email sender; the code is ready, the Azure resource waits for his yes. |
| Hosting | Azure App Service, Linux, Node 24 LTS, B1 | He has shipped on App Service before. B1 has Always On; F1 would sleep. |
| Region | West US 3 (Phoenix) | Closest to him. Any region works. |
| Data | Azure Table Storage (Standard LRS) | Cheap, and an atomic batch in one partition makes handles and emails unique. Tested here with Azurite, Microsoft's local emulator. |
| Who may use the server's platform keys | Only account numbers listed in RELAY_ACCOUNTS (his) | Otherwise every stranger who signs up spends his money. Account numbers, not handles, so nobody can claim a listed handle first (Kai's review). |

## Accounts

- **Handle**: 3 to 24 characters, a-z, 0-9 and single hyphens, no hyphen at the ends, not on the reserved list (admin, api, id, simgentic, support and the like). Stored lower case. **Permanent**: it is part of the WebID, so it never changes. The display name can change any time.
- **Email**: one account per email, compared lower case and trimmed. Never shown publicly. Marked unverified until the person clicks the emailed link.
- **Password**: 15 to 256 characters (NIST SP 800-63B-4 asks for 15 when a password is the only factor); no composition rules; refused if the whole password is on the common-password list. Stored as `scrypt$N$r$p$salt$hash` (N = 2^15, r = 8, p = 3, OWASP's minimum; 16-byte salt, 64-byte hash; maxmem raised so Node accepts it), compared in constant time. Sign-in with an unknown login still runs one scrypt, so timing doesn't reveal which logins exist.
- **Account id**: a random 128-bit id (`a_` + 26 base32 characters), never reused.

### How uniqueness is kept

Sign-up writes three rows in one atomic batch in one partition of the `ids` table:

| RowKey | Holds |
| --- | --- |
| `h:<handle>` | the account id |
| `e:<sha256 of email>` | the account id |
| `a:<account id>` | the account |

Table Storage refuses the whole batch if any row exists, so two people racing for the same handle or email can never both win, even across server instances. Email rows key on a hash so the address isn't a row key.

## WebIDs

A WebID is an HTTP address that names a person; fetching it returns a profile that describes them (W3C WebID 1.0 draft, Solid WebID Profile). Ours:

- Person: `https://<site>/id/<handle>#me`. The profile document is `https://<site>/id/<handle>`.
- Agents: `https://<site>/id/<handle>/agents/<agentId>#me`, each acting on behalf of the person.
- The site address comes from the server's own setting `PUBLIC_ORIGIN`, never from the request, so nobody can mint WebIDs on another host name.
- Content negotiation: `text/turtle` (the default the spec asks for), `application/ld+json`, or an HTML profile page for browsers.
- Public by default: display name, handle, joined date and an optional short bio. Never the email. The team (agents) is listed only if the person turns on "Show my team on my profile" (off by default).
- Deleting an account deletes the profile; the handle is kept retired so the WebID never points to someone else.

## Signing in and staying signed in

- Session: a random 256-bit token in a cookie `sg_session` (HttpOnly, Secure, SameSite=Lax, 30 days, renewed on use). The server keeps only its SHA-256.
- Sign-out deletes the session row. Changing the password ends every other session.
- Cross-site protection: every request that changes something must carry the header `X-Simgentic: 1` and, when the browser sends one, an `Origin` equal to `PUBLIC_ORIGIN`. Other sites can't add that header without a preflight, which the server refuses.

## Limits

| What | Limit |
| --- | --- |
| Sign-up | 5 per hour per IP address |
| Sign-in | 10 per minute per IP; 5 wrong passwords per account in 15 minutes locks that account's sign-in for 15 minutes |
| Email links (verify, reset) | 3 per hour per account, links valid 1 hour (reset) or 24 hours (verify), single use |
| Office writes | 600 per minute per account; one document up to 400,000 characters (Table entities cap at 1 MiB); one office up to 5,000 documents and 20 million characters in all |
| Platform relay | listed accounts only, 200 asks per account per day |
| Request body | 1 MB |

The client address comes from App Service's `client-ip` header, which App Service overwrites (research: X-Forwarded-For handling isn't documented). Limits are counted in the server's memory, which is right for one instance. Scaling out needs a shared counter; the doc says so.

## Where the office lives

- Signed in on the public site, the office is saved to the account (`office` table, partition = account id, row = `collection|docId`, JSON split across properties when large).
- Not signed in, it stays in the browser's localStorage, as in 0.4. Signing in with a local office offers: move this office to my account, or open my account's office.
- On claude.ai nothing changes: the page's shared store.

## How the 0.4 relay fits

The server imports the relay's adapters. `/relay/v1/platforms` and `/relay/v1/ask` work exactly as before but are authorised by the session instead of a token, for account numbers in `RELAY_ACCOUNTS` only, with keys in App Service settings (or Key Vault references). The stand-alone relay still works for self-hosters. The server can also carry Claude (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`) for the same listed accounts. Models are never guessed.

## Security basics

- No keys in the browser, the store, the feed or logs (0.4 scrubbing stays; the server scrubs too).
- Strict security headers: Content-Security-Policy, HSTS on HTTPS, nosniff, Referrer-Policy, frame-ancestors 'self'.
- Account deletion needs the password and removes the office, sessions and tokens.
- Errors never say whether an email has an account, except at sign-up, which is rate limited.

## Work orders (whole team)

| Agent | Work |
| --- | --- |
| Ada | This plan; the server, accounts, sessions, WebIDs and the data layer |
| Theo | The game's side: sign-in from inside the game, saving the office to the account, the Network panel |
| Rosa | The front page, sign-up, sign-in, account and profile pages, and the words on them |
| Ines | Cited research: WebID and Solid profiles, App Service, Table Storage, email, password storage advice |
| Kai | Tests (Azurite and in-memory), an independent security review, page weight, and the Azure setup steps |

Nothing is created on Azure until Mr. Pena says yes.

## After the independent review (Kai)

An independent reviewer graded the build 4 of 5, then the findings were fixed and retested (33 server tests in memory and on Azurite, 14 game-side checks):

- One account could fill the server's memory with a huge office: offices now have a 20-million-character budget, counts read only row keys and sizes, and the public team list reads only agent rows, one load at a time.
- Forgot-password waited for the email only when the account existed, which leaked existence by timing: the email now goes out after the answer, and unknown logins cost the same reads.
- Key scrubbing ran on the whole JSON text and could eat the next field: it now walks each string.
- Import could pass the document cap by adding in pieces: it now counts old and new together.
- The relay was keyed by handle: now by account number (`RELAY_ACCOUNTS`).
- `EMAIL_PEPPER` is now required for a real store, and an unread Key Vault reference stops the server from starting.
- Smaller fixes: wrong-kind links aren't used up, password changes void reset links, bad escapes give 404, agent pages work in a browser, mails don't carry the display name, a site-wide mail budget, rate-limited saves retry once, a listed account always uses the server relay.

Left open (in docs/azure-setup.md): real Table Storage behaviour, App Service's client-ip header, per-account sign-in lockout can be triggered by anyone who knows a handle (a CAPTCHA would answer it), and clean-up of unused email links.
