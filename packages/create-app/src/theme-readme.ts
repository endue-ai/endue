// The README of a new theme: how to run, choose, check and share it, and what each palette role and
// layer of its app.json does (JSON has no comments, so the palette's are here).

import type { AppOptions } from "./template";

const FENCE = "```";

/** One row per group of roles: the tokens, then what they paint. */
const PALETTE: ReadonlyArray<readonly [readonly string[], string]> = [
  [
    ["background", "card", "muted", "popover", "hover"],
    "The page, a card or panel, a sunken track, a menu or dialog, the hovered or selected row",
  ],
  [["text", "textMuted"], "Body text and secondary text on those surfaces"],
  [
    ["primary", "primaryForeground", "primaryHover"],
    "The main action: the fill (one per group), the ink on it, its hover",
  ],
  [
    ["primaryText", "primarySubtle", "primarySoft", "primaryBorder"],
    "The brand on neutral surfaces: as text (links), a faint and a soft tint, a border",
  ],
  [
    ["star"],
    "The one colour: the star an agent at work shows, and nothing else (3:1 on the surfaces)",
  ],
  [
    ["productMark"],
    "endue's product colour: the hand-written word of a product's name (endue ID), and nothing else (3:1 on the surfaces)",
  ],
  ...["success", "warning", "danger", "info"].map(
    (s) =>
      [
        [s, `${s}Foreground`, `${s}Text`, `${s}Soft`, `${s}Border`],
        `${s[0]?.toUpperCase()}${s.slice(1)}: a fill, the ink on it, the colour as text, a tinted surface, its border`,
      ] as const,
  ),
  [
    ["statusAttention", "statusAttentionSoft", "statusAttentionText"],
    "Needs the person: a dot or border, its soft surface, its text (never a failure)",
  ],
  [
    ["border", "input", "ring"],
    "Dividers, the border of an input or an idle control, the focus ring",
  ],
  [["tooltip", "tooltipText", "scrim"], "A tooltip and its text, the shade behind a dialog"],
  [["shadowSm", "shadowMd", "shadowLg"], "Three elevations (CSS shadows, not colours)"],
  [
    Array.from({ length: 10 }, (_, i) => `chart${i + 1}`),
    "Categories for charts and lanes, used in order",
  ],
  [
    ["codeSurface", "codeComment", "codePunctuation", "codeKeyword", "codeString", "codeNumber"],
    "A code block's tint and its comments, punctuation, keywords, strings and numbers",
  ],
  [
    ["codeFunction", "codeTag", "codeProperty"],
    "Its functions, tags and properties (4.5:1 on the tint)",
  ],
];

const LAYERS: ReadonlyArray<readonly [string, string, string, string]> = [
  [
    "Type",
    "type",
    "the desk's font stacks, `scale` 1, `tracking` 0",
    "`sans` and `mono` stacks, `scale` 0.85–1.25, `tracking` −0.02–0.05 em, `fonts`: up to eight `.woff2` files here (`family`, `src`, `weight`, `style`)",
  ],
  [
    "Shape",
    "shape",
    "`radius` soft, `density` comfortable",
    "radius none, subtle, soft or round; density compact, comfortable or spacious",
  ],
  [
    "Motion",
    "motion",
    "`personality` smooth",
    "snappy, smooth or calm; reduced motion still stops everything",
  ],
  [
    "Material",
    "material",
    "`opacity` 1, `blur` 0, `noise` 0, `border` 1, `shadow` soft",
    "per scheme: opacity 0.6–1 (the backdrop shows through), blur 0–24 px, grain 0–0.15, border 0–2 px, shadow none, soft or strong",
  ],
  [
    "Backdrop",
    "backdrop",
    "none",
    "per scheme: a `color`, a `gradient` of two to four colours at an `angle`, or an `image` here (`.png`, `.jpg`, `.webp`) with `fit` cover or tile; a `glow` at the top",
  ],
  [
    "Terminal",
    "terminal",
    "the desk's",
    "per scheme: `ansi`, sixteen colours from black to bright white",
  ],
  [
    "Paper",
    "paper",
    "Ink's, in both schemes",
    "per scheme: the `surface`, `text`, `textMuted` and `border` of the page a person's document sits on; text at 4.5:1 on it",
  ],
];

const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
const code = (names: readonly string[]) => names.map((n) => `\`${n}\``).join(", ");

/** The README for a theme whose manifest gives it `license`. */
export function themeReadme({ id, name, description }: AppOptions, license: string): string {
  const folder = "/path/to/this/folder";
  return [
    `# ${name}`,
    "",
    description ?? "An endue theme.",
    "",
    `Id: \`${id}\`. Ids are lowercase and reverse-domain; use a domain you own before you publish.`,
    "",
    "An app of kind `theme`: no code, only the `theme` block in `app.json` and the font and image",
    "files it names. It starts with neutral surfaces and a teal brand, every other layer at its default.",
    "",
    "## Run it",
    "",
    "From the endue repository, run endue with this folder as a dev app, then choose the theme in the",
    "theme studio (the palette button at the top right, or Themes in the command palette) or with:",
    "",
    `${FENCE}bash`,
    `DESK_DEV_APPS=${folder} just dev`,
    `endue theme apply ${id}`,
    FENCE,
    "",
    "## The palette",
    "",
    "`light.colors` and `dark.colors` give each role a CSS colour. A role left out keeps the desk's.",
    "",
    row(["Tokens", "What they paint"]),
    row(["---", "---"]),
    ...PALETTE.map(([names, what]) => row([code(names), what])),
    "",
    "The shell's tokens (`secondary`, `statusActive`, `glow`, …) and Eris's (`eris`, `erisGlow`, …) take",
    "colours too: see `apps/shell/app.json`. Text needs 4.5:1 on its ground, borders and fills",
    "3:1. The desk gates every theme it applies and moves a foreground's lightness when a pair falls",
    "short; the test fails until no pair needs that. High contrast is derived from this palette.",
    "",
    "## The layers",
    "",
    row(["Layer", "Key", "Here", "Choices"]),
    row(["---", "---", "---", "---"]),
    ...LAYERS.map(([layer, key, here, choices]) => row([layer, `\`${key}\``, here, choices])),
    "",
    "Fonts and images live in this folder: 2 MiB each and 8 MiB together, no SVG. Name their licence in",
    "`license`, an SPDX expression such as `Apache-2.0 AND OFL-1.1`, and keep each font's licence file",
    "beside it.",
    "",
    "## Check it",
    "",
    `${FENCE}bash`,
    `endue app validate ${folder}`,
    `endue app test ${folder}`,
    FENCE,
    "",
    "`endue app validate` checks the manifest against specs/app v0 and the files against their",
    "limits. `endue app test` runs `tests/theme.test.ts` with vitest: it compiles both schemes and",
    "checks their contrast against the built-in endue palette supplied by the SDK test host.",
    "",
    "## Share it",
    "",
    `${FENCE}bash`,
    `endue theme export ${id}`,
    FENCE,
    "",
    `writes \`${id}.desk-theme\` to Downloads: one JSON file with \`app.json\` and the files it`,
    "names. `endue theme import <file>` installs it on another desk as a user theme.",
    "",
    `Licence: \`${license}\`. Change \`license\` in \`app.json\` to the one you give the theme.`,
    "",
    "Guide: `docs/apps/authoring.md` (Making a theme) in the endue repository.",
    "",
  ].join("\n");
}
