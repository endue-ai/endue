// @vitest-environment jsdom
// Settings › Market shown with the apps a desk had (#1848, ADR 0865): one more group first in Apps,
// "Apps you had", made only of the release's own listings of those ids, opens #1842's review at
// once; its Install is the only yes, each app pinned to what the review showed.
import { type MarketListing, type Permission, StubError } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import type { SettingsLanguage } from "./copy";
import { ACME, button, listing, mountWith, RELEASE } from "./market-fixtures";
import { stillShown } from "./market-group-install";
import { reviewOf } from "./market-group-review";
import { HAD_GROUP } from "./market-words";

afterEach(() => {
  document.body.replaceChildren();
});

const FETCH: Permission = { permission: "net:fetch", hosts: ["db.example.test"] };
const ASTRONOMY = "endue.astronomy";
const DATABASE = "endue.database";
const SCOPE = { permission: "app:manage" };

/** Acme's listing of Astronomy first, then the release's Database (in dev-tools), Astronomy and Docker. */
function entries(installed: string[] = []): MarketListing[] {
  const state = (id: string) =>
    installed.includes(id) ? { state: "installed" as const, installed: "1.0.0" } : {};
  return [
    listing(ASTRONOMY, "app", ACME, { signer: "market", verified: true }),
    listing(
      DATABASE,
      "app",
      RELEASE,
      { groups: ["dev-tools"], ...state(DATABASE) },
      { name: "Database", sha256: "d".repeat(64), permissions: [FETCH] },
    ),
    listing(ASTRONOMY, "app", RELEASE, state(ASTRONOMY), {
      name: "Solar system",
      sha256: "a".repeat(64),
    }),
    listing("endue.docker", "app", RELEASE, { groups: ["dev-tools"] }, { name: "Docker" }),
  ];
}

/** The panel over `list`, every market.list read and app.install call logged in order. */
function mount(list: MarketListing[], language: SettingsLanguage = "en") {
  const log: string[] = [];
  const installs: unknown[] = [];
  const mounted = mountWith(
    list,
    {
      "market.list": () => {
        log.push("market.list");
        return { entries: structuredClone(list), problems: [] };
      },
      "app.install": (params) => {
        log.push(`app.install ${params.id}`);
        installs.push(params);
        const found = list.find((l) => l.entry.id === params.id && l.market === params.market);
        if (found) Object.assign(found, { state: "installed", installed: "1.0.0" });
        const app = { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 1 };
        return { app } as never;
      },
    },
    language,
  );
  const apps = () => mounted.panel.el.querySelector<HTMLElement>('[data-kind="app"]');
  const had = () => mounted.panel.el.querySelector<HTMLElement>(`[data-group="${HAD_GROUP}"]`);
  const review = () => had()?.querySelector<HTMLElement>("[role=alertdialog]") ?? null;
  return { ...mounted, log, installs, apps, had, review };
}

it("opens one review of exactly the release apps you had, focus on Cancel", async () => {
  const m = mount(entries());
  await m.panel.show({ apps: [ASTRONOMY, DATABASE] });
  const groups = [...(m.apps()?.querySelectorAll<HTMLElement>("[data-group]") ?? [])];
  expect(groups.map((g) => g.dataset.group)).toEqual([HAD_GROUP, "dev-tools"]);
  expect(m.had()?.textContent).toContain("Apps you had");
  const review = m.review();
  expect(review?.textContent).toContain(
    "Install the apps you had again? Each app is allowed only what is listed with it.",
  );
  const items = [...(review?.querySelectorAll<HTMLElement>("li[data-app]") ?? [])];
  expect(items.map((li) => li.dataset.app)).toEqual([ASTRONOMY, DATABASE]);
  expect(items[0]?.textContent).toContain("Solar system");
  expect(items[1]?.textContent).toContain("Database");
  for (const li of items)
    expect(li.querySelector("[data-signer]")?.textContent).toBe("endue official");
  expect(review?.textContent).not.toContain("Acme");
  expect(review?.textContent).not.toContain("Docker");
  expect(button(review as HTMLElement, "Install 2 apps")).toBeDefined();
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(review?.contains(document.activeElement)).toBe(true);
  expect(m.installs).toEqual([]);
});

