import { describe, expect, it } from "vitest";
import type { Permission, PermPromptData } from "../../../packages/bridge/src/index";
import { createSheet, JOIN_MS, MOST, shares, together } from "../ui/together.js";
import { say } from "./say";

// Requests that come together are asked on one sheet (ADR 0998). These are its rules without a
// page: which requests may share a sheet, which stand on it, and when its rows are fixed.

const ask = (
  promptId: string,
  permission: Permission = { permission: "data:read", kinds: ["event"] },
  extra: Partial<PermPromptData> = {},
): PermPromptData => ({ promptId, caller: "desk", permission, duration: "always", ...extra });

const ids = (prompts: PermPromptData[]) => prompts.map((p) => p.promptId);
const mail: Permission = { permission: "data:read", kinds: ["message"] };
const net: Permission = { permission: "net:fetch", hosts: ["api.met.no"] };

describe("which requests may share a sheet", () => {
  it("a plain request does; one that needs weighing of its own never does", () => {
    expect(shares(ask("p"), say)).toBe(true);
    expect(shares(ask("p", net), say)).toBe(true);
    // Broad: the home folder, a shell, every command.
    expect(shares(ask("p", { permission: "fs:read", paths: ["~/**"] }), say)).toBe(false);
    expect(shares(ask("p", { permission: "proc:spawn", commands: ["bash"] }), say)).toBe(false);
    expect(shares(ask("p", { permission: "cmd:invoke", ids: ["*"] }), say)).toBe(false);
    // Offers its parent folder: that card has a second Allow.
    const folder: Permission = { permission: "fs:read", paths: ["~/Pictures/2026/**"] };
    const parent: Permission = { permission: "fs:read", paths: ["~/Pictures/**"] };
    expect(shares(ask("p", folder, { parent }), say)).toBe(false);
    // An agent's: its writes say what they do.
    expect(shares(ask("p", mail, { caller: "agent:tin" }), say)).toBe(false);
    // The two a database connection reviews as one.
    const reviewed = "[database-connect:0123456789ab]\nTo open Shop";
    expect(shares(ask("p", net, { reason: reviewed }), say)).toBe(false);
    // An app's review lists all it declares on a card of its own.
    const review = { permissions: [], hosts: [] } as never;
    expect(shares(ask("p", mail, { review }), say)).toBe(false);
  });

  it("the same caller's stand together, in the order they came", () => {
    const a = ask("a");
    const b = ask("b", mail);
    const c = ask("c", net);
    const other = ask("x", mail, { caller: "example.notes" });
    expect(ids(together(a, [a, other, b, c], say))).toEqual(["a", "b", "c"]);
    // Asked from the middle of the queue, the front one still leads.
    expect(ids(together(b, [a, b, c], say))).toEqual(["b", "a", "c"]);
    expect(together(other, [a, other, b], say)).toEqual([]);
  });

  it("one request alone is no sheet, and neither is one beside requests that cannot share", () => {
    const a = ask("a");
    const broad = ask("b", { permission: "fs:read", paths: ["~/**"] });
    expect(together(a, [a], say)).toEqual([]);
    expect(together(a, [], say)).toEqual([]);
    expect(together(a, [a, broad], say)).toEqual([]);
    // A broad one in front is its own card, whatever waits beside it.
    expect(together(broad, [broad, a, ask("c", mail)], say)).toEqual([]);
  });

  it("holds six rows at most; the seventh waits for the next sheet", () => {
    const many = Array.from({ length: 9 }, (_, i) => ask(`p${i}`, net));
    const first = many[0] as PermPromptData;
    expect(together(first, many, say)).toHaveLength(MOST);
    expect(ids(together(first, many, say))).toEqual(["p0", "p1", "p2", "p3", "p4", "p5"]);
    expect(together(first, many.slice(0, MOST), say)).toHaveLength(MOST);
    expect(together(first, many.slice(0, MOST - 1), say)).toHaveLength(MOST - 1);
  });

  it("the same request delivered twice is one row", () => {
    const a = ask("a");
    expect(ids(together(a, [a, a, ask("b", mail)], say))).toEqual(["a", "b"]);
  });
});

