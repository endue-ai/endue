// @vitest-environment jsdom
// Export… and Submit… on a made app's page in Settings › Apps (ADR 0967): they show only in a
// development build, only while desk.market.submit names a market on this computer, and only for
// an app made on the desk. The publishing id is asked as publisher and name, the name filled in.
// Export… shows what looks private and saves where the person picks; Submit… sends nothing while
// something looks private until Submit anyway, then says the market's answer. Korean on screen.
import type { AppInfo } from "@endue-ai/bridge";
import { BridgeClient, browserStub } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { Preferences } from "../core/preferences";
import { PolicyHub } from "../hub";
import { appNameKey, mountApps } from "./apps-manage";
import { onThisComputer, SUBMIT_SETTING } from "./apps-publish";

const WEATHER = "local.weather";
const CLOCK = "market.clock";
const MARKET = "http://127.0.0.1:8790/";
const SHA = "a".repeat(64);
const MAIL = { file: "ui/app.js", line: 3, kind: "mail", text: "ana@example.org" };

function app(id: string, name: string, more: Partial<AppInfo>) {
  const manifest = { id, name, version: "0.1.0", kind: "ui", entry: "ui/index.html" };
  return { id, status: "ready", enabled: true, builtIn: false, revision: 1, manifest, ...more };
}

const hubs: PolicyHub[] = [];
afterEach(() => {
  for (const hub of hubs.splice(0)) hub.commands.dispose();
  document.body.replaceChildren();
});

interface Setup {
  version?: string;
  market?: unknown;
  language?: "en" | "ko";
  exported?: Record<string, unknown>;
  submitted?: (args: Record<string, unknown>) => unknown;
}

async function mounted(setup: Setup = {}) {
  const ran: Array<[string, unknown]> = [];
  const bridged: Array<[string, unknown]> = [];
  const core = browserCore({ manifests: [] });
  const hub = new PolicyHub(core.client);
  hubs.push(hub);
  await hub.readInit(core.client);
  hub.apply([
    app(WEATHER, "Weather", { origin: "made" }),
    app(CLOCK, "Clock", { origin: "market" }),
  ] as AppInfo[]);
  hub.settings.setLayer("init", { [SUBMIT_SETTING]: "market" in setup ? setup.market : MARKET });
  const preferences = new Preferences(hub.settings, core.client);
  const keep =
    (method: string, answer: unknown) =>
    (params: unknown): unknown => {
      bridged.push([method, params]);
      return answer;
    };
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => ({ entries: [], problems: [] }),
      "perm.list": () => ({ grants: [] }),
      "dialog.save": keep("dialog.save", {
        cancelled: false,
        path: "~/Desktop/acme.weather.desk-app",
      }) as never,
      "fs.write": keep("fs.write", { size: 23 }) as never,
    }),
  );
  const commands = {
    run: async (id: string, args?: unknown) => {
      ran.push([id, args]);
      if (id === "desk.about.read") return { app: { version: setup.version ?? "0.0.0" } };
      if (id === "desk.apps.export")
        return setup.exported ?? { id: "acme.weather", bundle: "{}", sha256: SHA, private: [] };
      if (id === "desk.apps.submit") return setup.submitted?.(args as Record<string, unknown>);
      throw new Error(`unexpected ${id}`);
    },
  };
  const language = setup.language ?? "en";
  const pane = mountApps({ bridge, hub, preferences, language, query: "", commands });
  document.body.append(pane.el);
  await pane.ready;
  await settle();
  return { pane, ran, bridged };
}

const open = (el: ParentNode, id: string) =>
  el.querySelector<HTMLButtonElement>(`[data-key="${appNameKey(id)}"]`)?.click();
