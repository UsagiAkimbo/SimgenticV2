# Simgentic 0.5 account API

Same origin as the pages. JSON in and out. Every request that changes something (POST, PUT, PATCH, DELETE) must send the header `X-Simgentic: 1`. The session is an HttpOnly cookie the browser handles; pages never touch it. Errors come back as `{ "error": "Plain sentence for the person.", "code": "short_code", "field": "handle" }` (field optional) with a 4xx or 5xx status. A 429 also has a `Retry-After` header (seconds).

## Accounts

| Method and path | Body | Answer |
| --- | --- | --- |
| GET /api/handle?h=name | | `{ "handle": "name", "available": true }` or `{ "available": false, "error": "…", "code": "taken" or "invalid" or "reserved" }` |
| POST /api/signup | `{ handle, email, password, displayName }` | 201 `{ "account": Account }`, signed in |
| POST /api/signin | `{ login, password }` (login = handle or email) | 200 `{ "account": Account }`, signed in |
| POST /api/signout | | 200 `{ "ok": true }` |
| GET /api/me | | 200 `{ "account": Account }` or 401 `{ code: "signed_out" }` |
| PATCH /api/me | any of `{ displayName, bio, showTeam }` | 200 `{ "account": Account }` |
| POST /api/me/password | `{ current, next }` | 200 `{ "ok": true }` (other sessions end) |
| POST /api/me/delete | `{ password }` | 200 `{ "ok": true }`, signed out |
| POST /api/email/verify/send | | 200 `{ "ok": true }` |
| POST /api/email/verify | `{ token }` | 200 `{ "ok": true }` |
| POST /api/password/forgot | `{ email }` | 200 `{ "ok": true }` always (doesn't reveal whether the email has an account) |
| POST /api/password/reset | `{ token, password }` | 200 `{ "ok": true }` |

Links in emails: `/verify#t=<token>` and `/reset#t=<token>`. The token is in the fragment so it never reaches server logs; the page reads it, posts it, then clears the address bar with `history.replaceState`.

Account:

```
{ "id": "a_…", "handle": "pena", "displayName": "Mr. Pena", "email": "…", "emailVerified": false,
  "bio": "", "showTeam": false, "webId": "https://site/id/pena#me", "createdAt": "ISO", "relay": false }
```

`relay` is true when this account may use the server's platform keys.

Field rules (also checked by the server): handle 3–24 of a-z 0-9 and single hyphens, not starting or ending with a hyphen; displayName 1–60 characters; bio up to 280; password 15–256.

Error codes a page should handle: `invalid` (with field), `taken` (handle), `email_taken`, `weak_password` (with field password), `wrong_login` (sign-in: "That handle or email and password don't match."), `locked` (too many wrong passwords; Retry-After), `rate_limited`, `signed_out`, `wrong_password`, `bad_token` (expired or used link), `email_off` (no email sender set up yet: links go to the server log).

## Office (the game uses these)

| Method and path | Body | Answer |
| --- | --- | --- |
| GET /api/office | | `{ "state": { "<collection>": { "<id>": doc } } }` |
| PUT /api/office/:collection/:id | doc | `{ "ok": true }` |
| DELETE /api/office/:collection/:id | | `{ "ok": true }` |
| POST /api/office/import | `{ "state": {…}, "replace": true }` | `{ "ok": true, "count": n }` |

## Public

| Path | What |
| --- | --- |
| GET /id/:handle | WebID profile: `text/turtle` by default, `application/ld+json` when asked, the HTML profile page for browsers |
| GET /id/:handle/agents/:agentId | An agent's WebID document (only when the person shows their team) |
| GET /api/profile/:handle | `{ "profile": { handle, displayName, bio, webId, createdAt, team: [ { id, name, role, webId } ] or null } }` for the HTML profile page |
| GET /healthz | `{ "ok": true }` |

## Pages

`/` front page, `/play` the game, `/signup`, `/signin`, `/account`, `/forgot`, `/reset`, `/verify`, `/id/:handle` (profile page for browsers).
