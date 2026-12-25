import { describe, expect, it } from "vitest";
import { palettePresence } from "./palette-presence";

describe("Search endue's window", () => {
  const start = () => {
    const asked: string[] = [];
    return { asked, presence: palettePresence((command) => asked.push(command)) };
  };

  it("is not brought back by the list of an open the shell has ended since", () => {
    const { asked, presence } = start();
    presence.visible(true); // its list drawn at the desk's start, the window never shown
    presence.opened();
    presence.visible(true);
    expect(asked).toEqual([]);
  });

  it("is brought back by a page that hid it", () => {
    const { asked, presence } = start();
    presence.opened();
    presence.visible(true);
    presence.visible(false);
    presence.visible(true);
    presence.visible(true);
    expect(asked).toEqual(["palette_hide", "palette_present"]);
  });

  it("opened again after its page hid it, is the shell's to show", () => {
    const { asked, presence } = start();
    presence.opened();
    presence.visible(false);
    presence.opened();
    presence.visible(true);
    expect(asked).toEqual(["palette_hide"]);
  });
});
