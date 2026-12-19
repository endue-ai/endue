/**
 * "Start as suggested" (ADR 0809): the first run's one press. While Eris asks for the microphone,
 * the first-run app (`endue.onboarding`) shows what this computer has and what she would switch on,
 * and one press answers all of it. The desk serves it three commands only that app may run:
 * `desk.setup.survey` reads what is here (the agent programs and model servers that can take work,
 * whether her name can wake her, whether the desk can start at login, the morning briefing's time,
 * the permissions the system holds); `desk.setup.apply` keeps the person's choice: her microphone
 * for the desk itself, lasting, so Listening asks nothing more (the press is the person's yes, as
 * a file they open is, ADR 0131), start at login and the morning briefing; and `desk.setup.finish`,
 * at the first run's last line, turns Listening on, so her name never wakes her while the first run
 * still talks. What waits for the finish is kept, so a first run quit and resumed keeps it. With her
 * name switched on, `desk.setup.learn` hears one saying of it on the desk's own ear and gives it to
 * the wake engine (ADR 0503), so the first run learns her name from three sayings before it ends
 * (ADR 0810). Kept, "take me through the permissions" starts the walk through the system's
 * permissions (`desk.eris.setup.guide`) once the first run has closed (ADR 0813).
 */
import type {
  BridgeClient,
  LocalAgentId,
  Permission,
  SystemAccessNeed,
  SystemNeed,
} from "@endue-ai/bridge";
import { kindKey, timeKey } from "../briefing/settings";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { HEY_SETTING } from "./hey";
import { GUIDE, guidedQueue } from "./setup-guide";
import { SETUP_OFFERED_KEY } from "./setup-walk";
import { recordSaying } from "./wake-learn";

export const SURVEY = "desk.setup.survey";
export const APPLY = "desk.setup.apply";
export const FINISH = "desk.setup.finish";
export const LEARN = "desk.setup.learn";
/** The only caller the three answer: the first run. */
export const FIRST_RUN_APP = "endue.onboarding";
/** What waits for the first run's end, in the desk's own storage. */
export const PENDING_KEY = "setup-pending";
/** The shell follows it (ADR 0225); the login policy app declares it where the desk can. */
export const LOGIN_SETTING = "desk.login.start";
/** How long after the first run's end the walk through the permissions starts: once it closed. */
export const GUIDE_AFTER_MS = 2_000;
/** The microphone as the desk's own ear asks for it: with her name (ADR 0503). */
export const DESK_MIC: Permission = { permission: "audio:capture", wakeWord: true };

/** What `desk.setup.survey` answers: what this computer has, and what can be switched on. */
export interface SetupSurvey {
  /** The agent programs here that can be handed work: Codex, Claude Code. */
  agents: LocalAgentId[];
  /** Model servers found here that no connection names yet (Ollama, LM Studio, llama.cpp). */
  servers: string[];
  /** Whether her name can wake her on this desk, and whether it does already. */
  hey: { can: boolean; on: boolean };
  /** Whether the desk can start at login, and whether it does already. */
  login: { can: boolean; on: boolean };
  /** The morning briefing: on or off now, and from when. */
  briefing: { on: boolean; at: string };
  /** The permissions the system holds for the desk; empty where it tells none. */
  access: SystemAccessNeed[];
  /** The permissions the walk after the first run would go through (ADR 0813). */
  walk: SystemNeed[];
}

/** What the person chose: absent is left as it is. */
export interface SetupChoice {
  hey?: boolean;
  login?: boolean;
  briefing?: boolean;
  /** Walk through the system's permissions once the first run ends (ADR 0813). */
  walk?: boolean;
}

/** What waits for the first run's end. */
interface Pending {
  hey?: boolean;
  walk?: boolean;
}

type Ctx = Pick<ShellCtx, "bridge" | "runtime" | "store">;

const firstRunOnly = (caller: string | undefined) => {
  if (caller !== FIRST_RUN_APP) throw Error("Only the first run sets the desk up this way");
};

const flag = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined;

/** The choice in `args`, each switch a boolean or left out. */
export function choiceOf(args: unknown): SetupChoice {
  const given = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const choice: SetupChoice = {};
  for (const key of ["hey", "login", "briefing", "walk"] as const) {
    const value = flag(given[key]);
    if (value !== undefined) choice[key] = value;
  }
  return choice;
}

