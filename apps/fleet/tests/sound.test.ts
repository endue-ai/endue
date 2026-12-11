// @vitest-environment jsdom
// Fleet's tones (ADR 0543): none unless the person chose one; then one per notice, the reason's
// own tone where they named one, and one for a burst made one notice.
import { afterEach, expect, it } from "vitest";
import { ago, mount, pass, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

const now = () => new Date().toISOString();
const idle = (id: string) => run(id, "running", { activeAt: ago(0), updatedAt: ago(0) });
const failed = (id: string) => run(id, "failed", { result: "Broke", endedAt: now() });
const approval = (id: string) =>
  run(id, "waiting", { waitingFor: "approval", approval: `ap-${id}`, updatedAt: now() });

async function burst(settings: Record<string, unknown>) {
  const page = await mount({ runs: ["a", "b", "c", "d", "e"].map(idle), settings });
  close = page.close;
  page.host.upsert(approval("a"));
  await pass(1000);
  for (const id of ["b", "c", "d", "e"]) {
    page.host.upsert(failed(id));
    await pass(1000);
  }
  return page;
}

it("a tone plays once per notice, and never unasked", async () => {
  const quiet = await burst({});
  expect(quiet.notices.length).toBeGreaterThan(0);
  expect(quiet.played).toEqual([]);
  quiet.close();

  const page = await burst({ sound: "finished", sounds: { approval: "needs-you" } });
  // Three notices one by one, then one for the four; the fifth joins it without a tone.
  expect(page.standing()).toEqual([
    "5 runs need you: claude: approval, claude: failed, claude: failed, claude: failed, claude: failed",
  ]);
  expect(page.played).toEqual(["needs-you", "finished", "finished", "needs-you"]);
});

it("a reason can be silenced alone", async () => {
  const page = await burst({ sound: "failed", sounds: { approval: "none" } });
  expect(page.played).toEqual(["failed", "failed", "failed"]);
});
