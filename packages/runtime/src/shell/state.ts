/**
 * The shell's state in one store, the empty desk the app starts with and the sample desk the dev
 * page and the fixtures start with. Profiles and Eris's settings mirror the runtime's (link.ts);
 * the theme is desk.theme's. The windows, tabs, desktops, the drawer and the pan are the window
 * manager's (crates/desk-wm, #83): the store holds the last desk it published (`wm/take.ts`) and
 * nothing else writes them.
 */
import type { A2ATask, Agent, AgentCard, LocalAgent, LocalAgentRun, Space } from "@endue-ai/bridge";
import type { BrainStatus } from "../bridge/types";
import type { RunStep } from "../eris/agent-steps";
import type { Helper } from "../eris/delegation";
import type { DensityName } from "../eris/mesh";
import type { OutsideEnd } from "../eris/outside-threads";
import type { SoulStyle } from "../eris/soul";
import type { ErisState } from "../eris/states";
import type { ErisTask } from "../eris/tasks";
import type { Picked, ThreadPick } from "../eris/thread-link";
import type { PlacedThread } from "../eris/threads";
import { type IslandsState, noIslands } from "../islands/types";
import type { Session } from "../modes/model";
import { baseMode } from "../modes/profiles";
import type { Desktop, DesktopId, DesktopRef, Mode } from "../modes/types";
import type { SweepState } from "../sweep/model";
import { type EndueState, emptyEndue } from "../system/endue-ids";
import { noTidy, type TidyState } from "../tidy/types";
import type { Adopted, DrawerItem, WmView } from "../wm/types";
import { emptyView } from "../wm/view";
import type { SaidMark } from "./agent-said-marks";
import type { Edge } from "./away";
import type { Lang } from "./copy";
import type { TalkReply } from "./talk-reply";
import type { AgentSend } from "./talk-send";
import type { WindowFolder } from "./window-folders";

export type { DrawerItem };

/** An agent's profile floating on the desk: the view that names it, and where the person put it. */
export interface AgentFloat {
  view: string;
  /** Its top left in the shell, once dragged; else it takes its place in the row. */
  at?: { x: number; y: number };
  /** Floated for work Eris handed it, not by the person: it goes when that work ends (JN-01). */
  raised?: true;
}

/**
 * The rail's tiles (ADR 0710): the time and the next event; a timer and the work in progress, while
 * there are any; the notifications, the sound, the battery and Wi-Fi, listening; and Arrange.
 */
export type RailId =
  | "clock"
  | "timer"
  | "progress"
  | "notify"
  | "sound"
  | "power"
  | "listen"
  | "arrange";

/** Something that needs the person, in the inbox; `action` is a button that runs a command. */
export interface AttentionItem {
  id: string;
  text: string;
  action?: { label: string; command: string };
}
export type Popover =
  | RailId
  /** The brain Eris thinks with, in the avatar's popover (ADR 0710; ADR 0094). */
  | "brain"
  | "attention"
  | "account"
  | "drawer"
  | "mode-menu"
  | "agents-more"
  /** The shortcut bar's "+" list and a shortcut's own menu (ADR 0274). */
  | "shortcuts"
  | "shortcut-menu"
  /** A desktop's menu in the switcher, a window's menu, the desktops overview (ADR 0117). */
  | "desktop-menu"
  | "window-menu"
  | "desktops-overview"
  /** The map of her work's islands (ADR 0804). */
  | "islands-map"
  | null;

