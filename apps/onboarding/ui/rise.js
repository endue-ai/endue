// The person's words rise from the talk line into the orb's empty centre and light the core, wherever
// the fitted orb stands and however the stage is posed: what they gave her is seen to reach her.
import { $, centre, element, reduced } from "./director.js";
import { orbScale } from "./fit.js";
import { lineOf } from "./line.js";

/** The longest words that rise whole; longer ones end in an ellipsis. */
const MAX_SHOWN = 40;

/**
 * Where the words start, relative to where they end, in the stage's own measure: the stage may stand
 * aside at half its size (`stood`: its scale and how far it moved), and the words still leave from
 * the line. No DOM, so vitest can test it.
 * @param {{ x: number, y: number }} from the line's centre, in #root's coordinates
 * @param {{ left: number, top: number, width: number }} stage the stage's layout box
 * @param {{ scale: number, dx: number, dy: number }} stood
 * @param {number} top the words' top inside the stage
 */
export function startOf(from, stage, stood, top) {
  return {
    x: Math.round((from.x - (stage.left + stage.width / 2) - stood.dx) / stood.scale),
    y: Math.round((from.y - stage.top - stood.dy) / stood.scale - top - 20),
  };
}

/** `text` rises into the orb from `at`, and her core flashes as it arrives. */
export function rise(d, text, at) {
  const shown = text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN - 3)}...` : text;
  const words = element("div", "user-rise", shown);
  words.setAttribute("aria-hidden", "true");
  const scale = orbScale();
  const stage = $("stage");
  const box = { left: stage.offsetLeft, top: stage.offsetTop, width: stage.offsetWidth };
  // The core's centre is 6 px above the sphere's (soul-text.css), the words' top 20 px above that.
  const top = Math.round($("sphere").offsetTop + 194 - 6 * scale - 20);
  const line = lineOf($("frame"));
  // Before the frame stands there is no line: the words leave from under her, as a form's did.
  const under = { x: box.left + box.width / 2, y: box.top + $("formslot").offsetTop + 20 };
  const { x, y } = startOf(line ? centre(line.form) : under, box, d.stood, top);
  words.style.top = `${top}px`;
  stage.append(words);
  const frames = reduced
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { offset: 0, opacity: 0, transform: `translate(${x}px, ${y}px)` },
        { offset: 0.12, opacity: 1, transform: `translate(${x}px, ${y - 12}px)` },
        {
          offset: 0.7,
          opacity: 0.9,
          filter: "blur(0px)",
          transform: `translate(0px, ${Math.round(40 * scale)}px) scale(0.7)`,
        },
        { offset: 1, opacity: 0, filter: "blur(6px)", transform: "translate(0px, 0px) scale(0.3)" },
      ];
  d.timeline.add(
    words.animate(frames, {
      delay: at,
      duration: reduced ? 300 : 1400,
      easing: "cubic-bezier(.4,0,.2,1)",
      fill: "both",
    }),
  );
  d.orb.flash(at + 1250);
  d.timeline.at(at + 1500, () => words.remove());
}
