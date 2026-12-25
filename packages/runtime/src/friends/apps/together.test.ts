// @vitest-environment jsdom
// An app used together over two desks, from her tool to the stop (ADR 0964).
import type { FriendMessage } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import type { Item } from "../town-apps-test";
import { type Desk, settle, type Town, town } from "../town-test";
import { SHARE, UNSHARE } from "./tool";

const LIST: Item[] = [{ text: "우유" }, { text: "달걀 한 판" }, { text: "대파" }, { text: "두부" }];

let here: Town;
afterEach(() => here.dispose());

/** Her shopping list, made just now on her desk. */
async function made(options: { items?: Item[]; name?: string } = {}): Promise<string> {
  here = town();
  await settle();
  const { sky } = here;
  const app = sky.apps.make(options.name ?? "장보기 목록", options.items ?? LIST);
  sky.kept.set("eris.apps", [app]);
  return app;
}

/** Her turn shares `app`, and the person says yes. */
async function sent(app: string, args: Record<string, unknown> = {}) {
  const { sky } = here;
  const answer = sky.run(SHARE, { app, friend: "지민", ...args });
  await settle();
  await sky.press(true);
  await here.pass(2000);
  return answer;
}

/** Both use it. */
async function together(options: Parameters<typeof made>[0] = {}) {
  const app = await made(options);
  await sent(app);
  await here.jimin.press(true);
  await here.pass(1000);
  return { app, mine: here.sky.apps.page(app), theirs: here.jimin.apps.shared() };
}

const texts = ({ items }: { items: Item[] }) => items.map(({ text }) => text);
const kinds = (desk: Desk) =>
  desk.sent.flatMap(({ message }) => (message ? [(message as FriendMessage).kind] : []));
const said = (desk: Desk) => desk.aloud.at(-1);