describe("the sheet on screen", () => {
  function sheetAt() {
    let clock = 1000;
    const sheet = createSheet(() => clock);
    return { sheet, later: (ms: number) => (clock += ms) };
  }

  it("takes what waits with the front card, and what comes within a moment of it", () => {
    const { sheet, later } = sheetAt();
    const a = ask("a");
    const b = ask("b", mail);
    const c = ask("c", net);
    expect(sheet.rows(a, [a], say)).toEqual([]);
    later(JOIN_MS - 1);
    expect(ids(sheet.rows(a, [a, b], say))).toEqual(["a", "b"]);
    // Still within the moment the card first showed: the third joins too.
    expect(ids(sheet.rows(a, [a, b, c], say))).toEqual(["a", "b", "c"]);
  });

  it("is fixed after that moment: what comes later waits for the next card", () => {
    const { sheet, later } = sheetAt();
    const a = ask("a");
    const b = ask("b", mail);
    const c = ask("c", net);
    expect(ids(sheet.rows(a, [a, b], say))).toEqual(["a", "b"]);
    later(JOIN_MS);
    expect(ids(sheet.rows(a, [a, b, c], say))).toEqual(["a", "b"]);
    // A card that stood alone for that long stays alone.
    const { sheet: alone, later: wait } = sheetAt();
    expect(alone.rows(a, [a], say)).toEqual([]);
    wait(JOIN_MS);
    expect(alone.rows(a, [a, b], say)).toEqual([]);
    // The next front card starts afresh, with what waits then.
    expect(ids(alone.rows(b, [b, c], say))).toEqual(["b", "c"]);
  });

  it("lets go of a row answered elsewhere, and is a card of its own with one row left", () => {
    const { sheet, later } = sheetAt();
    const a = ask("a");
    const b = ask("b", mail);
    const c = ask("c", net);
    expect(ids(sheet.rows(a, [a, b, c], say))).toEqual(["a", "b", "c"]);
    later(JOIN_MS * 4);
    expect(ids(sheet.rows(a, [a, c], say))).toEqual(["a", "c"]);
    expect(sheet.rows(a, [a], say)).toEqual([]);
    // It does not come back as a sheet when another request arrives long after.
    expect(sheet.rows(a, [a, ask("d", mail)], say)).toEqual([]);
  });

  it("keeps every row on until the person turns it, and forgets a turn with its row", () => {
    const { sheet } = sheetAt();
    const a = ask("a");
    const b = ask("b", mail);
    sheet.rows(a, [a, b], say);
    expect([sheet.on("a"), sheet.on("b")]).toEqual([true, true]);
    expect(sheet.toggle("b", false)).toBe(true);
    expect(sheet.on("b")).toBe(false);
    // Turned twice the same way, and back.
    expect(sheet.toggle("b", false)).toBe(true);
    expect(sheet.toggle("b", true)).toBe(true);
    expect(sheet.on("b")).toBe(true);
    // No row of the sheet: nothing is turned.
    expect(sheet.toggle("zz", false)).toBe(false);
    expect(sheet.on("zz")).toBe(true);
    // The next card's rows are all on, also one that carries an id seen before.
    sheet.toggle("b", false);
    const c = ask("c", net);
    sheet.rows(c, [c, b], say);
    expect(sheet.on("b")).toBe(true);
  });

  it("never holds more than six, however many come in its first moment", () => {
    const { sheet } = sheetAt();
    const many = Array.from({ length: 12 }, (_, i) => ask(`p${i}`, net));
    const first = many[0] as PermPromptData;
    expect(sheet.rows(first, many.slice(0, 3), say)).toHaveLength(3);
    expect(sheet.rows(first, many, say)).toHaveLength(MOST);
  });
});
