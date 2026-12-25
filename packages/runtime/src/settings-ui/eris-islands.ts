/**
 * Settings › Eris voice › Work islands and tidying: whether the windows her work opens gather in
 * an island beside the person's own (ADR 0800), how she closes the ones her work is done with:
 * after asking, saying so, or quietly (ADR 0802), and what the desk does when a new window covers
 * the one in use (ADR 0803), and when the windows pile up (ADR 0814). The keys are the desk's own (`islands/settings.ts`,
 * `tidy/settings.ts`); only the person changes them, and a change is in force for the next window.
 */

import {
  CLOSINGS,
  type Closing,
  closingOf,
  ISLANDS_CLOSING,
  ISLANDS_ON,
  islandsOn,
  touchesClosing,
} from "../islands/settings";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import {
  MAKING_ROOM,
  MAKING_ROOMS,
  type MakingRoom,
  makingRoomOf,
  PILING,
  PILINGS,
  type Piling,
  pilingOf,
  touchesMakingRoom,
} from "../tidy/settings";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The group, and what stops it following changes made elsewhere. */
export function mountIslandSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const on = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("erisIslandsOn"),
    "data-key": "eris-islands-on",
    onChange: () => settings.set(ISLANDS_ON, on.checked),
  });
  const NAMES: Record<Closing, SettingsCopy> = {
    ask: "erisIslandsClosingAsk",
    tell: "erisIslandsClosingTell",
    quiet: "erisIslandsClosingQuiet",
  };
  const closing = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisIslandsClosing"),
      "data-key": "eris-islands-closing",
      onChange: () => settings.set(ISLANDS_CLOSING, closing.value),
    },
    CLOSINGS.map((c) => h("option", { value: c }, tr(NAMES[c]))),
  );
  const ROOMS: Record<MakingRoom, SettingsCopy> = {
    off: "erisIslandsRoomOff",
    ask: "erisIslandsRoomAsk",
    tell: "erisIslandsRoomTell",
    quiet: "erisIslandsRoomQuiet",
  };
  const room = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisIslandsRoom"),
      "data-key": "eris-islands-room",
      onChange: () => settings.set(MAKING_ROOM, room.value),
    },
    MAKING_ROOMS.map((m) => h("option", { value: m }, tr(ROOMS[m]))),
  );
  const PILES: Record<Piling, SettingsCopy> = {
    off: "erisIslandsPileOff",
    ask: "erisIslandsPileAsk",
    tidy: "erisIslandsPileTidy",
  };
  const pile = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisIslandsPile"),
      "data-key": "eris-islands-pile",
      onChange: () => settings.set(PILING, pile.value),
    },
    PILINGS.map((m) => h("option", { value: m }, tr(PILES[m]))),
  );
  const show = () => {
    on.checked = islandsOn(settings);
    closing.value = closingOf(settings);
    // With no islands she has no window of her work to close.
    closing.disabled = !on.checked;
    room.value = makingRoomOf(settings);
    pile.value = pilingOf(settings);
  };
  show();
  const off = settings.onChange((keys) => {
    if (touchesClosing(keys) || touchesMakingRoom(keys)) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-islands" },
    h("h3", {}, tr("erisIslands")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row", "data-setting": ISLANDS_ON },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsOn")),
          h("p", {}, tr("erisIslandsOnHint")),
        ),
        on,
      ),
      h(
        "div",
        { class: "settings-row", "data-setting": ISLANDS_CLOSING },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsClosing")),
          h("p", {}, tr("erisIslandsClosingHint")),
        ),
        closing,
      ),
      h(
        "div",
        { class: "settings-row", "data-setting": MAKING_ROOM },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsRoom")),
          h("p", {}, tr("erisIslandsRoomHint")),
        ),
        room,
      ),
      h(
        "div",
        { class: "settings-row", "data-setting": PILING },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisIslandsPile")),
          h("p", {}, tr("erisIslandsPileHint")),
        ),
        pile,
      ),
    ),
  );
  return { el, dispose: off };
}
