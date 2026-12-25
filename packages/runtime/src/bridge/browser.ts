import { BridgeCallError, type BridgeMethod, StubError } from "@endue-ai/bridge";
import { SAMPLE_WORDS, type ScriptedWord, scriptedMic } from "./browser-mic";
import { type Errand, type HeldTurn, turnsOf } from "./browser-turns";
import { agentCard, type Directory, listAgents, listTasks, sampleDirectory } from "./directory";
import userHello from "./envelopes/user-hello.json";
import { type LocalStub, type LocalStubOptions, localAgentsStub } from "./local-agents";
import type { StudioStub } from "./studio";
import { fixtureCommunity } from "./studio-community";
import { fixtureDocuments } from "./studio-documents";
import { fixtureProjects } from "./studio-projects";
import { routineCalls } from "./studio-routines";
import { type ThreadStub, threadStub } from "./studio-thread";
import { fixtureWork } from "./studio-work";
import type {
  AccountStatus,
  AudioLevels,
  Bands,
  BrainStatus,
  BrainStep,
  ShellBridge,
  StudioShellBridge,
  WordTime,
} from "./types";

/** A recorded band envelope: one nine-band frame every `frameMs`. */
export interface Envelope {
  frameMs: number;
  frames: number[][];
}

export interface BrowserBridgeOptions {
  /** Time source for the fake audio; the shell passes its injected clock's `now`. */
  now: () => number;
  /** Defaults to `window.localStorage` when present, else memory. */
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** What `perm.request` answers; default: grant everything. */
  grant?: (scope: string) => boolean;
  brain?: BrainStatus;
  /** Wall-clock time the sample directory's timestamps are relative to (default: now). */
  epoch?: number;
  /**
   * The errands Eris runs for a line before she answers (ADR 0089), or undefined for none; the
   * default sends a line about mail to the mail app (`sampleErrand`).
   */
  errand?: Errand;
  /**
   * The agent programs on this computer (ADR 0110): fixture ones when given (the dev page), none
   * otherwise, so the shell fixtures keep their agent bar.
   */
  localAgents?: Partial<Omit<LocalStubOptions, "epoch">>;
  /**
   * The person's endue agents and spaces (ADR 0129): the studio stub the apps' core uses too,
   * answering the shell once its account signs in; none otherwise, so the agent bar keeps the
   * agent directory.
   */
  studio?: StudioStub;
  /** What the stub microphone's recogniser hears (`browser-mic.ts`); default `SAMPLE_WORDS`. */
  heard?: readonly ScriptedWord[];
}

/** The stub plus the knobs tests and the dev page turn. */
export interface BrowserBridge extends ShellBridge {
  account: NonNullable<ShellBridge["account"]>;
  localAgents?: LocalStub;
  fake: {
    /** The endue.ai pages the shell opened (studio.open), oldest first. */
    opened: string[];
    /** Replay `envelope` as the user's microphone (or Eris's voice) from `at` (default now). */
    play(source: keyof AudioLevels, envelope: Envelope, at?: number): void;
    stop(source?: keyof AudioLevels): void;
    requests: string[];
    /** The agent directory behind agents, spaces and a2a; tests edit it in place. */
    directory: Directory;
    /** Finish a sign-in under way, as the person would in the browser: Ada Lovelace's profile. */
    approveSignIn(): void;
    /** Put the account in any state, as account.changed would (a failure with its reason, say). */
    setAccount(status: AccountStatus): void;
    /** What the stub microphone's recogniser hears from the next capture on; [] for nothing. */
    hear(words: readonly ScriptedWord[]): void;
    /** Hold Eris's next turn open, for the test to drive it (`turn`) or the person to stop it. */
    holdTurn(): void;
    /** The turn held open now. */
    turn(): HeldTurn | undefined;
    /** The agents' conversations (ADR 0411): their messages, and a run a test holds open. */
    thread: ThreadStub;
  };
}

