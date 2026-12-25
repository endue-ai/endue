// @vitest-environment jsdom
// The hands' HUD (ADR 0510): shown only while the camera tracks, the hand's shape and a sentence
// under the camera's picture, a toast for each gesture that acts, and gesture control end to end
// with it, in English and Korean.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Language } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "../settings";
import { HANDS_ENABLED, resolveBindings } from "./bindings";
import { frame, hand } from "./hand-test";
import { doesText, mountHands, mountHandsHud, ringOf, TOAST_MS } from "./hud";
import type { Look } from "./recognizer";
import type { HandsFrame, HandsHost } from "./types";

const map = resolveBindings([]);
const look = (h = hand("open"), over: Partial<Look> = {}): Look => ({
  hand: h,
  pose: "open",
  pair: false,
  hold: 0,
  ...over,
});

function setup(lang: Language = "en", title = (_: string): string | undefined => undefined) {
  const at = document.createElement("div");
  document.body.append(at);
  let language = lang;
  const hud = mountHandsHud(at, {
    language: () => language,
    title,
    schedule: (draw) => draw(),
  });
  const q = (sel: string) => at.querySelector<HTMLElement>(sel);
  return {
    at,
    hud,
    q,
    text: (sel: string) => q(sel)?.textContent ?? "",
    speak: (l: Language) => {
      language = l;
    },
  };
}

/** A 2D context that keeps what was drawn: jsdom has none. */
function pen() {
  const calls: string[] = [];
  const styles: string[] = [];
  const g = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          calls.push(
            `${name}(${args.map((a) => (typeof a === "number" ? Math.round(a) : a)).join(",")})`,
          );
        },
      set: (_, name: string, value: unknown) => {
        if (name === "strokeStyle") styles.push(String(value));
        return true;
      },
    },
  );
  return { g, calls, styles };
}

