// The update plan Eris's desk.apps.update and Settings › Apps' Update all share (ADR 0929,
// ADR 0933): pinned apps out of all, unverified ones out, new permissions to the review, the rest at
// once; an install pinned to what was shown.
import type { MarketListing, Permission } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { installUpdate, notesOf, planUpdates, shownOf } from "./apps-update";

const MARKET = "https://apps.market.test/index.json";
const FETCH: Permission = { permission: "net:fetch", hosts: ["api.example.test"] };

function listed(id: string, more: Partial<MarketListing> = {}, notes?: string): MarketListing {
  return {
    market: MARKET,
    entry: {
      id,
      kind: "app",
      name: id,
      version: "2.0.0",
      publisher: "Acme",
      license: "MIT",
      url: `https://apps.market.test/${id}.desk-app`,
      sha256: id.padEnd(64, "0").slice(0, 64),
      size: 1,
      permissions: [FETCH],
      ...(notes === undefined ? {} : { notes }),
    },
    verified: true,
    signer: "market",
    state: "update",
    installed: "1.0.0",
    added: [],
    updates: "automatic",
    ...more,
  } as MarketListing;
}

const ids = (listings: MarketListing[]) => listings.map((l) => l.entry.id);

describe("planUpdates", () => {
  const entries = [
    listed("a.quiet"),
    listed("b.asks", { added: [FETCH] }),
    listed("c.pinned", { updates: "pinned" }),
    listed("d.unverified", { verified: false, signer: undefined }),
    listed("e.current", { state: "installed" }),
    listed("f.new", { state: "available", installed: undefined }),
    listed("g.ask-choice", { updates: "ask" }),
  ];

  it("sorts every update of all by how it may go, in the listings' order", () => {
    const plan = planUpdates(entries);
    expect(ids(plan.quiet)).toEqual(["a.quiet", "g.ask-choice"]);
    expect(ids(plan.asking)).toEqual(["b.asks"]);
    expect(ids(plan.pinned)).toEqual(["c.pinned"]);
    expect(ids(plan.unverified)).toEqual(["d.unverified"]);
  });

  it("takes only the app named, a pinned one included", () => {
    expect(ids(planUpdates(entries, "c.pinned").quiet)).toEqual(["c.pinned"]);
    expect(planUpdates(entries, "c.pinned").pinned).toEqual([]);
    expect(ids(planUpdates(entries, "b.asks").asking)).toEqual(["b.asks"]);
    const none = planUpdates(entries, "e.current");
    expect([none.quiet, none.asking, none.unverified, none.pinned]).toEqual([[], [], [], []]);
  });

  it("names an unverified market before the permissions it asks", () => {
    const plan = planUpdates([listed("x.both", { verified: false, added: [FETCH] })]);
    expect(ids(plan.unverified)).toEqual(["x.both"]);
    expect(plan.asking).toEqual([]);
  });

  it("has nothing for no listings, and reads a listing without added as asking nothing", () => {
    expect(planUpdates([])).toEqual({ quiet: [], asking: [], unverified: [], pinned: [] });
    const bare = listed("y.bare");
    delete (bare as Partial<MarketListing>).added;
    expect(ids(planUpdates([bare]).quiet)).toEqual(["y.bare"]);
  });
});

describe("installUpdate", () => {
  it("installs pinned to the listing's bundle and permissions, or to what was shown", async () => {
    const call = vi.fn(async () => ({ app: {} }));
    const quiet = listed("a.quiet");
    await installUpdate({ call } as never, quiet, { why: "eris" });
    const shown = { sha256: "f".repeat(64), permissions: [] };
    await installUpdate({ call } as never, quiet, { shown });
    expect(call.mock.calls).toEqual([
      [
        "app.install",
        {
          id: "a.quiet",
          market: MARKET,
          accept: [FETCH],
          sha256: quiet.entry.sha256,
          why: "eris",
          scope: { permission: "app:manage" },
        },
      ],
      [
        "app.install",
        {
          id: "a.quiet",
          market: MARKET,
          accept: [],
          sha256: "f".repeat(64),
          scope: { permission: "app:manage" },
        },
      ],
    ]);
    expect(shownOf(quiet)).toEqual({ sha256: quiet.entry.sha256, permissions: [FETCH] });
  });

  it("passes on the market's notes only when there are some", () => {
    expect(notesOf(listed("n.notes", {}, "Faster."))).toEqual({ notes: "Faster." });
    expect(notesOf(listed("n.none"))).toEqual({});
    expect(notesOf(listed("n.empty", {}, ""))).toEqual({});
  });
});
