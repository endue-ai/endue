// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { fileDrop } from "./drop";

const zone = () => document.getElementById("zone") as HTMLElement;
const inner = () => document.getElementById("inner") as HTMLElement;
const image = new File(["x"], "그림 1.png", { type: "image/png" });

/** A drag event as a browser sends it; whether the page took it is what it returns. */
function drag(target: HTMLElement, type: string, types: string[], files: File[] = []) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: { types, files, dropEffect: "none" } });
  return !target.dispatchEvent(event);
}

beforeEach(() => {
  document.body.innerHTML = `<div id="zone" class="desk-drop"><p id="inner">Drop here</p></div>`;
});

it("says while files hang over it, and hands them over", () => {
  const take = vi.fn();
  fileDrop(zone(), take);
  expect(drag(zone(), "dragenter", ["Files"])).toBe(true);
  expect(zone().hasAttribute("data-desk-drop")).toBe(true);
  // Onto what is inside it, which leaves the zone itself after it.
  drag(inner(), "dragenter", ["Files"]);
  drag(zone(), "dragleave", ["Files"]);
  expect(zone().hasAttribute("data-desk-drop")).toBe(true);
  expect(drag(inner(), "dragover", ["Files"])).toBe(true);
  expect(drag(inner(), "drop", ["Files"], [image])).toBe(true);
  expect(take).toHaveBeenCalledWith([image]);
  expect(zone().hasAttribute("data-desk-drop")).toBe(false);
  drag(zone(), "dragenter", ["Files"]);
  drag(zone(), "dragleave", ["Files"]);
  expect(zone().hasAttribute("data-desk-drop")).toBe(false);
});

it("lets anything but files pass, and nothing more once it is let go", () => {
  const take = vi.fn();
  const stop = fileDrop(zone(), take);
  for (const type of ["dragenter", "dragover", "dragleave", "drop"])
    expect(drag(zone(), type, ["text/plain"]), type).toBe(false);
  // A folder on some systems comes as files with none in it.
  expect(drag(zone(), "drop", ["Files"])).toBe(true);
  expect(take).not.toHaveBeenCalled();
  drag(zone(), "dragenter", ["Files"]);
  stop();
  expect(zone().hasAttribute("data-desk-drop")).toBe(false);
  expect(drag(zone(), "drop", ["Files"], [image])).toBe(false);
  expect(take).not.toHaveBeenCalled();
});
