// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { spaceDocuments } from "./documents";
import type { DocumentClient, SpaceDocument } from "./types";

const saved: SpaceDocument = {
  id: "d1",
  space_id: "s1",
  title: "Notes",
  body: "First draft",
  revision: 2,
  status: "active",
  visibility: "public",
  post_policy: "members",
  can_edit: true,
  can_manage: true,
  updated_at: "2026-11-30",
  people: [],
};
function client() {
  return {
    list: vi.fn(async () => ({
      items: [{ ...saved, excerpt: "First" }],
      total: 52,
      can_create: true,
      can_manage: true,
    })),
    people: vi.fn(async () => ({
      viewerId: "usr_me",
      people: [
        { user_id: "usr_me", display_name: "Current member" },
        { user_id: "usr_creator", display_name: "Creator" },
        { user_id: "usr_owner", display_name: "Owner", is_owner: true },
        { user_id: "usr_guest", display_name: "Guest" },
      ],
    })),
    get: vi.fn(async () => saved),
    create: vi.fn(async () => saved),
    edit: vi.fn(async () => ({ ...saved, revision: 3 })),
    settings: vi.fn(async () => saved),
    archive: vi.fn(async () => ({ ...saved, status: "archived" as const })),
    restore: vi.fn(async () => saved),
    remove: vi.fn(async () => {}),
    history: vi.fn(async () => ({
      current_revision: 2,
      items: [{ revision: 1, title: "Before", created_at: "2026-11-01" }],
    })),
    revision: vi.fn(async () => ({
      document_id: "d1",
      revision: 1,
      title: "Before",
      body: "Earlier body",
      created_at: "2026-11-01",
    })),
    restoreRevision: vi.fn(async () => ({ ...saved, revision: 3 })),
  } satisfies DocumentClient;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
function click(el: HTMLElement, id: string) {
  const b = el.querySelector<HTMLButtonElement>(`[data-action="${id}"]`);
  expect(b, id).toBeTruthy();
  b?.click();
}
function fill(el: HTMLElement, name: string, value: string) {
  const f = el.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!f) throw Error(name);
  f.value = value;
  f.dispatchEvent(new Event("input"));
}
it("paginates a search and keeps a conflicting draft at the revision the editor saw", async () => {
  const api = client();
  const v = spaceDocuments("s1", api, () => "en");
  document.body.append(v.el);
  await settle();
  fill(v.el, "search", "hello");
  click(v.el, "search");
  await settle();
  click(v.el, "next");
  await settle();
  expect(api.list).toHaveBeenLastCalledWith(
    "s1",
    expect.objectContaining({ q: "hello", offset: 50 }),
  );
  click(v.el, "open");
  await settle();
  click(v.el, "edit");
  fill(v.el, "body", "My work");
  api.edit.mockRejectedValueOnce(new Error("Revision changed"));
  click(v.el, "save");
  await settle();
  expect(api.edit).toHaveBeenCalledWith(
    "s1",
    "d1",
    expect.objectContaining({ base_revision: 2, body: "My work" }),
  );
  expect(v.el.querySelector<HTMLTextAreaElement>('[name="body"]')?.value).toBe("My work");
  const refused = v.el.querySelector('[role="alert"]');
  expect(refused?.querySelector(".desk-error-title")?.textContent).toMatch(
    /^Could not change it\. /,
  );
  expect(refused?.querySelector("details pre")?.textContent).toBe("Revision changed");
  v.off();
});
it("reads a past revision, restores the reviewed version and confirms deletion", async () => {
  const api = client();
  const v = spaceDocuments("s1", api, () => "ko");
  await settle();
  click(v.el, "open");
  await settle();
  click(v.el, "history");
  await settle();
  click(v.el, "revision");
  await settle();
  expect(v.el.textContent).toContain("Earlier body");
  click(v.el, "restore-revision");
  click(v.el, "confirm");
  await settle();
  expect(api.restoreRevision).toHaveBeenCalledWith("s1", "d1", 1, 2);
  click(v.el, "archive");
  click(v.el, "confirm");
  await settle();
  click(v.el, "remove");
  expect(api.remove).not.toHaveBeenCalled();
  click(v.el, "confirm");
  await settle();
  expect(api.remove).toHaveBeenCalledWith("s1", "d1");
  v.off();
});
it("enforces read-only controls and ignores a response after the screen is closed", async () => {
  const api = client();
  api.get.mockResolvedValue({ ...saved, can_edit: false, can_manage: false });
  const v = spaceDocuments("s1", api, () => "en");
  await settle();
  click(v.el, "open");
  await settle();
  expect(
    v.el.querySelector('[data-action="edit"],[data-action="settings"],[data-action="remove"]'),
  ).toBeNull();
  click(v.el, "history");
  v.off();
  await settle();
  expect(v.el.textContent).toBe("");
});

afterEach(() => document.body.replaceChildren());

it("picks named members and preserves the viewer when making another member's document private", async () => {
  const api = client();
  api.get.mockResolvedValue({ ...saved, created_by: { kind: "user", user_id: "usr_creator" } });
  const v = spaceDocuments("s1", api, () => "en");
  document.body.append(v.el);
  await settle();
  click(v.el, "open");
  await settle();
  click(v.el, "settings");
  const visibility = v.el.querySelector<HTMLSelectElement>('[name="visibility"]')!;
  visibility.value = "private";
  visibility.dispatchEvent(new Event("change"));
  await settle();
  const chooser = v.el.querySelector<HTMLSelectElement>('[name="member"]')!;
  expect([...chooser.options].map((o) => o.value)).toEqual(["", "usr_guest"]);
  chooser.value = "usr_guest";
  chooser.dispatchEvent(new Event("change"));
  click(v.el, "add-person");
  expect(v.el.querySelector('[data-person="usr_guest"]')?.textContent).toContain("Guest");
  click(v.el, "save");
  await settle();
  expect(api.settings).toHaveBeenCalledWith("s1", "d1", {
    visibility: "private",
    people: ["usr_me", "usr_guest"],
  });
  v.off();
});

it("retains a private creation draft when the roster refuses access", async () => {
  const api = client();
  api.people.mockRejectedValueOnce(new Error("Roster unavailable"));
  const v = spaceDocuments("s1", api, () => "en");
  document.body.append(v.el);
  await settle();
  click(v.el, "new");
  fill(v.el, "title", "Private decision");
  const vis = v.el.querySelector<HTMLSelectElement>('[name="visibility"]')!;
  vis.value = "private";
  vis.dispatchEvent(new Event("change"));
  await settle();
  expect(v.el.querySelector<HTMLButtonElement>('[data-action="save"]')?.disabled).toBe(true);
  const unread = v.el.querySelector('[role="alert"]');
  expect(unread?.querySelector("details pre")?.textContent).toBe("Roster unavailable");
  unread?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await settle();
  expect(v.el.querySelector<HTMLInputElement>('[name="title"]')?.value).toBe("Private decision");
  expect(v.el.querySelector('[name="member"] option[value="usr_me"]')).toBeNull();
  click(v.el, "save");
  await settle();
  expect(api.create).toHaveBeenCalledWith(
    "s1",
    expect.objectContaining({ title: "Private decision", visibility: "private", people: [] }),
  );
  v.off();
});
