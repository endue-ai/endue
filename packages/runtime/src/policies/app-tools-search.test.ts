// @vitest-environment jsdom
// Eris's market search by what an app can do (#1957, ADR 0916): desk.market.search answers in the
// order the core's market.search ranks, each entry with the titles of the commands its words met
// (`does`); on a core that does not serve market.search it falls back to the letters over market.list.
import type { MarketFound, MarketListing } from "@endue-ai/bridge";
import { StubError } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { ManualClock } from "../clock";
import { createRuntime } from "../runtime";
import { invokeAsEris } from "./agent-tool-test";

const item = (id: string, name: string, description = ""): MarketListing => ({
  entry: {
    id,
    name,
    description,
    kind: "app",
    version: "1.0.0",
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
});

const CLOCK = item("example.clock", "Clock", "The time in cities.");
const NOTES = item("example.notes", "Notes", "Plain text.");

afterEach(() => document.body.replaceChildren());

async function eris(handlers: Record<string, (params: never) => unknown>) {
  const asked: unknown[] = [];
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
      "market.list": () => ({ entries: [CLOCK, NOTES], problems: [] }),
      ...handlers,
    },
  });
  const root = document.createElement("div");
  document.body.append(root);
  const runtime = createRuntime({ root, bridge: core.client, clock: new ManualClock() });
  await runtime.ready;
  await runtime.commands.settled();
  const search = async (args: { kind: string; query: string }) =>
    (await invokeAsEris(core.client, "desk.market.search", args)) as {
      entries: Array<Record<string, unknown>>;
    };
  return { runtime, search, asked };
}

it("answers in the core's order with the commands each entry's words met", async () => {
  const asked: unknown[] = [];
  const found: MarketFound[] = [
    { listing: NOTES, score: 12, does: ["Notes: Find a meeting note"] },
    { listing: CLOCK, score: 6, does: [] },
  ];
  const { runtime, search } = await eris({
    "market.search": ((params: unknown) => {
      asked.push(params);
      return { entries: found };
    }) as never,
  });
  try {
    const answer = await search({ kind: "app", query: "meeting" });
    expect(answer.entries.map(({ id, does }) => ({ id, does }))).toEqual([
      { id: "example.notes", does: ["Notes: Find a meeting note"] },
      { id: "example.clock", does: [] },
    ]);
    expect(asked).toEqual([
      expect.objectContaining({
        query: "meeting",
        kind: "app",
        scope: { permission: "app:manage" },
      }),
    ]);
    expect(asked[0]).toHaveProperty("language");
  } finally {
    runtime.dispose();
  }
});

it("falls back to the letters over market.list when the core does not serve market.search", async () => {
  const { runtime, search } = await eris({
    "market.search": (() => {
      throw new StubError("unsupported", "market.search is not served");
    }) as never,
  });
  try {
    const answer = await search({ kind: "app", query: " CLOCK " });
    expect(answer.entries.map(({ id, does }) => ({ id, does }))).toEqual([
      { id: "example.clock", does: [] },
    ]);
  } finally {
    runtime.dispose();
  }
});

it("keeps fifty at most", async () => {
  const many: MarketFound[] = Array.from({ length: 60 }, (_, n) => ({
    listing: item(`example.app${n}`, `App ${n}`),
    score: 60 - n,
    does: [],
  }));
  const { runtime, search } = await eris({
    "market.search": (() => ({ entries: many })) as never,
  });
  try {
    const answer = await search({ kind: "app", query: "app" });
    expect(answer.entries).toHaveLength(50);
    expect(answer.entries[0]?.id).toBe("example.app0");
  } finally {
    runtime.dispose();
  }
});
