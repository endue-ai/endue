// Scenes 6 and 7: the desk's frame switches on piece by piece, as the shell draws it, the person
// chooses what Eris may look at (sources.js), and endue's agents join the left bar. The folder
// picker and the connectors are not connected yet, so a chosen card connects to sample data.

import { AGENT, boot, total } from "./boot.js";
import { $, element } from "./director.js";
import { icon } from "./icons.js";
import { CALENDAR, findOverlap } from "./samples.js";
import { AGENT_SAY, AGENTS, SAY, SOURCES } from "./script.js";
import { cards } from "./sources.js";
import { t } from "./words.js";

/**
 * The frame, in the order it switches on: each piece comes in at its own place from the edge it
 * stands on (`from`), `step` ms after the piece before. The desktops' buttons follow one at a time
 * once their box is there (`landed`).
 */
const PIECES = [
  { find: ".mode", from: "top", step: 0 },
  { find: ".desktops", from: "top", step: 260 },
  { find: '.desktops [data-desktop="1"]', landed: true },
  { find: '.desktops [data-desktop="2"]', step: 120 },
  { find: '.desktops [data-desktop="3"]', step: 120 },
  { find: ".bar", from: "left", step: 320 },
  { find: ".toolbar", from: "right", step: 260 },
  { find: ".dock", from: "bottom", step: 260 },
];

/** A tool button of the frame: an icon in a rounded square, as the shell's bars have them. */
const tool = (name) => {
  const node = element("i", "tool");
  node.append(icon(name));
  return node;
};

/** The left bar: search and new, Eris's place, then the agents as they join. */
function sidebar() {
  const bar = element("div", "bar");
  const tools = element("div", "bar-group");
  tools.append(tool("search"), tool("plus"));
  bar.append(tools, element("hr", "bar-rule"), element("div", "slot eris-slot"));
  return bar;
}

/** The right rail: what Eris sees, links, apps and the microphone; connected sources come below. */
function rail() {
  const toolbar = element("div", "toolbar");
  const tools = element("div", "bar-group");
  tools.append(tool("eye"), tool("link"), tool("box"), tool("mic"));
  toolbar.append(tools, element("hr", "bar-rule"));
  return toolbar;
}

/** The bottom: the line to talk to Eris, as the shell's, and the layouts kept beside it. */
function dock() {
  const box = element("div", "dock");
  const talk = element("div", "talk");
  talk.append(element("i", "talk-orb"), element("span", "talk-text", t("frame.talk")));
  const keys = element("i", "talk-keys", "⌥ Space");
  talk.append(keys);
  box.append(talk);
  return box;
}

/**
 * Build the frame: mode, virtual desktops, the left bar with Eris's place, the right rail, the talk
 * line. It switches on piece by piece from `at` (instant: it simply stands); returns when the last
 * piece is in.
 */
export function buildFrame(d, at, { instant = false } = {}) {
  const frame = $("frame");
  const mode = element("div", "mode");
  mode.append(icon("sun", 14), "endue");
  const desktops = element("div", "desktops");
  for (const n of ["1", "2", "3"]) {
    const button = element("span", n === "1" ? "on" : "", n);
    button.dataset.desktop = n;
    button.append(element("i", "mini"));
    desktops.append(button);
  }
  frame.replaceChildren(mode, desktops, sidebar(), rail(), dock());
  if (instant) return at;
  let when = at;
  let lands = at;
  let end = at;
  for (const piece of PIECES) {
    when = piece.landed ? lands : when + piece.step;
    lands = boot(d, frame.querySelector(piece.find), when, { from: piece.from });
    end = Math.max(end, lands);
  }
  return end;
}

