// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { snapshot } from "../ui/topology.js";
import { all, find, render, spot } from "./render.js";
import { desktop, notebook } from "./reports.js";

let page: Awaited<ReturnType<typeof render>> | undefined;
afterEach(() => page?.dispose());

const seen = (selector: string) =>
  all(selector).filter((el) => !el.hasAttribute("data-off") && el.getAttribute("data-path"));

it("draws this Mac, six branches and each item once, before anything is chosen", async () => {
  page = await render(notebook);
  expect(all('[data-kind="mac"], [data-kind="hub"]')).toHaveLength(7);
  for (const name of ["Safari", "Finder", "Wi-Fi", "Field notes", "Headphones", "map.router"])
    expect(spot(name).tagName).toBe("BUTTON");
  expect(all("#scene .use[data-path]").length).toBeGreaterThan(6);
  expect(all(".tag").map((tag) => tag.textContent)).toEqual([
    "1use.https",
    "1use.wifi",
    "1use.internet",
    "2use.read",
    "2use.usb",
    "3use.audio",
    "4use.temperature",
  ]);
  expect(all("#panel ol .desk-list-title").map((title) => title.textContent)).toEqual([
    "path.internet",
    "path.files",
    "path.audio",
    "path.measure",
  ]);
});

it("names lines of one kind that end at one place once", async () => {
  page = await render(desktop);
  const tags = all(".tag").map((tag) => tag.textContent);
  expect(tags.filter((tag) => tag === "1use.httpsMixed")).toHaveLength(1);
  expect(tags).not.toContain("1use.https");
  expect(tags).toContain("1use.tunnel");
  expect(tags).toContain("1use.internet");
  expect(all("#scene .link")).not.toHaveLength(0);
});

it("shows one path's lines and names, from a chip or from its row", async () => {
  page = await render(notebook);
  const paths = (selector: string) => new Set(seen(selector).map((el) => el.dataset.path));
  const before = seen("#scene [data-path]").length;

  find('#paths [data-path-id="files"]').click();
  expect(paths("#scene .use")).toEqual(new Set(["files"]));
  expect(seen(".tag").map((tag) => tag.textContent)).toEqual(["2use.read", "2use.usb"]);
  expect(document.activeElement).toBe(find('#paths [data-path-id="files"]'));
  expect(find('#panel [data-path-id="files"]').getAttribute("aria-pressed")).toBe("true");

  find('#panel [data-path-id="audio"]').click();
  expect(paths("#scene .use")).toEqual(new Set(["audio"]));
  expect(document.activeElement).toBe(find('#panel [data-path-id="audio"]'));
  expect(find('#paths [data-path-id="audio"]').getAttribute("aria-pressed")).toBe("true");

  find('#panel [data-path-id="audio"]').click();
  expect(seen("#scene [data-path]")).toHaveLength(before);
  expect(document.activeElement).toBe(find('#panel [data-path-id="audio"]'));
});

it("says in words how the chosen item is used, and Escape goes back to it", async () => {
  const t = (key: string, params: Record<string, unknown> = {}) =>
    [key, ...Object.values(params)].join(" ");
  page = await render(notebook, { t });
  spot("Finder").click();
  expect(find("#panel h2").textContent).toBe("Finder");
  expect(find("#panel .relations").textContent).toBe("map.use Finder map.usbController use.read");
  expect(spot("Finder").getAttribute("aria-pressed")).toBe("true");

  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(find("#panel h2").textContent).toContain("path.title");
  expect(document.activeElement).toBe(spot("Finder"));
  expect(all('#scene [aria-pressed="true"]')).toEqual([]);

  spot("map.router").click();
  find("#panel button").click();
  expect(document.activeElement).toBe(spot("map.router"));
});

it("keeps the chosen item in the list, with its branches open", async () => {
  page = await render(notebook);
  spot("Safari").click();
  find('[data-view="list"]').click();
  expect([find("#map").hidden, find("#list").hidden]).toEqual([true, false]);
  expect(find("#detail-title").textContent).toBe("Safari");
  expect(find('#hierarchy [aria-current="true"]').textContent).toContain("Safari");
});

it("draws the map again when only the window's height changes", async () => {
  page = await render(notebook);
  const height = () => find("#scene").style.height;
  expect(height()).toBe("700px");
  Object.defineProperty(find("#stage"), "clientHeight", { value: 900 });
  window.dispatchEvent(new Event("resize"));
  await vi.waitFor(() => expect(height()).toBe("900px"));
});

it("draws a name from a report as text", async () => {
  const name = "<img src=x onerror=alert(1)>";
  const hardware = JSON.stringify({ SPHardwareDataType: [{ machine_name: name }] });
  page = await render({ ...notebook, hardware });
  expect(find('[data-kind="mac"] .note').textContent).toBe(name);
  expect(all("img")).toEqual([]);
});

it("reads when it opens only if it may, and draws the map while Wi-Fi is still scanned", async () => {
  let finish = () => {};
  const collect = vi.fn(async (_signal, _again, early) => {
    early(snapshot({ ...notebook, wifi: undefined }, ["wifi"]));
    await new Promise<void>((done) => {
      finish = done;
    });
    return snapshot(notebook);
  });
  page = await render(notebook, { collect });
  expect(collect).toHaveBeenCalledOnce();
  expect(collect.mock.calls[0]?.[1]).toBe(false);
  expect(find("#status").textContent).toContain("status.scanning");
  expect(find<HTMLButtonElement>("#refresh").disabled).toBe(true);
  finish();
  await vi.waitFor(() => expect(find("#status").textContent).toContain("status.updated"));
  expect(find<HTMLButtonElement>("#refresh").disabled).toBe(false);
});
