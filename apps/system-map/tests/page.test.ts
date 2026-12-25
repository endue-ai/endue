// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { mountPage } from "../ui/page.js";
import { snapshot } from "../ui/topology.js";
import { all, find } from "./render.js";

beforeEach(() => {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

it("collects on request, opens a branch and shows the selected element after refresh", async () => {
  const collect = vi.fn(async () =>
    snapshot({ interfaces: "en0: flags=1<UP> mtu 1500\n\tinet 192.0.2.5" }),
  );
  const t = (key: string) => key;
  mountPage(document, { collect, t, supported: true });
  expect(collect).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>("#refresh")?.click();
  await vi.waitFor(() => expect(document.querySelector('[data-id="network"]')).toBeTruthy());
  const click = (id: string) => find(`#hierarchy [data-id="${id}"]`).click();
  click("network");
  click("interfaces");
  const adapter = all("#hierarchy [role=treeitem]").find((row) => row.textContent?.includes("en0"));
  expect(adapter).toBeDefined();
  adapter?.click();
  expect(document.querySelector("#details")?.textContent).toContain("192.0.2.5");
  document.querySelector<HTMLButtonElement>("#refresh")?.click();
  await vi.waitFor(() => expect(collect).toHaveBeenCalledTimes(2));
  expect(document.querySelector("#details")?.textContent).toContain("192.0.2.5");
});

it("offers a person-triggered permission retry and keeps the last snapshot after a failed refresh", async () => {
  const collect = vi
    .fn()
    .mockRejectedValueOnce(new Error("denied"))
    .mockResolvedValueOnce(
      snapshot({
        hardware: JSON.stringify({ SPHardwareDataType: [{ machine_name: "Test host" }] }),
      }),
    )
    .mockRejectedValueOnce(new Error("failed"));
  mountPage(document, { collect, supported: true, t: (key: string) => key });
  const button = document.querySelector<HTMLButtonElement>("#refresh");
  const trouble = find("#trouble");
  expect(trouble.hidden).toBe(true);
  button?.click();
  await vi.waitFor(() => expect(button?.textContent).toBe("allow"));
  // Nothing was read yet: what to do has the page to itself, and is no fault.
  expect(trouble.className).toBe("desk-error-page");
  expect(trouble.dataset.tone).toBe("attention");
  expect(trouble.textContent).toBe("denieddenied.do");
  expect(document.querySelector("#status")?.textContent).toBe("");
  button?.click();
  await vi.waitFor(() =>
    expect(document.querySelector("#detail-title")?.textContent).toBe("Test host"),
  );
  expect(collect.mock.calls[1]?.[1]).toBe(true);
  expect(trouble.hidden).toBe(true);
  button?.click();
  await vi.waitFor(() => expect(trouble.hidden).toBe(false));
  // The last reading stays under it, with its time.
  expect(trouble.className).toBe("desk-error-panel");
  expect(trouble.querySelector(".desk-error-cause")?.textContent).toBe("failed.none");
  expect(document.querySelector("#status")?.textContent).toContain("status.updated");
  expect(document.querySelector("#detail-title")?.textContent).toBe("Test host");
});

it("says why the reports did not come, and reads them again from there", async () => {
  const cause = Object.assign(new Error("proc.spawn: timeout: ps"), { code: "timeout" });
  const collect = vi
    .fn()
    .mockRejectedValueOnce(new Error("failed", { cause }))
    .mockResolvedValueOnce(snapshot({}));
  mountPage(document, { collect, supported: true, t: (key: string) => key });
  find<HTMLButtonElement>("#refresh").click();
  const trouble = find("#trouble");
  await vi.waitFor(() => expect(trouble.hidden).toBe(false));
  expect(trouble.querySelector(".desk-error-title")?.textContent).toBe("failed");
  expect(trouble.querySelector(".desk-error-cause")?.textContent).toBe(
    "It did not answer in time.",
  );
  expect(trouble.querySelector("details pre")?.textContent).toContain("proc.spawn: timeout: ps");
  trouble.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await vi.waitFor(() => expect(document.getElementById("views")?.hidden).toBe(false));
  expect(trouble.hidden).toBe(true);
});

it("identifies unsupported platforms before requesting access", () => {
  const collect = vi.fn();
  mountPage(document, { collect, supported: false, t: (key: string) => key });
  expect(document.querySelector<HTMLButtonElement>("#refresh")?.disabled).toBe(true);
  expect(document.querySelector("#status")?.textContent).toBe("status.unsupported");
  expect(collect).not.toHaveBeenCalled();
});

it("keeps the selected spatial branch when switching to the list", async () => {
  const page = mountPage(document, {
    collect: async () => snapshot({}),
    supported: true,
    t: (key: string) => key,
  });
  document.querySelector<HTMLButtonElement>("#refresh")?.click();
  await vi.waitFor(() => expect(document.getElementById("views")?.hidden).toBe(false));
  const spatial = document.querySelector<HTMLButtonElement>('[data-view="spatial"]');
  expect(spatial).toBeTruthy();
  spatial?.click();
  document.querySelector<HTMLButtonElement>('[data-map-node="network"]')?.click();
  document.querySelector<HTMLButtonElement>('[data-view="list"]')?.click();
  expect(document.querySelector("#detail-title")?.textContent).toBe("group.network");
  page.dispose();
});