/** A connected source in the rail: its icon, a dot that says it is live, and its name. */
export function connect(d, id, at) {
  const source = SOURCES.find((s) => s.id === id);
  const chip = element("div", "chip");
  chip.dataset.source = id;
  const face = element("i", "chip-face");
  face.append(icon(id, 16));
  chip.append(face, element("span", "chip-name", source?.label ?? id));
  $("frame").querySelector(".toolbar").append(chip);
  d.move(
    chip,
    [
      { opacity: 0, transform: "scale(0.6)", filter: "blur(4px)" },
      { opacity: 1, transform: "none", filter: "blur(0px)" },
    ],
    at,
    420,
  );
}

/** Scene 6: the frame switches on while Eris says what the desk is, then she asks what to look at. */
export function desk(d, at) {
  const booted = buildFrame(d, at);
  // The floor of her arrival sinks back once the desk stands on it.
  d.timeline.at(booted, () => $("space").querySelector(".floor")?.classList.add("faded"));
  const first = d.say(SAY.desk, at + 200);
  // She asks once the frame is on: the cards come up along an edge that is already there.
  const question = d.say(SAY.world, Math.max(first.out + 300, booted + 200), { stay: true });
  d.timeline.at(Math.max(first.out + 1300, booted + 1200), () => cards(d, question));
}

/** How long an agent takes from the middle of the screen to its circle in the bar. */
export const JOIN = total(AGENT);

/** Put an agent's circle in the left bar: forming in the middle of the screen first, or already there. */
export function placeAgent(d, agent, at, { instant = false, dim = false } = {}) {
  const bar = $("frame").querySelector(".bar");
  const slot = element("div", `slot agent${dim ? " dim" : ""}`);
  slot.dataset.agent = agent.id;
  slot.style.setProperty("--agent", agent.color);
  slot.append(element("span", "initial", agent.name.slice(0, 1)), element("div", "say"));
  bar.append(slot);
  if (instant) return slot;
  boot(d, slot, at, { opacity: dim ? 0.45 : 1, color: agent.color, times: AGENT, from: "left" });
  return slot;
}

/** Scene 7: Tin and Seed join and say one line each next to their circle; Muse waits, dim. */
export function agents(d, at) {
  const first = d.say(SAY.team, at);
  const stopped = { now: false };
  const overlap = Boolean(findOverlap(CALENDAR.events));
  const calendar = d.state.connections.includes("calendar");
  let next = first.out + 600;
  const placed = new Set();
  const join = (agent, when) => {
    d.timeline.at(when, () => {
      if (stopped.now) return;
      placed.add(agent.id);
      const slot = placeAgent(d, agent, when, { dim: !agent.speaks });
      if (!agent.speaks) return;
      const text = AGENT_SAY[agent.id](calendar, overlap);
      d.say(text, when + JOIN, { into: slot.querySelector(".say"), who: agent.name, speak: false });
    });
  };
  for (const agent of AGENTS) {
    join(agent, next);
    next += agent.speaks ? JOIN + 2700 : JOIN;
  }
  d.timeline.at(at, () => {
    d.edge(
      [{ label: t("choice.later"), pick: () => later(d, stopped, placed, first.out) }],
      "btn quiet",
    );
  });
  d.timeline.at(next + 200, () => {
    if (stopped.now) return;
    stopped.now = true;
    $("edge").replaceChildren();
    const waiting = d.say(SAY.waiting, d.timeline.time);
    d.advance(waiting.out + 300);
  });
}

/** "Later": the agents who have not joined yet take their places dim, and Eris moves on. */
function later(d, stopped, placed, teamOut) {
  if (stopped.now) return;
  stopped.now = true;
  const now = d.timeline.time;
  $("edge").replaceChildren();
  // One after another, so two never stand in the middle on top of each other.
  AGENTS.filter((agent) => !placed.has(agent.id)).forEach((agent, i) => {
    placeAgent(d, agent, now + i * 500, { dim: true });
  });
  // One line at a time: if Eris is still saying she brings in the team, this comes after it.
  const line = d.say(SAY.edge, Math.max(now + 300, teamOut + 300));
  d.advance(line.out + 300);
}
