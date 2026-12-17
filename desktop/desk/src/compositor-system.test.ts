// @vitest-environment jsdom
// The parts of the desk's system surface (ADR 0160): the page reports each one's box under the id
// the compositor knows (`crates/desk-web/src/sender/system.rs`), in that file's order.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PARTS, systemParts } from "./compositor-system";

const RUST = join(import.meta.dirname, "../../../crates/desk-web/src/sender/system.rs");

/** An element of `className` at a box, as a browser lays it out (jsdom lays nothing out). */
function at(className: string, box: [number, number, number, number], into = document.body) {
  const el = document.createElement("div");
  el.className = className;
  const [x, y, width, height] = box;
  el.getBoundingClientRect = () => ({ x, y, width, height }) as DOMRect;
  into.append(el);
  return el;
}

afterEach(() => document.body.replaceChildren());

describe("the desk's system parts", () => {
  it("are the ones the compositor names, in its order", () => {
    const rust = [...readFileSync(RUST, "utf8").matchAll(/id: "(desk\.[a-z-]+)"/g)].map(
      (m) => m[1],
    );
    expect(PARTS.map(([id]) => id)).toEqual(rust);
  });

  it("report each part the page shows, and none hidden or of no size", () => {
    const system = document.createElement("div");
    system.dataset.layer = "system";
    document.body.append(system);
    at("sidebar", [24, 300, 56, 200], system);
    at("rail", [1200, 60, 56, 300]).hidden = true;
    at("desk-status", [400, 8, 0, 24]);
    at("eris", [656, 40, 128, 138]);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.agents", x: 24, y: 300, width: 56, height: 200 },
      { id: "desk.eris", x: 656, y: 40, width: 128, height: 138 },
    ]);
  });

  it("report each thread between Eris and an agent, and each face beside her, with its own box", () => {
    const eris = at("eris", [656, 40, 128, 138]);
    at("eris-moon-box eris-moon-face", [880, 90, 28, 28], eris);
    at("errand-thread eris-moon-thread", [720, 60, 420, 120], eris);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.eris", x: 656, y: 40, width: 128, height: 138 },
      { id: "desk.eris-flow", x: 880, y: 90, width: 28, height: 28 },
      { id: "desk.eris-flow", x: 720, y: 60, width: 420, height: 120 },
    ]);
  });

  it("report each control the page draws over the dock and the windows, each with its own box", () => {
    // The bottom edge lays its controls out on their own: the footer itself has no height.
    const bottom = document.createElement("footer");
    bottom.className = "bottom";
    bottom.getBoundingClientRect = () => ({ x: 0, y: 800, width: 1280, height: 0 }) as DOMRect;
    document.body.append(bottom);
    at("composer talk-pill", [548, 732, 184, 48], bottom);
    at("running", [760, 744, 0, 0], bottom);
    // The strip under the canvas map, beside the footer: one part, its buttons in it (issue 296).
    const strip = at("map-strip", [1054, 736, 202, 32]);
    at("drawer", [1150, 738, 28, 28], strip).append(
      at("icon-button drawer-button", [1150, 738, 28, 28]),
    );
    at("canvas-reset icon-button", [1226, 738, 28, 28], strip);
    const system = document.createElement("div");
    system.dataset.layer = "system";
    document.body.append(system);
    at("safe-badge", [552, 24, 175, 35], system);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.bottom", x: 548, y: 732, width: 184, height: 48 },
      { id: "desk.canvas", x: 1054, y: 736, width: 202, height: 32 },
      { id: "desk.safe", x: 552, y: 24, width: 175, height: 35 },
      // The talk pill again, above the canvas map (ADR 0555).
      { id: "desk.talk", x: 548, y: 732, width: 184, height: 48 },
    ]);
  });

  it("the talk line is a part above the canvas map, and goes under a modal's scrim with the bottom edge", () => {
    // Moved to the bottom right and open, the pill lies where the map is: the map is drawn over the
    // bars, so the line the person types in is a part of the front (ADR 0555).
    const bottom = document.createElement("footer");
    bottom.className = "bottom";
    document.body.append(bottom);
    at("composer talk-pill is-open is-placed", [560, 700, 640, 96], bottom);
    const pill = { x: 560, y: 700, width: 640, height: 96 };
    expect(systemParts(document).parts).toEqual([
      { id: "desk.bottom", ...pill },
      { id: "desk.talk", ...pill },
    ]);
    // A modal dims the whole desk, the line included: the bottom edge alone draws it, as a bar.
    at("scrim desktops-dialog", [0, 0, 1280, 800]);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.bottom", ...pill },
      { id: "desk.scrim", x: 0, y: 0, width: 1280, height: 800 },
    ]);
  });

  it("what the talk line carries over it is a part too: its chips, her question, and its tray as an overlay", () => {
    // They lie outside the pill's box, over it (ADR 0729): each is drawn above the windows and
    // hears the pointer, and the tray around the list is a floating surface while the list shows.
    const bottom = document.createElement("footer");
    bottom.className = "bottom";
    document.body.append(bottom);
    const line = at("composer talk-pill is-open", [400, 744, 640, 48], bottom);
    const over = at("talk-over", [391, 600, 658, 201], line);
    at("talk-ask", [400, 600, 640, 80], over);
    const tray = at("talk-tray", [391, 688, 658, 113], over);
    at("talk-with", [400, 708, 300, 28], tray);
    const pill = { x: 400, y: 744, width: 640, height: 48 };
    const ask = { x: 400, y: 600, width: 640, height: 80 };
    const chips = { x: 400, y: 708, width: 300, height: 28 };
    expect(systemParts(document).parts).toEqual([
      { id: "desk.bottom", ...pill },
      { id: "desk.bottom", ...ask },
      { id: "desk.bottom", ...chips },
      { id: "desk.talk", ...pill },
      { id: "desk.talk", ...ask },
      { id: "desk.talk", ...chips },
    ]);
    // The list shows: the tray is one of the page's overlays, the list in it another.
    line.setAttribute("data-listed", "");
    at("popover composer-list", [399, 696, 642, 4], tray);
    expect(systemParts(document).parts.filter((p) => p.id === "desk.overlays")).toEqual([
      { id: "desk.overlays", x: 391, y: 688, width: 658, height: 113 },
      { id: "desk.overlays", x: 399, y: 696, width: 642, height: 4 },
    ]);
    // Under a modal's scrim the bottom edge alone draws them, dimmed with the line.
    at("scrim desktops-dialog", [0, 0, 1280, 800]);
    expect(systemParts(document).parts.filter((p) => p.id === "desk.talk")).toEqual([]);
    expect(systemParts(document).parts.filter((p) => p.id === "desk.bottom")).toHaveLength(3);
  });

  it("report the status line, and each of its buttons in a box of its own: they alone hear the pointer", () => {
    // Drawn over a window snapped to the top, the line's text leaves its tools to it (ADR 0201).
    const line = at("desk-status has-actions", [400, 8, 480, 28]);
    at("desk-status-action", [700, 10, 60, 24], line);
    at("desk-status-dismiss", [770, 10, 20, 24], line);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.notices", x: 400, y: 8, width: 480, height: 28 },
      { id: "desk.notice-actions", x: 700, y: 10, width: 60, height: 24 },
      { id: "desk.notice-actions", x: 770, y: 10, width: 20, height: 24 },
    ]);
  });

  it("report the notification centre's control beside the line, and its panel over the windows", () => {
    // The control is a sibling of the line, which re-renders its own children (#307).
    at("desk-status", [600, 8, 200, 28]);
    at("btn btn-xs desk-notify-bell", [804, 8, 40, 28]);
    at("popover desk-notify-centre", [530, 44, 380, 300]);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.notices", x: 600, y: 8, width: 200, height: 28 },
      { id: "desk.notice-actions", x: 804, y: 8, width: 40, height: 28 },
      { id: "desk.overlays", x: 530, y: 44, width: 380, height: 300 },
    ]);
  });

  it("report every overlay the page has open, each with its own box", () => {
    at("popover rail-popover", [900, 300, 280, 180.4]);
    at("tooltip", [40.5, 640, 120, 24]);
    at("popover drawer-panel", [80, 500, 300, 200]).hidden = true;
    // Eris's proposal, the description's panel and the keys' hint are cards over the desk too.
    at("proposal", [360, 72, 560, 300]);
    at("desk-which-key", [360, 600, 560, 120]);
    // The crash report overlaps the map, so it belongs to the front layer.
    at("crash-card", [816, 688, 448, 96]);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.overlays", x: 900, y: 300, width: 280, height: 181 },
      { id: "desk.overlays", x: 40, y: 640, width: 121, height: 24 },
      { id: "desk.overlays", x: 360, y: 72, width: 560, height: 300 },
      { id: "desk.overlays", x: 360, y: 600, width: 560, height: 120 },
      { id: "desk.overlays", x: 816, y: 688, width: 448, height: 96 },
    ]);
  });

  it("report each modal's scrim, which the compositor dims, and its dialog above it", () => {
    // A dialog's scrim over the whole app: the compositor draws it, over every window (#158).
    const scrim = at("scrim desktops-dialog", [0, 0, 1280, 800]);
    at("dialog", [420, 304, 440, 192], scrim);
    // The theme studio docked to the side while it edits dims nothing.
    at("scrim theme-studio-scrim is-editing", [0, 0, 1280, 800]);
    // The description's scrim and its panel.
    at("desk-describe", [0, 0, 1280, 800]).append(at("desk-describe-panel", [320, 200, 640, 300]));
    expect(systemParts(document).parts).toEqual([
      { id: "desk.scrim", x: 0, y: 0, width: 1280, height: 800 },
      { id: "desk.scrim", x: 0, y: 0, width: 1280, height: 800 },
      { id: "desk.overlays", x: 420, y: 304, width: 440, height: 192 },
      { id: "desk.overlays", x: 320, y: 200, width: 640, height: 300 },
    ]);
  });

  it("report the backdrop of a modal dialog over the whole app, and the dialog's own box", () => {
    const settings = document.createElement("dialog");
    settings.className = "desk-settings";
    settings.getBoundingClientRect = () => ({ x: 190, y: 65, width: 900, height: 670 }) as DOMRect;
    document.body.append(settings);
    expect(systemParts(document).parts).toEqual([]);
    // Open as `show()` opens it: no backdrop.
    settings.setAttribute("open", "");
    const box = { id: "desk.settings", x: 190, y: 65, width: 900, height: 670 };
    expect(systemParts(document).parts).toEqual([box]);
    // Modal, as `showModal()` opens it (jsdom has no top layer): its backdrop over the whole app.
    const matches = settings.matches.bind(settings);
    Object.defineProperty(settings, "matches", {
      value: (selector: string) => selector === ":modal" || matches(selector),
    });
    expect(systemParts(document).parts).toEqual([
      { id: "desk.scrim", x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
      box,
    ]);
  });
});