/** endue ID's device page, as the platform names it. */
export const DEVICE_PAGE = "https://auth.endue.ai/realms/endue/device";
/** The profile the stub signs in with. */
export const SAMPLE_PROFILE = { displayName: "Ada Lovelace", email: "ada@example.com" } as const;

/** The stub's sign-in under way on `screen`'s page (sign-up adds the hint the core adds). */
function stubSignIn(screen: "sign-in" | "sign-up"): NonNullable<AccountStatus["signIn"]> {
  const page = `${DEVICE_PAGE}?user_code=WDJB-MJHT`;
  return {
    userCode: "WDJB-MJHT",
    verificationUri: DEVICE_PAGE,
    verificationUriComplete: screen === "sign-up" ? `${page}&prompt=create` : page,
    screen,
  };
}

/** A line about mail goes to the mail app's latest-mail tool and comes back with two messages. */
export function sampleErrand(text: string): { steps: BrainStep[]; reply: string } | undefined {
  if (!/\bmail\b|메일|편지/i.test(text)) return undefined;
  const call = {
    callId: "call-mail",
    command: "endue.mail.latest",
    provider: "endue.mail",
    title: "Latest mail",
  };
  return {
    steps: [
      { kind: "tool", ...call },
      { kind: "tool-result", ...call, ok: true },
    ],
    reply: "You have 2 new messages. The newest is from Mina: Lunch today?",
  };
}

const SILENT: Bands = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PREFIX = "desk.shell.";

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
}

/** Sample an envelope at `t` ms after its start, linearly between frames; silent outside it. */
export function sampleEnvelope(envelope: Envelope, t: number): Bands {
  if (t < 0) return SILENT;
  const position = t / envelope.frameMs;
  const i = Math.floor(position);
  const a = envelope.frames[i];
  if (!a) return SILENT;
  const b = envelope.frames[i + 1] ?? a;
  const f = position - i;
  return a.map((v, k) => v + ((b[k] ?? v) - v) * f);
}

/** Split a reply into word timestamps proportional to letters, as a voice without timestamps would. */
export function wordTimes(text: string, msPerChar = 55): WordTime[] {
  const out: WordTime[] = [];
  let chars = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    out.push({ word, at: chars * msPerChar });
    chars += word.length + 1;
  }
  return out;
}