export function mountFirstSetup(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: { guideAfter?: number } = {},
): () => void {
  const { runtime, bridge } = ctx;
  const settings = runtime.settings;
  const t = (
    key: "firstSetup.survey" | "firstSetup.apply" | "firstSetup.finish" | "firstSetup.learn",
  ) => erisText(ctx.store.get().lang, key);
  const canHey = () => Boolean(bridge.audio?.capture && bridge.audio?.wake);
  const canLogin = () => settings.declaration(LOGIN_SETTING) !== undefined;

  const survey = async (): Promise<SetupSurvey> => {
    const [agents, servers, access] = await Promise.all([
      bridge.localAgents?.list().catch(() => []) ?? Promise.resolve([]),
      core
        .call("brain.connections.list", { scope: { permission: "brain:converse" } })
        .then((listed) => listed.found.map((server) => server.name))
        .catch(() => [] as string[]),
      core
        .call("system.access", {})
        .then((answer) => answer.needs)
        .catch(() => [] as SystemAccessNeed[]),
    ]);
    return {
      // Only a program the desk can run takes work; one whose sessions alone are here does not.
      agents: agents.filter((agent) => agent.program).map((agent) => agent.id),
      servers,
      hey: { can: canHey(), on: settings.get<unknown>(HEY_SETTING, false) === true },
      login: { can: canLogin(), on: settings.get<unknown>(LOGIN_SETTING, false) === true },
      briefing: {
        on: settings.get<unknown>(kindKey("morning"), true) !== false,
        at: String(settings.get<unknown>(timeKey("morning"), "07:00")),
      },
      access: access.filter((need) => need.state !== "unsupported"),
      walk: guidedQueue(access),
    };
  };

  const apply = async (choice: SetupChoice): Promise<SetupChoice> => {
    const done: SetupChoice = {};
    const pending: Pending = {};
    if (choice.hey === true && canHey()) {
      // The person's press answers it: the desk's ear holds the microphone from now on. A grant
      // the core refuses leaves Listening to ask as it always does.
      const granted = await core
        .call("perm.grant", {
          caller: "desk",
          permission: DESK_MIC,
          duration: "always",
          reason: "Start as suggested, in the first run",
          scope: { permission: "perm:manage" },
        })
        .then(
          () => true,
          () => false,
        );
      pending.hey = granted;
      done.hey = granted;
    } else if (choice.hey === false) {
      pending.hey = false;
      done.hey = false;
    }
    if (choice.walk !== undefined) {
      pending.walk = choice.walk;
      done.walk = choice.walk;
    }
    if (Object.keys(pending).length > 0) await bridge.storage.set(PENDING_KEY, pending);
    if (choice.login !== undefined && canLogin()) {
      settings.set(LOGIN_SETTING, choice.login);
      done.login = choice.login;
    }
    if (choice.briefing !== undefined) {
      settings.set(kindKey("morning"), choice.briefing);
      done.briefing = choice.briefing;
    }
    return done;
  };

  let guiding: ReturnType<typeof setTimeout> | undefined;
  const finish = async (): Promise<{ hey: boolean; walk: boolean }> => {
    const pending = await bridge.storage.get<Pending>(PENDING_KEY);
    const hey = pending?.hey === true && canHey();
    const walk = pending?.walk === true;
    // The walk replaces her offer of it, which Listening coming on would make (ADR 0644).
    if (walk) await bridge.storage.set(SETUP_OFFERED_KEY, true);
    if (hey) settings.set(HEY_SETTING, true);
    if (pending !== undefined && pending !== null) await bridge.storage.set(PENDING_KEY, null);
    if (walk) {
      clearTimeout(guiding);
      guiding = setTimeout(
        () => void Promise.resolve(runtime.commands?.run(GUIDE)).catch(() => {}),
        options.guideAfter ?? GUIDE_AFTER_MS,
      );
    }
    return { hey, walk };
  };

  /** One saying of her name: how many it is learned from now, or `heard: false` for none. */
  const learn = async (): Promise<{ sayings?: number; heard: boolean }> => {
    const capture = bridge.audio?.capture;
    const word = bridge.audio?.wake;
    if (!capture || !word) throw Error("This desk has no wake engine");
    const saying = await recordSaying(capture);
    if (!saying) return { heard: false };
    try {
      return { sayings: await word.learn(saying), heard: true };
    } catch {
      // No speech in it, or too long: the engine refuses it and the first run asks again.
      return { heard: false };
    }
  };

  const define = runtime.commands?.define.bind(runtime.commands);
  if (!define) return () => {};
  const offs = [
    define(SURVEY, {
      title: () => t("firstSetup.survey"),
      owner: "desk",
      run: (_args, from) => {
        firstRunOnly(from.caller);
        return survey();
      },
    }),
    define(APPLY, {
      title: () => t("firstSetup.apply"),
      owner: "desk",
      run: (args, from) => {
        firstRunOnly(from.caller);
        return apply(choiceOf(args));
      },
    }),
    define(FINISH, {
      title: () => t("firstSetup.finish"),
      owner: "desk",
      run: (_args, from) => {
        firstRunOnly(from.caller);
        return finish();
      },
    }),
    define(LEARN, {
      title: () => t("firstSetup.learn"),
      owner: "desk",
      run: (_args, from) => {
        firstRunOnly(from.caller);
        return learn();
      },
    }),
  ];
  return () => {
    clearTimeout(guiding);
    for (const off of offs) off();
  };
}
