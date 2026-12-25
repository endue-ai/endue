/** Settings supplied by the core even when no policy apps are installed. */
import { type KeyBinding, LANGUAGES, type SettingContribution } from "@endue-ai/bridge";
import { ATTENTION_SETTINGS } from "../attention/settings";
import { BRIEFING_SETTINGS } from "../briefing/settings";
import { BATON_SETTINGS } from "../eris/baton";
import { CHECK_SETTINGS } from "../eris/check";
import { PROGRESS_SETTINGS } from "../eris/progress-settings";
import { THREADS_SETTINGS } from "../eris/threads-settings";
import { DEFAULT_LEAD, DEFAULT_LIMIT, DEFAULT_NIGHT, DEFAULT_STRETCH } from "../feed/settings";
import { ISLANDS_SETTINGS } from "../islands/settings";
import { MARKET_AUTO_SETTINGS } from "../market-auto";
import { MARKET_WATCH_SETTINGS } from "../market-watch";
import { SEEN_SETTINGS } from "../seen/settings";
import { isSequence } from "../sequences/parse";
import { EDGE_SETTINGS } from "../shell/edges";
import { NAME_SETTINGS } from "../shell/names";
import { SUBTITLES_SETTINGS } from "../subtitles/settings";
import { TIDY_SETTINGS } from "../tidy/settings";
import { WORK_SETTINGS } from "../work/settings";

