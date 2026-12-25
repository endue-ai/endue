import type { BridgeEvent, UpdateStatus } from "@endue-ai/bridge";
import { checkedWhen } from "@endue-ai/runtime";
import { describe, expect, it, vi } from "vitest";
import {
  aboutText,
  installUpdates,
  type Lang,
  ROW,
  rowFor,
  type UpdateRow,
  type UpdatesHost,
} from "./updates";

const status = (state: UpdateStatus["state"], extra: Partial<UpdateStatus> = {}): UpdateStatus => ({
  state,
  current: { version: "0.1.0", commit: "fa7a4af" },
  channel: "stable",
  ...extra,
});

const staged = status("staged", {
  release: { version: "0.2.0", notes: "https://github.com/endue-ai/Desk/releases/tag/v0.2.0" },
  staged: true,
});

type Run = (args: unknown, from: { caller?: string }) => unknown;

/** The desk's language as the store tells it: `speak` is the settings read, or the person's choice. */
function language(first: Lang = "en") {
  let state = { lang: first };
  const told = new Set<() => void>();
  return {
    get: () => state,
    watch: (_select: unknown, listener: () => void) => {
      told.add(listener);
      return () => told.delete(listener);
    },
    speak: (lang: Lang) => {
      state = { lang };
      for (const listener of [...told]) listener();
    },
    told,
  };
}

