// @vitest-environment jsdom
// Settings › Apps, the one screen that manages apps (ADR 0930): every installed app with where it
// came from, its version, an update and why it is off, and its switch; a name opens its detail with
// when and why its version came, what it may do, and the market's own Update, Go back, Remove and
// Updates choice; a made app is removed after a question; the installer's and a folder's say what
// they cannot do. What failed says why and what to do, the core's words behind Details (ADR 0932).
// Korean on screen.
import type { AppInfo, MarketListing } from "@endue-ai/bridge";
import { BridgeClient, browserStub, StubError, type StubHandlers } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { Preferences } from "../core/preferences";
import { PolicyHub } from "../hub";
import { appNameKey, mountApps } from "./apps-manage";
import { ACME, button, listing, RELEASE } from "./market-fixtures";

const SIDEBAR = "endue.sidebar";
const DATABASE = "endue.database";
const CLOCK = "market.clock";
const TIMER = "local.timer";
const HELLO = "example.hello";
const DAY = "2027-01-02T12:00:00Z";
const LATER = "2027-01-09T12:00:00Z";

function app(id: string, name: string, more: Partial<AppInfo> = {}): AppInfo {
  return {
    id,
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest: { id, name, version: "1.0.0", kind: "ui", entry: "ui/index.html" } as never,
    ...more,
  };
}

const installedApps = (): AppInfo[] => [
  app(SIDEBAR, "Apps", { origin: "base", builtIn: true }),
  app(DATABASE, "Database", { origin: "official", installed: { at: DAY, why: "release" } }),
  app(CLOCK, "Clock", { origin: "market", installed: { at: DAY, why: "person" } }),
  app(TIMER, "Timer", { origin: "made", installed: { at: LATER } }),
  app(HELLO, "Hello", { enabled: false, heldOff: "safe-mode", folder: "/dev/hello" }),
];

const clockListing = (): MarketListing =>
  listing(
    CLOCK,
    "app",
    ACME,
    {
      verified: true,
      signer: "market",
      state: "update",
      installed: "1.0.0",
      previous: "0.9.0",
      updates: "automatic",
      added: [],
    },
    { version: "1.1.0", name: "Clock" },
  );

const hubs: PolicyHub[] = [];
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.commands.dispose();
  document.body.replaceChildren();
});

async function mounted(more: StubHandlers = {}, language: "en" | "ko" = "en", query = "") {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const listings = [clockListing(), listing(DATABASE, "app", RELEASE, { state: "installed" })];
  const core = browserCore({ manifests: [] });
  const hub = new PolicyHub(core.client);
  hubs.push(hub);
  await hub.readInit(core.client);
  hub.apply(installedApps());
  const preferences = new Preferences(hub.settings, core.client);
  // Records the call, then answers it; typed loosely, as a stub's answer is the test's own.
  const record = (method: string, answer: (params: Record<string, unknown>) => unknown) =>
    ((params: Record<string, unknown>) => {
      calls.push({ method, params });
      return answer(params);
    }) as never;
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => ({ entries: structuredClone(listings), problems: [] }),
      "perm.list": ({ caller }: { caller?: string }) => ({
        grants:
          caller === CLOCK
            ? [
                {
                  caller: CLOCK,
                  grant: {
                    grantId: "g1",
                    permission: { permission: "ui:notify" },
                    duration: "always",
                    grantedAt: DAY,
                  },
                },
              ]
            : [],
      }),
      "app.setEnabled": record("app.setEnabled", (p) => ({ app: app(String(p.app), "") })),
      "app.install": record("app.install", (p) => ({ app: app(String(p.id), "") })),
      "app.remove": record("app.remove", () => ({})),
      "app.set_updates": record("app.set_updates", () => ({})),
      ...more,
    }),
  );
  const pane = mountApps({ bridge, hub, preferences, language, query });
  document.body.append(pane.el);
  await pane.ready;
  return { pane, hub, calls };
}

