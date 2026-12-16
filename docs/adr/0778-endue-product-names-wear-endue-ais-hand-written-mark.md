---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

Extends ADR 0265 (the endue look follows endue.ai/design).

# endue's product names wear endue.ai's hand-written mark

## Context and Problem Statement

endue.ai names its products as "endue" and a hand-written word: AI, Space, Live, OS and ID in its
header's product menu and its product switcher, in one lavender (`#b6a3f5` on the dark, `#8f7ae8` on
the light, a step deeper since the lavender stands only 2.2:1 on white), tilted 4 degrees. The words
are Caveat Bold's outlines drawn as SVG, so no font loads. The desk wrote the same names in plain
text, and its first run drew "ID" as a purple badge of its own. The design system kept colour for the
star alone (ADR 0265). How does the desk name endue's products the way endue.ai does?

## Decision Drivers

* The same shapes and colour as endue.ai, in the shell and on every app page
* The name still reads, finds and copies as "endue ID"; a screen reader hears the words
* Nothing to load: no font file, no sheet an app page must link, nothing the app CSP refuses
* Every theme keeps the mark readable: 3:1 on its grounds, mono on a fill

## Considered Options

* The five words' outlines as path data in `@endue-ai/ui`, drawn inline, in a new role colour
* The Caveat font itself, served under `/_desk/` and set on a span
* The star's colour for the word, with the text in a hand-written font where one is installed

## Decision Outcome

Chosen option: "the outlines as path data, in a new role colour", because it draws what endue.ai
draws, everywhere the desk's DOM is, with no file to serve and no font to wait for.

* **The marks.** `packages/ui/src/products.ts` holds the five words as Caveat Bold's outlines, laid
  glyph after glyph without kerning, in endue.ai's viewBoxes, and `splitProducts` finds the names in
  a text. Caveat is under the SIL Open Font License 1.1 (`products-OFL.txt`).
* **The drawing.** `productName(product)` is "endue", the mark at 1.45 times the text's em (endue.ai's
  ratio) on the text's baseline, and the word out of sight for reading and copying. The mark carries
  its own size, place and colour, so it needs no sheet in the shell, a page or a shadow root.
  `productText(text)` draws every name in a text in one span, so flex rows keep their spaces.
* **The colour.** A role colour, `productMark` (`--desk-product-mark`): `#b6a3f5` in Stone,
  `#8f7ae8` in Ink, as endue.ai's sheets give it. The theme gate holds it 3:1 on the background, card
  and popover; every bundled theme sets it, and a palette from a brand keeps endue's lavender with its
  lightness moved as far as the gate asks. On a primary or danger fill the mark takes the fill's ink
  (`--desk-product-ink`).
* **Where.** The desk's own words that name a product: the account popover and its sign-in, the
  brain's choice, Settings' account, Eris's helpers, an endue agent's window, the agents app and the
  first run's sign-in. What a person or agent wrote stays as written, and so do window titles,
  notifications, labels for assistive technology and speech.

### Consequences

* Good, because the desk and endue.ai name their products alike, and a new product is one more path
* Good, because the name reads and copies as words, and an app page needs no new link
* Bad, because a second colour joins the star's, and the screen check now allows it on the names
* Bad, because the mark is about 17 KB of path data in the shell and `/_desk/ui.js`
* Bad, because the published tokens of endue.ai/design do not carry the light step yet, so the theme
  test lists it apart

## More Information

`docs/design-system.md` (Principles, Color roles, Product names). The source is endue.ai's product
menu as the site serves it, and its `--product-mark`; the light value is kept apart in
`apps/theme/tests/design-source.test.ts` until the published tokens carry it.
