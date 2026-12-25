/**
 * What happens when an open file changes on disk (`desk.files.changed`, auto-revert): it reloads,
 * the person is asked, or nothing does, as `desk.files.on-change` says. A build, a download or a
 * save in several writes changes a file many times over: one reload of a buffer runs at a time, with
 * one more after it for the changes that came meanwhile, and the person hears of it once.
 */
import type { Buffer, Buffers } from "../buffers";
import type { NoticeInput } from "../notify";
import type { DeskContext } from "./context";
import { pickFileChoice } from "./files-choices";
import { onePath } from "./files-open";
import type { PolicyWords } from "./words";

/** How long after desk.files.save a change on disk at that path counts as the save itself. */
const OWN_SAVE_MS = 3000;

interface Deps {
  hub: DeskContext["hub"];
  list: Buffers;
  notify(input: NoticeInput): void;
  /** When the desk last had each path saved. */
  savedAt: Map<string, number>;
  /** Have the buffer's app read its file again. */
  read(buffer: Buffer): Promise<unknown>;
  /** The same for the person: what it had unsaved is gone. */
  revert(id: string): Promise<unknown>;
  say: PolicyWords;
}

export function fileChanges({ hub, list, notify, savedAt, read, revert, say }: Deps) {
  /** The buffers reloading now; `again` when a change came since the last read began. */
  const reloading = new Map<string, { again: boolean; ended: Promise<void> }>();

  /** Read `id` again until no change came meanwhile, or edits did: a reload would lose those. */
  const readAgain = async (id: string, reload: { again: boolean }) => {
    let failed: { error: unknown } | undefined;
    let buffer = list.get(id);
    while (reload.again && buffer && !buffer.modified) {
      reload.again = false;
      // A file being replaced is gone for a moment: the change that follows reads the new one.
      failed = await read(buffer).then(
        () => undefined,
        (error: unknown) => ({ error }),
      );
      buffer = list.get(id);
    }
    if (failed && !reload.again) throw failed.error;
  };

  /** "joined": a reload that was running takes this change too. "edited": edits stopped it. */
  const reload = async (id: string): Promise<"reloaded" | "joined" | "edited"> => {
    const running = reloading.get(id);
    if (running) {
      running.again = true;
      await running.ended;
      return "joined";
    }
    const mine = { again: true, ended: Promise.resolve() };
    reloading.set(id, mine);
    mine.ended = readAgain(id, mine).finally(() => reloading.delete(id));
    await mine.ended;
    return mine.again ? "edited" : "reloaded";
  };

  return async (args: unknown): Promise<string> => {
    const path = onePath((args as { path?: string } | undefined)?.path ?? "");
    const buffer = list.byPath(path);
    if (!buffer) return "not open";
    // The watch fires for the app's own write too: just saved and unchanged since means it.
    const saved = savedAt.get(path);
    if (saved !== undefined && Date.now() - saved < OWN_SAVE_MS && !buffer.modified) {
      savedAt.delete(path);
      return "own-save";
    }
    const { commands, settings } = hub;
    const rule = settings.get<"reload" | "ask" | "ignore">("desk.files.on-change", "reload");
    if (rule === "ignore") return "ignored";
    if (rule === "reload" && !buffer.modified) {
      const how = await reload(buffer.id);
      if (how === "reloaded")
        notify({
          caller: "desk",
          title: say("filesReloaded", { name: buffer.name }),
          body: say("filesReloadedBody"),
        });
      if (how !== "edited") return "reloaded";
    }
    const now = list.get(buffer.id);
    if (!now) return "not open";
    const title = say("filesChanged", { name: now.name });
    notify({ caller: "desk", title, level: "warning" });
    const choice = await pickFileChoice(commands, title, [
      {
        id: "reload",
        label: say("filesReload"),
        detail: now.modified ? say("filesReloadLoses") : "",
      },
      { id: "keep", label: say("filesKeep") },
    ]);
    if (choice !== "reload") return "kept";
    await revert(now.id);
    return "reloaded";
  };
}
