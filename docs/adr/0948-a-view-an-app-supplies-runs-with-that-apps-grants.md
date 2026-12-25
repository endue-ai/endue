---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A view an app supplies runs with that app's grants

Amends [ADR 0032](0032-items-views-and-connectors.md) (views read under `data:read`, act under
`cmd:invoke`), [ADR 0103](0103-universal-views-are-the-one-view-language.md) (each section loads under
its source's grant) and [ADR 0937](0937-a-view-an-app-supplies-carries-the-apps-own-id.md) (a view an
app supplies carries its own id). Follows [ADR 0260](0260-an-app-is-asked-only-for-what-its-manifest-declares.md)
(an app is granted only what its manifest declares) and
[ADR 0432](0432-an-agent-runs-unasked-only-what-an-app-offers-agents.md) (a run made for a caller).

## Context and Problem Statement

Two apps draw views: `desk.views` (item views) and `desk.universal` (universal views and pages).
They draw the person's views and the views `view` and `pack` apps supply (ADR 0937), and every call
a view made, a source read, an action run, a link opened, went out under the drawing app's own
grants. Those are broad by design: `desk.views` holds `data:read`, `cmd:invoke` of any command and
`shell:open` of links; `desk.universal` holds `data:read`, `cmd:invoke`, `net:fetch` and `fs:read`,
the last two answered per source. A view app declared no permissions at all. What a supplied view
could read and run was what the drawing app could, not what the app that supplies it may.

## Decision Drivers

* A supplied view reads and runs at most what its app may, and the person sees and grants that as
  for any app (ADR 0260)
* Neither the drawing app nor anything in a view file names whom a call runs as: the core decides
* Leaving the view out of a call is not an easy mistake: a new call without it fails
* The person's own views keep working as they are
* The built-in view apps, the views market and the examples keep working

## Considered Options

* The drawing app names the view on each call, and the core looks up which app supplies it
* The drawing app names the supplying app on each call, and the core takes its word
* Each view app draws its own views in a frame of its own, under its own id
* Narrower grants for the drawing apps

## Decision Outcome

Chosen option: "The drawing app names the view on each call, and the core looks up which app
supplies it", because the core already knows where each view comes from (`view.get` answers it), so
neither the drawing app nor a file can pick the identity; the other options either trust the drawing
app's word, make every view app run code, or take features from the person's own views.

**What a call names.** `data.query`, `data.get`, `data.subscribe`, `cmd.invoke`, `fs.read`,
`fs.list`, `net.fetch` and `shell.open` gain an optional `view` (`ViewFor`, `specs/bridge/v0`):

* `{ id, app? }` for a view opened by its id, as `view.get` answered it. The core reads where the
  view comes from now. The person's file runs as the drawing app. An app's view is checked against
  that app as well (`Core::check` with the same scope and target), after the drawing app's own grant.
  A view that is gone, or whose supplier changed since it opened, is cancelled: open it again.
* `{ by }` for a view handed inline, as data, as a file or as a URL: whoever handed it. The person
  (`desk`, the palette, the CLI), the drawing app itself and an agent (whose own rules apply, ADR
  0432) run as the drawing app; any other app is checked as above.

For a call from `desk.views` or `desk.universal` the field is required (`invalid_params` without
it). Other callers leave it out, and a call made by someone else is unchanged. A subscription made
for an app's view ends when that app loses the grant, as its own would.

**The calls, all of them.** `desk.views`: each binding's `data.query` and `data.subscribe`;
`desk.views.read`'s queries and loads; an item's action (`cmd.invoke`, args filled from the item);
an item's link or a link in a markdown component (`shell.open`, through `desk.views.open-original`)
— each named for the view. A notice's action is named for whoever opened the view. Its own
affordances name the drawing app itself: `desk.palette.pick`, `desk.windows.focus`,
`desk.connectors.open`, the hand-off of a universal view to `desk.universal.open` (which looks the
view up by id again), `desk.views.reconnect`, `desk.views.request-access` and
`desk.views.open-original`. `desk.universal`: each source (items: `data.query` and `data.subscribe`;
command: `cmd.invoke`; file: `fs.read`; URL: `net.fetch`), and each select, action, key, move, send
and facet (`cmd.invoke`, args filled from an entry) — named for the view; the file a view is read
from, named for whoever handed it; a notice's action for its opener; `desk.universal.folder`'s
`fs.list` for whoever asked; the builder's loads for whoever opened it. An asset source is a file of
`desk.universal`'s own folder fetched by its frame, no bridge call, and stays so. A markdown link and
a `url` field are drawn as text and open nothing. `view.*`, `store.*`, `connector.*` and
`perm.request` are not made for a view.

