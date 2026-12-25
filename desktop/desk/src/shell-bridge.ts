// The shell's host over the core: what mountDesk asks of its ShellBridge, answered with bridge calls
// as the runtime (`desk`). Audio levels are silent; the microphone is audio.capture (ADR 0245). A
// turn's tool steps (Eris's errands, ADR 0089) reach the shell as they happen; account.* is the
// desk's endue ID, agents.* the agent programs on this computer (ADR 0110), and studio.* the
// person's endue agents and spaces once signed in (ADR 0129, shell-studio.ts).
import type {
  A2ATaskList,
  AgentCard,
  AgentList,
  BrainAttachment,
  BrainDesk,
  BrainStatusResult,
  BrainTurnData,
  BridgeClient,
  AccountStatus as CoreAccount,
  Permission,
  SpaceList,
} from "@endue-ai/bridge";
import type {
  AccountStatus,
  BrainStatus,
  BrainStep,
  BrainTurnHooks,
  ShellBridge,
} from "@endue-ai/runtime";

import { keptWork } from "./shell-bridge-delegations";
import { nativeSpeakerModel, voicePrint } from "./shell-bridge-speaker";
import { keptModel, lineEndEar } from "./shell-bridge-turn";
import { microphone, voiceOut } from "./shell-bridge-voice";
import { MIC_WAKE, wakeWord } from "./shell-bridge-wake";
import { handsHost } from "./shell-hands";
import { localAgents } from "./shell-local-agents";
import { studioShell } from "./shell-studio";

type BrainReply = Awaited<ReturnType<ShellBridge["brain"]["say"]>>;

const SCOPE = { permission: "brain:converse" } as const;
/** The runtime's settings that name a brain's model (desk-core's brain_choice.rs). */
const BRAIN_MODEL_KEYS = {
  local: "brain.model",
  claude: "brain.claude-model",
  endue: "brain.endue-model",
} as const;
/** Where a sweep's snapshots go (ADR 0296). */
const SNAPSHOTS = "~/.desk/snapshots";
const ACCOUNT = { scope: { permission: "account:manage" } } as const;
/** The shell's keys in the runtime's store, apart from the runtime's own (session, profiles). */
const PREFIX = "shell.";
const SILENT = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);

/** What the shell's scopes ask the core for, and why; scopes with no permission behind them are null. */
function permissionOf(scope: string): { permission: Permission; reason: string } | null {
  if (scope === "mic") {
    return {
      permission: { permission: "audio:capture" },
      reason: "Eris listens when you talk to her.",
    };
  }
  if (scope === "mic.wake") {
    return { permission: MIC_WAKE, reason: "Eris listens for her name on this computer." };
  }
  const path = scope.startsWith("fs.read:")
    ? scope.slice("fs.read:".length).replace(/\/+$/, "")
    : "";
  if (!path) return null;
  return {
    permission: { permission: "fs:read", paths: [`${path}/**`] },
    reason: `Eris reads the files in ${path} when you ask about them.`,
  };
}

/** The runtime's BrainStatus from the core's: credits the brain does not report count as none. */
function statusOf(status: BrainStatusResult): BrainStatus {
  if (status.mode !== "cloud") return status;
  const { credits, brain, connection, answering, answeringConnection } = status;
  return {
    mode: "cloud",
    credits: credits ?? 0,
    ...(brain ? { brain } : {}),
    ...(connection ? { connection } : {}),
    ...(answering ? { answering } : {}),
    ...(answeringConnection ? { answeringConnection } : {}),
  };
}

/** A directory answer, which the bridge passes through as the brain contract's type. */
const passed = <T>(value: unknown) => value as T;

/** The runtime's AccountStatus from the core's: the same fields, without when the code expires. */
function accountOf(status: CoreAccount): AccountStatus {
  const { state, signIn, profile, problem, reason } = status;
  return {
    state,
    ...(signIn
      ? {
          signIn: {
            userCode: signIn.userCode,
            verificationUri: signIn.verificationUri,
            verificationUriComplete: signIn.verificationUriComplete,
            ...(signIn.screen ? { screen: signIn.screen } : {}),
          },
        }
      : {}),
    ...(profile ? { profile: { ...profile } } : {}),
    ...(problem ? { problem } : {}),
    ...(reason ? { reason } : {}),
  };
}

