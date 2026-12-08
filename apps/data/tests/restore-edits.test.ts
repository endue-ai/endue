// The unsaved values a sleep kept go back on a file together: the file opens again once, not once
// for each value.
import { expect, it, vi } from "vitest";
import { createEditing } from "../ui/edit/editing.js";
import { createSession } from "../ui/edit/session.js";
import { openFile } from "../ui/formats.js";
import type { Value } from "../ui/keep.js";
import { bytesOf } from "./harness";

vi.mock("../ui/formats.js", async (original) => {
  const real = await original<typeof import("../ui/formats.js")>();
  return { ...real, openFile: vi.fn(real.openFile) };
});

const ITEMS = 10;
const text = (value: (i: number) => unknown) =>
  JSON.stringify(Array.from({ length: ITEMS }, (_, i) => ({ id: i, name: value(i) })));
const values: Value[] = Array.from({ length: ITEMS }, (_, i) => [[0, i, 1], `new ${i}`]);

function editing() {
  return createEditing({ bridge: {}, commands: {} } as never, {} as never);
}
function local(name: string, content: string) {
  const session = createSession(name, bytesOf(content));
  vi.mocked(openFile).mockClear();
  return { name, tier: session.tier, opened: session.opened, session } as never as Parameters<
    ReturnType<typeof createEditing>["restore"]
  >[0] & { session: typeof session };
}
const saved = (file: { session: { bytes: Uint8Array } }) =>
  new TextDecoder().decode(file.session.bytes);

it("ten kept values open a JSON file again once", async () => {
  const file = local(
    "a.json",
    text((i) => `old ${i}`),
  );
  await expect(editing().restore(file, values)).resolves.toBe(true);
  expect(saved(file)).toBe(text((i) => `new ${i}`));
  expect(file.opened).toBe(file.session.opened);
  expect(openFile).toHaveBeenCalledTimes(1);
});

it("one value that cannot be set leaves a JSON file as it was", async () => {
  const before = text((i) => `old ${i}`);
  const file = local("a.json", before);
  await expect(editing().restore(file, [...values, [[0, 1, 0], "{}"]])).resolves.toBe(false);
  expect(saved(file)).toBe(before);
  // Nothing of it is left in the next edit.
  file.session.edit([0, 0, 0], "7");
  expect(saved(file)).toBe(before.replace('"id":0', '"id":7'));
});

it("a YAML file takes every kept value too", async () => {
  const file = local("a.yaml", "one: 1 # first\ntwo: b\n");
  const kept: Value[] = [
    [[0, 0], "10"],
    [[0, 1], "c"],
  ];
  await expect(editing().restore(file, kept)).resolves.toBe(true);
  expect(saved(file)).toBe("one: 10 # first\ntwo: c\n");
});

it("a file in the worker is asked for them all at once", async () => {
  const request = vi.fn(async () => ({ changed: true, label: "JSON" }));
  const file = { name: "a.json", tier: "lossless", opened: { remote: { request } } } as never;
  await expect(editing().restore(file, values)).resolves.toBe(true);
  expect(request.mock.calls).toEqual([["edit", { values }]]);
});
