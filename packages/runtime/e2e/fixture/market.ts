// The market as the views page answers it (ADR 0107): this repository's market/views entries from the
// endue index, a view and a code app from another market (not verified), an installed theme, and a
// code app from a signed market whose update keeps the version it replaced (ADR 0912) and updates by
// itself (ADR 0914). app.install, app.remove, app.go_back and app.set_updates change what the next
// market.list answers. Never shipped.
import type { MarketListing, StubHandlers } from "@endue-ai/bridge";
import views from "../../../../market/views/index.json";

const ENDUE = "https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json";
const ACME = "https://market.acme.test/index.json";
const SIGNED = "https://apps.market.test/index.json";

export function marketHandlers(): StubHandlers {
  const entry = (more: Partial<MarketListing["entry"]>): MarketListing["entry"] => ({
    id: "acme.x",
    kind: "view",
    name: "X",
    version: "1.0.0",
    publisher: "Acme",
    license: "Apache-2.0",
    url: "https://market.acme.test/x.desk-app",
    sha256: "0".repeat(64),
    size: 1000,
    ...more,
  });
  const read = { permission: "data:read" as const, kinds: ["task" as const] };
  const fetch = { permission: "net:fetch" as const, hosts: ["api.acme.test"] };
  const listings: MarketListing[] = [
    ...(views.entries as MarketListing["entry"][]).map((e) => ({
      market: ENDUE,
      entry: { ...e, url: `${ENDUE.replace("index.json", "")}${e.url}` },
      verified: true,
      state: "available" as const,
      added: [],
    })),
    {
      market: ACME,
      entry: entry({
        id: "acme.sprint-board",
        name: "Sprint board",
        description: "Open tasks by status, as columns.",
        permissions: [read],
      }),
      verified: false,
      state: "available",
      added: [read],
    },
    {
      market: ACME,
      entry: entry({
        id: "acme.tracker",
        kind: "app",
        name: "Acme Tracker",
        description: "Tickets from Acme Tracker as tasks, with commands to move them.",
        permissions: [fetch],
      }),
      verified: false,
      state: "available",
      added: [fetch],
    },
    {
      market: ENDUE.replace("views", "themes"),
      entry: entry({
        id: "market.lagoon",
        kind: "theme",
        name: "Lagoon",
        publisher: "Team endue",
        license: "CC0-1.0",
      }),
      verified: true,
      state: "installed",
      installed: "1.0.0",
      added: [],
    },
    {
      market: SIGNED,
      entry: entry({
        id: "market.clock",
        kind: "app",
        name: "Clock",
        version: "1.1.0",
        publisher: "Clockmakers",
        url: "https://apps.market.test/clock.desk-app",
      }),
      verified: true,
      signer: "market",
      state: "installed",
      installed: "1.1.0",
      previous: "1.0.0",
      updates: "automatic",
      added: [],
    },
  ];
  // What the markets' details say each app can do, for market.search (ADR 0916).
  const commands: Record<string, Array<{ title: string; ko: string }>> = {
    "acme.tracker": [
      { title: "Acme Tracker: Move a ticket", ko: "Acme Tracker: 티켓 옮기기" },
      { title: "Acme Tracker: Open tickets", ko: "Acme Tracker: 열린 티켓" },
    ],
    "market.clock": [{ title: "Clock: Find a meeting hour", ko: "Clock: 회의 시간 찾기" }],
  };
  return {
    "market.list": () => ({ entries: structuredClone(listings), problems: [] }),
    // A stand-in for the core's ranking: a command's words first, then the letters, at 0.
    "market.search": ({ query, kind, language }) => {
      const asked = query.trim().toLowerCase();
      const words = asked.split(/\s+/).filter(Boolean);
      const found = listings
        .filter((l) => !kind || l.entry.kind === kind)
        .flatMap((listing) => {
          const met = (commands[listing.entry.id] ?? []).filter((c) =>
            words.some((w) => `${c.title} ${c.ko}`.toLowerCase().includes(w)),
          );
          const does = met.map((c) => (language === "ko" ? c.ko : c.title));
          const { name, description, publisher, id } = listing.entry;
          const letters = [name, description ?? "", publisher, id].some((part) =>
            part.toLowerCase().includes(asked),
          );
          const score = does.length * 6;
          return score || letters ? [{ listing, score, does: does.slice(0, 3) }] : [];
        });
      return { entries: structuredClone(found.sort((a, b) => b.score - a.score)) };
    },
    "app.install": ({ id }) => {
      const found = listings.find((l) => l.entry.id === id);
      if (found)
        Object.assign(found, { state: "installed", installed: found.entry.version, added: [] });
      return { app: { id, status: "ready", enabled: true, builtIn: false, revision: 1 } };
    },
    "app.remove": ({ app }) => {
      const found = listings.find((l) => l.entry.id === app);
      if (found) Object.assign(found, { state: "available", installed: undefined });
      return {};
    },
    "app.go_back": ({ app }) => {
      const found = listings.find((l) => l.entry.id === app && l.previous);
      if (!found?.previous || !found.installed) throw new Error(`no earlier version of ${app}`);
      const back = { from: found.installed, to: found.previous };
      Object.assign(found, { installed: back.to, previous: undefined });
      const info = { id: app, status: "ready" as const, enabled: true, builtIn: false };
      return { app: { ...info, revision: 2 }, ...back };
    },
    "app.set_updates": ({ app, updates }) => {
      const found = listings.find((l) => l.entry.id === app && l.updates);
      if (!found) throw new Error(`no market installed ${app}`);
      found.updates = updates;
      return { app, updates };
    },
  };
}
