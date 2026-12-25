// What endue.computer.open opens beside apps: a document (ADR 0477) or a web page (ADR 0986), in the app
// named, running or closed, or in the default one.

import { describe, expect, it } from "vitest";
import { mount, partly } from "./harness";

const PAGE = "https://www.korail.com/ticket";

describe("open", () => {
  it("takes a file with a named app, or alone for its default app", async () => {
    const { invokeAs, computer } = await mount();
    const invocationId = await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/budget.xlsx",
    });
    expect(computer("computer.files.open")[0]?.params).toEqual({
      file: "/Users/person/Documents/budget.xlsx",
      invocationId,
      scope: { permission: "computer:control" },
    });
    await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/report.md",
      app: "TextEdit",
    });
    expect(computer("computer.files.open")[1]?.params).toMatchObject({
      file: "/Users/person/Documents/report.md",
      app: "com.apple.TextEdit",
    });
    await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/report.md",
      app: "com.microsoft.Word",
    });
    expect(computer("computer.files.open")[2]?.params).toMatchObject({ app: "com.microsoft.Word" });
    expect(computer("computer.apps.launch")).toEqual([]);
  });

  it("takes a web page with a browser by its name, running or closed, or alone", async () => {
    const chrome = { name: "Google Chrome", bundleId: "com.google.Chrome" };
    const { invokeAs, computer } = await mount({
      handlers: partly({
        "computer.apps.installed": ({ name }: { name: string }) => ({
          apps: name === chrome.name ? [chrome] : [],
        }),
      }),
    });
    const open = (args: object) =>
      invokeAs("agent:eris", "endue.computer.open", { url: PAGE, ...args });
    const invocationId = await open({});
    for (const app of ["safari", chrome.name, "org.mozilla.firefox"]) await open({ app });
    const opened = computer("computer.pages.open").map(({ params }) => params);
    expect(opened[0]).toEqual({
      url: PAGE,
      invocationId,
      scope: { permission: "computer:control" },
    });
    const browsers = ["com.apple.Safari", chrome.bundleId, "org.mozilla.firefox"];
    expect(opened.slice(1).map(({ app }) => app)).toEqual(browsers);
    // A document finds a closed app by its name as well.
    const file = "/Users/person/Documents/page.html";
    await invokeAs("agent:eris", "endue.computer.open", { file, app: chrome.name });
    expect(computer("computer.files.open")[0]?.params).toMatchObject({
      file,
      app: chrome.bundleId,
    });
    expect(computer("computer.apps.launch")).toEqual([]);
  });

  it("writes an address as it is sent: with a scheme, and no letter one cannot hold", async () => {
    const { host, computer } = await mount();
    const sent = {
      "korail.com": "https://korail.com/",
      "  www.naver.com/a?q=1#top ": "https://www.naver.com/a?q=1#top",
      "localhost:4173/board": "http://localhost:4173/board",
      "127.0.0.1": "http://127.0.0.1/",
      "[::1]:8080": "http://[::1]:8080/",
      "localhosting.example": "https://localhosting.example/",
      "HTTP://Example.com": "http://example.com/",
      "https://search.example/?q=내일 날씨":
        "https://search.example/?q=%EB%82%B4%EC%9D%BC%20%EB%82%A0%EC%94%A8",
      "https://한글.한국/길": "https://xn--bj0bj06e.xn--3e0b707e/%EA%B8%B8",
    };
    for (const url of Object.keys(sent)) await host.invoke("endue.computer.open", { url });
    const urls = computer("computer.pages.open").map(({ params }) => params.url);
    expect(urls).toEqual(Object.values(sent));
  });

  it("sends nothing that is no address, and opens one thing at a time", async () => {
    const { host, computer } = await mount();
    for (const [args, why] of [
      [{ url: "https://" }, /no web address/],
      [{ url: "javascript:alert(1)" }, /no web address/],
      [{ url: "날씨 알려 줘" }, /날씨 알려 줘 is no web address/],
      [{ url: PAGE, file: "/tmp/ticket.pdf" }, /one at a time/],
      [{ url: PAGE, app: "Ghost" }, /No app called Ghost/],
    ] as const)
      await expect(host.invoke("endue.computer.open", args)).rejects.toThrow(why);
    expect(computer("computer.pages.open")).toEqual([]);
    expect(computer("computer.files.open")).toEqual([]);
  });
});
