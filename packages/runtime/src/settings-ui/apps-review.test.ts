// @vitest-environment jsdom
// Settings › Apps shows the review of an app Eris made again (#2016, ADR 0949): a made app that
// declares what it may reach has "Review what it may reach" in its detail, which asks app.review and says whether
// the review is in front of the person; one that declares nothing, or any other app, has none.
// What failed says why. Korean on screen.
import type { AppInfo, Permission } from "@endue-ai/bridge";
import { BridgeClient, browserStub, StubError, type StubHandlers } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { Preferences } from "../core/preferences";
import { PolicyHub } from "../hub";
import { appNameKey, mountApps } from "./apps-manage";

const WEATHER = "local.weather";
const TIMER = "local.timer";
const CLOCK = "market.clock";
const reach: Permission[] = [{ permission: "net:fetch", hosts: ["api.open-meteo.com"] }];

function app(id: string, name: string, more: Partial<AppInfo>, permissions?: Permission[]) {
  const manifest = { id, name, version: "1.0.0", kind: "ui", entry: "ui/index.html", permissions };
  return { id, status: "ready", enabled: true, builtIn: false, revision: 1, manifest, ...more };
}

const hubs: PolicyHub[] = [];
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.commands.dispose();
  document.body.replaceChildren();
});

async function mounted(review: StubHandlers["app.review"], language: "en" | "ko" = "en") {
  const calls: unknown[] = [];
  const core = browserCore({ manifests: [] });
  const hub = new PolicyHub(core.client);
  hubs.push(hub);
  await hub.readInit(core.client);
  hub.apply([
    app(WEATHER, "Weather", { origin: "made" }, reach),
    app(TIMER, "Timer", { origin: "made" }),
    app(CLOCK, "Clock", { origin: "market" }, reach),
  ] as AppInfo[]);
  const preferences = new Preferences(hub.settings, core.client);
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => ({ entries: [], problems: [] }),
      "perm.list": () => ({ grants: [] }),
      "app.review": ((params: unknown) => {
        calls.push(params);
        return (review as (p: unknown) => unknown)(params);
      }) as never,
    }),
  );
  const pane = mountApps({ bridge, hub, preferences, language, query: "" });
  document.body.append(pane.el);
  await pane.ready;
  return { pane, calls };
}

const open = (el: ParentNode, id: string) =>
  el.querySelector<HTMLButtonElement>(`[data-key="${appNameKey(id)}"]`)?.click();
const reviewOf = (el: ParentNode) => el.querySelector<HTMLElement>('[data-row="review"]');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the review of an app Eris made, from Settings › Apps", () => {
  it("is shown again on Review again, which says it is in front of the person", async () => {
    const { pane, calls } = await mounted(() => ({ asked: true }), "ko");
    open(pane.el, WEATHER);
    const row = reviewOf(pane.el);
    expect(row?.textContent).toContain("Eris가 만든 앱이라");
    const button = row?.querySelector<HTMLButtonElement>('[data-key="apps-review"]');
    expect(button?.textContent).toBe("닿을 수 있는 곳 검토");
    button?.click();
    expect(reviewOf(pane.el)?.querySelector("button")?.disabled).toBe(true);
    await settle();
    expect(calls).toEqual([{ app: WEATHER, scope: { permission: "app:manage" } }]);
    expect(reviewOf(pane.el)?.querySelector("[role=status]")?.textContent).toBe(
      "검토 창이 지금 앞에 열려 있습니다.",
    );
    expect(reviewOf(pane.el)?.querySelector("button")?.disabled).toBe(false);
    // Back and in again: what came of the last ask is not said for a new look.
    pane.el.querySelector<HTMLButtonElement>('[data-key="apps-back"]')?.click();
    open(pane.el, WEATHER);
    expect(reviewOf(pane.el)?.querySelector("[role=status]")).toBeNull();
  });

  it("says what to do when nothing could show it, and why it failed", async () => {
    const unheard = await mounted(() => ({ asked: false }));
    open(unheard.pane.el, WEATHER);
    reviewOf(unheard.pane.el)?.querySelector("button")?.click();
    await settle();
    expect(reviewOf(unheard.pane.el)?.querySelector("[role=status]")?.textContent).toBe(
      "Its review could not be shown: turn on the Permissions app, then try again.",
    );
    const broken = await mounted(() => {
      throw new StubError("permission_denied", "app.review needs app:manage");
    });
    open(broken.pane.el, WEATHER);
    reviewOf(broken.pane.el)?.querySelector("button")?.click();
    await settle();
    const panel = reviewOf(broken.pane.el)?.querySelector(".desk-error-panel");
    expect(panel?.querySelector(".desk-error-title")?.textContent).toMatch(
      /^Could not show the review of Weather\. Permission to do this has not been given\./,
    );
    expect(panel?.querySelector("pre")?.textContent).toBe(
      "app.review: permission_denied: app.review needs app:manage",
    );
  });

  it("is not offered for a made app that declares nothing, nor for a market's app", async () => {
    const { pane, calls } = await mounted(() => ({ asked: true }));
    open(pane.el, TIMER);
    expect(pane.el.querySelector(".market-detail")).not.toBeNull();
    expect(reviewOf(pane.el)).toBeNull();
    pane.el.querySelector<HTMLButtonElement>('[data-key="apps-back"]')?.click();
    open(pane.el, CLOCK);
    expect(reviewOf(pane.el)).toBeNull();
    expect(calls).toEqual([]);
  });
});
