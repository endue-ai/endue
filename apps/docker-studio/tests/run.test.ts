// What the runner keeps of processes it did not start: a page before this one may have left some.
import { expect, it } from "vitest";
import { createRunner } from "../ui/run.js";

type Event = { event: string; data: Record<string, unknown> };

function runner(spawn: (emit: (event: Event) => void) => { procId: string }) {
  let emit = (_event: Event) => {};
  const run = createRunner({
    call: async (method: string) => (method === "proc.spawn" ? spawn((e) => emit(e)) : {}),
    onEvent: (listener: (event: Event) => void) => {
      emit = listener;
    },
  });
  return { run, emit: (event: Event) => emit(event) };
}

const wrote = (data: string): Event => ({
  event: "proc.output",
  data: { procId: "p-1", stream: "stdout", data, encoding: "utf8" },
});
const ended: Event = { event: "proc.exit", data: { procId: "p-1", code: 0 } };

it("keeps nothing of a process no spawn of this page is about to name", async () => {
  const { run, emit } = runner((say) => {
    say(wrote("new"));
    say(ended);
    return { procId: "p-1" };
  });
  for (let i = 0; i < 10_000; i++) emit(wrote("old"));
  expect((await run.run(["version"])).stdout).toBe("new");
});

it("keeps only so much of a process while a spawn waits, and its exit all the same", async () => {
  const { run } = runner((say) => {
    for (let i = 0; i < 10_000; i++) say(wrote("."));
    say(ended);
    return { procId: "p-1" };
  });
  expect((await run.run(["version"])).stdout).toHaveLength(512);
});
