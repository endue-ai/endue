// @vitest-environment jsdom
// The official apps a desk had and lost (ADR 0869, #1848): one notice per start names them in the
// desk's language and offers Get them, Not now and Don't ask again. Nothing but app.list and the
// store is read before Get them, and only the person answers it.
import {
  type AppInfo,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type Language,
  StubError,
  stubCommands,
} from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { someText } from "../briefing/words";
import type { CommandSpec } from "../commands";
import { FIRST_RUN_APP } from "../eris/first-setup";
import { PolicyHub } from "../hub";
import type { NoticeInput } from "../notify";
import type { DeskContext } from "../policies/context";
import type { OfficialApp } from "./catalog";
import { FIRST_RUN, installLost, LOST_COMMAND, LOST_KEY } from "./lost";

/** A catalog of the test's own, in its order; each Korean name differs from the English one. */
const NAMES = [
  ["endue.database", "Database", "데이터베이스"],
  ["endue.astronomy", "Solar system", "태양계"],
  ["endue.ports", "Ports", "포트"],
  ["endue.network", "Network", "네트워크"],
  ["endue.traffic", "Traffic", "트래픽"],
] as const;
const CATALOG: OfficialApp[] = NAMES.map(([id, en, ko]) => {
  const names = { en, ko, ja: en, zh: en, fr: en, de: en };
  return { id, groups: [], icon: null, names, commands: [] };
});
const [[DATABASE], [ASTRONOMY], [PORTS], [NETWORK], [TRAFFIC]] = NAMES;
const NOTES = "endue.notes";
const PORTS_ONLY = ["Not installed since the update: Ports"];

const app = (id: string, enabled = true) =>
  ({ id, status: "ready", enabled, builtIn: true, revision: 1 }) as AppInfo;
const ticks = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The window host's part the module reads: surfaces the test opens, hides and closes. */
function screen() {
  const shown = new Map<string, boolean | undefined>();
  const events = new EventTarget();
  const set = (id: string, visible?: boolean) => {
    shown.set(id, visible);
    events.dispatchEvent(new Event("change"));
  };
  return {
    get: (id: string) => (shown.get(id) === undefined ? undefined : document.createElement("p")),
    visible: (id: string) => shown.get(id) === true,
    onChange: (listener: () => void) => {
      events.addEventListener("change", listener);
      return () => events.removeEventListener("change", listener);
    },
    open: (id: string) => set(id, true),
    hide: (id: string) => set(id, false),
    close: (id: string) => set(id),
  };
}

interface Start {
  apps?: AppInfo[];
  lost?: string[];
  language?: Language;
  safe?: boolean;
  fail?: "app.list" | "store.get";
}

/** One desk across starts: its store, every method called and every market command run. */
function world(stored?: unknown) {
  const store = new Map<string, unknown>(stored === undefined ? [] : [[LOST_KEY, stored]]);
  const reads: unknown[] = [];
  const ran: Array<{ id: string; args: unknown; caller: string | undefined }> = [];
  const stubs: Array<{ calls: readonly { method: string }[] }> = [];
  function start(given: Start = {}) {
    const apps = given.apps ?? [app(NOTES)];
    const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
    const stub = browserStub({
      ...registry.handlers,
      "app.list": (params) => {
        reads.push(params);
        if (given.fail === "app.list") throw new StubError("internal", "the registry is busy");
        return { apps, ...(given.lost ? { lost: given.lost } : {}) };
      },
      "store.get": ({ key }) => {
        if (given.fail === "store.get") throw new StubError("internal", "store.json is busy");
        return store.has(key) ? { value: structuredClone(store.get(key)) } : {};
      },
      "store.set": ({ key, value }) => {
        store.set(key, structuredClone(value));
        return {};
      },
    });
    stubs.push(stub);
    const bridge = new BridgeClient(stub);
    const hub = new PolicyHub(bridge);
    for (const id of ["desk.market.get", "desk.market.open"]) {
      const run: CommandSpec["run"] = (args, { caller }) => void ran.push({ id, args, caller });
      hub.commands.define(id, { title: id, owner: "desk", run });
    }
    const defined = vi.spyOn(hub.commands, "define");
    const surfaces = screen();
    const notices: NoticeInput[] = [];
    const language = () => given.language ?? "en";
    const ctx = { hub, bridge, surfaces, language } as unknown as DeskContext;
    const notify = (notice: NoticeInput) => void notices.push(notice);
    const off = installLost(ctx, { notify, safe: given.safe === true, catalog: CATALOG });
    const list = () => Promise.resolve(hub.apply(apps)).then(ticks);
    const answer = (answer: unknown, caller?: string) =>
      hub.commands.settled().then(() => hub.commands.run(LOST_COMMAND, { answer }, caller));
    const titles = () => notices.map(({ title }) => title);
    const spec = () => defined.mock.calls.find(([id]) => id === LOST_COMMAND)?.[1];
    return { surfaces, notices, titles, list, answer, spec, off };
  }
  const listed = (given?: Start) => {
    const s = start(given);
    return s.list().then(() => s);
  };
  /** The methods called on every start's core, but the registry's own (cmd.*). */
  const own = (method: string) => !method.startsWith("cmd.");
  const called = () => stubs.flatMap((s) => s.calls.map((c) => c.method));
  const methods = () => new Set(called().filter(own));
  const sets = () => called().filter((method) => method === "store.set").length;
  return { store, sets, reads, ran, start, listed, methods };
}

