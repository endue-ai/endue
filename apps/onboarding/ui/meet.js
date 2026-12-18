// Scenes 2-4: the greeting, the microphone and the name, plus Skip intro. Scene 5, endue ID, is in
// account.js.

import { buildOrb } from "eris/orb.js";
import { floor } from "./arrival.js";
import { $, element, reduced } from "./director.js";
import { cleanName } from "./flow.js";
import { nameFrom } from "./hear.js";
import { GREETING, greetingWords, MIC, PLAIN, personal, SAY, TIMES } from "./script.js";
import { APPLY, setupCard } from "./setup.js";
import { spoken, t } from "./words.js";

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
      overlap: true,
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
 * Where the desk told what is here (`d.setup`, setup.js), the card of what she would switch on sits
 * under her question and the yes is "Start as suggested": one press for both (ADR 0809).
 */
export function microphone(d, at) {
  const question = d.say(SAY.microphone, at, { stay: true });
  d.timeline.at(at + TIMES.askMic - TIMES.microphone, () => {
    if (d.current !== "microphone") return;
    const open = { question };
    d.asking = open;
    hearing("asking");
    const card = d.setup ? setupCard(d.setup, (all) => relabel(all)) : null;
    if (card) $("formslot").replaceChildren(card.element);
    const [yes, no] = d.edge([
      {
        label: card ? t("setup.start") : MIC.allow,
        pick: () => void allow(d, open, card?.choice()),
      },
      { label: MIC.notNow, pick: () => answered(d, open, false) },
    ]);
    const relabel = (all) => {
      yes.textContent = t(all ? "setup.start" : "setup.startChosen");
    };
    yes.classList.add("primary", "desk-btn-primary");
    no.classList.add("quiet", "desk-btn-quiet");
  });
}

/**
 * Yes: the desk is asked; an answer that does not come at once is waited for, and said so. With the
 * card, the desk keeps what it says too: her name waking her only once the microphone is allowed.
 */
async function allow(d, open, choice) {
  $("edge").replaceChildren();
  $("formslot").replaceChildren();
  d.timeline.at(d.timeline.time + 300, () => {
    if (d.asking === open) $("edge").replaceChildren(element("p", "note", MIC.waiting));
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
  if (choice && d.asking === open) await keep(d, { ...choice, ...(granted ? {} : { hey: false }) });
  answered(d, open, granted);
}

/** The card's choice, as the desk kept it: what the end of the first run says depends on it. */
async function keep(d, choice) {
  let kept = {};
  try {
    kept = (await d.ctx.commands.run(APPLY, choice)) ?? {};
  } catch {
    // A desk that keeps nothing still runs the first run; Settings has every switch.
  }
  d.state.setup = { hey: kept.hey === true };
}

function answered(d, open, granted) {
  if (d.asking !== open) return; // answered already, or Skip intro was pressed meanwhile
  d.asking = null;
  d.voice.cancel();
  $("edge").replaceChildren();
  $("formslot").replaceChildren();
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
 * Scene 4. The name rises into the orb's centre; an empty answer is asked for once more. With the
 * microphone on she listens for it too: "My name is Ada" answers Ada. Her voice never says the name;
 * only the caption shows it.
 */
export function name(d, at) {
  let question = d.say(SAY.ask, at, { stay: true });
  const answer = (value) => {
    const given = cleanName(value);
    const now = d.timeline.time;
    if (!given) {
      d.drop(question, now);
      question = d.say(SAY.again, now + 200, { stay: true });
      const input = $("formslot").querySelector("input");
      if (input) {
        input.value = "";
        input.focus();
      }
      return;
    }
    d.answered();
    d.state.name = given;
    if (d.state.listening) d.orb.listen(now, false);
    d.drop(question, now);
    d.rise(given, now);
    const text = SAY.nice(given);
    d.say(text, now + 1300, {
      words: personal(text, given, now + 1300),
      out: now + 4300,
      recording: PLAIN.nice,
    });
    d.advance(now + 4700);
  };
  d.ask(at, {
    question: () => question,
    label: t("ask.name.label"),
    placeholder: t("ask.name.placeholder"),
    autocomplete: "given-name",
    answer,
    heard: (said) => cleanName(nameFrom(said, spoken())),
  });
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
  // The microphone question is put off to the first conversation, unanswered.
  d.asking = null;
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
