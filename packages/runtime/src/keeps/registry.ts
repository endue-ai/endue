/**
 * Everything Eris keeps about the person on this computer, one entry per store (ADR 0667): where
 * it lives, what erases it, where its entries are seen and whether a running module holds it in
 * memory until the desk restarts. Settings › Eris voice › What Eris keeps reads this list, and so
 * will the endue AI integration later. `registry.test.ts` fails when a shell storage key the
 * runtime writes, or a bridge method that forgets or deletes, has no entry here and no reason in
 * `DESK_OWN` or `NOT_PERSONAL`. A store that lands later adds its entry with it.
 */

export type KeepId =
  | "facts"
  | "episodes"
  | "lessons"
  | "conversations"
  | "delegations"
  | "wake"
  | "voice"
  | "phones"
  | "messenger"
  | "friends"
  | "shortcuts"
  | "protocols"
  | "words"
  | "ways"
  | "feed"
  | "habits"
  | "pace"
  | "briefing"
  | "promises"
  | "timing"
  | "metrics"
  | "closed"
  | "seen"
  | "subtitles";

/** Where a store lives, which says how it is read and erased (`read.ts`, `erase.ts`). */
export type Where =
  | { kind: "memory"; memory: "fact" | "episode" }
  | { kind: "lessons" }
  | { kind: "conversations" }
  | { kind: "delegations" }
  | { kind: "wake" }
  | { kind: "voice" }
  | { kind: "phones" }
  | { kind: "messenger" }
  | { kind: "friends" }
  | { kind: "timing" }
  | { kind: "seen" }
  | { kind: "setting"; key: string }
  | { kind: "metrics" }
  | { kind: "shell" };

export interface Keep {
  id: KeepId;
  where: Where;
  /** The shell storage keys it holds (all of a `shell` store, some of others). */
  keys?: readonly string[];
  /** The bridge methods that erase it. */
  erasers?: readonly string[];
  /** Where its entries are seen: a command and its arguments. */
  open?: { command: string; args?: Record<string, unknown> };
  /** A module holds it in memory while the desk runs: erased fully once the desk restarts. */
  held?: boolean;
  /** Erasing it stops something until the person sets it up again. */
  after?: "relearn";
}

const MEMORY = { command: "endue.memory.open" };
const VOICE = { command: "desk.settings.open", args: { section: "voice" } };

export const KEEPS: readonly Keep[] = [
  {
    id: "facts",
    where: { kind: "memory", memory: "fact" },
    erasers: ["memory.forget"],
    open: MEMORY,
  },
  {
    id: "episodes",
    where: { kind: "memory", memory: "episode" },
    erasers: ["memory.forget"],
    open: MEMORY,
  },
  { id: "lessons", where: { kind: "lessons" }, erasers: ["memory.lessons.forget"] },
  {
    id: "conversations",
    where: { kind: "conversations" },
    erasers: ["brain.conversations.delete"],
    open: { command: "endue.eris.conversations" },
  },
  {
    id: "delegations",
    where: { kind: "delegations" },
    keys: ["desk.eris.delegation-runs", "eris.cut-told"],
    erasers: ["brain.delegations.clear"],
    held: true,
  },
  { id: "wake", where: { kind: "wake" }, erasers: ["audio.wake.forget"], after: "relearn" },
  // The voice check's voice (ADR 0613): erased, the check is off until it is learned again.
  {
    id: "voice",
    where: { kind: "voice" },
    erasers: ["audio.speaker.forget"],
    after: "relearn",
    open: VOICE,
  },
  {
    id: "phones",
    where: { kind: "phones" },
    erasers: ["phone.unpair"],
    open: { command: "desk.settings.open", args: { section: "phone" } },
  },
  // The paired chat and the bot's token, in the keychain (ADR 0960).
  {
    id: "messenger",
    where: { kind: "messenger" },
    erasers: ["messenger.disconnect"],
    open: { command: "desk.settings.open", args: { section: "messenger" } },
  },
  // Whose Erises may write to her, her handle and its token, and the appointments being asked about
  // (ADR 0963).
  {
    id: "friends",
    where: { kind: "friends" },
    erasers: ["friends.turnOff", "friends.remove"],
    open: { command: "desk.settings.open", args: { section: "friends" } },
  },
  {
    id: "shortcuts",
    where: { kind: "setting", key: "endue.shortcuts.chosen" },
    open: { command: "desk.apps.open", args: { app: "endue.shortcuts" } },
  },
  { id: "protocols", where: { kind: "setting", key: "desk.eris.protocols" }, open: VOICE },
  { id: "words", where: { kind: "setting", key: "desk.eris.words" }, open: VOICE },
  // The ways in the iPhone's apps that worked: what was asked for and what she pressed (ADR 0954).
  { id: "ways", where: { kind: "setting", key: "endue.computer.phone-ways" } },
  { id: "feed", where: { kind: "shell" }, keys: ["eris-feed", "eris-feed-counts"], held: true },
  { id: "habits", where: { kind: "shell" }, keys: ["eris-habits"], held: true },
  { id: "pace", where: { kind: "shell" }, keys: ["eris-pace"], held: true },
  { id: "briefing", where: { kind: "shell" }, keys: ["eris-briefing", "eris-greeted"], held: true },
  { id: "promises", where: { kind: "shell" }, keys: ["eris-promises"], held: true, open: VOICE },
  { id: "timing", where: { kind: "timing" }, erasers: ["attention.forget"], open: VOICE },
  { id: "metrics", where: { kind: "metrics" }, keys: ["eris-metrics"], open: VOICE },
  { id: "closed", where: { kind: "shell" }, keys: ["closed-windows"], held: true },
  // The others' words of live subtitles, only while the person keeps them (ADR 0850).
  { id: "subtitles", where: { kind: "shell" }, keys: ["eris-subtitles"] },
  // What was on screen (ADR 0852): kept only while the person turned it on, 7 days at most.
  {
    id: "seen",
    where: { kind: "seen" },
    erasers: ["seen.forget"],
    open: { command: "desk.settings.open", args: { section: "voice", row: "eris-seen" } },
  },
];

