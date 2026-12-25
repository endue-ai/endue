// @vitest-environment jsdom
// The Eris app's Attach hands her the file (ED-35): the host's picker names it, it shows as a chip
// in the line, and Send hands its path to brain.say as an attachment, as the shell's routes do
// (ED-12, ADR 0485). The core reads it: a picture as a picture, a text file as an excerpt.
import { describe, expect, it } from "vitest";
import { mounted } from "./conversation-harness";
import { say } from "./english";

const said = (h: ReturnType<typeof mounted>) =>
  h.calls.filter((c) => c.method === "brain.say").map((c) => c.params);
const chips = (h: ReturnType<typeof mounted>) =>
  [...h.doc.querySelectorAll("#attachments [data-path]")].map((chip) =>
    chip.getAttribute("data-path"),
  );

describe("Attach in the Eris app", () => {
  it("attaching an image and a text file sends attachments, not pasted text", async () => {
    const h = mounted({ open: ["~/Pictures/cat.png", "~/notes.txt"] });
    await h.click("attach-file");
    const asked = h.calls.find((c) => c.method === "dialog.open")?.params;
    expect(asked).toMatchObject({ multiple: true });
    expect(h.calls.some((c) => c.method === "fs.read")).toBe(false);
    expect(chips(h)).toEqual(["~/Pictures/cat.png", "~/notes.txt"]);
    expect(h.doc.getElementById("attachments")?.textContent).toContain("cat.png");
    expect(said(h)).toHaveLength(0);
    await h.send("What is in these?");
    expect(said(h)).toEqual([
      {
        text: "What is in these?",
        scope: { permission: "brain:converse" },
        attachments: [{ path: "~/Pictures/cat.png" }, { path: "~/notes.txt" }],
      },
    ]);
    expect(chips(h)).toEqual([]);
    expect(h.doc.getElementById("attachments")?.hidden).toBe(true);
    expect(h.text()).toContain(
      say("conversation.attached", { text: "", path: "cat.png, notes.txt" }).trim(),
    );
  });

  it("a chip's remove button takes the file back before Send", async () => {
    const h = mounted({ open: ["~/Pictures/cat.png", "~/notes.txt"] });
    await h.click("attach-file");
    const remove = h.doc.querySelector<HTMLButtonElement>(
      '[data-path="~/Pictures/cat.png"] button',
    );
    expect(remove?.getAttribute("aria-label")).toBe(say("attach.removeName", { name: "cat.png" }));
    remove?.click();
    expect(chips(h)).toEqual(["~/notes.txt"]);
    await h.send("Summarize it");
    expect(said(h)[0]?.attachments).toEqual([{ path: "~/notes.txt" }]);
  });

  it("a cancelled pick attaches nothing and a line without files is the call it always was", async () => {
    const h = mounted({ open: null });
    await h.click("attach-file");
    expect(chips(h)).toEqual([]);
    await h.send("hello");
    expect(said(h)).toEqual([{ text: "hello", scope: { permission: "brain:converse" } }]);
  });

  it("a send that fails keeps the files for the next try", async () => {
    const h = mounted({ open: ["~/notes.txt"], failSend: true });
    await h.click("attach-file");
    await h.send("Summarize it");
    expect(said(h)[0]?.attachments).toEqual([{ path: "~/notes.txt" }]);
    expect(chips(h)).toEqual(["~/notes.txt"]);
  });

  it("a line takes ten files at most, as brain.say does, and says so", async () => {
    const many = Array.from({ length: 12 }, (_, i) => `~/f${i}.txt`);
    const h = mounted({ open: many });
    await h.click("attach-file");
    expect(chips(h)).toHaveLength(10);
    expect(h.doc.getElementById("context-notice")?.textContent).toBe(say("context.error.many"));
    expect(
      h.doc.querySelector("#context-notice .desk-error-panel")?.getAttribute("data-tone"),
    ).toBe("warning");
    await h.send("all of them");
    expect(said(h)[0]?.attachments).toHaveLength(10);
  });

  it("the same file picked twice goes once", async () => {
    const h = mounted({ open: ["~/notes.txt"] });
    await h.click("attach-file");
    await h.click("attach-file");
    expect(chips(h)).toEqual(["~/notes.txt"]);
  });

  it("without a window for the host's dialog, an open file is picked instead, by its path", async () => {
    const h = mounted({ open: "unsupported" });
    await h.click("attach-file");
    expect(h.commands.run).toHaveBeenCalledWith("desk.files.attach");
    expect(h.calls.some((c) => c.method === "fs.read")).toBe(false);
    expect(chips(h)).toEqual(["~/notes.txt"]);
    await h.send("Summarize it");
    expect(said(h)[0]).toMatchObject({
      text: "Summarize it",
      attachments: [{ path: "~/notes.txt" }],
    });
  });

  it("a pick that fails says so and attaches nothing", async () => {
    const h = mounted({ open: "unsupported", pick: null });
    h.commands.run.mockRejectedValueOnce(new Error("Open a text file first, then attach it here."));
    await h.click("attach-file");
    expect(chips(h)).toEqual([]);
    expect(h.doc.getElementById("context-notice")?.textContent).toBe(
      `${say("context.failed")} Open a text file first, then attach it here.`,
    );
  });
});
