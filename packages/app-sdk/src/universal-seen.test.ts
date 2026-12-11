import type { UniversalView } from "@endue-ai/bridge";
import { beforeEach, describe, expect, it, vi } from "vitest";
// The universal view element and the small DOM it runs on in Node, from @endue-ai/ui's own tests.
import "../../ui/src/elements/test-dom";
import { defineElements } from "../../ui/src/elements/index";
import { queryAll, reset } from "../../ui/src/elements/test-dom";
import { defineUiApp } from "./index";
import { createTestHost } from "./testing/index";

defineElements();

const view: UniversalView = {
  id: "example.runs",
  type: "attention",
  source: {
    data: {
      entries: [
        { id: "r1", title: "Write the docs", status: "done" },
        { id: "r2", title: "Fix the login", status: "done" },
      ],
    },
  },
  options: {
    rules: [
      {
        id: "done",
        where: [
          { field: "status", op: "eq", value: "done" },
          { field: "seen", op: "ne", value: true },
        ],
      },
    ],
  },
  actions: [{ command: "example.runs.open", title: "Open", seen: true, args: { run: "{id}" } }],
  seen: true,
};

const flush = async (host: { settle(): Promise<void> }) => {
  for (let i = 0; i < 4; i++) {
    await host.settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

beforeEach(reset);

describe("universal views with seen", () => {
  it("keeps what the person has seen in the plugin's store", async () => {
    const kept = new Map<string, unknown>();
    const opened = vi.fn(() => ({ ok: true }));
    const host = createTestHost({
      appId: "example.runs",
      grants: [{ permission: "cmd:invoke", ids: ["example.runs.*"] }],
      commands: { "example.runs.open": opened },
      handlers: {
        "store.get": (params) => {
          const { key } = params as { key: string };
          return kept.has(key) ? { value: kept.get(key) } : {};
        },
        "store.set": (params) => {
          const { key, value } = params as { key: string; value: unknown };
          kept.set(key, value);
          return {};
        },
      },
    });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    const first = ctx.universal.open(document.body, view);
    await flush(host);
    const root = () => first.element.shadowRoot as unknown as Element;
    const cards = (under: Element) =>
      queryAll(under, (el) => el.getAttribute("class") === "entry").map((el) =>
        el.getAttribute("data-key"),
      );
    expect(cards(root())).toEqual(["r1", "r2"]);
    const open = queryAll(root(), (el) => el.getAttribute("class") === "entry-action")[0];
    open?.click();
    await flush(host);
    expect(opened).toHaveBeenCalledWith({ run: "r1" });
    expect(kept.get("seen.example.runs")).toEqual(["r1"]);
    // Seen, the done run leaves Needs you.
    expect(cards(root())).toEqual(["r2"]);
    first.close();

    // Opened again, the mark is read back from the store.
    const again = ctx.universal.open(document.body, view);
    await flush(host);
    expect(cards(again.element.shadowRoot as unknown as Element)).toEqual(["r2"]);
    const methods = host.calls.map((call) => call.method);
    expect(methods.filter((method) => method.startsWith("store."))).toEqual([
      "store.get",
      "store.set",
      "store.get",
    ]);
    // No item is written and no agent is asked.
    expect(methods.some((method) => method.startsWith("data.") || method.startsWith("agent"))).toBe(
      false,
    );
  });
});
