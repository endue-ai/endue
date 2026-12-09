// @vitest-environment jsdom
// The app's words: the catalogs hold every id the code reads and nothing else, and the page shows
// the desk's language and follows a change of it without losing what the person typed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createView } from "../ui/view.js";
import { catalogs, mount, say } from "./harness";

const folder = join(import.meta.dirname, "..");
const html = readFileSync(join(folder, "ui/index.html"), "utf8");
const en = catalogs.en as Record<string, unknown>;

/** Every file of the app's page, as one text. */
const sources = () =>
  readdirSync(join(folder, "ui"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(js|html)$/.test(entry.name))
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
    .join("\n");

const all = (pattern: RegExp, text: string) => [...text.matchAll(pattern)].map((m) => m[1] ?? "");

beforeEach(() => {
  document.body.innerHTML =
    /<body>([\s\S]*)<\/body>/.exec(html)?.[1]?.replace(/<script[\s\S]*?<\/script>/g, "") ?? "";
});

describe("the catalogs", () => {
  it("hold every id the code reads, the manifest's titles and nothing more", () => {
    const code = sources();
    const manifest = JSON.parse(readFileSync(join(folder, "app.json"), "utf8")) as {
      surfaces: Array<{ titleMessage?: string }>;
      contributes: { commands: Array<{ titleMessage?: string }> };
    };
    const ids = [
      ...all(/\b(?:t|failure)\(\s*"([^"]+)"/g, code),
      ...all(/"(none\.[a-z]+)"/g, code),
      ...all(/data-(?:t|label|hint|example)="([^"]+)"/g, code),
      ...[...manifest.surfaces, ...manifest.contributes.commands].map((c) => c.titleMessage ?? ""),
    ];
    const starts = all(/\b(?:t|failure)\(\s*`([a-zA-Z.]+)\$\{/g, code);
    expect(ids.length).toBeGreaterThan(60);
    for (const id of ids) expect(en, id).toHaveProperty([id]);
    for (const start of starts)
      expect(Object.keys(en).some((id) => id.startsWith(start))).toBe(true);
    const spare = Object.keys(en).filter(
      (id) => !ids.includes(id) && !starts.some((start) => id.startsWith(start)),
    );
    expect(spare).toEqual([]);
  });
});

describe("the page in another language", () => {
  it("shows the desk's language and follows a change of it, keeping what was typed", async () => {
    const m = await mount({ language: "de" });
    const view = createView(document, {
      select: vi.fn(),
      open: vi.fn(),
      key: vi.fn(),
      command: vi.fn(),
      sort: vi.fn(),
      drop: vi.fn(),
      connect: vi.fn(),
    });
    view.render(m.view.last());
    const de = catalogs.de as Record<string, string>;
    expect(document.title).toBe(de.title);
    expect(document.querySelector("#today")?.textContent).toBe(de["bar.today"]);
    expect(document.querySelector("#search")?.getAttribute("placeholder")).toBe(
      de["bar.searchPlaceholder"],
    );
    expect(document.querySelector('[data-view="timeline"]')?.textContent).toBe(de["view.timeline"]);
    expect(document.querySelector(".column-head h2")?.textContent).not.toBe("");

    const search = document.querySelector<HTMLInputElement>("#search");
    if (!search) throw new Error("no search");
    search.focus();
    search.value = "Zahlung";
    m.host.language("ko");
    await m.settle();
    view.render(m.view.last());
    const ko = catalogs.ko as Record<string, string>;
    expect(document.title).toBe(ko.title);
    expect(document.querySelector("#today")?.textContent).toBe(ko["bar.today"]);
    expect(document.querySelector('[data-view="kanban"]')?.textContent).toBe(ko["view.kanban"]);
    expect(search.value).toBe("Zahlung");
    expect(m.view.last().groups.find((g) => g.name === "priority")?.title).toBe(
      ko["field.priority"],
    );
  });

  it("words what it says, in dates and counts too, in the language", async () => {
    const m = await mount({ language: "fr" });
    m.app.setView("calendar");
    expect(m.view.last().period).toBe("octobre 2026");
    m.app.setView("table");
    const fr = catalogs.fr as Record<string, unknown>;
    expect(fr["table.count"]).toHaveProperty("many");
    expect(say("table.count", { count: 2 })).toBe("2 tasks");
  });
});
