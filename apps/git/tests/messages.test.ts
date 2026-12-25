// @vitest-environment jsdom
// The words: every id the code reads is in the English catalog and the catalog holds nothing
// else; the page shows the desk's language and follows a change of it without losing what the
// person typed or where the cursor is.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import manifest from "../app.json";
import { mountDom } from "./dom-harness";
import { catalogs, ROOT, repository, words, z } from "./harness";

const ui = join(import.meta.dirname, "../ui");
const sources = readdirSync(ui)
  .filter((name) => /\.(js|html)$/.test(name))
  .map((name) => readFileSync(join(ui, name), "utf8"))
  .join("\n");
const all = (pattern: RegExp) => [...sources.matchAll(pattern)].map((match) => match[1] ?? "");

/** The ids the code names whole, and the beginnings of those it builds. */
function read() {
  const { surfaces = [], contributes } = manifest as AppManifest;
  const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
  return {
    ids: [
      ...all(/\bt\(\s*((?:[^(),{}]|\([^)]*\))*)/g)
        .filter((first) => !first.startsWith("`"))
        .flatMap((first) => [...first.matchAll(/"([^"]+)"/g)].map((id) => id[1] ?? "")),
      ...all(/data-(?:t|label|example)="([^"]+)"/g),
      ...all(/new Said\(\s*"([^"]+)"/g).map((id) => `error.${id}`),
      ...all(/\{\},\s*"(\w+)"[,)]/g).map((id) => `error.${id}`),
      ...all(/label: "(\w+)"/g)
        .filter(Boolean)
        .map((id) => `key.${id}`),
      ...titles.filter((id) => id !== undefined),
    ],
    starts: [
      ...all(/\bt\(\s*`([a-zA-Z.]+)\$\{/g),
      ...all(/\bt\(\s*"([a-zA-Z.]+\.)" \+/g),
      ...all(/new Said\(\s*`([a-zA-Z.]+)\$\{/g).map((id) => `error.${id}`),
    ],
  };
}

describe("the catalogs", () => {
  it("hold every id the code reads, and nothing else", () => {
    const en = catalogs.en;
    const { ids, starts } = read();
    expect(ids.length).toBeGreaterThan(80);
    for (const id of ids) expect(en, id).toHaveProperty([id]);
    for (const start of starts)
      expect(
        Object.keys(en).some((id) => id.startsWith(start)),
        start,
      ).toBe(true);
    const spare = Object.keys(en).filter(
      (id) => !ids.includes(id) && !starts.some((start) => id.startsWith(start)),
    );
    expect(spare).toEqual([]);
  });

  it("word an error as the code words it in English", () => {
    const said = [...sources.matchAll(/new Said\(\s*"(\w+)",\s*"([^"$]+)"/g)];
    expect(said.length).toBeGreaterThan(20);
    for (const [, id = "", english = ""] of said)
      if (!/\{\w+\}/.test(catalogs.en[`error.${id}`] as string))
        expect(words(`error.${id}`), id).toBe(english);
  });
});

const dirty = repository({
  "status --porcelain=v2 --branch -z": {
    stdout: z(
      "# branch.oid 1111111111111111111111111111111111111111",
      "# branch.head main",
      "# branch.upstream origin/main",
      "# branch.ab +0 -0",
      "1 .M N... 100644 100644 100644 aaaaaaa aaaaaaa src/a.js",
      "1 M. N... 100644 100644 100644 aaaaaaa bbbbbbb src/b.js",
      "? notes.md",
    ),
  },
});

describe("the page in another language", () => {
  it("shows the desk's language and follows a change of it, keeping what was typed", async () => {
    const { host, settle } = await mountDom(dirty, 2, "de");
    await host.command("endue.git.status", { path: ROOT });
    const text = () => document.querySelector("#view")?.textContent ?? "";
    expect(text()).toContain(words("section.unstaged", {}, "de"));
    expect(document.querySelector("#hints")?.textContent).toContain(words("key.stage", {}, "de"));
    expect(document.documentElement.querySelector("title")?.textContent).toBe("Git");

    const pending = host.command("endue.git.commit");
    await settle();
    const message = document.querySelector<HTMLTextAreaElement>("#commit-message");
    expect(message?.getAttribute("placeholder")).toBe(words("commit.example", {}, "de"));
    if (message) message.value = "half a message";
    host.language("ko");
    await settle();
    expect(message?.value).toBe("half a message");
    expect(message?.getAttribute("placeholder")).toBe(words("commit.example", {}, "ko"));
    expect(document.querySelector("#commit-title")?.textContent).toBe(
      words("commit.title", {}, "ko"),
    );
    expect(document.querySelector("#commit-summary")?.textContent).toBe(
      words("commit.staged", { count: 1 }, "ko"),
    );
    expect(document.querySelector("#hints")?.textContent).toContain(words("key.commit", {}, "ko"));
    pending.catch(() => {});

    document
      .querySelector<HTMLTextAreaElement>("#commit-message")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(text()).toContain(words("section.unstaged", {}, "ko"));
    expect(document.querySelector("#view")?.getAttribute("aria-label")).toBe(
      words("tree.status", {}, "ko"),
    );
  });
});