describe("sharing an app with a friend", () => {
  it("asks first, with what the app does and what it cannot", async () => {
    const app = await made();
    const { sky } = here;
    void sky.run(SHARE, { app, friend: "지민", keeps: "목록" });
    await settle();
    expect(sky.island.at(-1)).toMatchObject({
      ring: "asking",
      line: "**다 만들었어요.** 지민 님에게 보낼까요?",
      facts: [
        { label: "이 앱이 하는 일", value: "목록 저장, 함께 고치기" },
        { label: "못 하는 일", value: "파일 · 마이크 · 다른 사이트 접근" },
      ],
      answers: { yes: "허용", no: "허용 안 함" },
    });
    expect(sky.sent).toEqual([]);
    await sky.press(false);
    expect(sky.sent).toEqual([]);
  });

  it("sends it on a yes, and says how to stop", async () => {
    const app = await made();
    const { sky } = here;
    const answer = sky.run(SHARE, { app, friend: "지민이" });
    await settle();
    await sky.press(true);
    expect(sky.island.at(-1)).toMatchObject({ ring: "working", state: "보내는 중" });
    await here.pass(1000);
    const say = "지민 님에게 보냈어요. 언제든 “공유 멈춰”라고 하면 닫혀요.";
    expect(await answer).toEqual({ sent: true, say });
    expect(sky.island.at(-1)).toMatchObject({ ring: "done", line: say });
  });

  it("asks the friend, and opens it there without installing anything", async () => {
    const app = await made();
    const { sky, jimin } = here;
    await sent(app);
    expect(jimin.apps.held.size).toBe(0);
    expect(jimin.island.at(-1)).toMatchObject({
      ring: "asking",
      line: "**장보기 목록** 앱을 하늘 님이 함께 쓰자고 해요.",
      facts: [
        { label: "담긴 것", value: "우유, 달걀 한 판, 대파 …" },
        { label: "못 하는 일", value: "파일 · 마이크 · 다른 사이트 접근" },
      ],
      answers: { yes: "설치 없이 열기", no: "열지 않기" },
    });
    await jimin.press(true);
    await here.pass(600);
    const theirs = jimin.apps.shared();
    expect(texts(theirs)).toEqual(texts(sky.apps.page(app)));
    expect(theirs.line).toBe("하늘 · 지민 함께 쓰는 중");
    expect(sky.apps.page(app).line).toBe("하늘 · 지민 함께 쓰는 중");
    expect(said(sky)).toBe("지민 님이 장보기 목록 앱을 열었어요.");
    expect(said(jimin)).toBe("하늘 님과 함께 쓰는 중이에요. 언제든 “공유 멈춰”라고 하면 닫혀요.");
    const [held] = [...jimin.apps.held.values()];
    if (!held) throw new Error("nothing opened");
    expect(held.manifest).toMatchObject({ name: "장보기 목록 · 하늘", kind: "ui" });
    expect(held.manifest).not.toHaveProperty("permissions");
    expect(held.manifest).not.toHaveProperty("contributes");
  });

  it("shows each what the other changes, with the name, within a message", async () => {
    const { mine, theirs } = await together();
    theirs.tick("우유");
    await here.pass(300);
    expect(mine.items[0]).toEqual({ text: "우유", done: true });
    expect(mine.lit).toEqual({ texts: ["우유"], by: "지민" });
    mine.add("귤 한 봉지");
    await here.pass(300);
    expect(texts(theirs)).toEqual([...texts({ items: LIST }), "귤 한 봉지"]);
    expect(theirs.lit).toEqual({ texts: ["귤 한 봉지"], by: "하늘" });
    // Nothing goes on by itself.
    await here.pass(5000);
    expect(kinds(here.sky).filter((kind) => kind === "app.change")).toHaveLength(1);
    expect(kinds(here.jimin).filter((kind) => kind === "app.change")).toHaveLength(1);
  });

  it("keeps both changes made at the same moment", async () => {
    const { mine, theirs } = await together();
    mine.add("귤");
    theirs.add("김");
    theirs.take("대파");
    await here.pass(8000);
    expect(texts(mine)).toEqual(texts(theirs));
    expect([...texts(mine)].sort()).toEqual(["귤", "김", "달걀 한 판", "두부", "우유"].sort());
  });

  it("sends a burst as few messages, the first at once", async () => {
    const { mine, theirs } = await together();
    for (let n = 1; n <= 20; n += 1) {
      mine.add(`살 것 ${n}`);
      await here.pass(100);
    }
    await here.pass(3000);
    expect(theirs.items).toHaveLength(LIST.length + 20);
    expect(kinds(here.sky).filter((kind) => kind === "app.change").length).toBeLessThan(5);
  });

  it("closes at the friend's when the owner says stop", async () => {
    const { app, mine } = await together();
    const { sky, jimin } = here;
    const answer = await sky.run(UNSHARE);
    expect(answer).toEqual({
      stopped: true,
      say: "공유를 멈췄어요. 지민 님 쪽에서도 닫혀요.",
    });
    await here.pass(400);
    expect(jimin.apps.held.size).toBe(0);
    expect(said(jimin)).toBe("하늘 님이 공유를 멈춰서 장보기 목록 앱을 닫았어요.");
    expect(sky.apps.held.has(app)).toBe(true);
    expect(mine.line).toBe("");
    const before = sky.sent.length;
    mine.add("김");
    await here.pass(2000);
    expect(sky.sent).toHaveLength(before);
    expect(await sky.run(UNSHARE)).toMatchObject({ stopped: false });
  });

  it("ends for both when the friend says stop, and the owner's app stays", async () => {
    const { app, mine } = await together();
    const { sky, jimin } = here;
    expect(await jimin.run(UNSHARE, { app: "장보기" })).toEqual({
      stopped: true,
      say: "장보기 목록 앱을 닫았어요. 하늘 님에게는 그대로 있어요.",
    });
    await here.pass(400);
    expect(jimin.apps.held.size).toBe(0);
    expect(sky.apps.held.has(app)).toBe(true);
    expect(mine.line).toBe("");
    expect(said(sky)).toBe("지민 님이 이제 장보기 목록 앱을 함께 쓰지 않아요.");
  });

  it("ends when either removes the app, or a friend is a friend no more", async () => {
    const { mine } = await together();
    const { sky, jimin } = here;
    const [copy] = jimin.apps.held.keys();
    jimin.apps.call("app.remove", { app: copy });
    await here.pass(400);
    expect(mine.line).toBe("");
    here.dispose();
    const again = await together();
    here.sky.apps.call("app.remove", { app: again.app });
    await here.pass(400);
    expect(here.jimin.apps.held.size).toBe(0);
    here.dispose();
    await together();
    here.jimin.status = { ...here.jimin.status, friends: [] };
    await here.jimin.tell({ event: "friends.changed", data: {} });
    expect(here.jimin.apps.held.size).toBe(0);
    expect(sky).not.toBe(here.sky);
  });

  it("sends the app's new page when Eris changes the app, and keeps what is in it", async () => {
    const { app, theirs } = await together();
    const { sky, jimin } = here;
    const { manifest, files } = sky.apps.call("app.source", { app }) as never;
    const [page] = files as { path: string; text: string }[];
    const text = page?.text.replace("</title>", " 2</title>");
    sky.apps.call("app.save", { manifest, files: [{ path: "index.html", text }] });
    await here.pass(600);
    const [copy] = jimin.apps.held.values();
    expect(copy?.files[0]).toMatchObject({ text });
    expect(copy?.manifest.name).toBe("장보기 목록 · 하늘");
    expect(texts(jimin.apps.shared())).toEqual(texts(theirs));
    sky.apps.page(app).add("귤");
    await here.pass(1000);
    expect(texts(jimin.apps.shared())).toContain("귤");
    // Its own update is not sent back.
    expect(kinds(jimin).filter((kind) => kind === "app.open")).toEqual([]);
  });

  it("gives an app made before the part that shows a friend's changes", async () => {
    const app = await made();
    const { sky, jimin } = here;
    const held = sky.apps.held.get(app);
    if (!held) throw new Error("not made");
    const old = held.files.map((file) => ({
      ...file,
      text: file.text.replaceAll("desk:together", "desk:nothing"),
    }));
    sky.apps.held.set(app, { ...held, files: old });
    sky.apps.make("다른 앱", [], {}, "local.other");
    await sent(app);
    await jimin.press(true);
    await here.pass(1000);
    expect(sky.apps.held.get(app)?.files[0]?.text).toContain("desk:together");
    expect([...jimin.apps.held.values()][0]?.files[0]?.text).toContain("desk:together");
    // The page friends have is this one: it does not go a second time.
    expect(kinds(sky).filter((kind) => kind === "app.open")).toHaveLength(1);
  });

  it("takes the friend's copy when they erase their friends", async () => {
    await together();
    const { jimin } = here;
    jimin.status = { state: "off", friends: [], waiting: [], asked: [] };
    await jimin.tell({ event: "friends.changed", data: {} });
    expect(jimin.apps.held.size).toBe(0);
    expect(jimin.kept.get("eris.friends.apps")).toEqual([]);
    expect(jimin.kept.get("eris.friends.app-0.taken")).toBeNull();
  });
});

