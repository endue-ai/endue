/**
 * What the talk line's list finds as the person types (ADR 0732): what the palette's window found,
 * read here so the line is the one place to search the desk. Without a DOM.
 *
 * Two kinds of answer. What the desk knows at once (its commands, the installed apps, the open
 * windows) is rated as typed, and what holds the words whole is `strong`: it stands over the
 * line's own option, so Enter runs it. The rest follows that option, in groups, and arrives when
 * it does: commands and apps that match in pieces, the settings, what apps' palette providers
 * answer, what apps published (`search.query`) and this computer's index (`search.system`), each
 * only where its row's own words hold what was typed, and only for a name, a few words: a
 * sentence said to Eris is searched for nowhere. Nothing that arrives late moves what Enter does.
 * With nothing typed, the list is what was run from here last.
 */
import type { AppInfo, BridgeClient, PaletteResult, SearchHit } from "@endue-ai/bridge";
import { foundWindows } from "../arrange/find";
import type { CommandInfo } from "../commands";
import { reportFailure, runGesture } from "../gesture";
import { selectionText } from "../sweep/model";
import { appIcon } from "./app-icons";
import type { ShellCtx } from "./context";
import type { IconName } from "./icons";
import { better, rate } from "./talk-rank";

export type FoundKind =
  | "command"
  | "app"
  | "window"
  | "setting"
  | "document"
  | "file"
  | "application"
  | "result";

/** One thing found: what its row says and what choosing it does. */
export interface Found {
  /** What it is, whatever arrives around it. */
  key: string;
  kind: FoundKind;
  title: string;
  /** Quieter words after the title: what kind of thing it is, or where it is. */
  detail?: string;
  icon: IconName;
  /** A command's keys. */
  keys?: string;
  /** What Enter does, in words, and does. */
  does: string;
  /** Enter leaves the line open: a command that asks for its values asks them there. */
  stay?: boolean;
  run(): unknown;
  /** What Mod+Enter does when it is something else; `stay` leaves the line open for what to say. */
  also?: { does: string; stay?: boolean; run(): unknown };
}

export interface Finder {
  /** The line opened: read what was run from here last and who answers queries. */
  open(): void;
  /** The person typed `text`. */
  ask(text: string): void;
  /** What stands over the line's own option, and what follows it. */
  found(): { strong: Found[]; rest: Found[] };
  /** What was run from here last, for the empty line. */
  recent(): Found[];
  /** `found` was chosen: it leads the recent ones from now on. */
  remember(found: Found): void;
  dispose(): void;
}

export interface FinderDeps {
  /** The core, for what apps published and this computer's index; a desk without one finds less. */
  core?: Pick<BridgeClient, "call">;
  /** A file goes with the next line; a command's values are asked on the line (ADR 0755). */
  attach(path: string): void;
  askArgs(command: CommandInfo): void;
}

/** Rows over the line's own option, rows a group gives, rows of commands and apps found in pieces. */
export const LIMITS = { strong: 6, group: 5, loose: 3, recent: 5 } as const;
/** The shortest query, trimmed, that providers and the indexes are asked. */
const SHORTEST = 2;
/**
 * The longest that is still a name to look for, in words and in characters: past it the person is
 * saying something to Eris, and nobody is asked to search for a sentence.
 */
const NAME = { words: 4, chars: 64 } as const;
const named = (query: string) =>
  query.length >= SHORTEST && query.length <= NAME.chars && query.split(/\s+/).length <= NAME.words;
/** How long the typing rests before the indexes are asked, as the palette waits. */
export const PAUSE_MS = 120;
const HISTORY = "talk.history";
const PROVIDERS = "desk.palette.providers";
const READ = { permission: "search:read" } as const;
const SYSTEM = { permission: "search:system" } as const;
/** Commands the list never offers: the palette's own, and what opens this line. */
const OWN = new Set([
  "desk.palette.open",
  "desk.palette.pick",
  "desk.palette.cancel",
  "desk.palette.items",
  PROVIDERS,
  "desk.shell.talk",
  "desk.shell.find",
  "desk.shell.pick",
]);
/** The providers whose results may run any command: the desk's own and the palette's (ADR 0432). */
const ANY = new Set(["desk", "desk.palette"]);

