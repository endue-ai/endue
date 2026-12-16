---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# A document's paper is Ink in every theme, and the site's missing roles are tokens

## Context and Problem Statement

endue.ai/design has roles the desk lacked as shared tokens (#1464, LK-03): a 16px corner (the
composer, a person's own message, large panels), a briefing title (32px, 700, the one sentence in which
an agent sums things up) and a "needs attention" status with its soft surface and text. The shell kept
its own attention colours in `apps/shell/app.json`, so an app page could not say "needs the person".
The site also says the paper a person's document sits on is Ink in every theme; the documents app drew
white paper from a literal of its own, and nothing told a theme how to change it. How should a page say
these things so that every theme answers?

## Decision Drivers

* A theme stays values only: what a page is made of comes from tokens and the kit (ADR 0056, 0265).
* The endue theme follows the site's values (ADR 0265) and the gate holds every pair (TH-07).
* A document must stay readable as a page when the desk turns dark.

## Considered Options

* Tokens and kit classes: `radiusXl`, `textBrief` with `.desk-brief`, the attention status as role
  colours, and a `paper` layer in a theme's variant with `.desk-paper` in the kit.
* Paper as role colours: the endue theme would carry Ink's paper in both schemes.
* Leave each app its own literals (the documents app's white, the shell's attention colours).

## Decision Outcome

Chosen option: "Tokens and kit classes", because every theme then answers each role without a page
knowing which theme is in force, and paper stays Ink unless a theme means otherwise.

- `radiusXl` is 16px; the shape presets set it at 0, 8, 16 and 24 px (none, subtle, soft, round).
- `textBrief` is 32px and follows `type.scale`; `.desk-brief` sets it at weight 700, line height 1.25
  and tracking -0.03em, as the site's `text-brief`.
- `statusAttention`, `statusAttentionSoft` and `statusAttentionText` are role colours with the site's
  `status-attention*` values, in the endue theme's two schemes and the runtime's light fallback; the
  shell's copies are gone. The gate checks them as it checks a status.
- Paper is its own token group (`paper`, `paperText`, `paperTextMuted`, `paperBorder`), not a role
  colour, so the endue theme sets none of it: the defaults are Ink's card, text, muted text and hairline
  in both schemes. A theme's `light.paper` and `dark.paper` (`surface`, `text`, `textMuted`, `border`,
  `specs/app/v0/theme.schema.json`) set it, and the gate holds paper text and muted text at 4.5:1.
- `.desk-paper`, in a new kit sheet `roles.css` served in `base.css` after the patterns, draws a page on
  paper and sets `text`, `text-muted` and `border` to the paper's inside it.

### Consequences

* Good, because a page says "needs the person", "the summing sentence" and "a document's page" with
  tokens, and every theme, built-in or from the market, answers them.
* Good, because a dark desk keeps documents on paper, as people expect of a page.
* Bad, because a page's native controls inside `.desk-paper` keep the theme's scheme (a scheme literal
  is refused by `ui-lint`), so a dark desk's scrollbars on paper are dark.
* Bad, because a theme that wants a paper of its own must set it per scheme; the theme studio's control
  comes with LK-10 (#1474).

## More Information

Issue #1467, epic #1464; `docs/design-system.md` (Color roles, Shared scale, Material, backdrop,
terminal and paper); `docs/reference/endue-design/tokens.json`. Moving apps to paper is LK-06 (#1470);
the briefing title on the daily page is LK-10 (#1474).
