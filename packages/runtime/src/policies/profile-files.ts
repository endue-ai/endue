/**
 * The person's profiles as files: `~/.desk/profiles/<id>.yaml`, the file name the id (ADR 0079).
 * desk.profiles.save writes them; the person may edit them. A file is read at start and again when it
 * changes on disk; one that does not parse or check is ignored with a notice naming its line, and the
 * last valid read of it (if any) stays. Profiles an older desk kept in the store move to files once.
 */
import type { BridgeClient, ProfileContribution, ProfileFile } from "@endue-ai/bridge";
import { checkProfileFile, deskYaml, readDeskYaml } from "../desk-yaml";
import type { NoticeInput } from "../notify";
import { DESK_DIR, type DeskFolder } from "./desk-folder";
import { policyWords } from "./words";

export const PROFILES_DIR = `${DESK_DIR}/profiles`;
/** Where an older desk kept saved profiles, in the store. */
export const PROFILES_KEY = "profiles";
/** Profile files removed where there is no Trash to take them, with the text they had. */
export const REMOVED_KEY = "profiles.removed";
export const PROFILE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const HEADER = [
  "A desk profile (specs/init/v0/profile.schema.json): the apps it turns on and off, and the",
  "settings in force while it is. The file name is the profile id. endue wrote it when you saved the",
  "profile; edit it freely, endue applies a change at once.",
].join("\n");

export interface ProfileFiles {
  /** Move the store's profiles to files (those without one), then forget them in the store. */
  migrate(): Promise<void>;
  /** Read every profile file. */
  load(): Promise<void>;
  /** The valid profiles, by file name. */
  saved(): ProfileContribution[];
  save(profile: ProfileContribution, newOnly?: boolean): Promise<void>;
  /**
   * Drop a saved profile: its file goes to the Trash, from which it can come back (#158). Where
   * there is no Trash the file stays, but is not read until it is edited.
   */
  remove(id: string): Promise<void>;
  /** Hear the id of a profile whose file changed on disk (saved, edited or removed). */
  onChange(listener: (id: string) => void): () => void;
  dispose(): void;
}

export function profileFiles(
  bridge: BridgeClient,
  folder: DeskFolder,
  notify: (input: NoticeInput) => void,
  say = policyWords(),
): ProfileFiles {
  const profiles = new Map<string, ProfileContribution>();
  /** The text of each file as last read or written, so a change is applied once. */
  const texts = new Map<string, string>();
  const listeners = new Set<(id: string) => void>();
  /** Removed profiles by id: the text their file had, which stays out until someone edits it. */
  let removed: Record<string, string> = {};
  let off: (() => void) | undefined;

  const pathOf = (id: string) => `${PROFILES_DIR}/${id}.yaml`;
  const problem = (name: string, body: string) =>
    notify({
      caller: "desk",
      title: say("profileNotInForce", { name }),
      body,
      level: "warning",
    });

  const saveRemoved = () =>
    bridge
      .call("store.set", { key: REMOVED_KEY, value: Object.keys(removed).length ? removed : null })
      .then(() => undefined)
      .catch(() => undefined);

  /** Read one file into `profiles`; whether anything changed. */
  const read = async (name: string): Promise<boolean> => {
    const id = name.slice(0, -".yaml".length);
    if (!PROFILE_ID.test(id)) {
      problem(name, say("profileFileName"));
      return false;
    }
    const text = await folder.read(pathOf(id));
    if (text === texts.get(id)) return false;
    if (text === undefined) {
      texts.delete(id);
      return profiles.delete(id);
    }
    texts.set(id, text);
    if (removed[id] === text) return profiles.delete(id);
    if (id in removed) {
      const { [id]: _gone, ...rest } = removed;
      removed = rest;
      void saveRemoved();
    }
    const parsed = readDeskYaml(`profiles/${name}`, text, checkProfileFile);
    if (!parsed.ok) {
      problem(name, parsed.problem);
      return false;
    }
    profiles.set(id, fromFile(id, parsed.value));
    return true;
  };

  return {
    migrate: async () => {
      const stored = await bridge.call("store.get", { key: PROFILES_KEY }).catch(() => ({}));
      const value = (stored as { value?: unknown }).value;
      if (!Array.isArray(value)) return;
      const existing = new Set(await folder.list(PROFILES_DIR));
      for (const profile of value as ProfileContribution[]) {
        if (typeof profile?.id !== "string" || !PROFILE_ID.test(profile.id)) continue;
        if (existing.has(`${profile.id}.yaml`)) continue;
        await folder.write(pathOf(profile.id), deskYaml(toFile(profile), HEADER));
      }
      // Null is how the store forgets (desk.session.forget does the same).
      await bridge.call("store.set", { key: PROFILES_KEY, value: null });
    },
    load: async () => {
      const stored = await bridge.call("store.get", { key: REMOVED_KEY }).catch(() => ({}));
      const value = (stored as { value?: unknown }).value;
      if (value && typeof value === "object") removed = { ...(value as Record<string, string>) };
      for (const name of await folder.list(PROFILES_DIR))
        if (name.endsWith(".yaml") && !name.startsWith(".")) await read(name);
      off ??= folder.onChange((path) => {
        const name = path.startsWith(`${PROFILES_DIR}/`) ? path.slice(PROFILES_DIR.length + 1) : "";
        if (!name.endsWith(".yaml") || name.includes("/") || name.startsWith(".")) return;
        void read(name).then((changed) => {
          if (changed) for (const listener of [...listeners]) listener(name.slice(0, -5));
        });
      });
    },
    saved: () => [...profiles.values()],
    save: async (profile, newOnly) => {
      if (newOnly && texts.has(profile.id)) throw new Error(`Profile ${profile.id} already exists`);
      const text = deskYaml(toFile(profile), HEADER);
      // Known before the write, so the write's own fs.changed reads as no change.
      const before = texts.get(profile.id);
      texts.set(profile.id, text);
      try {
        await folder.write(pathOf(profile.id), text, newOnly);
      } catch (error) {
        // A write the core refuses leaves the list, and what was removed, as they were (#102).
        if (before === undefined) texts.delete(profile.id);
        else texts.set(profile.id, before);
        throw error;
      }
      profiles.set(profile.id, profile);
      if (profile.id in removed) {
        const { [profile.id]: _gone, ...rest } = removed;
        removed = rest;
        await saveRemoved();
      }
    },
    remove: async (id) => {
      profiles.delete(id);
      const text = texts.get(id) ?? (await folder.read(pathOf(id)));
      if (text === undefined) return;
      // Forgotten first, so the trash's own fs.changed reads as no change and a file that comes
      // back from the Trash is read again.
      texts.delete(id);
      if (await folder.trash(pathOf(id))) return;
      texts.set(id, text);
      removed = { ...removed, [id]: text };
      await saveRemoved();
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: () => {
      off?.();
      listeners.clear();
    },
  };
}

/** What a profile file holds: the profile without its id (the file name). */
function toFile({ id: _id, ...profile }: ProfileContribution): ProfileFile {
  return profile;
}

function fromFile(id: string, file: ProfileFile): ProfileContribution {
  const { version: _version, name, ...rest } = file;
  return { id, name: name ?? id, ...rest };
}
