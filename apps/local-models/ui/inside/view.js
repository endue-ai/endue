// Inside: the model a person has loaded (or a model file of the library) as a structure to turn and
// enter. A picker of models above; the view, its legend and the caption that says what it is not;
// the parts list beside it (under it on a narrow window); a part's card over the view. The scene is
// read when a model is chosen and kept in memory only while it is shown.
import { fill, h } from "../dom.js";
import { CLOCK } from "../live/reading.js";
import { pageOf } from "../live/sampler.js";
import { number, said, t } from "../say.js";
import { cardOf, nameOf } from "./card.js";
import { createFollow } from "./follow.js";
import { createList } from "./list.js";
import { createPace } from "./pace.js";
import { choicesOf, sceneFor } from "./source.js";
import { createStage, pageCaps } from "./stage.js";

/**
 * @typedef {import("./stage.js").Caps} Caps
 * @typedef {import("./parts.js").Part} Part
 * @typedef {import("./parts.js").Scene} Scene
 * @typedef {{
 *   caps?: Caps,
 *   clock?: { now(): number },
 *   frame?: (fn: () => void) => unknown,
 *   page?: import("../live/sampler.js").Page,
 *   root?: HTMLElement,
 *   onPulse?: (pulse: import("./pace.js").Pulse) => void,
 * }} Options What the page gives by default; a test gives stand-ins and hears the pulses.
 */

/** @param {HTMLElement} root */
const reducedOf = (root) => () =>
  root.dataset.motion
    ? root.dataset.motion === "reduce"
    : globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * @param {import("../app.js").App & { live?: import("../live/live.js").Live }} app @param {Options} [options]
 */
