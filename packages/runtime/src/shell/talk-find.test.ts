// @vitest-environment jsdom
// What the talk line's list finds as the person types (ADR 0732).
import type { AppInfo, SearchHit } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandInfo } from "../commands";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { createFinder, type Finder, folderOf, LIMITS, PAUSE_MS } from "./talk-find";

const command = (id: string, title: string, more: Partial<CommandInfo> = {}): CommandInfo => ({
  id,
  title,
  keywords: [],
  provider: "desk",
  ...more,
});
const app = (id: string, name: string, more: Partial<AppInfo> = {}) =>
  ({ id, enabled: true, status: "ready", manifest: { kind: "ui", name }, ...more }) as AppInfo;

describe("what the talk line's list finds", () => {
  let store: Store;
  let finder: Finder;
  let listed: CommandInfo[];
  let installed: AppInfo[];
  let stored: unknown;
  const run = vi.fn();
  const call = vi.fn();
  const notify = vi.fn();
  const attach = vi.fn();
  const askArgs = vi.fn();
  const changed = vi.fn();
  let wm: ReturnType<typeof testWindowManager>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    stored = undefined;
    listed = [
      command("desk.settings.open", "Settings", { keywords: ["settings", "preferences"] }),
      command("desk.settings.get", "Read settings", { keywords: ["settings"] }),
      command("desk.terminal.new", "New terminal"),
      command("desk.shell.desktop-rename", "Rename the desktop", { needs: "args" }),
      command("desk.windows.place-all", "Place every window", { needs: "structure" }),
      command("desk.palette.open", "Search Desk and this computer"),
      command("example.find", "Find in Example", { provider: "example.app" }),
      command("desk.shell.pick", "Pick one on the talk line"),
    ];
    installed = [
      app("endue.terminal", "Terminal"),
      app("endue.notes", "Notes"),
      app("desk.palette", "Palette"),
      app("desk.theme", "Theme", { manifest: { kind: "policy", name: "Theme" } as never }),
      app("endue.broken", "Broken", { status: "failed" as never }),
    ];
    run.mockImplementation(async (id: string) => {
      if (id === "desk.palette.providers")
        return [
          { command: "desk.windows.find", title: "Windows", owner: "desk" },
          { command: "desk.settings.find", title: "Settings", owner: "desk" },
          { command: "example.find", title: "Example", owner: "example.app" },
        ];
      if (id === "desk.settings.find")
        return {
          results: [
            {
              id: "setting:terminal.font",
              title: "Terminal font",
              detail: "Settings",
              kind: "setting",
              actions: [{ command: "desk.settings.open", title: "Open in Settings", args: {} }],
            },
            // Found by words its row does not show: the line does not list it.
            {
              id: "settings:general",
              title: "General",
              detail: "Settings",
              kind: "setting",
              actions: [{ command: "desk.settings.open", title: "Open in Settings", args: {} }],
            },
          ],
        };
      if (id === "example.find")
        return {
          results: [
            {
              id: "one",
              title: "Example terminal",
              actions: [
                { command: "example.app.open", title: "Open", args: { id: "one" } },
                { command: "example.app.copy", title: "Copy its link" },
                // Another app's command is not this provider's to offer (ADR 0432).
                { command: "desk.windows.close", title: "Close" },
              ],
            },
            { id: "two", title: "Not its own", actions: [{ command: "other.run", title: "Run" }] },
          ],
        };
      return undefined;
    });
    call.mockImplementation(async (method: string) => {
      if (method === "store.get") return stored === undefined ? {} : { value: stored };
      if (method === "search.query")
        return {
          hits: [
            { id: "app:endue.notes", title: "Notes", kind: "app", app: "endue.notes" },
            {
              id: "document:endue.notes:7",
              title: "Terminal tips",
              detail: "A note",
              kind: "document",
              app: "endue.notes",
              command: "endue.notes.open-note",
              args: { id: "7" },
            },
          ] satisfies SearchHit[],
        };
      if (method === "search.system")
        return {
          hits: [
            { id: "f1", title: "terminal.md", detail: "/Users/me/Notes/terminal.md", kind: "file" },
            {
              id: "a1",
              title: "Terminal",
              detail: "/Applications/Terminal.app",
              kind: "application",
            },
          ] satisfies SearchHit[],
        };
      return {};
    });
    store = new Store(emptyState("en"));
    wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    const ctx = {
      store,
      wm,
      keyOf: (id: string) => (id === "desk.settings.open" ? "⌘," : undefined),
      tr: (key: string, vars?: Record<string, string>) =>
        vars ? `${key} ${Object.values(vars).join(" ")}` : key,
      runtime: {
        commands: { list: () => listed, has: (id: string) => listed.some((c) => c.id === id), run },
        apps: { listed: () => installed },
        settings: { get: (_key: string, fallback: unknown) => fallback },
        notify,
      },
    } as unknown as ShellCtx;
    finder = createFinder(ctx, { core: { call } as never, attach, askArgs }, changed);
  });

  afterEach(() => {
    finder.dispose();
    vi.useRealTimers();
  });

  const titles = (rows: { title: string }[]) => rows.map((r) => r.title);
  /** Let the providers answer and the typing pause pass. */
  const arrive = () => vi.advanceTimersByTimeAsync(PAUSE_MS + 1);

  it("what_holds_the_words_whole_is_strong_at_once_the_best_first", () => {
    finder.ask("sett");
    // By its own name before one that only lists the word, and nothing waited for.
    expect(titles(finder.found().strong)).toEqual(["Settings", "Read settings"]);
    expect(finder.found().strong[0]).toMatchObject({
      kind: "command",
      keys: "⌘,",
      does: "findRun",
    });
    expect(call).not.toHaveBeenCalled();
  });

  it("an_app_and_a_command_that_match_stand_together_and_the_palettes_own_stay_out", () => {
    finder.open();
    finder.ask("term");
    const { strong } = finder.found();
    expect(titles(strong)).toEqual(["Terminal", "New terminal"]);
    expect(strong[0]).toMatchObject({ kind: "app", detail: "findApp", does: "findOpen" });
    void strong[0]?.run();
    expect(run).toHaveBeenCalledWith("desk.apps.open", { app: "endue.terminal" });
    // Neither the palette's commands, nor one whose args cannot be typed, nor a policy, nor an
    // app that failed.
    finder.ask("pal");
    expect(finder.found().strong).toEqual([]);
    // Nor the line's own way of asking one of many.
    finder.ask("pick one");
    expect(finder.found().strong).toEqual([]);
    finder.ask("place");
    expect(finder.found().strong).toEqual([]);
    finder.ask("theme");
    expect(finder.found().strong).toEqual([]);
    finder.ask("broken");
    expect(finder.found().strong).toEqual([]);
  });

  it("an_app_goes_by_its_window_title_in_the_desks_language_and_its_english_name_finds_it_too", () => {
    // A desk in Korean: the core's list carries each window's title in it (ADR 0458), and Terminal
    // has a command that closes its terminal (issue 1692).
    installed[0] = app("endue.terminal", "Terminal", {
      manifest: { kind: "ui", name: "Terminal", surfaces: [{ id: "main", title: "터미널" }] },
    } as Partial<AppInfo>);
    listed.push(command("endue.terminal.close", "터미널 닫기", { provider: "endue.terminal" }));
    finder.open();
    finder.ask("터미널");
    const { strong } = finder.found();
    expect(titles(strong)).toEqual(["터미널", "터미널 닫기"]);
    expect(strong[0]).toMatchObject({ kind: "app", does: "findOpen" });
    void strong[0]?.run();
    expect(run).toHaveBeenCalledWith("desk.apps.open", { app: "endue.terminal" });
    // The English name finds it whole too, after what holds the word in its own title.
    finder.ask("terminal");
    expect(titles(finder.found().strong)).toContain("터미널");
  });

  it("a_command_that_needs_args_asks_for_them_on_the_line_which_stays_open", () => {
    finder.ask("rename");
    const rename = finder.found().strong[0];
    expect(rename?.stay).toBe(true);
    void rename?.run();
    expect(askArgs).toHaveBeenCalledWith(
      expect.objectContaining({ id: "desk.shell.desktop-rename" }),
    );
    expect(run).not.toHaveBeenCalledWith("desk.shell.desktop-rename", expect.anything());
  });

  it("an_open_window_is_found_by_its_title_and_mod_enter_hands_it_to_eris", async () => {
    await wm.edit([{ op: "adopt", id: "endue.notes", title: "Notes" }]);
    finder.ask("notes");
    const { strong } = finder.found();
    expect(strong.map((f) => f.kind)).toEqual(["app", "window"]);
    const found = strong[1];
    void found?.run();
    expect(run).toHaveBeenCalledWith("desk.windows.focus", { window: "endue.notes" });
    expect(found?.also).toMatchObject({ does: "findAttach", stay: true });
    found?.also?.run();
    const context = store.get().sweep.context;
    expect(context?.label).toBe("Notes");
    expect(context?.text).toContain("window endue.notes");
  });

  it("the_rest_arrives_after_and_never_moves_what_is_strong", async () => {
    await vi.advanceTimersByTimeAsync(0);
    finder.open();
    await vi.advanceTimersByTimeAsync(0);
    finder.ask("term");
    const first = titles(finder.found().strong);
    expect(finder.found().rest).toEqual([]);
    await arrive();
    expect(changed).toHaveBeenCalled();
    expect(titles(finder.found().strong)).toEqual(first);
    const rest = finder.found().rest;
    // The settings, a provider's own results, what an app published, this computer's index.
    expect(rest.map((f) => [f.kind, f.title])).toEqual([
      ["setting", "Terminal font"],
      ["result", "Example terminal"],
      ["document", "Terminal tips"],
      ["file", "terminal.md"],
      ["application", "Terminal"],
    ]);
    const example = rest[1];
    expect(example).toMatchObject({ does: "Open", also: { does: "Copy its link" } });
    const file = rest[3];
    expect(file?.detail).toBe("findFile ~/Notes");
    void file?.run();
    expect(call).toHaveBeenCalledWith("search.open", {
      id: "f1",
      scope: { permission: "search:system" },
    });
    file?.also?.run();
    expect(attach).toHaveBeenCalledWith("/Users/me/Notes/terminal.md");
    // An application opens; it is nothing to attach.
    expect(rest[4]?.also).toBeUndefined();
  });

  it("what_an_app_published_opens_its_app_then_runs_the_command_it_named", async () => {
    finder.open();
    await vi.advanceTimersByTimeAsync(0);
    finder.ask("tips");
    await arrive();
    const tips = finder.found().rest.find((f) => f.kind === "document");
    listed.push(command("endue.notes.open-note", "Open a note", { provider: "endue.notes" }));
    await tips?.run();
    expect(run).toHaveBeenCalledWith("desk.apps.open", { app: "endue.notes", waitForReady: true });
    expect(run).toHaveBeenCalledWith("endue.notes.open-note", { id: "7" });
    // Its command gone meanwhile: said, and nothing else runs.
    listed.pop();
    run.mockClear();
    await tips?.run();
    expect(run).not.toHaveBeenCalledWith("endue.notes.open-note", expect.anything());
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  });

  it("an_answer_for_what_is_no_longer_typed_is_dropped_and_one_character_asks_nobody", async () => {
    finder.open();
    await vi.advanceTimersByTimeAsync(0);
    finder.ask("term");
    finder.ask("x");
    await arrive();
    expect(finder.found().rest).toEqual([]);
    expect(call).not.toHaveBeenCalledWith("search.system", expect.anything());
    finder.ask("");
    expect(finder.found()).toEqual({ strong: [], rest: [] });
  });

  it("a_sentence_said_to_eris_is_searched_for_nowhere", async () => {
    finder.open();
    await vi.advanceTimersByTimeAsync(0);
    run.mockClear();
    finder.ask("what should I do with the terminal today");
    await arrive();
    expect(run).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalledWith("search.system", expect.anything());
    expect(call).not.toHaveBeenCalledWith("search.query", expect.anything());
    expect(finder.found()).toEqual({ strong: [], rest: [] });
  });

  it("what_matches_in_pieces_follows_and_is_few", () => {
    listed.push(
      ...["Open notes file", "Open new folder", "Offer new font", "Order new form"].map((t, i) =>
        command(`example.c${i}`, t),
      ),
    );
    finder.ask("onf");
    const { strong, rest } = finder.found();
    expect(strong).toEqual([]);
    expect(rest).toHaveLength(LIMITS.loose);
  });

  it("the_empty_line_lists_what_was_run_from_here_last", async () => {
    stored = ["command:desk.terminal.new", "app:endue.notes", "command:gone.since"];
    finder.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(titles(finder.recent())).toEqual(["New terminal", "Notes"]);
    // Chosen, a command or an app leads from now on, and is kept.
    finder.ask("sett");
    const settings = finder.found().strong[0];
    if (!settings) throw new Error("no Settings");
    finder.remember(settings);
    expect(titles(finder.recent())).toEqual(["Settings", "New terminal", "Notes"]);
    expect(call).toHaveBeenCalledWith("store.set", {
      key: "talk.history",
      value: [
        "command:desk.settings.open",
        "command:desk.terminal.new",
        "app:endue.notes",
        "command:gone.since",
      ],
    });
  });

  it("a_files_folder_is_shown_short_with_home_as_a_tilde", () => {
    expect(folderOf("/Users/me/Notes/terminal.md")).toBe("~/Notes");
    expect(folderOf("/tmp/a.txt")).toBe("/tmp");
    expect(folderOf("/Users/me/a/very/long/path/of/many/folders/that/goes/on/file.txt")).toMatch(
      /^…\//,
    );
  });
});
