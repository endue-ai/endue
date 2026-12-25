// @vitest-environment jsdom
// desk.market.get (#1838): Settings › Market opened at an app's detail or a group's row, for the
// person and the desk's own launcher, palette and first run only; every other caller is refused
// before anything opens.
import { type MarketListing, StubError, type StubHandlers } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import type { CommandCaller, CommandSpec, Commands } from "../commands";
import { ACME, button, listing, mountWith, RELEASE } from "./market-fixtures";
import { defineMarketGet, type MarketTarget } from "./market-get";
import { HAD_GROUP } from "./market-words";

afterEach(() => {
  document.body.replaceChildren();
});

/** Acme's board, and the release's terminal in dev-tools, installed or not. */
const entries = (installed = false) => [
  listing("acme.board", "app", ACME, { signer: "market", verified: true }),
  listing("endue.terminal", "app", RELEASE, {
    groups: ["dev-tools"],
    ...(installed ? { state: "installed" as const, installed: "1.0.0" } : {}),
  }),
];

/** The command over a fake registry; `show` mounts the panel as the settings window does. */
function command(installed = false, more: StubHandlers = {}, added: MarketListing[] = []) {
  const specs = new Map<string, CommandSpec>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    },
  } as unknown as Commands;
  const opened: MarketTarget[] = [];
  let shown: ReturnType<typeof mountWith> | undefined;
  defineMarketGet(commands, "en", (target) => {
    opened.push(target);
    shown = mountWith([...entries(installed), ...added], more);
    return shown.panel.show(target);
  });
  const spec = () => specs.get("desk.market.get");
  const run = (args: unknown, from: CommandCaller = {}) => {
    const found = spec();
    if (!found) throw new Error("desk.market.get is not defined");
    return Promise.resolve(found.run(args, from));
  };
  return { run, opened, spec, el: () => shown?.panel.el, shown: () => shown };
}

it("opens an app's detail and a group's row", async () => {
  const get = command();
  await get.run({ app: "acme.board" });
  expect(get.el()?.querySelector<HTMLElement>("[data-detail]")?.dataset.detail).toBe("acme.board");
  document.body.replaceChildren();

  await get.run({ app: "endue.terminal" }, { caller: "endue.launcher" });
  expect(get.el()?.querySelector<HTMLElement>("[data-detail]")?.dataset.detail).toBe(
    "endue.terminal",
  );
  document.body.replaceChildren();

  await get.run({ group: "dev-tools" }, { caller: "endue.palette" });
  const el = get.el() as HTMLElement;
  expect(el.querySelector("[data-detail]")).toBeNull();
  const row = el.querySelector<HTMLElement>('[data-group="dev-tools"]');
  expect(row?.textContent).toContain("Developer tools");
  expect(row?.contains(document.activeElement)).toBe(true);
  document.body.replaceChildren();

  await get.run({ app: "acme.board" }, { caller: "endue.onboarding" });
  expect(get.opened).toHaveLength(4);
  // Eris's way to an install stays desk.market.install (ADR 0839): this one is not her tool.
  expect(get.spec()?.agent).toBeUndefined();
});

it("refuses an agent, an app and a routine", async () => {
  const get = command();
  for (const caller of ["agent:eris", "endue.notes", "routine:r1"])
    await expect(get.run({ app: "acme.board" }, { caller }), caller).rejects.toThrow(
      /only the person/i,
    );
  expect(get.opened).toEqual([]);
  expect(document.body.children).toHaveLength(0);
});

it("says an id the market does not offer", async () => {
  const get = command();
  await get.run({ app: "acme.nowhere" });
  const el = get.el() as HTMLElement;
  expect(el.querySelector("[data-detail]")).toBeNull();
  expect(el.querySelector("[data-entry]")).not.toBeNull();
  expect(el.textContent).toContain("The markets do not offer acme.nowhere.");
  await get.run({ group: "games" });
  expect((get.el() as HTMLElement).textContent).toContain("The markets do not offer games.");
});

it("opens a group's review for the person and the launcher, and installs nothing", async () => {
  for (const from of [{}, { caller: "endue.launcher" }]) {
    const get = command();
    await get.run({ group: "dev-tools" }, from);
    const el = get.el() as HTMLElement;
    const review = el.querySelector('[data-group="dev-tools"] [role=alertdialog]');
    expect(review?.textContent, JSON.stringify(from)).toContain("Developer tools");
    expect(review?.querySelector('[data-app="endue.terminal"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(review?.contains(document.activeElement)).toBe(true);
    document.body.replaceChildren();
  }
});

it("opens no group's review for an agent or a routine", async () => {
  const get = command();
  for (const caller of ["agent:eris", "routine:r1"])
    await expect(get.run({ group: "dev-tools" }, { caller }), caller).rejects.toThrow(
      /only the person/i,
    );
  expect(get.opened).toEqual([]);
  expect(document.querySelector("[role=alertdialog]")).toBeNull();
});

it("shows a group with every app installed at its row, without a review", async () => {
  const get = command(true);
  await get.run({ group: "dev-tools" });
  const el = get.el() as HTMLElement;
  const row = el.querySelector<HTMLElement>('[data-group="dev-tools"]');
  expect(row?.textContent).toContain("1 of 1 installed");
  expect(el.querySelector("[role=alertdialog]")).toBeNull();
  expect(row?.contains(document.activeElement)).toBe(true);
});

/** Whether `run` has settled after a few ticks. */
function settledAfterTicks(run: Promise<unknown>): Promise<boolean> {
  const ticks = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10));
  const yes = () => true;
  return Promise.race([run.then(yes, yes), ticks]);
}
const review = () => document.querySelector<HTMLElement>(".market-group-review");

