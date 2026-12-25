// The parts of the desk's system surface (ADR 0160): what of this page the compositor draws whole in
// its system layer, above every window, each under a stable id (`desk_web::sender::PARTS`, which
// lists the same ids in the order the compositor draws them). The page measures each part's box
// where it shows; one not on the page, hidden or of no size is not reported. The page's overlays
// (its popovers, menus, hover titles, cards and dialog boxes) are one part with a box for each one
// open, so a window's title or a window over another never cuts through them. Every control the
// page draws outside its windows is in a part: one that is not lets the press through to the dock
// or the window under it (#158, #159). A modal's scrim is a part the compositor draws itself, over
// every window, the dock and the canvas map, which the page's own could never dim (ADR 0180):
// `compositor.css` leaves it unpainted here. Each agent at work, Eris or another, reports a link
// from its face to each window it looks at, which the compositor draws under its face (ADR 0460).

/** How a part's elements are reported: the first the selector finds, `every` one each with a box
 * of its own, or each as a modal's `scrim`: its box, or the whole app for a modal dialog's
 * backdrop. */
export type Found = "every" | "scrim";

/** What the talk line carries over it, outside its own box (`talk-over.css`): what goes with the
 * next line, her waiting question, the first week's lines to try (ADR 0811). */
const OVER_TALK = ".talk-pill .talk-with, .talk-pill .talk-ask, .talk-pill .talk-try";

/** A part's id and the element that holds it, found by its root's class. */
export const PARTS: ReadonlyArray<readonly [id: string, selector: string, found?: Found]> = [
  ["desk.profiles", '[data-layer="system"] .modes'],
  ["desk.desktops", '[data-layer="system"] .desktops'],
  ["desk.shortcuts", '[data-layer="system"] .shortcuts'],
  ["desk.agents", '[data-layer="system"] .sidebar'],
  ["desk.account", '[data-layer="system"] .account-bar'],
  ["desk.rail", ".rail"],
  // The bottom edge has no box of its own: each of its controls is placed on its own. What the talk
  // line carries over it lies outside the pill's box: the chips of what goes with the next line and
  // her waiting question are boxes of their own (ADR 0729).
  ["desk.bottom", `footer.bottom > *, ${OVER_TALK}`, "every"],
  // The strip under the canvas map, its Drawer and origin buttons in it, is one part (issue 296).
  ["desk.canvas", ".map-strip"],
  ["desk.safe", '[data-layer="system"] .safe-badge'],
  ["desk.eris", ".eris"],
  // The threads between Eris and the agents she works with, the messages on them and the faces
  // beside her (eris/moon-flow.ts), one box each: drawn over the windows, they hear nothing.
  ["desk.eris-flow", ".eris-moon-thread, .eris-moon-message, .eris-moon-face", "every"],
  // The agents' floating profiles on the desk, one box each: drawn above the windows, they hear the
  // pointer. What a profile carries outside its own box, the line under it of its handed work and
  // the bubble beside it of what it answered, are boxes of their own, so no window cuts through
  // them (ADR 0793). The cards of her work's islands, the button back from one and the one that
  // opens her task panel float the same way (ADR 0800, ADR 0904).
  [
    "desk.floats",
    ".agent-float, .agent-float-gist, .agent-float-said, .island-card, .island-home, .island-tasks",
    "every",
  ],
  // The status line is drawn over the windows but hears nothing, nor do a notice's picture and the
  // pending keys under it, boxes of their own; its buttons do (ADR 0201), and so does the
  // notification centre's control right after it (#307), whose panel is a popover.
  ["desk.notices", ".desk-status, .desk-status-picture, .desk-keys-pending", "every"],
  [
    "desk.notice-actions",
    ".desk-status .desk-status-action, .desk-status .desk-status-dismiss, .desk-status .desk-status-open, .desk-notify-bell",
    "every",
  ],
  // The hands' HUD and a gesture's toast over it (hands/hud.ts, ADR 0510), drawn over the windows
  // while the camera tracks the hands: they hear nothing.
  ["desk.hands", ".hands-hud, .hands-toast", "every"],
  // The theme studio docked to the side while it edits dims nothing (`editor.css`).
  // A sweep's area hears nothing; its bar does (ADR 0296). The windows it selected the compositor
  // rings itself, where it draws them (`picked`, ADR 0565): `compositor.css` hides the page's rings.
  ["desk.sweep-marks", ".sweep-mark", "every"],
  ["desk.sweep", ".sweep-bar"],
  ["desk.scrim", ".scrim:not(.is-editing), .desk-describe, dialog[open]", "scrim"],
  // The talk line, wherever the person moved it, above the canvas map, with what it carries over it:
  // nothing the compositor draws of its own covers what the person types (ADR 0555). The bottom
  // edge holds them too, as a bar.
  ["desk.talk", `.talk-pill, ${OVER_TALK}`, "every"],
  ["desk.settings", "dialog.desk-settings[open]"],
  ["desk.studios", ".theme-studio"],
  [
    "desk.overlays",
    // The talk line's tray is a floating surface while its list shows (ADR 0729), or the panel of
    // a folder's work (ADR 0892).
    '.popover, .tooltip, [role="menu"], .dialog, .proposal, .desk-describe-panel, .desk-which-key, .crash-card, .talk-pill:is([data-listed], [data-work]) .talk-tray',
    "every",
  ],
];

