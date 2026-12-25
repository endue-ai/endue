// @vitest-environment jsdom
// The Browser speaks the desk's language and follows a change of it while open: the toolbar's
// words, the Stop/Load again button, the note under it; the address typed stays.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createBrowser } from "../ui/browser.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { fakeDesk, settle } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The note's sentences: what happened is its title, which has no full stop, then what to do. */
const note = () =>
  [".desk-error-title", ".desk-error-fix"]
    .map((part) => byId("note").querySelector(part)?.textContent)
    .join(". ");

describe("the Browser's language", () => {
  it("draws the toolbar in the desk's language and again when it changes, keeping the address", async () => {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
    let say = sayIn("ko");
    const t = (id: string, params?: Record<string, string | number>) => say(id, params);
    const view = createView(
      document,
      {
        go: () => {},
        back: () => {},
        forward: () => {},
        reload: () => {},
        stop: () => {},
        resized: () => {},
      },
      t,
    );
    label(document, t);
    const desk = fakeDesk({
      fail: { "web.open": "unsupported" },
      settings: { home: "https://a.example/" },
    });
    const app = createBrowser({ ...desk, t }, view);
    await app.start();
    await settle();
    expect(byId("back").getAttribute("title")).toBe(sayIn("ko")("back"));
    expect(byId("address").getAttribute("placeholder")).toBe(sayIn("ko")("address.example"));
    expect(note()).toBe(sayIn("ko")("note.unsupported"));
    expect(document.title).toBe(sayIn("ko")("title"));
    byId<HTMLInputElement>("address").focus();
    byId<HTMLInputElement>("address").value = "typed words";
    view.shows({ url: "https://a.example/", loading: true, canGoBack: false, canGoForward: false });
    expect(byId("reload").getAttribute("aria-label")).toBe(sayIn("ko")("stop"));

    say = sayIn("de");
    label(document, t);
    view.speak();
    app.speak();
    expect(byId("back").getAttribute("aria-label")).toBe(sayIn("de")("back"));
    expect(byId("address").getAttribute("placeholder")).toBe(sayIn("de")("address.example"));
    expect(byId("reload").getAttribute("aria-label")).toBe(sayIn("de")("stop"));
    expect(note()).toBe(sayIn("de")("note.unsupported"));
    expect(byId<HTMLInputElement>("address").value).toBe("typed words");
  });
});
