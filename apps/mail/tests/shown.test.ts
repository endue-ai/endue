// What the mail app's answers show beside their results (ADR 0760): the rows and the pane they
// came from, only where they are on screen, and one line in the desk's language. The page stays
// as it was: asking moves nothing.
import { describe, expect, it } from "vitest";
import { LAYOUT, mount, SOURCE } from "./harness";

/** Row `n` of the list, as the recorded page lays it out. */
const row = (n: number, kind: "read" | "write" = "read") => ({
  x: 0,
  y: LAYOUT.bar + n * LAYOUT.row,
  width: LAYOUT.list,
  height: LAYOUT.row,
  kind,
});
const side = (kind: "read" | "write") => ({ ...LAYOUT.side, kind });

describe("what the mail app's answers show", () => {
  it("find marks the rows of the threads found and says how many", async () => {
    const { host, view } = await mount();
    const before = view.shown();
    const found = await host.answered("endue.mail.find", { text: "build" });
    expect(found.focus).toEqual({ regions: [row(2)] });
    expect(found.gist).toBe("1 message found");
    expect(found.result).toMatchObject({ messages: [{ id: "m-build" }] });
    expect(view.shown()).toEqual(before);
    const none = await host.answered("endue.mail.find", { text: "nowhere" });
    expect(none.focus).toBeUndefined();
    expect(none.gist).toBe("Nothing found");
  });

  it("latest marks the newest rows and counts the unread", async () => {
    const { host } = await mount();
    const latest = await host.answered("endue.mail.latest", { limit: 2 });
    expect(latest.focus).toEqual({ regions: [row(0), row(1)] });
    expect(latest.gist).toBe("2 newest · 2 unread");
  });

  it("read marks its thread's row, and the reader only while it shows the message", async () => {
    const { host, view } = await mount();
    const message = { source: SOURCE, id: "m-lunch" };
    const listed = await host.answered("endue.mail.read", message);
    expect(listed.focus).toEqual({ regions: [row(0)] });
    expect(listed.gist).toBe("Mina: Lunch today?");
    expect(view.reading()).toBeNull();
    await host.command("endue.mail.show", message);
    const open = await host.answered("endue.mail.read", message);
    expect(open.focus).toEqual({ regions: [row(0), side("read")] });
    // A message of another mailbox is not on screen: the line, and no place.
    const archived = await host.answered("endue.mail.read", { source: SOURCE, id: "m-old" });
    expect(archived.focus).toBeUndefined();
    expect(archived.gist).toBe("Acme: Welcome to acme");
  });

  it("the draft marks the composer it reads or writes", async () => {
    const { host } = await mount();
    expect(await host.answered("endue.mail.draft")).toEqual({
      invocationId: expect.any(String),
      result: null,
    });
    await host.command("endue.mail.compose", { subject: "Plans" });
    const read = await host.answered("endue.mail.draft");
    expect(read.focus).toEqual({ regions: [side("read")] });
    expect(read.gist).toBe("Draft: Plans");
    const edited = await host.answered("endue.mail.edit-draft", { body: "Friday?" });
    expect(edited.focus).toEqual({ regions: [side("write")] });
    expect(edited.gist).toBe("Draft updated");
  });

  it("says its line in the desk's language", async () => {
    const { host } = await mount({ language: "ko" });
    expect((await host.answered("endue.mail.find", { text: "build" })).gist).toBe("메일 1통 찾음");
    expect((await host.answered("endue.mail.latest", { limit: 3 })).gist).toBe(
      "최근 3통 · 읽지 않음 2",
    );
  });
});