it("with wait, answers once the review was cancelled", async () => {
  const get = command();
  const asked = get.run({ group: "dev-tools", wait: true });
  expect(await settledAfterTicks(asked)).toBe(false);
  expect(review()).not.toBeNull();
  button(review() as HTMLElement, "Cancel")?.click();
  await asked;
  expect(review()).toBeNull();
  expect((get.shown()?.calls ?? []).filter(({ method }) => method === "app.install")).toEqual([]);
});

it("with wait, answers once the approved apps have installed", async () => {
  const held: Array<() => void> = [];
  const app = { status: "ready", enabled: true, builtIn: false, revision: 1 } as const;
  const get = command(false, {
    "app.install": ({ id }) =>
      new Promise((resolve) => held.push(() => resolve({ app: { id, ...app } }))),
  });
  const asked = get.run({ group: "dev-tools", wait: true });
  expect(await settledAfterTicks(asked)).toBe(false);
  button(review() as HTMLElement, "Install 1 app")?.click();
  await expect.poll(() => held.length).toBe(1);
  expect(await settledAfterTicks(asked)).toBe(false);
  held[0]?.();
  await asked;
  expect(get.el()?.querySelector("[data-group]")?.textContent).toContain("1 app installed");
});

it("with wait, answers when the panel goes away", async () => {
  const get = command();
  const asked = get.run({ group: "dev-tools", wait: true });
  expect(await settledAfterTicks(asked)).toBe(false);
  get.shown()?.panel.dispose();
  await asked;
});

it("with wait, answers at once where no review opens", async () => {
  // Every app installed, a group the list does not hold, and a list that could not be read.
  await command(true).run({ group: "dev-tools", wait: true });
  expect(document.querySelector("[role=alertdialog]")).toBeNull();
  await command().run({ group: "games", wait: true });
  expect(document.body.textContent).toContain("The markets do not offer games.");
  document.body.replaceChildren();
  const failing = command(false, {
    "market.list": () => Promise.reject(new StubError("offline", "no network")),
  });
  await failing.run({ group: "dev-tools", wait: true });
  expect(document.querySelector("[role=alertdialog]")).toBeNull();
  // Without wait, as today: the run answers once the review is drawn.
  await command().run({ group: "dev-tools" });
  expect(review()).not.toBeNull();
});

it("with wait, a second show of the same panel answers the first waiter", async () => {
  const { panel } = mountWith(entries());
  const first = panel.show({ group: "dev-tools", wait: true });
  expect(await settledAfterTicks(first)).toBe(false);
  await panel.show({ app: "acme.board", wait: true });
  await first;
});

/** The release's Database, which the build's catalog lists: what `{ apps }` may name. */
const database = () => [listing("endue.database", "app", RELEASE, { groups: ["dev-tools"] })];

it("opens the review of the apps you had for the person only", async () => {
  const get = command(false, {}, database());
  await get.run({ apps: ["endue.database"] });
  const review = get.el()?.querySelector(`[data-group="${HAD_GROUP}"] [role=alertdialog]`);
  expect(review?.querySelector('[data-app="endue.database"]')).not.toBeNull();
  document.body.replaceChildren();

  const refused = command(false, {}, database());
  for (const caller of ["endue.launcher", "endue.palette", "endue.onboarding"])
    await expect(refused.run({ apps: ["endue.database"] }, { caller }), caller).rejects.toThrow(
      /only for the person/i,
    );
  for (const caller of ["agent:eris", "routine:r1"])
    await expect(refused.run({ apps: ["endue.database"] }, { caller }), caller).rejects.toThrow(
      /only the person/i,
    );
  // Nor does any caller reach that review by its group's id.
  for (const from of [{}, { caller: "endue.launcher" }])
    await expect(refused.run({ group: HAD_GROUP }, from)).rejects.toThrow(/apps you had/);
  expect(refused.opened).toEqual([]);
  expect(document.body.children).toHaveLength(0);
});

it("keeps only the catalog's ids, once", async () => {
  const get = command(false, {}, database());
  await get.run({ apps: ["acme.board", "endue.database", "endue.database"] });
  expect(get.opened).toEqual([{ apps: ["endue.database"] }]);
  document.body.replaceChildren();

  const refused = command(false, {}, database());
  for (const apps of [["acme.board"], "endue.database", [], [42, null]])
    await expect(refused.run({ apps }), JSON.stringify(apps)).rejects.toThrow(/official app/i);
  expect(refused.opened).toEqual([]);
});

it("prefers an app or a group to apps", async () => {
  const get = command(false, {}, database());
  await get.run({ group: "dev-tools", apps: ["endue.database"] });
  await get.run({ app: "acme.board", group: "dev-tools", apps: ["endue.database"] });
  expect(get.opened).toEqual([{ group: "dev-tools" }, { app: "acme.board" }]);
});