describe("what a restart, an absence and a no leave", () => {
  it("goes on after a restart of either, with what both changed meanwhile", async () => {
    const { app } = await together();
    const { sky, jimin } = here;
    jimin.asleep = true;
    sky.apps.page(app).add("귤");
    await here.pass(2000);
    sky.restart();
    await here.pass(500);
    sky.apps.page(app).add("김");
    await here.pass(500);
    jimin.asleep = false;
    jimin.restart();
    await here.pass(3000);
    const [mine, theirs] = [sky.apps.page(app), jimin.apps.shared()];
    expect(texts(theirs)).toEqual([...texts({ items: LIST }), "귤", "김"]);
    expect(theirs.line).toBe("하늘 · 지민 함께 쓰는 중");
    expect(mine.line).toBe("하늘 · 지민 함께 쓰는 중");
    theirs.tick("김");
    await here.pass(1500);
    expect(mine.items.at(-1)).toEqual({ text: "김", done: true });
  });

  it("asks the friend again after their restart, and tells the owner of a late yes", async () => {
    const app = await made();
    await sent(app);
    const { sky, jimin } = here;
    jimin.restart();
    sky.restart();
    await here.pass(500);
    sky.apps.page(app).add("귤");
    expect(kinds(sky)).not.toContain("app.change");
    expect(jimin.island.at(-1)).toMatchObject({ ring: "asking" });
    await jimin.press(true);
    await here.pass(2000);
    expect(texts(jimin.apps.shared())).toEqual([...texts({ items: LIST }), "귤"]);
    expect(jimin.apps.shared().lit.by).toBe("하늘");
  });

  it("says that it goes over later while their computer is off", async () => {
    const app = await made();
    const { sky, jimin } = here;
    jimin.asleep = true;
    const answer = sky.run(SHARE, { app, friend: "지민" });
    await settle();
    await sky.press(true);
    await here.pass(5000);
    expect(await answer).toEqual({
      sent: true,
      say: "지민 님의 컴퓨터가 켜지면 전할게요. 언제든 “공유 멈춰”라고 하면 닫혀요.",
    });
    jimin.asleep = false;
    await here.pass(1000);
    expect(jimin.island.at(-1)).toMatchObject({ ring: "asking" });
    // Taken back before they said anything.
    await sky.run(UNSHARE);
    await here.pass(1000);
    expect(jimin.island.at(-1)).not.toHaveProperty("answers");
    expect(jimin.apps.held.size).toBe(0);
  });

  it("tells the owner of a no, and shares nothing", async () => {
    const app = await made();
    await sent(app);
    const { sky, jimin } = here;
    await jimin.press(false);
    await here.pass(500);
    expect(jimin.apps.held.size).toBe(0);
    expect(said(sky)).toBe("지민 님이 지금은 열지 않겠대요.");
    expect(sky.apps.page(app).line).toBe("");
    expect(sky.kept.get("eris.friends.apps")).toEqual([]);
  });

  it("tries again more seldom while messages do not arrive, and at once when they are heard", async () => {
    const { mine, theirs } = await together();
    const { sky } = here;
    here.lose = "offline";
    mine.add("귤");
    await here.pass(20_000);
    const tried = kinds(sky).filter((kind) => kind === "app.change").length;
    expect(tried).toBe(1);
    delete here.lose;
    theirs.add("김");
    await here.pass(3000);
    expect(texts(mine)).toEqual(texts(theirs));
    expect(texts(mine)).toContain("귤");
    expect(texts(mine)).toContain("김");
  });

  it("says once that the week's messages are used up", async () => {
    const { mine } = await together();
    here.lose = "limit";
    mine.add("귤");
    await here.pass(1000);
    mine.add("김");
    await here.pass(1000);
    const lines = here.sky.aloud.filter((line) => line.includes("이번 주"));
    expect(lines).toHaveLength(1);
  });
});

