/**
 * The kind of work an icon of the set stands for, as the colour of the tile it has on an app's mark
 * (ADR 0944, `--desk-app-<hue>`). An app names its icon and the colour comes with it, so the two never
 * say different things, and an app that was written before the colours has one too.
 */
import type { IconName } from "./icons";

export const APP_HUES = [
  "slate",
  "blue",
  "teal",
  "green",
  "amber",
  "coral",
  "pink",
  "indigo",
] as const;
export type AppHue = (typeof APP_HUES)[number];

/** An icon that says no kind of work, such as an arrow or a check, is not here: its tile is plain. */
const HUES: { readonly [name in IconName]?: AppHue } = {
  // Code and the system: Terminal, Git, Docker, Database, System.
  terminal: "slate",
  branch: "slate",
  merge: "slate",
  commit: "slate",
  box: "slate",
  layers: "slate",
  braces: "slate",
  database: "slate",
  cpu: "slate",
  bolt: "slate",
  eye: "slate",
  target: "slate",
  list: "slate",
  panel: "slate",
  keyboard: "slate",
  settings: "slate",
  wrench: "slate",
  puzzle: "slate",
  plug: "slate",
  shield: "slate",
  key: "slate",
  lock: "slate",
  // People and messages: Mail, Chat, Chat digest, Social Studio.
  mail: "blue",
  chat: "blue",
  inbox: "blue",
  channel: "blue",
  send: "blue",
  bell: "blue",
  // Devices, the network and the web: Browser, Network, Computer, Screen Sharing.
  globe: "teal",
  compass: "teal",
  network: "teal",
  wifi: "teal",
  cloud: "teal",
  monitor: "teal",
  phone: "teal",
  device: "teal",
  cast: "teal",
  "arrange-tile": "teal",
  // Time and plans: Calendar, Routines, Today, Projects.
  calendar: "green",
  clock: "green",
  sun: "green",
  sunrise: "green",
  grid: "green",
  tasks: "green",
  flag: "green",
  // Files and documents: Notes, Docs, Sheets, Slides, Explorer, Archives.
  note: "amber",
  file: "amber",
  table: "amber",
  slides: "amber",
  folder: "amber",
  archive: "amber",
  // Pictures, sound and video: Images, Image Studio, Player, Replays.
  image: "coral",
  pencil: "coral",
  palette: "coral",
  play: "coral",
  "rotate-ccw": "coral",
  music: "coral",
  radio: "coral",
  mic: "coral",
  volume: "coral",
  // Reading and learning: Reader, Knowledge, Memory, Solar system.
  book: "pink",
  link: "pink",
  bulb: "pink",
  memory: "pink",
  moon: "pink",
  star: "pink",
  // Agents and data: Agents, Local agents, Local models, Data, System map.
  brain: "indigo",
  user: "indigo",
  skill: "indigo",
  sparkle: "indigo",
  server: "indigo",
  bars: "indigo",
  map: "indigo",
};

/** The colour of the work `icon` stands for, when it stands for one. */
export const hueOfIcon = (icon: IconName): AppHue | undefined => HUES[icon];
