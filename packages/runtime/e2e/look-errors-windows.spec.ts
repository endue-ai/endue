// What a person sees when something fails in the desk's own windows (ADR 0932): the shell with a
// bridge that refuses, in light and dark, then at 360 px wide where the window can be that narrow.
// Each says it as an app's page does (look-errors.spec.ts), in the kit's panel.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { readable } from "./look-errors-panel";
import { DESK, openAgentWindow, openShell, openThemes, step } from "./shell-helpers";

test.use({ viewport: DESK, timezoneId: "UTC", locale: "en-US" });

interface Refusal {
  /**
   * The calls that fail: a path into the shell's bridge (a function, or an object whose every
   * function), or a method of the core's bridge (`core:account.settings.get`).
   */
  of: string[];
  method: string;
  code: string;
  /** What the core or the service wrote, which only Details may show. */
  message: string;
}
interface Look {
  name: string;
  refuse: Refusal;
  /** Opens the window, and answers with the part that holds the failure. */
  open(page: Page): Promise<Locator>;
  query?: string;
  /** What the panel says first, in English. */
  title: string;
  /** What the part says when there is nothing in it, which a failure must not say as well. */
  empty?: string;
  /** A dialog as large as the desk's own window lets it be: the least that is (window.rs). */
  least?: { width: number; height: number };
}

/** The calls named fail from now on, as the core refuses them. A listener (`onEvent`) stays. */
const refuse = (page: Page, refusal: Refusal) =>
  page.evaluate((refusal) => {
    const { method, code, message } = refusal;
    const no = async () => {
      const error = new Error(`${method}: ${code}: ${message}`);
      throw Object.assign(error, { name: "BridgeCallError", method, code });
    };
    const { stub } = window.__shell;
    const core = refusal.of.filter((of) => of.startsWith("core:")).map((of) => of.slice(5));
    const call = stub.call.bind(stub);
    stub.call = async (request, caller) =>
      core.includes(request.method)
        ? // biome-ignore lint/suspicious/noExplicitAny: a code of the bridge, named by the look
          { id: request.id, ok: false, error: { code: code as any, message } }
        : call(request, caller);
    for (const path of refusal.of) {
      if (path.startsWith("core:")) continue;
      const keys = path.split(".");
      const last = keys.pop() ?? "";
      // biome-ignore lint/suspicious/noExplicitAny: a path into the bridge, whatever it holds there
      let at: any = window.__shell.bridge;
      for (const key of keys) at = at[key];
      if (typeof at[last] === "function") at[last] = no;
      else
        for (const key of Object.keys(at[last]))
          if (typeof at[last][key] === "function" && !key.startsWith("on")) at[last][key] = no;
    }
  }, refusal);

const SIGNED_IN = "?lang=en&endue=signed-in";
const MISO = "ag_sample0000000000000000001";
const inSpace = (name: string, holds: string) => async (page: Page) => {
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const space = page.locator("[data-space-workspace]");
  await space.getByRole("button", { name, exact: true }).click();
  return space.locator(holds);
};
const inAgent = async (page: Page) => {
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  return page.locator(`[data-endue-agent-view="${MISO}"]`);
};
const SERVICE = "io_error";
const WROTE = "endue.ai answered 503: upstream connect error or disconnect/reset before headers";

