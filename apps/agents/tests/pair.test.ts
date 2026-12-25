// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { createView } from "../ui/view.js";
import { catalog, app as folder } from "./english";
import { mount, type StudioHandlers, settle } from "./harness";

// Agents and Local agents are a pair: each opens the other from a quiet button in its header,
// through desk.apps.open as the launcher does (#1763).
const PAGE = readFileSync(join(folder, "ui/index.html"), "utf8");
const en = (id: string) => catalog("en")[id] as string;

const signedOut: StudioHandlers = {
  "studio.agents.list": () => {
    throw new StubError("signed_out" as never, "Sign in");
  },
};

/** The page on its own markup, drawn by the controller, with the pair's button wired as main.js does. */
async function page(options: { studio?: StudioHandlers; opens?: (args: unknown) => unknown } = {}) {
  const body = /<body>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  const holder: { app?: Awaited<ReturnType<typeof mount>>["app"] } = {};
  const actions = new Proxy(
    { chat: {}, flow: {}, goal: {}, openPair: () => holder.app?.openPair() },
    { get: (target, name) => (name in target ? target[name as keyof typeof target] : vi.fn()) },
  );
  const view = createView(document, actions as never);
  const opened: unknown[] = [];
  const m = await mount({
    view,
    ...(options.studio ? { studio: options.studio } : {}),
    commands: {
      "desk.apps.open": (args) => {
        opened.push(args);
        return options.opens?.(args);
      },
    },
  });
  holder.app = m.app;
  await settle(m.host);
  return { ...m, opened };
}

/** The header's button named `name`, which must be there and shown. */
function headerButton(name: string) {
  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>("header .desk-header-actions button"),
  ];
  const button = buttons.find((b) => b.textContent?.trim() === name);
  if (!button) throw new Error(`no header button named ${name}`);
  expect(button.hidden).toBe(false);
  return button;
}

describe("the pair's button", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("opens Local agents from the header", async () => {
    const m = await page();
    const button = headerButton("Open Local agents");
    // A kit control, quiet beside the bar's one primary action.
    expect(button.classList.contains("desk-btn")).toBe(true);
    expect(button.classList.contains("desk-btn-quiet")).toBe(true);
    button.click();
    await settle(m.host);
    expect(m.opened).toEqual([{ app: "endue.local-agents" }]);
    expect(m.host.ran.filter((r) => r.name === "desk.apps.open")).toHaveLength(1);

    // In Studio it is there too.
    m.app.studio("endue:ag_miso");
    await settle(m.host);
    expect(m.last().route.page).toBe("studio");
    headerButton("Open Local agents").click();
    await settle(m.host);
    expect(m.opened).toHaveLength(2);

    // And signed out alike.
    document.body.replaceChildren();
    const out = await page({ studio: signedOut });
    expect(out.app.sides.endue.state).toBe("signed-out");
    headerButton("Open Local agents").click();
    await settle(out.host);
    expect(out.opened).toEqual([{ app: "endue.local-agents" }]);
    expect(en("pair.open")).toBe("Open Local agents");
  });

  it("says why Local agents did not open", async () => {
    const m = await page({
      opens: () => {
        throw new Error("Local agents is not installed");
      },
    });
    headerButton("Open Local agents").click();
    await settle(m.host);
    expect(m.opened).toHaveLength(1);
    const status = document.getElementById("status")?.textContent ?? "";
    expect(status).toContain(`${en("notice.pairFailed")} Local agents is not installed`);
    // Put away, it stays away when the page is drawn again.
    document.querySelector<HTMLElement>("#status .desk-error-close")?.click();
    m.app.redraw();
    expect(document.getElementById("status")?.textContent).toBe("");
    // Home stays.
    expect(m.last().route.page).toBe("home");
    expect(document.getElementById("page-home")?.hidden).toBe(false);
  });
});
