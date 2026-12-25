/**
 * desk.profiles (init.el, switched while Desk runs): a profile is an app set plus settings. The
 * one init.yaml names applies at start; switching applies another: its settings layer over
 * init.yaml's and its apps turn on and off. People save their own with desk.profiles.save, as
 * files in the desk folder that they may edit (`profile-files.ts`), and remove them with
 * desk.profiles.remove (Undo of a profile Eris made, ADR 0073; a file over an app's profile gives
 * the app's back, also in force). Autoload apps are desk.files' to turn on and off (ADR 0046): profiles leave them as they are.
 */
import type { ProfileContribution } from "@endue-ai/bridge";
import { worded } from "@endue-ai/ui";
import { PROFILE_TOOLS } from "../agent-specs";
import { type AgentSpec, CommandError, type CommandHandler } from "../commands";
import type { NoticeInput } from "../notify";
import { autoloads } from "../policy";
import { type DeskContext, disposer, type Installed } from "./context";
import { type DeskFolder, deskFolder } from "./desk-folder";
import { PERSONAL_KEYS } from "./keys";
import { PROFILE_ID, profileFiles } from "./profile-files";
import { tellMissing } from "./profile-missing";
import { type PolicyKey, policyWords } from "./words";

export { PROFILES_KEY } from "./profile-files";
/** The apps a profile switch turned off, kept so the next profile that leaves them on brings them back. */
export const OFF_KEY = "profiles.off";
/** Never turned off by a profile: there would be no way back. */
export const KEEP_ON: ReadonlySet<string> = new Set(["desk.profiles", "desk.palette"]);

export interface ProfilesPolicy extends Installed {
  /** The profile in force, or undefined before the first is applied. */
  active(): string | undefined;
  /** Contributed profiles, then saved ones; a saved profile replaces a contributed one of its id. */
  list(): ProfileContribution[];
  /** The ids of the profiles the person saved (files in the desk folder), contributed ids among them. */
  saved(): string[];
  /** Hear every switch and save (the shell's profile switcher listens). */
  onChange(listener: () => void): () => void;
  /** Read the saved profiles and apply init.yaml's (once, after the apps are listed). */
  start(): Promise<void>;
}

