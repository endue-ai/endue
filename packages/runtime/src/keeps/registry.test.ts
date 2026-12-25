// Every store Eris keeps about the person has an entry, and nothing new slips past it (ADR 0667,
// #1320).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { de, en, fr, ja, ko, zh } from "./catalogs";
import { DESK_OWN, KEEPS, keptKeys, NOT_PERSONAL } from "./registry";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const GENERATED = fileURLToPath(new URL("../../../bridge/src/generated.ts", import.meta.url));

/** The runtime's sources, without tests and without this module (which erases any key). */
function sources(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "keeps" ? [] : sources(path);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")
      ? [path]
      : [];
  });
}

const CONST = /(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*"([^"]+)"/g;
const SET = /storage\s*\.set\(\s*([A-Za-z_]\w*|"[^"]+")/g;

/** Every key the runtime writes to the shell storage, and the writes it could not name. */
function writtenKeys(): { keys: Set<string>; unnamed: string[] } {
  const texts = new Map(sources().map((path) => [path, readFileSync(path, "utf8")]));
  const global = new Map<string, Set<string>>();
  for (const text of texts.values())
    for (const [, name, value] of text.matchAll(CONST))
      global.set(name ?? "", new Set([...(global.get(name ?? "") ?? []), value ?? ""]));
  const keys = new Set<string>();
  const unnamed: string[] = [];
  for (const [path, text] of texts) {
    const local = new Map([...text.matchAll(CONST)].map(([, n, v]) => [n, v]));
    for (const [, arg] of text.matchAll(SET)) {
      if (!arg) continue;
      if (arg.startsWith('"')) {
        keys.add(arg.slice(1, -1));
        continue;
      }
      const found = local.get(arg) ?? [...(global.get(arg) ?? [])];
      const values = typeof found === "string" ? [found] : found;
      if (values.length === 1 && values[0]) keys.add(values[0]);
      else unnamed.push(`${relative(SRC, path)}: ${arg}`);
    }
  }
  return { keys, unnamed };
}

const CATALOGS: Record<(typeof LANGUAGES)[number], Record<string, unknown>> = {
  de,
  en,
  fr,
  ja,
  ko,
  zh,
};

const ERASING = /\.(forget|delete|clear|remove|unpair|erase|purge)$/;

function bridgeMethods(): string[] {
  const text = readFileSync(GENERATED, "utf8");
  return [
    ...new Set([...text.matchAll(/^ {2}method: "([A-Za-z0-9.-]+)";/gm)].map(([, m]) => m ?? "")),
  ];
}

describe("the registry of what Eris keeps", () => {
  it("every shell storage key the runtime writes has an entry or a reason", () => {
    const { keys, unnamed } = writtenKeys();
    expect(unnamed).toEqual([]);
    expect(keys.size).toBeGreaterThan(5);
    const known = new Set([...keptKeys(), ...Object.keys(DESK_OWN)]);
    expect([...keys].filter((key) => !known.has(key))).toEqual([]);
    // And no entry names a key nothing writes any more.
    expect(keptKeys().filter((key) => !keys.has(key))).toEqual([]);
  });

  it("every bridge method that forgets, deletes, clears, removes or unpairs has an entry or a reason", () => {
    const methods = bridgeMethods();
    expect(methods.length).toBeGreaterThan(100);
    const erasers = new Set(KEEPS.flatMap((keep) => keep.erasers ?? []));
    const loose = methods.filter((m) => ERASING.test(m) && !erasers.has(m) && !(m in NOT_PERSONAL));
    expect(loose).toEqual([]);
    for (const eraser of erasers) expect(methods).toContain(eraser);
    for (const reason of Object.keys(NOT_PERSONAL)) expect(methods).toContain(reason);
  });

  it("every store has its words in the desk's six languages and a way to erase it", () => {
    const counted = new Set([
      "memory",
      "lessons",
      "conversations",
      "delegations",
      "wake",
      "voice",
      "phones",
      "messenger",
      "friends",
      "timing",
      "setting",
      "seen",
    ]);
    for (const keep of KEEPS) {
      for (const lang of LANGUAGES) {
        const words: Record<string, unknown> = CATALOGS[lang];
        expect(words[`keeps.store.${keep.id}`], `${keep.id} ${lang}`).toBeTruthy();
        expect(words[`keeps.store.${keep.id}Hint`], `${keep.id} ${lang}`).toBeTruthy();
        if (counted.has(keep.where.kind))
          expect(words[`keeps.count.${keep.id}`], `${keep.id} ${lang}`).toBeTruthy();
      }
      // A shell store is erased through its keys; every other kind has its own forget.
      if (keep.where.kind === "shell") expect(keep.keys?.length, keep.id).toBeGreaterThan(0);
    }
    expect(new Set(KEEPS.map((keep) => keep.id)).size).toBe(KEEPS.length);
  });
});