/** Shell storage keys that are the desk's own, not about the person, and why. */
export const DESK_OWN: Readonly<Record<string, string>> = {
  "keeps-written": "When each store above was last written; erased with them.",
  "eris-access-offered":
    "The day Eris last offered to open each missing permission, so she offers it once a day.",
  "eris-setup-offered": "Whether Eris already offered, once, to walk through the permissions.",
  "eris-setup-guide":
    "Where her walk through the permissions is, so it goes on after a restart (ADR 0813).",
  "setup-pending":
    "What the first run's Start as suggested switches on at its end, cleared then (ADR 0809).",
  "eris.back":
    "When the desk was last seen running and its version, for her card when it is back (ADR 0812).",
  "eris.back.told":
    "Which of her stopped tasks her card already told, so it tells each once (ADR 0812).",
  "day-card":
    "The day the Today card last opened by itself, and whether the person turned that off (ADR 0813).",
  "edge-names":
    "When a new desk's first week began, for the words under the edges' buttons (ADR 0817).",
};

/** Bridge methods that erase something that is not what Eris keeps about the person, and why. */
export const NOT_PERSONAL: Readonly<Record<string, string>> = {
  "agents.reporter.remove": "An agent's reporter is the person's own setup, managed in Agents.",
  "app.remove": "Removes an app, not data about the person.",
  "brain.connections.delete":
    "A connection the person added as Eris's brain, managed in Settings › Brain.",
  "computer.point.clear": "Clears her teaching marks on the screen; nothing is kept (ADR 0787).",
  "computer.replays.forget":
    "Replays of her errands on the computer, managed in Replays and gone after 7 days (ADR 0831).",
  "db.hostKeys.delete": "The key of an SSH server a database is reached through, asked again.",
  "db.passwords.delete": "A database password an app keeps, managed in Database.",
  "mcp.remove": "A local MCP server the person added, managed in Settings › Connections.",
  "routines.remove": "Routines are the person's own, managed in Routines.",
  "studio.agents.remove": "endue AI's own data, out of scope.",
  "studio.channels.remove": "endue AI's own data, out of scope.",
  "studio.connectors.remove": "endue AI's own data, out of scope.",
  "studio.devices.remove": "endue AI's own data, out of scope.",
  "studio.documents.remove": "endue AI's own data, out of scope.",
  "studio.knowledge.remove": "endue AI's own data, out of scope.",
  "studio.memories.remove": "endue AI's own data, out of scope.",
  "studio.routines.remove": "endue AI's own data, out of scope.",
  "studio.skills.remove": "endue AI's own data, out of scope.",
  "studio.wall.remove": "endue AI's own data, out of scope.",
  "studio.work.clear": "endue AI's own data, out of scope.",
  "theme.remove": "Removes a theme.",
  "view.remove": "Removes a view.",
  "work.clear":
    "Takes the folder off one conversation; which folder it was is kept in the conversation and erased with it (ADR 0892).",
};

export const keepOf = (id: string): Keep | undefined => KEEPS.find((keep) => keep.id === id);

/** Every shell storage key a store holds. */
export const keptKeys = (): string[] => KEEPS.flatMap((keep) => keep.keys ?? []);
