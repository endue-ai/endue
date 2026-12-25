// @vitest-environment jsdom
// Settings › Apps' Update all (ADR 0933): the row shows only while an update waits and names what
// is left out; nothing asking more updates at once; otherwise one review lists each app that asks
// for more with what it would newly allow and the market's notes, an untick leaves it out, Cancel
// installs nothing, and Update installs the rest pinned to what was shown; a bundle that changed
// since is left out; the run says what it did. Korean on screen.
import type { AppInfo, MarketListing, Permission } from "@endue-ai/bridge";
import { BridgeClient, browserStub } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { Preferences } from "../core/preferences";
import { PolicyHub } from "../hub";
import { mountApps } from "./apps-manage";
import { UPDATE_ALL_KEY } from "./apps-update-all";
import { ACME, listing } from "./market-fixtures";

const CLOCK = "market.clock";
const TRACKER = "acme.tracker";
const BOARD = "acme.board";
const PINNED = "acme.pinned";
const FETCH: Permission = { permission: "net:fetch", hosts: ["api.acme.test"] };
const NOTES = 'Moves a ticket from its card.\n<a href="https://evil.test">Read more</a>';

function app(id: string, name: string): AppInfo {
  return {
    id,
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    origin: "market",
    manifest: { id, name, version: "1.0.0", kind: "ui", entry: "ui/index.html" } as never,
  };
}

/** An update of `id` to 1.1.0 from a signed market; `more` changes the listing. */
const update = (id: string, name: string, more: Partial<MarketListing> = {}, notes?: string) =>
  listing(
    id,
    "app",
    ACME,
    { verified: true, signer: "market", state: "update", installed: "1.0.0", added: [], ...more },
    { version: "1.1.0", name, ...(notes ? { notes } : {}) },
  );

const hubs: PolicyHub[] = [];
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.commands.dispose();
  document.body.replaceChildren();
});

/** Settings › Apps over `listings`; `next` replaces them for every read after the first. */
async function mounted(listings: MarketListing[], next?: () => MarketListing[]) {
  // The kit's panel speaks the document's language.
  document.documentElement.lang = "ko";
  const installs: Array<Record<string, unknown>> = [];
  let reads = 0;
  const core = browserCore({ manifests: [] });
  const hub = new PolicyHub(core.client);
  hubs.push(hub);
  await hub.readInit(core.client);
  hub.apply([
    app(CLOCK, "Clock"),
    app(TRACKER, "Tracker"),
    app(BOARD, "Board"),
    app(PINNED, "Pinned"),
  ]);
  const preferences = new Preferences(hub.settings, core.client);
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => {
        reads += 1;
        const entries = reads > 1 && next ? next() : listings;
        return { entries: structuredClone(entries), problems: [] };
      },
      "perm.list": () => ({ grants: [] }),
      "app.install": ((params: Record<string, unknown>) => {
        installs.push(params);
        if (params.id === BOARD) throw new Error("the bundle could not be read");
        return { app: app(String(params.id), "") };
      }) as never,
    }),
  );
  const pane = mountApps({ bridge, hub, preferences, language: "ko" });
  document.body.append(pane.el);
  await pane.ready;
  return { pane, installs };
}

const partOf = (el: ParentNode) => el.querySelector<HTMLElement>('[data-group="update-all"]');
const press = (el: ParentNode) =>
  el.querySelector<HTMLButtonElement>(`[data-key="${UPDATE_ALL_KEY}"]`)?.click();
const reviewOf = (el: ParentNode) => el.querySelector<HTMLElement>(".apps-update-review");
const buttons = (el: ParentNode) => [
  ...(reviewOf(el)?.querySelectorAll<HTMLButtonElement>(".connection-actions button") ?? []),
];

