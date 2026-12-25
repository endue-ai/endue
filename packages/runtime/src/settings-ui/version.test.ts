// @vitest-environment jsdom
// Settings › General's "Version and updates": the running build and what its updater is doing.
import { LANGUAGES, StubError, type UpdateStatus } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { findSections, settingsPanel } from "./panels";
import { checkedWhen, mountVersion, type Running, updatesLine, versionLine } from "./version";

const COMMIT = "3988d433efe604d18fffe2edd771fd73accc8508";
const CHECKED = "2026-12-20T10:15:12Z";
const status = (over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  state: "up-to-date",
  current: { version: "0.8.1", commit: COMMIT },
  channel: "stable",
  ...over,
});
const unsupported = () => {
  throw new StubError("unsupported", "update.status is not served");
};

/** A mounted group over a core that answers `update.status` with `answer` and About with `about`. */
function mount(
  answer: () => UpdateStatus | Promise<UpdateStatus>,
  { about, language = "en" }: { about?: unknown; language?: "en" | "ko" } = {},
) {
  const core = browserCore({ manifests: [], handlers: { "update.status": answer } });
  const run = vi.fn(async (_id: string) => {
    if (about === undefined) throw new Error("no such command");
    return about;
  });
  const section = mountVersion({ bridge: core.client, commands: { run }, language });
  const of = (name: string) => section.el.querySelector<HTMLElement>(`[data-version${name}]`);
  const shown = () => ({
    version: of("")?.textContent,
    updates: of("-updates")?.hidden ? undefined : of("-updates")?.textContent,
    commit: of("-commit")?.hidden ? undefined : of("-commit")?.textContent,
  });
  const changed = (data: UpdateStatus) => core.stub.emit({ event: "update.changed", data });
  return { ...section, shown, of, run, changed };
}

describe("the running build", () => {
  it("shows its version, commit, channel and what the updater last found", async () => {
    const group = mount(() => status({ checkedAt: CHECKED }));
    expect(group.el.hidden).toBe(true);
    await group.ready;
    expect(group.el.hidden).toBe(false);
    expect(group.shown()).toMatchObject({ version: "Version 0.8.1", commit: "Commit 3988d43" });
    expect(group.shown().updates).toMatch(/^Up to date · Stable channel · Checked Dec 20, 2026/u);
    expect(group.of("-commit")?.title).toBe(COMMIT);
    expect(group.run).not.toHaveBeenCalled();
  });

  it("says in Korean what it says in English", async () => {
    const group = mount(() => status(), { language: "ko" });
    await group.ready;
    expect(group.el.querySelector("h3")?.textContent).toBe("버전과 업데이트");
    expect(group.shown()).toEqual({
      version: "버전 0.8.1",
      updates: "최신 버전입니다 · 안정 채널",
      commit: "커밋 3988d43",
    });
  });

  it.each(["0.9.0-rc.1", "0.6.0+local.562ce1d10", `1.0.0-${"a".repeat(58)}`])(
    "shows %s whole",
    async (version) => {
      const group = mount(() => status({ current: { version } }));
      await group.ready;
      expect(group.shown().version).toBe(`Version ${version}`);
      expect(group.shown().commit).toBeUndefined();
    },
  );
});

describe("a build that does not update itself", () => {
  it("shows the version the core knows, and that it does not update", async () => {
    const group = mount(unsupported, { about: { app: { version: "0.7.0", commit: COMMIT } } });
    await group.ready;
    expect(group.run).toHaveBeenCalledExactlyOnceWith("desk.about.read");
    expect(group.shown()).toEqual({
      version: "Version 0.7.0",
      updates: "This build does not update itself. Install a release to get updates.",
      commit: "Commit 3988d43",
    });
  });

  it("names a development build, which has no version of its own", async () => {
    const group = mount(unsupported, { about: { app: { version: "0.0.0" } } });
    await group.ready;
    expect(group.shown()).toMatchObject({ version: "Development build", commit: undefined });
  });

  it("does not say so when the status failed for another reason", async () => {
    const refused = () => {
      throw new StubError("forbidden", "update:manage is needed");
    };
    const group = mount(refused, { about: { app: { version: "0.8.1" } } });
    await group.ready;
    expect(group.shown()).toEqual({ version: "Version 0.8.1", updates: undefined });
  });

  it.each([undefined, null, {}, { app: null }, { app: { version: "" } }, { app: { version: 8 } }])(
    "shows nothing when nobody knows the version: %j",
    async (about) => {
      const group = mount(unsupported, { about });
      await group.ready;
      expect(group.el.hidden).toBe(true);
    },
  );
});

