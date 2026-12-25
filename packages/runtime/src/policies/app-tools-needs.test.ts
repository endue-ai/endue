// @vitest-environment jsdom
// Eris's market search on a desk older than an entry's engines.desk (#1940, ADR 0910): the entry
// comes back with the endue version it needs, so she can say so instead of offering it.
import type { MarketListing } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { ManualClock } from "../clock";
import { createRuntime } from "../runtime";
import { invokeAsEris } from "./agent-tool-test";

const item = (id: string, more: Partial<MarketListing> = {}): MarketListing => ({
  entry: {
    id,
    name: id,
    kind: "app",
    version: "1.1.0",
    publisher: "Example",
    license: "CC0-1.0",
    url: `${id}.desk-app`,
    sha256: "0".repeat(64),
    size: 100,
  },
  state: "available",
  market: "https://example.test/index.json",
  verified: true,
  added: [],
  ...more,
});

afterEach(() => document.body.replaceChildren());

it("returns_the_endue_version_an_entry_needs", async () => {
  const entries = [item("example.clock", { needs: "0.7.0" }), item("example.clockwork")];
  const core = browserCore({
    manifests: [],
    handlers: {
      "perm.list": () => ({
        grants: [
          {
            caller: "desk",
            grant: {
              grantId: "core",
              permission: { permission: "app:manage" },
              duration: "session",
              grantedAt: "2026-12-23T00:00:00Z",
            },
          },
        ],
      }),
      "market.list": () => ({ entries, problems: [] }),
    },
  });
  const root = document.createElement("div");
  document.body.append(root);
  const runtime = createRuntime({ root, bridge: core.client, clock: new ManualClock() });
  try {
    await runtime.ready;
    await runtime.commands.settled();
    const found = (await invokeAsEris(core.client, "desk.market.search", {
      kind: "app",
      query: "clock",
    })) as { entries: Array<Record<string, unknown>> };
    expect(found.entries.map(({ id, needs }) => ({ id, needs }))).toEqual([
      { id: "example.clock", needs: "0.7.0" },
      { id: "example.clockwork", needs: undefined },
    ]);
  } finally {
    runtime.dispose();
  }
});