describe("Settings › Apps' Update all", () => {
  it("shows only while an update waits", async () => {
    const { pane } = await mounted([update(CLOCK, "Clock", { state: "installed" })]);
    expect(partOf(pane.el)).toBeNull();
  });

  it("updates at once what asks for nothing new, and names the pinned and the unverified", async () => {
    const { pane, installs } = await mounted([
      update(CLOCK, "Clock"),
      update(PINNED, "Pinned", { updates: "pinned" }),
      update(TRACKER, "Tracker", { verified: false, signer: undefined }),
    ]);
    const text = partOf(pane.el)?.textContent ?? "";
    expect(text).toContain("업데이트 대기: 1개");
    expect(text).toContain("버전을 유지하도록 해 둬서 빠짐: Pinned");
    expect(text).toContain("마켓이 확인되지 않아 빠짐: Tracker");
    press(pane.el);
    await pane.idle();
    expect(reviewOf(pane.el)).toBeNull();
    expect(installs.map((p) => p.id)).toEqual([CLOCK]);
    expect(installs[0]).toMatchObject({ accept: [], sha256: expect.any(String), market: ACME });
    expect(partOf(pane.el)?.textContent).toContain("업데이트함: Clock");
  });

  it("reviews what asks for more, with what it allows and the notes as text, Cancel focused", async () => {
    const { pane, installs } = await mounted([
      update(CLOCK, "Clock"),
      update(TRACKER, "Tracker", { added: [FETCH] }, NOTES),
    ]);
    press(pane.el);
    const review = reviewOf(pane.el);
    expect(review?.getAttribute("role")).toBe("alertdialog");
    expect(document.activeElement?.textContent).toBe("취소");
    const tracker = review?.querySelector(`[data-app="${TRACKER}"]`);
    expect(tracker?.textContent).toContain("Tracker 1.0.0 → 1.1.0");
    expect(tracker?.textContent).toContain("api.acme.test");
    expect(tracker?.querySelector(".market-notes-text")?.textContent).toBe(NOTES);
    expect(tracker?.querySelector("a")).toBeNull();
    expect(review?.textContent).toContain("그 밖의 1개 앱은 새 권한 없이 업데이트됩니다.");
    expect(buttons(pane.el).map((b) => b.textContent)).toEqual(["2개 업데이트", "취소"]);
    buttons(pane.el)[1]?.click();
    await pane.idle();
    expect(installs).toEqual([]);
    expect(reviewOf(pane.el)).toBeNull();
    expect(document.activeElement?.getAttribute("data-key")).toBe(UPDATE_ALL_KEY);
  });

  it("leaves out an app the person unticks, and installs the rest pinned to what was shown", async () => {
    const tracker = update(TRACKER, "Tracker", { added: [FETCH] });
    tracker.entry.permissions = [FETCH];
    const { pane, installs } = await mounted([update(CLOCK, "Clock", { added: [FETCH] }), tracker]);
    press(pane.el);
    const box = reviewOf(pane.el)?.querySelector<HTMLInputElement>(`[data-update="${CLOCK}"]`);
    box?.click();
    expect(buttons(pane.el)[0]?.textContent).toBe("1개 업데이트");
    buttons(pane.el)[0]?.click();
    await pane.idle();
    expect(installs).toEqual([
      {
        id: TRACKER,
        market: ACME,
        accept: [FETCH],
        sha256: tracker.entry.sha256,
        scope: { permission: "app:manage" },
      },
    ]);
  });

  it("cannot update when every app is unticked and nothing else goes", async () => {
    const { pane, installs } = await mounted([update(TRACKER, "Tracker", { added: [FETCH] })]);
    press(pane.el);
    reviewOf(pane.el)?.querySelector<HTMLInputElement>(`[data-update="${TRACKER}"]`)?.click();
    expect(buttons(pane.el)[0]?.disabled).toBe(true);
    expect(buttons(pane.el)[0]?.textContent).toBe("0개 업데이트");
    expect(installs).toEqual([]);
  });

  it("leaves out a bundle that changed since, and says what failed", async () => {
    const changed = update(TRACKER, "Tracker", { added: [FETCH] });
    const listings = [update(BOARD, "Board"), update(CLOCK, "Clock"), changed];
    const { pane, installs } = await mounted(listings, () => {
      const again = structuredClone(listings);
      const last = again[2];
      if (last) last.entry.sha256 = "e".repeat(64);
      return again;
    });
    press(pane.el);
    buttons(pane.el)[0]?.click();
    await pane.idle();
    expect(installs.map((p) => p.id)).toEqual([BOARD, CLOCK]);
    const text = partOf(pane.el)?.textContent ?? "";
    expect(text).toContain("업데이트함: Clock");
    const troubles = [
      ...(partOf(pane.el)?.querySelectorAll<HTMLElement>(".desk-error-panel") ?? []),
    ];
    expect(troubles.map((panel) => panel.dataset.tone)).toEqual([undefined, "warning"]);
    expect(troubles[0]?.textContent).toContain("Board 앱을 업데이트하지 못했습니다.");
    expect(text).toContain("Tracker은(는) 확인한 뒤 바뀌어서 빠졌습니다. 다시 확인하세요.");
  });

  it("says why when the markets cannot be read again, and installs nothing", async () => {
    const { pane, installs } = await mounted([update(CLOCK, "Clock")], () => {
      throw new Error("the network is down");
    });
    press(pane.el);
    await pane.idle();
    expect(installs).toEqual([]);
    const part = partOf(pane.el);
    expect(part?.querySelector('[role="alert"] .desk-error-title')?.textContent).toBe(
      "마켓을 읽지 못했습니다. 서비스에 연결할 수 없습니다. 연결을 확인한 뒤 다시 시도하세요.",
    );
    expect(part?.querySelector('[role="status"]')).toBeNull();
  });
});
