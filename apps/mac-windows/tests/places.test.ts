// Keeping and putting back the windows' places: each kept window is found by its app and title,
// then by its app alone, front to back; one already in place is left alone; what is gone is said.
import { expect, it } from "vitest";
import { type Place, placesOf, putBack, readPlaces } from "../ui/places.js";
import type { Card } from "../ui/windows.js";

const card = (id: number, app: string, title: string, x: number, away = false): Card => ({
  id,
  app,
  bundleId: `com.example.${app.toLowerCase()}`,
  title,
  bounds: { x, y: 40, width: 800, height: 600 },
  away,
});
const place = (app: string, title: string, x: number): Place => ({
  app,
  bundleId: `com.example.${app.toLowerCase()}`,
  title,
  frame: { x, y: 40, width: 800, height: 600 },
});

it("keeps the places of the windows on screen only", () => {
  const places = placesOf([card(1, "Mail", "Inbox", 0), card(2, "Notes", "Plan", 100, true)]);
  expect(places).toEqual([place("Mail", "Inbox", 0)]);
});

it("finds a window by its title first, then by its app, and moves only those out of place", () => {
  const kept = [
    place("Mail", "Inbox", 0),
    place("Mail", "Draft", 900),
    place("Notes", "Plan", 300),
  ];
  const now = [
    card(10, "Mail", "Draft", 50),
    card(11, "Mail", "Inbox", 0),
    card(12, "Notes", "Shopping", 600),
  ];
  const { moves, missing } = putBack(kept, now);
  expect(moves.map((m) => [m.window, m.frame.x])).toEqual([
    [10, 900],
    [12, 300],
  ]);
  expect(missing).toEqual([]);
});

it("says which kept windows are gone, and brings one back from the Dock first", () => {
  const kept = [place("Mail", "Inbox", 0), place("Music", "Player", 200)];
  const { moves, missing } = putBack(kept, [card(11, "Mail", "Inbox", 0, true)]);
  expect(moves).toEqual([{ window: 11, frame: kept[0]?.frame, place: kept[0], away: true }]);
  expect(missing).toEqual([kept[1]]);
});

it("reads back only well-formed places from the setting", () => {
  const good = place("Mail", "Inbox", 0);
  expect(readPlaces(undefined)).toEqual([]);
  expect(readPlaces("nope")).toEqual([]);
  const odd = { app: "Mail", title: "x", frame: { x: 1, y: 2, width: "w", height: 4 } };
  expect(readPlaces([good, odd, null, { app: 3 }])).toEqual([good]);
});
