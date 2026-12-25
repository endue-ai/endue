// Scenes 8-10: the first task builds a screen that did not exist a second ago, the person names the
// layout and it folds into the dock, and Eris settles into her place left of the talk line.

import { waitForConnection } from "./connection.js";
import { $, button, centre, element, FIRST_RUN, LAYOUTS } from "./director.js";
import { orbScale } from "./fit.js";
import { examplesFor, layoutName, matchExample } from "./flow.js";
import { answer, folder, row, tomorrow, week } from "./panels.js";
import { rise } from "./rise.js";
import { moveAfter } from "./samples.js";
import { EXAMPLES, PLAIN, SAY } from "./script.js";
import { FINISH } from "./setup.js";
import { t } from "./words.js";

const CONVERSE = { permission: "brain:converse" };

/**
 * Scene 8. The person says the task in the talk line, where they will talk to Eris on the desk
 * (ADR 0997); examples sit just above it as chips, and only those whose source is connected are offered.
 */
export function task(d, at) {
  const question = d.say(SAY.work, at, { stay: true });
  const offered = examplesFor(d.state.connections, EXAMPLES);
  let networkWait;
  const start = (value) => {
    const text = value.trim();
    if (!text) return;
    const now = d.timeline.time;
    d.answered();
    $("edge").replaceChildren();
    if (networkWait) networkWait.abort();
    else d.drop(question, now);
    rise(d, text, now);
    // The examples are built from what was connected; anything else needs endue.
    const kind = matchExample(text, offered) ?? "answer";
    if (kind !== "answer" || navigator.onLine) return build(d, kind, text, now);
    networkWait = waitForConnection(d, SAY.offlineTask, () => {
      $("edge").replaceChildren();
      build(d, kind, text, d.timeline.time);
    });
    d.edge(choices, "chip")[0]?.focus();
  };
  const choices = offered.map(({ text }) => ({ label: text, pick: () => start(text) }));
  d.ask(at, {
    question,
    label: t("ask.task.label"),
    placeholder: t("ask.task.placeholder"),
    answer: start,
    choices,
    choiceKind: "chip",
  });
}

const SCREENS = { tomorrow, folder, week, answer };

/** Points of light leave her outer shell, fly to the canvas and open into panels; Eris steps aside. */
function build(d, kind, text, now) {
  const screen = SCREENS[kind](text);
  d.screen = { kind, text, ...screen };
  $("canvas").replaceChildren(...screen.panels);
  const compose = now + 1500;
  shards(d, screen.panels, compose);
  d.pose("aside", compose + 300);
  screen.panels.forEach((piece, i) => {
    d.move(
      piece,
      [
        { opacity: 0, transform: "scale(0.6)" },
        { opacity: 1, transform: "none" },
      ],
      compose + 700 + i * 200,
      600,
    );
  });
  if (kind === "answer") converse(d, text, screen.body);
  const built = d.say(SAY.built, compose + 1700);
  if (screen.overlap) discord(d, screen, built.out + 300);
  else d.advance(built.out + 600);
}

function shards(d, panels, at) {
  const sphere = centre($("sphere"));
  const rim = 76 * orbScale();
  panels.forEach((piece, p) => {
    const to = centre(piece);
    for (let i = 0; i < 3; i++) {
      const angle = ((-60 + p * 40 + i * 25) * Math.PI) / 180;
      const x = Math.round(sphere.x + rim * Math.cos(angle));
      const y = Math.round(sphere.y + rim * Math.sin(angle));
      const shard = element("div", "shard loose");
      Object.assign(shard.style, { left: `${x - 3}px`, top: `${y - 3}px` });
      $("root").append(shard);
      d.move(
        shard,
        [
          { opacity: 1, transform: "none" },
          { offset: 0.8, opacity: 1 },
          {
            opacity: 0,
            transform: `translate(${to.x - x}px, ${to.y - y}px) scale(${2 + i})`,
          },
        ],
        at + i * 80,
        800,
      );
      d.timeline.at(at + 1000, () => shard.remove());
    }
  });
}

