// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fixtureWork } from "../../bridge/studio-work";
import { spaceWork } from "./panel";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const button = (el: HTMLElement, key: string) => {
  const b = el.querySelector<HTMLButtonElement>(`button[data-work="${key}"]`);
  if (!b) throw Error(key);
  b.click();
};
describe("space work", () => {
  it("reads further pages and displays an empty result", async () => {
    const api = fixtureWork(async () => {});
    const list = vi
      .spyOn(api, "list")
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 20, total: 21, has_next_page: true },
      })
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 2, limit: 20, total: 21, has_next_page: false },
      });
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    const pages = () => panel.el.querySelector(".desk-pages");
    expect(pages()?.textContent).toBe("1221 total");
    expect(pages()?.querySelector('[aria-current="page"]')?.textContent).toBe("1");
    expect(pages()?.querySelector<HTMLButtonElement>("[data-work=previous]")?.disabled).toBe(true);
    button(panel.el, "next");
    await settle();
    expect(list.mock.lastCall?.[1].page).toBe(2);
    expect(pages()?.querySelector('[aria-current="page"]')?.textContent).toBe("2");
    expect(pages()?.querySelector<HTMLButtonElement>("[data-work=next]")?.disabled).toBe(true);
    expect(panel.el.textContent).toContain("No work items");
    panel.off();
  });
  it("shows no pages where one page has them all", async () => {
    const api = fixtureWork(async () => {});
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    expect(panel.el.querySelector(".desk-row")).not.toBeNull();
    expect(panel.el.querySelector(".desk-pages")).toBeNull();
    panel.off();
  });
  it("discards an outstanding read after the account changes and the section closes", async () => {
    const api = fixtureWork(async () => {});
    let complete = () => {};
    vi.spyOn(api, "list").mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = () =>
            resolve({
              items: [
                {
                  id: "secret",
                  space_id: "sp",
                  title: "Previous account",
                  display_status: "done",
                  revision: 1,
                  open_attention_count: 0,
                },
              ],
              pagination: { page: 1, limit: 20, total: 1, has_next_page: false },
            });
        }),
    );
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    panel.off();
    complete();
    await settle();
    expect(panel.el.textContent).not.toContain("Previous account");
  });
  it("reads current state after an interrupted command without replaying it", async () => {
    const api = fixtureWork(async () => {});
    const send = vi.spyOn(api, "command").mockRejectedValue(new Error("Connection lost"));
    const get = vi.spyOn(api, "get");
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    button(panel.el, "item");
    await settle();
    button(panel.el, "pause");
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(panel.el.textContent).toContain("Connection lost");
    panel.off();
  });
  it("uses the viewer's grants for costs and insights", async () => {
    const api = fixtureWork(async () => {});
    const rights = await api.access("sp", {});
    vi.spyOn(api, "access").mockResolvedValue({ ...rights, cost: false, audit: false });
    const cost = vi.spyOn(api, "cost");
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    button(panel.el, "item");
    await settle();
    button(panel.el, "run");
    await settle();
    expect(cost).not.toHaveBeenCalled();
    expect(panel.el.querySelector("[data-work=insights]")).toBeNull();
    panel.off();
  });
});

it("keeps the selected version when a human adds a new latest version and clears it independently", async () => {
  const api = fixtureWork(async () => {});
  const resultId = "wr_report";
  const original = await api.result("sp", { resultId });
  const first = original.versions[0];
  if (!first) throw Error("Missing fixture version");
  await api.accept("sp", { resultId, revision: original.result.revision, versionId: first.id });
  const version = await api.version("sp", {
    resultId,
    baseVersionId: first.id,
    artifactId: "art_revision",
    requestId: "request-version-1",
  });
  const current = await api.result("sp", { resultId });
  expect(current.result.accepted_version_id).toBe(first.id);
  expect(current.result.latest_version?.id).toBe(version.id);
  const clear = await api.clear("sp", { resultId, revision: current.result.revision });
  expect(clear.accepted_version_id).toBeUndefined();
  expect(clear.latest_version?.id).toBe(version.id);
});

