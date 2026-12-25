// @vitest-environment jsdom
// A command run from the palette that failed: the palette in the desk has closed by then, so a notice
// says it; the palette's own window stays open and says it in its status line. What another app wrote
// for the person is said as it is, without the command's name in front.
import { afterEach, expect, it, vi } from "vitest";
import { mount } from "./harness";
import { say } from "./say";

afterEach(() => {
  vi.useRealTimers();
});

const SEND = { id: "example.send", title: "Send the draft", provider: "example" };
const SAID = "Sign in to the mail account again.";
const failed = (code: string, message: string) =>
  Object.assign(new Error(`${SEND.id}: ${code}: ${message}`), { code });

async function run(error: Error, native = false) {
  const p = await mount({ commands: [SEND], native });
  p.run.mockImplementation(async (id: string) => {
    if (id === SEND.id) throw error;
    return undefined;
  });
  p.type("send the draft");
  await vi.runAllTimersAsync();
  p.key("Enter");
  await vi.runAllTimersAsync();
  const notices = p.call.mock.calls.filter(([method]) => method === "ui.notify");
  const status = document.querySelector<HTMLElement>('[data-testid="status"]');
  return { notices: notices.map(([, notice]) => notice), status };
}

it("in the desk is a notice with why under what failed", async () => {
  const title = say("failed", { what: "Send the draft" });
  const { notices } = await run(failed("failed", SAID));
  expect(notices).toEqual([expect.objectContaining({ title, body: SAID, level: "error" })]);
  const missing = await run(failed("unknown_command", "no handler"));
  expect(missing.notices).toEqual([
    expect.objectContaining({ title, body: expect.stringContaining("is not installed") }),
  ]);
});

it("a search that failed says so, and not that nothing matches", async () => {
  const palette = await mount({
    appSearch: () => Promise.reject(Object.assign(new Error("closed"), { code: "io_error" })),
  });
  palette.system.resolve({ hits: [] });
  palette.type("nothing like it");
  await vi.runAllTimersAsync();
  const status = document.querySelector('[data-testid="status"] .desk-error-title');
  expect(status?.textContent).toMatch(new RegExp(`^${say("error.apps").replace(/\\.$/, "")}`));
  expect(palette.list.childElementCount).toBe(0);
});

it("that the person backed out of says nothing", async () => {
  expect((await run(failed("cancelled", "nothing was picked"))).notices).toEqual([]);
});

it("in the palette's own window is said in it", async () => {
  const { notices, status } = await run(failed("failed", SAID), true);
  expect(notices).toEqual([]);
  expect(status?.querySelector(".desk-error-panel")?.textContent).toContain(SAID);
});
