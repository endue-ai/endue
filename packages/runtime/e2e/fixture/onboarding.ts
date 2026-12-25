// Test page: the built-in Eris and onboarding apps on the browser bridge stub. Never shipped.
//   ?apps=onboarding (default) | eris | both    which apps app.list returns
//   ?mic=grant (default) | deny | ask              how perm.request answers (ask: when the test
//                                                  calls window.__deskMic, as a person would)
//   ?name=<name>                                   a finished first run, as the core would remember one
//                                                  that still asked the person's name
//   ?done=1                                        a finished first run that asked no name (ADR 0997)
//   ?resume=<scene>                                an interrupted first run (with ?name, ?connect=a,b;
//                                                  &listening=1: the microphone was allowed)
//   ?brain=echo (default) | offline                how brain.say answers: like brain-echo, or offline
//   ?account=signed-out (default) | signed-in | none   the desk's endue ID; none serves no account.*
//   ?lang=en (default), ko, ja…                     the OS's language (desk.language's `system`, ADR 0250)
//   ?setup=found | none                             the desk serves "Start as suggested" (ADR 0809):
//                                                  Codex found, or nothing that takes work; what the
//                                                  first run asks of it is kept in window.__deskSetup
//   &devtools=<n>                                   with ?setup: the survey lacks the first n of
//                                                  Docker, Docker Studio, Database (#1845); else none
//   ?kept=hey | quiet                               with ?resume: the first run kept the card, with
//                                                  her name waking her or without
//   ?learn=heard (default) | once | miss | wait     how the desk hears each saying of her name
//                                                  (wait: it never answers, as before a saying)
// The account follows the account.changed events the tests emit, as the core's would. Every line said
// is kept in the current conversation, and its echo once it completes, as the core keeps them
// (brain.conversations.*, ADR 0506).
import {
  type AccountStatus,
  type AppInfo,
  type AppManifest,
  type BrainConversation,
  type BrainConversationLine,
  type BrainTurnKind,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  resolveLanguage,
  type StubHandlers,
} from "@endue-ai/bridge";
import "../../src/desk.css";
import { openApps } from "../../src/frames/testing";
import { createRuntime, ManualClock } from "../../src/index";

const root = document.getElementById("desk");
if (!root) throw new Error("no #desk element");
const query = new URLSearchParams(window.location.search);

const app = (manifest: AppManifest): AppInfo => ({
  id: manifest.id,
  status: "ready",
  enabled: true,
  builtIn: true,
  revision: 1,
  manifest,
});
const eris = app({
  id: "endue.eris",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  messages: "messages",
  permissions: [{ permission: "brain:converse" }],
  surfaces: [{ id: "main", title: "Eris", placement: "right" }],
});
const onboarding = app({
  id: "endue.onboarding",
  version: "0.2.0",
  kind: "ui",
  entry: "ui/index.html",
  messages: "messages",
  permissions: [
    { permission: "audio:capture" },
    { permission: "brain:converse" },
    { permission: "account:manage" },
    {
      permission: "cmd:invoke",
      ids: ["desk.setup.survey", "desk.setup.apply", "desk.setup.finish"],
    },
  ],
  surfaces: [{ id: "main", title: "Welcome", placement: "overlay" }],
});
const which = query.get("apps") ?? "onboarding";
const apps = which === "eris" ? [eris] : which === "both" ? [eris, onboarding] : [onboarding];

const store: Record<string, unknown> = {};
const name = query.get("name");
const resume = query.get("resume");
if (resume) {
  store["first-run"] = {
    done: false,
    scene: resume,
    ...(name ? { name } : {}),
    listening: query.get("listening") === "1",
    micAsked: true,
    connections: query.get("connect")?.split(",") ?? [],
    skipped: false,
    region: true,
    ...(query.get("kept") ? { setup: { hey: query.get("kept") === "hey" } } : {}),
  };
} else if (name) store["first-run"] = { done: true, name };
else if (query.get("done") === "1") store["first-run"] = { done: true };
window.__deskStore = store;

const OFFLINE =
  "I can't reach endue right now. Check your connection, and I'll pick up where we left off.";
let turns = 0;