it("offers the apps the core lost, by name in the desk's language", async () => {
  const w = world();
  const s = await w.listed({ language: "ko", lost: [PORTS, DATABASE, NOTES] });
  expect(s.notices).toHaveLength(1);
  const [notice] = s.notices;
  expect(notice).toMatchObject({ caller: "desk", level: "info" });
  const names = someText("ko", ["데이터베이스", "포트"], 3);
  expect(notice?.title).toBe(`업데이트 후 설치되어 있지 않은 앱: ${names}`);
  expect(notice?.title).not.toContain(NOTES);
  expect(notice?.body).toBe("전에 쓰던 앱입니다. 검토하기 전에는 아무것도 내려받지 않습니다.");
  expect(notice?.actions).toEqual([
    { label: "받기", command: LOST_COMMAND, args: { answer: "get" } },
    { label: "나중에", command: LOST_COMMAND, args: { answer: "later" } },
    { label: "다시 묻지 않기", command: LOST_COMMAND, args: { answer: "never" } },
  ]);
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [DATABASE, PORTS] });
  expect(w.reads).toEqual([{ scope: { permission: "app:manage" } }]);
});

it("names three and counts the rest", async () => {
  const s = await world().listed({ lost: [TRAFFIC, NETWORK, PORTS, ASTRONOMY, DATABASE] });
  const said = someText("en", ["Database", "Solar system", "Ports", "Network", "Traffic"], 3);
  expect(said).toBe("Database, Solar system, Ports and 2 more");
  expect(s.titles()).toEqual([`Not installed since the update: ${said}`]);
});

it("offers nothing without lost apps", async () => {
  const failing = (fail: Start["fail"]): Start => ({ lost: [PORTS], fail });
  for (const given of [{}, failing("app.list"), failing("store.get")]) {
    const w = world();
    const s = await w.listed(given);
    expect(s.notices, JSON.stringify(given)).toEqual([]);
    expect(w.sets(), JSON.stringify(given)).toBe(0);
  }
});

it("reads a stored value of another shape as an empty list, and keeps only catalog ids", async () => {
  const w = world("garbage");
  await w.listed({ lost: [PORTS] });
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [PORTS] });
  const odd = Array.from({ length: 5000 }, (_, i) => `endue.x${i}<b>`);
  w.store.set(LOST_KEY, { apps: [...odd, PORTS, PORTS, 42, null, { id: DATABASE }] });
  const s = await w.listed({ lost: ["../endue.ports", ` ${NETWORK}`, PORTS, PORTS] });
  expect(s.titles()).toEqual(PORTS_ONLY);
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [PORTS] });
});

it("Get them opens one review of exactly those apps", async () => {
  const w = world();
  const s = await w.listed({ lost: [PORTS, DATABASE] });
  await s.answer("get");
  expect(w.ran).toEqual([
    { id: "desk.market.get", args: { apps: [DATABASE, PORTS] }, caller: undefined },
  ]);
  expect(w.sets()).toBe(1);
  const empty = world();
  const e = await empty.listed();
  await e.answer("get");
  expect(empty.ran).toEqual([{ id: "desk.market.open", args: {}, caller: undefined }]);
  expect(empty.sets()).toBe(0);
});