const LOOKS: Look[] = [
  {
    name: "space-lobby",
    empty: "No lobby messages yet.",
    refuse: {
      of: ["studio.community"],
      method: "studio.lobby.view",
      code: SERVICE,
      message: WROTE,
    },
    open: inSpace("Lobby", "[data-space-community]"),
    title: "Could not read this. The service had a problem of its own. Try again in a while.",
  },
  {
    name: "space-documents",
    empty: "No documents",
    refuse: {
      of: ["studio.documents"],
      method: "studio.documents.list",
      code: "offline",
      message: "error sending request for url (https://endue.ai/v1/documents)",
    },
    open: inSpace("Documents", "[data-space-documents]"),
    title:
      "Could not read this. The service could not be reached. Check the connection, then try again.",
  },
  {
    name: "space-projects",
    empty: "No projects yet.",
    refuse: {
      of: ["studio.projects"],
      method: "studio.projects.list",
      code: "timeout",
      message: "deadline has elapsed",
    },
    open: inSpace("Projects", "[data-space-projects]"),
    title: "Could not read this. It did not answer in time. Try again in a moment.",
  },
  {
    name: "space-work",
    empty: "No work items",
    refuse: { of: ["studio.work"], method: "studio.work.list", code: SERVICE, message: WROTE },
    open: inSpace("Work", "[data-space-work]"),
    title: "Could not load this view. The service had a problem of its own. Try again in a while.",
  },
  {
    name: "space",
    refuse: { of: ["studio.space"], method: "studio.spaces.get", code: SERVICE, message: WROTE },
    async open(page) {
      await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
      return page.locator("[data-endue-space-view]");
    },
    title: "Could not read it. The service had a problem of its own. Try again in a while.",
  },
  {
    name: "space-directory",
    empty: "No matching spaces",
    refuse: {
      of: ["studio.spaces"],
      method: "studio.spaces.list",
      code: "offline",
      message: "dns error: failed to lookup address information",
    },
    async open(page) {
      await page.getByRole("button", { name: "Browse spaces" }).click();
      return page.locator("[data-space-directory]");
    },
    title:
      "Could not read this. The service could not be reached. Check the connection, then try again.",
  },
  {
    name: "agent-chat",
    refuse: {
      of: ["studio.thread"],
      method: "studio.messages.list",
      code: SERVICE,
      message: WROTE,
    },
    open: inAgent,
    title: "Could not read it. The service had a problem of its own. Try again in a while.",
  },
  {
    name: "agent-memory",
    empty: "No memories saved yet.",
    refuse: {
      of: ["studio.edit.memories"],
      method: "studio.memories.list",
      code: "timeout",
      message: "deadline has elapsed",
    },
    async open(page) {
      const view = await inAgent(page);
      await view.locator('[data-tab="studio"]').click();
      await view.locator("[data-key=studio-sheet-memory]").click();
      return view.getByRole("dialog", { name: "Memory" });
    },
    title: "Could not read this. It did not answer in time. Try again in a moment.",
  },
  {
    name: "local-agent",
    query: "?lang=en&localAgents=1",
    refuse: {
      of: ["localAgents.transcript"],
      method: "agents.transcript",
      code: "io_error",
      message: "No such file or directory (os error 2): /Users/sample/.codex/sessions/0f3c.jsonl",
    },
    async open(page) {
      await openAgentWindow(page, '[data-local-agent="codex"]');
      const codex = page.locator('[data-local-view="codex"]');
      await codex.locator(".session").filter({ hasText: "Speed up the image resizer" }).click();
      return codex;
    },
    title:
      "The conversation could not be read. It is not there. It may have been moved or removed. Check where it is, then try again.",
  },
  {
    name: "local-agents-list",
    query: "?lang=en&localAgents=1",
    empty: "No sessions",
    refuse: {
      of: ["localAgents.sessions"],
      method: "agents.sessions",
      code: "io_error",
      message: "Operation not permitted (os error 1): /Users/sample/.codex/sessions",
    },
    async open(page) {
      await openAgentWindow(page, '[data-local-agent="codex"]');
      return page.locator('[data-local-view="codex"]');
    },
    title:
      "The sessions could not be read. The system does not allow it to be opened. Check who may open it, or choose another place.",
  },
];

const inSettings = (section: string) => async (page: Page) => {
  await page.evaluate(
    (section) => window.__shell.desk.runtime.commands.run("desk.settings.open", { section }),
    section,
  );
  return page.locator(".desk-settings");
};

