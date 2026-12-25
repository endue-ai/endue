// @vitest-environment jsdom
// Social Studio speaks the desk's language and follows a change of it while open, without losing
// what was typed, which post is open, or the review that waits for its button.
import { describe, expect, it } from "vitest";
import type { Language } from "../../../packages/bridge/src/index";
import { catalog, mount } from "./harness";

type Mounted = Awaited<ReturnType<typeof mount>>;
const click = (el: Element | null | undefined) => (el as HTMLElement | null)?.click();
const type = (el: Element | null | undefined, value: string) => {
  const field = el as HTMLInputElement | HTMLTextAreaElement;
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
/** A message of one language, with its plural form for `count`. */
const say = (language: Language, id: string, count = 1): string => {
  const text = catalog(language)[id];
  if (typeof text === "string") return text.replace("{count}", String(count));
  const form = new Intl.PluralRules(language).select(count) as keyof typeof text;
  return (text?.[form] ?? text?.other ?? "").replace("{count}", String(count));
};
const VIEWS = ["feed", "replies", "numbers", "drafts"];
const tabs = (m: Mounted) => m.$$('[role="tab"]').map((t) => t.firstChild?.textContent);
const tabsIn = (language: Language) => VIEWS.map((v) => say(language, `views.${v}`));

describe("Social Studio's language", () => {
  it("draws the page in each language and again when it changes, keeping search and selection", async () => {
    const m = await mount({ language: "ja" });
    expect(tabs(m)).toEqual(tabsIn("ja"));
    expect(m.$<HTMLInputElement>("#search")?.placeholder).toBe(say("ja", "search"));
    type(m.$("#search"), "studio");
    await m.settle();
    click(m.$$("#list .row")[0]);
    await m.settle();
    expect(m.$("#detail")?.hidden).toBe(false);
    for (const language of ["de", "fr", "zh", "ko"] as const) {
      m.host.language(language);
      await m.settle();
      expect(tabs(m)).toEqual(tabsIn(language));
      expect(m.$<HTMLInputElement>("#search")?.placeholder).toBe(say(language, "search"));
      expect(m.$("#title")?.textContent).toBe(say(language, "title"));
      expect(document.documentElement.lang).toBe(language);
      expect(m.$<HTMLInputElement>("#search")?.value).toBe("studio");
      expect(m.$("#detail")?.hidden).toBe(false);
    }
  });

  it("keeps a draft's typed text and the open review when the language changes", async () => {
    const picture = "~/Pictures/jacket.jpg";
    const m = await mount({
      language: "ko",
      files: new Map([[picture, "JPEG"]]),
      picked: [picture],
    });
    m.key("4");
    await m.settle();
    click(m.$(".compose-new"));
    await m.settle();
    expect(m.$(".compose-new")?.textContent).toBe(say("ko", "newDraft"));
    type(m.$(".compose-text"), "Autumn drop");
    click(m.$('.compose-account input[data-account="endue.social/conn_1"]'));
    await m.settle();
    click(m.$(".compose-add"));
    await m.settle();
    click(m.$(".compose-publish"));
    await m.settle();
    expect(m.$("#review h2")?.textContent).toBe(say("ko", "review.title", 1));
    m.host.language("de");
    await m.settle();
    expect(m.$(".compose-new")?.textContent).toBe(say("de", "newDraft"));
    expect(m.$<HTMLTextAreaElement>(".compose-text")?.value).toBe("Autumn drop");
    expect(m.$<HTMLTextAreaElement>(".compose-text")?.placeholder).toBe(say("de", "compose.text"));
    expect(m.$("#review h2")?.textContent).toBe(say("de", "review.title", 1));
    expect(m.$(".review-final")?.textContent).toBe(say("de", "review.final"));
    expect(m.$(".review-cancel")?.textContent).toBe(say("de", "cancel"));
  });
});
