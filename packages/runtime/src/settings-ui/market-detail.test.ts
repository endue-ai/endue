// @vitest-environment jsdom
// Settings › Market: an entry's detail, opened from its name (#1838). What it is, its size, who
// signed it and what installing it allows, the publisher's words under their own heading, and the
// same review before an install as the row's, which pins the reviewed bundle (ADR 0863).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Permission } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { ACME, button, byEntry, listing, mountWith, RELEASE, search } from "./market-fixtures";

const READ: Permission = { permission: "data:read", kinds: ["task"] };
const FETCH: Permission = { permission: "net:fetch", hosts: ["api.acme.test"] };

afterEach(() => {
  document.body.replaceChildren();
});

const detail = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-detail]");
const nameOf = (el: HTMLElement, id: string) =>
  byEntry(el, id).querySelector<HTMLButtonElement>("button.market-name");

const BOARD = () =>
  listing(
    "acme.board",
    "app",
    ACME,
    { signer: "market", verified: true, added: [READ, FETCH] },
    {
      name: "Board",
      version: "2.4.1",
      size: 13_200_000,
      license: "MIT",
      description: "Plan the week on one board.",
      permissions: [READ, FETCH],
      sha256: "ab".repeat(32),
    },
  );

it("opens an app's detail from its name and goes back to where the list was", async () => {
  const { panel } = mountWith([BOARD(), listing("acme.tracker", "app", ACME)]);
  await panel.ready;
  search(panel.el, "board");
  nameOf(panel.el, "acme.board")?.click();
  const shown = detail(panel.el);
  expect(shown?.dataset.detail).toBe("acme.board");
  expect(shown?.querySelector("h2")?.textContent).toBe("Board");
  expect(shown?.textContent).toContain("2.4.1");
  expect(shown?.textContent).toContain("13.2 MB");
  expect(shown?.textContent).toContain("MIT");
  expect(shown?.textContent).toContain("“Acme” · signed by market.acme.test");
  expect(shown?.textContent).toContain("Installing it allows:");
  expect(shown?.textContent).toContain("Read your tasks");
  expect(shown?.textContent).toContain("Reach api.acme.test");
  expect(panel.el.querySelector("[data-entry]"), "the list gives way to the detail").toBeNull();

  button(panel.el, "Back")?.click();
  expect(detail(panel.el)).toBeNull();
  expect(panel.el.querySelector<HTMLInputElement>("input[type=search]")?.value).toBe("board");
  expect(
    [...panel.el.querySelectorAll<HTMLElement>("[data-entry]")].map((r) => r.dataset.entry),
  ).toEqual(["acme.board"]);
  expect(document.activeElement, "the focus is back on the name it left from").toBe(
    nameOf(panel.el, "acme.board"),
  );
  panel.dispose();
});

it("installs from the detail through the same review", async () => {
  const { panel, calls } = mountWith([BOARD()]);
  await panel.ready;
  nameOf(panel.el, "acme.board")?.click();
  button(detail(panel.el) as HTMLElement, "Install")?.click();
  await panel.idle();
  expect(calls, "nothing installs on the first press").toEqual([]);
  const asked = detail(panel.el)?.querySelector<HTMLElement>("[role=alertdialog]");
  expect(asked?.textContent).toContain("Installing it allows:");
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(asked?.contains(document.activeElement)).toBe(true);
  button(asked as HTMLElement, "Allow and install")?.click();
  await panel.idle();
  expect(calls).toEqual([
    {
      method: "app.install",
      params: {
        id: "acme.board",
        market: ACME,
        accept: [READ, FETCH],
        sha256: "ab".repeat(32),
        scope: { permission: "app:manage" },
      },
    },
  ]);
  panel.dispose();
});

it("keeps the publisher's words under their own heading", async () => {
  const { panel } = mountWith([
    BOARD(),
    listing(
      "endue.terminal",
      "app",
      RELEASE,
      { groups: ["dev-tools"] },
      {
        name: "Terminal",
        description: "A shell in a window.",
      },
    ),
  ]);
  await panel.ready;
  nameOf(panel.el, "acme.board")?.click();
  const words = [...(detail(panel.el)?.querySelectorAll("h3") ?? [])].find(
    (h) => h.textContent === "From the publisher",
  );
  expect(words?.parentElement?.textContent).toContain("Plan the week on one board.");
  button(panel.el, "Back")?.click();

  nameOf(panel.el, "endue.terminal")?.click();
  const official = detail(panel.el);
  expect(official?.textContent).toContain("endue official");
  expect(official?.textContent).toContain("A shell in a window.");
  expect(official?.textContent).not.toContain("From the publisher");
  expect(official?.textContent).toContain("Developer tools");
  panel.dispose();
});

