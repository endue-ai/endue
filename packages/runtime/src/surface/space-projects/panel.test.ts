// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { fixtureProjects } from "../../bridge/studio-projects";
import { spaceProjects } from "./panel";

const settle = () => new Promise((r) => setTimeout(r, 0));
function press(el: HTMLElement, key: string) {
  const btn = el.querySelector<HTMLButtonElement>(`[data-action="${key}"]`);
  expect(btn, key).toBeTruthy();
  btn?.click();
}
function fill(el: HTMLElement, name: string, text: string) {
  const box = el.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!box) throw Error(name);
  box.value = text;
  box.dispatchEvent(new Event("input"));
}
const submit = (el: HTMLElement) =>
  el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
async function seed() {
  const api = fixtureProjects(async () => {});
  const p = await api.create("s", { draft: { code: "QA", name: "Quality" } });
  const row = await api.createTicket("s", {
    code: "QA",
    draft: { title: "Private work", client_request_id: "k1" },
  });
  return { api, p, row };
}
it("preserves an unacknowledged ticket draft and reuses its creation key", async () => {
  const { api, p } = await seed(),
    create = api.createTicket;
  const send = vi.spyOn(api, "createTicket").mockImplementationOnce(async (...args) => {
    await create(...args);
    throw Error("Reply lost");
  });
  const panel = spaceProjects("s", api, () => "en");
  await settle();
  press(panel.el, "project-" + p.id);
  await settle();
  press(panel.el, "new-ticket");
  fill(panel.el, "title", "Ship today");
  submit(panel.el);
  await settle();
  expect(panel.el.querySelector<HTMLInputElement>('[name="title"]')?.value).toBe("Ship today");
  submit(panel.el);
  await settle();
  expect(send.mock.calls[0]?.[1].draft.client_request_id).toBe(
    send.mock.calls[1]?.[1].draft.client_request_id,
  );
  expect(panel.el.querySelector("h2")?.textContent).toBe("Ship today");
  panel.off();
});
it("hides restricted content and project controls for a member without grants", async () => {
  const { api, p, row } = await seed();
  const hidden = { summary: row.summary, content: null };
  vi.spyOn(api, "get").mockResolvedValue({
    ...p,
    viewer: { can_manage: false, can_close: false, can_create_ticket: false },
  });
  vi.spyOn(api, "tickets").mockResolvedValue({ items: [hidden] });
  vi.spyOn(api, "ticket").mockResolvedValue(hidden);
  const panel = spaceProjects("s", api, () => "en");
  await settle();
  press(panel.el, "project-" + p.id);
  await settle();
  expect(
    panel.el.querySelector('[data-action="edit-project"],[data-action="new-ticket"]'),
  ).toBeNull();
  press(panel.el, "ticket-" + row.summary.id);
  await settle();
  expect(panel.el.textContent).toContain("Restricted ticket");
  expect(panel.el.textContent).not.toContain("Private work");
  expect(panel.el.querySelector('[data-action="assign"],[data-action="start-ticket"]')).toBeNull();
  panel.off();
});
it("keeps the reviewed queue revision and ignores results after the space is closed", async () => {
  const { api, p } = await seed();
  const q = {
    running: [],
    waiting: ["QA-2", "QA-1"],
    revision: 7,
    viewer: { can_create: true, can_reorder: true },
  };
  vi.spyOn(api, "queue").mockResolvedValue(q);
  const put = vi.spyOn(api, "setQueue").mockRejectedValue(new Error("The queue changed."));
  const panel = spaceProjects("s", api, () => "en");
  await settle();
  press(panel.el, "project-" + p.id);
  await settle();
  press(panel.el, "queue");
  await settle();
  press(panel.el, "move-QA-1--1");
  press(panel.el, "save-order");
  await settle();
  expect(put).toHaveBeenCalledWith("s", { code: "QA", revision: 7, waiting: ["QA-1", "QA-2"] });
  expect(panel.el.textContent).toContain("The queue changed.");
  panel.off();
  expect(panel.el.textContent).toBe("");
});
