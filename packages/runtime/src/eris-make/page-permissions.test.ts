// The page of an app Eris makes reaches what the app declares through its desk object (#2016,
// ADR 0949): each use asks first (perm.request), so the person's review comes before the first,
// then makes the bridge call the app's grants allow; a refusal throws plain words in the page's
// language, and a file is reached only once the person picked it.
import { describe, expect, it } from "vitest";
import type { Lang } from "../shell/copy";
import { pageRefusals } from "./copy";
import { DESK_OBJECT, pageOf } from "./page";

type Call = { method: string; params: Record<string, unknown> };

/**
 * The page's desk object with the words of `lang` (none: the page's English), and a bridge that
 * answers as `answers` say.
 */
function page(answers: Record<string, unknown>, lang?: Lang) {
  const win: { desk?: unknown; deskRefusals?: unknown } = {};
  const refusals = lang ? { refusals: pageRefusals(lang) } : {};
  const html = pageOf({ title: "Weather", lang: lang ?? "en", html: "<p>", ...refusals });
  const words = /<script>window\.deskRefusals = (.*?);<\/script>/.exec(html)?.[1];
  win.deskRefusals = words ? JSON.parse(words) : undefined;
  const code = DESK_OBJECT.replace(/^<script>/, "").replace(/<\/script>$/, "");
  new Function("window", code)(win);
  const calls: Call[] = [];
  const answer = (method: string) => {
    const given = answers[method];
    if (given instanceof Error) throw given;
    return given ?? {};
  };
  const runs: Array<{ name: string; args: unknown }> = [];
  const ctx = {
    appId: "local.weather",
    bridge: {
      call: async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        return answer(method);
      },
    },
    commands: {
      on: () => () => {},
      run: async (name: string, args: unknown) => {
        runs.push({ name, args });
        return { saved: 1 };
      },
    },
  };
  const desk = win.desk as {
    connect(ctx: unknown): void;
    fetch(
      url: string,
      init?: unknown,
    ): Promise<{ status: number; ok: boolean; text: string; json(): unknown }>;
    events(range?: unknown): Promise<unknown[]>;
    saveEvent(change: unknown): Promise<unknown>;
    pick(options?: unknown): Promise<string | null>;
    read(path: string): Promise<string>;
    write(path: string, text: string): Promise<void>;
  };
  desk.connect(ctx);
  return { desk, calls, runs };
}

const denied = () => Object.assign(new Error("denied"), { code: "permission_denied" });
const granted = { granted: true };

