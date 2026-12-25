// @vitest-environment jsdom
// An item view's chart (ADR 0032, ADR 0637): drawn by @endue-ai/ui's <desk-universal-view> over the
// items as universal entries, so item views and universal views share one chart. Metric items are a
// series each, from their points; other items are counted per groupBy value.
import { describe, expect, it } from "vitest";
import {
  FIXTURE_CONNECTOR,
  type Item,
  type TaskStatus,
  type View,
} from "../../../packages/bridge/src/index";
import { drawComponent } from "../ui/draw.js";
import type { ComponentModel } from "../ui/engine.js";
import { present } from "../ui/present.js";
import { mount, vector } from "./harness";
import { say } from "./say";

const today = vector("view-today");
const source = { connector: FIXTURE_CONNECTOR, instance: "default" };
const env = { zone: "Asia/Seoul", locale: "en-US", now: Date.parse("2026-10-30T09:00:00+09:00") };
const params = {};
const metric = (id: string, title: string, points: Array<{ t: string; v: number }>): Item => ({
  kind: "metric",
  id,
  source,
  title,
  updatedAt: "2026-10-30T08:00:00+09:00",
  series: id,
  unit: "mm",
  points,
});
const component = (node: Record<string, unknown>, items: Item[]) =>
  ({
    kind: "component",
    path: "0",
    type: "chart",
    title: "Rain",
    state: "ready",
    message: "",
    items,
    more: false,
    node: { type: "chart", ...node },
  }) as unknown as ComponentModel;

describe("an item view's chart", () => {
  it("a chart component is drawn, not said to come later", async () => {
    const view: View = {
      id: "test.chart",
      version: "0.1.0",
      title: "Tasks",
      requires: { tasks: today.requires?.tasks ?? { kinds: ["task"] } },
      layout: {
        type: "chart",
        title: "By status",
        chart: "bar",
        groupBy: "status",
        binding: { kinds: ["task"], sources: ["$tasks"] },
      },
    };
    const m = await mount({ views: [view] });
    await m.open({ id: "test.chart" });
    const [chart] = m.shown();
    expect(chart?.state).toBe("ready");
    expect(chart?.message ?? "").not.toMatch(/later/i);

    const shown = m.view.drawn.at(-1)?.env;
    if (!chart || !shown) throw new Error("nothing was drawn");
    const none = () => undefined;
    const buttons = { reconnect: none, requestAccess: none, connect: none, link: none };
    const section = drawComponent(document, chart, shown, buttons, none, say);
    const element = section.querySelector("desk-universal-view") as
      | (HTMLElement & { view?: unknown; data?: { entries: unknown[] } })
      | null;
    expect(element?.view).toEqual({ type: "chart", options: { chart: "bar" } });
    expect(element?.data?.entries.length).toBe(chart.items.length);
  });

  it("metric items are a series each, from their points", () => {
    const drawn = present(
      component({ chart: "line" }, [
        metric("seoul", "Seoul", [
          { t: "2026-10-28T09:00:00+09:00", v: 3 },
          { t: "2026-10-29T09:00:00+09:00", v: 5 },
        ]),
        metric("busan", "Busan", [{ t: "2026-10-28T09:00:00+09:00", v: 7 }]),
      ]),
      { ...env, params },
    );
    expect(drawn).toMatchObject({ kind: "chart", chart: "line", label: "Rain" });
    expect((drawn as { entries: unknown[] }).entries).toEqual([
      {
        id: "seoul#0",
        title: "Seoul",
        group: "Seoul",
        start: "2026-10-28T09:00:00+09:00",
        value: 3,
      },
      {
        id: "seoul#1",
        title: "Seoul",
        group: "Seoul",
        start: "2026-10-29T09:00:00+09:00",
        value: 5,
      },
      {
        id: "busan#0",
        title: "Busan",
        group: "Busan",
        start: "2026-10-28T09:00:00+09:00",
        value: 7,
      },
    ]);
  });

  it("other items are counted per groupBy value", () => {
    const task = (id: string, status: TaskStatus): Item => ({
      kind: "task",
      id,
      source,
      title: id,
      updatedAt: "2026-10-30T08:00:00+09:00",
      status,
    });
    const items = [task("a", "open"), task("b", "done"), task("c", "open")];
    const drawn = present(component({ groupBy: "status" }, items), { ...env, params }) as {
      chart: string;
      entries: Array<Record<string, unknown>>;
    };
    expect(drawn.chart).toBe("bar");
    expect(drawn.entries.map((e) => [e.id, e.group])).toEqual([
      ["a", "open"],
      ["b", "done"],
      ["c", "open"],
    ]);
    expect(drawn.entries.some((e) => "value" in e)).toBe(false);
    // Without groupBy, items are counted per kind.
    const kinds = present(component({}, items), { ...env, params }) as typeof drawn;
    expect(kinds.entries.map((e) => e.group)).toEqual(["task", "task", "task"]);
  });
});