describe("each agent at work", () => {
  /** A face of an agent that looks at `windows`, round or not, at a box in fractional pixels. */
  function face(windows: string, box: [number, number, number, number], round = false) {
    const el = at("agent-float", box);
    el.dataset.linkWindows = windows;
    if (round) el.setAttribute("data-link-round", "");
    return el;
  }

  it("floats on the desk in a profile of its own, each reported with its own box after Eris", () => {
    at("eris", [656, 40, 128, 138]);
    at("agent-float", [40, 200, 64, 64]);
    at("agent-float", [40.5, 280, 64, 64]);
    at("agent-float", [40, 360, 64, 64]).hidden = true;
    expect(systemParts(document).parts).toEqual([
      { id: "desk.eris", x: 656, y: 40, width: 128, height: 138 },
      { id: "desk.floats", x: 40, y: 200, width: 64, height: 64 },
      { id: "desk.floats", x: 40, y: 280, width: 65, height: 64 },
    ]);
  });

  it("reports what a profile carries outside its box, its work's line and its answer, each with its own box", () => {
    // As on the Mac (12-17): the bubble beside a face lay outside the profile's box, so the
    // windows were drawn over it.
    const float = at("agent-float", [40, 200, 96, 76]);
    at("agent-float-gist", [10, 262, 156, 16], float);
    at("btn agent-float-said", [120, 200, 280, 70], float);
    at("btn agent-float-said", [120, 300, 280, 70], float).hidden = true;
    expect(systemParts(document).parts).toEqual([
      { id: "desk.floats", x: 40, y: 200, width: 96, height: 76 },
      { id: "desk.floats", x: 10, y: 262, width: 156, height: 16 },
      { id: "desk.floats", x: 120, y: 200, width: 280, height: 70 },
    ]);
  });

  it("reports each island's card, and the button back from an island, with a box of its own", () => {
    at("island-card", [1104, 84, 240, 180]);
    at("island-card", [1104, 272, 240, 96]);
    at("btn island-home", [88, 84, 72, 24]);
    expect(systemParts(document).parts).toEqual([
      { id: "desk.floats", x: 1104, y: 84, width: 240, height: 180 },
      { id: "desk.floats", x: 1104, y: 272, width: 240, height: 96 },
      { id: "desk.floats", x: 88, y: 84, width: 72, height: 24 },
    ]);
  });

  it("reports a link from its face to each window it looks at, leaving the windows' bounds to the compositor", () => {
    face(" notes  mail ", [100.5, 600.25, 48, 48], true);
    // Eris's figure is a face too, whose box is no circle.
    const eris = at("eris", [656, 40, 128, 138]);
    eris.dataset.linkWindows = "notes";
    const round = { x: 100.5, y: 600.25, w: 48, h: 48 };
    const square = { x: 656, y: 40, w: 128, h: 138 };
    expect(systemParts(document).talkLinks).toEqual([
      { window: "notes", from: round, round: true, lit: true },
      { window: "mail", from: round, round: true, lit: true },
      { window: "notes", from: square, round: false, lit: true },
    ]);
  });

  it("reports no link from a face that is hidden or of no size", () => {
    face("notes", [100, 600, 48, 48], true).hidden = true;
    face("mail", [100, 600, 0, 48]);
    expect(systemParts(document).talkLinks).toEqual([]);
  });

  it("reports no link while no agent looks at a window", () => {
    at("agent-float", [40, 200, 64, 64]);
    face("", [40, 280, 64, 64]);
    expect(systemParts(document).talkLinks).toEqual([]);
  });
});