/** A host whose core answers update.status with `first` (or refuses), with every call recorded. */
function host(first: UpdateStatus | Error, picked?: string) {
  const listeners: Array<(event: BridgeEvent) => void> = [];
  const calls: Array<{ method: string; params: unknown }> = [];
  const defined = new Map<string, Run>();
  const names = new Map<string, () => string>();
  const rows: Array<UpdateRow | null> = [];
  let remembered: string | null = null;
  const speaks = language();
  const h: UpdatesHost & { calls: typeof calls; defined: Map<string, Run>; rows: typeof rows } = {
    core: {
      call: vi.fn(async (method: string, params: unknown) => {
        calls.push({ method, params });
        if (method === "update.status" && first instanceof Error) throw first;
        return method === "update.status" ? first : status("checking");
      }) as unknown as UpdatesHost["core"]["call"],
      onEvent: (listener) => {
        listeners.push(listener);
        return () => listeners.splice(listeners.indexOf(listener), 1);
      },
    },
    ready: Promise.resolve(),
    language: speaks,
    show: (row) => rows.push(row),
    commands: {
      define: (id, spec) => {
        defined.set(id, spec.run);
        names.set(id, spec.title);
        return () => defined.delete(id);
      },
      has: (id) => id === "desk.palette.pick" && picked !== undefined,
      run: vi.fn(async () => picked),
    },
    notify: vi.fn(),
    memory: {
      get: () => remembered,
      set: (v) => {
        remembered = v;
      },
    },
    calls,
    defined,
    rows,
  };
  const emit = (data: UpdateStatus) => {
    for (const listener of listeners) listener({ event: "update.changed", data });
  };
  const title = (id: string) => names.get(`desk.update.${id}`)?.();
  return { h, emit, title, speaks };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("updates", () => {
  it("a build that does not update itself shows and registers nothing", async () => {
    const { h } = host(new Error("update.status: unsupported: this build does not update itself"));
    installUpdates(h);
    await settle();
    expect(h.defined.size).toBe(0);
    expect(h.rows).toEqual([]);
  });

  it("shows the download, then Restart to update, and announces a staged build once", async () => {
    const { h, emit } = host(
      status("downloading", { release: { version: "0.2.0" }, received: 25, total: 100 }),
    );
    installUpdates(h);
    await settle();
    expect(h.rows.at(-1)).toEqual({ id: ROW, text: "Downloading endue 0.2.0 · 25%" });
    emit(staged);
    expect(h.rows.at(-1)).toEqual({
      id: ROW,
      text: "endue 0.2.0 is ready",
      action: { label: "Restart to update", command: "desk.update.apply" },
    });
    emit(status("checking", { release: staged.release, staged: true }));
    emit(staged);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "endue 0.2.0 is ready" }),
    );
    expect([...h.defined.keys()].sort()).toEqual([
      "desk.update.about",
      "desk.update.apply",
      "desk.update.check",
      "desk.update.download",
      "desk.update.later",
      "desk.update.notes",
      "desk.update.on-restart",
    ]);
  });

  it("does not announce a version it announced before a restart", async () => {
    const { h } = host(staged);
    h.memory.set("0.2.0");
    installUpdates(h);
    await settle();
    expect(h.rows.at(-1)?.text).toBe("endue 0.2.0 is ready");
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("restarts at once for the person, and asks the person when another caller asks", async () => {
    const person = host(staged);
    installUpdates(person.h);
    await settle();
    await person.h.defined.get("desk.update.apply")?.({}, {});
    expect(person.h.calls.map((c) => c.method)).toContain("update.apply");
    expect(person.h.calls.at(-1)?.params).toEqual({ scope: { permission: "update:manage" } });

    const declined = host(staged, "later");
    installUpdates(declined.h);
    await settle();
    const asked = declined.h.defined.get("desk.update.apply")?.({}, { caller: "example.agent" });
    await expect(asked).rejects.toThrow("did not agree");
    expect(declined.h.commands.run).toHaveBeenCalledWith(
      "desk.palette.pick",
      expect.objectContaining({ title: "example.agent asks to restart endue into 0.2.0" }),
    );
    expect(declined.h.calls.map((c) => c.method)).not.toContain("update.apply");

    const agreed = host(staged, "restart");
    installUpdates(agreed.h);
    await settle();
    await agreed.h.defined.get("desk.update.apply")?.({}, { caller: "example.agent" });
    expect(agreed.h.calls.map((c) => c.method)).toContain("update.apply");

    const nobody = host(staged);
    installUpdates(nobody.h);
    await settle();
    await expect(
      nobody.h.defined.get("desk.update.apply")?.({}, { caller: "example.agent" }),
    ).rejects.toThrow();
  });

  it("opens the release notes on GitHub", async () => {
    const { h } = host(staged);
    installUpdates(h);
    await settle();
    await h.defined.get("desk.update.notes")?.({}, {});
    expect(h.calls.at(-1)).toEqual({
      method: "shell.open",
      params: {
        target: "https://github.com/endue-ai/Desk/releases/tag/v0.2.0",
        scope: { permission: "shell:open", schemes: ["https"] },
      },
    });
  });

  it("words each state, in Korean too", () => {
    const failed = status("failed", {
      release: { version: "0.2.0" },
      staged: true,
      reason: "no room",
    });
    expect(rowFor(failed, "en")).toEqual({
      id: ROW,
      text: "endue 0.2.0 did not install: no room",
      action: { label: "Try again", command: "desk.update.apply" },
    });
    expect(rowFor(status("failed", { reason: "offline" }), "en")).toBeNull();
    expect(
      rowFor(status("available", { release: { version: "0.2.0" } }), "en")?.action?.command,
    ).toBe("desk.update.download");
    expect(rowFor(status("up-to-date"), "en")).toBeNull();
    expect(rowFor(staged, "ko")?.text).toBe("endue 0.2.0 준비됨");
  });

  it("speaks the desk's language, not the OS's, and its row follows a change of it", async () => {
    // The page starts in the OS's language, and the desk's is read before `ready`.
    const { h, emit, speaks } = host(
      status("downloading", { release: { version: "0.2.0" }, received: 1, total: 4 }),
    );
    speaks.speak("ko");
    installUpdates(h);
    speaks.speak("en");
    await settle();
    expect(h.rows).toEqual([{ id: ROW, text: "Downloading endue 0.2.0 · 25%" }]);
    // The row stands in the rail while the person changes the language: it is said again.
    speaks.speak("ko");
    expect(h.rows.at(-1)).toEqual({ id: ROW, text: "endue 0.2.0 받는 중 · 25%" });
    emit(staged);
    expect(h.rows.at(-1)).toEqual({
      id: ROW,
      text: "endue 0.2.0 준비됨",
      action: { label: "다시 시작해 업데이트", command: "desk.update.apply" },
    });
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "endue 0.2.0 준비됨",
        actions: [
          expect.objectContaining({ label: "다시 시작해 업데이트" }),
          expect.objectContaining({ label: "다음 재시작 시 설치" }),
          expect.objectContaining({ label: "나중에" }),
        ],
      }),
    );
    speaks.speak("de");
    // A change of language draws the row again and announces nothing again.
    expect(h.rows.at(-1)?.text).toBe("endue 0.2.0 ist bereit");
    expect(h.notify).toHaveBeenCalledTimes(1);
    await h.defined.get("desk.update.about")?.(undefined, {});
    expect(h.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...aboutText(staged, "de"), level: "info" }),
    );
  });

  it("asks the person in the desk's language when another caller wants the restart", async () => {
    const { h, speaks } = host(staged, "later");
    installUpdates(h);
    await settle();
    speaks.speak("ko");
    const asked = h.defined.get("desk.update.apply")?.({}, { caller: "example.agent" });
    await expect(asked).rejects.toThrow("did not agree");
    expect(h.commands.run).toHaveBeenCalledWith("desk.palette.pick", {
      title: "example.agent에서 endue를 0.2.0 버전으로 다시 시작하려고 합니다",
      items: [
        { id: "restart", label: "지금 다시 시작" },
        { id: "later", label: "나중에" },
      ],
    });
  });

  it("names its commands in the desk's language", async () => {
    const { h, title, speaks } = host(staged);
    installUpdates(h);
    await settle();
    const named = () =>
      ["check", "download", "apply", "on-restart", "later", "about", "notes"].map(title);
    expect(named()).toEqual([
      "Check for endue updates",
      "Download the endue update",
      "Restart to update endue",
      "Install on next restart",
      "Install the endue update later",
      "About endue",
      "Show the endue release notes",
    ]);
    speaks.speak("ko");
    expect(named()).toEqual([
      "endue 업데이트 확인",
      "endue 업데이트 받기",
      "다시 시작해 endue 업데이트",
      "다음 재시작 시 설치",
      "endue 업데이트 나중에 설치",
      "endue에 관하여",
      "endue 릴리스 노트 보기",
    ]);
  });

  it("a build that does not update itself has no row to say again, nor one that was taken away", async () => {
    const without = host(new Error("update.status: unsupported"));
    installUpdates(without.h);
    await settle();
    without.speaks.speak("ko");
    expect(without.h.rows).toEqual([]);

    const gone = host(staged);
    const stop = installUpdates(gone.h);
    await settle();
    stop();
    const rows = gone.h.rows.length;
    gone.speaks.speak("ko");
    expect(gone.h.rows, "stopped, it draws nothing").toHaveLength(rows);
    expect(gone.speaks.told.size).toBe(0);
  });

  it("later_hides_the_notice_and_keeps_the_rail_row", async () => {
    const { h } = host(staged);
    installUpdates(h);
    await settle();
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "endue 0.2.0 is ready",
        actions: [
          { label: "Restart to update", command: "desk.update.apply" },
          {
            label: "Install on next restart",
            command: "desk.update.on-restart",
            args: { version: "0.2.0" },
          },
          { label: "Later", command: "desk.update.later" },
        ],
      }),
    );
    const rows = h.rows.length;
    await h.defined.get("desk.update.later")?.(undefined, {});
    // Later asks the core for nothing: the build stays staged, the rail keeps its row.
    expect(h.calls.map((c) => c.method)).toEqual(["update.status"]);
    expect(h.rows).toHaveLength(rows);
    expect(h.rows.at(-1)?.action?.command).toBe("desk.update.apply");
  });

  it("a_refused_artifact_shows_a_notice_with_the_reason", async () => {
    const { h, emit } = host(status("downloading", { release: { version: "0.2.0" } }));
    installUpdates(h);
    await settle();
    const refused = status("failed", {
      release: { version: "0.2.0" },
      staged: false,
      reason: "the signature does not match the updater key",
    });
    emit(refused);
    emit(refused);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "endue 0.2.0 was not installed",
        body: "the signature does not match the updater key",
        level: "warning",
      }),
    );
  });

  it("schedules the offered version without interrupting the session", async () => {
    const { h, emit } = host(staged);
    installUpdates(h);
    await settle();
    const schedule = h.defined.get("desk.update.on-restart");
    expect(schedule).toBeDefined();
    await schedule?.({ version: "0.2.0" }, {});
    expect(h.calls.at(-1)).toEqual({
      method: "settings.set",
      params: { key: "update.on-restart", value: "0.2.0" },
    });
    expect(h.calls.map((c) => c.method)).not.toContain("update.apply");
    emit({ ...staged, release: { version: "0.3.0" } });
    await expect(schedule?.({ version: "0.2.0" }, {})).rejects.toThrow();
    await expect(schedule?.({}, { caller: "example.agent" })).rejects.toThrow();
  });

  it("about_shows_version_channel_and_the_staged_build", async () => {
    const { h } = host({ ...staged, channel: "beta" });
    h.memory.set("0.2.0");
    installUpdates(h);
    await settle();
    await h.defined.get("desk.update.about")?.(undefined, {});
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "endue 0.1.0 (fa7a4af)",
        body: "Channel: beta. endue 0.2.0 is ready: restart to update.",
        level: "info",
      }),
    );
    expect(aboutText(status("up-to-date"), "en").body).toBe("Channel: stable. Up to date.");
  });
});

