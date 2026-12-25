/**
 * Eris hands a larger app to Codex or Claude Code (ADR 0952). `desk.eris.app.build` waits for the
 * person's yes every time (the core holds it), picks a ready agent (`build-agent.ts`), and starts it
 * through app.build in a folder of its own beside the apps folder, told the brief (`build-brief.ts`)
 * and, for a new version of one of her apps, given that app under `current/`. When the run ends,
 * the folder is read and checked as her own app is (`build-result.ts`), then its page is opened
 * where the person never sees it (`trial.ts`, ADR 0958): a refused result goes back to the same
 * agent with the reasons, at most twice within that one yes; a result that passes is shown with
 * Install and Discard, and with the picture of its first screen. Only the person's press installs it, through the same app.save as
 * her own apps, so the ten kept versions and the review of what it reaches hold.
 * A failed, stopped, timed-out or refused build installs nothing, says so plainly, and keeps its
 * folder seven days with Try again from here and Discard. Builds are kept in the runtime's store
 * (`eris.builds`), so one that ended while the desk was closed shows its card at the next start.
 */
import type {
  AppBuildReadResult,
  AppBuildResult,
  AppInfo,
  AppManifest,
  AppSaveFile,
  AppSourceResult,
  BridgeClient,
  LocalAgentId,
} from "@endue-ai/bridge";
import type { CommandCaller } from "../commands";
import type { ShellCtx } from "../shell/context";
import type { Lang } from "../shell/copy";
import { AGENT_NAMES, agentFor, isAgentId, notReady, OFFER } from "./build-agent";
import { briefOf } from "./build-brief";
import { buildNotices } from "./build-notices";
import { resultOf, seedOf } from "./build-result";
import { type Building, keepBuilds } from "./build-store";
import type { Check } from "./check";
import { type ErisMakeCopyKey, makeText, pageRefusals } from "./copy";
import { appOf, freeOf, idFor, LIMITS } from "./model";
import {
  BUILD,
  BUILD_AGAIN,
  BUILD_DISCARD,
  BUILD_INSTALL,
  BUILD_PROMPT_MOST,
  BUILD_TOOL,
} from "./specs";
import { type FrameTheme, type Tried, tryPage } from "./trial";

const MANAGE = { permission: "app:manage" } as const;
const AGENTS = { permission: "agents:manage" } as const;
/** How many times a refused result goes back to the agent within one yes. */
export const FIXES = 2;
const APP = { width: 480, height: 560, icon: "sparkle" };
/** A press on a card or in the palette: the person's own callers. */
const PERSON = new Set(["desk.palette", "palette"]);
const ENDS = new Set(["done", "failed", "stopped"]);

type Saved = { manifest: AppManifest; files: AppSaveFile[] };

/** What her app tools lend the builds: the same save, list of her apps and window. */
export interface Maker {
  core: Pick<BridgeClient, "call">;
  lang(): Lang;
  apps(): Promise<Map<string, AppInfo>>;
  hers(id: string, held: Map<string, AppInfo>): Promise<boolean>;
  source(id: string): Promise<AppSourceResult>;
  save(app: Saved, temporary: boolean): Promise<AppInfo>;
  remember(id: string, keep: boolean): Promise<void>;
  open(id: string): Promise<boolean>;
  /** Listens for the page's report once it opens (`check.ts`). */
  expect(id: string): (opened: boolean) => Promise<Check>;
  /** The theme the person uses, as an app frame gets it: the trial's picture is in it. */
  theme?(): FrameTheme | undefined;
}

