import type {
  A2ATaskList,
  A2ATaskStatus,
  AgentCard,
  AgentList,
  AgentStatus,
  AudioLang,
  BrainAttachment,
  BrainDesk,
  CmdFocus,
  SpaceList,
  StudioAgent,
  StudioAgentsFacetsResult,
  StudioAgentsModelsResult,
  StudioAgentsPictureResult,
  StudioAgentsUpdateParams,
  StudioApprovalLevel,
  StudioBuiltinWallpaper,
  StudioChannel,
  StudioChatAnswerParams,
  StudioChatAnswerResult,
  StudioChatAskParams,
  StudioChatAskResult,
  StudioChatEventData,
  StudioChatSendParams,
  StudioChatSendResult,
  StudioCommitmentStatus,
  StudioConnection,
  StudioConnector,
  StudioConversation,
  StudioConversationsListResult,
  StudioConversationsReadResult,
  StudioDevice,
  StudioDocument,
  StudioInstalledSkill,
  StudioKeysCreateResult,
  StudioKnowledgeReadResult,
  StudioMemoriesCreateParams,
  StudioMemoriesListResult,
  StudioMemoryItem,
  StudioMessagesFindResult,
  StudioMessagesListResult,
  StudioOutputsListResult,
  StudioPinnedMessage,
  StudioPrompt,
  StudioRoutine,
  StudioRoutinesListResult,
  StudioRoutinesRunResult,
  StudioSideSection,
  StudioSkill,
  StudioSkillCommand,
  StudioSpace,
  StudioSpacesCreateParams,
  StudioSpacesGetResult,
  StudioSwitch,
  StudioTheme,
  StudioTopic,
  StudioTrait,
  StudioTraitKey,
} from "@endue-ai/bridge";
import type { LocalAgentsBridge } from "./local-agent-types";

/**
 * What the desk shell needs from the host. The browser stub (`browser.ts`) implements it for development
 * and tests; the app's adapter is `@endue-ai/bridge`'s `cefAdapter` (`desktop/desk/src/host.ts`).
 */

/** Nine band energies in 0..1, index 0 = 80 Hz … 8 = 8 kHz (see `eris/voice.ts`). */
export type Bands = readonly number[];

export interface AudioLevels {
  /** The user's microphone. */
  user: Bands;
  /** Eris's own voice (TTS output). */
  eris: Bands;
}

/** 20 ms of the microphone: mono LINEAR16 samples at `sampleRate`, and their level in dBFS. */
export interface CaptureFrame {
  samples: Int16Array;
  sampleRate: number;
  rmsDb: number;
  peakDb: number;
  /** Milliseconds since the capture started. */
  atMs: number;
}

/** What a capture turns into words (ADR 0406). */
export interface CaptureOptions {
  transcribe?: { lang: AudioLang };
  /** The words so far (`final` false), then the final words once (`final` true). */
  onHeard?(text: string, final: boolean): void;
  /** Hear nothing until her name (ADR 0503): no frame and no word comes before `onWake`. */
  wakeWord?: boolean;
  /** Her name was heard, once; the line's frames and words follow. */
  onWake?(confidence: number): void;
  /** Take her voice, played through `audio.out`, out of what it hears (ADR 0610). */
  echo?: boolean;
}

/** Her name as the person says it, learned on this computer (audio.wake.*, ADR 0503). */
export interface WakeWord {
  /** Learn one saying (16 kHz LINEAR16); resolves with how many it is learned from, three at most. */
  learn(samples: Int16Array): Promise<number>;
  forget(): Promise<void>;
}

/** A capture the runtime started. */
export interface MicCapture {
  readonly captureId: string;
  /** For an `echo` capture: whether her voice is taken out of it (ADR 0610). */
  readonly echo?: boolean;
  stop(): Promise<void>;
}

/** A capture in force and who started it: an app id, or `desk` for the runtime. */
export interface CaptureInForce {
  captureId: string;
  caller: string;
  /** One app's sound for live subtitles rather than the microphone (ADR 0850). */
  source?: "microphone" | "app";
}

/**
 * A brain the desk can choose for Eris (ADR 0094); claude is the person's Claude Code (ADR 0109),
 * custom a connection the person added, named beside it (ADR 0712).
 */
export type BrainName = "endue" | "local" | "echo" | "claude" | "codex" | "custom";

