// Scene 6's question, "To be useful, I need to see a little of your world": one card a source along
// the bottom edge, each with its icon, what Eris would see through it and whether it is connected. A
// press connects it, a second takes it back (issue 161, #19); the connectors are not built yet, so a
// chosen card brings in sample data (samples.js), and the note under the cards says so. What was
// chosen is told to the desk as the person's answer (setup.js `sourcesOf`, ADR 0998). Under the
// cards the person can search this computer for more files and folders to connect (find.js).
import { connect } from "./desk.js";
import { $, button, centre, element } from "./director.js";
import { finder, mark, state } from "./find.js";
import { icon } from "./icons.js";
import { SAY, SOURCES } from "./script.js";
import { APPLY, sourcesOf } from "./setup.js";
import { t } from "./words.js";

/**
 * One source's card: a toggle named by the source, described by what she would see. Its state is the
 * design system's badge, and a chosen card takes the hover surface, as a chosen row does
 * (docs/design-system.md, principle 4).
 */
function card(source, pick) {
  const node = element("button", "desk-btn source");
  node.type = "button";
  node.dataset.source = source.id;
  node.setAttribute("aria-label", source.label);
  node.setAttribute("aria-pressed", "false");
  const about = element("span", "source-about", t(`source.${source.id}.about`));
  about.id = `source-about-${source.id}`;
  node.setAttribute("aria-describedby", about.id);
  const face = element("span", "source-face");
  face.append(icon(source.id, 20));
  const text = element("span", "source-text");
  text.append(element("span", "source-name", source.label), about);
  node.append(face, text, state());
  node.addEventListener("click", () => pick(node));
  return node;
}

/** The cards, the button that ends the question, and the note; `question` is her standing line. */
export function cards(d, question) {
  const done = () => {
    const now = d.timeline.time;
    $("edge").replaceChildren();
    d.drop(question, now);
    // Her question is answered: the desk is told, so it never asks the same again (ADR 0998). A
    // desk that keeps no such answer (a browser, an older desk) asks as it always did.
    void d.ctx.commands.run(APPLY, { sources: sourcesOf(d.state.connections) }).catch(() => {});
    if (d.state.connections.length + d.state.files.length === 0) return d.advance(now + 600);
    const chosen = d.say(SAY.chosen, now + 300);
    d.advance(chosen.out + 300);
  };
  // With nothing chosen the way on is quiet, "Later"; once something is, it is the one filled
  // button and says how many go along (ADR 0997).
  const finished = button(t("choice.later"), "quiet", done);
  const settle = () => {
    const n = d.state.connections.length + d.state.files.length;
    finished.textContent = n > 0 ? t("choice.continue", { n }) : t("choice.later");
    finished.classList.toggle("desk-btn-primary", n > 0);
    finished.classList.toggle("desk-btn-quiet", n === 0);
  };
  const pick = (source) => (pressed) => {
    const chosen = d.state.connections.includes(source.id);
    if (chosen) {
      d.state.connections = d.state.connections.filter((id) => id !== source.id);
      $("frame").querySelector(`.toolbar [data-source="${source.id}"]`)?.remove();
    } else {
      d.state.connections.push(source.id);
      fly(d, pressed);
      connect(d, source.id, d.timeline.time + 600);
    }
    mark(pressed, !chosen);
    settle();
  };
  const list = element("div", "sources");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", t("source.title"));
  const buttons = SOURCES.map((source) => card(source, pick(source)));
  list.append(...buttons);
  const head = element("p", "sources-title", t("source.title"));
  head.setAttribute("aria-hidden", "true");
  const foot = element("div", "sources-foot");
  foot.append(element("p", "desk-hint note", t("source.note")), finished);
  // Beside the usual sources, files and folders found on this computer (find.js).
  $("edge").replaceChildren(head, list, finder(d, settle), foot);
  buttons.forEach((button, i) => {
    d.move(
      button,
      [
        { opacity: 0, transform: "translateY(16px)", filter: "blur(6px)" },
        { opacity: 1, transform: "none", filter: "blur(0px)" },
      ],
      d.timeline.time + i * 90,
      520,
    );
  });
  buttons[0]?.focus();
}

/** A chosen card sends a copy of its icon into the rail, where its source shows as connected. */
function fly(d, button) {
  const from = centre(button.querySelector(".source-face") ?? button);
  const to = centre($("frame").querySelector(".toolbar"));
  const ghost = element("div", "ghost");
  ghost.append(icon(button.dataset.source ?? "", 20));
  Object.assign(ghost.style, { left: `${from.x}px`, top: `${from.y}px` });
  $("root").append(ghost);
  const now = d.timeline.time;
  d.move(
    ghost,
    [
      { opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
      {
        opacity: 0,
        transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(0.6)`,
      },
    ],
    now,
    600,
  );
  d.timeline.at(now + 700, () => ghost.remove());
}