const rowOf = (el: ParentNode, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-app-row="${id}"]`);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};
const lineOf = (el: ParentNode, id: string) =>
  rowOf(el, id).querySelector(".settings-row-label > p")?.textContent;
const switchOf = (el: ParentNode, id: string) =>
  el.querySelector<HTMLInputElement>(`[data-key="apps-switch-${id}"]`);
const open = (el: ParentNode, id: string) =>
  el.querySelector<HTMLButtonElement>(`[data-key="${appNameKey(id)}"]`)?.click();
const detailText = (el: ParentNode) => el.querySelector(".market-detail")?.textContent ?? "";

describe("Settings › Apps' installed apps", () => {
  it("lists every app by name with where it came from, its version, an update and why it is off", async () => {
    const { pane } = await mounted({}, "ko");
    const names = [...pane.el.querySelectorAll('[data-group="installed"] .market-name')].map(
      (b) => b.textContent,
    );
    expect(names).toEqual(["Apps", "Clock", "Database", "Hello", "Timer"]);
    expect(pane.el.querySelector('[data-group="installed"] h3')?.textContent).toBe("설치된 앱");
    expect(lineOf(pane.el, SIDEBAR)).toBe("endue 기본 앱 · 1.0.0");
    expect(lineOf(pane.el, DATABASE)).toBe("공식 앱 · 1.0.0");
    expect(lineOf(pane.el, CLOCK)).toBe("마켓 앱 · 1.0.0 · 1.1.0 업데이트 있음");
    expect(lineOf(pane.el, TIMER)).toBe("Eris가 만든 앱 · 1.0.0");
    expect(lineOf(pane.el, HELLO)).toBe("폴더에서 실행 · 1.0.0 · 이번 시작에만 꺼짐: 안전 모드");
    expect(switchOf(pane.el, CLOCK)?.getAttribute("aria-label")).toBe("Clock 켜기 또는 끄기");
    expect(switchOf(pane.el, HELLO)?.checked).toBe(false);
  });

  it("turns an app off from its row; a failure puts the switch back and says so", async () => {
    let fail = false;
    const m = await mounted({
      "app.setEnabled": (p: { app: string; enabled: boolean }) => {
        if (fail) throw new Error("The app is busy.");
        return { app: app(p.app, "") };
      },
    });
    switchOf(m.pane.el, CLOCK)?.click();
    await m.pane.idle();
    expect(switchOf(m.pane.el, CLOCK)?.checked).toBe(false);
    fail = true;
    switchOf(m.pane.el, TIMER)?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(switchOf(m.pane.el, TIMER)?.checked).toBe(true);
    const row = rowOf(m.pane.el, TIMER);
    expect(row.querySelector("[role=alert] .desk-error-title")?.textContent).toMatch(
      /^Could not turn Timer off\. The reason is not known\./,
    );
    expect(row.querySelector("details pre")?.textContent).toContain("The app is busy.");
    // The next try takes the panel away.
    fail = false;
    switchOf(m.pane.el, TIMER)?.click();
    m.hub.apply(installedApps());
    expect(rowOf(m.pane.el, TIMER).querySelector("[role=alert]")).toBeNull();
  });

  it.each([
    [
      "a version its market withdrew",
      { id: CLOCK, on: true, code: "permission_denied" as const },
      "Could not turn Clock on. Its market withdrew this version. Install another version from the market, or remove the app.",
    ],
    [
      "what others use at any time",
      { id: DATABASE, on: false, code: "unsupported" as const },
      "Could not turn Database off. The desk or other apps use it, so it stays on.",
    ],
  ])("says why %s keeps its switch", async (_, { id, on, code }, words) => {
    const m = await mounted({
      "app.setEnabled": () => {
        throw new StubError(code, "No.");
      },
    });
    m.hub.apply(installedApps().map((a) => (a.id === id ? { ...a, enabled: !on } : a)));
    switchOf(m.pane.el, id)?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rowOf(m.pane.el, id).querySelector(".desk-error-title")?.textContent).toBe(words);
    open(m.pane.el, id);
    expect(
      m.pane.el.querySelector('[data-row="turn"] > [role=alert] .desk-error-title')?.textContent,
    ).toBe(words);
  });

  it("an app that did not load says so in its row, and what is wrong in its detail", async () => {
    const m = await mounted({}, "ko");
    const error = "app.json: not valid JSON: expected value at line 3 column 1";
    m.hub.apply(
      installedApps().map((a) => (a.id === HELLO ? { ...a, status: "failed" as const, error } : a)),
    );
    expect(lineOf(m.pane.el, HELLO)).toBe("폴더에서 실행 · 1.0.0 · 불러오지 못함");
    expect(switchOf(m.pane.el, HELLO)?.disabled).toBe(true);
    open(m.pane.el, HELLO);
    const panel = m.pane.el.querySelector('[data-row="turn"] > [role=alert]');
    expect(panel?.querySelector(".desk-error-title")?.textContent).toBe(
      "불러오지 못함. app.json에 맞지 않는 내용이 있습니다. 자세한 내용에 나온 부분을 고치거나 Eris에게 보여 주세요.",
    );
    expect(panel?.querySelector("details pre")?.textContent).toBe(error);
  });

  it("redraws when the core's list changes, and narrows to the window's search", async () => {
    const m = await mounted({}, "en", "clock");
    expect(
      [...m.pane.el.querySelectorAll("[data-app-row]")].map((r) => r.getAttribute("data-app-row")),
    ).toEqual([CLOCK]);
    m.hub.apply(installedApps().map((a) => (a.id === CLOCK ? { ...a, enabled: false } : a)));
    expect(lineOf(m.pane.el, CLOCK)).toContain("Off");
  });
});

describe("an installed app's detail", () => {
  it("says when and why its version came, what it may do, and goes back to its name", async () => {
    const { pane } = await mounted();
    open(pane.el, CLOCK);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const text = detailText(pane.el);
    expect(text).toContain("From a market · From market.acme.test");
    expect(text).toContain("Version 1.0.0 · Update 1.1.0 available");
    expect(text).toContain("You installed this version on January 2, 2027.");
    expect(text).toContain("What it may do");
    expect(text).toContain("since January 2, 2027");
    expect(pane.el.querySelector<HTMLElement>(".apps-options")?.hidden).toBe(true);
    expect(document.activeElement?.getAttribute("data-key")).toBe("apps-back");
    button(pane.el, "Back")?.click();
    expect(document.activeElement?.getAttribute("data-key")).toBe(appNameKey(CLOCK));
  });

  it("updates a market app through the market's review, with the bundle reviewed, and sets its updates", async () => {
    const m = await mounted();
    open(m.pane.el, CLOCK);
    button(m.pane.el, "Update")?.click();
    const ask = m.pane.el.querySelector<HTMLElement>(".market-ask");
    expect(ask).not.toBeNull();
    button(ask as HTMLElement, "Install")?.click();
    await m.pane.idle();
    expect(m.calls.find((c) => c.method === "app.install")?.params).toMatchObject({
      id: CLOCK,
      market: ACME,
      sha256: clockListing().entry.sha256,
    });
    expect(button(m.pane.el, "Go back to 0.9.0")).toBeDefined();
    const updates = m.pane.el.querySelector<HTMLSelectElement>('[data-key="market-updates"]');
    if (!updates) throw new Error("no Updates choice");
    updates.value = "pinned";
    updates.dispatchEvent(new Event("change"));
    await m.pane.idle();
    expect(m.calls.find((c) => c.method === "app.set_updates")?.params).toMatchObject({
      app: CLOCK,
      updates: "pinned",
    });
  });

  it("removes a made app only after its question, which Cancel closes", async () => {
    const m = await mounted({}, "ko");
    open(m.pane.el, TIMER);
    expect(detailText(m.pane.el)).toContain("Eris가 만든 앱");
    expect(detailText(m.pane.el)).toContain("2027년 1월 9일에 저장되었습니다.");
    button(m.pane.el, "제거")?.click();
    const ask = m.pane.el.querySelector<HTMLElement>(".market-ask");
    expect(ask?.textContent).toContain("Timer 앱을 지울까요? 폴더가 삭제되며 되돌릴 수 없습니다.");
    expect(document.activeElement?.textContent).toBe("취소");
    button(ask as HTMLElement, "취소")?.click();
    expect(m.calls.filter((c) => c.method === "app.remove")).toEqual([]);
    button(m.pane.el, "제거")?.click();
    button(m.pane.el.querySelector(".market-ask") as HTMLElement, "제거")?.click();
    await m.pane.idle();
    expect(m.calls.filter((c) => c.method === "app.remove").map((c) => c.params)).toEqual([
      { app: TIMER, scope: { permission: "app:manage" } },
    ]);
  });

  it("a remove that failed says so under its version, and leaves the app", async () => {
    const m = await mounted({
      "app.remove": () => {
        throw new StubError("io_error", "EBUSY");
      },
    });
    open(m.pane.el, TIMER);
    button(m.pane.el, "Remove")?.click();
    button(m.pane.el.querySelector(".market-ask") as HTMLElement, "Remove")?.click();
    await m.pane.idle();
    const panel = m.pane.el.querySelector('[data-row="version"] > [role=alert]');
    expect(panel?.querySelector(".desk-error-title")?.textContent).toMatch(
      /^That did not go through\./,
    );
    expect(panel?.querySelector("details pre")?.textContent).toBe("app.remove: io_error: EBUSY");
    expect(button(m.pane.el, "Remove")).toBeDefined();
  });

  it("grants it could not read say so, never that it is allowed nothing, and read again", async () => {
    let fail = true;
    const m = await mounted({
      "perm.list": () => {
        if (fail) throw new StubError("timeout", "No answer.");
        return { grants: [] };
      },
    });
    open(m.pane.el, CLOCK);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(detailText(m.pane.el)).toContain(
      "What it may do could not be read. It did not answer in time.",
    );
    expect(detailText(m.pane.el)).not.toContain("It is allowed nothing.");
    fail = false;
    button(m.pane.el, "Try again")?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(detailText(m.pane.el)).toContain("It is allowed nothing.");
    expect(m.pane.el.querySelector("[role=alert]")).toBeNull();
  });

  it("says the installer's app turns off but is not removed, and names a folder's folder", async () => {
    const { pane } = await mounted();
    open(pane.el, SIDEBAR);
    expect(detailText(pane.el)).toContain(
      "It comes with endue: it can be turned off, not removed.",
    );
    expect(button(pane.el, "Remove")).toBeUndefined();
    button(pane.el, "Back")?.click();
    open(pane.el, HELLO);
    expect(detailText(pane.el)).toContain("Runs from /dev/hello. Remove the folder to remove it.");
    expect(detailText(pane.el)).toContain("Off for this start: safe mode");
    expect(button(pane.el, "Remove")).toBeUndefined();
  });

  it("says nothing of when for an install from before the desk kept it", async () => {
    const { pane, hub } = await mounted();
    hub.apply(installedApps().map((a) => (a.id === DATABASE ? { ...a, installed: undefined } : a)));
    open(pane.el, DATABASE);
    expect(detailText(pane.el)).toContain("Official app");
    expect(detailText(pane.el)).not.toMatch(/installed this version|came with/);
  });
});