/**
 * Which brain answers. `brain` is the one the desk chose, where it can choose, and `connection` the
 * connection when it is custom; `fallback` marks a brain on this machine answering in place of a
 * chosen one that cannot be reached, `answering` (and `answeringConnection`) the one that does.
 */
export type BrainStatus =
  | {
      mode: "local";
      model: string;
      brain?: BrainName;
      connection?: string;
      fallback?: boolean;
      answering?: BrainName;
      answeringConnection?: string;
    }
  | {
      mode: "cloud";
      credits: number;
      brain?: BrainName;
      connection?: string;
      answering?: BrainName;
      answeringConnection?: string;
    }
  | { mode: "offline"; brain?: BrainName; connection?: string };

export interface WordTime {
  word: string;
  /** Milliseconds after the reply starts. */
  at: number;
}

/** Why a turn failed (FT-01), for the desk to offer what fixes it; `text` is the sentence. */
export type BrainTurnReason =
  | "no_brain"
  | "signed_out"
  | "read_only"
  | "too_many_steps"
  | "failed"
  /** The person stopped the turn (FT-06, ADR 0409). */
  | "stopped";

export interface BrainReply {
  text: string;
  /** Set when the turn failed: `text` is then Eris's sentence about it. */
  reason?: BrainTurnReason;
  /** TTS word timestamps when the voice has them. */
  words?: WordTime[];
}

/**
 * One hand-off of Eris's agentic loop (ADR 0089), as brain.turn's tool and tool-result say it: she
 * goes to the command's app (`tool`) and comes back with its answer (`tool-result`).
 */
export interface BrainStep {
  kind: "tool" | "tool-result";
  callId: string;
  /** The command the brain's call runs, `endue.mail.latest`. */
  command: string;
  /** Who provides it: an app id, or `desk`. */
  provider: string;
  title?: string;
  /** tool-result only: whether the command answered without an error. */
  ok?: boolean;
  /** tool-result of a failed call only: the first line of the command's error (FT-06). */
  message?: string;
  /** tool-result only: where in its window the answer lies, as the app said (ADR 0760). */
  focus?: CmdFocus;
  /** tool-result of a call that answered only: one line of what it found or did (ADR 0760). */
  gist?: string;
}

/** What a turn tells as it goes, besides its steps (FT-06, ADR 0409). */
export interface BrainTurnHooks {
  /**
   * The turn this line follows (ADR 0779): it waits for that turn to end and goes on in its brain
   * session. Hosts without a core run it at once.
   */
  after?: string;
  /** The person said the line aloud and hears her answer: the brain answers as speech (ADR 0881). */
  spoken?: boolean;
  /** The turn has its id: the one brain.stop takes. */
  started?(turnId: string): void;
  /** Her answer so far, each time more of it arrives. */
  answer?(soFar: string): void;
  /** A call of the turn waits for the person's approval (perm.approval), or no longer does. */
  needs?(approvalId: string, waiting: boolean): void;
}

/** The desk's endue ID, as account.* answers it; no token ever reaches the runtime (ADR 0111). */
export interface AccountStatus {
  state: "signed-out" | "signing-in" | "signed-in";
  /** While signing in: the code the person confirms, the page it is on, and which page opened. */
  signIn?: {
    userCode: string;
    verificationUri: string;
    verificationUriComplete?: string;
    screen?: "sign-in" | "sign-up";
  };
  /** While signed in: who, from the platform's /api/v1/users/me; the picture is a data: URL. */
  profile?: { displayName?: string; email?: string; avatarUrl?: string };
  /** Why the last step did not go through, in English. */
  problem?: string;
  /** Which kind of problem it was, for the runtime to word it. */
  reason?:
    | "offline"
    | "denied"
    | "expired"
    | "slow-down"
    | "unavailable"
    | "suspended"
    | "pending-approval"
    | "region-unavailable"
    | "rejected"
    | "session-expired"
    | "failed";
}

/** Query of listAgents (specs/brain/v0): one space, one status, one page. */
export interface AgentQuery {
  spaceId?: string;
  status?: AgentStatus;
  page?: number;
  limit?: number;
}

/** Query of listA2ATasks (specs/brain/v0). */
export interface TaskQuery {
  targetAgentId?: string;
  status?: A2ATaskStatus;
  page?: number;
  limit?: number;
}

