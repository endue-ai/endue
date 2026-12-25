// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { $, mount, press } from "./harness";

const KEYS = {
  o: "endue.ports.filter-owner",
  p: "endue.ports.filter-project",
  l: "endue.ports.filter-left",
  n: "endue.ports.filter-network",
  "/": "endue.ports.filter-text",
};

it("a filter's key runs the same command the palette and an agent run", async () => {
  for (const [key, id] of Object.entries(KEYS)) {
    const byCommand = await mount();
    const commanded = vi.spyOn(byCommand.app, "run");
    await byCommand.invoke(id);
    const { filters, shown } = byCommand.app.state;
    const focused = document.activeElement?.id;
    byCommand.close();

    const byKey = await mount();
    const keyed = vi.spyOn(byKey.app, "run");
    press(key);
    expect(keyed.mock.calls.map(([ran]) => ran)).toEqual([id]);
    expect(commanded.mock.calls.map(([ran]) => ran)).toEqual([id]);
    expect(byKey.app.state.filters).toEqual(filters);
    expect(byKey.app.state.shown.map(({ id }) => id)).toEqual(shown.map(({ id }) => id));
    expect(document.activeElement?.id).toBe(focused);
    // The key stands beside the filter it runs.
    const caps = [...document.querySelectorAll("#tools .desk-kbd")].map((cap) => cap.textContent);
    expect(caps).toContain(key.toUpperCase());
    byKey.close();
  }

  const open = await mount();
  press("l", $("#text"));
  press("l", document.body, { metaKey: true });
  expect(open.app.state.filters).toEqual({});
  // A Korean keyboard sends its own letter for the same key.
  press("ㅣ", document.body, { code: "KeyL" });
  expect(open.app.state.filters).toEqual({ left: true });
  await open.invoke("endue.ports.open", { owner: "container", network: true });
  expect(open.app.state.filters).toEqual({ owner: "container", network: true });
  expect(open.app.state.shown.map(({ port }) => port)).toEqual([8080]);
  expect(open.shown()).toBeGreaterThan(0);
  open.close();
});
