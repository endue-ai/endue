/**
 * The desk's icon set (endue.ai/design): line icons on a 24 grid, stroked 2 wide with round caps and
 * joins, in the colour of the text around them. One set for the shell and for every app page. The
 * shell draws them itself (`packages/runtime/src/shell/icons.ts`), a page with `<desk-icon>`, and the
 * compositor strokes the same path data. An app names the one that stands for it in its manifest
 * (`icon`). A missing icon is added here, to the same grid and stroke, never drawn in a page.
 */

/** Each icon's SVG path data, by name: lowercase words joined by hyphens. */
export const ICONS = {
  plus: "M12 5v14M5 12h14",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14zM20 20l-4-4",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  tasks: "M10 6h10M10 12h10M10 18h10M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18h4",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  box: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  brain: "M9 3h6v4h4v6h-4v4H9v-4H5V7h4zM12 7v6M9 10h6",
  drawer: "M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z",
  inbox: "M4 4h16v16H4zM4 13h5l2 3h2l2-3h5M12 6v6M9 9l3 3 3-3",
  floating: "M3 3h14v4M3 3v14h4M9 9h12v12H9z",
  pin: "M12 17v5M8 3h8l-1 6 3 4H6l3-4z",
  close: "M6 6l12 12M18 6L6 18",
  raise: "M12 19V5M6 11l6-6 6 6",
  lower: "M12 5v14M6 13l6 6 6-6",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  note: "M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  sunrise: "M12 3v4M5 10l1.5 1.5M19 10l-1.5 1.5M3 17h18M7 17a5 5 0 0 1 10 0M8 21h8",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  review: "M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  palette:
    "M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3.5 3H15a2 2 0 0 0-1 3.7A2 2 0 0 1 12 21zM7.5 11h.01M10 7h.01M15 7h.01",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  file: "M6 3h8l5 5v13H6zM14 3v5h5",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 7.5 4 7 3 10l2 1v2l-2 1 1 3 2-.5L7.5 18 7 20l3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  map: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  minus: "M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  "pop-out": "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  check: "M5 12.5l4.5 4.5L19 7",
  panel: "M4 5h16v14H4zM9 5v14M13 10h4M13 14h4",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-up": "M6 15l6-6 6 6",
  // An endue agent's Studio board (ADR 0232): the ways in, what it reaches, its traits and tools.
  chat: "M3 20.5h11.9A9 9 0 1 0 4.9 17.5z",
  channel: "M4 5h10v7H8l-3 3v-3H4zM10 15v2h6l3 3v-3h1v-7h-3",
  radio:
    "M4.93 4.93a10 10 0 0 1 14.14 0M7.76 7.76a6 6 0 0 1 8.48 0M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM7.76 16.24a6 6 0 0 1 0-8.48M4.93 19.07a10 10 0 0 1 0-14.14",
  key: "M16 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12.8 11.2L4 20M7.5 16.5l2.5 2.5M5.5 18.5l2 2",
  device: "M3 5h13v10H3zM7 19h5M9.5 15v4M17 10h4v10h-4z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  bulb: "M12 2a7 7 0 0 1 7 7c0 2.4-1.2 4.5-3 5.7V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.3C6.2 13.5 5 11.4 5 9a7 7 0 0 1 7-7zM9 21h6",
  folder: "M4 5h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  skill:
    "M19 17V5a2 2 0 0 0-2-2H4M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3",
  bars: "M6 20v-7M12 20V7M18 20V10",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z",
  wrench:
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z",
  image:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 16l-5-5-9 9",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z",
  // The built-in apps' own (`app-icons.ts`, ADR 0273): their title bars and the canvas map.
  terminal: "M4 17l6-5-6-5M12 19h8",
  branch:
    "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  database:
    "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  table: "M3 4h18v16H3zM3 10h18M3 15h18M9 4v16",
  slides: "M2 4h20M4 4v11h16V4M12 15v4M8 21l4-2 4 2",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  play: "M6 4l14 8-14 8z",
  book: "M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  layers: "M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5",
  braces:
    "M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1",
  network: "M9 3h6v5H9zM12 8v4M5 12h14M5 12v4M19 12v4M3 16h4v5H3zM17 16h4v5h-4z",
  cast: "M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4M2 20h.01",
  // The rail's tiles (ADR 0710): the sound, muted, Wi-Fi and the tracks either side.
  volume: "M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14",
  "volume-off": "M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6",
  wifi: "M5 12.55a11 11 0 0 1 14 0M8.5 16.05a6 6 0 0 1 7 0M2 8.82a15 15 0 0 1 20 0M12 20h.01",
  "wifi-off":
    "M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 12.86a10 10 0 0 1 5.17-2.69M19 12.86a10 10 0 0 0-2-1.48M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5a15 15 0 0 1 11.34 3.76M12 20h.01",
  "skip-back": "M19 20 9 12l10-8zM5 19V5",
  "skip-forward": "M5 4l10 8-10 8zM19 5v14",
  // The file and document apps' tools (LK-06): paging, playing, turning and making.
  "chevron-left": "M15 6l-6 6 6 6",
  "chevron-right": "M9 6l6 6-6 6",
  pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  "rotate-ccw": "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  "rotate-cw": "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5",
  flip: "M3 7l5 5-5 5zM21 7l-5 5 5 5zM12 2v2M12 8v2M12 14v2M12 20v2",
  refresh:
    "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5",
  "folder-plus":
    "M4 5h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 10.5v5M9.5 13h5",
  "file-plus": "M6 3h8l5 5v13H6zM14 3v5h5M12.5 11.5v6M9.5 14.5h6",
  "eye-off":
    "M10.7 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13 13 0 0 1-1.7 2.7M6.6 6.6A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20",
  music: "M9 18V5l12-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  // The system apps' (LK-09): a warning, a server, a chip, sending, stopping, editing,
  // throwing away, attaching, downloading and unloading.
  alert:
    "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  server: "M4 3h16v8H4zM4 13h16v8H4zM8 7h.01M8 17h.01",
  cpu: "M6 6h12v12H6zM9.5 9.5h5v5h-5zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4",
  "arrow-up": "M12 19V5M5 12l7-7 7 7",
  stop: "M6 6h12v12H6z",
  pencil: "M17 3l4 4L8 20H4v-4zM14 6l4 4",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  paperclip:
    "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  eject: "M12 4l8 11H4zM4 20h16",
  // The developer tools' (LK-07): sending, lifting, locking, narrowing, wrapping, guarding,
  // sweeping, tagging, git's commits, merges and remotes, and a container's memory.
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  "arrow-left": "M19 12H5M12 19l-7-7 7-7",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  unlock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.9-1",
  filter: "M3 4h18l-7 8.5V19l-4 2v-8.5z",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01",
  wrap: "M3 6h18M3 12h15a3 3 0 0 1 0 6h-4M16 16l-2 2 2 2M3 18h7",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  broom: "M14 3l-4 9M6 12h8l2 9H4zM8 16v5M12 16v5",
  tag: "M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  memory: "M3 7h18v10H3zM7 7v10M11 7v10M15 7v10M3 20h18",
  commit: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 12h6M15 12h6",
  merge:
    "M6 21V9M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9c0 6 6 6 12 9",
  cloud: "M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.4 4.3 4.3 0 0 0 7 18z",
  // The communication and schedule apps' (LK-08): going forward and flagging a message.
  "arrow-right": "M5 12h14M12 5l7 7-7 7",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  // The apps next to the shell's (LK-05): the light scheme's sun on the first run's desk.
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  // The settings window's sections (LK-11): their glyphs as the window drew them, on the set's stroke.
  contrast: "M12 2a10 10 0 1 0 0 20V2Zm0 0a10 10 0 0 1 0 20",
  phone:
    "M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5Zm3 16h2",
  hand: "M8 13V5a1.5 1.5 0 0 1 3 0v6m0-1V3.5a1.5 1.5 0 0 1 3 0V10m0-.5V5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7 6 6 0 0 1-5-3l-2.5-4a1.5 1.5 0 0 1 2.5-1.5L8 13",
  accessibility: "M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM4 9l8 2 8-2M12 11v5m0 0-4 6m4-6 4 6",
  plug: "M9 7V3m6 4V3M7 7h10v4a5 5 0 0 1-10 0V7Zm5 9v5",
  bag: "M4 9h16l-1 11H5L4 9Zm4 0V7a4 4 0 0 1 8 0v2",
  puzzle: "M5 8h4V6a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4H5V8Z",
  // The window arrangement strip: tile, cascade, spread and back, as they were.
  "arrange-tile": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  "arrange-cascade": "M3 3h11v3M3 3v9h3M7 7h11v3M7 7v9h3M11 11h10v10H11z",
  "arrange-spread": "M3 8.5l5-1.8 2.2 10.6-5 1.8zM9.5 4h5v14h-5zM21 8.5l-5-1.8-2.2 10.6 5 1.8z",
  "arrange-restore": "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
} as const satisfies Record<string, string>;

/** The name of an icon of the set. */
export type IconName = keyof typeof ICONS;

/** Whether the set holds an icon of this name. */
export function hasIcon(name: string): name is IconName {
  return Object.hasOwn(ICONS, name);
}

/**
 * Icon `name`'s SVG path data on the 24 grid, the sparkle for a name the set lacks: what the
 * compositor strokes the same way to draw it itself (the canvas map's windows, ADR 0273).
 */
export function iconPath(name: string): string {
  return hasIcon(name) ? ICONS[name] : ICONS.sparkle;
}
