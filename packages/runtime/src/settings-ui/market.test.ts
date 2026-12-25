// @vitest-environment jsdom
// Settings, Market (ADR 0107): every kind the markets offer in one list, verified or not, every
// install asked before it runs with the permissions it adds (or none) and where an unverified one
// comes from, code that is not verified not installable, and remove, asked too, for what the market
// installed (07 #15); a theme or a design system put in force from its row (04 #19). The bridge
// answers as the core does.
import {
  BridgeClient,
  browserStub,
  type MarketListing,
  type Permission,
  StubError,
  type StubHandlers,
} from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountMarket, permissionText } from "./market";

const ENDUE = "https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json";
const ACME = "https://market.acme.test/index.json";
const READ: Permission = { permission: "data:read", kinds: ["task"] };
const FETCH: Permission = { permission: "net:fetch", hosts: ["api.acme.test"] };

function listing(
  id: string,
  kind: MarketListing["entry"]["kind"],
  market: string,
  more: Partial<MarketListing> = {},
): MarketListing {
  return {
    market,
    verified: market === ENDUE,
    state: "available",
    added: [],
    entry: {
      id,
      kind,
      name: id.split(".")[1] ?? id,
      version: "1.0.0",
      publisher: market === ENDUE ? "Team endue" : "Acme",
      license: "CC0-1.0",
      url: `${id}.desk-app`,
      sha256: "0".repeat(64),
      size: 100,
    },
    ...more,
  };
}

function mount() {
  const entries = [
    listing("market.week-ahead", "view", ENDUE),
    listing("acme.board", "view", ACME, { added: [READ] }),
    listing("acme.tracker", "app", ACME, { added: [FETCH] }),
    listing("market.lagoon", "theme", ENDUE, { state: "installed", installed: "1.0.0" }),
  ];
  const calls: Array<{ method: string; params: unknown }> = [];
  const handlers: StubHandlers = {
    "market.list": () => ({ entries: structuredClone(entries), problems: [] }),
    "app.install": (params) => {
      calls.push({ method: "app.install", params });
      const found = entries.find((e) => e.entry.id === params.id);
      if (found) Object.assign(found, { state: "installed", installed: "1.0.0", added: [] });
      return {
        app: { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 1 },
      };
    },
    "app.remove": (params) => {
      calls.push({ method: "app.remove", params });
      const found = entries.find((e) => e.entry.id === params.app);
      if (found) Object.assign(found, { state: "available", installed: undefined });
      return {};
    },
    "theme.remove": (params) => {
      calls.push({ method: "theme.remove", params });
      const found = entries.find((e) => e.entry.id === params.theme);
      if (found) Object.assign(found, { state: "available", installed: undefined });
      return {};
    },
  };
  const bridge = new BridgeClient(browserStub(handlers));
  // The commands that put a theme or a design system in force, as desk.theme and desk.design do.
  const active = new Map<string, string>();
  const commands = {
    run: async (method: string, params?: { id?: string }) => {
      calls.push({ method, params });
      if (method === "desk.theme.use") active.set("desk.theme.active", params?.id ?? "");
      if (method === "desk.theme.default") active.set("desk.theme.active", "");
    },
  };
  const settings = { get: <T>(key: string, fallback?: T) => (active.get(key) ?? fallback) as T };
  const panel = mountMarket({ bridge, language: "en", commands, settings });
  document.body.append(panel.el);
  return { panel, calls, active };
}