/** A tool step of the turn, as the shell draws it. */
function stepOf(data: BrainTurnData): BrainStep | undefined {
  if ((data.kind !== "tool" && data.kind !== "tool-result") || !data.tool) return undefined;
  const { callId, command, provider, title, ok, message, focus, gist } = data.tool;
  return {
    kind: data.kind,
    callId,
    command,
    provider,
    ...(title ? { title } : {}),
    ...(ok === undefined ? {} : { ok }),
    ...(message ? { message } : {}),
    ...(focus ? { focus } : {}),
    ...(gist ? { gist } : {}),
  };
}

/**
 * brain.say, with the desk the person sees when the runtime gives it (ADR 0109), then that turn's
 * brain.turn events until it completes or fails: one reply. On the way `turn` hears the turn's id,
 * her answer so far at each delta, and each approval of the turn's that waits for the person
 * (FT-06); `turn.after` names the turn the line follows (ADR 0779), and `turn.spoken` marks a line
 * said aloud, whose answer is heard (ADR 0881).
 */
function say(
  core: BridgeClient,
  text: string,
  onStep?: (step: BrainStep) => void,
  desk?: BrainDesk,
  turn?: BrainTurnHooks,
  attachments?: readonly BrainAttachment[],
): Promise<BrainReply> {
  return new Promise((resolve, reject) => {
    let turnId: string | undefined;
    let answer = "";
    let done = false;
    // Events can arrive before brain.say answers with the turn's id; they wait for it here.
    const early: BrainTurnData[] = [];
    const finish = (reply: BrainReply) => {
      done = true;
      off();
      resolve(reply);
    };
    const on = (data: BrainTurnData) => {
      if (done || data.turnId !== turnId) return;
      if (data.kind === "started") answer = "";
      else if (data.kind === "delta") {
        answer += data.text ?? "";
        turn?.answer?.(answer);
      } else if (data.kind === "completed") finish({ text: answer });
      else if (data.kind === "error")
        finish({ text: data.text ?? "", ...(data.reason ? { reason: data.reason } : {}) });
      else {
        const step = stepOf(data);
        if (step) onStep?.(step);
      }
      // offline and online: the core retries, and ends the turn with no_brain when none answers.
    };
    /** The approvals of this turn still open, by id. */
    const waiting = new Set<string>();
    const settled = (id: string) => {
      if (waiting.delete(id)) turn?.needs?.(id, false);
    };
    const off = core.onEvent((event) => {
      if (event.event === "perm.approval") {
        // The turn a call belongs to, also when it offers no task answer (ADR 0923).
        if (turnId === undefined || (event.data.turn ?? event.data.task) !== turnId) return;
        waiting.add(event.data.approvalId);
        turn?.needs?.(event.data.approvalId, true);
        return;
      }
      if (event.event === "perm.approval.done") return settled(event.data.approvalId);
      if (event.event === "perm.settled") return settled(event.data.id);
      if (event.event !== "brain.turn") return;
      if (turnId === undefined) early.push(event.data);
      else on(event.data);
    });
    const attached = attachments?.length ? { attachments: [...attachments] } : {};
    // A line said after a turn of hers waits for it and goes on in its session (ADR 0779).
    const after = turn?.after ? { after: turn.after } : {};
    const spoken = turn?.spoken ? { spoken: true } : {};
    const params = {
      text,
      ...(desk ? { desk } : {}),
      ...attached,
      ...after,
      ...spoken,
      scope: SCOPE,
    };
    core.call("brain.say", params).then(
      (result) => {
        turnId = result.turnId;
        turn?.started?.(result.turnId);
        for (const data of early.splice(0)) on(data);
      },
      (error: unknown) => {
        off();
        reject(error);
      },
    );
  });
}

