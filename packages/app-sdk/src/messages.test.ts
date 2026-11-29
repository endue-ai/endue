import { describe, expect, it } from "vitest";
import type { AppContext } from "./sdk";
import { defineUiApp } from "./sdk";
import { createTestHost } from "./testing";

const catalogs = {
  en: {
    hello: "Hello",
    named: "Hello, {name}",
    files: { one: "{count} file", other: "{count} files" },
  },
  ko: { hello: "안녕하세요", named: "{name}님, 안녕하세요" },
};

describe("ctx.messages", () => {
  it("an app reads its own catalog in the desk's language", async () => {
    const host = createTestHost({
      appId: "example.greeter",
      language: "ko",
      messages: { folder: "messages", catalogs },
    });
    let seen: string | undefined;
    const ctx: AppContext = await defineUiApp(
      {
        mount: (c) => {
          seen = c.messages.t("hello");
        },
      },
      host.transport,
    );
    expect(seen).toBe("안녕하세요");
    expect(ctx.messages.language()).toBe("ko");
    expect(ctx.messages.t("named", { name: "Eris" })).toBe("Eris님, 안녕하세요");
    // An id Korean lacks reads in English.
    expect(ctx.messages.t("files", { count: 2 })).toBe("2 files");

    const heard: string[] = [];
    ctx.messages.onChange((language) => heard.push(language));
    host.language("en");
    await host.settle();
    await ctx.messages.ready;
    expect(heard).toEqual(["en"]);
    expect(ctx.messages.language()).toBe("en");
    expect(ctx.messages.t("hello")).toBe("Hello");
    expect(ctx.messages.t("files", { count: 1 })).toBe("1 file");
  });

  it("an app without catalogs reads ids, in English by default", async () => {
    const host = createTestHost({ appId: "example.plain" });
    const ctx = await defineUiApp({ mount: () => undefined }, host.transport);
    expect(ctx.messages.language()).toBe("en");
    expect(ctx.messages.t("hello")).toBe("hello");
  });
});