export type {
  LocalAgentEvent,
  LocalAgentsBridge,
  LocalAsk,
  LocalLimitsAsk,
  LocalSessionQuery,
  LocalUsageAsk,
  LocalUsageMoved,
} from "./local-agent-types";

/**
 * The person's endue AI agents and spaces as the agent bar and their windows read them, once the
 * desk is signed in (studio.*, ADR 0122 and ADR 0129). The token stays in the core.
 */
export type StudioQuestion = Omit<StudioChatAskParams, "scope">;
/** The person's line in an agent's window (ADR 0411). */
export type StudioLine = Omit<StudioChatSendParams, "scope">;
/** The person's answer to the question an agent's run stopped on (ADR 0729). */
export type StudioReply = Omit<StudioChatAnswerParams, "scope">;

/**
 * An agent's conversation as its window reads and writes it (ADR 0411). Only the shell sends, as
 * the person's own act, so a send asks nothing; a run's steps come back to the shell alone.
 */
export interface StudioThreadBridge {
  /** Messages before the message `before`, the newest first page without it. */
  messages(conversationId: string, before?: string): Promise<StudioMessagesListResult>;
  /** Send the person's line; its steps arrive through `onEvent`. */
  send(line: StudioLine): Promise<StudioChatSendResult>;
  /** Follow a run already going in the conversation. */
  attach(conversationId: string, agentId: string): Promise<void>;
  /** Stop a run in flight. */
  stop(conversationId: string, runId: string): Promise<void>;
  /** Answer the question the run stopped on (ADR 0729); the run it resumes arrives through `onEvent`. */
  answer(reply: StudioReply): Promise<StudioChatAnswerResult>;
  /** Mark the conversation read; when it was last read before, and its approval level. */
  read(conversationId: string): Promise<StudioConversationsReadResult>;
  /** The models the agent may use (ADR 0730); absent on an older host. */
  models?(agentId: string): Promise<StudioAgentsModelsResult>;
  /** Change when the agent asks the person in the conversation (ADR 0730); the level now. */
  approval?(conversationId: string, level: StudioApprovalLevel): Promise<StudioApprovalLevel>;
  /** Every match of `query` in the conversation, in reading order (ADR 0750); absent on an older host. */
  find?(conversationId: string, query: string): Promise<StudioMessagesFindResult>;
  /** Pin or unpin a message (ADR 0750); when it was pinned, none once it is not. */
  pin?(conversationId: string, messageId: string, pinned: boolean): Promise<string | undefined>;
  /** The conversation's pinned messages, the first pinned first (ADR 0750). */
  pins?(conversationId: string): Promise<StudioPinnedMessage[]>;
  /** Rewind the conversation from a message, that message included (ADR 0751); how many went. */
  rewind?(conversationId: string, messageId: string): Promise<number>;
  /** The agent's / palette of skill commands (ADR 0752); absent on an older host. */
  commands?(agentId: string): Promise<StudioSkillCommand[]>;
  /** Hear each step of the runs this shell sent or attached to; returns the unsubscribe. */
  onEvent(listener: (event: StudioChatEventData) => void): () => void;
}

/**
 * The side of an agent's window beyond its conversations (ADR 0411, FT-07): the agent's topics, a
 * topic's threads read when it unfolds, and its routines. Read-only; a new thread is a send with
 * its `topicId`.
 */
export interface StudioSideBridge {
  /** The agent's topics, the most recently active first. */
  topics(agentId: string): Promise<StudioTopic[]>;
  /** One topic's threads: conversations, the most recently active first. */
  threads(agentId: string, topicId: string): Promise<StudioConversation[]>;
  /** The first page of the agent's routines and how many it has. */
  routines(agentId: string): Promise<StudioRoutinesListResult>;
  /** One section of the side, read as endue.ai's sidebar reads it (ADR 0741); absent on an older host. */
  section?(agentId: string, section: StudioSideSection): Promise<StudioConversationsListResult>;
  /** Make a topic by its name (ADR 0741). */
  createTopic?(agentId: string, name: string): Promise<StudioTopic>;
  /** Pin or unpin a conversation, or put it away or bring it back (ADR 0741). */
  update?(conversationId: string, change: SideChange): Promise<void>;
  /** Turn a routine on or pause it (ADR 0753); the routine as it now stands. */
  setRoutine?(routineId: string, enabled: boolean): Promise<StudioRoutine>;
  /** Run a routine once now, or hear why endue AI would not. */
  runRoutine?(routineId: string): Promise<StudioRoutinesRunResult>;
  /** Delete a routine: it starts no more runs; its past runs' conversations stay. */
  removeRoutine?(routineId: string): Promise<void>;
}

