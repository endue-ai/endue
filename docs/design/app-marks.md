# App marks

An app's mark is its icon on a tile in the colour of the work the app is for. The desk draws it wherever it
names an app, so a person finds the app by its colour and shape before they read its name, and the same app
looks the same in every place. ADR 0944 says why the tiles have a colour. [The design system](../design-system.md)
holds the icons, the tokens and the principles.

| Where | Size |
| --- | --- |
| The launcher | `is-lg` |
| Settings › Apps, its Market tab too, a notification, a permission question | `is-md` |
| An app's own page in Settings | `is-lg` |
| A window's title, the shortcut bar, the person's grants by app | `is-sm` |
| A tab, a row of the talk line's list, a row of a menu | `is-xs` |

The canvas map keeps the icon alone: the compositor strokes it in the text's colour, where a tile would
cover the picture of the window.

## What an app names

`app.json` names an icon of the desk's set, and nothing else. The colour comes with the icon, by the kind of
work it stands for (`packages/ui/src/icon-hues.ts`), so the two never say different things:

```json
{ "icon": "table" }
```

| Hue | The work it is for | Icons | Apps of the desk |
| --- | --- | --- | --- |
| `slate` | Code and the system | `terminal`, `branch`, `merge`, `commit`, `box`, `layers`, `braces`, `database`, `cpu`, `bolt`, `eye`, `target`, `list`, `panel`, `keyboard`, `settings`, `wrench`, `puzzle`, `plug`, `shield`, `key`, `lock` | Terminal, Git, Docker, Database, System, Usage |
| `blue` | People and messages | `mail`, `chat`, `inbox`, `channel`, `send`, `bell` | Mail, Chat, Chat digest, Social Studio |
| `teal` | Devices, the network and the web | `globe`, `compass`, `network`, `wifi`, `cloud`, `monitor`, `phone`, `device`, `cast`, `arrange-tile` | Browser, Network, Traffic, Computer, Screen Sharing |
| `green` | Time and plans | `calendar`, `clock`, `sun`, `sunrise`, `grid`, `tasks`, `flag` | Calendar, Routines, Today, Projects |
| `amber` | Files and documents | `note`, `file`, `table`, `slides`, `folder`, `archive` | Notes, Docs, Sheets, Slides, Explorer, Archives |
| `coral` | Pictures, sound and video | `image`, `pencil`, `palette`, `play`, `rotate-ccw`, `music`, `radio`, `mic`, `volume` | Images, Image Studio, Player, Replays |
| `pink` | Reading and learning | `book`, `link`, `bulb`, `memory`, `moon`, `star` | Reader, Knowledge, Memory, Solar system |
| `indigo` | Agents and data | `brain`, `user`, `skill`, `sparkle`, `server`, `bars`, `map` | Agents, Local agents, Local models, Data |

- Choose the icon by what a person comes to the app to do. If its colour then tells another kind of work, it
  is not the icon for that app. An icon that says no kind of work, such as an arrow or a check, stands on a
  plain tile.
- Apps of one kind share a hue and the icon tells them apart, so no two apps of the desk name the same one
  (`packages/runtime/src/shell/app-icons.test.ts`).
- An app that names no icon of the set shows its letters on a plain tile: one for a name of one word, two for
  more. That is a whole mark, not an error.
- An icon added to the set gets its hue there too, when it stands for a kind of work.
- Eris's gold is hers. Her mark is her icon in gold on a plain tile, and no app can ask for it.

## Drawing one

On an app page, and in the shell, `@endue-ai/ui` draws it from what is known of the app:

```js
import { appFace, appMark } from "@endue-ai/ui";

row.prepend(appMark(appFace({ id: app.id, name, icon: app.manifest?.icon }), "md"));
```

The markup it makes:

```html
<span class="desk-app-mark is-md" data-hue="amber" aria-hidden="true">
  <svg viewBox="0 0 24 24" data-icon="table"><!-- the icon's path --></svg>
</span>
<span class="desk-app-mark is-lg" aria-hidden="true">PL</span>
```

- A mark says nothing to assistive technology. The app's name always stands beside it in words, or is the
  `aria-label` of the button around it.
- The five sizes are 16, 24, 32, 48 and 64 pixels (`is-xs`, `is-sm`, `is-md`, `is-lg`, `is-xl`). A smaller tile's
  icon has a heavier line, and the smallest has room for one letter. So has the 24-pixel one for letters that
  are as wide as they are high, as Korean's are. No letter from there up is smaller than the smallest text.
- A mark is never a button, and its colour never says that something is on, chosen, unread or wrong. That is
  what words and a badge are for.

## A badge

One badge at most stands at a mark's corner, and the words beside the mark say the same thing:

```html
<span class="desk-app-mark is-md" data-hue="blue" aria-hidden="true">
  <svg viewBox="0 0 24 24" data-icon="mail"><!-- the icon's path --></svg>
  <span class="desk-app-badge">3</span>
</span>
```

| Badge | Says |
| --- | --- |
| `.desk-app-badge` | How many, in the ink of the text |
| `.desk-app-badge.is-danger` | Something of this app's failed: `!` |
| `.desk-app-badge.is-attention` | It waits for the person: `?` |

`appMark(face, size, { text: "3" })` and `appMark(face, size, { text: "!", tone: "danger" })` draw them.

## When the colours go

Settings › Appearance has "Colour behind each icon" under App icons (`desk.theme.app-colors`). Off, every
tile is plain and the icon is in the text's colour. High contrast does the same whatever the setting says, and
forced colours leave the system's own, with an edge around the tile. The runtime does it in the theme's tokens
(`--desk-app-*`), so a page that draws marks needs no rule of its own. The hues are the same in light and dark,
white on each reaches 4.5:1, and each stands 3:1 from the desk's grounds. A theme app has no layer for them: an
app keeps its face in every theme.