describe("About endue says Up to date only after a check that worked (#2033)", () => {
  const AT = "2026-12-24T07:30:00Z";
  const release = { version: "0.2.0" };
  const body = (s: UpdateStatus, lang: Lang = "en") => aboutText(s, lang).body;
  const when = (lang: Lang = "en") => checkedWhen(AT, lang) ?? "";

  it("says what each state is, in English", () => {
    expect(body(status("up-to-date", { checkedAt: AT }))).toBe("Channel: stable. Up to date.");
    expect(body(status("idle"))).toBe("Channel: stable. Not checked for updates yet.");
    expect(body(status("checking"))).toBe("Channel: stable. Checking for updates…");
    expect(body(status("checking", { checkedAt: AT }))).toBe(
      `Channel: stable. Checking for updates… Last checked ${when()}.`,
    );
    expect(body(status("available", { release, checkedAt: AT }))).toBe(
      "Channel: stable. endue 0.2.0 is available.",
    );
    expect(body(status("downloading", { release, received: 5, total: 10 }))).toBe(
      "Channel: stable. endue 0.2.0 is downloading.",
    );
    expect(body(status("applying", { release, staged: true }))).toBe(
      "Channel: stable. Restarting into endue 0.2.0…",
    );
    expect(body({ ...staged, checkedAt: AT })).toBe(
      "Channel: stable. endue 0.2.0 is ready: restart to update.",
    );
    expect(body(status("failed", { release, reason: "the signature does not match" }))).toBe(
      "Channel: stable. endue 0.2.0 was not installed.",
    );
  });

  it("says a failed check could not check, and when it last could", () => {
    const failed = status("failed", { reason: "offline", checkedAt: AT, channel: "beta" });
    expect(body(failed)).toBe(
      `Channel: beta. Could not check for updates. Last checked ${when()}.`,
    );
    // A restart forgets the time: a check that has failed since then says only that.
    expect(body(status("failed", { reason: "offline" }))).toBe(
      "Channel: stable. Could not check for updates.",
    );
    expect(body(status("failed", { checkedAt: "not a time" }))).toBe(
      "Channel: stable. Could not check for updates.",
    );
    // A staged build stays named whatever the state says.
    expect(body({ ...staged, state: "failed", checkedAt: AT })).toBe(
      "Channel: stable. endue 0.2.0 is ready: restart to update.",
    );
  });

  it("says the same in Korean", () => {
    expect(body(status("up-to-date"), "ko")).toBe("채널: stable. 최신입니다.");
    expect(body(status("failed", { checkedAt: AT }), "ko")).toBe(
      `채널: stable. 업데이트를 확인하지 못했습니다. 마지막 확인: ${when("ko")}.`,
    );
    expect(body(status("idle"), "ko")).toBe("채널: stable. 아직 업데이트를 확인하지 않았습니다.");
  });

  it("never says up to date for any other state, and fills every word, in each language", () => {
    const states: UpdateStatus["state"][] = [
      ...(["idle", "checking", "available", "downloading"] as const),
      ...(["staged", "applying", "failed"] as const),
    ];
    for (const lang of ["en", "de", "fr", "ja", "ko", "zh"] as Lang[]) {
      const fresh = body(status("up-to-date"), lang);
      // The up-to-date words: what follows the channel, which every body starts with.
      const other = body(status("idle"), lang);
      let at = 0;
      while (fresh[at] === other[at]) at += 1;
      const words = fresh.slice(at);
      expect(words.length, lang).toBeGreaterThan(1);
      for (const state of states)
        for (const checkedAt of [AT, undefined]) {
          const said = body(
            status(state, { release, checkedAt, staged: state === "staged" }),
            lang,
          );
          expect(said, `${lang} ${state}`).not.toContain(words);
          expect(said, `${lang} ${state}`).not.toMatch(/\{|\}|undefined|NaN|Invalid/u);
          expect(said.length, `${lang} ${state}`).toBeGreaterThan(fresh.length - words.length);
        }
    }
  });
});