/** studio.* as the shell calls it, answered by the studio stub as the runtime (`desk`). */
function studioShell(
  stub: StudioStub,
  opened: string[],
  thread: ThreadStub,
  account: () => string,
): StudioShellBridge {
  const scope = { permission: "studio:manage" } as const;
  const on = <M extends keyof StudioStub["handlers"]>(method: M) => {
    const handler = stub.handlers[method];
    if (!handler) throw new Error(`the studio stub has no ${method}`);
    // A refusal reaches the shell as the core's does, with its method and its code in its words.
    return (async (params: never, caller?: string) => {
      try {
        return await (handler as (params: never, caller?: string) => unknown)(params, caller);
      } catch (error) {
        if (error instanceof StubError) throw new BridgeCallError(method as BridgeMethod, error);
        throw error;
      }
    }) as unknown as typeof handler;
  };
  return {
    agents: async () => (await on("studio.agents.list")({ scope }, "desk")).agents,
    conversations: async () =>
      (await on("studio.conversations.list")({ limit: 50, scope }, "desk")).conversations,
    facets: async (agentId) => on("studio.agents.facets")({ agentId, scope }, "desk"),
    picture: async (agentId) => on("studio.agents.picture")({ agentId, scope }, "desk"),
    work: fixtureWork(async (spaceId) => {
      await on("studio.spaces.get")({ spaceId, scope }, "desk");
    }, account),
    projects: fixtureProjects(async (spaceId) => {
      await on("studio.spaces.get")({ spaceId, scope }, "desk");
    }),
    community: fixtureCommunity(async (spaceId) => {
      await on("studio.spaces.get")({ spaceId, scope }, "desk");
    }),
    documents: fixtureDocuments(
      (spaceId) => {
        on("studio.spaces.get")({ spaceId, scope }, "desk");
      },
      () => new Date().toISOString(),
    ),
    spaces: async (archived) =>
      (await on("studio.spaces.list")({ ...(archived && { archived }), scope }, "desk")).spaces,
    updateSpace: async (spaceId, expectedRevision, name, goal) =>
      (await on("studio.spaces.update")({ spaceId, expectedRevision, name, goal, scope }, "desk"))
        .space,
    setSpaceArchived: async (spaceId, archived) =>
      archived
        ? (await on("studio.spaces.archive")({ spaceId, scope }, "desk")).space
        : (await on("studio.spaces.restore")({ spaceId, scope }, "desk")).space,
    createSpace: async (draft) =>
      (await on("studio.spaces.create")({ ...draft, scope }, "desk")).space,
    space: async (spaceId) => on("studio.spaces.get")({ spaceId, scope }, "desk"),
    ask: async (question) => on("studio.chat.ask")({ ...question, scope }, "desk"),
    thread: thread.bridge,
    side: {
      topics: async (agentId) =>
        (await on("studio.topics.list")({ agentId, scope }, "desk")).topics,
      threads: async (agentId, topicId) =>
        (await on("studio.conversations.list")({ agentId, topicId, limit: 50, scope }, "desk"))
          .conversations,
      routines: async (agentId) =>
        on("studio.routines.list")({ agentId, limit: 50, scope }, "desk"),
      section: async (agentId, section) =>
        on("studio.conversations.list")({ agentId, section, limit: 20, scope }, "desk"),
      createTopic: async (agentId, name) =>
        (await on("studio.topics.create")({ agentId, name, scope }, "desk")).topic,
      async update(conversationId, change) {
        await on("studio.conversations.update")({ conversationId, ...change, scope }, "desk");
      },
      ...routineCalls(stub.handlers, scope),
    },
    edit: {
      update: async (agentId, change) =>
        (await on("studio.agents.update")({ agentId, ...change, scope }, "desk")).agent,
      prompt: async (agentId, change) =>
        (await on("studio.agents.prompt.update")({ agentId, ...change, scope }, "desk")).prompt,
      models: async (agentId) => (await thread.bridge.models?.(agentId)) ?? { models: [] },
      status: async (agentId, status) =>
        (await on("studio.agents.setStatus")({ agentId, status, scope }, "desk")).agent,
      async remove(agentId) {
        await on("studio.agents.remove")({ agentId, scope }, "desk");
      },
      abilities: {
        trait: async (agentId, key, enabled) =>
          (await on("studio.agents.trait")({ agentId, key, enabled, scope }, "desk")).trait,
        skill: async (agentId, bindingId, enabled) =>
          (await on("studio.skills.update")({ agentId, bindingId, enabled, scope }, "desk")).skill,
        async removeSkill(agentId, bindingId) {
          await on("studio.skills.remove")({ agentId, bindingId, scope }, "desk");
        },
        installed: async () => (await on("studio.skills.installed")({ scope }, "desk")).skills,
        addSkill: async (agentId, skillId) =>
          (await on("studio.skills.add")({ agentId, skillId, scope }, "desk")).skill,
      },
      resources: {
        connector: async (agentId, bindingId, enabled) =>
          (await on("studio.connectors.update")({ agentId, bindingId, enabled, scope }, "desk"))
            .connector,
        async removeConnector(agentId, bindingId) {
          await on("studio.connectors.remove")({ agentId, bindingId, scope }, "desk");
        },
        connections: async () =>
          (await on("studio.connections.list")({ scope }, "desk")).connections,
        addConnector: async (agentId, connectionId) =>
          (await on("studio.connectors.add")({ agentId, connectionId, scope }, "desk")).connector,
        defaultDevice: async (agentId, deviceId) =>
          (await on("studio.devices.default")({ agentId, deviceId, scope }, "desk")).device,
        async removeDevice(agentId, deviceId) {
          await on("studio.devices.remove")({ agentId, deviceId, scope }, "desk");
        },
      },
      knowledge: {
        list: async (agentId) =>
          (await on("studio.knowledge.list")({ agentId, scope }, "desk")).documents,
        async add(agentId, title, content) {
          await on("studio.knowledge.add")({ agentId, title, content, scope }, "desk");
        },
        async save(agentId, documentId, title, content, version) {
          await on("studio.knowledge.save")(
            { agentId, documentId, title, content, version, scope },
            "desk",
          );
        },
        update: async (agentId, documentId, change, version) =>
          (
            await on("studio.knowledge.update")(
              { agentId, documentId, ...change, version, scope },
              "desk",
            )
          ).document,
        async remove(agentId, documentId, version) {
          await on("studio.knowledge.remove")({ agentId, documentId, version, scope }, "desk");
        },
        read: async (agentId, documentId, versionId) =>
          on("studio.knowledge.read")({ agentId, documentId, versionId, scope }, "desk"),
      },
      sheet: {
        outputs: async (agentId, page) =>
          on("studio.outputs.list")({ agentId, ...(page ? { page } : {}), scope }, "desk"),
        wallpaper: async (agentId, wallpaper) =>
          (await on("studio.agents.wallpaper")({ agentId, wallpaper, scope }, "desk")).theme,
      },
      reach: {
        channel: async (agentId, pairingId, active) =>
          (await on("studio.channels.update")({ agentId, pairingId, active, scope }, "desk"))
            .channel,
        async removeChannel(agentId, pairingId) {
          await on("studio.channels.remove")({ agentId, pairingId, scope }, "desk");
        },
        createKey: async (agentId, name, expiresInDays) =>
          on("studio.keys.create")(
            { agentId, name, ...(expiresInDays ? { expiresInDays } : {}), scope },
            "desk",
          ),
        async revokeKey(agentId, keyId) {
          await on("studio.keys.revoke")({ agentId, keyId, scope }, "desk");
        },
      },
      memories: {
        list: async (agentId, query, page) =>
          on("studio.memories.list")(
            { agentId, ...(query ? { query } : {}), ...(page ? { page } : {}), limit: 100, scope },
            "desk",
          ),
        create: async (agentId, draft) =>
          (await on("studio.memories.create")({ agentId, ...draft, scope }, "desk")).memory,
        update: async (agentId, memoryId, change) =>
          (await on("studio.memories.update")({ agentId, memoryId, ...change, scope }, "desk"))
            .memory,
        async remove(agentId, memoryId) {
          await on("studio.memories.remove")({ agentId, memoryId, scope }, "desk");
        },
        transition: async (agentId, memoryId, status) =>
          (await on("studio.memories.transition")({ agentId, memoryId, status, scope }, "desk"))
            .memory,
      },
    },
    async open(url) {
      opened.push(url);
    },
  };
}