interface Provider {
  command: string;
  title: string;
  owner?: string;
}

/** Where a file is, as its row shows it: its folder, home as `~`, a long one cut at its start. */
export function folderOf(path: string, most = 36): string {
  const separator = path.includes("/") ? "/" : "\\";
  const parts = path.split(separator);
  parts.pop();
  const folder =
    parts.join(separator).replace(/^(?:\/Users|\/home|[A-Za-z]:\\Users)[\\/][^\\/]+/, "~") ||
    separator;
  if (folder.length <= most) return folder;
  const segments = folder.split(separator);
  let end = segments.pop() ?? "";
  while (segments.length > 0 && end.length + (segments.at(-1)?.length ?? 0) + 1 <= most - 2)
    end = `${segments.pop()}${separator}${end}`;
  return `…${separator}${end}`;
}

const isResult = (value: unknown): value is PaletteResult => {
  const r = value as Partial<PaletteResult> | null;
  return (
    !!r &&
    typeof r.id === "string" &&
    typeof r.title === "string" &&
    Array.isArray(r.actions) &&
    r.actions.length > 0 &&
    r.actions.every((a) => a && typeof a.command === "string" && typeof a.title === "string")
  );
};

export function createFinder(ctx: ShellCtx, deps: FinderDeps, changed: () => void): Finder {
  const { commands, settings } = ctx.runtime;
  const gesture = (id: string, args?: unknown) => runGesture(ctx.runtime, id, args);
  let asked = "";
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let strong: Found[] = [];
  let loose: Found[] = [];
  /** What arrived for the text asked, by who answered, in the order the list shows them. */
  let groups = new Map<string, Found[]>();
  let providers: Provider[] = [];
  let history: string[] = [];

  const command = (c: CommandInfo): Found => {
    const keys = ctx.keyOf(c.id);
    // One that needs values asks for each on the line, then runs.
    const ask = c.needs === "args";
    return {
      key: `command:${c.id}`,
      kind: "command",
      title: c.title,
      icon: "terminal",
      ...(keys ? { keys } : {}),
      does: ctx.tr("findRun"),
      ...(ask ? { stay: true } : {}),
      run: () => (ask ? deps.askArgs(c) : gesture(c.id)),
    };
  };
  const app = (info: AppInfo): Found => ({
    key: `app:${info.id}`,
    kind: "app",
    title: info.manifest?.name ?? info.id,
    detail: ctx.tr("findApp"),
    icon: appIcon(info.id),
    does: ctx.tr("findOpen"),
    run: () => gesture("desk.apps.open", { app: info.id }),
  });
  /** A provider's result: Enter its first action, Mod+Enter its second. */
  const result = (provider: string, r: PaletteResult, kind: FoundKind, icon: IconName): Found => {
    const [first, second] = r.actions;
    return {
      key: `${provider}:${r.id}`,
      kind,
      title: r.title,
      ...(r.detail ? { detail: r.detail } : {}),
      icon,
      does: first?.title ?? "",
      run: () => first && gesture(first.command, first.args),
      ...(second
        ? { also: { does: second.title, run: () => gesture(second.command, second.args) } }
        : {}),
    };
  };
  /** An open window: Enter goes to it, Mod+Enter hands it to Eris with the next line. */
  const window_ = (r: PaletteResult): Found => {
    const found = result("window", r, "window", "floating");
    const with_ = () => {
      const placed = Object.values(ctx.store.get().wm.windows)
        .flat()
        .find((w) => w.id === r.id);
      const seen = {
        id: r.id,
        title: r.title,
        app: placed?.app ?? "",
        box: { x: placed?.x ?? 0, y: placed?.y ?? 0, w: placed?.w ?? 0, h: placed?.h ?? 0 },
      };
      const context = { label: r.title, text: selectionText([seen]) };
      ctx.store.set((s) => ({ sweep: { ...s.sweep, context } }));
    };
    return { ...found, also: { does: ctx.tr("findAttach"), stay: true, run: with_ } };
  };
  /** Data an app published: its app opens, then the command the app named for it runs. */
  const document = (hit: SearchHit): Found => {
    const open = async () => {
      try {
        await commands.run("desk.apps.open", { app: hit.app, waitForReady: !!hit.command });
        if (!hit.command) return;
        const still = commands.list().some((c) => c.id === hit.command && c.provider === hit.app);
        if (!still) throw new Error(ctx.tr("findGone"));
        await commands.run(hit.command, hit.args);
      } catch (error) {
        reportFailure(ctx.runtime.notify, ctx.tr("findFailed", { what: hit.title }), error);
      }
    };
    const name = apps().find((a) => a.id === hit.app)?.manifest?.name ?? hit.app ?? "";
    return {
      key: `document:${hit.id}`,
      kind: "document",
      title: hit.title,
      detail: hit.detail || name,
      icon: hit.app ? appIcon(hit.app) : "note",
      does: ctx.tr("findOpen"),
      run: open,
    };
  };
  /** A file or an application of this computer's index: the system opens it. */
  const system = (hit: SearchHit): Found => {
    const file = hit.kind === "file";
    const path = hit.detail ?? "";
    const open = () =>
      deps.core
        ?.call("search.open", { id: hit.id, scope: SYSTEM })
        .catch((error: unknown) =>
          reportFailure(ctx.runtime.notify, ctx.tr("findFailed", { what: hit.title }), error),
        );
    return {
      key: `system:${hit.id}`,
      kind: file ? "file" : "application",
      title: hit.title,
      detail: ctx.tr(file ? "findFile" : "findApplication", { x: path ? folderOf(path) : "" }),
      icon: file ? "file" : "box",
      does: ctx.tr("findOpen"),
      run: open,
      ...(file && path
        ? { also: { does: ctx.tr("findAttach"), stay: true, run: () => deps.attach(path) } }
        : {}),
    };
  };

  const apps = (): AppInfo[] =>
    (ctx.runtime.apps?.listed?.() ?? []).filter(
      (a) => a.status === "ready" && a.manifest?.kind === "ui" && a.id !== "desk.palette",
    );
  /** The commands the list offers: not its own, not a provider's, none whose args cannot be typed. */
  const offered = (): CommandInfo[] => {
    const hidden = new Set([...OWN, ...providers.map((p) => p.command)]);
    return commands.list().filter((c) => !hidden.has(c.id) && c.needs !== "structure");
  };

  /** What the desk knows at once, rated: the whole matches, and those in pieces. */
  const rateNow = (query: string) => {
    const things = [
      ...apps().map((a) => ({ found: app(a), others: [a.id] })),
      ...offered().map((c) => ({ found: command(c), others: [c.id, ...c.keywords] })),
      ...foundWindows(ctx, query, LIMITS.group).map((r) => ({ found: window_(r), others: [] })),
    ];
    const rated = things
      .map(({ found, others }, index) => ({ found, index, ...rate(query, found.title, others) }))
      .filter((r) => r.score > 0 || r.found.kind === "window")
      .sort(better);
    // A window found by its app or its desktop alone is no whole match of what was typed.
    strong = rated
      .filter((r) => r.whole)
      .slice(0, LIMITS.strong)
      .map((r) => r.found);
    const pieces = rated.filter((r) => !r.whole);
    loose = [
      ...pieces.filter((r) => r.found.kind === "window"),
      ...pieces.filter((r) => r.found.kind !== "window").slice(0, LIMITS.loose),
    ].map((r) => r.found);
  };

  /**
   * What `group` answered for the text asked. A row stays only when its own words show why it is
   * there: its title or its detail holds what was typed. An index also answers with what holds
   * the words somewhere inside, and a line said to Eris would list things it does not name.
   */
  const arrived = (mine: number, group: string, rows: Found[]) => {
    if (mine !== turn) return;
    const shown = rows
      .filter((f) => rate(asked, f.title, f.detail ? [f.detail] : []).score > 0)
      .slice(0, LIMITS.group);
    if (shown.length > 0) groups.set(group, shown);
    else if (!groups.delete(group)) return;
    changed();
  };
  /** Ask who answers queries: the settings, the apps' providers, then the two indexes. */
  const askOthers = (query: string, mine: number) => {
    for (const p of providers) {
      const owner = p.owner ?? p.command.slice(0, p.command.lastIndexOf("."));
      if (p.command === "desk.windows.find") continue;
      const kind = p.command === "desk.settings.find" ? "setting" : "result";
      void commands.run(p.command, { query, limit: LIMITS.group }).then(
        (answer) => {
          const results = ((answer as { results?: unknown } | undefined)?.results ??
            []) as unknown[];
          const own = (r: PaletteResult) => ({
            ...r,
            actions: ANY.has(owner)
              ? r.actions
              : r.actions.filter((a) => a.command.startsWith(`${owner}.`)),
          });
          const rows = (Array.isArray(results) ? results : [])
            .filter(isResult)
            .map(own)
            .filter((r) => r.actions.length > 0)
            .map((r) => result(p.command, r, kind, kind === "setting" ? "settings" : "search"));
          arrived(mine, p.command, rows);
        },
        () => {},
      );
    }
    const core = deps.core;
    if (!core) return;
    timer = setTimeout(() => {
      void core.call("search.query", { query, limit: 40, scope: READ }).then(
        ({ hits }) =>
          arrived(mine, "documents", hits.filter((h) => h.kind === "document").map(document)),
        () => {},
      );
      void core.call("search.system", { query: query.slice(0, 256), scope: SYSTEM }).then(
        ({ hits }) => arrived(mine, "system", hits.map(system)),
        () => {},
      );
    }, PAUSE_MS);
  };

  return {
    open() {
      void commands.run(PROVIDERS).then(
        (list) => {
          providers = Array.isArray(list) ? (list as Provider[]) : [];
        },
        () => {},
      );
      void deps.core?.call("store.get", { key: HISTORY }).then(
        (stored) => {
          const value = (stored as { value?: unknown }).value;
          if (Array.isArray(value)) history = value.filter((v) => typeof v === "string");
          if (asked === "") changed();
        },
        () => {},
      );
    },
    ask(text) {
      const query = text.trim().slice(0, 500);
      // What the desk knows is read again each time: its commands and its windows come and go.
      if (query === "") strong = loose = [];
      else rateNow(query);
      if (query === asked) return;
      asked = query;
      turn += 1;
      clearTimeout(timer);
      groups = new Map();
      if (named(query)) askOthers(query, turn);
    },
    found() {
      const keys = new Set(strong.map((f) => f.key));
      const later = [...groups.values()].flat();
      return { strong, rest: [...loose, ...later].filter((f) => !keys.has(f.key)) };
    },
    recent() {
      const known = new Map<string, Found>([
        ...apps().map((a) => [`app:${a.id}`, app(a)] as const),
        ...offered().map((c) => [`command:${c.id}`, command(c)] as const),
      ]);
      return history.flatMap((key) => known.get(key) ?? []).slice(0, LIMITS.recent);
    },
    remember(found) {
      if (found.kind !== "command" && found.kind !== "app") return;
      const most = Number(settings.get("desk.palette.history", 50)) || 50;
      history = [found.key, ...history.filter((key) => key !== found.key)].slice(0, most);
      void deps.core?.call("store.set", { key: HISTORY, value: history }).catch(() => {});
    },
    dispose() {
      turn += 1;
      clearTimeout(timer);
    },
  };
}
