// @vitest-environment jsdom
// Settings › Market: a bundle group of the release installed with one review (#1842, ADR 0865). The
// review shows every app the group would add and what each is allowed; one press installs them one
// at a time, each pinned to what the review showed, and nothing it did not show.
import {
  type AppInstallParams,
  type MarketListing,
  type Permission,
  StubError,
} from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { button, listing, mountWith, RELEASE } from "./market-fixtures";
import { say, sizeText } from "./market-words";

afterEach(() => {
  document.body.replaceChildren();
});

const READ: Permission = { permission: "data:read", kinds: ["task"] };
const FETCH: Permission = { permission: "net:fetch", hosts: ["api.github.com"] };
const FILES: Permission = { permission: "fs:read", paths: ["~/code"] };
const NAMES = ["Terminal", "Git", "Database", "Docker", "Requests", "Logs", "Diff", "Notebook"];
const ids = NAMES.map((name) => `endue.${name.toLowerCase()}`);
/** The seven apps the review installs, in the list's order: every one but the installed Terminal. */
const TODO = ids.slice(1);
const sizeOf = (i: number) => (i + 1) * 1_000_000;
const TOTAL = TODO.reduce((sum, _, i) => sum + sizeOf(i + 1), 0);
const ASKS: Permission[][] = [[], [FETCH], [READ], [], [FETCH, FILES], [], [READ], []];

/** Eight release listings in `dev-tools`, Terminal installed, as market.list answers them. */
function devTools(): MarketListing[] {
  return NAMES.map((name, i) =>
    listing(
      ids[i] as string,
      "app",
      RELEASE,
      {
        groups: ["dev-tools"],
        ...(i === 0 ? { state: "installed" as const, installed: "1.0.0" } : {}),
      },
      {
        name,
        size: sizeOf(i),
        sha256: String(i + 1).repeat(64),
        permissions: [...(ASKS[i] ?? [])],
      },
    ),
  );
}

/** The panel over the eight listings, with app.install answering only when the test lets it. */
function mountGroup(language: "en" | "ko" = "en") {
  const entries = devTools();
  const calls: AppInstallParams[] = [];
  const waiting: Array<(failure?: string) => void> = [];
  const mounted = mountWith(
    entries,
    {
      "app.install": (params) => {
        calls.push(params);
        return new Promise((resolve, reject) => {
          waiting.push((failure) => {
            if (failure) return reject(new StubError("timeout", failure));
            const found = entries.find(({ entry }) => entry.id === params.id);
            if (found) Object.assign(found, { state: "installed", installed: "1.0.0" });
            resolve({
              app: { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 1 },
            });
          });
        });
      },
    },
    language,
  );
  const { panel } = mounted;
  const row = () => {
    const found = panel.el.querySelector<HTMLElement>('[data-group="dev-tools"]');
    if (!found) throw new Error("no group row");
    return found;
  };
  /** Lets the oldest install answer, or fail with the core's words, once it is called. */
  const answer = async (failure?: string) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(0);
    waiting.shift()?.(failure);
  };
  const review = () => row().querySelector<HTMLElement>("[role=alertdialog]");
  const open = () => button(row(), say(language, "install"))?.click();
  const approve = () => button(row(), "Install 7 apps")?.click();
  return { ...mounted, entries, calls, waiting, row, answer, review, open, approve };
}

/** Lets every waiting install answer until the run asks for no more. */
async function answerAll(group: ReturnType<typeof mountGroup>) {
  let done = false;
  void group.panel.idle().then(() => {
    done = true;
  });
  for (let i = 0; i < 400 && !done; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    group.waiting.shift()?.();
  }
  await group.panel.idle();
}

