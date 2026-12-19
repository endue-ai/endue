// The banner over every app while an agent operates the computer (ADR 0123): who, what it is
// doing now, and Stop; after a stop, that nothing acts until Resume; while Eris watches the person
// do a task (ADR 0833), that she watches, with Done, the whole time. The desk shows it in a small
// window of its own above other apps and hands it computer.activity with `deskBanner.show`; Stop,
// Resume and Done go back to the desk as a navigation to `?stop`, `?resume` or `?done`, which the
// desk answers and cancels. The app's page draws the same model.
import { actText } from "./acts.js";
import { agentName } from "./invocations.js";

/** @typedef {import("./words.js").Say} Say */

/**
 * @typedef {{ visible: boolean, stopped: boolean, title: string, detail: string, watching?: boolean }} Banner
 * @typedef {{ state: string, caller: string, agent?: string, action?: string, app?: string }} Activity
 */

/** @type {Banner} */
export const HIDDEN = { visible: false, stopped: false, title: "", detail: "" };

/**
 * The banner after `data`: shown for an agent's acts, kept up after one ends (the desk hides it
 * once the agent is idle) and while one waits for the person to let go of the mouse and keys,
 * "Stopped" after the stop until it is resumed. The person's own acts
 * and an app's own leave it as it is.
 * @param {Banner} before
 * @param {Activity} data
 * @param {Say} t
 * @returns {Banner}
 */
export function bannerModel(before, data, t) {
  if (data.state === "stopped") {
    return {
      visible: true,
      stopped: true,
      title: t("banner.stopped"),
      detail: t("banner.stoppedDetail"),
    };
  }
  if (data.state === "resumed") return HIDDEN;
  // Eris watches the person do a task once (ADR 0833): said the whole time, ended with Done.
  if (data.state === "watching")
    return {
      visible: true,
      stopped: false,
      watching: true,
      title: t("banner.watching"),
      detail: t("banner.watchingDetail"),
    };
  if (data.state === "watched") return before.stopped ? before : HIDDEN;
  if (!data.agent || before.stopped) return before;
  const who = agentName(data.agent, t);
  const [plain, inApp] = ACTS[data.state] ?? [];
  const what = actText(data.action ?? "", t);
  // The person's own input came: the act waits until they let go (ADR 0784).
  const detail =
    data.state === "waiting"
      ? t("banner.waiting")
      : what && plain && inApp
        ? data.app
          ? t(inApp, { what, app: data.app })
          : t(plain, { what })
        : "";
  return {
    visible: true,
    stopped: false,
    title: t("banner.using", { who }),
    detail,
  };
}

/** The messages each state of an act is told in: without and with the app. */
/** @type {Record<string, [string, string]>} */
const ACTS = {
  acting: ["banner.acting", "banner.actingIn"],
  done: ["banner.did", "banner.didIn"],
  failed: ["banner.failed", "banner.failedIn"],
};

/**
 * The activity the desk opened the banner with, in its URL's fragment; null without one.
 * @param {string} hash `location.hash`
 * @returns {Activity | null}
 */
export function firstActivity(hash) {
  try {
    const data = JSON.parse(decodeURIComponent(hash.replace(/^#/, "")));
    return data && typeof data.state === "string" ? data : null;
  } catch {
    return null;
  }
}

/**
 * The banner's words: the catalogs beside the page (`../messages`), in the language its URL names
 * (`?lang=`), else its `lang`. The desk gives no bridge to this page, so it reads them itself.
 * @param {{ search: string }} where `window.location`
 * @param {Document} [doc]
 */
export async function wordsOf(where, doc = document) {
  /** @type {Record<string, any>} */
  const catalogs = {};
  const load = async (/** @type {string} */ language) => {
    for (const name of new Set(["en", language]))
      if (!catalogs[name])
        catalogs[name] = await fetch(`../messages/${name}.json`)
          .then((r) => r.json())
          .catch(() => ({}));
  };
  let language = new URLSearchParams(where.search).get("lang") || doc.documentElement.lang || "en";
  await load(language);
  return {
    load: async (/** @type {string} */ next) => {
      await load(next);
      language = next;
    },
    /** @type {Say} */
    t: (id, params = {}) => {
      const from = catalogs[language]?.[id] === undefined ? "en" : language;
      const message = catalogs[from]?.[id] ?? id;
      const text =
        typeof message === "string"
          ? message
          : (message[new Intl.PluralRules(from).select(Number(params.count))] ?? message.other);
      return text.replace(/\{(\w+)\}/g, (/** @type {string} */ _, /** @type {string} */ key) =>
        String(params[key] ?? ""),
      );
    },
  };
}

/**
 * Draw the banner in `doc` and answer `deskBanner.show(activity)`; Stop and Resume `navigate`.
 * `words.t` says each text; `deskBanner.language(code)` changes the language while it is shown.
 * @param {Document} doc
 * @param {(to: string) => void} navigate
 * @param {{ t: Say, load(language: string): Promise<void> }} words
 */
export function mountBanner(doc, navigate, words) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const root = pick("banner");
  const title = pick("banner-title");
  const detail = pick("banner-detail");
  const stop = /** @type {HTMLButtonElement} */ (pick("banner-stop"));
  const key = pick("banner-key");
  let banner = HIDDEN;
  /** @type {Activity | undefined} */
  let last;
  let chord = "";
  stop.addEventListener("click", () =>
    navigate(banner.watching ? "?done" : banner.stopped ? "?resume" : "?stop"),
  );
  const draw = () => {
    root.hidden = !banner.visible;
    root.dataset.stopped = String(banner.stopped);
    title.textContent = banner.title;
    detail.textContent = banner.detail;
    stop.textContent = words.t(
      banner.watching ? "banner.done" : banner.stopped ? "resume" : "stop",
    );
    key.textContent = chord ? words.t("banner.key", { key: chord }) : words.t("banner.hold");
    // While she watches, no key stops anything: the person's keys are theirs.
    key.hidden = banner.stopped || !!banner.watching;
    doc.title = words.t("banner.window");
  };
  draw();
  return {
    /** @param {Activity} data */
    show(data) {
      if (data.agent) last = data;
      banner = bannerModel(banner, data, words.t);
      draw();
    },
    /** The chord that stops, as the desk reads its setting; none is Escape, held. */
    key(/** @type {string} */ stops) {
      chord = stops;
      draw();
    },
    /** The desk's language changed: say the banner again in it. */
    async language(/** @type {string} */ code) {
      await words.load(code);
      if (banner.stopped)
        banner = bannerModel(HIDDEN, { state: "stopped", caller: "core" }, words.t);
      else if (banner.visible && last) banner = bannerModel(HIDDEN, last, words.t);
      draw();
    },
    get banner() {
      return banner;
    },
  };
}