export const PERSONAL_KEYS = "desk.keys.bindings";
/** How long a pending prefix waits for the next key (ADR 0118). */
export const SEQUENCE_TIMEOUT = "desk.keys.sequence-timeout";
/** How many app windows out of sight keep a live frame: the live budget (ADR 0134). */
export const LIVE_SURFACES = "desk.surfaces.live";
/** How often Eris's irreversible acts wait for the person (ADR 0464); only the person sets it. */
export const ERIS_APPROVALS = "desk.eris.approvals";
/** Whether Eris reads the app in front with the person's line (ADR 0615), and the apps kept out. */
export const ERIS_CONTEXT = "desk.eris.context";
export const ERIS_CONTEXT_SKIP = "desk.eris.context-skip";
/** How Eris addresses the person and how much she says (ADR 0616). */
export const ERIS_ADDRESS = "desk.eris.address";
export const ERIS_TALK = "desk.eris.talk";
/** The names and phrases Eris should hear as the person says them (ADR 0696). */
export const ERIS_WORDS = "desk.eris.words";
export const TALK_CHOICES = ["brief", "normal", "chatty"] as const;
/** How Eris answers (ADR 0788): aloud and on the screen, or on the screen only. */
export const ERIS_ANSWERS = "desk.eris.answers";
export const ANSWERS_CHOICES = ["voice", "text"] as const;
/** How loud her voice plays (ADR 0919): loud unless the person chooses otherwise. */
export const ERIS_VOLUME = "desk.eris.volume";
export const VOLUME_CHOICES = ["quiet", "normal", "loud"] as const;
export const CORE_SETTINGS: Record<string, SettingContribution> = {
  [PERSONAL_KEYS]: {
    kind: "array",
    default: [],
    description:
      'Personal bindings over the core and app keys: { key, command }, and "command": "" takes a key away. A key is one chord or a sequence of chords (Ctrl+X Ctrl+F). The keyboard settings write them; desk.keys keeps them in ~/.desk/keys.yaml.',
  },
  [SEQUENCE_TIMEOUT]: {
    kind: "integer",
    default: 0,
    minimum: 0,
    maximum: 10000,
    description:
      "How long a pending prefix (Mod+K of Mod+K Mod+S) waits for the next key, in milliseconds. 0 waits as long as it takes, as Emacs does; Escape or Ctrl+G cancels.",
  },
  "desk.language": {
    kind: "string",
    default: "system",
    choices: ["system", ...LANGUAGES],
    description:
      "The language the desk speaks (ADR 0250, ADR 0458): system follows the OS's language; en, ko, ja, zh, fr and de are chosen. A change applies at once.",
  },
  "desk.theme.scheme": {
    kind: "string",
    default: "dark",
    choices: ["system", "light", "dark"],
  },
  "desk.theme.contrast": {
    kind: "string",
    default: "system",
    choices: ["system", "normal", "high"],
  },
  "desk.theme.motion": {
    kind: "string",
    default: "system",
    choices: ["system", "reduce", "full"],
  },
  "desk.theme.app-colors": { kind: "boolean", default: true },
  "desk.notify.dnd": { kind: "boolean", default: false },
  "desk.agents.watch": {
    kind: "boolean",
    default: true,
    description:
      "Show the sessions of Claude Code and Codex you start yourself, in a desk terminal or any other, among your agents' runs while they work (ADR 0541): the desk reads their session files from your first look at your agents on. Off, nothing is read or watched.",
  },
  "desk.eris.hey": {
    kind: "boolean",
    default: false,
    description:
      "Hey Eris (ADR 0503): listen on this computer for her name, and only then hear one line. The rail's Listening switch sets it. Off, nothing listens.",
  },
  "desk.eris.follow-up": {
    kind: "integer",
    default: 8,
    minimum: 0,
    maximum: 15,
    description:
      'Seconds Eris keeps listening after a spoken line ran, so the next one needs no name (ADR 0601). Silence through them, "stop" or "rest" ends it; 0 turns it off.',
  },
  "desk.eris.send-pause": {
    kind: "integer",
    default: 5,
    minimum: 0,
    maximum: 10,
    description:
      "Seconds Eris waits before her own send in a turn you started goes ahead, instead of asking for the number on the screen (ADR 0786). Say cancel, or anything else, to stop it; payments, deletions and posts still take the number. 0 asks for the number every time. Only you change it: Eris cannot.",
  },
  "desk.eris.answer-window": {
    kind: "integer",
    default: 10,
    minimum: 5,
    maximum: 60,
    description:
      "Seconds after Eris finishes a question in which a spoken answer counts (ADR 0623). Later, the question waits on her HUD and a spoken yes goes to her as a new line; a typed answer counts any time.",
  },
  "desk.eris.protocols": {
    kind: "array",
    default: [],
    description:
      'Your phrases for runs of steps (ADR 0622): { phrase, steps, wins? }, a step { kind: "line", text } | { kind: "routine", id, name } | { kind: "agent", source, agent, name, task }, each with goOn? to go on when it fails. Up to 50 phrases of 16 steps. Teach Eris in words or edit them in Settings › Eris voice.',
  },
  "desk.eris.earcons": {
    kind: "boolean",
    default: true,
    description:
      "Short sounds for what Eris does (ADR 0602): a tone when she wakes, a click when a spoken command ran, a low tone when it found nothing, two tones when it waits for your yes or a number. Quiet, and silent while the computer is muted.",
  },
  "desk.eris.hud": {
    kind: "boolean",
    default: true,
    description:
      "Eris's HUD over other apps (ADR 0604): while Listening is on and another app is in front, a small panel shows what she heard and did, the number to say and the choices. Off, nothing of hers shows over other apps.",
  },
  "desk.eris.island": {
    kind: "boolean",
    default: true,
    description:
      "Eris rests over other apps (ADR 0832): while another app is in front, her HUD hangs from the top of the display as her island (ADR 0846), with a dot for each agent at work and for the questions that wait, more under the pointer, and a press on her opens the desk from there. Off, her HUD shows only while something happens (ADR 0604). With desk.eris.hud off nothing of hers shows over other apps.",
  },
  "desk.eris.feed.calendar": {
    kind: "boolean",
    default: true,
    description:
      "Eris tells you before a meeting on your calendar starts (ADR 0625). She reads the events in the desk's index on this computer, after you allow it once.",
  },
  "desk.eris.feed.mail": {
    kind: "boolean",
    default: true,
    description:
      "Eris tells you when important mail arrives: flagged, from an address in desk.eris.feed.vip, or with an urgent word in its subject (ADR 0625). She reads the messages in the desk's index on this computer, after you allow it once.",
  },
  "desk.eris.feed.system": {
    kind: "boolean",
    default: true,
    description: "Eris tells you when the battery runs low or the disk fills up (ADR 0625).",
  },
  "desk.eris.feed.usage": {
    kind: "boolean",
    default: true,
    description: "Eris says what Usage tells: a limit coming close (ADR 0625).",
  },
  "desk.eris.feed.traffic": {
    kind: "boolean",
    default: true,
    description: "Eris says what Traffic tells: a program sending somewhere new (ADR 0625).",
  },
  "desk.eris.feed.habits": {
    kind: "boolean",
    default: true,
    description:
      "When you run the same commands at about the same time on three days or more, Eris asks once whether to make them a routine (ADR 0628). Only command names and times are kept on this computer.",
  },
  "desk.eris.feed.content-on-speakers": {
    kind: "boolean",
    default: false,
    description:
      "Whether Eris says what a line is about on speakers (ADR 0629). Off, she says only that a meeting is near or an important mail came, and the names stay on screen; with headphones she says it all.",
  },
  "desk.eris.feed.quiet": {
    kind: "array",
    default: [],
    description:
      'The kinds Eris no longer brings up first, added when you say "don\'t tell me about these" right after one (ADR 0629): calendar, mail, system:battery, system:disk, usage, traffic, pace:stretch, pace:night, habits. She still answers when asked.',
  },
  "desk.eris.feed.pace": {
    kind: "boolean",
    default: false,
    description:
      "Eris says a gentle word after a long stretch without a break and once late at night (ADR 0627), from your input on the desk only. Off until you turn it on.",
  },
  "desk.eris.feed.pace-stretch": {
    kind: "integer",
    default: DEFAULT_STRETCH,
    minimum: 15,
    maximum: 480,
    description:
      "How many minutes of work without a five-minute break before Eris says so (ADR 0627).",
  },
  "desk.eris.feed.pace-night": {
    kind: "string",
    default: DEFAULT_NIGHT,
    pattern: "^([01][0-9]|2[0-3]):([0-5][0-9])$",
    description:
      "From when, until 05:00, Eris says once that it is late, HH:MM in 24 hours (ADR 0627).",
  },
  "desk.eris.feed.daily-limit": {
    kind: "integer",
    default: DEFAULT_LIMIT,
    minimum: 0,
    maximum: 50,
    description:
      "How many lines Eris says first in a day, from her feed (ADR 0625). Past it, a line shows on her card without her voice; 0: she never speaks first from it.",
  },
  "desk.eris.feed.meeting-lead": {
    kind: "integer",
    default: DEFAULT_LEAD,
    minimum: 1,
    maximum: 120,
    description: "How many minutes before a meeting Eris tells it (ADR 0625).",
  },
  ...BRIEFING_SETTINGS,
  "desk.eris.metrics": {
    kind: "boolean",
    default: true,
    description:
      "Count how well Eris works (ADR 0666): wakes, missed calls and false wakes, the time to her first sound, requests done, failed, stopped and undone, what she brought up and how you answered, timing notes, approvals in words and final checks, a record a day. Kept on this computer only, for 90 days; Settings › Eris voice shows them against their targets. Off, nothing is counted and what was counted stays.",
  },
  "desk.eris.feed.vip": {
    kind: "array",
    default: [],
    description:
      "Email addresses whose unread mail is always important to Eris's feed (ADR 0625). Set it in init.yaml.",
  },
  [ERIS_CONTEXT]: {
    kind: "boolean",
    default: true,
    description:
      'What Eris sees (ADR 0615): with each line you say on the desk, she reads the app in front (its name, its window\'s title, the page a browser shows and the text you selected), so "this" means what you look at. Nothing is read from password boxes or password managers, nothing leaves this computer but the turn itself, and nothing is kept. Off, she sees the desk only.',
  },
  [ERIS_CONTEXT_SKIP]: {
    kind: "string",
    default: "",
    description:
      "Apps Eris never reads with your line (ADR 0615): bundle ids or app names, comma separated (com.example.Bank, Notes). Password managers and the keychain are always left out.",
  },
  [ERIS_WORDS]: {
    kind: "array",
    default: [],
    description:
      'Your words (ADR 0696): names and phrases Eris should hear as you say them (a project, a person, an agent), a list or one comma separated line. The recognisers on this computer start each line with them, and a line that almost says one is asked back. Saying "그건 X라고 해" adds one to her memory too. Nothing leaves this computer.',
  },
  [ERIS_ADDRESS]: {
    kind: "string",
    default: "",
    description:
      'How Eris addresses you (ADR 0616): a name or a title ("Tony", "boss", "대표님"), used in every language; empty, she uses none. Kept on this computer and sent with each turn.',
  },
  [ERIS_TALK]: {
    kind: "string",
    default: "brief",
    choices: [...TALK_CHOICES],
    description:
      "How much Eris says (ADR 0616): brief, one or two short sentences unless you ask for more; normal, as much as the question needs; chatty, a few sentences and a remark of her own when it fits.",
  },
  [ERIS_ANSWERS]: {
    kind: "string",
    default: "voice",
    choices: [...ANSWERS_CHOICES],
    description:
      'How Eris answers (ADR 0788): voice, aloud as her profile allows and on the screen; text, on the screen only (her line, her caption and the HUD), never aloud, whatever the profile says. "글로만 답해" and "말로 답해" switch it too. Only you change it: Eris cannot.',
  },
  [ERIS_VOLUME]: {
    kind: "string",
    default: "loud",
    choices: [...VOLUME_CHOICES],
    description:
      "How loud Eris's voice plays (ADR 0919): each clip of hers is brought to one loudness, quiet, normal or loud, before the desk plays it, so a quiet clip and a loud one sound alike. The system's volume still sets how loud that is in the end.",
  },
  [ERIS_APPROVALS]: {
    kind: "string",
    default: "important",
    choices: ["every", "important", "never"],
    description:
      "How often Eris waits for you before an act that cannot be taken back (ADR 0464). important: she asks before what sends, deletes or runs code, and does the rest; every: she asks every time; never: she never asks, but for a command in a folder that deletes, throws work away, sends, leaves the folder or changes the computer (ADR 0892). An Always allow answer stops one question for good, whatever this says. Only you change it: Eris cannot.",
  },
  "desk.wallpaper.scene": {
    kind: "string",
    default: "theme",
    choices: ["theme", "grid", "pond", "aurora"],
    description: "The desk's wallpaper: theme, grid, a live pond or a live aurora.",
  },
  "desk.shell.shortcuts": {
    kind: "array",
    default: [{ command: "desk.palette.open" }],
    description:
      "The shortcut bar above the agent bar (ADR 0274), top to bottom: { app } opens an app, { command } runs a command (\"desk.palette.open\" is Search). Twelve at most; the bar's + and a shortcut's menu write it.",
  },
  // Hand gestures in front of the camera (ADR 0510): off until the person turns them on.
  "desk.hands.enabled": {
    kind: "boolean",
    default: false,
    description:
      "Hand gestures in front of the camera (ADR 0510): an open palm held still wakes them, a dropped hand puts them to sleep. Off until you turn it on; frames never leave this computer.",
  },
  "desk.hands.bindings": {
    kind: "array",
    default: [],
    description:
      'Your own gesture bindings over the defaults: { gesture, action, args? }, and "action": "" takes a gesture away. An action is hands.wake, hands.sleep, a pointer.* act or a desk command. Settings › Hand gestures writes them.',
  },
  "desk.hands.sensitivity": {
    kind: "number",
    default: 1,
    minimum: 0.5,
    maximum: 2,
    description: "How small a hand movement counts, 0.5 to 2: above 1, smaller ones do.",
  },
  "desk.hands.hand": {
    kind: "string",
    default: "right",
    choices: ["right", "left"],
    description: "The hand followed first when both are in view.",
  },
  // Reading the room (ADR 0630): a switch per signal and the HUD while sharing.
  ...ATTENTION_SETTINGS,
  // What was on screen (ADR 0852): off until the person turns it on, and the apps kept out.
  ...SEEN_SETTINGS,
  // Update notices for market apps (ADR 0913): on, and the markets read every four hours either way.
  ...MARKET_WATCH_SETTINGS,
  ...MARKET_AUTO_SETTINGS,
  // Work in a folder (ADR 0892): the person's rules for commands, and how long a request may go on.
  ...WORK_SETTINGS,
  // How far along she is (ADR 0670): by voice, how often, the percentage.
  ...PROGRESS_SETTINGS,
  // Her check before she says a task is done (ADR 0671).
  ...CHECK_SETTINGS,
  // Whether a baton between agents waits for your yes (ADR 0762).
  ...BATON_SETTINGS,
  // How strongly her work shows round the windows, and its chips (ADR 0767).
  ...THREADS_SETTINGS,
  // Whether the windows her work opens gather in islands beside the person's (ADR 0800).
  ...ISLANDS_SETTINGS,
  ...TIDY_SETTINGS,
  ...SUBTITLES_SETTINGS,
  // Each thing in one place on the desk's edges (ADR 0816).
  ...EDGE_SETTINGS,
  ...NAME_SETTINGS,
  [LIVE_SURFACES]: {
    kind: "integer",
    default: 8,
    minimum: 0,
    description:
      "How many app windows out of sight keep a live frame: the ones focused most recently. The others sleep with their state kept and load again when shown or focused. Windows in sight, edge bars and overlays always keep theirs; 0 keeps only the windows in sight.",
  },
};

const COMMAND = /^$|^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
export function isBinding(value: unknown): value is KeyBinding {
  if (!value || typeof value !== "object") return false;
  const b = value as Partial<KeyBinding>;
  return (
    isSequence(b.key) &&
    typeof b.command === "string" &&
    b.command.length <= 128 &&
    COMMAND.test(b.command) &&
    (b.mac === undefined || isSequence(b.mac))
  );
}
