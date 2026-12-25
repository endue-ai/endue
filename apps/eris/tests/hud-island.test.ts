// @vitest-environment jsdom
// Acceptance tests of ADR 0846: the island's page at rest. It is the simplest thing, Eris herself,
// what goes on in a few words while anything does, and a dot for each agent at work and for the
// questions that wait, and it tells the shell how wide and how tall it is. The odd cases: no agent, five, six and hundreds, counts that are no
// counts, the same view again, a colour that is none, a notch and a strip out of bounds. Under
// the pointer and pressed: hud-island-open.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DOTS, mountHud, REST, SAYING } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];
function mounted(language = "en") {
  const sent: Sent[] = [];
  let current = language;
  const words = {
    t: (id: string, params: Record<string, string | number> = {}) =>
      String(catalog(current)[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    load: async (next: string) => {
      current = next;
    },
    language: () => current,
  };
  const hud = mountHud(document, (cmd, args) => sent.push(args ? [cmd, args] : [cmd]), words, {
    frame: (run: () => void) => run(),
  });
  return { hud, sent };
}

const rest = (over: Record<string, unknown> = {}) => ({
  ring: "rest",
  heard: "",
  line: "Eris is resting",
  follow: 0,
  choices: [],
  lang: "en",
  rest: true,
  ...over,
});
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const sizes = (sent: Sent[]) => sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
/** The page laid out `tall`. */
const laidOut = (tall: () => number) =>
  Object.defineProperty(byId("hud"), "offsetHeight", { configurable: true, get: tall });
const dots = () => [...byId("hud-dots").children];
const style = (name: string) => byId("hud").style.getPropertyValue(name);

describe("hud.html at rest: the simplest island (ADR 0846)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("is Eris herself, the dots and what goes on in a few words, and nothing else", () => {
    const { hud, sent } = mounted();
    laidOut(() => 32);
    hud.show(rest({ ring: "working", line: "Codex working", side: { working: 3, waiting: 1 } }));
    const root = byId("hud");
    expect(root.hidden).toBe(false);
    expect(root.hasAttribute("data-rest")).toBe(true);
    expect(root.hasAttribute("data-open")).toBe(false);
    // She is drawn as the desk's talk line draws her: the figure itself, not a ring of CSS.
    const figure = byId("hud-orb").querySelector("svg.talk-orb");
    expect(figure).not.toBeNull();
    expect(figure?.querySelector(".talk-orb-face")).not.toBeNull();
    expect(dots()).toHaveLength(4);
    expect(dots().filter((dot) => dot.className === "ask")).toHaveLength(1);
    expect(byId("hud-now").textContent).toBe("Codex working");
    // No other word shows at rest: no name, no state, no count, no body, no close.
    for (const id of ["hud-name", "hud-state", "hud-agents", "hud-answers", "hud-body"])
      expect(byId(id).hidden, id).toBe(true);
    expect(byId("hud-close").hidden).toBe(true);
    expect(sizes(sent)).toEqual([{ height: 32, width: SAYING }]);
    // Once nothing goes on it is as narrow as ever, without a word.
    hud.show(rest());
    expect(byId("hud-now").hidden).toBe(true);
    expect(sizes(sent).at(-1)).toEqual({ height: 32, width: REST });
    // A press on her is named for assistive technology though no word shows.
    expect(byId("hud-open").getAttribute("aria-label")).toBe(catalog("en")["hud.open"]);
  });

  it("draws a dot for each agent up to five, counts the rest, and one more while a question waits", () => {
    const { hud } = mounted();
    const shown = (working: unknown, waiting: unknown) => {
      hud.show(rest({ side: { working, waiting } }));
      return {
        plain: dots().filter((dot) => dot.className === "").length,
        ask: dots().filter((dot) => dot.className === "ask").length,
        text: byId("hud-dots").textContent,
        hidden: byId("hud-dots").hidden,
      };
    };
    expect(shown(0, 0)).toEqual({ plain: 0, ask: 0, text: "", hidden: true });
    expect(shown(1, 0)).toEqual({ plain: 1, ask: 0, text: "", hidden: false });
    expect(shown(DOTS, 0)).toEqual({ plain: DOTS, ask: 0, text: "", hidden: false });
    expect(shown(DOTS + 1, 0)).toEqual({ plain: DOTS, ask: 0, text: "+1", hidden: false });
    expect(shown(250, 0)).toEqual({ plain: DOTS, ask: 0, text: "+245", hidden: false });
    // Twelve questions are still one dot: it says that one waits, the count is under the pointer.
    expect(shown(0, 12)).toEqual({ plain: 0, ask: 1, text: "", hidden: false });
    expect(shown(7, 3)).toEqual({ plain: DOTS, ask: 1, text: "+2", hidden: false });
    // Counts that are no counts draw nothing: a part, less than none, words, nothing at all.
    expect(shown(2.9, 0.4)).toEqual({ plain: 2, ask: 0, text: "", hidden: false });
    expect(shown(-3, -1)).toEqual({ plain: 0, ask: 0, text: "", hidden: true });
    expect(shown("4", "1")).toEqual({ plain: 0, ask: 0, text: "", hidden: true });
    expect(shown(Number.NaN, Number.POSITIVE_INFINITY).hidden).toBe(true);
    expect(shown(null, undefined).hidden).toBe(true);
    hud.show(rest());
    expect(byId("hud-dots").hidden).toBe(true);
  });

  it("draws the same dots again without piling them up", () => {
    const { hud } = mounted();
    for (let i = 0; i < 4; i++) hud.show(rest({ side: { working: 2, waiting: 1 } }));
    expect(dots()).toHaveLength(3);
    hud.show(rest({ side: { working: 0, waiting: 0 } }));
    expect(dots()).toHaveLength(0);
  });

  it("takes her gold from the desk when it is a colour, and never anything else", () => {
    const { hud } = mounted();
    hud.show(
      rest({ side: { working: 0, waiting: 0, gold: "#e8c98a", deep: " rgb(154, 107, 18) " } }),
    );
    expect(style("--desk-eris")).toBe("#e8c98a");
    expect(style("--desk-eris-gold-deep")).toBe("rgb(154, 107, 18)");
    // No colour the next time: the page's own is back, the old one does not stay.
    hud.show(rest({ side: { working: 0, waiting: 0 } }));
    expect(style("--desk-eris")).toBe("");
    expect(style("--desk-eris-gold-deep")).toBe("");
    for (const bad of ["red; background: url(x)", "var(--x)", "", "#12", 12, null, {}]) {
      hud.show(rest({ side: { working: 0, waiting: 0, gold: bad, deep: bad } }));
      expect(style("--desk-eris"), String(bad)).toBe("");
      expect(style("--desk-eris-gold-deep"), String(bad)).toBe("");
    }
  });

  it("leaves the middle to a notch and is never lower than her drawing needs", () => {
    const { hud, sent } = mounted();
    laidOut(() => 32);
    const hung = (top: unknown) => {
      hud.show(rest({ top }));
      return {
        wide: style("--hud-wide"),
        notch: style("--hud-notch"),
        strip: style("--hud-strip"),
      };
    };
    // No word of the top: the draft's island.
    expect(hung(undefined)).toEqual({ wide: `${REST}px`, notch: "0px", strip: "32px" });
    // A menu bar lower than her drawing, as on a display with no notch: the island keeps 32.
    expect(hung({ strip: 24, notch: 0 }).strip).toBe("32px");
    expect(hung({ strip: 37, notch: 0 }).strip).toBe("37px");
    expect(hung({ strip: 999 }).strip).toBe("48px");
    expect(hung({ strip: null }).strip).toBe("32px");
    expect(hung({ strip: "40" }).strip).toBe("32px");
    expect(hung({ strip: Number.NaN }).strip).toBe("32px");
    // A notch narrower than the island's own middle changes nothing; a wider one widens it, a
    // wing on each side with room for her and for five dots, a count and the dot that waits; one
    // wider than any notch is held.
    expect(hung({ notch: 100 }).wide).toBe(`${REST}px`);
    expect(hung({ notch: 108 }).wide).toBe(`${REST}px`);
    expect(hung({ notch: 109 }).wide).toBe("301px");
    expect(hung({ notch: 200.4 })).toMatchObject({ wide: "393px", notch: "200.4px" });
    expect(hung({ notch: 9999 })).toMatchObject({ wide: "592px", notch: "400px" });
    expect(hung({ notch: -50 })).toMatchObject({ wide: `${REST}px`, notch: "0px" });
    expect(hung({ notch: "wide" }).notch).toBe("0px");
    expect(sizes(sent).at(-1)).toEqual({ height: 32, width: REST });
    expect(sizes(sent)).toContainEqual({ height: 32, width: 592 });
  });
});