export function browserBridge(options: BrowserBridgeOptions): BrowserBridge {
  const store =
    options.storage ?? (typeof localStorage === "undefined" ? memoryStorage() : localStorage);
  const playing: Partial<Record<keyof AudioLevels, { envelope: Envelope; at: number }>> = {};
  const requests: string[] = [];
  let brain: BrainStatus = options.brain ?? { mode: "local", model: "llama-3.2-3b" };
  const directory = sampleDirectory(options.epoch ?? Date.now());
  let account: AccountStatus = { state: "signed-out" };
  let accountGeneration = 0;
  const accountListeners = new Set<(status: AccountStatus) => void>();
  const opened: string[] = [];
  const changed = (next: AccountStatus) => {
    accountGeneration++;
    account = next;
    // The core answers studio.* only while the account is signed in.
    options.studio?.setSignedIn(next.state === "signed-in");
    for (const listener of [...accountListeners]) listener(structuredClone(next));
  };
  // Answers are copies, as if they came over the wire.
  const wire = <T>(value: T): Promise<T> => Promise.resolve(structuredClone(value));

  const level = (source: keyof AudioLevels): Bands => {
    const p = playing[source];
    return p ? sampleEnvelope(p.envelope, options.now() - p.at) : SILENT;
  };

  let heard = options.heard;
  const mic = scriptedMic(
    options.now,
    () => userHello,
    sampleEnvelope,
    () => heard ?? SAMPLE_WORDS,
  );

  const local = options.localAgents
    ? localAgentsStub({ epoch: options.epoch ?? Date.now(), ...options.localAgents })
    : undefined;
  const wallNow = () => (options.epoch === undefined ? Date.now() : options.epoch + options.now());
  const thread = threadStub(options.studio?.conversations ?? [], wallNow);
  for (const c of options.studio?.side.threads ?? []) thread.seed(c);
  for (const c of options.studio?.side.others ?? []) thread.seed(c);
  const turns = turnsOf(options.errand ?? sampleErrand, (text) => wordTimes(text));

  return {
    ...(local ? { localAgents: local } : {}),
    ...(options.studio
      ? {
          studio: studioShell(
            options.studio,
            opened,
            thread,
            () => account.profile?.email ?? String(accountGeneration),
          ),
        }
      : {}),
    storage: {
      async get<T>(key: string) {
        const raw = store.getItem(PREFIX + key);
        return raw === null ? undefined : (JSON.parse(raw) as T);
      },
      async set(key, value) {
        store.setItem(PREFIX + key, JSON.stringify(value));
      },
    },
    perm: {
      async request(scope) {
        requests.push(scope);
        return options.grant ? options.grant(scope) : true;
      },
    },
    audio: {
      levels: () => {
        mic.pump();
        return { user: level("user"), eris: level("eris") };
      },
      capture: mic.capture,
    },
    brain: {
      async status() {
        return brain;
      },
      async use(chosen) {
        brain =
          chosen === "local"
            ? { mode: "local", model: "llama-3.2-3b", brain: chosen }
            : { mode: "cloud", credits: 1200, brain: chosen };
        return brain;
      },
      say: turns.say,
      stop: turns.stop,
    },
    account: {
      status: () => wire(account),
      // Under way, a sign-in keeps its code and takes the screen asked for, as the core's does.
      async signIn(screen = "sign-in") {
        changed({ state: "signing-in", signIn: stubSignIn(screen) });
        return structuredClone(account);
      },
      async signOut() {
        changed({ state: "signed-out" });
        return structuredClone(account);
      },
      onChange(listener) {
        accountListeners.add(listener);
        return () => accountListeners.delete(listener);
      },
    },
    agents: {
      list: async (query) => wire(listAgents(directory, query)),
      card: async (id) => wire(agentCard(directory, id)),
    },
    spaces: {
      list: async () => wire({ items: directory.spaces }),
    },
    a2a: {
      tasks: async (query) => wire(listTasks(directory, query)),
    },
    fake: {
      directory,
      opened,
      approveSignIn() {
        if (account.state === "signing-in")
          changed({ state: "signed-in", profile: { ...SAMPLE_PROFILE } });
      },
      setAccount: (status) => changed(structuredClone(status)),
      holdTurn: () => turns.hold(),
      thread,
      turn: () => turns.held(),
      hear(words) {
        heard = words;
      },
      play(source, envelope, at) {
        playing[source] = { envelope, at: at ?? options.now() };
      },
      stop(source) {
        if (source) delete playing[source];
        else for (const key of Object.keys(playing)) delete playing[key as keyof AudioLevels];
      },
      requests,
    },
  };
}