export interface DeskState {
  lang: Lang;
  /** The profiles as the shell lays them out (base first), from desk.profiles. */
  modes: Mode[];
  /** The profile in force. */
  modeId: string;
  /** The last desk the window manager published, its revision, and what the runtime reads of it. */
  rev: number;
  wm: WmView;
  /** The desktop in front, by id (ADR 0117). */
  desktop: DesktopRef;
  /** The desktops' layouts moved since the profile was saved, by id. */
  session: Session;
  /** The desktops as the person changed them since the profile was saved; null: the profile's. */
  desktops: Desktop[] | null;
  /** Canvas offset per desktop, by id; navigation does not dirty the saved window layout. */
  pan: Partial<Record<DesktopId, { x: number; y: number }>>;
  /** The canvas's zoom per desktop, by id, the compositor's to draw; none at 100% (ADR 0550). */
  zoom: Partial<Record<DesktopId, number>>;
  /**
   * The canvas map in the bottom right is folded to its button: the compositor draws the map
   * (#54) and says when the person folds or opens it (`desk://compositor-map`).
   */
  mapFolded: boolean;
  /**
   * The canvas map's box width in CSS pixels once the person resized it (ADR 0273), `null` at its
   * default: the compositor draws it that wide and says so as it changes (`desk://compositor-map`);
   * the strip under it follows (`MapStrip.ts`).
   */
  mapWidth: number | null;
  /**
   * The edges of the app the pointer is at, as the compositor says where a window's page has
   * the pointer (`desk://compositor-edge`): the chrome a filled window sent away comes back
   * there (ADR 0221).
   */
  edges: Edge[];
  /** The window (and tab) each desktop had in use when the person left it, by id. */
  focusBy: Partial<Record<DesktopId, { window: string; tab: string | null }>>;
  /** The agent directory (specs/brain/v0), loaded through the bridge. */
  spaces: Space[];
  spaceId: string;
  /** Every agent the person owns, for names; `spaceAgents` orders the current space's. */
  agents: Agent[];
  spaceAgents: string[];
  agentId: string | null;
  cards: Record<string, AgentCard | "missing">;
  /** A2A tasks: working ones run in the bottom right and light the agent's dot. */
  tasks: A2ATask[];
  directory: "loading" | "ready" | "offline";
  /** The person's endue AI agents and spaces once signed in (ADR 0129): they replace the directory. */
  endue: EndueState;
  /** The agent programs on this computer (ADR 0110), from agents.list: the agent bar lists them. */
  localAgents: LocalAgent[];
  /** Their runs, newest first, as agents.runs and agents.run events tell them. */
  localRuns: LocalAgentRun[];
  /** Each running run's last tool step, by its id (JN-02, `system/local-agents.ts`). */
  localSteps: Record<string, RunStep>;
  /**
   * The folders the Git, Git Studio and terminal windows of the desktop in front show, read while a
   * local agent's run works (JN-06, `shell/window-folders.ts`).
   */
  windowFolders: WindowFolder[];
  /** Lines the talk line sent straight to an agent, the latest per agent (`shell/talk-send.ts`). */
  agentSends: AgentSend[];
  /**
   * Each agent's latest answer the person has seen or put away, by the view of its window
   * (`shell/agent-said-marks.ts`, ADR 0796): seen folds its bubble; gone takes it away.
   */
  agentSaidMarks: Record<string, SaidMark>;
  /** The answer the next line to its agent follows up (`shell/talk-reply.ts`), or null. */
  talkReply: TalkReply | null;
  /**
   * Fleet on the agent bar (bar-fleet.ts, ADR 0542): whether its commands are registered, and how
   * many runs need the person (desk.fleet.attention's total).
   */
  fleet: { on: boolean; total: number };
  /** The runs Eris handed out with her desk.agents.* tools, so their screens say so. */
  erisRuns: string[];
  helpers: Helper[];
  /** Every line she took to her loop, running side by side, and the last few that ended (ADR 0728). */
  erisTasks: ErisTask[];
  /** Whether the task panel is out at the right (ADR 0728). */
  taskPanel: boolean;
  /** Her work's islands (ADR 0800, `islands/types.ts`): the windows each line of her work opened,
   * where each island lies on the canvas and where the person was before going to one. */
  islands: IslandsState;
  /** What the desk's tidying replaced, for "as before" (ADR 0803, `tidy/types.ts`). */
  tidy: TidyState;
  /**
   * The windows Eris looks at or uses now (ADR 0271, `eris/visiting.ts`), each with how brightly
   * its frame glows, 0 to 1.
   */
  erisWindows: { id: string; glow: number }[];
  /** The windows an agent at work uses now, glowing as hers do in the agents' colour (ADR 0775). */
  agentWindows: { id: string; glow: number }[];
  /** The threads of her work, each with the windows it ends on (ADR 0760, `eris/threads-mount.ts`). */
  erisThreads: PlacedThread[];
  /**
   * Where the shell found the windows outside the desk her threads go to, by thread, in the page's
   * CSS pixels (ADR 0790, `eris/outside-threads.ts`).
   */
  erisOutside: OutsideEnd[];
  /** What the person points at in the task panel: its threads are lit, the rest dimmed (ADR 0767). */
  erisThreadLit: ThreadPick | null;
  /** A thread pressed on the desk: the task panel opens at its step (ADR 0767). */
  erisThreadPicked: Picked | null;
  /**
   * Lines of the talk line on their way into her or that she is reading: new threads of her work
   * wait until she has read them, as her errands do (`eris/errand.ts`).
   */
  erisReading: number;
  /** What is put away: never a surface that a desktop places (#4). */
  drawer: DrawerItem[];
  /**
   * App surfaces the runtime handed to the shell's windows (ADR 0040), in mount order, each with
   * the slot its window takes while no layout places it and the canvas's pan when it arrived.
   */
  adopted: Adopted[];
  attention: AttentionItem[];
  brain: BrainStatus;
  listening: boolean;
  /** Kept listening (a long press on Eris, ADR 0711): her ear opens again after every line. */
  keepListening: boolean;
  /** She answers on the screen only, never aloud (`desk.eris.answers`, ADR 0788). */
  answersInText?: boolean;
  popover: Popover;
  dialog: "new-mode" | null;
  eris: { state: ErisState; density: DensityName; soul: SoulStyle; saying: string };
  composer: { open: boolean; text: string; selected: number };
  /**
   * The agent the talk line goes to (`shell/talk-address.ts`): the view that opens its window
   * (`local:<id>`, `agent:<id>`, `endue-agent:<id>`), or null for Eris.
   */
  talkTo: string | null;
  /** The agents whose profiles float on the desk, in the order they were called up (`agent-floats.ts`). */
  floats: AgentFloat[];
  /** Cmd+drag's sweep (ADR 0296): its mode, the windows it selected, what the next line to Eris carries. */
  sweep: SweepState;
  /** Surface id with keyboard/pointer focus; it draws on top. */
  focused: string | null;
  /** The tab in use: the one the focused surface shows. */
  tab: string | null;
}

