// @vitest-environment jsdom
// A part's words follow the desk's language (#1680): set at once, again on each change, and no more
// once the part is gone.
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "./state";
import { inLanguage, labelled } from "./words";

describe("the shell's words in the desk's language", () => {
  it("sets them at once and again on each change of the language, and stops when asked", () => {
    const store = new Store(emptyState("ko"));
    const apply = vi.fn();
    const off = inLanguage({ store }, apply);
    expect(apply.mock.calls).toEqual([["ko"]]);
    store.set({ lang: "en" });
    // Another change of the state is not one of the language.
    store.set({ listening: true });
    expect(apply.mock.calls).toEqual([["ko"], ["en"]]);
    off();
    store.set({ lang: "ja" });
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it("labels an element, and its hover title when asked, in the language of the moment", () => {
    const store = new Store(emptyState("ko"));
    const send = document.createElement("button");
    const words = { ko: "보내기", en: "Send" } as Record<string, string>;
    const off = labelled({ store }, send, () => words[store.get().lang] ?? "", { title: true });
    expect([send.getAttribute("aria-label"), send.title]).toEqual(["보내기", "보내기"]);
    store.set({ lang: "en" });
    expect([send.getAttribute("aria-label"), send.title]).toEqual(["Send", "Send"]);
    off();
    const bar = document.createElement("nav");
    labelled({ store }, bar, () => words[store.get().lang] ?? "");
    expect(bar.getAttribute("aria-label")).toBe("Send");
    expect(bar.hasAttribute("title")).toBe(false);
  });
});
