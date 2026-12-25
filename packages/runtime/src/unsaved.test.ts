import { BridgeClient, browserStub, type Language, StubError } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NoticeInput } from "./notify";
import { installUnsaved } from "./unsaved";

const FULL = "could not save /data/store.json: No space left on device (os error 28)";
const LARGE = "value is 70000 bytes; the limit is 65536";
const LOST = "What changed since is lost if endue closes before it is saved again.";

/** A desk whose store answers a write of `key` with what `refuse` gives, or takes it. */
function desk(refuse: (key: string) => StubError | undefined, language: Language = "en") {
  const notices: NoticeInput[] = [];
  const stub = browserStub({
    "store.set": ({ key }) => {
      const error = refuse(key);
      if (error) throw error;
      return {};
    },
    "fs.write": () => {
      throw new StubError("io_error", "No space left on device");
    },
  });
  const bridge = new BridgeClient(stub);
  const install = () =>
    installUnsaved({ bridge, language: () => language }, { notify: (n) => notices.push(n) });
  const off = install();
  /** As the desk's own modules write: a failure is let go. */
  const set = (key: string, caller?: string) =>
    bridge
      .call("store.set", { key, value: ["약속 하나"] }, caller ? { caller } : {})
      .catch(() => {});
  return { notices, bridge, off, install, set };
}

const large = () => new StubError("invalid_params", LARGE);
const full = () => new StubError("io_error", FULL);

describe("a record of the desk's own that was not saved", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  afterEach(() => logged.mockClear());

  it("is told and logged once for each record, with the store's own words", async () => {
    const { notices, set } = desk(large);
    await set("shell.promises");
    await set("shell.promises");
    await set("shell.promises");
    expect(notices).toEqual([
      {
        caller: "desk",
        title: "The record shell.promises could not be saved",
        body: `The reason given was “${LARGE}”. ${LOST}`,
        level: "warning",
      },
    ]);
    await set("recent-files");
    expect(notices.map((notice) => notice.title)).toEqual([
      "The record shell.promises could not be saved",
      "The record recent-files could not be saved",
    ]);
    // A part that saves every second fills no log: a record is logged once, with the whole error.
    expect(logged.mock.calls.map(([line, error]) => [line, error.code])).toEqual([
      ["desk: the record shell.promises was not saved:", "invalid_params"],
      ["desk: the record recent-files was not saved:", "invalid_params"],
    ]);
  });

  it("is told once for all of them where the file itself could not be written", async () => {
    const { notices, set } = desk((key) => (key === "session.broken" ? large() : full()));
    for (const key of ["shell.promises", "recent-files", "shell.feed", "shell.promises"])
      await set(key);
    expect(notices).toEqual([
      {
        caller: "desk",
        title: "endue could not save its records",
        body: `The disk is full. ${LOST}`,
        level: "error",
      },
    ]);
    // One record's own trouble is another matter, told beside it.
    await set("session.broken");
    expect(notices.map((notice) => notice.level)).toEqual(["error", "warning"]);
    // Every record that was not saved is in the log, though one notice told of them all.
    expect(logged.mock.calls.map(([line]) => line.split(" ")[3])).toEqual([
      "shell.promises",
      "recent-files",
      "shell.feed",
      "session.broken",
    ]);
  });

  it("says a kind of failure the desk has no words for in the store's", async () => {
    const { notices, set } = desk(() => new StubError("internal", "this page may not call"));
    await set("shell.day");
    expect(notices[0]?.body).toBe(`The reason given was “this page may not call”. ${LOST}`);
  });

  it("speaks the desk's language", async () => {
    const lost = "그 뒤에 바뀐 내용은 다시 저장되기 전에 endue를 닫으면 사라집니다.";
    const one = desk(large, "ko");
    await one.set("shell.promises");
    expect(one.notices[0]).toMatchObject({
      title: "shell.promises 기록을 저장하지 못했습니다",
      body: `이유는 “${LARGE}”입니다. ${lost}`,
    });
    const all = desk(full, "ko");
    await all.set("shell.promises");
    expect(all.notices[0]).toMatchObject({
      title: "endue가 기록을 저장하지 못했습니다",
      body: `디스크가 가득 찼습니다. ${lost}`,
    });
    // Japanese and Chinese put no space between two sentences.
    const japanese = desk(full, "ja");
    await japanese.set("shell.promises");
    expect(japanese.notices[0]?.body).toBe(
      "ディスクがいっぱいです。その後の変更は、もう一度保存される前に endue を閉じると失われます。",
    );
  });

  it("is nothing to tell when the write passed, was an app's own, or was no write", async () => {
    const { notices, bridge, set } = desk((key) => (key === "refused" ? full() : undefined));
    await set("shell.promises");
    await set("refused", "example.notes");
    await bridge
      .forward({ id: 3, method: "store.set", params: { key: "refused", value: 1 } }, "example.a")
      .catch(() => {});
    const scope = { permission: "fs:write" as const, paths: ["~/**"] };
    await bridge.call("fs.write", { path: "~/a.md", content: "", scope }).catch(() => {});
    expect(notices).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("is nothing to tell on a page whose host keeps no store", async () => {
    const notices: NoticeInput[] = [];
    const bridge = new BridgeClient(browserStub({}));
    installUnsaved({ bridge }, { notify: (notice) => notices.push(notice) });
    await bridge.call("store.set", { key: "shell.promises", value: 1 }).catch(() => {});
    expect(notices).toEqual([]);
  });

  it("is told anew by a desk that started again, and by none that is gone", async () => {
    const { notices, off, install, set } = desk(full);
    await set("shell.promises");
    off();
    await set("shell.feed");
    expect(notices).toHaveLength(1);
    const again = install();
    await set("shell.promises");
    expect(notices).toHaveLength(2);
    again();
  });
});
