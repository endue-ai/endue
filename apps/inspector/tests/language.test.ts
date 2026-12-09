// @vitest-environment jsdom
// The inspector speaks the desk's language and follows a change of it while open: the tabs, the
// tables and their summaries are worded again, and what was typed in the filter stays.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { mount } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";

describe("the inspector's language", () => {
  it("words the tabs and the table in the desk's language, and again when it changes", async () => {
    const m = await mount(undefined, { language: "ko" });
    const ko = sayIn("ko");
    expect(m.view.lists.at(-1)?.sections.map((s) => s.label)[0]).toBe(ko("section.tree"));
    expect(m.view.tables.at(-1)?.summary).toBe(ko("summary.invocations", { count: 4 }));
    expect(m.view.tables.at(-1)?.groups[0]?.columns[0]).toBe(ko("col.time"));
    expect(m.view.tables.at(-1)?.groups[0]?.rows[0]?.[5]).toBe(ko("state.waiting"));

    m.app.filter("palette");
    expect(m.view.tables.at(-1)?.summary).toBe(
      ko("match.invocations", { shown: 3, total: 4, query: "palette" }),
    );
    m.host.language("de");
    await m.settle();
    const de = sayIn("de");
    expect(m.view.lists.at(-1)?.sections.map((s) => s.label)[2]).toBe(de("section.commands"));
    expect(m.view.tables.at(-1)?.summary).toBe(
      de("match.invocations", { shown: 3, total: 4, query: "palette" }),
    );
    expect(m.view.tables.at(-1)?.groups[0]?.rows[0]?.[5]).toBe(de("state.waiting"));
  });

  it("says a refused read in the person's language", async () => {
    const m = await mount(undefined, {
      language: "fr",
      state: { section: "calls" },
      refuse: { "app.stats": "permission_denied" },
    });
    const fr = sayIn("fr");
    expect(m.view.statuses.at(-1)).toBe(
      fr("error.read", { part: fr("part.calls"), code: "permission_denied" }),
    );
  });

  it("draws the page again in the new language and keeps the filter and the focus", async () => {
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
    let m: Awaited<ReturnType<typeof mount>> | undefined;
    const view = createView(
      document,
      {
        show: (id) => void m?.app.show(id),
        filter: (query) => m?.app.filter(query),
        exportJson: () => {},
      },
      (id, params) => (m ? m.messages.t(id, params) : sayIn("ja")(id, params)),
    );
    m = await mount(undefined, { language: "ja", view });
    label(document, m.messages.t);
    m.messages.onChange(() => label(document, m?.messages.t ?? sayIn("ja")));
    const filter = document.getElementById("filter") as HTMLInputElement;
    filter.value = "git";
    filter.dispatchEvent(new Event("input"));
    const tab = document.getElementById("tab-grants") as HTMLElement;
    tab.focus();
    expect(tab.textContent).toBe(sayIn("ja")("section.grants"));
    expect(document.getElementById("export")?.textContent).toBe(sayIn("ja")("export"));

    m.host.language("zh");
    await m.settle();
    const zh = sayIn("zh");
    expect(document.getElementById("tab-grants")).toBe(tab);
    expect(document.activeElement).toBe(tab);
    expect(tab.textContent).toBe(zh("section.grants"));
    expect(document.getElementById("export")?.textContent).toBe(zh("export"));
    expect(document.querySelector("#sections")?.getAttribute("aria-label")).toBe(
      zh("sections.label"),
    );
    expect(filter.value).toBe("git");
    expect(filter.getAttribute("placeholder")).toBe(zh("filter.example"));
    expect(document.getElementById("summary")?.textContent).toBe(
      zh("match.invocations", { shown: 1, total: 4, query: "git" }),
    );
  });
});
