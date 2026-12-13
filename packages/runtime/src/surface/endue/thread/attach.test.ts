// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleAgentId } from "../../../bridge/studio-fixtures";
import { loadEndue } from "../../../system/endue";
import { endueAgentBody } from "../agent";
import { settle, testDesk } from "../test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

async function mounted(pickFile?: () => Promise<string | null>) {
  const desk = testDesk("en");
  if (pickFile) (desk.ctx as unknown as { pickFile: typeof pickFile }).pickFile = pickFile;
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settle();
  await settle();
  return { ...desk, el };
}

/** Paste `files` into the composer's field. */
function paste(field: HTMLElement, files: File[]) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files } });
  field.dispatchEvent(event);
}

const chips = (el: HTMLElement) =>
  [...el.querySelectorAll(".thread-attached-name")].map((c) => c.textContent);

describe("files go with a line to an endue agent (ADR 0740)", () => {
  it("a pasted file and a picked one go with the line, and the message says so", async () => {
    const { el, bridge } = await mounted(async () => "~/Downloads/quote-a.pdf");
    const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
    if (!field) throw new Error("no composer");
    paste(field, [new File(["hello"], "notes.txt", { type: "text/plain" })]);
    await settle();
    el.querySelector<HTMLButtonElement>("[data-action=attach-file]")?.click();
    await settle();
    expect(chips(el)).toEqual(["notes.txt", "quote-a.pdf"]);
    field.value = "Sum these";
    el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
    await settle();
    expect(bridge.fake.thread.lines.at(-1)?.attachments).toEqual([
      { name: "notes.txt", mediaType: "text/plain", data: btoa("hello") },
      { path: "~/Downloads/quote-a.pdf" },
    ]);
    expect(chips(el)).toEqual([]);
    expect(el.querySelector("[data-attachments]")?.textContent).toBe("2 attached");
  });

  it("a chip's × takes a file back, and a file too large to paste is named", async () => {
    const { el } = await mounted();
    const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
    if (!field) throw new Error("no composer");
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "video.mov");
    paste(field, [new File(["a"], "a.txt"), big]);
    await settle();
    expect(chips(el)).toEqual(["a.txt"]);
    expect(el.querySelector("[data-attach-note]")?.textContent).toContain("video.mov");
    el.querySelector<HTMLButtonElement>(".thread-attached-remove")?.click();
    expect(chips(el)).toEqual([]);
  });

  it("a send that fails gives the files back", async () => {
    const { el, bridge } = await mounted();
    const transport = bridge.studio?.thread;
    const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
    if (!transport || !field) throw new Error("missing thread");
    vi.spyOn(transport, "send").mockRejectedValueOnce(new Error("upload refused"));
    paste(field, [new File(["a"], "a.txt")]);
    await settle();
    field.value = "Read this";
    el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
    await settle();
    await settle();
    expect(chips(el)).toEqual(["a.txt"]);
  });
});
