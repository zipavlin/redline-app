# Authentication Contract (v5)

## Overview

Two transport modes share one JWT (HS256, signed with `app.key` - `base64:`
prefix decoded):

- **Cookie (same-origin, default for the dashboard)** - the JWT is delivered
  exclusively as an HttpOnly `redline_token` cookie, never in JSON bodies.
  JS cannot read it. State changes additionally require **double-submit
  CSRF**.
- **Bearer (cross-origin widget)** - `Authorization: Bearer
  <jwt>`; skips CSRF. The frontend's `BearerTransport` never sends cookies
  and injects the token from `sessionStorage` key `redline_cloud_token`
  (`identity.getToken()`).

The middleware reads the Bearer header **first**, then falls back to the
cookie; the query string is intentionally **not** accepted (leaks into
logs/Referer).

Every request the frontend sends additionally carries
`X-Requested-With: XMLHttpRequest`. It is not CORS-safelisted, so a
cross-origin/cloud host must allow `x-requested-with` in
`Access-Control-Allow-Headers` (a preflight already happens because of
`Authorization`/`Content-Type`; this is an allowlist entry only).

## JWT

Issued by `AuthController::issueToken()`:

| Claim | Meaning |
|---|---|
| `sub` | user UUID |
| `ver` | `token_version` - bumped on logout / password change; every older JWT is rejected |
| `role` | `guest\|reporter\|developer\|admin` |
| `name`, `email` | user snapshot |
| `remember` | bool - remembered login (30-day TTL) |
| `iat`, `exp` | issued/expiry (unix seconds) |

- TTL: 3600 s (`REDLINE_AUTH_TOKEN`) or 2592000 s / 30 days with
  remember (`REDLINE_AUTH_REMEMBER_TOKEN`).
- Verification: signature (HS256), expiry, `sub` → existing user, `ver` ===
  user's current `token_version`. Any failure → 403 with `"error": "unauthenticated"` (v3; see `errors.md` - no more HTTP 401 on the browser API surface)
- The verified payload is attached to the request as
  `redline_token_payload` so `GET /auth/refresh` re-issues from the
  **verified** `remember` flag, never from client-controlled input.

## Cookies

Issued together by every token-bearing auth response (register, login, verify,
refresh), with identical `Path`, `Domain`, `Secure`, `SameSite`:

| Cookie | HttpOnly | Purpose |
|---|---|---|
| `redline_token` | yes | The JWT. Exempt from Laravel cookie encryption; never readable by JS |
| `redline_csrf` | no | 32-char random double-submit token; JS reads it to echo as the CSRF header |

Attributes: `Path=/`, `SameSite=lax`, `Secure=true` (defaults;
`REDLINE_COOKIE_SECURE=false` for plain-HTTP dev; `REDLINE_COOKIE_DOMAIN`
optional). The CSRF cookie TTL matches the JWT's remaining life.

Logout (`DELETE /auth`) bumps `token_version` (revokes all outstanding JWTs)
and expires **both** cookies with their exact issue attributes.

## Double-submit CSRF

Enforced by `RedlineCsrf` middleware **after** auth, only when:

1. the request was authenticated via the **cookie** (`redline_auth_source ===
   'cookie'`), AND
2. the method is `POST`, `PATCH`, `DELETE`, or `PUT`.

Then: the `redline_csrf` cookie value must equal the `X-Redline-CSRF` header
(constant-time `hash_equals`) - else **419**
`{ "message": "CSRF token mismatch." }`. Additionally, an `Origin` header, when
present, must match the request's scheme+host or `redline.auth.allowed_origins`
(`REDLINE_ALLOWED_ORIGINS`) - else **403** `{ "message": "Forbidden origin." }`.

Exempt: Bearer-authenticated requests and safe methods (GET/HEAD/OPTIONS).
Both cookie names come from the bootstrap payload
(`csrf.cookie` / `csrf.header`, defaults `redline_csrf` / `X-Redline-CSRF`);
the frontend's `CookieTransport` applies the names from the bootstrap once
loaded and sends `credentials: 'same-origin'`.

## Flows

### Me

`GET /auth/me` is the frontend's session probe, and it never emits
HTTP 401 (see `errors.md`):

- no credentials presented (no `redline_token` cookie **and** no
  `Authorization: Bearer` header) - `200` `{ "user": null }`. This is the
  frontend's signed-out signal, chosen so no auth check can trigger a browser
  Basic-Auth dialog.
- credentials presented but invalid or expired - `403` with
  `"error": "unauthenticated"` (see `errors.md`).
- authenticated - `200` with the existing shape (the bare user object under
  `user`, unchanged).

### Register → token (OpenAuthProvider, default)
`POST /auth/register` with `name`, `email`, `password`, optional `role`
(admin requested publicly is demoted to reporter unless
`REDLINE_AUTH_ALLOW_SELF_ADMIN=true` and no admin exists). Provider
validation failures → 422 field-keyed. Success → 200 `{ user }` + cookies.
Providers needing approval/verification instead return **202 pending** with no
cookies.