describe("what is not shared", () => {
  it("an app that reaches more than its data, a sketch, a stranger's or an unknown one", async () => {
    here = town();
    await settle();
    const { sky } = here;
    const reach = [{ permission: "net", hosts: ["example.com"] }] as never;
    const app = sky.apps.make("날씨", LIST, { permissions: reach });
    sky.kept.set("eris.apps", [app]);
    expect(await sky.run(SHARE, { app, friend: "지민" })).toMatchObject({ sent: false });
    expect(await sky.run(SHARE, { app, friend: "민수" })).toMatchObject({ noFriend: true });
    expect(await sky.run(SHARE, { app: "가계부", friend: "지민" })).toMatchObject({
      sent: false,
      apps: ["날씨 (local.list)"],
    });
    sky.kept.set("eris.apps", []);
    expect(await sky.run(SHARE, { app, friend: "지민" })).toMatchObject({ sent: false });
    await expect(sky.run(SHARE, { friend: "지민" })).rejects.toThrow("app");
    expect(sky.sent).toEqual([]);
  });

  it("more than one message holds, said before anything goes", async () => {
    const long = Array.from({ length: 900 }, (_, n) => ({ text: `${n} ${"가".repeat(30)}` }));
    const app = await made({ items: long });
    const answer = await sent(app);
    expect(answer).toMatchObject({ sent: false });
    expect(kinds(here.sky)).toEqual([]);
  });

  it("nobody reaches an app that is not used with them", async () => {
    const { app, mine } = await together();
    const { sky, jimin } = here;
    const share = (sky.kept.get("eris.friends.apps") as { id: string }[])[0]?.id as string;
    const stranger = { ...sky.status.friends[0], id: "did:wba:endue.id:agents:eve", name: "이브" };
    const change = { kind: "app.change", share, n: 9, on: 0, data: { items: [] } };
    await sky.tell({
      event: "friends.message",
      data: { task: "x", from: stranger, message: change },
    } as never);
    await sky.tell({
      event: "friends.message",
      data: { task: "y", from: stranger, message: { kind: "app.stop", share } },
    } as never);
    expect(texts(mine)).toEqual(texts({ items: LIST }));
    expect(mine.line).toBe("하늘 · 지민 함께 쓰는 중");
    expect(sky.apps.held.has(app)).toBe(true);
    expect(jimin.apps.held.size).toBe(1);
  });
});