let drawn = pen();
beforeEach(() => {
  drawn = pen();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => drawn.g as unknown as CanvasRenderingContext2D,
  );
  document.documentElement.style.setProperty("--desk-success", "green");
  document.documentElement.style.setProperty("--desk-input", "grey");
  document.documentElement.style.setProperty("--desk-primary", "ink");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("mountHandsHud", () => {
  it("shows only while the camera tracks, and says to raise a hand before one is seen", () => {
    const { hud, q, text } = setup();
    expect(q(".hands-hud")?.hidden).toBe(true);
    hud.watch.frame(frame(0, hand("open")), look());
    expect(text(".hands-shape")).toBe("");
    hud.watch.tracking(true);
    expect(text(".hands-shape")).toBe("Hand gestures");
    expect(q(".hands-hud")?.hidden).toBe(false);
    expect(q(".hands-hud")?.getAttribute("aria-label")).toBe("Hand gestures");
    expect(text(".hands-status")).toBe("Raise a hand in front of the camera.");
    hud.watch.tracking(false);
    expect(q(".hands-hud")?.hidden).toBe(true);
  });

  it("names the hand's shape and says what to do, asleep and awake", () => {
    const { hud, text, q } = setup();
    hud.watch.tracking(true);
    hud.watch.frame(frame(0, hand("point")), look(hand("point"), { pose: "point" }));
    expect(text(".hands-shape")).toBe("Pointing");
    expect(text(".hands-status")).toBe("Hold an open palm to start.");
    hud.watch.frame(frame(33, hand("open")), look(hand("open"), { hold: 0.5 }));
    expect(text(".hands-shape")).toBe("Open palm");
    expect(text(".hands-status")).toBe("Keep your palm still.");
    hud.watch.awake(true);
    expect(q(".hands-hud")?.dataset.awake).toBe("true");
    expect(text(".hands-status")).toBe("Gestures are on.");
    hud.watch.frame(frame(66), { hand: undefined, pose: "none", pair: false, hold: 0 });
    expect(text(".hands-status")).toBe("Raise a hand in front of the camera.");
  });

  it("draws the region in the picture, every hand's bones, and the ring while a palm is held", () => {
    const { hud, at } = setup();
    hud.watch.tracking(true);
    // Asleep: the region in the control's edge colour, no hand yet.
    expect(drawn.styles).toEqual(["grey"]);
    expect(drawn.calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(1);
    drawn = pen();
    const right = hand("open", 0.4);
    const left = hand("point", 0.7, 0.45, 0.1, "left");
    hud.watch.frame(frame(0, right, left), look(right, { hold: 0.5 }));
    // Two hands' bones, then the ring's track and its half.
    const arcs = drawn.calls.filter((c) => c.startsWith("arc("));
    expect(arcs.length).toBe(42 + 2);
    expect(drawn.calls.filter((c) => c.startsWith("lineTo"))).toHaveLength(42);
    expect(drawn.styles.at(-1)).toBe("ink");
    // Awake: the region marked as on, and no ring.
    drawn = pen();
    hud.watch.awake(true);
    expect(drawn.styles[0]).toBe("green");
    expect(drawn.calls.filter((c) => c.startsWith("arc(")).length).toBe(42);
    // Sized to the screen's pixels, drawn in CSS pixels.
    const canvas = at.querySelector("canvas");
    expect(canvas?.width).toBe(160 * (window.devicePixelRatio || 1));
    expect(canvas?.getAttribute("aria-hidden")).toBe("true");
  });

  it("a frame that changes no words changes no element: only the canvas is drawn again", async () => {
    const { hud, at } = setup();
    hud.watch.tracking(true);
    hud.watch.frame(frame(0, hand("open")), look(hand("open"), { hold: 0.2 }));
    const seen: MutationRecord[] = [];
    const watcher = new MutationObserver((records) => seen.push(...records));
    watcher.observe(at, { subtree: true, attributes: true, childList: true, characterData: true });
    for (let t = 33; t < 330; t += 33) {
      hud.watch.frame(frame(t, hand("open", 0.5 + t / 3000)), look(hand("open"), { hold: 0.3 }));
    }
    await Promise.resolve();
    watcher.disconnect();
    expect(seen.filter((r) => !(r.target instanceof HTMLCanvasElement))).toEqual([]);
  });

  it("rings a held palm by the hand's size, never too small to see nor past the picture", () => {
    expect(ringOf(hand("open", 0.5, 0.5, 0.2))).toBeGreaterThan(
      ringOf(hand("open", 0.5, 0.5, 0.1)),
    );
    expect(ringOf(hand("open", 0.5, 0.5, 0.01))).toBe(12);
    expect(ringOf(hand("open", 0.5, 0.5, 0.9))).toBe(40);
    expect(ringOf({ side: "right", score: 1, points: [] })).toBe(12);
  });

  it("speaks Korean, and changes language with the desk", () => {
    const { hud, text, speak } = setup("ko");
    hud.watch.tracking(true);
    expect(text(".hands-status")).toBe("카메라 앞에 손을 올리세요.");
    hud.watch.frame(frame(0, hand("pinch")), look(hand("pinch"), { pose: "pinch" }));
    expect(text(".hands-shape")).toBe("집기");
    hud.watch.frame(frame(33, hand("open")), look(hand("open"), { hold: 0.3 }));
    expect(text(".hands-status")).toBe("그대로 멈춰 있으세요.");
    speak("en");
    hud.watch.frame(frame(66, hand("open")), look(hand("open"), { hold: 0.4 }));
    expect(text(".hands-status")).toBe("Keep your palm still.");
  });

  it("a gesture that acts gets a toast with what it did, gone after its time", () => {
    vi.useFakeTimers();
    const { hud, q, text } = setup();
    hud.watch.tracking(true);
    hud.watch.gesture(
      { gesture: "palm-hold", phase: "once" },
      map.get("palm-hold"),
      { awake: true },
      false,
    );
    expect(q(".hands-toast")?.hidden).toBe(false);
    expect(q(".hands-toast")?.getAttribute("role")).toBe("status");
    expect(text(".hands-toast-gesture")).toBe("Hold an open palm");
    expect(text(".hands-toast-does")).toBe("Turn gestures on");
    vi.advanceTimersByTime(TOAST_MS - 100);
    // A second gesture takes its place, and its own time starts.
    hud.watch.gesture(
      { gesture: "pinch", phase: "once", x: 0.5, y: 0.5 },
      map.get("pinch"),
      {},
      true,
    );
    expect(text(".hands-toast-gesture")).toBe("Pinch");
    expect(text(".hands-toast-does")).toBe("Click");
    vi.advanceTimersByTime(TOAST_MS - 100);
    expect(q(".hands-toast")?.hidden).toBe(false);
    vi.advanceTimersByTime(200);
    expect(q(".hands-toast")?.hidden).toBe(true);
  });

  it("asleep, a passing hand's gesture gets no toast; a move never does", () => {
    const { hud, q } = setup();
    hud.watch.tracking(true);
    hud.watch.gesture(
      { gesture: "swipe-left", phase: "once" },
      map.get("swipe-left"),
      undefined,
      false,
    );
    hud.watch.gesture({ gesture: "pinch-drag", phase: "move" }, map.get("pinch-drag"), {}, true);
    expect(q(".hands-toast")?.hidden).toBe(true);
  });

  it("names a command by its title, a fill in the settings' words, and an unbound gesture", () => {
    const { hud, text } = setup("ko", (id) =>
      id === "desk.shell.desktop-previous" ? "이전 데스크톱" : undefined,
    );
    hud.watch.tracking(true);
    hud.watch.gesture(
      { gesture: "swipe-left", phase: "once" },
      map.get("swipe-left"),
      { command: { id: "x" } },
      true,
    );
    expect(text(".hands-toast-gesture")).toBe("왼쪽으로 쓸기");
    expect(text(".hands-toast-does")).toBe("이전 데스크톱");
    hud.watch.gesture(
      { gesture: "drag-edge-left", phase: "once" },
      map.get("drag-edge-left"),
      {},
      true,
    );
    expect(text(".hands-toast-does")).toBe("왼쪽 절반 채우기");
    hud.watch.gesture({ gesture: "circle-cw", phase: "once" }, undefined, undefined, true);
    expect(text(".hands-toast-does")).toBe("지정된 동작 없음");
  });

  it("a command without a title is named by its id; a long one stays in one cut line", () => {
    const long = `desk.${"very-long-command-name-".repeat(8)}end`;
    expect(doesText("en", { gesture: "call", action: long }, () => undefined)).toBe(long);
    expect(doesText("en", { gesture: "call", action: "desk.shell.talk" }, () => "")).toBe(
      "desk.shell.talk",
    );
    const css = readFileSync(join(import.meta.dirname, "hud.css"), "utf8");
    const rule = (sel: string) =>
      css.match(new RegExp(`${sel.replace(".", "\\.")} \\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule(".hands-toast")).toMatch(/max-width: 320px/);
    expect(rule(".hands-toast")).toMatch(/white-space: nowrap/);
    expect(rule(".hands-toast-gesture")).toMatch(/min-width: 0/);
    expect(rule(".hands-toast-gesture")).toMatch(/text-overflow: ellipsis/);
    expect(rule(".hands-shape")).toMatch(/text-overflow: ellipsis/);
    // It shows; it takes no press: a hand moves the pointer through it.
    expect(rule(".hands-hud")).toMatch(/pointer-events: none/);
  });

  it("stops: no frame or gesture after it shows anything, and its toast goes", () => {
    vi.useFakeTimers();
    const { hud, q, text } = setup();
    hud.watch.tracking(true);
    hud.watch.gesture({ gesture: "pinch", phase: "once" }, map.get("pinch"), {}, true);
    hud.watch.tracking(false);
    expect(q(".hands-toast")?.hidden).toBe(true);
    hud.watch.frame(frame(0, hand("point")), look(hand("point"), { pose: "point" }));
    hud.watch.gesture({ gesture: "pinch", phase: "once" }, map.get("pinch"), {}, true);
    expect(q(".hands-hud")?.hidden).toBe(true);
    expect(q(".hands-toast")?.hidden).toBe(true);
    // Started again, it begins afresh: no hand yet.
    hud.watch.tracking(true);
    expect(text(".hands-status")).toBe("Raise a hand in front of the camera.");
    hud.dispose();
    expect(q(".hands-hud")).toBeNull();
  });
});

describe("mountHands", () => {
  function fakeHost() {
    let onFrame: ((f: HandsFrame) => void) | undefined;
    const host: HandsHost = {
      start: vi.fn(async (f) => {
        onFrame = f;
        return { stop: vi.fn(async () => {}) };
      }),
      pointer: vi.fn(async () => {}),
    };
    return { host, send: (f: HandsFrame) => onFrame?.(f) };
  }

  it("shows the HUD while enabled, wakes on a held palm with its toast, and goes when off", async () => {
    const at = document.createElement("div");
    const settings = new Settings();
    const { host, send } = fakeHost();
    const off = mountHands(at, {
      host,
      settings,
      run: vi.fn(),
      notify: vi.fn(),
      language: () => "en",
      title: () => undefined,
    });
    const hud = () => at.querySelector<HTMLElement>(".hands-hud");
    expect(hud()?.hidden).toBe(true);
    settings.set(HANDS_ENABLED, true);
    await vi.waitFor(() => expect(hud()?.hidden).toBe(false));
    for (let t = 0; t < 1300; t += 33) send(frame(t, hand("open")));
    expect(hud()?.dataset.awake).toBe("true");
    expect(at.querySelector(".hands-toast-gesture")?.textContent).toBe("Hold an open palm");
    expect(at.querySelector(".hands-toast-does")?.textContent).toBe("Turn gestures on");
    settings.set(HANDS_ENABLED, false);
    await vi.waitFor(() => expect(hud()?.hidden).toBe(true));
    expect(hud()?.dataset.awake).toBe("false");
    off();
    expect(hud()).toBeNull();
  });
});