### Login
`POST /auth/login` with `email`, `password`, optional `remember`/
`remember_me`. Uniform 403 with the errors envelope for unknown email / wrong password (no
enumeration; timing-equalized; the HTTP status is now 403 per `errors.md`). Pending accounts → 202. Success → 200
`{ user }` + cookies (remember → 30-day token).

### Verify (email verification - DomainAuthProvider)
A signed `GET /auth/verify?email=…&expires=…&signature=…` link is emailed
(24h validity). Opening it activates the account and returns the user + token
cookies directly. Not called by the frontend; only reachable via the link.
Providers without verification return 404 (base provider default).

### Forgot / reset password
`POST /auth/forgot-password` (email) always returns 200 `{ ok: true }` -
no account enumeration; the signed reset link (1h) is emailed only when the
account exists. The dashboard's `/reset-password?<signed-query>` page re-POSTs
the query verbatim to `POST /auth/reset-password?<signed-query>` with the new
`password` - the `email` in the signature comes from the query string, not the
body. Success bumps `token_version`, revoking all outstanding JWTs (a real
sign-out-everywhere).

### Refresh
`GET /auth/refresh` re-issues the token from the verified payload's
`remember` flag - used by the session bootstrap when "remember me" was chosen.
Cloud mode may return a `token` in the JSON body (`{ token?, user }`), which
the frontend stores in `sessionStorage.redline_cloud_token`; **the current
local backend never returns a `token` in JSON** (cookie-only). The frontend
type models this as optional.

### Logout
`DELETE /auth` (CSRF required in cookie mode) → 200 `{ "message": "Logged out." }`,
token_version bumped, both cookies expired.

## Guest role

A guest is an ordinary **authenticated** account with the least rights: it
registers, logs in and refreshes like any other role, and `RedlineApiAuth`
admits it only on a valid token - there is no login-less path. Every guest
decision comes from the abilities map's guest row, restated in the access
rules below:

- **CREATE** - reports, like any authenticated user.
- **LIST / VIEW** - only the reports the guest authored.
- **EDIT / DELETE, pin move, media attach** - only on the guest's own reports.
- **Comments and media reads** - only on the guest's own reports: both ride the
  report view gate - comments with no separate comment scope, screenshot/video
  rows and their binaries the same way - so a guest reads and writes only
  where it can view the report.
- **UPDATE** - denied: status change, member assignment, priority and due date
  are refused (403, see `errors.md`).

## Access rules (policy gates)

| Operation | Who |
|---|---|
| `LIST` / `VIEW` | any authenticated user - a guest only their own reports; an out-of-scope view is 403 `{ "message": "Forbidden." }` |
| `CREATE` | any authenticated user |
| `EDIT` (body updates) | **author only** - developers/admins cannot rewrite others' bodies |
| `DELETE` | owner **or** admin |
| `UPDATE` (status change, priority, due date, pin move, member assignment, media attach) | developer+ (admin counts) **or** owner, own reports only; a guest is denied status, member, priority and due-date changes |
| user management (`/user*`) | **admin only** (403 `"Admin access required."`) - **except `GET /user` (LIST)**, open to any authenticated user |

Every `UPDATE` action - status change, priority, due date, pin move, member
assignment, media attach - passes that one operation gate: developer+ (admin
counts) **or** the report's owner. A guest owns only its own reports and stays
outside the status, member, priority and due-date cells: pin move and media
attach remain available on its own reports, while the other four are refused.
Status change adds a second layer on top of the gate: the target must also be
in the per-role status target set - developer+ may set `noticed`, `progress`,
`resolved`; a reporter/owner may set `progress`, `done` - and the lifecycle
must allow the move, so a refusal lists the allowed targets (see `api.md`).
Priority, due date and pin move have no transition graph. Member removal
additionally lets a user without the `UPDATE` gate remove exactly themselves
(approved, non-guest only), never anyone else. Media attach also requires the
`screenshots` or `videos` feature to be enabled.

`GET /user` (LIST) is deliberately open to any authenticated user so the widget
member picker can assign reporters/developers; the base row is only
`id`/`status`/`created_at` and PII such as `email` is returned only when
explicitly requested via `include[]`, so relaxing LIST leaks nothing by default.
All other user endpoints (VIEW `/user/{user}`, `/user/aggregate`,
store/update/destroy/approve/reset-password) stay admin-only.

Pending users are blocked from everything; a guest is an ordinary
authenticated non-developer identity, limited to its own reports as the table
above states. Status transitions additionally follow the lifecycle chain (see
`api.md`).

## Not yet implemented

- **Query-string bearer tokens**: the screenshot/video `url` accessors may
  append `?token=<bearer>` to binary URLs, but `RedlineApiAuth` deliberately
  ignores query-string tokens - such URLs are auth-denied (403 +
  `error: "unauthenticated"` per `errors.md`) unless the request carries
  the cookie or a Bearer header. Documented as a known ambiguity, not a
  feature.