const words = (value: unknown, name: string, most: number): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is missing.`);
  if (value.length > most) throw new Error(`${name} is longer than ${most} characters.`);
  return value.trim();
};

/** What her call asks for, or an Error that says what to change. */
function readBuild(args: unknown) {
  const given = (args ?? {}) as Record<string, unknown>;
  if (given.agent !== undefined && !isAgentId(given.agent))
    throw new Error("agent is codex or claude.");
  if (given.app !== undefined && typeof given.app !== "string")
    throw new Error("app is the id of an app Eris made.");
  return {
    name: words(given.name, "name", LIMITS.name),
    summary: words(given.summary, "summary", LIMITS.description),
    prompt: words(given.prompt, "prompt", BUILD_PROMPT_MOST),
    agent: given.agent as LocalAgentId | undefined,
    app: given.app as string | undefined,
  };
}

const isPerson = (from?: CommandCaller) => !from?.caller || PERSON.has(from.caller);

export function mountErisBuild(
  ctx: ShellCtx,
  maker: Maker,
  options: { pollMs?: number } = {},
): () => void {
  const commands = ctx.runtime?.commands;
  if (!commands) return () => {};
  const { core } = maker;
  const tell = buildNotices((notice) => ctx.runtime?.notify(notice), maker.lang);
  const { builds, put, forget, find } = keepBuilds(core);
  const settling = new Set<string>();

  /** Start `b`'s agent in its folder: a new folder with `seed`, or the kept one with `again`. */
  const launch = async (
    b: Building,
    how: { seed?: AppSaveFile[]; again?: boolean; fix?: readonly string[] },
  ): Promise<Building> => {
    const prompt = briefOf({
      name: b.name,
      request: b.request,
      seeded: b.seeded,
      again: how.again === true,
      ...(how.fix ? { fix: how.fix } : {}),
    });
    const params = {
      app: b.app,
      agent: b.agent,
      prompt,
      ...(how.again || how.fix ? { again: true } : {}),
      ...(how.seed ? { seed: how.seed } : {}),
      scope: MANAGE,
    };
    let started: AppBuildResult;
    try {
      started = await core.call("app.build", params);
    } catch (error) {
      const code = (error as { code?: string }).code;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(code === "unsupported" ? `${message}. ${OFFER}` : message);
    }
    const next = { ...b, runId: started.run.runId, folder: started.folder };
    delete next.told;
    await put(next);
    return next;
  };

  /** Her tool: start a build on the person's yes, which the core asked for already. */
  const start = async (args: unknown) => {
    const given = readBuild(args);
    const { agents } = await core.call("agents.list", { scope: AGENTS });
    const agent = agentFor(given.agent, agents);
    if (!agent) throw new Error(notReady(given.agent, agents));
    const held = await maker.apps();
    let app: string;
    let seed: AppSaveFile[] | undefined;
    if (given.app) {
      if (!(await maker.hers(given.app, held)))
        throw new Error(`${given.app} is not an app Eris made; build a new one instead.`);
      app = given.app;
      const now = await maker.source(app);
      seed = seedOf(now.manifest, now.files);
    } else {
      const taken = new Set([...held.keys(), ...(await builds()).map((b) => b.app)]);
      app = freeOf(idFor({ name: given.name }), taken);
    }
    const b = await launch(
      {
        app,
        name: given.name,
        summary: given.summary,
        request: given.prompt,
        agent,
        runId: "",
        folder: "",
        tries: 0,
        seeded: seed !== undefined,
        changed: given.app !== undefined,
      },
      seed ? { seed } : {},
    );
    tell.started(b);
    return {
      app,
      agent: AGENT_NAMES[agent],
      folder: b.folder,
      runId: b.runId,
      building: true,
      note: `${AGENT_NAMES[agent]} is building it in its own folder and may take a while; the desk shows the person the result with Install when it ends.`,
    };
  };

  const trialSetup = () => {
    const theme = maker.theme?.();
    return { language: maker.lang(), ...(theme ? { theme } : {}) };
  };

  /** What `read` holds as the app to save, or why the check refuses it. */
  const checked = (b: Building, read: AppBuildReadResult) => {
    const result = resultOf(read, b.name, b.summary);
    if ("reasons" in result) return result;
    try {
      const saved = appOf(
        result.made,
        b.app,
        maker.lang(),
        APP,
        [],
        [],
        pageRefusals(maker.lang()),
      );
      return { made: result.made, bytes: result.bytes, saved };
    } catch (error) {
      return { reasons: [error instanceof Error ? error.message : String(error)] };
    }
  };

  /** Look at `app`'s build once more: tell the person how it ended, or send the reasons back. */
  const settle = async (app: string) => {
    if (settling.has(app)) return;
    settling.add(app);
    try {
      const b = (await builds()).find((one) => one.app === app);
      if (!b) return;
      let read: AppBuildReadResult;
      try {
        read = await core.call("app.build.read", { app, scope: MANAGE });
      } catch (error) {
        // Its folder went (its seven days, or a discard elsewhere): nothing is left to say.
        if ((error as { code?: string }).code === "not_found") await forget(app);
        return;
      }
      if (read.state === "running" || read.runId !== b.runId || b.told === b.runId) return;
      const told = { ...b, told: b.runId };
      if (read.state === "done" || read.state === "gone") {
        const result = checked(b, read);
        // What passes the files' check is opened before the person is offered it.
        const tried: Tried | undefined =
          "saved" in result ? await tryPage(core, result.saved, trialSetup()) : undefined;
        const reasons = "reasons" in result ? result.reasons : (tried?.reasons ?? []);
        if ("saved" in result && tried?.ok) {
          await put(told);
          tell.ready(b, result.made, result.bytes, tried);
        } else if (read.state === "done" && b.tries < FIXES) {
          try {
            await launch({ ...b, tries: b.tries + 1 }, { fix: reasons });
          } catch (error) {
            // Its agent is not there any more (signed out, removed): said once, not tried for ever.
            await put(told);
            tell.ended(b, "buildRefused", error instanceof Error ? error.message : String(error));
          }
        } else {
          await put(told);
          tell.ended(b, "buildRefused", reasons[0]);
        }
        return;
      }
      await put(told);
      if (read.state === "failed") tell.ended(b, "buildFailed", read.error);
      else tell.ended(b, read.state === "stopped" ? "buildStopped" : "buildTimedOut");
    } finally {
      settling.delete(app);
    }
  };

  const personOnly = (from: CommandCaller | undefined, what: string) => {
    if (!isPerson(from)) throw new Error(`Only the person ${what}, from its card.`);
  };

  const install = async (args: unknown, from?: CommandCaller) => {
    personOnly(from, "installs a build");
    const b = await find(args);
    const read = await core.call("app.build.read", { app: b.app, scope: MANAGE });
    if (read.state === "running") throw new Error(`${b.name} is still being built.`);
    const result = checked(b, read);
    if (!("saved" in result)) throw new Error(result.reasons[0]);
    const held = await maker.apps();
    const before = held.get(b.app);
    if (before && !(await maker.hers(b.app, held)))
      throw new Error(`${b.app} is taken by another app now; discard this build.`);
    const info = await maker.save(result.saved, false);
    await maker.remember(b.app, true);
    const heard = maker.expect(b.app);
    const opened = await maker.open(b.app);
    await core.call("app.build.drop", { app: b.app, scope: MANAGE });
    await forget(b.app);
    const previous = before?.manifest?.version;
    tell.installed(b, before !== undefined, previous);
    // What its page reports once it opened: a problem is the person's to hear, with Undo.
    void heard(opened).then(
      (check) => {
        if (check.checked && !check.ok) tell.problem(b, check, before !== undefined, previous);
      },
      () => {},
    );
    return { app: b.app, installed: true, version: info.manifest?.version };
  };

  const again = async (args: unknown, from?: CommandCaller) => {
    personOnly(from, "starts a build again");
    const b = await find(args);
    const next = await launch({ ...b, tries: 0 }, { again: true });
    tell.started(next);
    return { app: b.app, runId: next.runId };
  };

  const discard = async (args: unknown, from?: CommandCaller) => {
    personOnly(from, "discards a build");
    const b = await find(args);
    await core.call("app.build.drop", { app: b.app, scope: MANAGE });
    await forget(b.app);
    tell.discarded(b);
    return { app: b.app, discarded: true };
  };

  /** Each build not yet told, looked at again: at the start and now and then. */
  const look = async () => {
    const runs = ctx.store.get().localRuns;
    for (const b of await builds()) {
      const run = runs.find((r) => r.runId === b.runId);
      if (b.told !== b.runId && run?.state !== "running") void settle(b.app);
    }
  };

  const title = (key: ErisMakeCopyKey) => () => makeText(maker.lang(), key);
  const offs = [
    commands.define(BUILD, {
      title: title("cmdBuild"),
      owner: "desk",
      keywords: ["eris", "app", "build", "codex", "claude", "agent", "larger"],
      run: start,
      agent: BUILD_TOOL,
    }),
    commands.define(BUILD_INSTALL, {
      title: title("cmdBuildInstall"),
      owner: "desk",
      keywords: ["eris", "app", "build", "install"],
      run: install,
    }),
    commands.define(BUILD_AGAIN, {
      title: title("cmdBuildAgain"),
      owner: "desk",
      keywords: ["eris", "app", "build", "again", "retry"],
      run: again,
    }),
    commands.define(BUILD_DISCARD, {
      title: title("cmdBuildDiscard"),
      owner: "desk",
      keywords: ["eris", "app", "build", "discard"],
      run: discard,
    }),
    ctx.bridge?.localAgents?.onEvent((event) => {
      if (event.kind !== "run" || !ENDS.has(event.data.kind)) return;
      const runId = event.data.runId;
      void builds().then((list) => {
        const b = list.find((one) => one.runId === runId);
        if (b) void settle(b.app);
      });
    }) ?? (() => {}),
  ];
  const timer = setInterval(() => void look(), options.pollMs ?? 30_000);
  void (ctx.started ?? Promise.resolve()).then(look, () => {});
  return () => {
    clearInterval(timer);
    for (const off of offs) off();
  };
}
