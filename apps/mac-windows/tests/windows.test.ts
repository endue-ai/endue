// Which of the Mac's windows get a card, and in what order: normal windows of other apps, big enough,
// on screen or away with a title; apps in the order last used; windows away after those on screen.
import { expect, it } from "vitest";
import { allCards, cardsOf, isCard, type MacWindow } from "../ui/windows.js";

const at = (x: number, width = 900, height = 600) => ({ x, y: 40, width, height });
const win = (id: number, app: string, extra: Partial<MacWindow> = {}): MacWindow => ({
  id,
  pid: id * 10,
  app,
  bundleId: `com.example.${app.toLowerCase()}`,
  title: `${app} ${id}`,
  bounds: at(id * 10),
  layer: 0,
  onScreen: true,
  ...extra,
});

it("leaves out the desk's own windows, panels above layer 0 and slivers", () => {
  expect(isCard(win(1, "Mail"))).toBe(true);
  expect(isCard(win(2, "endue", { desk: true }))).toBe(false);
  expect(isCard(win(3, "Dock", { layer: 20 }))).toBe(false);
  expect(isCard(win(4, "Mail", { bounds: at(0, 80, 600) }))).toBe(false);
  expect(isCard(win(5, "Mail", { bounds: at(0, 900, 40) }))).toBe(false);
});

it("keeps a window away from the screen only when a title names it", () => {
  expect(isCard(win(1, "Notes", { onScreen: false }))).toBe(true);
  const { title: _title, ...untitled } = win(2, "Notes", { onScreen: false });
  expect(isCard(untitled)).toBe(false);
  const { title: _shown, ...plain } = win(3, "Notes");
  expect(isCard(plain)).toBe(true);
});

it("groups by app in the order the apps were last used, away windows last in their app", () => {
  const groups = cardsOf([
    win(1, "endue", { desk: true }),
    win(2, "Safari"),
    win(3, "Mail", { onScreen: false }),
    win(4, "Mail"),
    win(5, "Safari"),
    win(6, "Mail"),
  ]);
  expect(groups.map((g) => g.app)).toEqual(["Safari", "Mail"]);
  expect(groups[1]?.cards.map((c) => [c.id, c.away])).toEqual([
    [4, false],
    [6, false],
    [3, true],
  ]);
  expect(allCards(groups).map((c) => c.id)).toEqual([2, 5, 4, 6, 3]);
});

it("an app without a bundle id is grouped by its name, and a window without a title has none", () => {
  const { bundleId: _b, ...first } = win(1, "tool");
  const { bundleId: _c, title: _t, ...second } = win(2, "tool");
  const [group] = cardsOf([first, second]);
  expect(group?.key).toBe("tool");
  expect(group?.cards.map((c) => c.title)).toEqual(["tool 1", ""]);
  expect(group?.cards[0]).not.toHaveProperty("bundleId");
});
