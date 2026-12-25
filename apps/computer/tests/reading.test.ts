// Words alone (ADR 0898): the lines the computer recognises on the screen, each with its place, and
// the text of a page of any browser, with its title and address.
import { describe, expect, it } from "vitest";
import { desk, LEFT, two } from "./displays";
import { APPS, mount, part, StubError } from "./harness";

describe("read", () => {
  it("reads each line with its place, on the whole display or a part of the picture", async () => {
    const { run, call } = await desk({});
    await run("look");
    const all = await run("read");
    expect(call("computer.screen.text")).not.toHaveProperty("target");
    expect(all).toMatchObject({
      lines: [{ text: "Total 12,400", at: { x: 500, y: 500 } }],
      truncated: false,
    });
    expect(all).not.toHaveProperty("screen");
    await run("read", part(720, 450, 144, 90));
    expect(call("computer.screen.text")).toMatchObject({
      target: { region: { x: 720, y: 450, width: 144, height: 90 } },
    });
  });

  it("gives words off the newest picture a picture of their own", async () => {
    const line = { text: "왼쪽 화면", frame: { x: -960, y: 540, width: 0, height: 0 } };
    const { run, call } = await desk({
      ...two,
      "computer.screen.text": () => ({ lines: [line], bounds: LEFT, truncated: true }),
    });
    await run("look", { display: 1 });
    const words = await run("read", { display: 2 });
    expect(call("computer.screen.text")).toMatchObject({ target: { display: 2 } });
    expect(words).toMatchObject({
      lines: [{ text: "왼쪽 화면", at: { x: 500, y: 500 } }],
      truncated: true,
      screen: { picture: 2 },
    });
    await run("click", { x: 500, y: 500 });
    expect(call("computer.input.click")).toMatchObject({ x: -960, y: 540 });
  });

  it("says where nothing can be read by the computer itself", async () => {
    const { run } = await desk({
      "computer.screen.text": () => {
        throw new StubError("unsupported", "no text recognition on this system");
      },
    });
    await expect(run("read")).rejects.toThrow(/no text recognition/);
  });
});

const QUOTE = {
  pid: 530,
  app: APPS[1],
  title: "견적서",
  url: "https://docs.example/quote",
  text: "품목 | 금액\n데스크 | 1,200,000",
  cut: false,
};

describe("page", () => {
  it("tells a page's title, address and words, of the app in front or the one she names", async () => {
    const { run, call } = await desk({ "computer.page": () => QUOTE });
    const page = await run("page");
    expect(call("computer.page")).not.toHaveProperty("root");
    expect(page).toEqual({
      app: { name: "TextEdit", bundleId: "com.apple.TextEdit", pid: 530 },
      title: "견적서",
      url: "https://docs.example/quote",
      text: "품목 | 금액\n데스크 | 1,200,000",
      cut: false,
    });
    await run("page", { app: "textedit" });
    expect(call("computer.page")).toMatchObject({ root: { pid: 530, path: [] } });
    await expect(run("page", { app: "Chrome" })).rejects.toThrow(/Chrome is not running/);
  });

  it("is read as her request's own", async () => {
    const { invokeAs, computer } = await mount();
    const page = await invokeAs("agent:eris", "endue.computer.page", {});
    expect(computer("computer.page")[0]?.params).toEqual({
      invocationId: page,
      scope: { permission: "computer:see" },
    });
  });

  it("leaves out what the page does not tell, and says so when it has no words", async () => {
    const { run } = await desk({ "computer.page": () => ({ pid: 9, text: "", cut: false }) });
    expect(await run("page")).toEqual({
      text: "",
      cut: false,
      note: expect.stringContaining("endue.computer.read"),
    });
  });

  it("says what to do where no page is shown, and passes on why it may not be read", async () => {
    const refuse = (code: "not_found" | "permission_denied", why: string) => ({
      "computer.page": () => {
        throw new StubError(code, why);
      },
    });
    const none = await desk(refuse("not_found", "no page is open in its window"));
    await expect(none.run("page")).rejects.toThrow(/The app in front shows no page.*look.*read/);
    await expect(none.run("page", { app: "Safari" })).rejects.toThrow(/: Safari shows no page/);
    const kept = await desk(refuse("permission_denied", "the person keeps Safari out"));
    await expect(kept.run("page")).rejects.toThrow(/keeps Safari out/);
  });
});