describe("hud.css: what the layout holds, which jsdom cannot lay out (ADR 0846)", () => {
  const sheet = (name: string) => readFileSync(join(import.meta.dirname, "../ui", name), "utf8");
  const island = sheet("hud.css");
  const hers = sheet("hud-turn.css");
  const said = sheet("hud-rest.css");
  /** The declarations of the rule whose selector list is exactly `selector`. */
  const rule = (css: string, selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
  };

  it("paints its whole window the notch's black, so nothing shows behind its corners", () => {
    expect(rule(island, "html,\nbody")).toContain("background: #000;");
    expect(rule(island, "html,\nbody")).toContain("overflow: hidden;");
    // The island itself has no surface, border or shadow of its own to end before the window does.
    for (const own of ["background", "border", "box-shadow", "border-radius"])
      expect(rule(island, "#hud"), own).not.toMatch(new RegExp(`\\n\\s*${own}:`));
  });

  it("keeps what is hidden out of sight under the kit's own display rules", () => {
    expect(rule(island, "#hud [hidden],\n#hud[hidden]")).toContain("display: none;");
  });

  it("keeps each wing clear of the notch and lets its words be cut, not spill", () => {
    const wings = rule(island, "#hud-open,\n#hud-side");
    expect(wings).toContain("min-width: 0;");
    expect(wings).toContain("max-width: calc((100% - var(--hud-notch)) / 2);");
    for (const cut of [
      rule(island, "#hud-state,\n#hud-agents"),
      rule(island, "#hud-standing-line"),
      rule(said, "#hud-now"),
      rule(said, "#hud-work .who,\n#hud-work .what,\n#hud-work .now"),
      rule(hers, "#hud-heard,\n#hud-line"),
      rule(hers, "#hud-timers .label,\n#hud-marks .label"),
    ]) {
      expect(cut).toContain("overflow: hidden;");
      expect(cut).toContain("text-overflow: ellipsis;");
    }
    // A flex child is cut only when it may be narrower than its words.
    expect(rule(island, "#hud-standing-line")).toContain("min-width: 0;");
    expect(rule(said, "#hud-now")).toContain("min-width: 0;");
    expect(rule(said, "#hud-field")).toContain("min-width: 0;");
    expect(rule(hers, "#hud-said .words")).toContain("min-width: 0;");
  });

  it("is as wide as the page says and hangs from the middle whatever the window's width", () => {
    const root = rule(island, "#hud");
    expect(root).toContain("width: var(--hud-wide);");
    expect(root).toContain("left: 50%;");
    expect(root).toContain("translate: -50% 0;");
    expect(root).toContain("top: 0;");
  });

  it("moves nothing on its own under reduced motion", () => {
    const still = (css: string) =>
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(still(island)).toContain(".talk-orb g");
    expect(still(island)).toContain("#hud-dots i.ask");
    expect(still(island)).toContain("#hud-body");
    expect(still(island)).toContain("animation: none;");
    expect(still(island)).toContain("transition: none;");
    expect(still(hers)).toContain("#hud-wave i");
    expect(still(hers)).toContain("animation: none;");
  });
});