it("installs only them, each pinned to what the review showed", async () => {
  const m = mount(entries());
  await m.panel.show({ apps: [ASTRONOMY, DATABASE] });
  expect(m.log).toEqual(["market.list"]);
  button(m.review() as HTMLElement, "Install 2 apps")?.click();
  await m.panel.idle();
  expect(m.installs).toEqual([
    { id: ASTRONOMY, market: RELEASE, accept: [], sha256: "a".repeat(64), scope: SCOPE },
    { id: DATABASE, market: RELEASE, accept: [FETCH], sha256: "d".repeat(64), scope: SCOPE },
  ]);
  // The list read once more before the first install, and again once the run is over.
  expect(m.log).toEqual([
    "market.list",
    "market.list",
    `app.install ${ASTRONOMY}`,
    `app.install ${DATABASE}`,
    "market.list",
  ]);
  expect(m.had()?.textContent).toContain("2 apps installed");
});

it("leaves out an app the release does not list, and says when none is", async () => {
  const some = mount(entries());
  await some.panel.show({ apps: [ASTRONOMY, "endue.docker-studio"] });
  const items = [...(some.review()?.querySelectorAll<HTMLElement>("li[data-app]") ?? [])];
  expect(items.map((li) => li.dataset.app)).toEqual([ASTRONOMY]);
  expect(button(some.review() as HTMLElement, "Install 1 app")).toBeDefined();
  document.body.replaceChildren();

  const none = mount(entries());
  await none.panel.show({ apps: ["endue.docker-studio"] });
  expect(none.had()).toBeNull();
  expect(none.panel.el.querySelector("[role=alertdialog]")).toBeNull();
  expect(none.panel.el.querySelector("[role=status]")?.textContent).toBe(
    "The release's list does not offer the apps you had.",
  );
});

it("lists the installed ones as installed", async () => {
  const one = mount(entries([DATABASE]));
  await one.panel.show({ apps: [ASTRONOMY, DATABASE] });
  expect(one.review()?.querySelector(`[data-app="${DATABASE}"]`)?.textContent).toContain(
    "Installed",
  );
  expect(button(one.review() as HTMLElement, "Install 1 app")).toBeDefined();
  document.body.replaceChildren();

  const both = mount(entries([ASTRONOMY, DATABASE]));
  await both.panel.show({ apps: [ASTRONOMY, DATABASE] });
  expect(both.had()?.textContent).toContain("2 of 2 installed");
  expect(button(both.had() as HTMLElement, "Install")).toBeUndefined();
  expect(both.panel.el.querySelector("[role=alertdialog]")).toBeNull();
});

it("offline, says why and opens no review", async () => {
  let offline = true;
  const list = entries();
  const { panel } = mountWith(list, {
    "market.list": () => {
      if (offline) throw new StubError("offline", "The market index did not answer.");
      return { entries: structuredClone(list), problems: [] };
    },
  });
  await panel.show({ apps: [ASTRONOMY, DATABASE] });
  expect(panel.el.querySelector("[role=alert]")?.textContent).toContain(
    "The markets could not be readThe service could not be reached.",
  );
  expect(panel.el.querySelector("[role=alertdialog]")).toBeNull();
  offline = false;
  button(panel.el, "Try again")?.click();
  await expect
    .poll(
      () => panel.el.querySelector<HTMLElement>('[data-kind="app"] [data-group]')?.dataset.group,
    )
    .toBe(HAD_GROUP);
  const row = panel.el.querySelector<HTMLElement>(`[data-group="${HAD_GROUP}"]`) as HTMLElement;
  expect(button(row, "Install")).toBeDefined();
  expect(panel.el.querySelector("[role=alertdialog]")).toBeNull();
});

it("takes a release listing of the id as still shown", () => {
  const [acme, , release] = entries();
  const shown = reviewOf({ id: HAD_GROUP, apps: [release as MarketListing] }).apps[0];
  if (!shown || !release || !acme) throw new Error("no listing");
  expect(release.groups).toBeUndefined();
  expect(stillShown(release, shown, HAD_GROUP)).toBe(true);
  expect(stillShown(acme, shown, HAD_GROUP)).toBe(false);
  const other = { ...release, entry: { ...release.entry, sha256: "b".repeat(64) } };
  expect(stillShown(other, shown, HAD_GROUP)).toBe(false);
  const wider = { ...release, entry: { ...release.entry, permissions: [FETCH] } };
  expect(stillShown(wider, shown, HAD_GROUP)).toBe(false);
});

it("says it in Korean", async () => {
  const m = mount(entries(), "ko");
  await m.panel.show({ apps: [ASTRONOMY, DATABASE] });
  expect(m.had()?.querySelector(".settings-row-label > span")?.textContent).toBe("쓰던 앱");
  expect(m.review()?.textContent).toContain(
    "쓰던 앱을 다시 설치할까요? 각 앱에는 함께 적힌 권한만 허용됩니다.",
  );
});
