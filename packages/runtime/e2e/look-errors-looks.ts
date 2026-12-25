// The apps that look-errors.spec.ts looks at, and what fails in each: the machine under a page answers
// its bridge calls with an error of the system's, and the page is brought to where it says so.
import type { Page } from "@playwright/test";

type Call = (method: string, params: Record<string, unknown>) => unknown;
/** The bridge refuses: its code, and what the system wrote. */
const refuse = (code: string, message: string) => Object.assign(new Error(message), { code });
/** A program that ends with an error of its own. */
const ends = (err: string, code = 1) => ({ out: "", err: `${err}\n`, code });

export interface Look {
  folder: string;
  /** What fails, when it is another thing than the app's first read. */
  what?: string;
  language?: string;
  state?: unknown;
  /** Bridge methods and commands (`cmd:<id>`) the page calls, besides the usual. */
  methods?: string[];
  commands?: string[];
  call: Call;
  go?: (page: Page) => Promise<unknown>;
  /** The system's own words, which only Details may show. */
  raw: RegExp;
}
/** An engine that answers, with one stopped container whose port is taken. */
const taken: Call = (_method, params) => {
  const [asked = ""] = params.args as string[];
  if (asked === "start")
    return ends(
      "Error response from daemon: driver failed programming external connectivity on endpoint web-1: Bind for 0.0.0.0:8080 failed: port is already allocated",
    );
  const row =
    asked === "version"
      ? { Client: { Version: "29.8.1" }, Server: { Version: "29.8.1", Os: "linux", Arch: "arm64" } }
      : { id: "07879365b0f1", names: "web-1", image: "nginx:1.29", state: "exited", status: "" };
  return { out: ["version", "ps"].includes(asked) ? JSON.stringify(row) : "", err: "", code: 0 };
};
const DAEMON =
  "Cannot connect to the Docker daemon at unix:///Users/sample/.docker/run/docker.sock. Is the docker daemon running?";

const button = (name: string) => (page: Page) =>
  page.getByRole("button", { name, exact: true }).click();
type Host = Record<"invoke" | "command", (id: string, args: unknown) => Promise<unknown>> & {
  started?: unknown;
};
/** Asks the app once it started, as the desk does: what fails in its answer is what is looked at. */
const asks =
  (how: "invoke" | "command") =>
  (id: string, args: Record<string, unknown>) =>
  async (page: Page) => {
    await page.waitForFunction(() => (window as unknown as { __lkHost?: Host }).__lkHost?.started);
    await page.evaluate(
      ([how, id, args]) =>
        (window as unknown as { __lkHost: Host }).__lkHost[how](id, args).catch(() => undefined),
      [how, id, args] as const,
    );
  };
/** One of the app's own commands. */
const invoke = asks("invoke");
/** What the desk asks of an app that opens files (`desk.files.visit`). */
const request = asks("command");
const broken = (code: string, message: string) => () => {
  throw refuse(code, message);
};

/** An app of the list the desk gives (`app.list`). */
const NOTES = {
  id: "endue.notes",
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: { id: "endue.notes", name: "Notes", version: "0.1.0", kind: "ui", permissions: [] },
};