/** Every declaration of the stylesheet's rules that match `el` or a parent of it inside `root`. */
function declarations(el: Element, root: Element): string {
  const css = readFileSync(join(import.meta.dirname, "settings.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)];
  const found: string[] = [];
  for (let at: Element | null = el; at && at !== root.parentElement; at = at.parentElement) {
    for (const [, selectors, body] of rules) {
      const matches = (selectors ?? "").split(",").some((selector) => {
        try {
          return at?.matches(selector.trim()) ?? false;
        } catch {
          return false;
        }
      });
      if (matches) found.push(body ?? "");
    }
  }
  return found.join(";");
}

it("keeps a long name and description inside the panel", async () => {
  const long = "A".repeat(200);
  const word = `https://example.test/${"x".repeat(180)}`;
  const { panel } = mountWith([
    listing("acme.long", "app", ACME, {}, { name: long, description: `See ${word}` }),
  ]);
  await panel.ready;
  for (const text of [long, `See ${word}`]) {
    const row = [...byEntry(panel.el, "acme.long").querySelectorAll("*")].find(
      (e) => e.textContent === text && e.children.length === 0,
    );
    expect(row, `the row draws ${text.slice(0, 12)}`).toBeDefined();
    const said = declarations(row as Element, panel.el);
    expect(said).toMatch(/overflow-wrap:\s*anywhere/);
    expect(said).toMatch(/min-width:\s*0/);
  }
  nameOf(panel.el, "acme.long")?.click();
  for (const text of [long, `See ${word}`]) {
    const found = [...(detail(panel.el)?.querySelectorAll("*") ?? [])].find(
      (e) => e.textContent === text && e.children.length === 0,
    );
    expect(found, `the detail draws ${text.slice(0, 12)}`).toBeDefined();
    const said = declarations(found as Element, panel.el);
    expect(said).toMatch(/overflow-wrap:\s*anywhere/);
    expect(said).toMatch(/min-width:\s*0/);
  }
  panel.dispose();
});

it("shows an update's notes in its detail and its review, as text under the market's host", async () => {
  const notes = 'Moves a ticket from its card.\n<a href="https://evil.test">Read more</a>';
  const update = () => {
    const board = BOARD();
    Object.assign(board, { state: "update", installed: "2.4.0" });
    board.entry.notes = notes;
    return board;
  };
  const { panel } = mountWith([update()]);
  await panel.ready;
  nameOf(panel.el, "acme.board")?.click();
  const shown = detail(panel.el);
  const part = shown?.querySelector<HTMLElement>('[data-part="notes"]');
  expect(part?.querySelector("h3")?.textContent).toBe("What’s new in 2.4.1");
  expect(part?.querySelector(".market-notes-from")?.textContent).toBe(
    "In the words of market.acme.test",
  );
  expect(part?.querySelector(".market-notes-text")?.textContent).toBe(notes);
  expect(part?.querySelector("a"), "a link in the notes does nothing").toBeNull();
  button(panel.el, "Update")?.click();
  const ask = shown?.ownerDocument.querySelector<HTMLElement>(".market-ask");
  expect(ask?.querySelector(".market-notes-text")?.textContent).toBe(notes);
  // While the review is open, its notes are the detail's only ones.
  expect(detail(panel.el)?.querySelectorAll('[data-part="notes"]')).toHaveLength(1);
  button(panel.el, "Cancel")?.click();
  expect(detail(panel.el)?.querySelectorAll('[data-part="notes"]')).toHaveLength(1);
  expect(detail(panel.el)?.querySelector(".market-ask")).toBeNull();
});

it("shows no notes for an unsigned market, the release's list, or an entry without them", async () => {
  const unsigned = listing(
    "acme.tracker",
    "app",
    ACME,
    { state: "update", installed: "0.9.0" },
    { name: "Tracker", notes: "Faster." },
  );
  const official = listing(
    "endue.astro",
    "app",
    RELEASE,
    { state: "update", installed: "0.9.0" },
    { name: "Astro", notes: "Faster." },
  );
  const plain = BOARD();
  Object.assign(plain, { state: "update", installed: "2.4.0" });
  const { panel } = mountWith([unsigned, official, plain]);
  await panel.ready;
  for (const id of ["acme.tracker", "endue.astro", "acme.board"]) {
    nameOf(panel.el, id)?.click();
    expect(detail(panel.el)?.querySelector('[data-part="notes"]'), id).toBeNull();
    button(panel.el, "Back")?.click();
  }
});