/** Anything else goes to the brain; its answer streams into the panel, offline waits are said. */
function converse(d, text, body) {
  let turn = null;
  let notice = null;
  // She thinks, her light sweeping round her, until the answer starts or fails.
  let thinking = true;
  d.orb.think(d.timeline.time);
  const answered = () => {
    if (thinking) d.orb.think(d.timeline.time, false);
    thinking = false;
  };
  d.ctx.bridge.onEvent((event) => {
    if (event.event !== "brain.turn") return;
    const { turnId, kind, text: said } = event.data;
    turn ??= turnId; // Desk sends an app only its own turns
    if (turnId !== turn) return;
    if (kind === "delta" || kind === "error") answered();
    if (kind === "delta") body.textContent += said ?? "";
    if (kind === "offline")
      notice = d.say(said ?? SAY.offline, d.timeline.time, { stay: true, recording: SAY.offline });
    if (kind === "online") d.drop(notice, d.timeline.time);
    if (kind === "error") body.textContent = said ?? t("task.failed");
  });
  d.ctx.bridge
    .call("brain.say", { text, scope: CONVERSE })
    .then((answer) => {
      turn ??= answer.turnId;
    })
    .catch(() => {
      answered();
      body.textContent = t("task.failed");
    });
}

/**
 * Two events overlap: the gold face lifts and Eris asks whether to move one. The answers stand in the
 * card that names the two, where the eye already is, the one she suggests filled (ADR 0997).
 */
function discord(d, screen, at) {
  const [first, second] = screen.overlap;
  const line = d.say(SAY.discord(first.start, second.start), at, {
    stay: true,
    recording: PLAIN.discord,
  });
  d.orb.headsUp(at);
  const card = screen.panels[1];
  const answers = element("div", "desk-btns panel-answers");
  const resolve = (move) => {
    const now = d.timeline.time;
    answers.remove();
    d.drop(line, now);
    d.orb.headsUp(now, false);
    if (move) {
      const moved = moveAfter(second, first);
      Object.assign(second, moved);
      screen.list.querySelector(`[data-title="${second.title}"]`)?.replaceWith(row(moved));
      if (card) d.move(card, [{ opacity: 1 }, { opacity: 0 }], now, 400);
    }
    d.advance(now + 1200);
  };
  d.timeline.at(at + 600, () => {
    answers.append(
      button(t("discord.move", { time: second.start }), "primary", () => resolve(true)),
      button(t("discord.leave"), "quiet", () => resolve(false)),
    );
    (card ?? $("edge")).append(answers);
  });
}

