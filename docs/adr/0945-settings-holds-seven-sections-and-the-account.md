---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Settings holds seven sections and the account, three of them with tabs

Builds on [ADR 0943](0943-a-page-people-work-in-and-an-error-they-can-read-are-the-kits.md) (a page's
sidebar is the kit's) and [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the endue look).

## Context and Problem Statement

Settings had thirteen sections besides the endue account. Several held one or two rows (Notifications,
Accessibility, Phone), and one thing was split over several places: Eris's voice, her brain and how often
she asks before acting (in General) were three sections; the keyboard and hand gestures two; the apps and
the market two. Advanced rows sat in Eris's voice and General, and the rows drawn from what the core
declares showed a key for a name and decision records in their text. The sidebar, its rows, the buttons
and the fields were the window's own CSS. How can a person find a setting at once, and the window look like
the rest of the desk?

## Decision Drivers

* Every stored setting keeps its key, value and default: nothing is lost or moved in the records
* A link, command or palette result that opened a section still opens the right place
* One thing in one place; what a person seldom changes is out of the way
* The kit's parts, not one-off CSS: the sidebar and places (`nav.css`), tabs, buttons and fields
* Every language of the desk says the new names

## Considered Options

* Keep the thirteen sections and only restyle them
* Seven sections and the account, with tabs where one section holds several views of one thing
* One long page with a heading per group and a jump list

## Decision Outcome

Chosen option: "seven sections and the account", because it removes the one-row sections and the splits
without hiding rows one level deeper than a tab, and a tab is the kit's way to show views of one thing.

| Section (id) | Holds |
| --- | --- |
| endue account (`account`) | as before; its language and inbox are endue.ai's, and say so |
| General (`general`) | the desk's language, its notifications (Do Not Disturb, the system's), the version |
| Eris (`voice`) | tabs Talk (listening, speaking, speaking first and briefings, words and phrases), Brain, Work (approvals, a folder's rules, progress, threads, islands), Privacy (what she sees, the screen, what she keeps, what she needs, voice check) |
| Appearance (`appearance`) | scheme, themes, wallpaper, app icons, the edges, contrast and motion |
| Input (`keyboard`) | tabs Keyboard and Hand gestures |
| Apps (`apps`) | tabs Installed (with the apps' own settings) and Market |
| Connections (`connections`) | connectors, local MCP servers, the phone |
| Advanced (`advanced`) | response time, how Eris is doing, the end-of-speech model, the core's other settings in words of their own, init.yaml |

The ids `voice` and `keyboard` stay, so their links stay. The ids of the old sections open their place:
`brain`, `hands` and `market` the tab, `notifications` General, `accessibility` Appearance, `phone`
Connections (`places.ts`). A row that left General (the approval level, the send pause, a folder's rules)
opens on Eris's Work tab when it is asked for in General. The search opens the tab whose words hold the
query, and a section or tab the query names comes first. The shell loads `@endue-ai/ui/nav.css` (it does
not load `base.css`); tabs are the shell kit's segmented control, buttons and fields the kit's.

### Consequences

* Good, because eight places replace fourteen, and nothing is in two of them.
* Good, because the sidebar, its selected row and its high-contrast and forced-colour looks are the kit's.
* Good, because the core's generated rows read as words in six languages, and no decision record shows.
* Bad, because a row on a tab that is not the first is one click further from the section.
* Bad, because Eris's three tabs mount together the first time one is shown, and the guides and QA lists that
  named the old sections had to change.

## More Information

`packages/runtime/src/settings-ui/places.ts` (sections, tabs, old ids, search), `sections.ts` (a
section's panes), `sidebar.ts`; `docs/design/pages.md`.
