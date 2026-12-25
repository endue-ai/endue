/**
 * How this start went (ADR 0061): safe mode, the state files kept broken, and the UI apps whose
 * frames keep failing to start. The host (the app) says what it found at start; the desk tells the
 * person with notices whose actions fix it: "Start normally", "Show in file manager", "Turn on again".
 * A market app whose update keeps failing goes back to the version it replaced (ADR 0912). The
 * markets are read by themselves, and new versions of market apps are told quietly (ADR 0913) or,
 * when they change nothing for the person, installed by themselves (ADR 0914).
 */
import { reportFailure } from "./gesture";
import { installMarketAuto } from "./market-auto";
import { installMarketWatch } from "./market-watch";
import type { NoticeInput } from "./notify";
import { installLost } from "./official/lost";
import type { DeskContext } from "./policies/context";
import { type PolicyKey, type PolicyWords, policyWords } from "./policies/words";
import { Quarantine } from "./quarantine";
import { goBack } from "./start-back";
import { installUnsaved } from "./unsaved";

/** A state file found unreadable at start: it started empty and was kept at `path`. */
export interface BrokenStateFile {
  name: string;
  path: string;
}

/** What the host found at start. */
export interface StartInfo {
  /** Present when this start runs only the desk's own policies. */
  safe?: { reason: "asked" | "crash-loop"; heldOff: string[] };
  broken: BrokenStateFile[];
  /** The data folder, where store.json is (for records in the store that could not be read). */
  dataDir?: string;
}

const reveal = (path: string, say: PolicyWords) => ({
  label: say("startReveal"),
  command: "desk.files.reveal",
  args: { path },
});

/** The notices a start opens with: the crash loop it recovered from, and each broken file. */
export function startNotices(info: StartInfo, say: PolicyWords = policyWords()): NoticeInput[] {
  const notices: NoticeInput[] = [];
  if (info.safe?.reason === "crash-loop") {
    const names = info.safe.heldOff.join(", ");
    notices.push({
      caller: "desk",
      title: say("startSafe"),
      body: names ? say("startSafeBody", { names }) : say("startSafeNone"),
      level: "warning",
      actions: [{ label: say("startNormally"), command: "desk.start.normally" }],
    });
  }
  for (const file of info.broken) {
    notices.push({
      caller: "desk",
      title: say("startUnread", { name: file.name }),
      body: say("startUnreadBody", { kept: `${file.name}.broken` }),
      level: "warning",
      actions: [reveal(file.path, say)],
    });
  }
  return notices;
}

/** A record in store.json the desk could not read: it starts without it and keeps `<key>.broken`. */
export function brokenRecordNotice(
  key: string,
  dataDir?: string,
  say: PolicyWords = policyWords(),
): NoticeInput {
  return {
    caller: "desk",
    title: key === "session" ? say("startUnreadSession") : say("startUnreadRecord", { key }),
    body: say("startUnreadStore", { kept: `${key}.broken` }),
    level: "warning",
    ...(dataDir ? { actions: [reveal(`${dataDir}/store.json`, say)] } : {}),
  };
}

export interface StartDeps {
  info?: StartInfo | undefined;
  notify(input: NoticeInput): void;
  /** Start the desk again without safe mode (the app does; a page without it cannot). */
  relaunch?: (() => void | Promise<void>) | undefined;
  /** Save the session now, before the desk goes. */
  save(): Promise<void>;
}

export interface StartPolicy {
  /** A mounted frame reported its start: ready, or failed with why. */
  outcome(app: string, ok: boolean): void;
  /** A start step failed (listing apps, the profile, the session): one error notice says why. */
  failed(error: unknown): void;
  dispose(): void;
}