it("opens one review for the apps not installed, focus on Cancel", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  const review = group.review();
  expect(review).not.toBeNull();
  expect(review?.textContent).toContain("Developer tools");
  for (const [i, id] of TODO.entries()) {
    const app = review?.querySelector<HTMLElement>(`[data-app="${id}"]`);
    expect(app?.textContent, id).toContain(NAMES[i + 1]);
    expect(app?.querySelector("[data-signer]")?.textContent).toBe("endue official");
    expect(app?.textContent).toContain(sizeText(sizeOf(i + 1), "en"));
    if (ASKS[i + 1]?.length === 0)
      expect(app?.textContent).toContain("It asks for no permissions.");
  }
  const git = review?.querySelector('[data-app="endue.git"]')?.textContent;
  expect(git).toContain("Reach api.github.com");
  expect(review?.querySelector('[data-app="endue.requests"]')?.textContent).toContain(
    "Read files: ~/code",
  );
  const terminal = review?.querySelector<HTMLElement>('[data-app="endue.terminal"]');
  expect(terminal?.textContent).toContain("Terminal");
  expect(terminal?.textContent).toContain("Installed");
  expect(review?.textContent).toContain(sizeText(TOTAL, "en"));
  const buttons = [...(review?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
  expect(buttons).toEqual(["Install 7 apps", "Cancel"]);
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(group.calls).toEqual([]);
  group.panel.dispose();
});

it("installs each app once, in order, with what the review showed", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  group.approve();
  await expect.poll(() => group.calls.length).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(group.calls, "one at a time").toHaveLength(1);
  await group.answer();
  await expect.poll(() => group.calls.length).toBe(2);
  await answerAll(group);
  expect(group.calls.map(({ id }) => id)).toEqual(TODO);
  for (const [i, call] of group.calls.entries())
    expect(call).toEqual({
      id: TODO[i],
      market: RELEASE,
      accept: ASKS[i + 1],
      sha256: String(i + 2).repeat(64),
      scope: { permission: "app:manage" },
    });
  expect(group.row().textContent).toContain("7 apps installed");
  expect(button(group.row(), say("en", "install"))).toBeUndefined();
  group.panel.dispose();
});

it("says which app is coming and how much has arrived", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  group.approve();
  await expect.poll(() => group.calls.length).toBe(1);
  const status = group.row().querySelector<HTMLElement>("[role=status]") as HTMLElement;
  expect(status.textContent).toBe("Installing 1 of 7: Git");
  const records: MutationRecord[] = [];
  const changes = new MutationObserver((seen) => records.push(...seen));
  changes.observe(status, { childList: true, characterData: true, subtree: true });
  await group.answer();
  await group.answer();
  await expect.poll(() => group.calls.length).toBe(3);
  expect(group.row().querySelector("[role=status]"), "one status line, kept").toBe(status);
  expect(status.textContent).toBe("Installing 3 of 7: Docker");
  const bar = group.row().querySelector("progress");
  expect(bar?.value).toBe(sizeOf(1) + sizeOf(2));
  expect(bar?.max).toBe(TOTAL);
  records.push(...changes.takeRecords());
  expect(records, "once per app, not per redraw").toHaveLength(2);
  expect(button(group.row(), "Stop")).toBeDefined();
  group.panel.dispose();
});

it("goes on after a failure and tries only it again", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  group.approve();
  await group.answer();
  await group.answer();
  await group.answer();
  await group.answer("stalled for 30 seconds");
  await answerAll(group);
  expect(group.calls.map(({ id }) => id)).toEqual(TODO);
  const row = group.row();
  expect(row.textContent).toContain("6 of 7 installed");
  const failed = row.querySelector<HTMLElement>('[data-failed="endue.requests"]');
  expect(failed?.querySelector(".desk-error-title")?.textContent).toMatch(
    /^Requests was not installed\. /,
  );
  expect(failed?.querySelector("details pre")?.textContent).toContain("stalled for 30 seconds");
  expect(row.querySelectorAll("[data-failed]")).toHaveLength(1);
  button(row, "Try again")?.click();
  expect(group.review(), "no second review").toBeNull();
  await answerAll(group);
  expect(group.calls).toHaveLength(8);
  expect(group.calls.at(-1)).toEqual({
    id: "endue.requests",
    market: RELEASE,
    accept: [FETCH, FILES],
    sha256: "5".repeat(64),
    scope: { permission: "app:manage" },
  });
  expect(group.row().textContent).toContain("7 apps installed");
  expect(group.row().querySelector("[data-failed]")).toBeNull();
  group.panel.dispose();
});