/** One part where the page shows it, in CSS pixels. */
export interface PartReport {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Whether `el` is rendered: on the page, not hidden, not of no size. */
function shown(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest("[hidden]")) return false;
  return el.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

/** Whether a dialog is modal, its backdrop over the whole app; an engine that cannot tell takes
 * an open one for modal, as the desk opens its settings. */
function modal(dialog: Element): boolean {
  try {
    return dialog.matches(":modal");
  } catch {
    return dialog.hasAttribute("open");
  }
}

/** The box `el` is reported with, if it is: a modal dialog's scrim is its backdrop. */
function boxOf(el: HTMLElement, found: Found | undefined): DOMRectReadOnly | undefined {
  if (found === "scrim" && el instanceof HTMLDialogElement) {
    if (!modal(el)) return undefined;
    const win = el.ownerDocument.defaultView;
    return new DOMRect(0, 0, win?.innerWidth ?? 0, win?.innerHeight ?? 0);
  }
  return el.getBoundingClientRect();
}

/**
 * One link of an agent at work to a window it looks at (ADR 0460, continuing ADR 0407): the page
 * supplies its source, the agent's face where it shows (an element `[data-link-windows]` names the
 * windows of), in fractional CSS pixels, and whether that face is `round`; the compositor owns its
 * destination, the window as it draws it.
 */
export interface TalkLinkReport {
  window: string;
  from: { x: number; y: number; w: number; h: number };
  round: boolean;
  lit: boolean;
}

/** Each link from every face the page shows to each window it names, in the document's order. */
function talkLinks(doc: Document): TalkLinkReport[] {
  const links: TalkLinkReport[] = [];
  for (const el of doc.querySelectorAll<HTMLElement>("[data-link-windows]")) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const from = { x: r.x, y: r.y, w: r.width, h: r.height };
    const round = el.hasAttribute("data-link-round");
    for (const window of new Set((el.dataset.linkWindows ?? "").split(/\s+/))) {
      if (window) links.push({ window, from, round, lit: true });
    }
  }
  return links;
}

/** Parts above the canvas map that a modal's scrim dims with the rest: while one is open the page
 * leaves them out, and the bar that holds them too draws them under it (ADR 0555). */
const UNDER_SCRIM = new Set(["desk.talk"]);

/** Report the visible system parts and every agent's links to the windows it looks at. */
export function systemParts(doc: Document) {
  const parts: PartReport[] = [];
  for (const [id, selector, found] of PARTS) {
    if (UNDER_SCRIM.has(id) && parts.some((p) => p.id === "desk.scrim")) continue;
    const all = found
      ? [...doc.querySelectorAll<HTMLElement>(selector)]
      : [doc.querySelector<HTMLElement>(selector)];
    for (const el of all) {
      if (!el || !shown(el)) continue;
      const r = boxOf(el, found);
      if (!r || r.width <= 0 || r.height <= 0) continue;
      // Whole pixels, outward: a part's box never cuts its own edge, and a fraction's jitter is no
      // change.
      const [x, y] = [Math.floor(r.x), Math.floor(r.y)];
      const width = Math.ceil(r.x + r.width) - x;
      const height = Math.ceil(r.y + r.height) - y;
      parts.push({ id, x, y, width, height });
    }
  }
  return { parts, talkLinks: talkLinks(doc) };
}