/** agents.* as the runtime: every call under agents:manage, steps and imports as one listener. */
export function shellBridge(core: BridgeClient): ShellBridge {
  const status = async () => statusOf(await core.call("brain.status", { scope: SCOPE }));
  return {
    user: {
      async info() {
        const { value } = await core.call(
          "store.get",
          { key: "first-run" },
          { caller: "endue.onboarding" },
        );
        const name = (value as { name?: unknown } | undefined)?.name;
        return typeof name === "string" && name.trim() ? { name: name.trim().slice(0, 24) } : {};
      },
    },
    storage: {
      async get<T>(key: string) {
        const { value } = await core.call("store.get", { key: PREFIX + key });
        return value as T | undefined;
      },
      async set(key, value) {
        await core.call("store.set", { key: PREFIX + key, value });
      },
    },
    perm: {
      async request(scope) {
        const asked = permissionOf(scope);
        if (!asked) return false;
        const { granted } = await core.call("perm.request", asked);
        return granted;
      },
    },
    audio: {
      levels: () => ({ user: SILENT, eris: SILENT }),
      ...microphone(core),
      wake: wakeWord(core),
      speaker: voicePrint(core),
      lineEnd: lineEndEar(core),
      out: voiceOut(core),
    },
    // The voice check's speaker model, on the shell's private command (ADR 0613).
    speakerModel: nativeSpeakerModel(),
    // The models that hear when the person's line has ended (ADR 0880) and that find memories by
    // their meaning (ADR 0994), on the same command.
    lineEndModel: keptModel("turn"),
    meaningModel: keptModel("meaning"),
    // Hands-free use (ADR 0444): the core acts on the computer for each heard line.
    hands: handsHost(core),
    handsFree: {
      hear: (text, final, lang) => core.call("voice.hear", { text, final, lang }),
      // The numbered lists it offers, for her HUD (ADR 0604).
      onList: (listener) =>
        core.onEvent((event) => {
          if (event.event === "voice.list") listener(event.data.items);
        }),
    },
    // Her line read while the person says it (ADR 0800): the core asks the decision model. One that
    // only begins says no words, and nobody waits for what it opens (ADR 0982).
    foresee: {
      begin: () => void core.call("brain.foresee", {}).catch(() => undefined),
      ask: (text) => core.call("brain.foresee", { text }).then((result) => result.asked),
      onForeseen: (listener) =>
        core.onEvent((event) => {
          if (event.event === "brain.foreseen") listener(event.data.text, event.data.finished);
        }),
    },
    brain: {
      status,
      // The choice is the runtime's own setting, which the core reads every turn (ADR 0094).
      async use(brain) {
        await core.call("settings.set", { key: "brain.use", value: brain });
        return status();
      },
      // The local brain's model and Claude Code's, the runtime's settings too (ADR 0296).
      models: {
        async get() {
          const text = async (key: string) => {
            const { value } = await core
              .call("settings.get", { key })
              .catch((): { value?: unknown } => ({}));
            return typeof value === "string" ? value : "";
          };
          const [local, claude, endue] = await Promise.all([
            text(BRAIN_MODEL_KEYS.local),
            text(BRAIN_MODEL_KEYS.claude),
            text(BRAIN_MODEL_KEYS.endue),
          ]);
          return { local, claude, endue };
        },
        async set(brain, model) {
          await core.call("settings.set", { key: BRAIN_MODEL_KEYS[brain], value: model });
        },
      },
      say: (text, onStep, desk, turn, attached) => say(core, text, onStep, desk, turn, attached),
      stop: (turnId) =>
        core.call("brain.stop", { turnId, scope: SCOPE }).then((result) => result.stopped),
      kept: keptWork(core),
    },
    // A sweep's snapshot (ADR 0296): windows' last frames, kept under ~/.desk/snapshots.
    snapshots: {
      async window(app, surface) {
        const shot = await core
          .call("ui.surface.snapshot", {
            app,
            ...(surface ? { surface } : {}),
            scope: { permission: "ui:surface" },
          })
          .catch(() => null);
        return shot && { image: shot.image, width: shot.width, height: shot.height };
      },
      async save(name, png) {
        const path = `${SNAPSHOTS}/${name.replace(/[^\w.-]/g, "-")}`;
        const scope = { permission: "fs:write" as const, paths: [`${SNAPSHOTS}/**`] };
        await core.call("fs.write", {
          path,
          content: png,
          encoding: "base64",
          createDirs: true,
          scope,
        });
        return path;
      },
    },
    account: {
      status: async () => accountOf(await core.call("account.status", ACCOUNT)),
      signIn: async (screen) =>
        accountOf(await core.call("account.signIn", screen ? { ...ACCOUNT, screen } : ACCOUNT)),
      signOut: async () => accountOf(await core.call("account.signOut", ACCOUNT)),
      onChange: (listener) =>
        core.onEvent((event) => {
          if (event.event === "account.changed") listener(accountOf(event.data));
        }),
    },
    localAgents: localAgents(core),
    studio: studioShell(core),
    agents: {
      list: async (query) =>
        passed<AgentList>(await core.call("brain.agents.list", { ...query, scope: SCOPE })),
      card: async (agentId) =>
        passed<AgentCard>(await core.call("brain.agents.card", { agentId, scope: SCOPE })),
    },
    spaces: {
      list: async () => passed<SpaceList>(await core.call("brain.spaces.list", { scope: SCOPE })),
    },
    a2a: {
      tasks: async (query) =>
        passed<A2ATaskList>(await core.call("brain.tasks.list", { ...query, scope: SCOPE })),
    },
  };
}