it("Not now offers them again at the next start", async () => {
  const w = world();
  const first = await w.listed({ lost: [PORTS, DATABASE] });
  await first.answer("later");
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [DATABASE, PORTS] });
  first.off();
  const second = await w.listed();
  expect(second.notices).toEqual(first.notices);
  expect(w.ran).toEqual([]);
});

it("Don't ask again ends the offer for good", async () => {
  const w = world();
  const first = await w.listed({ lost: [PORTS, DATABASE] });
  await first.answer("never");
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [], never: true });
  first.off();
  const second = await w.listed({ lost: [NETWORK, TRAFFIC] });
  expect(second.notices).toEqual([]);
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [], never: true });
});

it("an app installed or no longer in the catalog leaves the list", async () => {
  const stored = { apps: [DATABASE, "endue.gone", PORTS] };
  const apps = [app(NOTES), app(DATABASE, false)];
  const w = world(stored);
  const s = await w.listed({ apps });
  expect(s.titles()).toEqual(PORTS_ONLY);
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [PORTS] });
  const all = world(stored);
  const held = await all.listed({ apps: [...apps, app(PORTS)] });
  expect(held.notices).toEqual([]);
  expect(all.store.get(LOST_KEY)).toEqual({ apps: [] });
});

it("waits for the first run", async () => {
  const s = await world().listed({ apps: [app(NOTES), app(FIRST_RUN)], lost: [PORTS] });
  s.surfaces.open(NOTES);
  expect(s.notices).toEqual([]);
  s.surfaces.open(FIRST_RUN);
  expect(s.notices).toEqual([]);
  s.surfaces.close(FIRST_RUN);
  expect(s.titles()).toEqual(PORTS_ONLY);
  s.surfaces.open(FIRST_RUN);
  s.surfaces.hide(FIRST_RUN);
  s.surfaces.open(NOTES);
  expect(s.notices).toHaveLength(1);
  const off = await world().listed({ apps: [app(NOTES), app(FIRST_RUN, false)], lost: [PORTS] });
  expect(off.titles()).toEqual(PORTS_ONLY);
});

it("shows once per start", async () => {
  const s = world().start({ lost: [PORTS] });
  for (let i = 0; i < 3; i += 1) await s.list();
  s.surfaces.open(NOTES);
  await ticks();
  expect(s.notices).toHaveLength(1);
  const early = world();
  const e = early.start({ lost: [PORTS] });
  await e.answer("get");
  await e.list();
  expect(early.ran.map(({ id }) => id)).toEqual(["desk.market.get"]);
  expect(e.notices).toEqual([]);
});

it("posts nothing in safe mode", async () => {
  const w = world();
  const s = await w.listed({ lost: [PORTS], safe: true });
  expect(s.notices).toEqual([]);
  expect(w.store.get(LOST_KEY)).toEqual({ apps: [PORTS] });
});

it("reads only the apps and the store before Get them", async () => {
  const w = world();
  const first = await w.listed({ lost: [PORTS, DATABASE], apps: [app(NOTES), app(FIRST_RUN)] });
  first.surfaces.open(FIRST_RUN);
  first.surfaces.close(FIRST_RUN);
  await ticks();
  await first.answer("later");
  first.off();
  await w.listed({ safe: true });
  const third = await w.listed({ lost: [NETWORK] });
  await third.answer("never");
  const read = new Set(["app.list", "store.get", "store.set"]);
  expect(w.methods()).toEqual(read);
  await third.answer("get");
  expect(w.methods()).toEqual(read);
});

it("answers the person only", async () => {
  const w = world();
  const s = await w.listed({ lost: [PORTS] });
  for (const caller of ["agent:eris", "endue.launcher", "endue.notes", "routine:r1"])
    for (const answer of ["get", "later", "never"])
      await expect(s.answer(answer, caller), caller).rejects.toThrow(/only the person/);
  // A run the core did not bring: an empty caller or `desk` named is no person either.
  const spec = s.spec();
  for (const caller of ["", "desk"])
    await expect(
      Promise.resolve().then(() => spec?.run({ answer: "never" }, { caller })),
      JSON.stringify(caller),
    ).rejects.toThrow(/only the person/);
  await expect(s.answer("install")).rejects.toThrow();
  expect(w.sets()).toBe(1);
  expect(w.ran).toEqual([]);
  expect(spec?.agent).toBeUndefined();
  expect(FIRST_RUN).toBe(FIRST_RUN_APP);
});
