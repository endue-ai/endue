// @vitest-environment jsdom
// Overlays one over another (ADR 0160, ADR 0190): one shown later is raised above the others and
// takes the page's focus, which gives its surface the keys; one with the focus that hides gives it
// to the overlay still shown in front, so a permission question answered over the palette leaves
// the keys with the palette. The places are the app's (`pages/remote.ts`).
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOK_MS } from "./frames/settle";
import { remotePages } from "./pages/remote";
import { SurfaceHost } from "./surfaces";

const quiet = { post: () => {}, listen: () => () => {} };

function desk() {
  const container = document.createElement("div");
  document.body.append(container);
  const surfaces = new SurfaceHost(container, () => {}, undefined, remotePages(window, quiet));
  const overlay = (id: string) =>
    surfaces.open({
      id,
      title: id,
      placement: "overlay",
      hidden: true,
      src: `desk-app-surface://main.${id}/`,
    });
  const palette = overlay("desk-palette");
  const question = overlay("endue-permissions");
  const field = document.createElement("input");
  container.append(field);
  const focused = () =>
    document.activeElement?.closest("[data-surface]")?.getAttribute("data-surface");
  return { surfaces, palette, question, field, focused };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("overlays one over another", () => {
  it("a question shown over the palette is in front with the focus", () => {
    const { surfaces, palette, question, focused } = desk();
    surfaces.show("desk-palette", true);
    surfaces.show("endue-permissions", true);
    expect(focused()).toBe("endue-permissions");
    expect(Number(question.style.zIndex)).toBeGreaterThan(Number(palette.style.zIndex));
  });

  it("the question answered, the palette still up has the focus again", () => {
    const { surfaces, focused } = desk();
    surfaces.show("desk-palette", true);
    surfaces.show("endue-permissions", true);
    surfaces.show("endue-permissions", false);
    expect(focused()).toBe("desk-palette");
  });

  it("the palette opened over a question and closed gives the question the focus back", () => {
    const { surfaces, focused } = desk();
    surfaces.show("endue-permissions", true);
    surfaces.show("desk-palette", true);
    expect(focused()).toBe("desk-palette");
    surfaces.show("desk-palette", false);
    expect(focused()).toBe("endue-permissions");
  });

  it("an overlay without the focus that hides takes it from nobody", () => {
    const { surfaces, field, focused } = desk();
    surfaces.show("desk-palette", true);
    surfaces.show("endue-permissions", true);
    field.focus();
    surfaces.show("endue-permissions", false);
    expect(document.activeElement).toBe(field);
    surfaces.show("desk-palette", false);
    expect(document.activeElement).toBe(field);
    expect(focused()).toBeUndefined();
  });

  it("a question answered while a field of the page's own had the keys gives them back to it", () => {
    // The talk line is such a field (ADR 0732): what was typed there waits for the answer.
    const { surfaces, field, focused } = desk();
    field.focus();
    surfaces.show("endue-permissions", true);
    expect(focused()).toBe("endue-permissions");
    surfaces.show("endue-permissions", false);
    expect(document.activeElement).toBe(field);
  });

  it("over the palette, the question answered leaves the keys with the palette, not the field", () => {
    const { surfaces, field, focused } = desk();
    field.focus();
    surfaces.show("desk-palette", true);
    surfaces.show("endue-permissions", true);
    surfaces.show("endue-permissions", false);
    expect(focused()).toBe("desk-palette");
    surfaces.show("desk-palette", false);
    expect(document.activeElement).toBe(field);
  });

  it("the last overlay that hides leaves the focus to the desk", () => {
    const { surfaces, palette } = desk();
    surfaces.show("endue-permissions", true);
    surfaces.show("endue-permissions", false);
    expect(palette.hidden).toBe(true);
    expect(palette.contains(document.activeElement)).toBe(false);
  });
});

describe("an overlay whose page loads again (#932, ADR 0453)", () => {
  it("takes the focus when it shows, though its frame still settles", () => {
    vi.useFakeTimers();
    const container = document.createElement("div");
    document.body.append(container);
    const surfaces = new SurfaceHost(container, () => {});
    const spec = { id: "launcher", title: "Launcher", placement: "overlay", hidden: true } as const;
    const section = surfaces.open({ ...spec, src: "about:blank" });
    const field = document.createElement("input");
    container.append(field);
    field.focus();
    // Asleep since the start, and loaded again for the command that shows it.
    surfaces.unload("launcher", document.createElement("div"));
    surfaces.remount("launcher");
    expect(document.activeElement).toBe(field);
    surfaces.show("launcher", true);
    vi.advanceTimersByTime(LOOK_MS * 2);
    expect(document.activeElement).toBe(section.querySelector("iframe"));
  });
});