export function createInside(app, options = {}) {
  const { S } = app;
  const caps = options.caps ?? pageCaps();
  const clock = options.clock ?? CLOCK;
  const frame = options.frame ?? ((/** @type {() => void} */ fn) => requestAnimationFrame(fn));
  const page = options.page ?? pageOf(document);
  const pace = createPace({
    clock,
    reduced: reducedOf(options.root ?? document.documentElement),
    onPulse: options.onPulse,
  });
  /** @type {import("./source.js").Choice | undefined} */
  let choice;
  /** @type {Scene | undefined} */
  let scene;
  /** @type {import("./stage.js").Stage | undefined} */
  let stage;
  /** @type {import("./stage.js").Mode | undefined} */
  let mode;
  /** @type {string | undefined} */
  let lit;
  let asked = 0;

  const follow = createFollow({
    S,
    live: app.live,
    pace,
    clock,
    key: () => choice?.key,
    size: () => choice?.model?.loadedCtx ?? choice?.model?.ctx ?? scene?.ctx,
    changed: () => stage?.change(),
  });

  const pick = /** @type {HTMLSelectElement} */ (
    h("select.desk-field.lm-in-pick", {
      "aria-label": t("inside.model"),
      onChange: () => void open(pick.value),
    })
  );
  const speed = h("span.lm-in-speed");
  const context = h("span.lm-in-context");
  const head = h(
    "header.lm-in-head",
    null,
    h("label.lm-in-label", null, h("span", null, t("inside.model")), pick),
    speed,
    context,
  );
  const host = h("div.lm-in-stage");
  const newest = h("p.lm-in-newest");
  const candidates = h("ol.lm-in-candidates", { "aria-label": t("inside.candidates") });
  const prompt = h("p.lm-in-prompt");
  const note = h("p.lm-in-note");
  const cardHost = h("div.lm-in-cardhost");
  const legend = h("div.lm-in-legend");
  const caption = h("p.lm-in-caption", null, t("inside.caption"));
  const side = h("div.lm-in-side");
  const view = h("div.lm-in-view", null, host, legend, caption);
  const el = h(
    "section.lm-inside",
    { "aria-label": t("section.inside") },
    head,
    h("div.lm-in-body", null, view, side),
  );
  /** @type {ReturnType<typeof createList> | undefined} */
  let list;

  const hidden = () => page.hidden() || !el.isConnected || Boolean(el.closest("[hidden]"));

  /** The live numbers and words over the view, drawn with each frame. */
  function drawWords() {
    const f = follow.get();
    const going = f.own || pace.moving();
    speed.textContent =
      going && pace.speed()
        ? t("inside.speed", { value: number(Math.round(pace.speed())) })
        : t("inside.idle");
    context.textContent = f.size
      ? t("inside.context", { used: number(f.used), size: number(f.size) })
      : t("inside.context.unknown");
    newest.textContent = f.own && f.newest ? f.newest : "";
    newest.hidden = !newest.textContent;
    prompt.textContent =
      f.own && f.prompt
        ? f.prompt
        : f.used
          ? t("inside.counted", { count: f.used, value: number(f.used) })
          : "";
    prompt.hidden = !prompt.textContent;
    note.textContent = f.counts === false && !f.own ? t("inside.noCounter") : "";
    note.hidden = !note.textContent;
    const top = f.own && S.get().candidates ? (f.candidates ?? []).slice(0, 5) : [];
    fill(
      candidates,
      top.map((c) =>
        h(
          "li.lm-in-candidate",
          null,
          h("span.lm-in-token", null, JSON.stringify(c.token).slice(1, -1)),
          h("span.lm-in-share", null, number(c.p, { style: "percent", maximumFractionDigits: 0 })),
        ),
      ),
    );
    candidates.hidden = !top.length;
  }

  /** The part whose card is open: it stays lit while its card is. @type {Part | undefined} */
  let carded;

  /** @param {Part | undefined} part */
  function light(part) {
    lit = (part ?? carded)?.id;
    list?.mark(lit);
    stage?.change();
  }

  /** @param {Part} part */
  function openCard(part) {
    if (!scene) return;
    const back = list?.button(part.id);
    const close = () => {
      carded = undefined;
      cardHost.replaceChildren();
      light(undefined);
      back?.focus();
    };
    const card = cardOf(part, scene, close);
    carded = part;
    cardHost.replaceChildren(card);
    light(part);
    card.querySelector("button")?.focus();
  }

  function drawLegend() {
    if (!scene) return legend.replaceChildren();
    const outlines = scene.parts.some((p) => !p.stated);
    fill(
      legend,
      h(
        "p.lm-in-scale",
        null,
        scene.source === "file" ? t("inside.scale") : t("inside.scale.server"),
      ),
      h(
        "ul.lm-in-types",
        { "aria-label": t("inside.types") },
        scene.types.map((type) =>
          h(
            "li",
            null,
            h("span.lm-in-swatch", { dataset: { color: type.color }, "aria-hidden": "true" }),
            type.name,
          ),
        ),
        outlines
          ? h(
              "li",
              null,
              h("span.lm-in-swatch", { dataset: { color: "outline" }, "aria-hidden": "true" }),
              t("inside.notStated"),
            )
          : null,
      ),
      mode === "flat" && caps.gpu === undefined
        ? h("p.lm-in-mode", null, t("inside.mode.flat"))
        : null,
    );
  }

  function drawChoices() {
    const choices = choicesOf(S.get());
    const keep = choice && !choices.some((c) => c.key === choice?.key) ? [choice] : [];
    fill(
      pick,
      [...choices, ...keep].map((c) =>
        h(
          "option",
          { value: c.key, selected: c.key === choice?.key },
          t(c.loaded ? "inside.loaded" : "inside.file", { name: c.name }),
        ),
      ),
    );
    if (choice) pick.value = choice.key;
    return choices;
  }

  /** Show a model: read its scene, then draw it. @param {string} [key] */
  async function open(key) {
    const choices = drawChoices();
    const selected = S.get().selected;
    choice =
      choices.find((c) => c.key === key) ??
      choices.find((c) => c.key === selected) ??
      choices.find((c) => c.loaded) ??
      choices[0];
    follow.reset();
    stage?.close();
    stage = undefined;
    scene = undefined;
    list = undefined;
    lit = undefined;
    carded = undefined;
    cardHost.replaceChildren();
    side.replaceChildren();
    drawLegend();
    drawChoices();
    if (!choice) {
      fill(
        host,
        h(
          "div.desk-empty.lm-in-empty",
          null,
          h("p.desk-empty-title", null, t("inside.empty.title")),
          h("p", null, t("inside.empty.text")),
          h(
            "button.desk-btn",
            { type: "button", onClick: () => S.set({ view: "models" }) },
            t("inside.empty.action"),
          ),
        ),
      );
      return;
    }
    const mine = ++asked;
    fill(
      host,
      h(
        "p.lm-in-reading",
        { role: "status" },
        h("span.desk-spinner", { "aria-hidden": "true" }),
        t("inside.reading"),
      ),
    );
    try {
      const read = await sceneFor(choice, { bridge: app.store.bridge, sockets: app.sockets });
      if (mine !== asked) return;
      scene = read;
      const made = await createStage(read, {
        caps,
        mode,
        clock,
        frame,
        hidden,
        pace,
        shown: () => {
          const f = follow.get();
          return { tokens: f.used, fill: f.size ? f.used / f.size : 0, lit };
        },
        label: t("inside.view"),
        name: nameOf,
        onPick: openCard,
        onDraw: drawWords,
      });
      if (mine !== asked) return made.close();
      stage = made;
      mode ??= made.mode;
      el.dataset.mode = made.mode;
      list = createList(read, { light, open: openCard });
      fill(host, made.el, newest, candidates, prompt, note, cardHost);
      side.replaceChildren(list.el);
      drawLegend();
      made.change();
    } catch (e) {
      if (mine !== asked) return;
      fill(
        host,
        h(
          "div.desk-error.lm-in-error",
          { role: "alert" },
          h("p", null, t("inside.error", { why: said(e) })),
          h(
            "button.desk-btn",
            { type: "button", onClick: () => void open(choice?.key) },
            t("inside.retry"),
          ),
        ),
      );
    }
  }

  /** The desk's language changed: the words again, the scene kept. */
  function relabel() {
    pick.setAttribute("aria-label", t("inside.model"));
    head.querySelector(".lm-in-label > span")?.replaceChildren(t("inside.model"));
    el.setAttribute("aria-label", t("section.inside"));
    candidates.setAttribute("aria-label", t("inside.candidates"));
    caption.textContent = t("inside.caption");
    drawChoices();
    drawLegend();
    if (scene && stage) {
      list = createList(scene, { light, open: openCard });
      list.mark(lit);
      side.replaceChildren(list.el);
      stage.change();
    }
  }

  const offState = S.on(["models", "local", "engines", "servers"], () => void drawChoices());
  const offLanguage = S.on([], relabel);
  const offPage = page.onChange(() => stage?.shown());
  const offCandidates = S.on(["candidates"], () => stage?.change());

  return {
    el,
    open,
    /** The section came into sight: draw what changed while it was hidden. */
    shown: () => stage?.shown(),
    get scene() {
      return scene;
    },
    get stage() {
      return stage;
    },
    pace,
    /** What is followed of the model shown. */
    followed: () => follow.get(),
    close() {
      asked += 1;
      offState();
      offLanguage();
      offPage();
      offCandidates();
      follow.close();
      stage?.close();
    },
  };
}

/** @typedef {ReturnType<typeof createInside>} Inside */