type Listener = (state: DeskState, previous: DeskState) => void;

/**
 * Whether each value differs from the one before it, by JSON. The state never changes in place, so
 * a value, or an item of an array, that is the same object as before is taken as it was and not
 * written out again: the faces of a bar of agents are megabytes.
 */
function changes(first: unknown): (value: unknown) => boolean {
  const itemsOf = (value: unknown) => (Array.isArray(value) ? value : [value]);
  let items: unknown[] = itemsOf(first);
  let texts = items.map((item) => JSON.stringify(item));
  return (value) => {
    const [before, last] = [items, texts];
    items = itemsOf(value);
    texts = items.map((item, i) =>
      i < before.length && Object.is(item, before[i]) ? (last[i] as string) : JSON.stringify(item),
    );
    return texts.length !== last.length || texts.some((text, i) => text !== last[i]);
  };
}

/** The shell's state: each `set` makes a new one, and what it holds is never changed in place. */
export class Store {
  #state: DeskState;
  #listeners = new Set<Listener>();

  constructor(initial: DeskState) {
    this.#state = initial;
  }

  get(): DeskState {
    return this.#state;
  }

  set(patch: Partial<DeskState> | ((s: DeskState) => Partial<DeskState>)): void {
    const previous = this.#state;
    const change = typeof patch === "function" ? patch(previous) : patch;
    this.#state = { ...previous, ...change };
    for (const listener of [...this.#listeners]) listener(this.#state, previous);
  }

  /** Call `listener` whenever `select` returns something new (compared by JSON). */
  watch<T>(select: (s: DeskState) => T, listener: (value: T) => void): () => void {
    const changed = changes(select(this.#state));
    const wrapped: Listener = (s) => {
      const value = select(s);
      if (changed(value)) listener(value);
    };
    this.#listeners.add(wrapped);
    return () => this.#listeners.delete(wrapped);
  }
}

const HOUR = 3_600_000;

/** What the app starts with: the base profile, nothing in the drawer, no brain until the core says. */
export function emptyState(lang: Lang): DeskState {
  return {
    lang,
    // The base until desk.profiles lists the profiles.
    modes: [baseMode(undefined)],
    modeId: "default",
    rev: 0,
    wm: emptyView(),
    desktop: "1",
    session: {},
    desktops: null,
    pan: {},
    zoom: {},
    mapFolded: false,
    mapWidth: null,
    edges: [],
    focusBy: {},
    spaces: [],
    spaceId: "",
    agents: [],
    spaceAgents: [],
    agentId: null,
    cards: {},
    tasks: [],
    directory: "loading",
    endue: emptyEndue(),
    localAgents: [],
    localRuns: [],
    localSteps: {},
    windowFolders: [],
    agentSends: [],
    agentSaidMarks: {},
    talkReply: null,
    fleet: { on: false, total: 0 },
    erisRuns: [],
    helpers: [],
    erisTasks: [],
    taskPanel: false,
    islands: noIslands(),
    tidy: noTidy(),
    erisWindows: [],
    agentWindows: [],
    erisThreads: [],
    erisOutside: [],
    erisThreadLit: null,
    erisThreadPicked: null,
    erisReading: 0,
    drawer: [],
    adopted: [],
    attention: [],
    brain: { mode: "offline" },
    listening: false,
    keepListening: false,
    popover: null,
    dialog: null,
    eris: { state: "idle", density: "balanced", soul: "wisp", saying: "" },
    composer: { open: false, text: "", selected: 0 },
    talkTo: null,
    floats: [],
    sweep: { mode: "select", selected: [], floats: [], context: null },
    focused: null,
    tab: null,
  };
}

/**
 * The sample desk the dev page and the fixtures start with (never the app): drawer items dated
 * from `epoch` in wall-clock milliseconds, things that need attention, a local brain.
 */
export function sampleState(lang: Lang, epoch = Date.now()): DeskState {
  return {
    ...emptyState(lang),
    drawer: [
      { id: "file-brief", kind: "file", name: "brief.pdf", at: epoch - 3 * HOUR },
      { id: "recent-weather", kind: "recent", name: "Weather this week", at: epoch - 2 * HOUR },
      { id: "recent-summary", kind: "recent", name: "Inbox summary", at: epoch - 18 * HOUR },
    ],
    attention: [
      { id: "a-overlap", text: "Two meetings overlap at 14:00" },
      { id: "a-pay", text: "Approve the invoice from Studio" },
    ],
    brain: { mode: "local", model: "llama-3.2-3b" },
    listening: true,
  };
}

export const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";
