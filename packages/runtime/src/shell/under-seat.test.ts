// @vitest-environment jsdom
// The column under her seat (ADR 0841): each stands under those before it that show, a notice last;
// what goes makes room, except for the one under the pointer until the pointer leaves it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Stand, underSeat } from "./under-seat";

/** Heights by element, and the observer that says they changed, as a browser would. */
const heights = new Map<Element, number>();
const watching = new Set<Element>();
let changed: ((entries: Array<{ target: Element }>) => void) | undefined;
class Sizes {
  constructor(hear: (entries: Array<{ target: Element }>) => void) {
    changed = hear;
  }
  observe(el: Element) {
    watching.add(el);
  }
  unobserve(el: Element) {
    watching.delete(el);
  }
}

/** `el` is `height` tall now: 0 while it does not show. */
function tall(el: HTMLElement, height: number) {
  heights.set(el, height);
  if (watching.has(el)) changed?.([{ target: el }]);
}
const drop = (el: HTMLElement) => el.style.getPropertyValue("--seat-drop");

describe("the column under her seat", () => {
  const offs: Array<() => void> = [];
  const stand = (who: Stand, height = 0) => {
    const el = document.createElement("div");
    document.body.append(el);
    offs.push(underSeat(el, who));
    if (height) tall(el, height);
    return el;
  };

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", Sizes);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return heights.get(this) ?? 0;
    });
  });
  afterEach(() => {
    for (const off of offs.splice(0)) off();
    document.body.replaceChildren();
    heights.clear();
    expect(watching.size, "nothing is watched once all are gone").toBe(0);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("each stands under those before it that show, in the column's order and not the call's", () => {
    const notice = stand("notice");
    const answers = stand("answers", 24);
    expect(drop(answers)).toBe("");
    expect(drop(notice)).toBe("32px");
    const briefing = stand("briefing", 250);
    expect(drop(briefing)).toBe("32px");
    expect(drop(notice)).toBe("290px");
    // A sweep's bar comes in over her answers, and all of them move down for it.
    const sweep = stand("sweep", 48);
    expect([sweep, answers, briefing, notice].map(drop)).toEqual(["", "56px", "88px", "346px"]);
  });

  it("one that does not show takes no room, and its place is free again when it goes", () => {
    const [tasks, answers, notice] = [stand("tasks"), stand("answers", 24), stand("notice")];
    expect(drop(notice)).toBe("32px");
    tall(answers, 0);
    expect(drop(notice)).toBe("");
    tall(tasks, 560);
    expect(drop(notice)).toBe("568px");
    // An answer that comes while her tasks are open would stand under them.
    tall(answers, 300);
    expect([answers, notice].map(drop)).toEqual(["568px", "876px"]);
    tall(tasks, 0);
    expect([answers, notice].map(drop)).toEqual(["", "308px"]);
  });

  it("one taken out leaves nothing behind, and the rest close up", () => {
    const [proposal, answers] = [document.createElement("div"), stand("answers", 24)];
    const off = underSeat(proposal, "proposal");
    tall(proposal, 400);
    expect(drop(answers)).toBe("408px");
    off();
    expect(drop(answers)).toBe("");
    // Its last word comes after it is out: a size the browser had already heard of.
    changed?.([{ target: proposal }]);
    expect(drop(answers)).toBe("");
    expect(proposal.getAttribute("style") ?? "").toBe("");
  });

  it("two of a kind stand one under the other", () => {
    const [first, second, notice] = [
      stand("proposal", 100),
      stand("proposal", 50),
      stand("notice"),
    ];
    expect([first, second, notice].map(drop)).toEqual(["", "108px", "166px"]);
  });

  it("under the pointer a notice does not go up until the pointer leaves it, but makes way down", () => {
    const [answers, notice] = [stand("answers", 300), stand("notice")];
    const matches = vi
      .spyOn(notice, "matches")
      .mockImplementation((selector) => selector === ":hover");
    tall(answers, 24);
    expect(drop(notice)).toBe("308px");
    tall(answers, 420);
    expect(drop(notice)).toBe("428px");
    tall(answers, 24);
    expect(drop(notice)).toBe("428px");
    matches.mockReturnValue(false);
    notice.dispatchEvent(new Event("pointerleave"));
    expect(drop(notice)).toBe("32px");
  });

  it("the one after what the pointer holds stands under where that is", () => {
    const [sweep, answers, notice] = [stand("sweep", 48), stand("answers", 24), stand("notice")];
    vi.spyOn(answers, "matches").mockReturnValue(true);
    tall(sweep, 0);
    expect([answers, notice].map(drop)).toEqual(["56px", "88px"]);
  });

  it("the notice's own size is not watched: it may come from where the notice stands", () => {
    const notice = stand("notice");
    expect(watching.has(notice)).toBe(false);
  });

  it("a page that cannot hear sizes leaves everything where the stylesheet puts it", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const el = document.createElement("div");
    const off = underSeat(el, "answers");
    expect(drop(el)).toBe("");
    off();
  });
});
