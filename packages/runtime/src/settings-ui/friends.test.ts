// @vitest-environment jsdom
// Settings › Connections › Friends (ADR 0963): a name and a handle that is made once; who asks, whom
// this Eris asked and the friends, each with what their Eris is told; what went wrong in the person's
// words; found by its names.
import { BridgeClient, browserStub, type FriendsStatus, StubError } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountFriendsSettings } from "./friends";
import { findSections } from "./panels";

const ID = "did:wba:endue.id:agents:";
const ME = { handle: "sky", name: "Sky" };
const JIMIN = {
  id: `${ID}jimin`,
  handle: "jimin",
  name: "Jimin",
  since: "2026-12-20T09:00:00Z",
  freeTimes: true,
};

function mount(first: Partial<FriendsStatus> = {}, language: "en" | "ko" = "en") {
  const none: FriendsStatus = { state: "off", friends: [], waiting: [], asked: [] };
  let status: FriendsStatus = { ...none, ...first };
  let refuses: string | undefined;
  const set = (next: Partial<FriendsStatus>) => {
    status = { ...status, ...next };
    return { status: structuredClone(status) };
  };
  const answer = (next: Partial<FriendsStatus>) => () => {
    if (refuses) throw new StubError(refuses as "offline", "refused");
    return set(next);
  };
  const stub = browserStub({
    "friends.status": () => set({}),
    "friends.turnOn": answer({ state: "on", me: ME }),
    "friends.turnOff": answer({ state: "off" }),
    "friends.add": answer({ asked: [{ handle: "mina", at: "2026-12-24T05:00:00Z" }] }),
    "friends.answer": answer({ waiting: [], friends: [JIMIN] }),
    "friends.update": answer({ friends: [{ ...JIMIN, freeTimes: false }] }),
    "friends.remove": answer({ friends: [] }),
  });
  const section = mountFriendsSettings({ bridge: new BridgeClient(stub), language });
  document.body.append(section.el);
  const q = <T extends HTMLElement>(key: string) =>
    section.el.querySelector<T>(`[data-key="${key}"]`) as T;
  const calls = (method: string) =>
    stub.calls.filter((c) => c.method === method).map((c) => c.params);
  const press = async (key: string) => {
    q(key).click();
    await section.idle();
  };
  const refuse = (code?: string) => {
    refuses = code;
  };
  return { section, stub, q, calls, press, set, refuse, text: () => section.el.textContent ?? "" };
}

afterEach(() => document.body.replaceChildren());

describe("Settings › Friends", () => {
  it("makes the handle once, with the name friends see, and says it cannot change", async () => {
    const s = mount();
    await s.section.ready;
    expect(s.text()).toContain("cannot be changed later");
    await s.press("friends-on");
    expect(document.activeElement).toBe(s.q("friends-name"));
    s.q<HTMLInputElement>("friends-name").value = "  Sky ";
    await s.press("friends-on");
    expect(document.activeElement).toBe(s.q("friends-handle"));
    expect(s.calls("friends.turnOn")).toEqual([]);
    s.q<HTMLInputElement>("friends-handle").value = " @Sky ";
    await s.press("friends-on");
    expect(s.calls("friends.turnOn")).toEqual([{ name: "Sky", handle: "sky" }]);
    expect(s.text()).toContain("@sky");
    expect(s.q("friends-handle")).toBeNull();

    // Off and on again: the same handle, and nothing typed.
    await s.press("friends-off");
    expect(s.text()).toContain("Turn it on again as Sky");
    await s.press("friends-on");
    expect(s.calls("friends.turnOn").at(-1)).toEqual({ name: "Sky" });
  });

  it("asks a friend by their handle and keeps what was typed when it did not go", async () => {
    const s = mount({ state: "on", me: ME });
    await s.section.ready;
    await s.press("friends-send");
    expect(s.calls("friends.add")).toEqual([]);
    const field = s.q<HTMLInputElement>("friends-add");
    field.value = "mina";
    s.refuse("not_found");
    await s.press("friends-send");
    expect(s.q<HTMLInputElement>("friends-add").value).toBe("mina");
    s.refuse();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await s.section.idle();
    expect(s.text()).toContain("@mina");
    expect(s.text()).toContain("Waiting for an answer.");
    expect(s.q<HTMLInputElement>("friends-add").value).toBe("");
    s.set({ asked: [{ handle: "mina", at: "2026-12-24T05:00:00Z", refused: true }] });
    s.stub.emit({ event: "friends.changed", data: {} });
    await s.section.idle();
    expect(s.text()).toContain("Declined.");
  });

  it("answers who asks, says who is known now, and what their Eris is told", async () => {
    const waiting = [{ id: JIMIN.id, handle: "jimin", at: "2026-12-24T05:00:00Z" }];
    const s = mount({ state: "on", me: ME, waiting });
    await s.section.ready;
    // No name came: the handle says who.
    expect(s.text()).toContain("@jimin");
    await s.press("friends-accept-jimin");
    expect(s.calls("friends.answer")).toEqual([{ id: JIMIN.id, accept: true }]);
    s.stub.emit({ event: "friends.changed", data: { known: JIMIN.id } });
    await s.section.idle();
    await Promise.resolve();
    expect(s.text()).toContain("You and Jimin are connected.");
    const free = s.q<HTMLInputElement>("friends-free-jimin");
    expect([free.checked, free.getAttribute("role")]).toEqual([true, "switch"]);
    await s.press("friends-free-jimin");
    expect(s.calls("friends.update")).toEqual([{ id: JIMIN.id, freeTimes: false }]);
    expect(s.text()).toContain("asks before telling when you are free");
    await s.press("friends-remove-jimin");
    expect(s.calls("friends.remove")).toEqual([{ id: JIMIN.id }]);
    expect(s.text()).not.toContain("Jimin");
  });

  it.each([
    ["signed_out", "Sign in with your endue ID to connect."],
    ["invalid_value", "A handle is up to 32"],
    ["already_exists", "This handle is in use."],
    ["permission_denied", "This endue ID cannot connect"],
    ["offline", "endue AI cannot be reached."],
  ])("says why a handle was not made: %s", async (code, said) => {
    const s = mount();
    await s.section.ready;
    s.q<HTMLInputElement>("friends-name").value = "Sky";
    s.q<HTMLInputElement>("friends-handle").value = "sky";
    s.refuse(code);
    await s.press("friends-on");
    expect(s.text()).toContain(said);
  });

  it.each(["signed_out", "taken", "refused", "limit", "offline"] as const)(
    "a relay that is not reached says why on the person's row: %s",
    async (problem) => {
      const s = mount({ state: "failed", me: ME, problem, friends: [JIMIN] }, "ko");
      await s.section.ready;
      const row = s.section.el.querySelector('[data-setting="friends.me"]');
      expect(row?.querySelector(".desk-failure, [role=alert], .failure-line")).not.toBeNull();
      expect(s.text()).toContain("Jimin (@jimin)");
    },
  );

  it("is found by its names", () => {
    for (const query of ["friends", "handle", "친구", "약속"])
      expect(findSections(query), query).toContain("connections");
  });
});