/** The conversations the core keeps, in memory: each line said, and its echo once it completed. */
interface Kept {
  id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  lines: BrainConversationLine[];
}
let kept: Kept[] = [];
let current: string | undefined;
let ticks = 0;
/** Each change a minute after the last, from 11 December 2026: newest first is the order said. */
const stamp = () => new Date(Date.UTC(2026, 11, 11, 9) + ++ticks * 60_000).toISOString();
function start(): Kept {
  const at = stamp();
  const conversation = {
    id: `c-${kept.length + 1}`,
    title: "",
    startedAt: at,
    updatedAt: at,
    lines: [],
  };
  kept.push(conversation);
  current = conversation.id;
  return conversation;
}
function keep(kind: "person" | "eris", text: string, turnId: string): void {
  const into = kept.find((c) => c.id === current) ?? start();
  const at = stamp();
  if (!into.title && kind === "person") into.title = text.split("\n")[0]?.slice(0, 80) ?? "";
  into.lines.push({ at, kind, text, turnId });
  into.updatedAt = at;
}
const described = (c: Kept, match?: string): BrainConversation => ({
  conversationId: c.id,
  title: c.title,
  startedAt: c.startedAt,
  updatedAt: c.updatedAt,
  lines: c.lines.length,
  ...(c.id === current ? { current: true } : {}),
  ...(match ? { match } : {}),
});
const found = (id: string) => {
  const c = kept.find((k) => k.id === id);
  if (!c) throw new Error(`no conversation ${id}`);
  return c;
};
const conversationHandlers: StubHandlers = {
  "brain.conversations.list": ({ query: words, offset = 0, limit = 50 }) => {
    const q = words?.toLowerCase();
    const newest = [...kept].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const listed = newest.flatMap((c) => {
      if (!q) return [described(c)];
      const line = [c.title, ...c.lines.map((l) => l.text ?? "")].find((t) =>
        t.toLowerCase().includes(q),
      );
      return line ? [described(c, line)] : [];
    });
    const next = offset + limit < listed.length ? offset + limit : undefined;
    return { conversations: listed.slice(offset, offset + limit), ...(next ? { next } : {}) };
  },
  "brain.conversations.get": ({ conversationId }) => {
    const c = found(conversationId);
    return { conversation: described(c), lines: c.lines };
  },
  "brain.conversations.resume": ({ conversationId }) => {
    current = found(conversationId).id;
    return { conversation: described(found(current)), continued: false };
  },
  "brain.conversations.new": () => ({ conversation: described(start()) }),
  "brain.conversations.delete": ({ conversationId }) => {
    found(conversationId);
    kept = kept.filter((c) => c.id !== conversationId);
    if (current === conversationId) current = undefined;
    return {};
  },
  "brain.conversations.export": ({ conversationId, format }) => {
    const c = found(conversationId);
    const text = c.lines.map((l) => `${l.kind}: ${l.text}`).join("\n");
    return {
      text: `# ${c.title}\n\n${text}\n`,
      fileName: `${c.id}.${format === "json" ? "json" : "md"}`,
    };
  },
};

/** Answer like brain-echo on the page clock: started at 50 ms, a word every 50 ms, then completed. */
function brainSay(text: string): { turnId: string } {
  turns += 1;
  const turnId = `t${turns}`;
  keep("person", text, turnId);
  const turn = (at: number, kind: BrainTurnKind, said?: string) =>
    setTimeout(
      () =>
        stub.emit({
          event: "brain.turn",
          data: { turnId, kind, ...(said === undefined ? {} : { text: said }) },
        }),
      at,
    );
  if (query.get("brain") === "offline") {
    turn(10, "offline", OFFLINE);
  } else {
    const words = text.match(/\S+\s*/g) ?? [];
    turn(50, "started");
    for (const [i, word] of words.entries()) turn(100 + i * 50, "delta", word);
    turn(100 + words.length * 50, "completed");
    setTimeout(() => keep("eris", text, turnId), 100 + words.length * 50);
  }
  return { turnId };
}

const PAGE = "https://auth.endue.ai/realms/endue/device";
const signedIn: AccountStatus = {
  state: "signed-in",
  profile: { displayName: "Ada Lovelace", email: "ada@example.com" },
};
let account: AccountStatus =
  query.get("account") === "signed-in" ? signedIn : { state: "signed-out" };