/** One change to a conversation from the side: its pin, or whether it is put away. */
export type SideChange = { pinned: boolean } | { archived: boolean } | { title: string };

export interface StudioShellBridge {
  work?: import("../surface/space-work/types").WorkClient;
  projects?: import("../surface/space-projects/types").ProjectClient;
  community?: import("../surface/space-community/types").CommunityClient;
  documents?: import("../surface/space-documents/types").DocumentClient;
  /** Every agent of the person's that is not deleted, the newest first. */
  agents(): Promise<StudioAgent[]>;
  /** The most recently active conversations: which agents work, and which wait for the person. */
  conversations(): Promise<StudioConversation[]>;
  /** What Studio shows of one agent. */
  facets(agentId: string): Promise<StudioAgentsFacetsResult>;
  /** An agent's face as a data: URL, read by the core (ADR 0232); absent on an older host. */
  picture?(agentId: string): Promise<StudioAgentsPictureResult>;
  spaces(archived?: boolean): Promise<StudioSpace[]>;
  updateSpace?(
    spaceId: string,
    expectedRevision: number,
    name: string,
    goal: string,
  ): Promise<StudioSpace>;
  setSpaceArchived?(spaceId: string, archived: boolean): Promise<StudioSpace>;
  createSpace?(draft: Omit<StudioSpacesCreateParams, "scope">): Promise<StudioSpace>;
  space(spaceId: string): Promise<StudioSpacesGetResult>;
  /** Ask one agent or the selected space's Front Desk through the runtime. */
  ask?(question: StudioQuestion): Promise<StudioChatAskResult>;
  /** An agent's conversation (ADR 0411); absent on an older host, which keeps the ask form. */
  thread?: StudioThreadBridge;
  /** An agent's topics and routines (ADR 0411); absent on an older host, whose side lists conversations only. */
  side?: StudioSideBridge;
  /** An agent's Studio changed in its window (ADR 0742); absent on an older host. */
  edit?: StudioEditBridge;
  /** Open one of endue.ai's or endue.live's pages (an https URL) in the system browser. */
  open(url: string): Promise<void>;
}

/** What an agent's profile and settings change to: only what changed. */
export type StudioAgentChange = Omit<StudioAgentsUpdateParams, "agentId" | "scope">;

/** An agent's Studio changed in its window, as endue.ai's inspector changes it (ADR 0742). */
export interface StudioEditBridge {
  /** Change the agent's profile, model or visibility; the agent as it now stands. */
  update(agentId: string, change: StudioAgentChange): Promise<StudioAgent>;
  /** Save new instructions, or put an earlier revision back in force; the revision in force. */
  prompt(agentId: string, change: { content: string } | { restore: number }): Promise<StudioPrompt>;
  /** The models the agent may use, and endue AI's default. */
  models(agentId: string): Promise<StudioAgentsModelsResult>;
  /** Turn the agent on or off. */
  status(agentId: string, status: StudioSwitch): Promise<StudioAgent>;
  /** Delete the agent; endue AI keeps it 30 days. */
  remove(agentId: string): Promise<void>;
  /** The agent's memory (ADR 0743); absent on an older host, where the Agents app opens it. */
  memories?: StudioMemoryBridge;
  /** What the agent can do (ADR 0744); absent on an older host, where the Agents app opens it. */
  abilities?: StudioAbilitiesBridge;
  /** What the agent reaches (ADR 0745); absent on an older host, where the Agents app opens it. */
  resources?: StudioResourcesBridge;
  /** The agent's documents (ADR 0746); absent on an older host. */
  knowledge?: StudioKnowledgeBridge;
  /** How requests reach the agent (ADR 0747); absent on an older host. */
  reach?: StudioReachBridge;
  /** The rest of the agent's sheet (ADR 0748); absent on an older host. */
  sheet?: StudioSheetBridge;
}

