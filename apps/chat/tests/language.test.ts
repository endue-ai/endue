// @vitest-environment jsdom
// The page speaks the desk's language and follows a change of it, keeping what the person typed and
// the message they selected.
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "./english";
import { drawn, loadPage } from "./page";

const $ = <T extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const [ko, de] = [catalog("ko"), catalog("de")];

beforeEach(() => loadPage(document));

describe("languages", () => {
  it("shows the desk's language, then another when it changes, without losing the draft or the selection", async () => {
    const { app, host, settle } = await drawn({ language: "ko" });
    expect($("#title").textContent).toBe(ko.title);
    expect(all("#layouts button").map((b) => b.textContent)).toEqual([
      ko["layout.conversation"],
      ko["layout.inbox"],
      ko["layout.timeline"],
      ko["layout.columns"],
    ]);
    expect($("#search").getAttribute("placeholder")).toBe(ko["bar.search"]);
    expect(all("#groups .group-title").at(-1)?.textContent).toBe(ko["nav.direct"]);

    await app.openConversation("acme.slack/work@C1");
    await settle();
    const box = $<HTMLTextAreaElement>("#main .composer textarea");
    box.value = "안녕";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
    await settle();
    const selected = $("#main article.msg.selected").dataset.key;
    expect($("#main .new-line").textContent).toBe(ko["row.new"]);

    host.language("de");
    await settle();
    expect(document.documentElement.lang).toBe("de");
    expect($("#title").textContent).toBe(de.title);
    expect($("#layouts button").textContent).toBe(de["layout.conversation"]);
    expect($("#read-all").textContent).toBe(de["bar.readAll"]);
    expect(all("#groups .group-title").at(-1)?.textContent).toBe(de["nav.direct"]);
    expect($("#main .new-line").textContent).toBe(de["row.new"]);
    expect($("#main .composer .send").textContent).toBe(de["composer.send"]);
    expect($("#main .composer .hint").textContent).toBe(de["composer.hintEnter"]);
    expect($<HTMLTextAreaElement>("#main .composer textarea").value).toBe("안녕");
    expect($("#main article.msg.selected").dataset.key).toBe(selected);
  });
});
