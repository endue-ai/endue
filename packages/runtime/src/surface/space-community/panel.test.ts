// @vitest-environment jsdom
import type { StudioLobbyMessage } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { fixtureCommunity } from "../../bridge/studio-community";
import { communityPanel } from "./panel";

const settle = () => new Promise((r) => setTimeout(r, 0));
const fixture = () => fixtureCommunity(async () => {});
function click(el: HTMLElement, action: string) {
  const b = el.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  expect(b).toBeTruthy();
  b?.click();
}
function fill(el: HTMLElement, body: string) {
  const f = el.querySelector("textarea");
  if (!f) throw Error("No composer");
  f.value = body;
  f.dispatchEvent(new Event("input"));
}
function submit(el: HTMLElement) {
  el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
}

it("reuses a send key when the acknowledgement was lost and keeps the draft", async () => {
  const api = fixture(),
    post = api.lobbyPost;
  const send = vi.spyOn(api, "lobbyPost").mockImplementationOnce(async (...args) => {
    await post(...args);
    throw Error("Offline");
  });
  const panel = communityPanel("s", "lobby", api, () => "en");
  await settle();
  fill(panel.el, "Project update");
  submit(panel.el);
  await settle();
  expect(panel.el.querySelector("textarea")?.value).toBe("Project update");
  submit(panel.el);
  await settle();
  expect(send.mock.calls[0]?.[2]).toBe(send.mock.calls[1]?.[2]);
  expect(panel.el.querySelectorAll("article")).toHaveLength(1);
  panel.off();
});

it("prepends older messages and marks the latest visible message as read", async () => {
  const api = fixture();
  const row = (id: string): StudioLobbyMessage => ({
    id,
    space_id: "s",
    author: { kind: "user" },
    body: id,
    created_at: "2026-11-30",
  });
  const page = {
    space_id: "s",
    can_post: false,
    has_more: true,
    unread_count: 3,
    items: [row("b"), row("c")],
  };
  const get = vi
    .spyOn(api, "lobbyView")
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce({ ...page, items: [row("a"), row("b")], has_more: false });
  const read = vi.spyOn(api, "lobbyRead").mockResolvedValue({ last_read_message_id: "c" });
  const panel = communityPanel("s", "lobby", api, () => "en");
  await settle();
  expect(panel.el.querySelector("textarea")).toBeNull();
  click(panel.el, "older");
  await settle();
  expect(get).toHaveBeenLastCalledWith("s", "b");
  expect([...panel.el.querySelectorAll("article")].map((n) => n.dataset.message)).toEqual([
    "a",
    "b",
    "c",
  ]);
  click(panel.el, "mark-read");
  await settle();
  expect(read).toHaveBeenCalledWith("s", "c");
  expect(panel.el.textContent).not.toContain("Unread messages");
  panel.off();
});

it("suppresses unauthorized actions and drops a pending response after sign out", async () => {
  const api = fixture(),
    note = await api.wallPost("s", "Secret");
  let finish: (page: Awaited<ReturnType<typeof api.wallList>>) => void = () => {};
  vi.spyOn(api, "wallList")
    .mockResolvedValueOnce({
      items: [{ ...note, can_delete: false }],
      can_write: false,
      can_moderate: false,
    })
    .mockImplementation(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
  const panel = communityPanel("s", "wall", api, () => "ko");
  await settle();
  expect(panel.el.querySelector("article button,textarea")).toBeNull();
  click(panel.el, "refresh");
  panel.off();
  finish({ items: [note], can_write: true, can_moderate: true });
  await settle();
  expect(panel.el.textContent).toBe("");
});