/** The rest of an agent's Studio sheet, read and changed in its window's inspector (ADR 0748). */
export interface StudioSheetBridge {
  /** A page (from 1) of the files the agent made, the most recently changed first. */
  outputs(agentId: string, page?: number): Promise<StudioOutputsListResult>;
  /** Set the agent's wallpaper to one endue.ai ships, or none; the theme as now kept. */
  wallpaper(agentId: string, wallpaper: StudioBuiltinWallpaper | null): Promise<StudioTheme>;
}

/** How requests reach an agent, changed in its window's inspector (ADR 0747). */
export interface StudioReachBridge {
  /** Turn a channel pairing on or off. */
  channel(agentId: string, pairingId: string, active: boolean): Promise<StudioChannel>;
  /** Unpair a channel; endue AI revokes its bot token. */
  removeChannel(agentId: string, pairingId: string): Promise<void>;
  /** Issue a key that calls only this agent; its secret is answered this once. */
  createKey(agentId: string, name: string, expiresInDays?: number): Promise<StudioKeysCreateResult>;
  /** Revoke one of the agent's own keys. */
  revokeKey(agentId: string, keyId: string): Promise<void>;
}

/** One change to a document beyond its text: used in answers or not, or archived or restored. */
export type StudioDocumentChange = { enabled: boolean } | { archived: boolean };

/** An agent's documents as the window's inspector reads and changes them (ADR 0746). */
export interface StudioKnowledgeBridge {
  list(agentId: string): Promise<StudioDocument[]>;
  add(agentId: string, title: string, content: string): Promise<void>;
  /** Save a document's text as a new version, at the version read. */
  save(
    agentId: string,
    documentId: string,
    title: string,
    content: string,
    version: number,
  ): Promise<void>;
  update(
    agentId: string,
    documentId: string,
    change: StudioDocumentChange,
    version: number,
  ): Promise<StudioDocument>;
  remove(agentId: string, documentId: string, version: number): Promise<void>;
  /** One version's title and text. */
  read(agentId: string, documentId: string, versionId: string): Promise<StudioKnowledgeReadResult>;
}

/** What an agent reaches, changed in its window's inspector (ADR 0745). */
export interface StudioResourcesBridge {
  /** Turn a connection on the agent on or off. */
  connector(agentId: string, bindingId: string, enabled: boolean): Promise<StudioConnector>;
  /** Take a connection off the agent; the person keeps it. */
  removeConnector(agentId: string, bindingId: string): Promise<void>;
  /** The person's connections to services. */
  connections(): Promise<StudioConnection[]>;
  /** Bind one of the person's connections to the agent. */
  addConnector(agentId: string, connectionId: string): Promise<StudioConnector>;
  /** Make an attached device the default of its kind. */
  defaultDevice(agentId: string, deviceId: string): Promise<StudioDevice>;
  /** Detach a device from the agent; endue OS keeps it. */
  removeDevice(agentId: string, deviceId: string): Promise<void>;
}

/** What an agent can do, changed in its window's inspector (ADR 0744). */
export interface StudioAbilitiesBridge {
  /** Turn a trait on or off; its settings stay as they were. */
  trait(agentId: string, key: StudioTraitKey, enabled: boolean): Promise<StudioTrait>;
  /** Turn a skill on the agent on or off. */
  skill(agentId: string, bindingId: string, enabled: boolean): Promise<StudioSkill>;
  /** Take a skill off the agent; the person keeps it installed. */
  removeSkill(agentId: string, bindingId: string): Promise<void>;
  /** The person's installed skills. */
  installed(): Promise<StudioInstalledSkill[]>;
  /** Bind one of the person's installed skills to the agent. */
  addSkill(agentId: string, skillId: string): Promise<StudioSkill>;
}

/** A memory added by hand: its kind, words, a key for a fact or a rule, and its pin. */
export type StudioMemoryDraft = Omit<StudioMemoriesCreateParams, "agentId" | "scope">;

/** One change to a memory: its words, its pin, or put away or brought back. */
export type StudioMemoryChange = { text: string } | { pinned: boolean } | { archived: boolean };

/** An agent's memory as the window's inspector reads and changes it (ADR 0743). */
export interface StudioMemoryBridge {
  /** A page of memories, the newest first, matching `query` when given. */
  list(agentId: string, query?: string, page?: number): Promise<StudioMemoriesListResult>;
  create(agentId: string, draft: StudioMemoryDraft): Promise<StudioMemoryItem>;
  update(agentId: string, memoryId: string, change: StudioMemoryChange): Promise<StudioMemoryItem>;
  remove(agentId: string, memoryId: string): Promise<void>;
  /** Move a promise on. */
  transition(
    agentId: string,
    memoryId: string,
    status: StudioCommitmentStatus,
  ): Promise<StudioMemoryItem>;
}