**Nothing else reaches an address or a file.** What a view holds is drawn as text: the elements
build nodes with `textContent`, Markdown keeps raw HTML as text, draws an image as its alt text and
loads nothing, and gives a link no `href` (`packages/ui/src/elements/markdown.test.ts`). The app
frames' policy (`crates/desk-web/src/app-csp.txt`) loads images and media only from the desk's
scheme, `data:` and `blob:`, fonts, styles and fetches only from the scheme, and no frame or form
target (`crates/desk-web/src/app_scheme/tests.rs` compares each with its exact sources), so an image
or icon address, a style's `url()`, a font, a preload or an address built from an item's data
reaches no host. On the scheme a surface's host serves its own app's files, its libraries and its
imports alone. An asset's path is read only in the spec's shape, percent-decoded too, and only
from the drawing app's own folder: the SDK's loader refuses any other before it fetches
(`assetUrl`, `packages/app-sdk/src/universal-helpers.test.ts`, #2022).

`apps/views/ui/for-view.js` is `desk.views`' one path for these calls and takes no call without a
view. `scripts/view-engines.test.mjs` reads both drawing apps' sources and fails on a call of these
methods that names none, and on any call, there or in the SDK's loader of universal sources, that is
neither one of them nor on the list above; the SDK's test host refuses an unnamed call as the core
does.

**Asking.** A refusal of an app's view says which app may not, in the notice and in the refused
section, and offers no Allow, which would grant the drawing app instead. The drawing app names the
app by its id, since it may not list apps; the core's notice names it by its name. The person hears once per app (the core keeps a mark in the app's
store, removed with it) that its views were refused, with a button to Settings › Apps.

**Declarations.** The built-in view apps declare what their views read and run: Today and the
Hello view example `data:read` of their kinds, Item `data:read`, Chat digest `data:read` of messages
and `cmd:invoke` of `endue.chat.reply` and `endue.chat.show`. The views market's two views declare
`data:read` of their kinds in new versions. A built-in app holds what it declares; a market or
official app asks in its review (ADR 0260).

### Consequences

* Good, because a supplied view reads and runs at most what its app may, and the person grants it
  as any app's.
* Good, because the core alone decides whom a call runs as, from where the view comes from now.
* Good, because a new call without the view fails in tests and in the core.
* Bad, because a view app installed without permissions shows "may not" until a version that
  declares them; its notice comes once.
* Bad, because Chat digest now asks for more than a desk at 0.8.1 held, so it stays in the installer
  until a later `carryFrom` (ADR 0939).
* Neutral, because an inline view a built-in pack's alias passes still runs on the desk's word: only
  built-ins may pass one (ADR 0936).

### Confirmation

* `crates/desk-core/tests/view_for.rs`: an app's view is checked against the app on every method,
  the person's runs as the drawing app, a gone or changed view is cancelled, an inline view runs as
  whoever handed it, a drawing app's call without the view is refused, a subscription ends with the
  grant, one notice per app; `view_for_built_in.rs`: the built-in view apps hold what their views
  read and run.
* `packages/app-sdk/src/view-for.test.ts`, `apps/universal/tests/view-for.test.ts` and
  `apps/views/tests/view-for.test.ts`: the SDK and both drawing apps name the view on every call.
* `scripts/view-engines.test.mjs`, `scripts/release-apps-compat.test.mjs`.
* `packages/app-sdk/src/universal-helpers.test.ts` (an asset outside the app's folder, plain or
  percent-encoded, is refused and nothing is fetched) and `crates/desk-web/src/app_scheme/tests.rs`
  (each loading directive of the app frames' policy, exactly).

## More Information

Issues #2017 and #2022.
