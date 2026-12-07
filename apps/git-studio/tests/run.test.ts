// What the runner keeps of processes it did not start: a page before this one may have left some.
import { expect, it } from "vitest";
import { createRunner } from "../ui/run.js";

type Event = { event: string; data: Record<string, unknown> };

it("keeps nothing of a process no spawn of this page is about to name, and only so much else", async () => {
  let emit = (_event: Event) => {};
  const said = (n: number, data: string) => {
    for (let i = 0; i < n; i++)
      emit({
        event: "proc.output",
        data: { procId: "p-1", stream: "stdout", data, encoding: "utf8" },
      });
  };
  const bridge = {
    call: async (method: string) => {
      if (method !== "proc.spawn") return {};
      said(10_000, ".");
      emit({ event: "proc.exit", data: { procId: "p-1", code: 0 } });
      return { procId: "p-1" };
    },
    onEvent: (listener: typeof emit) => {
      emit = listener;
    },
  };
  const runner = createRunner(bridge as unknown as Parameters<typeof createRunner>[0]);
  // What a process of the page before this one writes.
  said(10_000, "old");
  const outcome = await runner.run(["auth", "status"], { program: "gh" });
  expect(outcome.stdout).toBe(".".repeat(512));
});