/** A delegated task as the core keeps it (brain.delegations.*, ADR 0507). */
export type KeptTask = import("@endue-ai/bridge").BrainDelegationTask;

/** A turn a stopped desk cut short: what it was asked and the steps it had taken. */
export interface CutTurn {
  turnId: string;
  asked: string;
  done: string[];
}

export interface KeptWork {
  save(tasks: readonly KeptTask[]): Promise<void>;
  /** A page of tasks, newest batch first; `next` is the offset of the following page. */
  list(offset?: number): Promise<{ tasks: KeptTask[]; next?: number }>;
  /** Remove finished batches; how many tasks went. */
  clear(): Promise<number>;
  /** The current conversation's cut turn, when its last line is one. */
  cutTurn(): Promise<CutTurn | null>;
}

export interface ShellBridge {
  voice?: import("../eris/local-voice").ErisVoiceHost;
  /** Her hearing model where the system has no recogniser: Windows and Linux (ADR 0546). */
  hearing?: import("../eris/hearing-model").ErisHearingHost;
  /** The voice check's speaker model, downloaded only after a yes in Settings (ADR 0613). */
  speakerModel?: import("../eris/voice-print").SpeakerModelHost;
  /** The model that hears when a line has ended, taken by the desk on its own (ADR 0880, ADR 0882). */
  lineEndModel?: import("../eris/kept-model").KeptModelHost;
  /** The model Eris finds memories by meaning with, taken once there is enough to find (ADR 0994). */
  meaningModel?: import("../eris/kept-model").KeptModelHost;
  /**
   * Hands-free use (voice.hear, ADR 0444): every heard line goes to it while the person has
   * Listening on. Hosts without a computer to act on leave it out.
   */
  handsFree?: import("../eris/talk").HandsFree;
  /**
   * Her line read by the desk's decision model while the person still says it (brain.foresee,
   * ADR 0800), and told of as it begins, said or typed (ADR 0982). Hosts without a core leave it out.
   */
  foresee?: import("../eris/foresee").ForeseeHost;
  /**
   * Her HUD over other apps (ADR 0604): what her spoken turn does, shown while the person works
   * elsewhere. Hosts without windows over other apps leave it out.
   */
  hud?: import("../eris/hud").HudHost;
  /**
   * Her threads that leave the desk (ADR 0790): the shell draws them on to windows popped out of it
   * and other apps' windows over other apps. Hosts without windows over other apps leave it out.
   */
  threads?: import("../eris/outside-threads").OutsideHost;
  /**
   * Hand gestures in front of the camera (hands.*, ADR 0510): tracking and the system pointer.
   * Hosts without a camera or a core leave it out, and Settings › Hand gestures does nothing.
   */
  hands?: import("../hands/types").HandsHost;
  /** Whether the screen is locked: now, then on each change; hosts that cannot tell leave it out. */
  screen?: { locked(listener: (locked: boolean) => void): () => void };
  /** The local name collected during first run; hosts without user information may omit this. */
  user?: { info(): Promise<{ name?: string }> };
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
  };
  perm: {
    /** Ask the user for a scope ("fs.read:~/Documents", "calendar", "mail", "mic"). */
    request(scope: string): Promise<boolean>;
  };
  audio: {
    /** Band energies right now, before smoothing. Silent bands are 0. */
    levels(): AudioLevels;
    /**
     * Capture the microphone as the runtime (audio.capture, ADR 0245): `onFrame` hears every 20 ms
     * frame until `stop`, and `onEnded` once if the capture ends first (the person stopped it, the
     * device went). With `transcribe`, the core's on-device recogniser turns it into words
     * (ADR 0406): `onHeard` hears the words so far, then the final words once it stops. Null when
     * the person or the OS refuses the microphone, or there is none; with `transcribe`, `unheard`
     * when nothing here recognises the language and `speech-refused` when the OS refuses
     * recognition (no microphone opens for either). Hosts without a core leave it out.
     */
    capture?(
      onFrame: (frame: CaptureFrame) => void,
      onEnded?: () => void,
      options?: CaptureOptions,
    ): Promise<MicCapture | "unheard" | "speech-refused" | "unlearned" | null>;
    /**
     * Hear the captures in force, whoever started them: the list now, then on every change;
     * returns the unsubscribe.
     */
    captures?(listener: (captures: readonly CaptureInForce[]) => void): () => void;
    /**
     * Her name, where the desk has a wake engine; with it, a `wakeWord` capture answers
     * `unlearned` until a saying is learned.
     */
    wake?: WakeWord;
    /** The person's voice, learned on this computer (audio.speaker.*, ADR 0613). */
    speaker?: import("../eris/voice-print").VoicePrint;
    /** How likely the person's line is complete, heard on this computer (audio.turn.check, ADR 0880). */
    lineEnd?: import("../eris/line-end-model").LineEndEar;
    /** Stop any capture, for the person (the rail's microphone). */
    stopCapture?(captureId: string): Promise<void>;
    /** Her voice through the desk's own output (audio.play, ADR 0610), where the host has a core. */
    out?: import("../eris/voice-out").VoiceOutHost;
  };
  brain: {
    status(): Promise<BrainStatus>;
    /** Choose Eris's brain; answers the status once the desk switched. */
    use(brain: BrainName): Promise<BrainStatus>;
    /**
     * The models of the brains that have one (ADR 0296, ADR 0884): the local brain's Ollama model,
     * Claude Code's and endue AI's (empty: their own default). Hosts that cannot change them leave
     * it out.
     */
    models?: {
      get(): Promise<{ local: string; claude: string; endue: string }>;
      set(brain: "local" | "claude" | "endue", model: string): Promise<void>;
    };
    /**
     * One turn of Eris's loop: its hand-offs reach `onStep` as they happen, then the reply. `desk`
     * is what the person sees as they say it (ADR 0109), so Eris knows which app it is for;
     * `attachments`, what the person hands her with the line (ED-12, ADR 0485).
     */
    say(
      text: string,
      onStep?: (step: BrainStep) => void,
      desk?: BrainDesk,
      turn?: BrainTurnHooks,
      attachments?: readonly BrainAttachment[],
    ): Promise<BrainReply>;
    /**
     * Stop a turn this desk started (FT-06): it calls nothing more, its local agent runs stop, and
     * it ends as `stopped`. False when the turn had already ended. Hosts without it leave it out.
     */
    stop?(turnId: string): Promise<boolean>;
    /**
     * What the core keeps of Eris's work across restarts (ADR 0507): her delegated tasks
     * (brain.delegations.*) and the turn a stopped desk cut short. Hosts without a core leave it out.
     */
    kept?: KeptWork;
  };
  /**
   * Pictures of windows for a sweep's snapshot, and a place to keep them (ADR 0296): `window` is an
   * app surface's last frame (ui.surface.snapshot), `save` writes a PNG (base64) under
   * ~/.desk/snapshots and answers its path. Hosts without a compositor leave it out.
   */
  snapshots?: {
    window(
      app: string,
      surface?: string,
    ): Promise<{ image: string; width: number; height: number } | null>;
    save(name: string, png: string): Promise<string>;
  };
  /** The endue ID the brain thinks with (ADR 0089); hosts without one leave it out. */
  account?: {
    status(): Promise<AccountStatus>;
    /** Start signing in, on endue ID's sign-up page for `sign-up`; under way, open the page again. */
    signIn(screen?: "sign-in" | "sign-up"): Promise<AccountStatus>;
    signOut(): Promise<AccountStatus>;
    /** Hear every change, a sign-in finishing in the browser among them; returns the unsubscribe. */
    onChange(listener: (status: AccountStatus) => void): () => void;
  };
  /** The agent programs on this computer (ADR 0110); hosts without a core leave it out. */
  localAgents?: LocalAgentsBridge;
  /** The person's endue AI agents and spaces (ADR 0129); hosts without a core leave it out. */
  studio?: StudioShellBridge;
  /** The agent directory of specs/brain/v0, which endue AI serves from its agent and A2A APIs. */
  agents: {
    list(query?: AgentQuery): Promise<AgentList>;
    card(agentId: string): Promise<AgentCard>;
  };
  spaces: {
    list(): Promise<SpaceList>;
  };
  a2a: {
    tasks(query?: TaskQuery): Promise<A2ATaskList>;
  };
}