describe("what the page of an app Eris makes reaches", () => {
  it("fetches from a host it names, asking for that host first", async () => {
    const body = JSON.stringify({ temperature: 21 });
    const { desk, calls } = page({
      "perm.request": granted,
      "net.fetch": { status: 200, headers: {}, body, bodyEncoding: "utf8" },
    });
    const response = await desk.fetch("https://api.open-meteo.com/v1/forecast?lat=37", {
      method: "post",
      headers: { "content-type": "application/json" },
      body: { at: "today" },
    });
    expect(response).toMatchObject({ status: 200, ok: true, text: body });
    expect(response.json()).toEqual({ temperature: 21 });
    const scope = { permission: "net:fetch", hosts: ["api.open-meteo.com"] };
    expect(calls).toEqual([
      { method: "perm.request", params: { permission: scope } },
      {
        method: "net.fetch",
        params: {
          url: "https://api.open-meteo.com/v1/forecast?lat=37",
          scope,
          method: "POST",
          headers: { "content-type": "application/json" },
          body: '{"at":"today"}',
        },
      },
    ]);
  });

  it("reads a body the desk sent as base64 as UTF-8 text", async () => {
    const body = JSON.stringify({ city: "서울", sky: "맑음" });
    const { desk } = page({
      "perm.request": granted,
      "net.fetch": {
        status: 404,
        headers: {},
        body: Buffer.from(body).toString("base64"),
        bodyEncoding: "base64",
      },
    });
    const response = await desk.fetch("https://weather.test:8443/today");
    expect(response).toMatchObject({ status: 404, ok: false, text: body });
    expect(response.json()).toEqual({ city: "서울", sky: "맑음" });
  });

  it("reads and changes calendar events in the shapes the calendar takes", async () => {
    const item = {
      id: "e1",
      title: "치과",
      start: "2026-12-24T10:00:00+09:00",
      end: "2026-12-24T11:00:00+09:00",
      calendar: "Home",
      raw: {},
    };
    const { desk, calls, runs } = page({
      "perm.request": granted,
      "data.query": { items: [item] },
    });
    const events = await desk.events({ from: "2026-12-24T00:00:00+09:00" });
    const { raw: _, ...shown } = item;
    expect(events).toEqual([{ ...shown, allDay: false }]);
    expect(calls[1]?.params).toMatchObject({
      scope: { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] },
      query: { where: [{ field: "end", op: "gt", value: "2026-12-24T00:00:00+09:00" }] },
    });
    await desk.saveEvent({ calendar: "Home", do: "update", id: "e1", title: "치과 (미룸)" });
    expect(calls.at(-1)?.params).toEqual({
      permission: { permission: "cmd:invoke", ids: ["desk.calendar.save"] },
    });
    expect(runs).toEqual([
      {
        name: "desk.calendar.save",
        args: { calendar: "Home", changes: [{ do: "update", id: "e1", title: "치과 (미룸)" }] },
      },
    ]);
  });

  it("throws plain words in the page's language when the person refused", async () => {
    const refused = page({ "perm.request": { granted: false, reason: "review-refused" } }, "ko");
    await expect(refused.desk.fetch("https://api.open-meteo.com/")).rejects.toThrow(
      "이 앱이 거기에 닿는 것을 허용하지 않으셨습니다. 설정 › 앱에서 검토를 다시 열 수 있습니다.",
    );
    expect(refused.calls.map((c) => c.method)).toEqual(["perm.request"]);
    const unasked = page({ "perm.request": { granted: false, reason: "undeclared" } });
    await expect(unasked.desk.events()).rejects.toThrow(/does not ask for that/);
    // A page with no words given still says it plainly.
    const bare = page({ "perm.request": { granted: false } });
    await expect(bare.desk.events()).rejects.toThrow(/You did not allow this app/);
  });

  it("reaches a file only once the person picked it", async () => {
    const { desk, calls } = page({
      "dialog.open": { cancelled: false, paths: ["~/Documents/hello.md"] },
      "dialog.save": { cancelled: true },
      "fs.read": { content: "# Hello" },
    });
    expect(await desk.pick()).toBe("~/Documents/hello.md");
    expect(await desk.pick({ save: true })).toBeNull();
    expect(await desk.read("~/Documents/hello.md")).toBe("# Hello");
    await desk.write("~/Documents/hello.md", "# Changed");
    expect(calls.map((c) => c.method)).toEqual([
      "dialog.open",
      "dialog.save",
      "fs.read",
      "fs.write",
    ]);
    expect(calls.at(-1)?.params).toEqual({
      path: "~/Documents/hello.md",
      content: "# Changed",
      scope: { permission: "fs:write", paths: ["~/Documents/hello.md"] },
    });
    const elsewhere = page({ "fs.read": denied() }, "ja");
    await expect(elsewhere.desk.read("~/Calendar/today.ics")).rejects.toThrow(
      "このアプリは、ここで選んだファイルだけを開きます。",
    );
    const refused = page({ "dialog.open": denied() });
    await expect(refused.desk.pick()).rejects.toThrow(/You did not allow this app/);
    // What is not a refusal passes on as it is.
    const broken = page({ "fs.read": new Error("disk gone") });
    await expect(broken.desk.read("~/a.md")).rejects.toThrow("disk gone");
  });
});
