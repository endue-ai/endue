// Scene 6's question, "To be useful, I need to see a little of your world": one card a source along
// the bottom edge, each with its icon, what Eris would see through it and whether it is connected. A
// press connects it, a second takes it back (issue 161, #19); the connectors are not built yet, so a
// chosen card brings in sample data (samples.js), and the note under the cards says so. Under the
// cards the person can search this computer for more files and folders to connect (find.js).
import { connect } from "./desk.js";
import { $, centre, element } from "./director.js";
import { finder } from "./find.js";
import { icon } from "./icons.js";
import { SAY, SOURCES } from "./script.js";
import { t } from "./words.js";

/** One source's card: a toggle named by the source, described by what she would see. */
function card(source, pick) {
  const button = element("button", "desk-btn source");
  button.type = "button";
  button.dataset.source = source.id;
  button.setAttribute("aria-label", source.label);
  button.setAttribute("aria-pressed", "false");
  const about = element("span", "source-about", t(`source.${source.id}.about`));
  about.id = `source-about-${source.id}`;
  button.setAttribute("aria-describedby", about.id);
  const face = element("span", "source-face");
  face.append(icon(source.id, 22));
  const text = element("span", "source-text");
  text.append(element("span", "source-name", source.label), about);
  const state = element("span", "source-state");
  state.append(icon("check", 14), element("span", "source-state-text", t("source.connect")));
  button.append(face, text, state);
  button.addEventListener("click", () => pick(button));
  return button;
}

/** Show a card as connected or not: its state pill says which. */
function mark(button, on) {
  button.setAttribute("aria-pressed", String(on));
  const words = button.querySelector(".source-state-text");
  if (words) words.textContent = t(on ? "source.connected" : "source.connect");
}

/** The cards, the button that ends the question, and the note; `question` is her standing line. */
export function cards(d, question) {
  const done = () => {
    const now = d.timeline.time;
    $("edge").replaceChildren();
    d.drop(question, now);
    if (d.state.connections.length + d.state.files.length === 0) return d.advance(now + 600);
    const chosen = d.say(SAY.chosen, now + 300);
    d.advance(chosen.out + 300);
  };
  const finished = element("button", "desk-btn desk-btn-quiet btn quiet", t("choice.later"));
  const settle = () => {
    const any = d.state.connections.length + d.state.files.length > 0;
    finished.textContent = t(any ? "choice.done" : "choice.later");
  };
  finished.type = "button";
  finished.addEventListener("click", done);
  const pick = (source) => (button) => {
    const chosen = d.state.connections.includes(source.id);
    if (chosen) {
      d.state.connections = d.state.connections.filter((id) => id !== source.id);
      $("frame").querySelector(`.toolbar [data-source="${source.id}"]`)?.remove();
    } else {
      d.state.connections.push(source.id);
      fly(d, button);
      connect(d, source.id, d.timeline.time + 600);
    }
    mark(button, !chosen);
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
  foot.append(element("p", "note", t("source.note")), finished);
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
  ghost.append(icon(button.dataset.source ?? "", 18));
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