export function installProfiles(
  ctx: DeskContext,
  notify: (input: NoticeInput) => void,
  folder: DeskFolder = deskFolder(ctx.bridge),
): ProfilesPolicy {
  const { hub, bridge } = ctx;
  const { commands, settings } = hub;
  const say = policyWords(ctx);
  const offs = disposer();
  const files = profileFiles(bridge, folder, notify, say);
  offs.add(files.dispose);
  let active: string | undefined;
  /** What a switch turned off and no later profile turned on again (OFF_KEY in the store). */
  let turnedOff: string[] = [];
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };

  /** Contributed profiles, then saved ones; a saved profile replaces a contributed one of its id. */
  const all = (): ProfileContribution[] => {
    const byId = new Map<string, ProfileContribution>();
    for (const { owner: _owner, ...profile } of hub.policy.profiles) byId.set(profile.id, profile);
    for (const profile of files.saved()) byId.set(profile.id, profile);
    return [...byId.values()];
  };

  const setEnabled = (app: string, enabled: boolean) =>
    bridge
      .call("app.setEnabled", { app, enabled, scope: { permission: "app:manage" } })
      .catch(() => undefined);

  const apply = async (id: string, quiet = false) => {
    const profile = all().find((p) => p.id === id);
    if (!profile) throw new CommandError("failed", `no profile ${id}`);
    active = id;
    // Before the settings: a profile that turns on do-not-disturb still says it is in force.
    if (!quiet) {
      const title = say("profileSwitched", { name: profile.name });
      notify({ caller: "desk", title, level: "info" });
    }
    settings.setLayer("profile", profile.settings ?? {});
    const installed = new Map(hub.apps.map((p) => [p.id, p.enabled]));
    const lazy = new Set(hub.apps.filter((p) => autoloads(p)).map((p) => p.id));
    const disabled = new Set((profile.apps?.disabled ?? []).filter((p) => !lazy.has(p)));
    // What an earlier switch turned off comes back under a profile that leaves it on; what the
    // person turned off by hand is not in this list and stays off.
    const back = new Set(turnedOff.filter((p) => !disabled.has(p) && installed.get(p) === false));
    for (const app of back) {
      if (lazy.has(app)) continue;
      // Its window opens if it was open under this profile, which the shell knows (ADR 0456).
      ctx.quietly?.(app);
      await setEnabled(app, true);
    }
    // One missing now keeps its place, to come back on as it returns (ADR 0963).
    const off = new Set(turnedOff.filter((app) => disabled.has(app) || hub.missing(app)));
    for (const app of profile.apps?.enabled ?? []) {
      if (lazy.has(app) || back.has(app) || installed.get(app) !== false) continue;
      // At a start, or laid out again by hand, it opens no window either.
      if (quiet) ctx.quietly?.(app);
      await setEnabled(app, true);
    }
    // The app that asks the person (perm:manage) stays on: with it off, nobody is asked.
    const asks = (id: string) =>
      hub.apps
        .find((p) => p.id === id)
        ?.manifest?.permissions?.some((q) => q.permission === "perm:manage") === true;
    for (const app of disabled) {
      if (installed.get(app) === true && !KEEP_ON.has(app) && !asks(app)) {
        await setEnabled(app, false);
        off.add(app);
      }
    }
    if (off.size !== turnedOff.length || [...off].some((p) => !turnedOff.includes(p))) {
      turnedOff = [...off];
      void bridge.call("store.set", { key: OFF_KEY, value: turnedOff }).catch(() => {});
    }
    // What it turns on that the desk does not have is said once, never installed (ADR 0911).
    if (!quiet) tellMissing(profile, installed, ctx.language?.() ?? "en", notify);
    changed();
    return id;
  };

  const pick = async (title: string, free: boolean) => {
    if (!commands.has("desk.palette.pick")) return undefined;
    const items = all().map((p) => ({
      id: p.id,
      label: p.name,
      detail: p.id === active ? say("profileInForce") : (p.description ?? ""),
    }));
    const placeholder = free ? say("profileNewName") : "";
    const answer = await commands
      .run("desk.palette.pick", { title, items, free, placeholder })
      .catch(() => undefined);
    return typeof answer === "string" ? answer : undefined;
  };

  const define = (
    id: string,
    title: PolicyKey,
    run: CommandHandler,
    keywords: string[],
    agent: AgentSpec,
  ) =>
    offs.add(
      commands.define(id, {
        title: () => say(title),
        keywords: ["profiles", ...keywords],
        owner: "desk.profiles",
        run,
        agent,
      }),
    );
  const idOf = (args: unknown) => (args as { id?: string } | undefined)?.id;

  define(
    "desk.profiles.switch",
    "profileSwitch",
    async (args, { caller }) => {
      if (caller?.startsWith("agent:") && !idOf(args))
        throw new CommandError("failed", "Give a profile ID from desk.profiles.list");
      const id = idOf(args) ?? (await pick(say("profileSwitchPick"), false));
      return id ? apply(id) : null;
    },
    ["mode"],
    PROFILE_TOOLS.switch,
  );
  define(
    "desk.profiles.list",
    "profileList",
    (_args, { caller }) => ({
      active,
      profiles: caller?.startsWith("agent:") ? all().map(({ id, name }) => ({ id, name })) : all(),
    }),
    [],
    PROFILE_TOOLS.list,
  );
  define(
    "desk.profiles.save",
    "profileSave",
    async (args, { caller }) => {
      // `settings` and `apps` save that profile as given (a copy of another) instead of this setup.
      const { id: given, name, ...rest } = (args ?? {}) as Partial<ProfileContribution>;
      const agent = caller?.startsWith("agent:") === true;
      if (agent && (!given || !name || Object.keys(rest).length > 0))
        throw new CommandError("failed", "Give a new profile ID and name");
      const id = given ?? (await pick(say("profileSavePick"), true));
      if (!id) return null;
      if (!PROFILE_ID.test(id))
        throw new CommandError("failed", `${id} is not a profile name (lowercase, digits, . _ -)`);
      if (agent && all().some((profile) => profile.id === id))
        throw new CommandError("failed", `Profile ${id} already exists`);
      const apps = hub.apps.filter((p) => p.status === "ready" && !autoloads(p));
      // The person's key bindings are keys.yaml's, for every profile: they stay in the session.
      const { [PERSONAL_KEYS]: keys, ...session } = settings.layer("session");
      const { [PERSONAL_KEYS]: _keys, ...inForce } = settings.layer("profile");
      const profile: ProfileContribution = {
        id,
        name: name ?? all().find((p) => p.id === id)?.name ?? id,
        ...(rest.description ? { description: rest.description } : {}),
        apps: rest.apps ?? {
          enabled: apps.filter((p) => p.enabled).map((p) => p.id),
          disabled: apps.filter((p) => !p.enabled).map((p) => p.id),
        },
        settings: rest.settings ?? { ...inForce, ...session },
      };
      // The file before anything else: a write the core refuses switches nothing and says why
      // (#102). Whoever runs the command, the runtime writes as itself (ADR 0079's grant).
      await files.save(profile, agent).catch((error: unknown) => {
        const said = say("profileNotSaved", { name: profile.name });
        throw new CommandError("failed", worded(said, error, ctx.language?.()).message);
      });
      // A copy is saved beside the profile in force; saving this setup makes it the one in force,
      // and its changes move from the session into the profile (the values in force stay the same).
      if (!rest.settings) {
        active = id;
        settings.setLayer("profile", profile.settings ?? {});
        settings.setLayer("session", keys === undefined ? {} : { [PERSONAL_KEYS]: keys });
      }
      changed();
      const title = say("profileSaved", { name: profile.name });
      notify({ caller: "desk", title, level: "success" });
      return agent ? { id, name: profile.name } : profile;
    },
    ["mode", "init"],
    PROFILE_TOOLS.save,
  );
  define(
    "desk.profiles.remove",
    "profileRemove",
    async (args) => {
      const id = idOf(args);
      if (!id || !files.saved().some((p) => p.id === id))
        throw new CommandError("failed", `${id} is not a saved profile`);
      // A file over an app's profile may go while in force: the app's profile takes its place.
      const contributed = hub.policy.profiles.some((p) => p.id === id);
      if (id === active && !contributed)
        throw new CommandError("failed", `${id} is in force: switch to another profile first`);
      await files.remove(id);
      if (id === active) await apply(id, true);
      changed();
      return { id };
    },
    ["delete", "forget"],
    PROFILE_TOOLS.remove,
  );

  return {
    active: () => active,
    list: all,
    saved: () => files.saved().map((p) => p.id),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: async () => {
      if (!hub.enabled("desk.profiles")) return;
      await files.migrate().catch(() => {});
      await files.load();
      // A hand edit of the profile in force applies at once; one that went away leaves its
      // contributed profile of the same id in force, if there is one.
      offs.add(
        files.onChange((id) => {
          changed();
          if (id === active && all().some((p) => p.id === id)) void apply(id, true).catch(() => {});
        }),
      );
      const off = await bridge.call("store.get", { key: OFF_KEY }).catch(() => ({}));
      const offValue = (off as { value?: unknown }).value;
      if (Array.isArray(offValue)) turnedOff = offValue.filter((p) => typeof p === "string");
      changed();
      const start = hub.startProfile;
      if (all().some((p) => p.id === start)) await apply(start, true);
      else
        notify({
          caller: "desk",
          title: say("profileNone", { id: start }),
          body: say("profileNoneBody"),
          level: "warning",
        });
    },
    dispose: offs.dispose,
  };
}
