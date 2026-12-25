// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { sampleSpaces } from "../../bridge/studio-spaces";
import { directoryRows } from "./space-directory";

describe("space directory", () => {
  const rows = sampleSpaces(0).map((r) => r.space);
  const find = (query = "", filter = "all", sort = "activity", pins: string[] = []) =>
    directoryRows(rows, query, filter, sort, pins, "en").map((s) => s.key);
  it("searches the name, description and goal with normalized text", () => {
    expect(find("  FIRST MAIL ")).toEqual(["launch"]);
    expect(find("books")).toEqual(["reading"]);
    const [first] = rows;
    if (!first) throw new Error("Missing space fixture");
    const korean = { ...first, name: "기획" };
    expect(directoryRows([korean], "기획".normalize("NFD"), "all", "name", [], "ko")).toEqual([
      korean,
    ]);
  });
  it("filters activity and attention, sorts and promotes locally pinned spaces", () => {
    expect(find("", "work")).toEqual(["launch"]);
    expect(find("", "attention")).toEqual(["launch"]);
    expect(find("", "archived")).toEqual([]);
    expect(find("", "all", "created")).toEqual(["launch", "reading"]);
    expect(find("", "all", "name", ["sp_sample002"])).toEqual(["reading", "launch"]);
  });
});

it("requests the archive on demand and opens the chosen space", async () => {
  const { testDesk, settle } = await import("./test-desk");
  const { loadEndue } = await import("../../system/endue");
  const { spaceDirectory } = await import("./space-directory");
  const { ctx, bridge, signIn, store } = testDesk();
  signIn();
  await loadEndue(ctx);
  const studio = bridge.studio;
  if (!studio) throw new Error("Missing studio fixture");
  const reads = vi.spyOn(studio, "spaces");
  const mounted = spaceDirectory(ctx);
  try {
    await settle();
    expect(reads.mock.calls.some(([archived]) => archived)).toBe(false);
    const filter = mounted.el.querySelector<HTMLSelectElement>('select[data-key="dirFilter"]');
    if (!filter) throw new Error("Missing filter");
    filter.value = "archived";
    filter.dispatchEvent(new Event("change"));
    await settle();
    expect(reads).toHaveBeenCalledWith(true);
    const current = mounted.el.querySelector<HTMLSelectElement>('select[data-key="dirFilter"]');
    if (!current) throw new Error("Missing archive filter");
    current.value = "all";
    current.dispatchEvent(new Event("change"));
    await settle();
    const open = Array.from(mounted.el.querySelectorAll("button")).find(
      (button) => button.textContent === "Launch",
    );
    if (!open) throw new Error("Missing Launch");
    open.click();
    expect(store.get().endue.space).toBe("sp_sample001");
  } finally {
    mounted.off?.();
    reads.mockRestore();
  }
});
