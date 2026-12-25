// The order of the first run's scenes and the small decisions between them. No DOM, so vitest can
// test it (apps/onboarding/tests).

/** Scenes an interrupted first run picks up at, without the arrival. Earlier scenes start over. */
export const RESUMABLE = [
  "microphone",
  "setup",
  "hey",
  "sign-in",
  "desk",
  "agents",
  "task",
  "layout",
  "outro",
];

/** A layout cannot be named once its screen is gone, so a first run quit there asks for a task again. */
export const RESUME_AT = { layout: "task" };

/**
 * The scene a first run quit in `scene` picks up at, or null where it starts over. One quit at the
 * name question of an older desk goes on with what follows the microphone now: the name is no longer
 * asked (ADR 0997), and what it had answered before stays answered.
 * @param {unknown} scene
 */
export function resumeAt(scene) {
  const at = scene === "name" ? "setup" : scene;
  return RESUMABLE.includes(at) ? at : null;
}

/**
 * The scenes after the greeting, in order. The microphone is one question and what she switches on
 * the next (ADR 0997): no answer to the first decides the second. The person's name is not asked:
 * endue ID gives it once they sign in. Skip intro moves the two questions to the first conversation,
 * just before the first task. Outside the service region, and on a desk that stayed local instead of
 * signing in to endue ID, endue's agents do not join. Her name is learned right after the card only
 * where the card kept it on (ADR 0810).
 * @param {{ skipped?: boolean, region?: boolean, local?: boolean, setup?: { hey?: boolean } }} [state]
 */
export function order({ skipped = false, region = true, local = false, setup } = {}) {
  const scenes = skipped
    ? ["sign-in", "desk", "agents", "microphone", "setup", "hey", "task", "layout", "outro"]
    : ["microphone", "setup", "hey", "sign-in", "desk", "agents", "task", "layout", "outro"];
  const agents = region && !local;
  const hey = setup?.hey === true;
  return scenes.filter((scene) => (scene !== "agents" || agents) && (scene !== "hey" || hey));
}

/** The microphone, the card and her name are asked once: Skip intro can come after any. */
const done = (scene, state) =>
  (scene === "microphone" && Boolean(state.micAsked)) ||
  (scene === "setup" && state.setup !== undefined && state.setup !== null) ||
  (scene === "hey" && state.heyLearned !== undefined);

/** The scene that follows `scene`, or null after the last one. */
export function nextScene(scene, state) {
  const scenes = order(state);
  const index = scenes.indexOf(scene);
  if (index < 0) return null;
  return scenes.slice(index + 1).find((next) => !done(next, state)) ?? null;
}

/** What has to stand already when a first run resumes at `scene`: the desk's frame, the agents. */
export function standing(scene, state) {
  const scenes = order(state);
  const at = scenes.indexOf(scene);
  const passed = (name) => {
    const index = scenes.indexOf(name);
    return index >= 0 && index < at;
  };
  return { frame: passed("desk"), agents: passed("agents") };
}

/** A layout's name: "Morning." is kept as "Morning", trimmed, at most 24 characters. */
export function layoutName(value) {
  return value
    .replace(/[\s.!?。]+$/u, "")
    .trim()
    .slice(0, 24);
}

const normal = (text) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s.!?]+$/u, "");

/** The examples scene 8 offers: each one needs its source connected, the last needs nothing. */
export function examplesFor(connections, examples) {
  return examples.filter(
    (example) => example.needs === null || connections.includes(example.needs),
  );
}

/** The example a typed task is, or null when it is something else (Eris builds a screen for it). */
export function matchExample(text, examples) {
  return examples.find((example) => normal(example.text) === normal(text))?.kind ?? null;
}