const rowOf = (el: ParentNode) => el.querySelector<HTMLElement>('[data-row="publish"]');
const key = <T extends HTMLElement = HTMLButtonElement>(el: ParentNode, name: string) =>
  el.querySelector<T>(`[data-key="${name}"]`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Ask for `kind`, write the publisher, and run it. */
async function run(el: ParentNode, kind: "export" | "submit", publisher = "acme") {
  key(el, `apps-publish-${kind}`)?.click();
  const field = key<HTMLInputElement>(el, "apps-publish-publisher");
  if (field) field.value = publisher;
  el.querySelector<HTMLFormElement>(".apps-publish-id")?.requestSubmit();
  await settle();
}

describe("Export… and Submit… in Settings › Apps", () => {
  it("show on a made app's page in a development build with a market on this computer", async () => {
    const { pane } = await mounted({ language: "ko" });
    open(pane.el, WEATHER);
    const row = rowOf(pane.el);
    expect(row?.textContent).toContain("개발 빌드에서 마켓 심사용으로 내보냅니다");
    expect(row?.textContent).toContain(MARKET);
    expect(key(pane.el, "apps-publish-export")?.textContent).toBe("내보내기…");
    expect(key(pane.el, "apps-publish-submit")?.textContent).toBe("제출…");
    // An app a market gave is not the person's to submit.
    key(pane.el, "apps-back")?.click();
    open(pane.el, CLOCK);
    expect(rowOf(pane.el)).toBeNull();
  });

  it("do not show in a release, or without a market on this computer", async () => {
    for (const setup of [
      { version: "0.9.0" },
      { market: "" },
      { market: undefined },
      { market: "https://apps.example.test/" },
      { market: "http://10.0.0.7:8790/" },
    ]) {
      const { pane } = await mounted(setup);
      open(pane.el, WEATHER);
      expect(rowOf(pane.el), JSON.stringify(setup)).toBeNull();
      document.body.replaceChildren();
    }
  });

  it("export asks the publisher, shows what looks private and saves where the person picks", async () => {
    const exported = {
      id: "acme.weather",
      bundle: '{"format":"desk-app/1"}',
      sha256: SHA,
      private: [MAIL],
    };
    const { pane, ran, bridged } = await mounted({ exported });
    open(pane.el, WEATHER);
    key(pane.el, "apps-publish-export")?.click();
    expect(key<HTMLInputElement>(pane.el, "apps-publish-publisher")?.value).toBe("");
    expect(key<HTMLInputElement>(pane.el, "apps-publish-name")?.value).toBe("weather");
    // A publisher that is no word is said, and nothing runs.
    await run(pane.el, "export", "Acme Inc");
    expect(rowOf(pane.el)?.textContent).toContain("lowercase letters and digits");
    expect(ran.map(([id]) => id)).not.toContain("desk.apps.export");
    await run(pane.el, "export");
    expect(ran.at(-1)).toEqual(["desk.apps.export", { app: WEATHER, id: "acme.weather" }]);
    expect(rowOf(pane.el)?.textContent).toContain("ui/app.js, line 3: ana@example.org");
    key(pane.el, "apps-publish-save")?.click();
    await settle();
    expect(bridged[0]).toEqual([
      "dialog.save",
      { title: "Save Weather for a market", suggestedName: "acme.weather.desk-app" },
    ]);
    expect(bridged[1]?.[1]).toEqual({
      path: "~/Desktop/acme.weather.desk-app",
      content: '{"format":"desk-app/1"}',
      scope: { permission: "fs:write", paths: ["~/Desktop/acme.weather.desk-app"] },
    });
    expect(rowOf(pane.el)?.textContent).toContain("no desk installs it directly");
  });

  it("submit sends nothing while something looks private, then says the market's answer", async () => {
    const submitted = (args: Record<string, unknown>) =>
      args.yes
        ? {
            sent: true,
            id: "acme.weather",
            sha256: SHA,
            size: 23,
            posted: `${MARKET}submissions`,
            state: "listed",
            version: "0.1.0",
          }
        : { sent: false, id: "acme.weather", sha256: SHA, private: [MAIL] };
    const { pane, ran } = await mounted({ submitted });
    open(pane.el, WEATHER);
    await run(pane.el, "submit");
    expect(ran.at(-1)).toEqual(["desk.apps.submit", { app: WEATHER, id: "acme.weather" }]);
    expect(rowOf(pane.el)?.textContent).toContain("ana@example.org");
    key(pane.el, "apps-publish-anyway")?.click();
    await settle();
    expect(ran.at(-1)).toEqual([
      "desk.apps.submit",
      { app: WEATHER, id: "acme.weather", yes: true },
    ]);
    expect(rowOf(pane.el)?.querySelector("[role=status]")?.textContent).toBe(
      `${MARKET} lists acme.weather 0.1.0 now.`,
    );
  });

  it("says a refusal's reasons, and why it could not be sent", async () => {
    const refused = () => ({
      sent: true,
      id: "acme.weather",
      sha256: SHA,
      size: 23,
      posted: `${MARKET}submissions`,
      state: "refused",
      reasons: ["its trial found problems"],
    });
    const { pane } = await mounted({ submitted: refused, language: "ko" });
    open(pane.el, WEATHER);
    await run(pane.el, "submit");
    const said = rowOf(pane.el)?.textContent ?? "";
    expect(said).toContain(`${MARKET}이(가) acme.weather을(를) 거절했습니다`);
    expect(said).toContain("its trial found problems");
    const failing = () => {
      throw new Error(
        "desk.apps.submit: local.weather was not exported: its page did not pass the trial.",
      );
    };
    const second = await mounted({ submitted: failing });
    open(second.pane.el, WEATHER);
    await run(second.pane.el, "submit");
    expect(rowOf(second.pane.el)?.textContent).toContain("Could not submit Weather");
  });

  it("reads a market on this computer by its name", () => {
    for (const market of [
      MARKET,
      "http://127.9.9.9/",
      "http://localhost:8790/m/",
      "https://a.localhost/",
      "http://[::1]:8790/",
    ])
      expect(onThisComputer(market), market).toBe(true);
    for (const market of [
      "http://127.0.0.1:8790",
      "http://10.0.0.7/",
      "https://apps.example.test/",
      "http://127.0.0.1.example.test/",
      "http://u:p@127.0.0.1/",
      "http://127.0.0.1/?a=/",
      "ftp://127.0.0.1/",
      "",
      8790,
      undefined,
    ])
      expect(onThisComputer(market), String(market)).toBe(false);
  });
});
