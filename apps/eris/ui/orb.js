// The Eris orb of the first run: her body as the shell draws her (ADR 0570), three shells of dots in
// a voice cloud, from vendor/figure.js, shown 1.55 times her box's size in a 360x388 sphere and assembled on a
// timeline: a spark where the beam lands, the shells opening out of it, her cloud settling.
import { mountBody } from "./vendor/figure.js";

const EASE = "cubic-bezier(.2,.7,.2,1)";
/** How many times her 128x138 box she is shown, so her cloud stays inside the sphere; her canvases
 * draw that fine. */
export const SCALE = 1.55;

// Assembly timings (ms). `quick` is the second-run version, done in 1.2 s. `arrival` is the end of the
// first run's scene 1: the spark forms where the beam lands and her shells open out of it.
const FULL = { spark: [200, 900], body: [600, 1700] };
const QUICK = { spark: [0, 500], body: [150, 900] };
const ARRIVAL = { spark: [400, 1100], body: [1300, 1500] };

/** The body each sphere holds, so a rebuilt orb (Skip intro, resume) stops the one it replaces. */
const bodies = new WeakMap();

function el(doc, tag, className) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  return node;
}

/**
 * Build the orb into `container` and add its animations to `timeline`, starting at `at`.
 * Options: quick, arrival, reduced, assembled (start finished). Returns what the scenes do with her.
 */
export function buildOrb(doc, timeline, container, options = {}) {
  const { quick = false, arrival = false, reduced = false } = options;
  const at = options.assembled ? -10000 : (options.at ?? 0);
  const plan = quick ? QUICK : arrival ? ARRIVAL : FULL;
  bodies.get(container)?.();
  container.replaceChildren();
  container.dataset.motion = reduced ? "none" : "full";

  const body = mountBody({ resolution: SCALE, reduced });
  // Her colours are the desk's tokens, which reach the page after it opens and change with the theme.
  const root = doc.documentElement;
  const theme = new MutationObserver(() => body.restyle());
  theme.observe(root, {
    attributes: true,
    attributeFilter: ["style", "data-scheme", "data-contrast"],
  });
  bodies.set(container, () => {
    theme.disconnect();
    body.dispose();
  });
  const float = el(doc, "div", "float");
  const figure = el(doc, "div", "figure");
  const assemble = el(doc, "div", "assemble");
  assemble.append(body.el);
  figure.append(assemble);
  const spark = el(doc, "div", "spark");
  const flash = el(doc, "div", "flash");
  float.append(figure, spark);
  container.append(float, flash);
  flash.style.opacity = "0";

  const play = (node, frames, delay, duration, extra = {}) =>
    timeline.add(
      node.animate(frames, { delay: at + delay, duration, easing: EASE, fill: "both", ...extra }),
    );

  if (reduced) {
    play(assemble, [{ opacity: 0 }, { opacity: 1 }], 0, 200);
    play(spark, [{ opacity: 0 }, { opacity: 0 }], 0, 200);
  } else {
    const [sparkAt, sparkFor] = plan.spark;
    const [bodyAt, bodyFor] = plan.body;
    play(
      spark,
      [
        { offset: 0, opacity: 0, transform: "scale(0.1)" },
        { offset: 0.45, opacity: 1, transform: "scale(0.5)" },
        { offset: 1, opacity: 0, transform: "scale(1.6)" },
      ],
      sparkAt,
      sparkFor + bodyFor * 0.6,
    );
    play(
      assemble,
      [
        { opacity: 0, filter: "blur(10px)", transform: "scale(0.18)" },
        { offset: 0.55, opacity: 1, filter: "blur(2px)", transform: "scale(1.04)" },
        { opacity: 1, filter: "blur(0px)", transform: "none" },
      ],
      bodyAt,
      bodyFor,
    );
  }

  // "forwards", not "both": a later animation filling backwards would undo the assembly before it starts.
  const once = (node, frames, from, duration, easing = EASE) =>
    timeline.add(
      node.animate(frames, {
        delay: from,
        duration: reduced ? 0 : duration,
        easing,
        fill: "forwards",
      }),
    );
  // Thinking and a heads-up pass: when they end she goes back to listening if she was.
  let listening = false;
  const state = (from, name) => timeline.at?.(from, () => body.set(name));
  const settled = () => (listening ? "listening" : "idle");

  return {
    body,
    /** She listens: her cloud draws in and waits for the person's voice. */
    listen(from, on = true) {
      listening = on;
      state(from, settled());
    },
    /** While she works out an answer her light sweeps round her. */
    think(from, on = true) {
      state(from, on ? "thinking" : settled());
    },
    /** While she speaks she slowly turns towards the person (scene 2). */
    turn(from, duration) {
      once(figure, [{ rotate: "0deg" }, { rotate: "-9deg" }], from, duration, "ease-in-out");
    },
    /** "Small, I know.": the whole orb shrinks a little and comes back. */
    shrink(from) {
      const frames = [{ transform: "none" }, { transform: "scale(0.94)" }, { transform: "none" }];
      once(container, frames, from, 900, "ease-in-out");
    },
    /** A warning: she draws herself in its colour; `on = false` settles her back. */
    headsUp(from, on = true) {
      state(from, on ? "heads-up" : settled());
      if (on && !reduced)
        timeline.add(
          container.animate(
            [
              { translate: "0" },
              { translate: ".8px" },
              { translate: "-.55px" },
              { translate: "0" },
            ],
            { delay: from, duration: 350 },
          ),
        );
    },
    /** Her voice leaves her core once a syllable of `text`, from now. */
    speak(text, msPerChar) {
      body.speak(text, msPerChar);
    },
    /**
     * One of her recordings plays from now: her body moves with it as the shell's moves with her
     * voice, a pulse a syllable and her rings with its loudness (`clip` from the recording's times).
     */
    say(clip, frameMs) {
      body.say(clip.pulses, clip.level, frameMs);
    },
    /** Her recording stopped early. */
    hush() {
      body.hush();
    },
    /** The person's voice comes in through her cloud: 0 silent, 1 near. */
    hear(level) {
      body.hear(level);
    },
    /** The core lights up once as words are absorbed. */
    flash(from) {
      timeline.add(
        flash.animate(
          [
            { offset: 0, opacity: 0, transform: "scale(0.6)" },
            { offset: 0.4, opacity: 0.9, transform: "scale(1)" },
            { offset: 1, opacity: 0, transform: "scale(1.3)" },
          ],
          { delay: from, duration: reduced ? 200 : 1000, easing: "ease-out", fill: "both" },
        ),
      );
    },
  };
}
