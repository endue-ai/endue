// The first run (docs/ko/first-run-scenario.md), scenes 1-10 on an overlay, which closes itself when
// it is done. A finished first run only greets by the hour next time; an interrupted one picks up at
// the scene it stopped in, without the arrival.
import { defineUiApp } from "@endue-ai/app-sdk";
import { buildOrb } from "eris/orb.js";
import { signIn } from "./account.js";
import { arrival, floor } from "./arrival.js";
import { agents, buildFrame, connect, desk, placeAgent } from "./desk.js";
import { $, Director, FIRST_RUN, reduced } from "./director.js";
import { connectFile } from "./find.js";
import { resumeAt, standing } from "./flow.js";
import { greeting, microphone, setup, showSkip } from "./meet.js";
import { AGENTS, SAY, TIMES } from "./script.js";
import { survey } from "./setup.js";
import { ACCOUNT } from "./sign-in.js";
import { hey } from "./wake.js";
import { setWords, t } from "./words.js";
import { layout, outro, task } from "./work.js";

/** The longest name she greets by, as the desk's own account bar cuts it. */
const MAX_NAME = 24;

const SCENES = { microphone, setup, hey, "sign-in": signIn, desk, agents, task, layout, outro };

function firstRun(d) {
  d.scene("arrival");
  const shift = arrival(d);
  d.timeline.at(TIMES.skipVisible, () => showSkip(d));
  greeting(d, shift);
}

/**
 * Whom a finished first run greets: the first run asks no name (ADR 0997), so it is the endue ID's
 * once the person has signed in. A name an older first run kept still stands; with neither she
 * greets by the hour alone.
 */
async function greeted(d, saved) {
  if (typeof saved.name === "string" && saved.name.trim()) return saved.name.trim();
  try {
    const account = await d.ctx.bridge.call("account.status", { scope: ACCOUNT });
    const name = account.state === "signed-in" ? account.profile?.displayName : "";
    return typeof name === "string" ? name.trim().slice(0, MAX_NAME) : "";
  } catch {
    return ""; // a desk without endue ID
  }
}

async function welcomeBack(d, saved) {
  d.scene("welcome-back");
  d.orb = buildOrb(document, d.timeline, $("sphere"), { reduced, quick: true });
  const name = await greeted(d, saved);
  const hour = new Date().getHours();
  const at = Math.max(1200, d.timeline.time);
  d.say(SAY.welcome(hour, name), at, { stay: true, recording: SAY.welcome(hour, null) });
  d.timeline.at(at + 3000, () => d.finish());
}

/** A quick assembly, the desk as far as it was built, "Where were we?", and the scene it stopped in. */
function resume(d, saved) {
  d.scene("resume");
  const { done: _done, scene, ...state } = saved;
  Object.assign(d.state, state);
  d.orb = buildOrb(document, d.timeline, $("sphere"), { reduced, quick: true });
  if (!reduced) floor(d, { instant: true });
  const built = standing(scene, d.state);
  if (built.frame) {
    buildFrame(d, 0, { instant: true });
    for (const id of d.state.connections) connect(d, id, 0);
    for (const file of d.state.files ?? []) connectFile(d, file, 0);
  }
  if (built.agents) {
    for (const agent of AGENTS) placeAgent(d, agent, 0, { instant: true, dim: !agent.speaks });
  }
  if (d.state.listening) d.orb.listen(1200);
  const line = d.say(SAY.resume, 1200);
  d.go(scene, line.out + 300);
}

defineUiApp({
  async mount(ctx) {
    // Her words and recordings are the desk's language: the OS's, unless the person chose one.
    await ctx.messages.ready;
    setWords((id, params) => ctx.messages.t(id, params), ctx.messages.language());
    document.title = t("app.title");
    const skip = $("skip").querySelector("button");
    if (skip) skip.textContent = t("skip.intro");
    const d = new Director(ctx, SCENES);
    const saved = await d.load(FIRST_RUN);
    if (saved?.done) return welcomeBack(d, saved);
    // What is here is read while she arrives: the card after the microphone question shows it
    // (ADR 0809), also in a first run that was quit before the card was answered.
    if (!saved?.setup) {
      d.surveyed = survey(ctx.commands).then((found) => {
        d.setup = found;
      });
    }
    const at = resumeAt(saved?.scene);
    if (at) resume(d, { ...saved, scene: at });
    else firstRun(d);
  },
});
