// @vitest-environment jsdom
// Settings › Market: the bundle groups of the desk's release (#1838, ADR 0863), first in Apps, one
// row each. A group is made only from listings the release signed, never from a market's words.
import { afterEach, expect, it } from "vitest";
import { ACME, button, ENDUE, listing, mountWith, RELEASE, search } from "./market-fixtures";

afterEach(() => {
  document.body.replaceChildren();
});

const groupRows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("[data-group]")];
const DEV = { groups: ["dev-tools"] };

const RELEASED = () => [
  listing(
    "endue.terminal",
    "app",
    RELEASE,
    { ...DEV, state: "installed", installed: "1.0.0" },
    {
      name: "Terminal",
      size: 5_000_000,
    },
  ),
  listing("endue.git", "app", RELEASE, DEV, { name: "Git", size: 1_200_000 }),
  listing("endue.database", "app", RELEASE, DEV, { name: "Database", size: 2_000_000 }),
];

it("lists a group from the release's listings first in Apps", async () => {
  const { panel } = mountWith([listing("market.notes", "app", ENDUE), ...RELEASED()]);
  await panel.ready;
  const apps = panel.el.querySelector<HTMLElement>('section[data-kind="app"]');
  const first = apps?.querySelector(".settings-group-rows")?.firstElementChild as HTMLElement;
  expect(first?.dataset.group).toBe("dev-tools");
  expect(groupRows(panel.el)).toHaveLength(1);
  const row = first.textContent ?? "";
  expect(row).toContain("Developer tools");
  for (const name of ["Terminal", "Git", "Database"]) expect(row).toContain(name);
  expect(row).toContain("1 of 3 installed");
  expect(row).toContain("3.2 MB");
  // Each app of the group opens its detail.
  const git = [...first.querySelectorAll("button")].find((b) => b.textContent === "Git");
  git?.click();
  expect(panel.el.querySelector<HTMLElement>("[data-detail]")?.dataset.detail).toBe("endue.git");
  panel.dispose();
});

it("puts no market app in a group, whatever it says", async () => {
  const { panel } = mountWith([
    ...RELEASED(),
    // As a bad core might send it: a market's listing with groups, and tags that name one.
    listing(
      "acme.shell",
      "app",
      ACME,
      { signer: "market", verified: true, ...DEV },
      {
        name: "Acme shell",
        tags: ["dev-tools"],
      },
    ),
    listing("acme.loose", "app", ACME, DEV, { name: "Loose", tags: ["dev-tools"] }),
  ]);
  await panel.ready;
  const [row] = groupRows(panel.el);
  expect(groupRows(panel.el)).toHaveLength(1);
  expect(row?.textContent).not.toContain("Acme shell");
  expect(row?.textContent).not.toContain("Loose");
  expect(row?.textContent).toContain("1 of 3 installed");
  // Its Install is the release's group's alone, and the review lists no market app.
  const installs = [...panel.el.querySelectorAll("[data-group] button")].filter(
    (b) => b.textContent === "Install",
  );
  expect(installs).toHaveLength(1);
  (installs[0] as HTMLButtonElement).click();
  const review = panel.el.querySelector("[data-group] [role=alertdialog]");
  expect(review?.querySelectorAll("[data-app]")).toHaveLength(3);
  expect(review?.textContent).not.toContain("Acme shell");
  expect(review?.textContent).not.toContain("Loose");
  expect(button(panel.el, "Install 2 apps")).toBeDefined();
  panel.dispose();
});

it("a group with every app installed has no Install", async () => {
  const done = RELEASED().map((l) => ({ ...l, state: "installed" as const, installed: "1.0.0" }));
  const { panel } = mountWith(done);
  await panel.ready;
  const [row] = groupRows(panel.el);
  expect(row?.textContent).toContain("3 of 3 installed");
  expect(row && button(row, "Install")).toBeUndefined();
  expect(row?.querySelector("[role=alertdialog]")).toBeNull();
  panel.dispose();
});

it("draws no group row without release listings", async () => {
  const { panel } = mountWith([
    listing("market.notes", "app", ENDUE, DEV, { tags: ["dev-tools"] }),
    listing("acme.shell", "app", ACME, { signer: "market", verified: true, ...DEV }),
  ]);
  await panel.ready;
  expect(groupRows(panel.el)).toEqual([]);
  expect(panel.el.textContent).not.toContain("Developer tools");
  panel.dispose();
});

it("names a group the catalogs do not know by its id", async () => {
  const { panel } = mountWith([listing("endue.paint", "app", RELEASE, { groups: ["studio"] })]);
  await panel.ready;
  expect(groupRows(panel.el)[0]?.dataset.group).toBe("studio");
  expect(groupRows(panel.el)[0]?.querySelector("span")?.textContent).toBe("studio");
  panel.dispose();
});

it("finds a group by its name", async () => {
  const { panel } = mountWith([listing("market.notes", "app", ENDUE), ...RELEASED()]);
  await panel.ready;
  search(panel.el, "developer");
  expect(groupRows(panel.el).map((r) => r.dataset.group)).toEqual(["dev-tools"]);
  expect(panel.el.querySelector("[data-entry]"), "no app's own words say developer").toBeNull();
  search(panel.el, "notes");
  expect(groupRows(panel.el)).toEqual([]);
  panel.dispose();
});
