// @vitest-environment jsdom
import { expect, it } from "vitest";
import { browserCore } from "./bridge/core";
import { ManualClock } from "./clock";
import { createRuntime } from "./runtime";

/** What the log and the tests read, and what a person does. */
it.each([
  [true, "endue ready · bridge: browser", ""],
  [
    false,
    "endue cannot reach the core · bridge: browser",
    "endue did not start properly. Quit endue and open it again.",
  ],
] as const)("reports the startup status when connected is %s", async (connected, status, said) => {
  const root = document.createElement("div");
  document.body.append(root);
  const core = browserCore({
    manifests: [],
    handlers: connected
      ? {}
      : {
          "perm.query": () => {
            throw new Error("Core unavailable");
          },
        },
  });
  const clock = new ManualClock();
  const runtime = createRuntime({ root, bridge: core.client, clock, language: "en" });
  try {
    await runtime.ready;
    const line = root.querySelector<HTMLElement>('[role="status"]');
    expect(line?.textContent).toBe(said);
    expect(line?.dataset.start).toBe(status);
    expect(runtime.status()).toBe(status);
    // A notice comes into sight on the line, and leaves it as it was.
    clock.advance(1000);
    expect(line?.style.opacity).toBe("1");
    runtime.notify({ caller: "desk", title: "Saved notes.md", level: "success" });
    expect(line?.textContent).toBe("Saved notes.md");
    expect(runtime.status()).toBe(status);
    clock.advance(10_000);
    expect(line?.textContent).toBe(said);
  } finally {
    runtime.dispose();
    root.remove();
  }
});
