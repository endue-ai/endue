// The player's DOM: the header (the file's title and what it is), the stage with the video or the
// audio card, the details view, a subtitle file's cues, the playlist and chapters, the transport,
// and a status live region. The view keeps the transport's state; the controller (player.js) says
// what is open. Chords (Mod+S, Mod+O, Mod+W, Mod+K) are never prevented, so the desk gets them.

import { showStatus } from "@endue-ai/ui";
import { createEmpty } from "./empty.js";
import { createEngines } from "./engines.js";
import { titleOf } from "./model.js";
import { clock } from "./time.js";
import { createMedia } from "./view-media.js";
import { createPanels } from "./view-panels.js";
import { fillWords, formatName, onChange, statusOf, t } from "./words.js";

/**
 * @typedef {import("./player.js").Model} Model
 * @typedef {(name: string, ...args: unknown[]) => unknown} Act
 */

/** The header's second line: the format, the length, and where the file is. */
function detailOf(/** @type {Model} */ model) {
  const info = model.info;
  const parts = [];
  if (model.item)
    parts.push(
      t("detail.entry", {
        name: model.name,
        n: (model.playlist?.index ?? 0) + 1,
        total: model.playlist?.rows.length ?? 1,
      }),
    );
  if (model.format) parts.push(formatName(model.format));
  if (info?.duration) parts.push(clock(info.duration));
  const count = model.cues?.length ?? 0;
  if (model.mode === "cues") parts.push(t("detail.cues", { count }));
  parts.push(model.item?.path ?? model.path);
  return parts.join(" · ");
}

/**
 * @param {Document} doc
 * @param {Act} act
 * @param {import("./engines.js").EngineDeps} [deps] the SDK's workers and reads (main.js); without
 *   them the view plays what the webview plays, and MSE where the window has it
 */
export function createView(doc, act, deps = {}) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const title = byId("title");
  const detail = byId("detail");
  const stage = byId("stage");
  const message = byId("message");
  const status = byId("status");
  const empty = createEmpty(doc);
  const engines = createEngines(doc.defaultView ?? globalThis, deps);
  const media = createMedia(doc, act, engines);
  const progress = byId("progress");
  const panels = createPanels(doc, act, (seconds) => media.seekTo(seconds));
  media.onTime((now) => panels.time(now));
  /** @type {Model | null} */
  let model = null;
  fillWords(doc);
  panels.relabel();
  // The desk's language changed: the page's own words again; the player shows the model anew.
  onChange(() => {
    fillWords(doc);
    media.relabel();
    panels.relabel();
  });

  return {
    /** @param {Model | null} next */
    show(next) {
      model = next;
      doc.body.dataset.mode = next?.mode ?? "empty";
      if (!next) {
        title.textContent = t("empty.heading");
        detail.textContent = "";
      } else {
        title.textContent = titleOf(next);
        detail.textContent = detailOf(next);
      }
      empty.show(!next);
      const playing = next?.mode === "media" || next?.mode === "loading";
      stage.hidden = !playing;
      message.hidden = !next?.message;
      message.textContent = next?.message ?? "";
      if (next?.mode === "media") media.load(next);
      else media.unload();
      // Reading the file, or rendering a song: the bar, with the message as its label.
      if (next?.mode === "loading") {
        progress.setAttribute("label", next.message || t("opening", { name: next.name }));
        progress.hidden = false;
      }
      panels.card(next);
      panels.details(next);
      panels.cues(next);
      panels.side(next);
    },

    /** @param {string | { toString(): string }} words */
    status(words) {
      showStatus(status, statusOf(words));
    },

    focus() {
      if (model?.mode === "media") stage.focus();
      else if (model) title.focus();
      else empty.focus();
    },

    loadVolume: media.loadVolume,
    transport: media.transport,
    /** What the webview says about a media type: "", "maybe" or "probably". */
    canPlay: (/** @type {string} */ type) => media.canPlay(type),
    /** Whether Media Source Extensions decode a type. */
    canRemux: (/** @type {string} */ type) => engines.canRemux(type),
    /** Whether the software decoder runs here. */
    software: engines.software,
  };
}