const card = (el: HTMLElement, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-entry="${id}"]`);
  if (!found) throw new Error(`no card for ${id}`);
  return found;
};
const button = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent === label);

afterEach(() => {
  document.body.replaceChildren();
});

it("waits for the person's market review and installs the exact requested listing", async () => {
  const { panel, calls } = mount();
  await panel.ready;
  const requested = { kind: "view", id: "acme.board" } as const;
  const install = panel.requestInstall(requested);
  const board = () => card(panel.el, requested.id);
  await expect
    .poll(() => board().querySelector("[role=alertdialog]")?.textContent)
    .toContain("Read your tasks");
  expect(board().textContent).toContain("Not verified: it comes from market.acme.test");
  expect(calls).toEqual([]);
  button(board(), "Allow and install")?.click();
  await expect(install).resolves.toMatchObject({ id: requested.id, installed: true });
  expect(calls).toEqual([
    {
      method: "app.install",
      params: {
        id: requested.id,
        market: ACME,
        accept: [READ],
        sha256: "0".repeat(64),
        scope: { permission: "app:manage" },
      },
    },
  ]);
  panel.dispose();
});

it("does not install after cancelling, closing the review, or requesting unverified code", async () => {
  const { panel, calls } = mount();
  await panel.ready;
  const request = () => panel.requestInstall({ kind: "view", id: "acme.board" });
  const cancelled = expect(request()).rejects.toThrow(/cancel/i);
  const board = () => card(panel.el, "acme.board");
  await expect.poll(() => button(board(), "Cancel") !== undefined).toBe(true);
  button(board(), "Cancel")?.click();
  await cancelled;
  await expect(panel.requestInstall({ kind: "app", id: "acme.tracker" })).rejects.toThrow(
    /verified/i,
  );
  await expect(panel.requestInstall({ kind: "theme", id: "acme.board" })).rejects.toThrow(
    /not found/i,
  );
  const closed = expect(request()).rejects.toThrow(/cancel/i);
  await expect.poll(() => button(board(), "Cancel") !== undefined).toBe(true);
  panel.dispose();
  await closed;
  expect(calls).toEqual([]);
});

describe("Settings, Market", () => {
  it("lists every kind in its group, verified or not", async () => {
    const { panel } = mount();
    await panel.ready;
    const groups = [...panel.el.querySelectorAll("section[data-kind] h2")].map(
      (h) => h.textContent,
    );
    expect(groups).toEqual(["Views", "Apps", "Themes"]);
    expect(card(panel.el, "market.week-ahead").textContent).toContain("From the endue index");
    expect(card(panel.el, "acme.board").textContent).toContain("Not verified");
    expect(card(panel.el, "market.lagoon").textContent).toContain("Installed 1.0.0");
    const tracker = card(panel.el, "acme.tracker");
    expect(button(tracker, "Install")?.disabled, "code that is not verified").toBe(true);
    panel.dispose();
  });

  it("asks before an install that adds no permission too, and says it asks for none", async () => {
    const { panel, calls } = mount();
    await panel.ready;
    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    await panel.idle();
    expect(calls, "nothing installs on the first press").toEqual([]);
    const asked = card(panel.el, "market.week-ahead").querySelector('[role="alertdialog"]');
    expect(asked?.textContent).toContain("It asks for no permissions.");
    // Verified: no line about where it comes from.
    expect(asked?.textContent).not.toContain("Not verified");
    button(card(panel.el, "market.week-ahead"), "Cancel")?.click();
    await panel.idle();
    expect(calls).toEqual([]);
    expect(card(panel.el, "market.week-ahead").querySelector('[role="alertdialog"]')).toBeNull();

    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    // The question's own Install is the only one while it is open.
    const installs = [...card(panel.el, "market.week-ahead").querySelectorAll("button")].filter(
      (b) => b.textContent === "Install",
    );
    expect(installs).toHaveLength(1);
    installs[0]?.click();
    await panel.idle();
    expect(calls).toEqual([
      {
        method: "app.install",
        params: {
          id: "market.week-ahead",
          market: ENDUE,
          accept: [],
          sha256: "0".repeat(64),
          scope: { permission: "app:manage" },
        },
      },
    ]);
    expect(card(panel.el, "market.week-ahead").textContent).toContain("Installed 1.0.0");
    panel.dispose();
  });

  it("shows the permissions an install adds and asks before it runs", async () => {
    const { panel, calls } = mount();
    await panel.ready;
    const board = card(panel.el, "acme.board");
    button(board, "Install")?.click();
    await panel.idle();
    expect(calls).toEqual([]);
    const asked = card(panel.el, "acme.board").querySelector('[role="alertdialog"]');
    expect(asked?.textContent).toContain("Read your tasks");
    // Not verified: where it comes from.
    expect(asked?.textContent).toContain("Not verified: it comes from market.acme.test");
    button(card(panel.el, "acme.board"), "Cancel")?.click();
    expect(card(panel.el, "acme.board").querySelector('[role="alertdialog"]')).toBeNull();
    button(card(panel.el, "acme.board"), "Install")?.click();
    button(card(panel.el, "acme.board"), "Allow and install")?.click();
    await panel.idle();
    expect(calls).toEqual([
      {
        method: "app.install",
        params: {
          id: "acme.board",
          market: ACME,
          accept: [READ],
          sha256: "0".repeat(64),
          scope: { permission: "app:manage" },
        },
      },
    ]);
    panel.dispose();
  });

  // #158 finding 19: "Installed 1.0.0" and nothing more. A theme or a design system the market put
  // on this desk is put in force from its row, says so, and can be removed, after asking as every
  // remove does (the endue one takes over first).
  it("uses an installed theme, says it is in use, and removes it after asking", async () => {
    const { panel, calls, active } = mount();
    await panel.ready;
    const lagoon = () => card(panel.el, "market.lagoon");
    expect(lagoon().textContent).not.toContain("In use");
    button(lagoon(), "Use")?.click();
    await panel.idle();
    expect(calls.at(-1)).toEqual({ method: "desk.theme.use", params: { id: "market.lagoon" } });
    expect(active.get("desk.theme.active")).toBe("market.lagoon");
    expect(lagoon().textContent).toContain("In use");
    expect(button(lagoon(), "Use")).toBeUndefined();
    button(lagoon(), "Remove")?.click();
    await panel.idle();
    expect(calls.at(-1)?.method, "nothing is removed on the first press").toBe("desk.theme.use");
    expect(lagoon().querySelector('[role="alertdialog"]')?.textContent).toContain(
      "Remove it? You can install it again here.",
    );
    button(lagoon(), "Remove")?.click();
    await panel.idle();
    expect(calls.slice(-2)).toEqual([
      { method: "desk.theme.default", params: undefined },
      {
        method: "theme.remove",
        params: { theme: "market.lagoon", scope: { permission: "theme:manage" } },
      },
    ]);
    expect(button(lagoon(), "Install")).toBeDefined();
    panel.dispose();
  });

  it("removes what the market installed, after asking", async () => {
    const { panel, calls } = mount();
    await panel.ready;
    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    await panel.idle();
    button(card(panel.el, "market.week-ahead"), "Remove")?.click();
    await panel.idle();
    expect(calls.at(-1)?.method, "nothing is removed on the first press").toBe("app.install");
    const asked = card(panel.el, "market.week-ahead").querySelector('[role="alertdialog"]');
    expect(asked?.textContent).toContain("Remove it? You can install it again here.");
    button(card(panel.el, "market.week-ahead"), "Remove")?.click();
    await panel.idle();
    expect(calls.at(-1)).toEqual({
      method: "app.remove",
      params: { app: "market.week-ahead", scope: { permission: "app:manage" } },
    });
    expect(button(card(panel.el, "market.week-ahead"), "Install")).toBeDefined();
    panel.dispose();
  });

  it("says every permission in words, never by its id", () => {
    const said = (p: Permission) => permissionText(p, "en");
    expect(said({ permission: "cmd:invoke", ids: ["desk.github.sync"] })).toBe(
      "Run commands (ids: desk.github.sync)",
    );
    expect(said({ permission: "view:manage" })).toBe("Manage views");
    expect(said({ permission: "shell:open", schemes: ["https"] })).not.toBe("shell:open");
  });

  it("says every permission in the desk's language, what limits it too", () => {
    const said = (p: Permission) => permissionText(p, "ko");
    expect(said({ permission: "cmd:invoke", ids: ["desk.github.sync"] })).toBe(
      "명령 실행 (명령: desk.github.sync)",
    );
    expect(said({ permission: "clipboard:read" })).toBe("복사한 내용 읽기");
    expect(said({ permission: "system:control", groups: ["sound", "focus"] })).toBe(
      "컴퓨터 설정 바꾸기: 소리(음량, 출력, 재생 중인 것) 및 방해금지 모드",
    );
  });

  it("a failed install says what happened, with the core's words behind Details", async () => {
    const entries = [listing("market.week-ahead", "view", ENDUE)];
    const bridge = new BridgeClient(
      browserStub({
        "market.list": () => ({ entries: structuredClone(entries), problems: [] }),
        "app.install": () => {
          throw new StubError("invalid_value", "The bundle does not match its sha256.");
        },
      }),
    );
    const panel = mountMarket({ bridge, language: "en" });
    document.body.append(panel.el);
    await panel.ready;
    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    button(card(panel.el, "market.week-ahead"), "Install")?.click();
    await panel.idle();
    const alert = card(panel.el, "market.week-ahead").querySelector('[role="alert"]');
    expect(alert?.querySelector(".desk-error-title")?.textContent).toBe(
      "week-ahead was not installed. What arrived is not what the market lists, or it changed since you reviewed it. Review it again, then install.",
    );
    expect(alert?.querySelector("details pre")?.textContent).toContain(
      "The bundle does not match its sha256.",
    );
    panel.dispose();
  });
});

// ADR 0863: the review pins the bundle the person saw. A list read again while the question is open
// (another row's install ended) names a new bundle; Allow still sends the one reviewed, the core
// refuses it, and the refusal is the row's alert before the list is read once more.
it("sends the bundle the person reviewed", async () => {
  const reviewed = "a".repeat(64);
  const entries = [
    listing("market.week-ahead", "view", ENDUE),
    listing("acme.board", "view", ACME, { added: [READ] }),
  ];
  Object.assign(entries[1]?.entry ?? {}, { sha256: reviewed });
  const calls: unknown[] = [];
  let lists = 0;
  let finish: () => void = () => {};
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => {
        lists += 1;
        return { entries: structuredClone(entries), problems: [] };
      },
      "app.install": async (params) => {
        calls.push(params);
        if (params.id === "market.week-ahead") {
          await new Promise<void>((resolve) => (finish = resolve));
          // The index changed meanwhile: the board names another bundle now.
          Object.assign(entries[1]?.entry ?? {}, { sha256: "b".repeat(64) });
          return {
            app: { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 1 },
          };
        }
        throw new StubError("invalid_params", "acme.board changed since it was reviewed.");
      },
    }),
  );
  const panel = mountMarket({ bridge, language: "en" });
  document.body.append(panel.el);
  await panel.ready;
  button(card(panel.el, "market.week-ahead"), "Install")?.click();
  button(card(panel.el, "market.week-ahead"), "Install")?.click();
  await expect.poll(() => calls.length).toBe(1);
  button(card(panel.el, "acme.board"), "Install")?.click();
  finish();
  await panel.idle();
  expect(lists, "the list was read again while the question stayed open").toBe(2);
  button(card(panel.el, "acme.board"), "Allow and install")?.click();
  await panel.idle();
  expect(calls.at(-1)).toEqual({
    id: "acme.board",
    market: ACME,
    accept: [READ],
    sha256: reviewed,
    scope: { permission: "app:manage" },
  });
  const refusal = card(panel.el, "acme.board").querySelector('[role="alert"]');
  expect(refusal?.querySelector(".desk-error-title")?.textContent).toMatch(
    /^board was not installed\. /,
  );
  expect(refusal?.querySelector("details pre")?.textContent).toContain(
    "acme.board changed since it was reviewed.",
  );
  expect(lists).toBe(3);
  panel.dispose();
});