/** The centre of `el` as it is drawn now, in the window's coordinates. */
function drawn(el) {
  const box = el.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Scene 9. The named layout folds into a card in the dock and is kept in the current mode. */
export function layout(d, at) {
  let question = d.say(SAY.keep, at, { stay: true });
  const close = (now) => {
    d.answered();
    $("edge").replaceChildren();
    d.drop(question, now);
  };
  const notNow = () => {
    const now = d.timeline.time;
    close(now);
    fold(d, now, null);
    d.pose("centre", now + 600);
    d.advance(now + 1600);
  };
  const named = (value) => {
    const given = layoutName(value);
    const now = d.timeline.time;
    if (!given) {
      d.drop(question, now);
      question = d.say(SAY.again, now + 200, { stay: true });
      return;
    }
    close(now);
    rise(d, given, now);
    const saved = d.say(SAY.saved(given), now + 1300, { recording: PLAIN.saved });
    fold(d, now + 1600, given);
    void keep(d, given);
    d.pose("centre", saved.out + 300);
    d.advance(saved.out + 1300);
  };
  d.ask(at, {
    question: () => question,
    label: t("ask.layout.label"),
    placeholder: t("ask.layout.placeholder"),
    answer: named,
    choices: [{ label: t("choice.notNow"), pick: notNow }],
    choiceKind: "quiet",
  });
}

/** The screen shrinks into a card that drops into the dock (or just fades, unnamed). */
function fold(d, at, name) {
  const canvas = $("canvas");
  const dock = $("frame").querySelector(".dock");
  d.timeline.at(at, () => {
    const from = drawn(canvas);
    const to = drawn(dock);
    const frames = name
      ? [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(0.1)` },
        ]
      : [{ opacity: 1 }, { opacity: 0 }];
    d.move(canvas, frames, d.timeline.time, 800);
  });
  d.timeline.at(at + 800, () => {
    canvas.replaceChildren();
    if (!name) return;
    const card = element("div", "saved", name);
    dock.append(card);
    d.move(card, [{ opacity: 0 }, { opacity: 1 }], at + 800, 300);
  });
}

/** Saved layouts belong to a mode; the first run's is the default mode, endue. */
async function keep(d, name) {
  const layouts = (await d.load(LAYOUTS)) ?? {};
  const mode = (layouts.endue ?? []).filter((saved) => saved.name !== name);
  mode.push({ name, screen: d.screen?.kind ?? "answer", text: d.screen?.text ?? "" });
  await d.store(LAYOUTS, { ...layouts, endue: mode });
}

/** Scene 10. The orb moves into its place; "Hey Eris" stays two seconds, then follows her there. */
export function outro(d, at) {
  const first = d.say(SAY.tour, at);
  const sphere = $("sphere");
  const slot = $("frame").querySelector(".eris-slot");
  // Her place moves while she speaks: the saved layout joins the dock beside it, which re-centres
  // the dock. So the flight is worked out from what is drawn when it starts, not a scene earlier.
  d.timeline.at(at + 600, () => {
    const now = d.timeline.time;
    // The fitted orb's own scale (fit.js) applies over this transform: the move is divided by it.
    const fitted = orbScale();
    // Her body, 152 px across (orb.js), comes to fill her 40 px place.
    const scale = 38 / 152 / fitted;
    const core = drawn(sphere);
    const body = drawn(sphere.querySelector(".eris-body") ?? sphere);
    const place = drawn(slot);
    // She shrinks about the sphere's centre, so her body keeps that share of its offset from it.
    const dx = (place.x - core.x - (body.x - core.x) * scale) / fitted;
    const dy = (place.y - core.y - (body.y - core.y) * scale) / fitted;
    const into = `translate(${dx}px, ${dy}px) scale(${scale})`;
    d.move(sphere, [{ transform: "none" }, { transform: into }], now, 1200);
    // Her cloud fades as she goes.
    const cloud = sphere.querySelector(".eris-cloud");
    if (cloud) d.move(cloud, [{ opacity: 1 }, { opacity: 0 }], now, 700);
  });
  d.timeline.at(at + 1800, () => slot.classList.add("filled"));
  const heyAt = first.out + 300;
  // "Say my name" only where her name will wake her: with "Start as suggested" kept without it,
  // she says how to reach her instead (ADR 0809). Not yet recorded: her caption alone says it.
  const quiet = d.state.setup && !d.state.setup.hey;
  const last = quiet ? t("quiet.press") : SAY.hey;
  const hey = d.say(last, heyAt, { stay: true, ...(quiet ? { speak: false } : {}) });
  const leave = heyAt + last.length * 55 + 2000;
  d.timeline.at(leave, () => {
    const line = hey.element;
    if (!line) return;
    const here = drawn(line);
    const place = drawn(slot);
    d.move(
      line,
      [
        { opacity: 1, transform: "none" },
        {
          opacity: 0,
          transform: `translate(${place.x - here.x}px, ${place.y - here.y}px) scale(0.1)`,
        },
      ],
      leave,
      700,
    );
  });
  d.timeline.at(leave + 800, async () => {
    await d.store(FIRST_RUN, { done: true, ...d.state });
    // What the person chose to switch on at the end: her name wakes her from now on.
    if (d.state.setup) await d.ctx.commands.run(FINISH).catch(() => {});
    d.finish();
  });
}
