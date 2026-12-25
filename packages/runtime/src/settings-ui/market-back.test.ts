// @vitest-environment jsdom
// Settings › Market goes back after a bad update (#1949, ADR 0912): an installed app whose listing
// names the version an update replaced shows "Go back to <version>", which asks first, saying the one
// installed is not offered again until a newer one; Yes calls app.go_back, Cancel calls nothing.
// No row without a kept version, nor one not installed, offers it. Korean too.
import type { MarketListing } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import * as catalogs from "./catalogs";
import { ACME, button, byEntry, listing, mountWith } from "./market-fixtures";

const CLOCK = "acme.clock";
const updated = (more: Partial<MarketListing> = {}) =>
  listing(
    CLOCK,
    "app",
    ACME,
    {
      verified: true,
      signer: "market",
      state: "installed",
      installed: "1.1.0",
      previous: "1.0.0",
      ...more,
    },
    { version: "1.1.0" },
  );

function withGoBack(entries: MarketListing[], language: "en" | "ko" = "en") {
  const backs: unknown[] = [];
  const m = mountWith(
    entries,
    {
      "app.go_back": (params) => {
        backs.push(params);
        Object.assign(entries[0] ?? {}, { installed: "1.0.0", previous: undefined });
        return {
          app: { id: params.app, status: "ready", enabled: true, builtIn: false, revision: 2 },
          from: "1.1.0",
          to: "1.0.0",
        };
      },
    },
    language,
  );
  return { ...m, backs };
}

afterEach(() => {
  document.body.replaceChildren();
});

it("offers to go back to the kept version, asks first, and goes back on Yes", async () => {
  const m = withGoBack([updated()]);
  await m.panel.show({});
  const row = byEntry(m.panel.el, CLOCK);
  const back = button(row, "Go back to 1.0.0");
  expect(back).toBeDefined();
  expect(back?.className).toContain("btn-outline");
  back?.click();
  const ask = m.panel.el.querySelector<HTMLElement>(".market-ask");
  expect(ask?.textContent).toContain(
    "Go back to 1.0.0? 1.1.0 is not offered again until a newer version comes out.",
  );
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(m.backs).toEqual([]);
  button(ask as HTMLElement, "Go back")?.click();
  await m.panel.idle();
  expect(m.backs).toEqual([{ app: CLOCK, scope: { permission: "app:manage" } }]);
  // The list is read again: nothing is kept to go back to now.
  expect(button(byEntry(m.panel.el, CLOCK), "Go back to 1.0.0")).toBeUndefined();
  expect(m.calls).toEqual([]);
});

it("calls nothing on Cancel", async () => {
  const m = withGoBack([updated()]);
  await m.panel.show({});
  button(byEntry(m.panel.el, CLOCK), "Go back to 1.0.0")?.click();
  const ask = m.panel.el.querySelector<HTMLElement>(".market-ask");
  button(ask as HTMLElement, "Cancel")?.click();
  await m.panel.idle();
  expect(m.backs).toEqual([]);
  expect(m.panel.el.querySelector(".market-ask")).toBeNull();
  expect(button(byEntry(m.panel.el, CLOCK), "Go back to 1.0.0")).toBeDefined();
});

it("offers it beside an update, after it, and never on a row with nothing kept or not installed", async () => {
  const entries = [
    updated({ state: "update" }),
    listing("acme.notes", "app", ACME, { verified: true, state: "installed", installed: "2.0.0" }),
    listing("acme.board", "app", ACME, { verified: true, previous: "0.9.0" }),
  ];
  const m = withGoBack(entries);
  await m.panel.show({});
  const labels = [...byEntry(m.panel.el, CLOCK).querySelectorAll("button")].map(
    (b) => b.textContent,
  );
  expect(labels.filter((l) => l !== "acme.clock" && l !== "clock")).toEqual(
    expect.arrayContaining(["Update", "Go back to 1.0.0", "Remove"]),
  );
  expect(labels.indexOf("Go back to 1.0.0")).toBeGreaterThan(labels.indexOf("Update"));
  expect(labels.indexOf("Go back to 1.0.0")).toBeLessThan(labels.indexOf("Remove"));
  for (const id of ["acme.notes", "acme.board"]) {
    const row = byEntry(m.panel.el, id);
    const backs = [...row.querySelectorAll("[data-action=go-back]")];
    expect(backs, id).toEqual([]);
  }
});

it("says a refused go back on its row", async () => {
  const m = mountWith([updated()], {
    "app.go_back": () => {
      throw new Error("acme.clock 1.0.0 was withdrawn by its market");
    },
  });
  await m.panel.show({});
  button(byEntry(m.panel.el, CLOCK), "Go back to 1.0.0")?.click();
  button(m.panel.el.querySelector(".market-ask") as HTMLElement, "Go back")?.click();
  await m.panel.idle();
  expect(byEntry(m.panel.el, CLOCK).textContent).toContain("withdrawn");
});

it("says it in Korean, and every language has the words", async () => {
  const m = withGoBack([updated()], "ko");
  await m.panel.show({});
  const back = button(byEntry(m.panel.el, CLOCK), "1.0.0 버전으로 되돌리기");
  expect(back).toBeDefined();
  back?.click();
  const ask = m.panel.el.querySelector<HTMLElement>(".market-ask");
  expect(ask?.textContent).toContain("1.0.0 버전으로 되돌릴까요?");
  expect(ask?.textContent).toContain("1.1.0 버전은 다시 권하지 않습니다");
  expect(button(ask as HTMLElement, "되돌리기")).toBeDefined();
  for (const [language, words] of Object.entries(catalogs)) {
    for (const key of ["goBack", "goBackTo", "goBackAsk"]) {
      const said = (words as unknown as Record<string, unknown>)[`settingsUi.market.${key}`];
      expect(said, `${language} ${key}`).toBeTruthy();
    }
  }
});