const changed = (next: AccountStatus) => {
  account = next;
  // Addressed to the holders of account:manage, as the app delivers the core's (events.rs).
  const event = {
    event: "account.changed" as const,
    data: next,
    to: ["desk", "endue.onboarding"],
  };
  queueMicrotask(() => stub.emit(event as BridgeEvent));
  return next;
};
/** account.* as the core answers it (ADR 0111): a code on endue ID's page, then what tests emit. */
const accountHandlers: StubHandlers = {
  "account.status": () => account,
  "account.signIn": ({ screen }) => {
    if (account.state === "signing-in" && account.signIn) {
      return changed({ ...account, signIn: { ...account.signIn, screen: screen ?? "sign-in" } });
    }
    const complete = `${PAGE}?user_code=WDJB-MJHT${screen === "sign-up" ? "&prompt=create" : ""}`;
    const signIn = {
      userCode: "WDJB-MJHT",
      verificationUri: PAGE,
      verificationUriComplete: complete,
      screen: screen ?? "sign-in",
      expiresAt: "2026-11-07T10:10:00Z",
    };
    return changed({ state: "signing-in", signIn });
  },
  "account.signOut": () => changed({ state: "signed-out" }),
};

// "Start as suggested" (ADR 0809), as the desk's shell serves it: what it found, and each ask, kept
// in window.__deskSetup. The three commands answer at once, as the core relays the desk's answer.
const setup = query.get("setup");
const DEVTOOLS = ["Docker", "Docker Studio", "Database"];
const asked: [string, unknown][] = [];
const setupAnswers: Record<string, (args: unknown) => unknown> = {
  "desk.setup.survey": () => ({
    agents: setup === "found" ? ["codex"] : [],
    servers: [],
    hey: { can: true, on: false },
    login: { can: true, on: false },
    briefing: { on: true, at: "07:00" },
    access: [],
    // The permissions the walk after the first run would go through (ADR 0813).
    walk: setup === "found" ? ["accessibility", "screenRecording", "calendar"] : [],
    // The developer tools the desk lacks (#1845): none without &devtools=<n>.
    devtools: DEVTOOLS.slice(0, Number(query.get("devtools")) || 0),
  }),
  "desk.setup.apply": (args) => {
    asked.push(["apply", args]);
    return args;
  },
  "desk.setup.finish": () => {
    asked.push(["finish", undefined]);
    return { hey: true };
  },
  "desk.setup.learn": () => {
    asked.push(["learn", undefined]);
    if (query.get("learn") === "miss") return { heard: false };
    if (query.get("learn") === "wait") return new Promise(() => {});
    if (query.get("learn") === "once" && sayings > 0) return { heard: false };
    sayings = Math.min(3, sayings + 1);
    return { heard: true, sayings };
  },
};
let sayings = 0;
let invocations = 0;
const setupHandlers: StubHandlers = {
  "cmd.invoke": ({ id, args }, caller) => {
    const answer = setupAnswers[id];
    if (!answer) throw Object.assign(new Error(`no command ${id}`), { code: "not_found" });
    const invocationId = `setup-${++invocations}`;
    void Promise.resolve(answer(args)).then((result) => {
      const data = { invocationId, id, caller: caller ?? "desk", ok: true, result };
      stub.emit({ event: "cmd.answered", data } as BridgeEvent);
    });
    return { invocationId };
  },
};
if (setup) window.__deskSetup = asked;

const clock = new ManualClock();
const stub = browserStub({
  ...(setup ? setupHandlers : {}),
  ...(query.get("account") === "none" ? {} : accountHandlers),
  ...conversationHandlers,
  "perm.query": () => ({ grants: [] }),
  "app.list": () => ({ apps }),
  "perm.request": () => {
    if (query.get("mic") !== "ask") return { granted: query.get("mic") !== "deny" };
    return new Promise((answer) => {
      window.__deskMic = (granted) => answer({ granted });
    });
  },
  "store.get": ({ key }) => (key in store ? { value: store[key] } : {}),
  "store.set": ({ key, value }) => {
    store[key] = value;
    return {};
  },
  "brain.say": ({ text }) => brainSay(text),
});
stub.onEvent((event) => {
  if (event.event === "account.changed") account = event.data;
});
const runtime = createRuntime({
  root,
  bridge: new BridgeClient(stub),
  clock,
  platform: "other",
  // The OS's language as this page names it: English, as the specs read the first run, unless ?lang=ko.
  language: resolveLanguage(query.get("lang") ?? "en", []),
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub, commands: [] };

void openApps(runtime);
