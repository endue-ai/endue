import { BridgeCallError, StubError } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "./bridge/core";
import { ManualClock } from "./clock";
import { CommandError } from "./commands";
import { PolicyHub } from "./hub";
import type { NoticeInput } from "./notify";
import type { DeskContext } from "./policies/context";
import { policyWords } from "./policies/words";
import { brokenRecordNotice, installStart, type StartInfo, startNotices } from "./start";

const BROKEN = [
  { name: "store.json", path: "/data/store.json.broken" },
  { name: "apps.json", path: "/data/apps.json.broken" },
];

describe("startNotices", () => {
  it("names the apps a crash-loop safe start held off, with Start normally", () => {
    const info: StartInfo = {
      safe: { reason: "crash-loop", heldOff: ["endue.notes", "endue.terminal"] },
      broken: [],
    };
    const [notice, ...rest] = startNotices(info);
    expect(rest).toEqual([]);
    expect(notice?.title).toMatch(/safe mode/i);
    expect(notice?.body).toContain("endue.notes");
    expect(notice?.body).toContain("endue.terminal");
    expect(notice?.actions).toEqual([{ label: "Start normally", command: "desk.start.normally" }]);
  });

  it("gives each broken file one notice naming it, with Show in file manager", () => {
    const notices = startNotices({ broken: BROKEN });
    expect(notices.map((n) => n.title)).toEqual([
      "store.json could not be read",
      "apps.json could not be read",
    ]);
    for (const [index, notice] of notices.entries()) {
      const file = BROKEN[index];
      expect(notice.body).toContain(`${file?.name}.broken`);
      expect(notice.actions).toEqual([
        { label: "Show in file manager", command: "desk.files.reveal", args: { path: file?.path } },
      ]);
    }
  });

  it("speaks the desk's language, its buttons too", () => {
    const say = policyWords({ language: () => "ko" });
    const safe = { reason: "crash-loop", heldOff: ["endue.notes"] } as const;
    const said = (info: StartInfo) =>
      startNotices(info, say).map((n) => [n.title, n.body, n.actions?.[0]?.label]);
    expect(
      said({ safe: { ...safe, heldOff: ["endue.notes"] }, broken: BROKEN.slice(0, 1) }),
    ).toEqual([
      [
        "endue를 안전 모드로 시작했습니다",
        "지난 두 번의 시작이 끝까지 진행되지 않았습니다. 이번 시작에서 꺼 둔 앱: endue.notes.",
        "일반 모드로 시작",
      ],
      [
        "store.json 파일을 읽지 못했습니다",
        "endue가 이 파일 없이 시작했고, 파일은 store.json.broken(으)로 남겨 두었습니다.",
        "파일 관리자에서 보기",
      ],
    ]);
    // Nothing was held off: the sentence that names apps would end in nothing.
    expect(said({ safe: { reason: "crash-loop", heldOff: [] }, broken: [] })[0]?.[1]).toBe(
      "지난 두 번의 시작이 끝까지 진행되지 않았습니다. 이번 시작에서 꺼 둔 앱은 없습니다.",
    );
    expect(brokenRecordNotice("session", "/data", say).title).toBe("저장된 세션을 읽지 못했습니다");
  });

  it("says nothing more when the person asked for safe mode: the badge says it", () => {
    const info: StartInfo = { safe: { reason: "asked", heldOff: ["endue.notes"] }, broken: [] };
    expect(startNotices(info)).toEqual([]);
  });
});

describe("brokenRecordNotice", () => {
  it("names a store record the desk could not read and shows store.json", () => {
    const notice = brokenRecordNotice("session", "/data");
    expect(notice.title).toBe("The saved session could not be read");
    expect(notice.body).toContain("session.broken");
    expect(notice.actions).toEqual([
      {
        label: "Show in file manager",
        command: "desk.files.reveal",
        args: { path: "/data/store.json" },
      },
    ]);
  });
});

describe("a start step that fails", () => {
  it("a start step that fails says why in one error notice", () => {
    const core = browserCore({ manifests: [] });
    const hub = new PolicyHub(core.client);
    const ctx = { hub, bridge: core.client, clock: new ManualClock() } as unknown as DeskContext;
    const notices: NoticeInput[] = [];
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const start = installStart(ctx, { notify: (n) => void notices.push(n), save: async () => {} });
    try {
      const message = "read the apps folder: Input/output error (os error 5)";
      start.failed(new BridgeCallError("app.list", { code: "io_error", message }));
      start.failed(new CommandError("cancelled", "the person closed the pick"));
      expect(notices).toEqual([
        {
          caller: "desk",
          title: "endue did not finish starting",
          body: "The system reported a read or write error. Check that the folder and its disk are there, then try again.",
          level: "error",
        },
      ]);
      expect(log).toHaveBeenCalledOnce();
    } finally {
      start.dispose();
      log.mockRestore();
    }
  });
});

describe("a record of the desk's own that the core does not save", () => {
  it("is told from the start on, by whichever part wrote it, until the desk is gone", async () => {
    const full = "could not save /data/store.json: No space left on device (os error 28)";
    const core = browserCore({
      manifests: [],
      handlers: {
        "store.set": () => {
          throw new StubError("io_error", full);
        },
      },
    });
    const hub = new PolicyHub(core.client);
    const ctx = { hub, bridge: core.client, clock: new ManualClock() } as unknown as DeskContext;
    const notices: NoticeInput[] = [];
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const start = installStart(ctx, { notify: (n) => void notices.push(n), save: async () => {} });
    // As the desk's parts write: the failure is let go.
    const write = (key: string) =>
      core.client.call("store.set", { key, value: ["약속 하나"] }).catch(() => {});
    try {
      await write("recent-files");
      await write("shell.promises");
      expect(
        notices.filter((notice) => notice.title === "endue could not save its records"),
      ).toEqual([
        {
          caller: "desk",
          title: "endue could not save its records",
          body: "The disk is full. What changed since is lost if endue closes before it is saved again.",
          level: "error",
        },
      ]);
    } finally {
      start.dispose();
    }
    const before = notices.length;
    await write("shell.feed");
    expect(notices).toHaveLength(before);
    log.mockRestore();
  });
});
