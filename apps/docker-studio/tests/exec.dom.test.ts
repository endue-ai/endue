// @vitest-environment jsdom
// The Exec tab under a command that writes a lot: one draw per frame, the last lines kept.
import { expect, it, vi } from "vitest";
import { BLOCK_LINES, createExecView } from "../ui/tab-exec.js";

it("draws a burst of output once and keeps a block's last lines", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
  let hear = (_stream: "stdout" | "stderr", _line: string) => {};
  const app = {
    prefs: (_name: string, defaults: unknown) => defaults,
    settings: { shell: "/bin/sh" },
    runner: {
      stream: async (_args: string[], options: { onLine: typeof hear }) => {
        hear = options.onLine;
        return { procId: "p-1", stop: async () => {}, write: async () => {} };
      },
    },
    // biome-ignore lint/suspicious/noExplicitAny: the few parts of the studio the tab uses
  } as any;
  const container = { id: "a".repeat(64), name: "web", state: "running", workdir: "/" };
  const { element } = createExecView(app, container as Parameters<typeof createExecView>[1]);
  document.body.append(element);
  await vi.waitFor(() => expect(element.querySelector(".live-dot")).not.toBeNull());
  const out = element.querySelector(".console-out") as HTMLElement;
  const scrolls = vi.fn(() => 0);
  Object.defineProperty(out, "scrollHeight", { get: scrolls });

  const chip = [...element.querySelectorAll("button.chip")].find((b) => b.textContent === "env");
  (chip as HTMLElement).click();
  scrolls.mockClear();
  for (let i = 0; i < BLOCK_LINES + 100; i++) hear("stdout", `line ${i}`);
  expect(frames).toHaveLength(1);
  frames[0]?.(0);
  expect(scrolls).toHaveBeenCalledTimes(1);
  const lines = element.querySelectorAll(".out-line");
  expect(lines).toHaveLength(BLOCK_LINES);
  expect(lines[lines.length - 1]?.textContent).toBe(`line ${BLOCK_LINES + 99}`);

  // The command's end comes after every line it wrote.
  hear("stdout", "the last one");
  hear("stdout", "\u001e0 /srv\u001e");
  expect(element.querySelector(".block.ok .block-out")?.lastElementChild?.textContent).toBe(
    "the last one",
  );
  vi.unstubAllGlobals();
});