export const LOOKS: Look[] = [
  { folder: "docker", call: () => ends(DAEMON), raw: /Cannot connect/ },
  {
    folder: "docker",
    what: "action",
    call: taken,
    go: invoke("endue.docker.start", { container: "web-1" }),
    raw: /Error response/,
  },
  { folder: "docker-studio", call: () => ends(DAEMON), raw: /Cannot connect/ },
  {
    folder: "git-studio",
    state: { repo: "/tmp/lumen" },
    call: () => ends("fatal: not a git repository (or any of the parent directories): .git", 128),
    raw: /fatal:/,
  },
  {
    folder: "git-studio",
    what: "action",
    call: () => ends("fatal: not a git repository (or any of the parent directories): .git", 128),
    go: invoke("endue.git-studio.open", { path: "/tmp/lumen" }),
    raw: /fatal:/,
  },
  {
    folder: "network",
    call: broken("permission_denied", "proc.spawn: permission_denied: /usr/sbin/arp"),
    raw: /permission_denied/,
  },
  {
    folder: "network",
    what: "scan",
    call: broken("timeout", "proc.spawn: /sbin/route: timed out"),
    raw: /timed out/,
  },
  {
    folder: "ports",
    call: broken("timeout", "proc.spawn: /usr/sbin/lsof: timed out"),
    raw: /timed out/,
  },
  {
    folder: "database",
    methods: ["dialog.open", "fs.read"],
    call: (method) => {
      if (method === "dialog.open") return { cancelled: false, paths: ["~/shop/connections.json"] };
      throw refuse("io_error", "Input/output error (os error 5)");
    },
    go: invoke("endue.database.import-connections", {}),
    raw: /os error/,
  },
  {
    folder: "local-models",
    methods: ["net.fetch", "net.connect", "fs.read", "fs.stat", "fs.list"],
    call: broken("io_error", "spawn curl ENOENT"),
    go: async (page) => {
      await button("Discover")(page);
      await page.getByRole("searchbox").last().fill("qwen");
      await page.keyboard.press("Enter");
    },
    raw: /ENOENT/,
  },
  {
    folder: "routines",
    commands: ["desk.routines.list", "desk.routines.runs"],
    call: broken("io_error", "SQLITE_BUSY: database is locked"),
    raw: /SQLITE/,
  },
  {
    folder: "android-emulator",
    call: broken("not_found", "spawn adb ENOENT"),
    go: button("Refresh devices"),
    raw: /ENOENT/,
  },
  {
    folder: "shortcuts",
    commands: ["desk.shortcuts.list"],
    call: broken(
      "io_error",
      "EACCES: permission denied, open '/Users/sample/.desk/shortcuts.json'",
    ),
    raw: /EACCES/,
  },
  {
    folder: "launcher",
    methods: ["app.list"],
    commands: ["desk.apps.names", "desk.apps.official"],
    call: broken(
      "io_error",
      "ENOENT: no such file or directory, scandir '/Users/sample/.desk/apps'",
    ),
    go: invoke("endue.launcher.open", {}),
    raw: /ENOENT/,
  },
  {
    folder: "knowledge",
    methods: ["data.query", "connector.list", "connector.sync"],
    call: broken("internal", "SqliteError: malformed JSON"),
    raw: /Sqlite/,
  },
  {
    folder: "mail",
    methods: ["data.query", "connector.list"],
    call: broken("offline", "getaddrinfo ENOTFOUND imap.example.com"),
    raw: /ENOTFOUND/,
  },
  {
    folder: "agents",
    methods: ["studio.call", "agents.list", "agents.call"],
    call: broken("timeout", "studio.call: timeout: 30000 ms"),
    raw: /30000/,
  },
  {
    folder: "social-studio",
    methods: ["data.query", "connector.list"],
    call: broken("internal", "SqliteError: malformed JSON"),
    raw: /Sqlite/,
  },
  {
    folder: "image-studio",
    methods: ["fs.read", "fs.stat", "fs.url", "fs.list"],
    call: broken("io_error", "EIO: i/o error, read"),
    go: invoke("endue.image-studio.open", { path: "~/Pictures/cover.png" }),
    raw: /EIO/,
  },
  // Files that do not open: what their app says in place of them, or in its status line.
  ...(
    [
      ["archives", "~/Downloads/trip.zip"],
      ["calendar", "~/Documents/team.ics"],
      ["data", "~/Documents/orders.json"],
      ["docs", "~/Documents/minutes.docx"],
      ["images", "~/Pictures/harbour.png"],
      ["notes", "~/Documents/trip.md"],
      ["player", "~/Movies/harbour.mp4"],
      ["reader", "~/Books/atlas.epub"],
      ["sheets", "~/Documents/budget.xlsx"],
      ["slides", "~/Documents/launch.pptx"],
      ["web", "~/Downloads/report.html"],
    ] as const
  ).map(
    ([folder, path]): Look => ({
      folder,
      methods: ["fs.read", "fs.stat", "fs.list", "fs.url", "fs.watch"],
      call: broken("io_error", "EIO: i/o error, read"),
      go: request("desk.files.visit", { buffer: "1", path }),
      raw: /EIO/,
    }),
  ),
  {
    folder: "explorer",
    methods: ["fs.list", "fs.watch", "perm.query"],
    call: broken("io_error", "EIO: i/o error, scandir '/Users/sample/Documents'"),
    raw: /EIO/,
  },
  {
    folder: "git",
    state: { root: "/tmp/lumen", view: "status" },
    call: () => ends("fatal: bad object HEAD", 128),
    raw: /fatal:/,
  },
  {
    folder: "terminal",
    call: broken("not_found", "spawn /bin/zsh ENOENT"),
    raw: /ENOENT/,
  },
  {
    folder: "traffic",
    call: broken("not_found", "spawn mitmdump ENOENT"),
    raw: /ENOENT/,
  },
  {
    folder: "screens",
    methods: ["net.connect"],
    call: broken("io_error", "connect ECONNREFUSED 192.168.0.12:5900"),
    go: invoke("endue.screens.connect", { host: "192.168.0.12" }),
    raw: /ECONNREFUSED/,
  },
  {
    folder: "browser",
    methods: ["web.open", "web.load"],
    call: broken("io_error", "net::ERR_NAME_NOT_RESOLVED"),
    go: invoke("endue.browser.open", { url: "https://example.com" }),
    raw: /ERR_NAME/,
  },
  // Lists and what is in them.
  ...(["chat", "day", "projects"] as const).map(
    (folder): Look => ({
      folder,
      methods: ["data.query", "data.get", "connector.list", "cmd.list", "fs.read"],
      call: broken("internal", "SqliteError: malformed JSON"),
      raw: /Sqlite/,
    }),
  ),
  {
    folder: "memory",
    methods: ["memory.list", "memory.search"],
    call: broken("io_error", "SQLITE_BUSY: database is locked"),
    raw: /SQLITE/,
  },
  {
    folder: "replay",
    methods: ["computer.replays.list"],
    call: broken("io_error", "EIO: i/o error, scandir"),
    raw: /EIO/,
  },
  {
    folder: "inspector",
    methods: ["app.list", "app.stats", "cmd.recent", "perm.list"],
    call: broken("internal", "TypeError: undefined is not an object"),
    raw: /TypeError/,
  },
  {
    folder: "sidebar",
    methods: ["app.list", "app.setEnabled"],
    call: (method) =>
      method === "app.list" ? { apps: [NOTES] } : broken("io_error", "EIO: i/o error, write")(),
    go: (page) => page.locator("label").filter({ hasText: "Notes" }).click(),
    raw: /EIO/,
  },
  {
    folder: "toolbar",
    methods: ["app.list"],
    call: () => ({
      apps: [{ ...NOTES, status: "failed", error: "ui/index.html: entry is missing" }],
    }),
    go: (page) => page.getByRole("button", { name: "Apps" }).click(),
    raw: /entry is missing/,
  },
  {
    folder: "palette",
    methods: ["search.query", "search.system"],
    call: broken("internal", "SqliteError: malformed JSON"),
    go: invoke("desk.palette.open", { query: "report" }),
    raw: /Sqlite/,
  },
  // The computer and its agents.
  {
    folder: "system",
    methods: ["system.state", "system.set", "system.act"],
    call: broken("internal", "osascript: execution error: -1743"),
    raw: /osascript/,
  },
  {
    folder: "mac-windows",
    methods: ["computer.windows", "computer.permissions.status"],
    call: broken("timeout", "computer.windows: timeout: 5000 ms"),
    raw: /5000/,
  },
  {
    folder: "local-agents",
    methods: ["agents.list", "agents.runs", "agents.sessions"],
    call: broken("io_error", "SQLITE_BUSY: database is locked"),
    raw: /SQLITE/,
  },
  {
    folder: "eris",
    methods: ["brain.conversations.list", "brain.conversations.get", "brain.say"],
    call: broken("io_error", "SQLITE_BUSY: database is locked"),
    go: (page) => page.getByRole("tab", { name: "Conversations" }).click(),
    raw: /SQLITE/,
  },
];
