import type { BridgeRequest, BridgeResponse } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { AppStores, type StoreTap } from "./apps-stores";
import { instanceKey } from "./instances";

const APP = "local.list";
const TWO = instanceKey(APP, 2);
const set = (key: string, value: unknown): BridgeRequest => ({
  id: 7,
  method: "store.set",
  params: { key, value },
});
const get = (key: string): BridgeRequest => ({ id: 8, method: "store.get", params: { key } });
const ok = (result: object) => ({ id: 8, ok: true, result }) as BridgeResponse;

function stores() {
  const kept = new Map<string, unknown>();
  const forward = vi.fn(async (request: BridgeRequest, app: string) => {
    const { key, value } = request.params as { key: string; value?: unknown };
    if (value === "too long")
      return { id: 1, ok: false, error: { code: "too_large", message: "64 KiB at most" } };
    if (request.method === "store.set") kept.set(`${app} ${key}`, value);
    const now = kept.get(`${app} ${key}`);
    return ok(request.method === "store.get" && now !== undefined ? { value: now } : {});
  });
  const post = vi.fn();
  const share = vi.fn();
  const host = { bridge: { forward }, post, share } as unknown as ConstructorParameters<
    typeof AppStores
  >[0];
  return { made: new AppStores(host), forward, post, share };
}

const tap = (): StoreTap => ({
  set: vi.fn((_, __, value) => [value, "and theirs"]),
  got: vi.fn(() => "what there is now"),
  seen: vi.fn(),
});

it("leaves every call alone that no tap is for", () => {
  const { made } = stores();
  const other: BridgeRequest = { id: 1, method: "init.get", params: {} };
  for (const request of [set("items", [1]), get("items"), other]) {
    expect(made.before(APP, request)).toBe(request);
    const answer = ok({ value: 1 });
    expect(made.after(APP, request, answer)).toBe(answer);
  }
});

it("writes and answers what the tap of the app says, for each of its windows", () => {
  const { made } = stores();
  const mine = tap();
  const off = made.tap(APP, mine);
  expect(made.before(TWO, set("items", 1))).toEqual(set("items", [1, "and theirs"]));
  expect(mine.set).toHaveBeenCalledWith(TWO, "items", 1);
  expect(made.after(APP, get("items"), ok({}))).toEqual(ok({ value: "what there is now" }));
  expect(mine.got).toHaveBeenCalledWith(APP, "items", undefined);
  vi.mocked(mine.got).mockReturnValueOnce(undefined);
  expect(made.after(APP, get("new"), ok({}))).toEqual(ok({}));
  // Refused, or another app's.
  const refused = { id: 8, ok: false, error: { code: "internal", message: "" } } as BridgeResponse;
  expect(made.after(APP, get("items"), refused)).toBe(refused);
  expect(made.before("local.other", set("items", 1))).toEqual(set("items", 1));
  // A newer tap took its place: letting go of the older changes nothing.
  const newer = tap();
  made.tap(APP, newer);
  off();
  made.before(APP, set("items", 2));
  expect(newer.set).toHaveBeenCalledTimes(1);
});

it("hears which state a page has, and only that", () => {
  const { made } = stores();
  const mine = tap();
  made.tap(APP, mine);
  expect(made.message(APP, { type: "desk:seen", n: 3 })).toBe(true);
  expect(mine.seen).toHaveBeenCalledWith(APP, 3);
  expect(made.message(APP, { type: "desk:seen", n: "3" })).toBe(true);
  expect(made.message("local.other", { type: "desk:seen", n: 1 })).toBe(true);
  expect(mine.seen).toHaveBeenCalledTimes(1);
  for (const other of [undefined, null, "desk:seen", { type: "desk:state" }])
    expect(made.message(APP, other)).toBe(false);
});

it("remembers what the pages of an app made here used, and of no other", () => {
  const { made } = stores();
  made.before(APP, set("items", ["우유"]));
  made.after(TWO, get("items"), ok({ value: ["우유"] }));
  made.after(TWO, get("title"), ok({}));
  made.before("acme.notes", set("text", "mine"));
  const { values, pages } = made.used(APP);
  expect(values).toEqual({ items: ["우유"], title: undefined });
  expect([...pages].map(([window, keys]) => [window, [...keys]])).toEqual([
    [APP, ["items"]],
    [TWO, ["items", "title"]],
  ]);
  expect(made.used("acme.notes").values).toEqual({});
  for (let i = 0; i < 100; i += 1) made.before(APP, set(`k${i}`, i));
  expect(Object.keys(made.used(APP).values)).toHaveLength(64);
});

it("reads and writes the store of an app as that app, and tells when the core refuses", async () => {
  const { made, forward, share } = stores();
  await made.write(APP, "items", ["우유"]);
  expect(await made.read(APP, "items")).toEqual(["우유"]);
  expect(await made.read("local.other", "items")).toBeUndefined();
  expect(forward.mock.calls.map(([, app]) => app)).toEqual([APP, APP, "local.other"]);
  await expect(made.write(APP, "items", "too long")).rejects.toThrow("64 KiB at most");
  made.share(APP, { type: "desk:together" }, true);
  expect(share).toHaveBeenCalledWith({ type: "desk:together" }, APP, true);
});