describe("while it is shown", () => {
  const next = { release: { version: "0.9.0" } };

  it("follows the updater from a download to a build that waits for a restart", async () => {
    const group = mount(() => status());
    await group.ready;
    group.changed(status({ ...next, state: "downloading", received: 50, total: 200 }));
    expect(group.shown().updates).toContain("Downloading endue 0.9.0 · 25%");
    group.changed(status({ ...next, state: "staged", staged: true }));
    expect(group.shown().updates).toContain("endue 0.9.0 is ready: restart to update");
    expect(group.shown().version).toBe("Version 0.8.1");
  });

  it("keeps what the updater said when the first answer comes later", async () => {
    let answer = (_: UpdateStatus) => {};
    const group = mount(() => new Promise<UpdateStatus>((resolve) => (answer = resolve)));
    await vi.waitFor(() => group.changed(status({ state: "checking" })));
    answer(status({ state: "idle" }));
    await group.ready;
    expect(group.shown().updates).toBe("Checking for updates… · Stable channel");
  });

  it("draws nothing more once it is gone", async () => {
    const group = mount(() => status());
    group.dispose();
    await group.ready;
    group.changed(status());
    expect(group.el.hidden).toBe(true);
  });

  it("keeps the core's reason for a failed update behind Details", async () => {
    const failed = status({ state: "failed", reason: "the signature does not match" });
    const ko = mount(() => failed, { language: "ko" });
    await ko.ready;
    expect(ko.shown().updates).toBe("마지막 업데이트를 마치지 못했습니다 · 안정 채널");
    const alert = () => ko.el.querySelector('[role="alert"]:not([hidden])');
    expect(alert()?.querySelector(".desk-error-title")?.textContent).toMatch(/^지금 버전을 /);
    expect(alert()?.querySelector("pre")?.textContent).toBe("the signature does not match");
    ko.changed(status());
    expect(alert()).toBeNull();
  });
});

describe("its words", () => {
  it.each([
    [{ state: "downloading", total: 0, received: 5 }, "0%"],
    [{ state: "downloading" }, "0%"],
    [{ state: "downloading", total: 10, received: 99 }, "100%"],
    [{ state: "idle", checkedAt: "not a time" }, "Updates have not been checked yet · Stable"],
    [{ state: "available", channel: "beta" }, "endue 0.9.0 is available · Beta channel"],
    [{ state: "applying", channel: "canary" }, "Restarting into endue 0.9.0… · Canary channel"],
  ] as [Partial<UpdateStatus>, string][])("reads %j", (over, line) => {
    const said = updatesLine(status({ release: { version: "0.9.0" }, ...over }), "en");
    expect(said).toContain(line);
    expect(said).not.toMatch(/Invalid|NaN|undefined|\{/u);
  });

  it("writes when the updater last checked the one way About endue writes it too (#2033)", () => {
    const utc = { timeZone: "UTC" };
    expect(checkedWhen("2026-12-24T07:30:00Z", "en", utc)).toBe("Dec 24, 2026, 7:30 AM");
    expect(checkedWhen("2026-12-24T23:59:00Z", "ko", utc)).toBe("2026. 12. 24. 오후 11:59");
    expect(checkedWhen("2026-12-24T23:59:00-01:00", "en", utc)).toBe("Dec 25, 2026, 12:59 AM");
    expect(checkedWhen(undefined, "en")).toBeUndefined();
    expect(checkedWhen("", "en")).toBeUndefined();
    expect(checkedWhen("not a time", "en")).toBeUndefined();
    const at = "2026-12-24T07:30:00Z";
    expect(updatesLine(status({ state: "up-to-date", checkedAt: at }), "en")).toContain(
      `Checked ${checkedWhen(at, "en")}`,
    );
  });

  it("fills every state, channel and version in each of the desk's languages", () => {
    const states: UpdateStatus["state"][] = [
      ...(["idle", "checking", "up-to-date", "available"] as const),
      ...(["downloading", "staged", "applying", "failed"] as const),
    ];
    for (const language of LANGUAGES) {
      const release = { version: "0.9.0" };
      for (const state of states)
        for (const channel of ["stable", "beta", "canary"] as const) {
          const over = { state, channel, release, checkedAt: CHECKED };
          expect(updatesLine(status(over), language), `${language} ${state}`).toMatch(
            /^[^{}]+ · [^{}]+ · [^{}]+$/u,
          );
        }
      const running: Running = { version: "0.8.1" };
      expect(versionLine(running, language)).toContain("0.8.1");
      expect(updatesLine(undefined, language)).toBe("");
    }
  });
});

it("stands last in General, and is found by its words", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const version = document.createElement("section");
  const el = settingsPanel("general", settings, "en", { version });
  expect(el.lastElementChild).toBe(version);
  expect(settingsPanel("general", settings, "en").textContent).not.toContain("Version");
  for (const query of ["version", "버전", "업데이트", "Mises à jour", "バージョン", "版本"])
    expect(findSections(query), query).toContain("general");
});
