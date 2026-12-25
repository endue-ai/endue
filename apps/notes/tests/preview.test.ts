// @vitest-environment jsdom
// The preview in the text's place: drawn when it must be, and saying which pictures it may not show.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPreview } from "../ui/preview.js";
import { words } from "./harness";
import { byId, openPage } from "./page";

beforeEach(openPage);

function preview() {
  const note = { path: "~/Notes/a.md", text: "# a" };
  let refused = 0;
  let changed = () => {};
  const pictures = {
    begin: vi.fn(),
    find: vi.fn(),
    refused: () => refused,
    onChange: (listener: () => void) => {
      changed = listener;
    },
    allow: vi.fn(async () => true),
  };
  const drawn: string[] = [];
  const shown = byId("note-rendered");
  Object.defineProperty(shown, "source", { set: (text: string) => drawn.push(text) });
  const messages = words();
  const api = createPreview(
    document,
    { path: () => note.path, text: () => note.text, editor: byId("note-text") },
    pictures,
    messages,
  );
  return {
    api,
    note,
    pictures,
    drawn,
    shown,
    messages,
    text: byId("note-text"),
    toggle: byId("note-preview"),
    banner: byId("note-refused"),
    refuse(count: number) {
      refused = count;
      changed();
    },
  };
}

it("stands in for the text while it is on, and for nothing with no note open", () => {
  const { api, shown, text, toggle, drawn } = preview();
  api.note(true);
  expect([text.hidden, shown.hidden]).toEqual([false, true]);
  expect(drawn).toEqual([]);
  toggle.click();
  expect([text.hidden, shown.hidden, toggle.getAttribute("aria-pressed")]).toEqual([
    true,
    false,
    "true",
  ]);
  api.note(false);
  expect([text.hidden, shown.hidden]).toEqual([true, true]);
  // The next note is previewed too.
  api.note(true);
  expect(shown.hidden).toBe(false);
  api.close();
  expect([text.hidden, shown.hidden, toggle.getAttribute("aria-pressed")]).toEqual([
    false,
    true,
    "false",
  ]);
});

it("is drawn again for another text or another note only, and each time it is turned on", () => {
  const { api, note, toggle, drawn, shown, pictures } = preview();
  api.note(true);
  toggle.click();
  shown.scrollTop = 50;
  // Saved: the note says the same.
  api.note(true);
  expect(drawn).toEqual(["# a"]);
  note.text = "# b";
  api.note(true);
  expect(drawn).toEqual(["# a", "# b"]);
  expect(shown.scrollTop).toBe(50);
  expect(pictures.begin).toHaveBeenLastCalledWith("~/Notes/a.md", false);
  note.path = "~/Notes/b.md";
  api.note(true);
  expect(drawn).toHaveLength(3);
  expect(shown.scrollTop).toBe(0);
  toggle.click();
  toggle.click();
  expect(drawn).toHaveLength(4);
  expect(pictures.begin).toHaveBeenLastCalledWith("~/Notes/b.md", true);
});

describe("pictures it may not show", () => {
  it("are said over it, in the page's language, and gone with it", () => {
    const { api, toggle, banner, refuse, messages } = preview();
    api.note(true);
    refuse(1);
    expect(banner.hidden).toBe(true);
    toggle.click();
    expect(banner.hidden).toBe(false);
    expect(byId("note-refused-words").textContent).toBe(
      "1 picture is not shown: Notes is not allowed to read it.",
    );
    refuse(3);
    messages.set("ko");
    expect(byId("note-refused-words").textContent).toBe(
      "이미지 3개를 읽을 권한이 없어 보여 주지 못했습니다.",
    );
    api.close();
    expect(banner.hidden).toBe(true);
  });

  it("are asked for by its button, and the preview drawn again where it stood", async () => {
    const { api, toggle, refuse, pictures, drawn, shown } = preview();
    const allow = byId<HTMLButtonElement>("note-allow");
    api.note(true);
    toggle.click();
    refuse(1);
    shown.scrollTop = 80;
    allow.click();
    expect(allow.disabled).toBe(true);
    await vi.waitFor(() => expect(allow.disabled).toBe(false));
    expect(drawn).toHaveLength(2);
    expect(shown.scrollTop).toBe(80);
    pictures.allow.mockResolvedValueOnce(false);
    allow.click();
    await vi.waitFor(() => expect(allow.disabled).toBe(false));
    expect(drawn).toHaveLength(2);
  });

  it("asks nothing of its pictures but their address", () => {
    const { pictures, shown } = preview();
    (shown as unknown as { images(address: string): unknown }).images("a.png");
    expect(pictures.find).toHaveBeenCalledExactlyOnceWith("a.png");
  });
});
