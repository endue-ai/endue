// Scenes 2-3: the greeting, the microphone and what she switches on, plus Skip intro. Scene 5, endue
// ID, is in account.js. The person's name is not asked: endue ID gives it once they sign in.

import { buildOrb } from "eris/orb.js";
import { floor } from "./arrival.js";
import { $, element, reduced } from "./director.js";
import { GREETING, greetingWords, MIC, SAY, TIMES } from "./script.js";
import { APPLY, noneOf, setupCard } from "./setup.js";
import { t } from "./words.js";

/** Scene 2 from `shift`: three lines, her name's letters in gold, the arrival pushing them back. */
export function greeting(d, shift) {
  d.timeline.at(TIMES.greeting + shift, () => d.scene("greeting"));
  const last = GREETING[GREETING.length - 1];
  d.orb.turn(TIMES.greeting + shift, last.out - TIMES.greeting);
  for (const line of GREETING) {
    const shifted = { ...line, at: line.at + shift, out: line.out + shift };
    const words = greetingWords(shifted);
    d.say(words.map((w) => w.t).join(" "), words[0].cap ?? words[0].at, {
      words,
      out: shifted.out,
      // The caption spells her name; her voice never says the letters.
      recording: line.plain ? t(line.plain) : undefined,
    });
  }
  d.orb.shrink(last.at + shift);
  d.go("microphone", TIMES.microphone + shift);
}

/** Whether she listens (page, tests): `asking` while the question is open, then `on` or `off`. */
const hearing = (value) => {
  document.documentElement.dataset.microphone = value;
};

/**
 * Scene 3. Eris asks, and the person answers on the edge: she listens only after a yes that the desk
 * allows too (issue 161, finding 9: a built-in holds `audio:capture` from its manifest, so the desk's
 * answer alone is nobody's yes). While the question is open she says nothing; if the desk asks the
 * person in turn, she says she waits for that approval. Not now, or a refusal, switches her to typing.
 * The question is about the microphone alone: what she would switch on is the next one (`setup`,
 * ADR 0997), so no answer here throws a choice of that card away.
 */
export function microphone(d, at) {
  const question = d.say(SAY.microphone, at, { stay: true });
  d.timeline.at(at + TIMES.askMic - TIMES.microphone, () => {
    if (d.current !== "microphone") return;
    const open = { question };
    d.asking = open;
    hearing("asking");
    d.edge([
      { label: MIC.allow, pick: () => void allow(d, open), kind: "primary" },
      { label: MIC.notNow, pick: () => answered(d, open, false), kind: "quiet" },
    ]);
  });
}

/** Yes: the desk is asked; an answer that does not come at once is waited for, and said so. */
async function allow(d, open) {
  $("edge").replaceChildren();
  d.timeline.at(d.timeline.time + 300, () => {
    if (d.asking === open) $("edge").replaceChildren(element("p", "desk-hint note", MIC.waiting));
  });
  let granted = false;
  try {
    const answer = await d.ctx.bridge.call("perm.request", {
      permission: { permission: "audio:capture" },
      reason: MIC.reason,
    });
    granted = answer.granted;
  } catch {
    granted = false;
  }
  answered(d, open, granted);
}

function answered(d, open, granted) {
  if (d.asking !== open) return; // answered already, or Skip intro was pressed meanwhile
  d.asking = null;
  d.voice.cancel();
  $("edge").replaceChildren();
  const now = d.timeline.time;
  d.drop(open.question, now);
  d.state.listening = granted;
  d.state.micAsked = true;
  hearing(granted ? "on" : "off");
  if (granted) d.orb.listen(now);
  d.say(granted ? SAY.listening : SAY.typing, now + 300, { out: now + 2300 });
  d.advance(now + 2600);
}

/**
 * Scene 3b. What this computer has and what she would switch on (`setup.js`, ADR 0809), as a question
 * of its own: "Start as suggested" keeps the card as it stands, "Switch nothing on" keeps every
 * switch off, and either is kept by the desk (`desk.setup.apply`), so the end of the first run and
 * the desk after it do what the person chose here and nothing else. Her name wakes her only where
 * the microphone was allowed. A desk that tells nothing of itself (a browser, an older desk) has no
 * card, and the scene passes.
 */
export function setup(d, at) {
  const open = { question: null };
  d.choosing = open;
  d.timeline.at(at, async () => {
    // The desk's answer about this computer, asked for as she arrived (main.js).
    await d.surveyed;
    if (d.choosing !== open || d.current !== "setup") return;
    const found = d.setup;
    const now = d.timeline.time;
    if (!found) {
      d.choosing = null;
      return d.advance(now);
    }
    open.question = d.say(SAY.setup, now, { stay: true });
    d.timeline.at(now + 600, () => {
      if (d.choosing !== open) return;
      const card = setupCard(found, { hey: d.state.listening }, (all) => relabel(all));
      $("formslot").replaceChildren(card.element);
      const [yes] = d.edge([
        {
          label: t("setup.start"),
          kind: "primary",
          pick: () => void chosen(d, open, card.choice()),
        },
        {
          label: t("setup.none"),
          kind: "quiet",
          pick: () => void chosen(d, open, noneOf(card.choice())),
        },
      ]);
      const relabel = (all) => {
        yes.textContent = t(all ? "setup.start" : "setup.startChosen");
      };
    });
  });
}

/** The card's choice, as the desk kept it: what the end of the first run says depends on it. */
async function chosen(d, open, choice) {
  if (d.choosing !== open) return;
  d.choosing = null;
  $("edge").replaceChildren();
  $("formslot").replaceChildren();
  let kept = {};
  try {
    kept = (await d.ctx.commands.run(APPLY, choice)) ?? {};
  } catch {
    // A desk that keeps nothing still runs the first run; Settings has every switch.
  }
  d.state.setup = { hey: kept.hey === true };
  const now = d.timeline.time;
  d.drop(open.question, now);
  d.advance(now + 600);
}

/** Skip intro: no arrival or greeting; the orb is already assembled and sign-in comes next. */
export function skip(d) {
  const now = d.timeline.time;
  d.timeline.clear();
  d.voice.cancel();
  d.sound.stop();
  $("cap").replaceChildren();
  $("space").replaceChildren();
  $("skip").hidden = true;
  $("edge").replaceChildren();
  d.answered();
  // The microphone question and the card are put off to the first conversation, unanswered.
  d.asking = null;
  d.choosing = null;
  delete document.documentElement.dataset.microphone;
  d.scene("sign-in"); // "Fine. I'll be brief." already belongs to the sign-in
  d.state.skipped = true;
  d.orb = buildOrb(document, d.timeline, $("sphere"), { reduced, assembled: true });
  if (!reduced) floor(d, { instant: true });
  const brief = d.say(SAY.brief, now + 200, { out: now + 1700 });
  d.go("sign-in", brief.out + 300);
}

export function showSkip(d) {
  const skipBox = $("skip");
  skipBox.hidden = false;
  d.timeline.add(
    skipBox.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay: TIMES.skipVisible,
      duration: 400,
      fill: "both",
    }),
  );
  skipBox.querySelector("button").addEventListener("click", () => skip(d), { once: true });
}
