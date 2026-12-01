---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# A surface's browser answers only its own app's page

## Context and Problem Statement

Each app surface is a browser of its own (ADR 0160, ADR 0201), and the shell named the caller of
a bridge call, and the app behind a page's post, from the URL of the frame that sent it. Nothing
compared that URL with the app the browser was made for, so a document other than the app's
own page in that browser (another app's library page served on the surface's host, a desk page,
a document a navigation brought) spoke for whatever its URL named. Some document kinds (SVG) ran
without the app's policy, an app's hidden files were served, a page's own word decided that an
OS drag had dropped, and a drag an app started could carry files it may not read out to the OS.
What does a surface's browser take from the page in it?

## Decision Drivers

* An app calls as itself, and only its own page in its own browser speaks for it
* What an app page shows as a document runs under the app's policy, whatever its kind
* The person's release ends a drag, not a page's message
* A drag lends nothing: the OS carries only what the app may read

## Considered Options

* Pin every browser's top document with a navigation check
* Answer calls and posts only from the surface's own app page, and refuse other apps' files
  as pages

## Decision Outcome

Chosen option: "answer calls and posts only from the surface's own app page, and refuse other
apps' files as pages", because the identity is what matters and the check sits where the call
and the post arrive, whichever way a document got there.

* A surface's and an app window's browser take a bridge call or a post only from their main frame
  when its URL is a page of the surface's own app (`WebHost::own_page`); any other is refused.
* On a surface host, a page (a browser's or a frame's) is never another app's file; libraries and
  imports serve as scripts and sheets.
* The app's policy goes on every document kind (HTML, SVG, XML), and every response is
  `nosniff`; an app's hidden files and folders are not served. The desk's own pages carry
  `frame-ancestors 'self'`.
* An app window's page that says the OS drag dropped while a mouse button is held is not heard.
* A desk drag handed to the OS keeps only the paths its app may read (`Core::may_read`).
* A release build drops more switches that weaken isolation (certificate and file checks, host
  rules, subprocess prefixes, V8 flags, Linux's sandbox layers) and serves only its own runtime
  (`DESK_SHELL_DIST`, `DESK_SHELL_URL` in development builds only).

### Consequences

* Good, because a document that is not its app's own page has no say in that app's browser
* Good, because a drag out of the desk carries only what its app could read itself
* Bad, because an app cannot show a library's HTML file as its page; it loads its own page and the
  library's scripts

## More Information

`apps/desk/shell/src/web_host.rs` (`own_page`), `web_host/client.rs`, `app_windows/client.rs`,
`app_windows/os_buttons.rs`, `app_scheme.rs`, `sandbox.rs`, `paths.rs`,
`compositor_window/input.rs`, `crates/desk-web/src/app_scheme.rs`, `assets.rs`,
`crates/desk-core/src/core_fs.rs`.
