// @vitest-environment jsdom
// What the app does not do again: paint for nobody, paint once per streamed word, draw an unchanged
// run, ask an agent it found for its version.
import { expect, it } from "vitest";
import type { ViewModel } from "../ui/model.js";
import { createActivityView } from "../ui/view-activity.js";
import { mount } from "./harness";

it("paints nothing while nobody sees the page, and once when it shows", async () => {
  let hidden = false;
  const m = await mount({ hidden: () => hidden });
  hidden = true;
  const before = m.view.models.length;
  await m.talk.ask("one", "codex");
  await m.settle();
  expect(m.view.models.length - before).toBe(0);

  hidden = false;
  m.app.seen();
  m.app.seen();
  expect(m.view.models.length - before).toBe(1);
  expect(m.view.latest().activity.runs).toHaveLength(1);
});

it("gathers the words of a streaming session into a paint", async () => {
  const m = await mount({
    flushMs: 30,
    handlers: {
      "agents.list": () => ({
        agents: [{ id: "codex", name: "Codex", program: "codex", sessions: 0, running: 0 }],
      }),
      "agents.sessions": () => ({ sessions: [], total: 0 }),
    } as never,
  });
  await m.app.native.open();
  await m.settle();
  const before = m.view.models.length;
  const run = { runId: "r", agent: "codex", key: "k", state: "running", prompt: "Hello" };
  for (let i = 0; i < 100; i++)
    m.host.emit({
      event: "agents.run",
      data: { runId: "r", agent: "codex", kind: "text", text: "word ", run },
    } as never);
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(m.view.models.length - before).toBe(1);
});

it("asks an agent the window's last page found for its version only when told to", async () => {
  const versions = (m: Awaited<ReturnType<typeof mount>>) =>
    m.programs.calls.filter((c) => c.args[0] === "--version").map((c) => c.command);
  const first = await mount();
  expect(versions(first)).toEqual(["claude", "codex"]);

  const next = await mount({ state: structuredClone(first.host.state) });
  expect(versions(next)).toEqual([]);
  expect(next.app.found()).toEqual(first.app.found());
  await next.app.detect();
  expect(versions(next)).toEqual(["claude", "codex"]);
});

it("draws a run in Activity again only when it changed", () => {
  document.body.innerHTML = '<div id="activity-list"></div><aside id="run-detail"></aside>';
  const view = createActivityView(document, () => undefined);
  const run = {
    ...{ id: "r", name: "Codex", origin: "chat", status: "done", meta: "2 s", prompt: "Hello" },
    ...{ line: "codex exec", answer: "", tools: [], error: "" },
  };
  const render = (change = {}) => {
    const open = { ...run, ...change };
    view.render({ activity: { runs: [open], open } } as unknown as ViewModel);
    return ["#activity-list", "#run-detail"].map(
      (id) => document.querySelector(id)?.firstElementChild,
    );
  };
  const [row, detail] = render();
  const again = render();
  expect(again[0]).toBe(row);
  expect(again[1]).toBe(detail);
  expect(render({ meta: "3 s" })[0]).not.toBe(row);
  expect(document.querySelector("#run-detail .meta")?.textContent).toBe("3 s");
});