LOOKS.push(
  {
    name: "settings-account",
    query: "?lang=en&account=1",
    refuse: {
      of: ["core:account.settings.get"],
      method: "account.settings.get",
      code: "io_error",
      message: "endue answered 502: <html><title>502 Bad Gateway</title></html>",
    },
    open: inSettings("account"),
    title: "Your endue account could not be read",
  },
  {
    name: "settings-market",
    query: "?lang=en&account=1",
    refuse: {
      of: ["core:market.list"],
      method: "market.list",
      code: "offline",
      message: "error trying to connect: dns error: failed to lookup address information",
    },
    open: inSettings("market"),
    title: "The markets could not be read",
  },
  {
    name: "settings-apps",
    query: "?lang=en&installed=1",
    refuse: {
      of: ["core:app.setEnabled"],
      method: "app.setEnabled",
      code: "internal",
      message: "poisoned lock: another task failed inside",
    },
    async open(page) {
      const settings = await inSettings("apps")(page);
      await settings.locator('[data-key="apps-switch-market.clock"]').click();
      return settings.locator('[data-app-row="market.clock"]');
    },
    title:
      "Could not turn Clock off. The reason is not known. Try again. If it keeps happening, copy the details and show them to Eris.",
  },
  {
    name: "settings-apps-update",
    query: "?lang=en&installed=1",
    refuse: {
      of: ["core:app.install"],
      method: "app.install",
      code: "permission_denied",
      message: "sha256 does not match: want cccccccc, got 0f3c19aa",
    },
    async open(page) {
      const settings = await inSettings("apps")(page);
      await settings.locator('[data-key="apps-name-market.clock"]').click();
      const detail = settings.locator('[data-detail="market.clock"]');
      await detail.getByRole("button", { name: "Update", exact: true }).click();
      await detail.getByRole("alertdialog").getByRole("button", { name: "Install" }).click();
      return detail;
    },
    title:
      "Clock was not installed. What arrived is not what the market lists, or it changed since you reviewed it. Review it again, then install.",
  },
);

LOOKS.push(
  {
    name: "theme-market",
    query: "?lang=en&market=1",
    empty: "No market lists a theme.",
    refuse: {
      of: ["core:theme.market.list"],
      method: "theme.market.list",
      code: "offline",
      message: "error trying to connect: dns error: failed to lookup address information",
    },
    async open(page) {
      await openThemes(page);
      const studio = page.getByRole("dialog", { name: "Themes" });
      await studio.locator('[data-key="market"]').click();
      return studio;
    },
    title:
      "The markets could not be read. The service could not be reached. Check the connection, then try again.",
  },
  {
    name: "design-import",
    query: "?lang=en&designs=1",
    refuse: {
      of: ["core:theme.import"],
      method: "theme.import",
      code: "invalid_params",
      message: "manifest.designSystem: missing field `components` at line 1 column 214",
    },
    async open(page) {
      await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.design.studio"));
      const studio = page.getByRole("dialog", { name: "Design systems" });
      await studio.locator('input[type="file"]').setInputFiles({
        name: "round-corners-of-the-autumn-release.desk-theme",
        mimeType: "application/json",
        buffer: Buffer.from("{}"),
      });
      return studio;
    },
    title:
      "round-corners-of-the-autumn-release.desk-theme was not imported. It is not a design system file, or something in it is missing.",
    least: { width: 1024, height: 500 },
  },
);

/** Lays the window that holds `part` out at 360 px; Settings, over the desk, is as wide as that. */
async function narrow(page: Page, part: Locator, least = { width: 360, height: 640 }) {
  const id = await part.evaluate((el) => {
    const root = el.getRootNode();
    const from = root instanceof ShadowRoot ? root.host : el;
    return from.closest("section.surface")?.getAttribute("data-surface");
  });
  if (!id) return page.setViewportSize(least);
  await page.evaluate((id) => window.__shell.wm.place(id, { x: 640, y: 120, w: 360, h: 560 }), id);
  await step(page, 600);
}

for (const look of LOOKS)
  for (const scheme of ["light", "dark"] as const)
    test(`${look.name} says a failure a person can read in ${scheme}`, async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openShell(page, look.query ?? SIGNED_IN);
      await page.evaluate(
        (scheme) => window.__shell.desk.runtime.commands.run(`desk.theme.${scheme}`),
        scheme,
      );
      await refuse(page, look.refuse);
      const part = await look.open(page);
      await step(page, 400);
      const raw = new RegExp(
        look.refuse.message.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      );
      const panel = await readable(page, raw, part);
      await expect(panel.locator(".desk-error-title")).toHaveText(look.title);
      if (look.empty) await expect(part.getByText(look.empty, { exact: true })).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`${look.name}-${scheme}.png`) });
      await narrow(page, panel, look.least);
      const { width = 360 } = look.least ?? {};
      const box = await panel.boundingBox();
      expect.soft(box?.width, "the panel fits a narrow window").toBeLessThanOrEqual(width);
      if (look.least) await expect.soft(panel, "in sight").toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`${look.name}-${scheme}-360.png`) });
    });
