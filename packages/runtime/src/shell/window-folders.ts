/**
 * The folders the desk's Git, Git Studio and terminal windows show (JN-06, ADR 0766), so an agent
 * at work points at the ones where its work lands. Each app says it in a command it already has:
 * the open repository's root (`endue.git.state`, `endue.git-studio.state`) and each terminal's
 * folder (`endue.terminal.sessions`). They are read only while a local agent's run works and such
 * a window is on the desktop in front, and again when a run starts or such a window opens; the
 * store keeps what they said (`windowFolders`). An agent looks at the Git windows on the repository
 * its run's folder is in, and at a terminal whose folder is inside that repository
 * (`windowsOnFolder`).
 */
import { windowApps } from "../surface/placed";
import { windowsOf } from "./actions";
import type { ShellCtx } from "./context";
import type { DeskState } from "./state";

/** What a window shows: a repository's root, or a shell's folder. */
export interface WindowFolder {
  window: string;
  kind: "repo" | "shell";
  folder: string;
}

const rootOf = (result: unknown): string[] => {
  const root = (result as { root?: unknown } | null)?.root;
  return typeof root === "string" && root ? [root] : [];
};
const cwdsOf = (result: unknown): string[] =>
  Array.isArray(result)
    ? result.flatMap((t) => (typeof t?.cwd === "string" && t.cwd ? [t.cwd] : []))
    : [];

/** The apps whose windows show a folder: the command each says it with, and how to read it. */
const READS: Record<string, { command: string; kind: WindowFolder["kind"]; of: typeof rootOf }> = {
  "endue.git": { command: "endue.git.state", kind: "repo", of: rootOf },
  "endue.git-studio": { command: "endue.git-studio.state", kind: "repo", of: rootOf },
  "endue.terminal": { command: "endue.terminal.sessions", kind: "shell", of: cwdsOf },
};

const trimmed = (path: string) => path.replace(/[\\/]+$/, "");
/** Whether `path` is `folder` or lies inside it. */
export const within = (path: string, folder: string) => {
  const [p, f] = [trimmed(path), trimmed(folder)];
  return p === f || p.startsWith(`${f}/`) || p.startsWith(`${f}\\`);
};

/** The windows of the desktop in front whose app says a folder, with that app. */
function folderWindows(s: DeskState): { window: string; app: string }[] {
  return windowsOf(s).flatMap((w) =>
    windowApps(s, w.id)
      .filter((app) => app in READS)
      .map((app) => ({ window: w.id, app })),
  );
}

/**
 * The windows of the desktop in front on `folders` (a run's working folders): the Git windows on
 * the repository each folder is in, and the terminals inside that repository (or inside the
 * folder, when no Git window shows its repository).
 */
export function windowsOnFolder(s: DeskState, folders: readonly string[]): string[] {
  if (!folders.length) return [];
  const front = new Set(windowsOf(s).map((w) => w.id));
  const shown = s.windowFolders.filter((f) => front.has(f.window));
  const repos = folders.map((folder) => {
    const roots = shown.filter((f) => f.kind === "repo" && within(folder, f.folder));
    return roots.map((f) => f.folder).sort((a, b) => b.length - a.length)[0] ?? folder;
  });
  const on = shown.filter((f) =>
    repos.some((repo) =>
      f.kind === "repo" ? trimmed(f.folder) === trimmed(repo) : within(f.folder, repo),
    ),
  );
  return [...new Set(on.map((f) => f.window))];
}

/** The folders local agent `agent`'s runs work in now; only runs `runs` names, when given. */
export function runFolders(s: DeskState, agent: string, runs?: ReadonlySet<string>): string[] {
  return s.localRuns
    .filter((r) => r.agent === agent && r.state === "running" && (!runs || runs.has(r.runId)))
    .map((r) => r.cwd)
    .filter((cwd) => !!cwd);
}

/** Keep the store's `windowFolders`; returns its end. */
export function mountWindowFolders(ctx: Pick<ShellCtx, "store" | "runtime">): () => void {
  let asked = 0;
  const read = async () => {
    const s = ctx.store.get();
    const windows = folderWindows(s);
    const working = s.localRuns.some((r) => r.state === "running");
    const turn = ++asked;
    if (!working || !windows.length) {
      if (s.windowFolders.length) ctx.store.set({ windowFolders: [] });
      return;
    }
    const apps = [...new Set(windows.map((w) => w.app))];
    const said = await Promise.all(
      apps.map(async (app): Promise<[string, string[]]> => {
        const how = READS[app];
        if (!how || !ctx.runtime.commands.has(how.command)) return [app, []];
        const result = await ctx.runtime.commands.run(how.command, {}).catch(() => undefined);
        return [app, how.of(result)];
      }),
    );
    // A later read took its place.
    if (turn !== asked) return;
    const of = new Map(said);
    const windowFolders = windows.flatMap(({ window, app }) =>
      (of.get(app) ?? []).map((folder) => ({ window, kind: READS[app]?.kind ?? "shell", folder })),
    );
    if (JSON.stringify(windowFolders) !== JSON.stringify(ctx.store.get().windowFolders))
      ctx.store.set({ windowFolders });
  };
  const off = ctx.store.watch(
    (s) => [folderWindows(s), s.localRuns.filter((r) => r.state === "running").map((r) => r.runId)],
    () => void read(),
  );
  void read();
  return () => {
    off();
    asked++;
  };
}
