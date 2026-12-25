/** What the person's earlier files say about a promise (ADR 0951): found by its words, read where allowed. */
import { describe, expect, it } from "vitest";
import { relatedTo, wordsFor } from "./related";

const sarah = { name: "Sarah Kim", email: "sarah@northwind.example" };

describe("the words files are looked for by", () => {
  it("name the thing and the company, without its amounts", () => {
    const words = wordsFor({ kind: "sheet", what: "40석 견적서" }, [sarah], "Northwind 주간 통화");
    expect(words).toContain("northwind 견적서");
    expect(words).toContain("견적서");
    expect(words.join(" ")).not.toContain("40");
  });

  it("take a person's name where the address says no company, and are never empty text", () => {
    const words = wordsFor(
      { kind: "document", what: "요약" },
      [{ name: "김지우", email: "ji@gmail.com" }],
      undefined,
    );
    expect(words).toEqual(["김지우 요약", "요약"]);
    expect(wordsFor({ kind: "sheet", what: "40석" }, [], undefined)).toEqual([]);
  });
});

describe("the earlier files", () => {
  const core = (texts: Record<string, string>, asked: unknown[][] = []) => ({
    call: (async (method: string, params: { path?: string; query?: string; scope?: unknown }) => {
      asked.push([method, params.path ?? params.query, params.scope]);
      if (method === "search.system")
        return { hits: Object.keys(texts).map((path) => ({ id: path, args: { path } })) };
      if (method === "search.query")
        return { hits: [{ id: "note:3" }, { id: "~/Documents/a.csv" }] };
      const text = texts[params.path ?? ""];
      if (text === undefined || text === "refused") throw new Error("forbidden");
      return { content: text };
    }) as never,
  });
  const commands = {
    has: () => true,
    run: async (_: string, args: unknown) => ({ text: `doc ${(args as { path: string }).path}` }),
  };

  it("are read once each, only kinds it can read, and one it may not read is passed over", async () => {
    const asked: unknown[][] = [];
    const texts = {
      "~/Documents/a.csv": "항목,금액",
      "~/Documents/b.xlsx": "",
      "/Volumes/x/photo.png": "no",
      "~/Documents/secret.md": "refused",
    };
    const found = await relatedTo({ core: core(texts, asked), commands }, [
      "northwind 견적서",
      "견적서",
    ]);
    expect(found).toEqual([
      { name: "a.csv", text: "항목,금액" },
      { name: "b.xlsx", text: "doc ~/Documents/b.xlsx" },
    ]);
    const read = asked.filter(([method]) => method === "fs.read");
    // Each read asks for that one file and no more.
    expect(read[0]).toEqual([
      "fs.read",
      "~/Documents/a.csv",
      { permission: "fs:read", paths: ["~/Documents/a.csv"] },
    ]);
  });

  it("are at most four, each cut to what a prompt has room for", async () => {
    const texts = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`~/Documents/${i}.txt`, "가".repeat(50_000)]),
    );
    const found = await relatedTo({ core: core(texts), commands }, ["견적서"]);
    expect(found).toHaveLength(4);
    for (const { text } of found) expect(text).toHaveLength(6000);
  });

  it("are none when nothing can be searched", async () => {
    const broken = { call: (async () => Promise.reject(new Error("no index"))) as never };
    expect(await relatedTo({ core: broken, commands }, ["견적서"])).toEqual([]);
    expect(await relatedTo({ core: broken, commands }, [])).toEqual([]);
  });
});