it("reads the analytics window, audit cursor and scoped run history including a real zero cost", async () => {
  const api = fixtureWork(async () => {});
  const analytics = vi.spyOn(api, "analytics");
  const audit = vi
    .spyOn(api, "audit")
    .mockResolvedValueOnce({
      entries: [
        {
          id: "entry",
          at: "today",
          action: "result.accept",
          actor: { kind: "user", name: "Member" },
        },
      ],
      next_cursor: "after-entry",
    })
    .mockResolvedValueOnce({ entries: [] });
  const panel = spaceWork("sp", api, () => "en");
  await settle();
  button(panel.el, "insights");
  await settle();
  expect(analytics).toHaveBeenCalledWith("sp", { days: 7 });
  expect(panel.el.textContent).toContain("Previous period");
  expect(panel.el.textContent).toContain("Daily activity");
  button(panel.el, "audit");
  await settle();
  expect(panel.el.textContent).toContain("result.accept");
  button(panel.el, "next");
  await settle();
  expect(audit.mock.lastCall?.[1].cursor).toBe("after-entry");
  expect(panel.el.textContent).toContain("No audit entries");
  button(panel.el, "list");
  await settle();
  button(panel.el, "item");
  await settle();
  button(panel.el, "history");
  await settle();
  expect(panel.el.textContent).toContain("Run 1");
  expect(panel.el.textContent).toContain("Tokens 48");
  expect(panel.el.textContent).toContain("0 credits");
  panel.off();
});

it.each(["admin", "coordinate"])(
  "offers only the supported cancel command for a %s run and hides unavailable follow-ups",
  async (pattern) => {
    const api = fixtureWork(async () => {});
    const row = await api.get("sp", { itemId: "wi_review" });
    if (!row.item.latest_run) throw Error("Missing fixture run");
    row.item.latest_run.pattern = pattern;
    row.pending_change = true;
    vi.spyOn(api, "get").mockResolvedValue(row);
    const panel = spaceWork("sp", api, () => "en");
    await settle();
    button(panel.el, "item");
    await settle();
    expect(panel.el.querySelector('[data-work="cancel"]')).not.toBeNull();
    expect(panel.el.querySelector('[data-work="pause"]')).toBeNull();
    expect(panel.el.querySelector('[data-work="start"]')).toBeNull();
    panel.off();
  },
);

it("requires both run and update permission for a follow-up", async () => {
  const api = fixtureWork(async () => {});
  const rights = await api.access("sp", {});
  vi.spyOn(api, "access").mockResolvedValue({ ...rights, run: false, update: true });
  const panel = spaceWork("sp", api, () => "en");
  await settle();
  button(panel.el, "item");
  await settle();
  expect(panel.el.querySelector('[data-work="start"]')).toBeNull();
  panel.off();
});

it("reuses the reviewed base and request key after a human version was stored but its reply was lost", async () => {
  const api = fixtureWork(async () => {});
  const add = api.version;
  let lost = true;
  const calls = vi.spyOn(api, "version").mockImplementation(async (s, p) => {
    const version = await add(s, p);
    if (lost) {
      lost = false;
      throw Error("Disconnected");
    }
    return version;
  });
  const panel = spaceWork("sp", api, () => "en");
  await settle();
  button(panel.el, "results");
  await settle();
  button(panel.el, "result");
  await settle();
  const input = panel.el.querySelector<HTMLInputElement>('input[name="artifact"]');
  if (!input) throw Error("Missing artifact field");
  input.value = "art_review";
  input.dispatchEvent(new Event("input"));
  button(panel.el, "version");
  await settle();
  expect(panel.el.querySelector("[data-latest]")?.textContent).toContain("Version 2");
  button(panel.el, "version");
  await settle();
  expect(calls.mock.calls[1]).toEqual(calls.mock.calls[0]);
  expect(panel.el.querySelector("[data-latest]")?.textContent).toContain("Version 2");
  panel.off();
});
