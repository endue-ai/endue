// @vitest-environment jsdom
// desk.fleet.attention (ADR 0542): the numbers of Needs you, from the same rules and the same model
// the board draws, so the agent bar's number and an agent's answer always equal the list: after a
// run changes, after the person sees a card, and after a minute in which a run goes quiet.
import { afterEach, describe, expect, it } from "vitest";
import { ago, LOCAL, manifest, mount, pass, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

type Page = Awaited<ReturnType<typeof mount>>;

/** Needs you as numbers, counted from the cards drawn. */
function drawn(page: Page) {
  const counts = { waiting: 0, failed: 0, quiet: 0, unseen: 0, total: 0 };
  for (const id of page.needs()) {
    const rule = page.card(String(id))?.getAttribute("data-rule");
    const key = rule === "done" ? "unseen" : (rule as keyof typeof counts);
    counts[key] += 1;
    counts.total += 1;
  }
  return counts;
}

/** The answer and the bar's number equal the list. */
async function same(page: Page) {
  const answer = (await page.attention()) as Record<string, unknown>;
  const { changesAt: _, ...numbers } = answer;
  expect(numbers).toEqual(drawn(page));
  const { changesAt: __, ...told } = (page.told() ?? {}) as Record<string, unknown>;
  expect(told).toEqual(numbers);
  return numbers;
}

describe("desk.fleet.attention", () => {
  it("the count equals the list at every change", async () => {
    const page = await mount();
    close = page.close;
    expect(await same(page)).toEqual({ waiting: 3, failed: 2, quiet: 2, unseen: 2, total: 9 });

    page.host.upsert(
      run("w-more", "waiting", { waitingFor: "approval", approval: "ap-3", updatedAt: ago(40) }),
    );
    await pass();
    expect(page.needs()[0]).toBe("w-more");
    expect((await same(page)).waiting).toBe(4);

    page.host.remove(LOCAL, "w-new");
    await pass();
    expect((await same(page)).waiting).toBe(3);

    await page.host.invoke("desk.fleet.dismiss", { run: "d-bare" });
    await pass();
    expect((await same(page)).unseen).toBe(1);

    // No run changes: r-busy, last active a minute ago, goes quiet ten minutes after that.
    const before = page.told();
    await pass(9 * 60_000);
    expect(page.needs()).toContain("r-busy");
    expect(page.told()).not.toEqual(before);
    expect((await same(page)).quiet).toBe(3);
  });

  it("is offered to agents as a read, and no command that acts is", () => {
    const commands = manifest().contributes?.commands ?? [];
    const attention = commands.find((command) => command.id === "desk.fleet.attention");
    expect(attention).toMatchObject({ agent: true, readOnly: true });
    // desk.fleet.open was offered before; every other command carries the person's choice.
    expect(commands.filter((command) => command.agent).map((command) => command.id)).toEqual([
      "desk.fleet.open",
      "desk.fleet.attention",
    ]);
  });
});
