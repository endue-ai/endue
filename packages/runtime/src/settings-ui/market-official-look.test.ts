// @vitest-environment jsdom
// Settings, Market (#1990, ADR 0935): an official theme or design system is an app of the desk's own
// release, so its Remove goes through app.remove, after the endue look takes over when it was in
// force; a theme market's look still goes through theme.remove. The bridge answers as the core does.
import { BridgeClient, browserStub, type MarketListing, type StubHandlers } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { mountMarket } from "./market";

const RELEASE = "https://releases.example.test/desk/releases/0.9.0/release.json";

function official(id: string, kind: MarketListing["entry"]["kind"]): MarketListing {
  return {
    market: RELEASE,
    verified: true,
    signer: "release",
    state: "installed",
    installed: "1.0.0",
    added: [],
    entry: {
      id,
      kind,
      name: id.split(".")[1] ?? id,
      version: "1.0.0",
      publisher: "endue",
      license: "Apache-2.0",
      url: `https://releases.example.test/${id}.desk-app`,
      sha256: "0".repeat(64),
      size: 100,
    },
  };
}

function mount(active: Record<string, string>) {
  const entries = [
    official("endue.theme-amber", "theme"),
    official("endue.design-soft", "design-system"),
  ];
  const calls: Array<{ method: string; params: unknown }> = [];
  const gone = (id: unknown) => {
    const found = entries.find((e) => e.entry.id === id);
    if (found) Object.assign(found, { state: "available", installed: undefined });
    return {};
  };
  const handlers: StubHandlers = {
    "market.list": () => ({ entries: structuredClone(entries), problems: [] }),
    "app.remove": (params) => {
      calls.push({ method: "app.remove", params });
      return gone(params.app);
    },
    "theme.remove": (params) => {
      calls.push({ method: "theme.remove", params });
      return gone(params.theme);
    },
  };
  const bridge = new BridgeClient(browserStub(handlers));
  const set = new Map(Object.entries(active));
  const commands = {
    run: async (method: string, params?: unknown) => {
      calls.push({ method, params });
      if (method === "desk.theme.default") set.set("desk.theme.active", "");
      if (method === "desk.design.default") set.set("desk.design.active", "");
    },
  };
  const settings = { get: <T>(key: string, fallback?: T) => (set.get(key) ?? fallback) as T };
  const panel = mountMarket({ bridge, language: "en", commands, settings });
  document.body.append(panel.el);
  return { panel, calls };
}

const card = (el: HTMLElement, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-entry="${id}"]`);
  if (!found) throw new Error(`no card for ${id}`);
  return found;
};
const button = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent === label);

async function removeTwice(panel: ReturnType<typeof mount>["panel"], id: string) {
  button(card(panel.el, id), "Remove")?.click();
  await panel.idle();
  button(card(panel.el, id), "Remove")?.click();
  await panel.idle();
}

afterEach(() => {
  document.body.replaceChildren();
});

const SCOPE = { permission: "app:manage" };

it("removes the official theme in force through app.remove after the endue theme takes over", async () => {
  const { panel, calls } = mount({ "desk.theme.active": "endue.theme-amber" });
  await panel.ready;
  expect(card(panel.el, "endue.theme-amber").textContent).toContain("In use");
  await removeTwice(panel, "endue.theme-amber");
  expect(calls).toEqual([
    { method: "desk.theme.default", params: undefined },
    { method: "app.remove", params: { app: "endue.theme-amber", scope: SCOPE } },
  ]);
  expect(button(card(panel.el, "endue.theme-amber"), "Install")).toBeDefined();
  panel.dispose();
});

it("removes an official design system not in force through app.remove alone", async () => {
  const { panel, calls } = mount({});
  await panel.ready;
  await removeTwice(panel, "endue.design-soft");
  expect(calls).toEqual([
    { method: "app.remove", params: { app: "endue.design-soft", scope: SCOPE } },
  ]);
  panel.dispose();
});