export function installStart(ctx: DeskContext, deps: StartDeps): StartPolicy {
  const { hub, bridge } = ctx;
  const { commands } = hub;
  const say = policyWords(ctx);
  const offs: Array<() => void> = [];
  const quarantine = new Quarantine(
    {
      get: async (key) => ((await bridge.call("store.get", { key })) as { value?: unknown }).value,
      set: async (key, value) => void (await bridge.call("store.set", { key, value })),
    },
    () => new Date().toISOString(),
  );
  const define = (id: string, title: PolicyKey, run: (args: unknown) => unknown) =>
    offs.push(
      commands.define(id, {
        title: () => say(title),
        owner: "desk",
        keywords: ["start"],
        run,
      }),
    );

  define("desk.files.reveal", "startRevealCommand", async (args) => {
    const path = (args as { path?: unknown } | undefined)?.path;
    if (typeof path !== "string") throw new Error("Name the file to show");
    const scope = { permission: "shell:open" as const, paths: [path] };
    await bridge.call("shell.open", { target: path, reveal: true, scope });
  });
  define("desk.start.normally", "startNormallyCommand", async () => {
    if (!deps.relaunch) throw new Error("This desk cannot start itself again");
    await deps.save();
    await deps.relaunch();
  });
  define("desk.apps.turn-on-again", "startAppOnCommand", async (args) => {
    const app = (args as { app?: unknown } | undefined)?.app;
    if (typeof app !== "string") throw new Error("Choose an app to turn on");
    await quarantine.release(app);
    await commands.run("desk.apps.open", { app });
  });

  // A record of the desk's own that the core does not save, whichever part wrote it.
  offs.push(installUnsaved(ctx, { notify: deps.notify }));
  for (const notice of startNotices(deps.info ?? { broken: [] }, say)) deps.notify(notice);
  // The official apps the desk had and lost: offered back once the apps are listed (#1848).
  offs.push(installLost(ctx, { notify: deps.notify, safe: deps.info?.safe !== undefined }));
  // The markets read by themselves, and new versions of market apps told quietly (ADR 0913) or
  // installed by themselves (ADR 0914).
  const safe = deps.info?.safe !== undefined;
  const auto = installMarketAuto(ctx, { notify: deps.notify, safe });
  offs.push(auto.dispose, installMarketWatch(ctx, { notify: deps.notify, safe, auto }));

  // Once the apps are listed: a new version lets its quarantine go.
  let pruned = false;
  offs.push(
    hub.onPolicy(() => {
      if (pruned || hub.apps.length === 0) return;
      pruned = true;
      const installed = hub.apps.map((p) => ({ id: p.id, version: p.manifest?.version }));
      void quarantine.prune(installed).catch(() => {});
    }),
  );
  // The person turned it on (here, in the Apps list or with `desk app enable`).
  offs.push(
    bridge.onEvent((event) => {
      if (event.event === "app.changed" && event.data.change === "enabled")
        void quarantine.release(event.data.app).catch(() => {});
    }),
  );

  return {
    failed: (error) => reportFailure(deps.notify, say("startUnfinished"), error),
    outcome(app, ok) {
      if (ok) {
        void quarantine.ready(app).catch(() => {});
        return;
      }
      const info = hub.apps.find((p) => p.id === app);
      const version = info?.manifest?.version ?? "0.0.0";
      const name = info?.manifest?.name ?? app;
      const back = {
        bridge,
        language: () => ctx.language?.() ?? "en",
        notify: deps.notify,
        release: (id: string) => quarantine.release(id),
      };
      void quarantine.failed(app, version).then(
        async (quarantined) => {
          if (!quarantined) return;
          ctx.unmount(app);
          // The version an update replaced, when one is kept: the app comes back as it was.
          if (await goBack(app, name, back)) return;
          deps.notify({
            caller: "desk",
            title: say("startAppOff", { app: name }),
            body: say("startAppOffBody", { app, version }),
            level: "warning",
            actions: [
              { label: say("startAppOn"), command: "desk.apps.turn-on-again", args: { app } },
            ],
          });
        },
        () => {},
      );
    },
    dispose: () => {
      for (const off of offs.splice(0).reverse()) off();
    },
  };
}