it("installs nothing the review did not show", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  // Between the review and the press: an app joins, the third and the fifth change.
  group.entries.push(
    listing("endue.sneaky", "app", RELEASE, { groups: ["dev-tools"] }, { name: "Sneaky" }),
  );
  Object.assign(group.entries[3]?.entry ?? {}, { sha256: "f".repeat(64) });
  const logs = group.entries[5]?.entry;
  if (logs) logs.permissions = [READ];
  const lists = group.lists();
  group.approve();
  await answerAll(group);
  // The list is read once for the run, and once more when it ends, not once for every app.
  expect(group.lists() - lists).toBe(2);
  expect(group.calls.map(({ id }) => id)).toEqual([
    "endue.git",
    "endue.database",
    "endue.requests",
    "endue.diff",
    "endue.notebook",
  ]);
  const changed =
    "was not installed. It changed since you reviewed it. Review it again, then install.";
  for (const id of ["endue.docker", "endue.logs"])
    expect(group.row().querySelector(`[data-failed="${id}"]`)?.textContent, id).toContain(changed);
  expect(group.row().textContent).toContain("5 of 7 installed");
  // Try again keeps to what the review showed: the changed apps fail again, Sneaky never installs.
  button(group.row(), "Try again")?.click();
  await answerAll(group);
  expect(group.calls).toHaveLength(5);
  expect(group.calls.some(({ id }) => id === "endue.sneaky")).toBe(false);
  group.panel.dispose();
});

it("compares permissions as a set, whatever their order", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  // The same two permissions, listed the other way round and with their keys reordered.
  const requests = group.entries[4]?.entry;
  if (requests) requests.permissions = [{ paths: ["~/code"], permission: "fs:read" }, FETCH];
  group.approve();
  await answerAll(group);
  expect(group.calls.map(({ id }) => id)).toEqual(TODO);
  group.panel.dispose();
});

it("stops after the app being installed", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  group.approve();
  await group.answer();
  await expect.poll(() => group.calls.length).toBe(2);
  button(group.row(), "Stop")?.click();
  await group.answer();
  await group.panel.idle();
  expect(group.calls).toHaveLength(2);
  expect(group.row().querySelector("[role=status]")?.textContent).toContain("2 of 7 installed");
  expect(group.row().querySelector("progress")).toBeNull();
  // What is left opens the review again, with the five apps not installed.
  group.open();
  expect(group.review()?.querySelectorAll("li[data-app]")).toHaveLength(8);
  expect(button(group.row(), "Install 5 apps")).toBeDefined();
  group.panel.dispose();
});

it("cancelling installs nothing", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  button(group.row(), "Cancel")?.click();
  expect(group.review()).toBeNull();
  await group.panel.idle();
  expect(group.calls).toEqual([]);
  expect(button(group.row(), "Install")).toBeDefined();
  group.panel.dispose();
});

it("closing Settings installs no more", async () => {
  const group = mountGroup();
  await group.panel.ready;
  group.open();
  group.approve();
  await group.answer();
  await expect.poll(() => group.calls.length).toBe(2);
  group.panel.dispose();
  group.waiting.shift()?.();
  await group.panel.idle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(group.calls).toHaveLength(2);
  // Opened again, the row counts what is installed, and Install asks again.
  const again = mountWith(group.entries);
  await again.panel.ready;
  const row = again.panel.el.querySelector<HTMLElement>('[data-group="dev-tools"]') as HTMLElement;
  expect(row.textContent).toContain("3 of 8 installed");
  button(row, "Install")?.click();
  expect(again.panel.el.querySelector("[role=alertdialog]")).not.toBeNull();
  expect(again.calls).toEqual([]);
  again.panel.dispose();
});

it("says it in Korean", async () => {
  const group = mountGroup("ko");
  await group.panel.ready;
  group.open();
  const review = group.review();
  expect(review?.textContent).toContain("개발자 도구");
  expect(review?.textContent).toContain(say("ko", "nothing"));
  expect(review?.textContent).toContain(say("ko", "official"));
  const install = say("ko", "groupInstallCount", { count: "7" });
  expect(install).not.toBe(say("en", "groupInstallCount", { count: "7" }));
  button(group.row(), install)?.click();
  await expect.poll(() => group.calls.length).toBe(1);
  const status = group.row().querySelector("[role=status]")?.textContent;
  expect(status).toBe(say("ko", "groupInstalling", { current: "1", count: "7", name: "Git" }));
  expect(status).toMatch(/[가-힣]/);
  expect(button(group.row(), say("ko", "groupStop"))).toBeDefined();
  group.panel.dispose();
});
