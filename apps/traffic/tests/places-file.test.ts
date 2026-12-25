// @vitest-environment jsdom
import { expect, it } from "vitest";
import { $, $$, createDisk, mount, PLACES } from "./harness";
import { ANSWERS, full, inUse } from "./places-fixtures";

const CHOSEN = "~/Downloads/places.mmdb";
const COPY = `${PLACES}/places-networks-2026-11-01.mmdb`;
const text = (selector: string) => ($(selector).hidden ? "" : ($(selector).textContent ?? ""));
const chooser = () =>
  $$('[data-act="choose"]').find(
    (button) => button.offsetParent !== null || !button.closest("[hidden]"),
  );

function chosen(file: Uint8Array) {
  const disk = createDisk();
  disk.bytes.set(CHOSEN, file);
  disk.granted.add(CHOSEN);
  return disk;
}

it("a chosen file is copied into the app's folder and used once it reads correctly", async () => {
  const disk = chosen(full());
  const window = await mount({ disk, dialog: () => ({ cancelled: false, paths: [CHOSEN] }) });
  expect(text("#places")).toContain("Unplaced");
  chooser()?.click();
  await window.settle();

  expect(disk.places()).toEqual(["places-networks-2026-11-01.mmdb"]);
  // The file was read where it is under the dialog's grant of it, then copied.
  const reads = disk.calls.filter(({ path }) => path === CHOSEN);
  expect(reads.length).toBeGreaterThan(0);
  for (const read of reads) expect(read).toMatchObject({ method: "fs.read", encoding: "base64" });
  const copied = disk.calls.findIndex(({ method }) => method === "fs.copy");
  expect(disk.calls[copied]).toMatchObject({ from: CHOSEN, path: COPY });
  const after = disk.calls.slice(copied + 1);
  expect(after.filter(({ path, from }) => path === CHOSEN || from === CHOSEN)).toEqual([]);
  expect(window.store.get("places")).toMatchObject({
    v: 1,
    places: { path: COPY, holds: ["places", "networks"], type: "Test-City", brought: "chosen" },
    networks: { path: COPY },
  });

  // Lookups answer from the copy.
  expect(await window.places.lookup("198.51.100.99")).toEqual(ANSWERS["198.51.100.7"]);
  expect(text("#places")).toContain("Around Tokyo, Japan");
  expect(text("#places")).toContain("Sample Cloud (AS64501)");
  window.close();
});

it("a damaged file is refused with a sentence and the previous file stays in use", async () => {
  const good = full();
  const cut = Uint8Array.from([...good.subarray(0, 200), ...good.subarray(good.lastIndexOf(0xab))]);
  const disk = chosen(cut);
  const store = { places: inUse(disk) };
  const window = await mount({
    disk,
    store,
    dialog: () => ({ cancelled: false, paths: [CHOSEN] }),
  });
  await window.settle();
  expect(text("#places")).toContain("Around Wellington, New Zealand");
  const before = structuredClone(window.store.get("places"));

  chooser()?.click();
  await window.settle();
  expect(text("#db-state")).toMatch(
    /That file is cut short\. Its search tree is not whole\. The database in use stays\./,
  );
  expect(window.store.get("places")).toEqual(before);
  expect(disk.places()).toEqual(["places-networks-2026-11-01.mmdb"]);
  expect(disk.calls.some(({ method }) => method === "fs.copy")).toBe(false);
  expect(await window.places.lookup("192.0.2.200")).toEqual(ANSWERS["192.0.2.10"]);
  expect(text("#places")).toContain("Around Wellington, New Zealand");

  // In Korean too, and a file that is no database says what it lacks.
  disk.bytes.set(CHOSEN, new TextEncoder().encode("not a database"));
  window.close();
  const korean = await mount({
    disk,
    store,
    language: "ko",
    dialog: () => ({ cancelled: false, paths: [CHOSEN] }),
  });
  chooser()?.click();
  await korean.settle();
  expect(text("#db-state")).toContain("MaxMind DB 메타데이터가 없습니다");
  korean.close();
});

it("removing the file leaves destinations Unplaced", async () => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  expect(text("#places")).toContain("Around Seoul, South Korea");
  const remove = $$("#files button");
  expect(remove).toHaveLength(1);
  remove[0]?.click();
  await window.settle();

  expect(window.store.get("places")).toEqual({ v: 1 });
  expect([...disk.trashedBytes.keys()]).toEqual([COPY]);
  expect(text("#places")).not.toContain("Around");
  expect(
    $$("#places .desk-list-desc").every((row) => row.textContent?.startsWith("Unplaced")),
  ).toBe(true);
  disk.calls.length = 0;
  expect(await window.places.lookup("198.51.100.42")).toBeNull();
  expect(disk.calls.filter(({ method }) => method === "fs.read")).toEqual([]);
  window.close();
});
