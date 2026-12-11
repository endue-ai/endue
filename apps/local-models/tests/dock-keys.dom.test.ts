// @vitest-environment jsdom
// The dock by keyboard: each row's model (which opens the main window at it) and its Unload are
// buttons in the rows' order, and a row is read out in words: model, speed, context, memory and
// the pressure word.
import "./english";
import { afterEach, expect, it } from "vitest";
import type { Sample } from "../ui/live/reading.js";
import { type MountedDock, mountDock, OLLAMA_KEY } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

it("the dock works from the keyboard and reads each row in words", async () => {
  mounted = await mountDock();
  const m = mounted;
  await m.begin();
  const status = (await m.live.status()) as Sample;
  const reachable = [...m.dock.el.querySelectorAll<HTMLButtonElement>("button")];
  // In order: each row's model, then its Unload where its server unloads.
  expect(reachable.map((b) => b.closest<HTMLElement>(".lm-dock-row")?.dataset.model)).toEqual(
    status.models.flatMap((model) =>
      model.key === OLLAMA_KEY ? [model.key, model.key] : [model.key],
    ),
  );
  for (const b of reachable) {
    expect(b.tabIndex).toBe(0);
    expect(b.disabled).toBe(false);
    b.focus();
    expect(document.activeElement).toBe(b);
  }
  // A server that does not unload on request says so in the row instead.
  const other = status.models.find((model) => model.key !== OLLAMA_KEY);
  expect(m.row(other?.key ?? "")?.querySelector(".lm-dock-nounload")?.textContent).toBe(
    "This server does not unload on request",
  );

  // The model's button opens the main window at that model.
  m.row(OLLAMA_KEY)?.querySelector<HTMLButtonElement>(".lm-dock-open")?.click();
  expect(m.ran).toContainEqual({ name: "endue.local-models.open", args: { model: OLLAMA_KEY } });

  // Each row in words.
  for (const model of status.models) {
    const label = m.row(model.key)?.getAttribute("aria-label") ?? "";
    expect(label.startsWith(`${model.name}: `)).toBe(true);
    expect(label).toMatch(/context .+, memory .+, pressure (Normal|Warning|Critical)$/);
  }
  const ollama = m.row(OLLAMA_KEY)?.getAttribute("aria-label") ?? "";
  expect(ollama).toMatch(/memory \d[\d.,]* (GB|MB)/);
});
