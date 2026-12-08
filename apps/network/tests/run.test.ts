// What the runner keeps of processes it did not start: a page before this one may have left some.
import { expect, it } from "vitest";
import { createRunner } from "../ui/run.js";
import { fakeBridge } from "./harness";

it("keeps nothing of a process no spawn of this page is about to name, and only so much else", async () => {
  const said = (n: number, data: string) => {
    for (let i = 0; i < n; i++)
      bridge.emit("proc.output", { procId: "p-1", stream: "stdout", data, encoding: "utf8" });
  };
  const bridge = fakeBridge({
    "proc.spawn": () => {
      said(10_000, ".");
      bridge.emit("proc.exit", { procId: "p-1", code: 0 });
      return { procId: "p-1" };
    },
  });
  const runner = createRunner(bridge);
  // What a process of the page before this one writes.
  said(10_000, "old");
  expect(await runner.run("arp", ["-an"])).toEqual({ code: 0, stdout: ".".repeat(512) });
});
