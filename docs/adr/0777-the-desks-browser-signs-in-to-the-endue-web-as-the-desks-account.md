---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

Amends ADR 0223 (signing in: the person no longer signs in to endue.ai in the Browser once) and
ADR 0216 (the desk puts a cookie of its own in the views' cookie jar, and may load the endue web's
sign-in page in place of the address the Browser asked for).

# The desk's Browser signs in to the endue web as the desk's account

## Context and Problem Statement

Since ADR 0774 the shell's links show endue.ai's pages in the desk's Browser. The Browser is a
browser of its own with its own cookies (ADR 0216), so those pages were signed out until the person
signed in there too, although the desk itself is signed in (ADR 0111). The person asked that the
Browser be signed in as the desk's account, with no press of theirs.

## Decision Drivers

* No second sign-in, and no press: the page simply opens signed in
* The desk's session never crosses the bridge: no token, cookie or code reaches an app, the
  Browser's included (ADR 0111)
* A link alone signs nobody in: whoever makes a link for their own account and gets someone to
  open it must not sign that browser in as themselves (a login CSRF)
* endue ID's sessions stay endue ID's: the desk does not copy or forge a web session
* A desk whose endue AI has no such sign-in yet works as before

## Considered Options

* A one-time code endue AI mints for the desk's session, planted by the desk in the Browser's
  cookie jar, taken by the endue web's sign-in page
* The same code in the sign-in page's address
* The desk's session cookie copied into the Browser's cookies
* endue ID's sign-in page in the Browser, signed in by its single sign-on with one press

## Decision Outcome

Chosen option: "a one-time code planted in the Browser's cookie jar", because it signs the page in
with no press, keeps every secret out of the bridge, and ties the code to the one browser the desk
planted it in.

* **The sign-in** (`desk-platform`, `Platform::web_link`): `POST /api/v1/auth/web-handoff` with
  the account's token, the desk's refresh cookie (`endue_rt`, the session the browser joins) and
  `{ "next": "<path>" }` answers `{ "url", "code", "cookie": { "name", "path" }, "expires_in" }`.
  The code works once and for a minute. The desk waits three seconds at most. `Debug` never
  prints the code.
* **When** (`core_web_sign_in.rs`): on `web.open` and `web.load` from `endue.browser` alone, while
  the desk is signed in, for a page of the endue web of the platform the desk signs in to
  (`https://platform.<x>` → `https://<x>`, else endue.ai), other than its own `/auth/` pages, when
  the view is not on that web already. So `showOnDesk`, the Browser's home page and an address
  typed in it are all covered, and nothing of the desk's changes.
* **How**: the core puts the code in the cookie jar every view shares (`WebViews::set_cookie`,
  `web_host/web_cookies.rs`) as the cookie endue AI names: host-only on the platform's host, at
  its path (which must be under `/api/v1/auth/`), HttpOnly, SameSite=Strict, Secure over https,
  for its minute at most five. Once CEF says it is there, the view loads the answer's `url`, the
  endue web's `/auth/handoff`, which redeems the cookie and opens `next`. An answer that fails, a
  name, code or path that is not plain, a `url` that is not that page, or a jar that does not take
  the cookie loads the page as asked.
* The browser joins the desk's endue ID session: signing out of the web in the Browser leaves the
  desk signed in; the desk's sign-out ends the session, and the Browser is signed out at its next
  refresh.

### Consequences

* Good, because the desk's Browser opens endue.ai signed in as the desk's account, with no press
* Good, because no secret crosses the bridge, and a code works once, for a minute, in the one
  browser it was planted in
* Good, because a desk whose endue AI cannot mint a sign-in yet loses only one round trip
* Bad, because the page takes one hop more when the Browser comes to the web from elsewhere
* Bad, because the desk's refresh cookie goes to one more endpoint of the platform it came from
* Neutral: it leans on endue ID keeping a refreshed token's predecessor valid (no refresh token
  revocation); a realm that revokes them needs this looked at again

## More Information

The web's `/auth/handoff` page and the endpoints that mint and redeem the code are endue AI's,
outside this repository. `crates/desk-platform/tests/account.rs`,
`crates/desk-core/tests/web_sign_in.rs`, `crates/desk-core/src/core_web_sign_in.rs`,
`desktop/desk/shell/src/web_host/web_cookies.rs`.

## Pros and Cons of the Options

### The code in the sign-in page's address

* Good, because the desk needs no cookie of its own in the Browser
* Bad, because a link alone signs a browser in: anyone could sign someone else's browser in as
  themselves (a login CSRF)

### The desk's session cookie copied into the Browser

* Good, because no new endpoint is needed
* Bad, because the desk's refresh cookie rotates on every refresh (ADR 0111): the two would sign
  each other out, and the desk's secret would sit in a web view's cookie jar

### endue ID's sign-in page in the Browser

* Good, because it is endue ID's own flow
* Bad, because the Browser has no endue ID session of its own: it is a sign-in with a press, not
  none
