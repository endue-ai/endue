/**
 * Settings › Eris voice › What was on screen (ADR 0834): the switch that turns Remember the screen
 * on, with the plain statement of what is kept and what never is; the apps the person keeps out;
 * how much is kept and since when (`desk.eris.seen.status`); and forgetting the last ten minutes or,
 * asked once more on the page, everything (`desk.eris.seen.forget`). Only the person turns it on.
 */
import type { Language, SeenStatusResult } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { seenText } from "../seen/copy";
import { FORGET, STATUS } from "../seen/mount";
import { SEEN_SETTING, SEEN_SKIP } from "../seen/settings";
import type { Settings } from "../settings";
import { h } from "../shell/dom";

type Key = Parameters<typeof seenText>[1];

/** How much is kept, as the row says it. */
export function keptText(lang: Language, status: SeenStatusResult | null): string {
  if (!status) return seenText(lang, "unavailable");
  if (!status.kept) return seenText(lang, "none");
  const kept = seenText(lang, "kept", { count: status.kept });
  const at = status.oldest ? Date.parse(status.oldest) : Number.NaN;
  if (!Number.isFinite(at)) return kept;
  const when = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(
    at,
  );
  return `${kept} · ${seenText(lang, "since", { when })}`;
}

export function mountSeenSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  commands: Pick<Commands, "has" | "run">,
  lang: Language,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: Key) => seenText(lang, key);
  const row = (key: string, title: Key, hint: Key, ...controls: HTMLElement[]) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      ...controls,
    );
  const on = () => settings.get<unknown>(SEEN_SETTING) === true;
  const toggle = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("switch"),
    "data-key": "eris-seen",
    onChange: () => settings.set(SEEN_SETTING, toggle.checked),
  }) as HTMLInputElement;
  toggle.checked = on();
  const skipOf = () => {
    const value = settings.get<unknown>(SEEN_SKIP);
    return typeof value === "string" ? value : "";
  };
  const skip = h("input", {
    type: "text",
    class: "input",
    placeholder: "com.example.Bank, Notes",
    "aria-label": tr("skip"),
    "data-key": "eris-seen-skip",
    onChange: () => {
      const apps = skip.value.split(",").map((app) => app.trim());
      settings.set(SEEN_SKIP, apps.filter(Boolean).join(", "));
    },
  }) as HTMLInputElement;
  skip.value = skipOf();

  const meta = h("p", { "data-role": "kept" });
  let sure = false;
  const forget = (args: { minutes: number } | { all: true }) =>
    commands.run(FORGET, args).then(
      () => show(),
      () => show(),
    );
  const recent = h(
    "button",
    {
      class: "btn btn-xs btn-outline",
      type: "button",
      "data-role": "forget-recent",
      onClick: () => void forget({ minutes: 10 }),
    },
    tr("forgetRecent"),
  );
  const all = h(
    "button",
    {
      class: "btn btn-xs btn-outline",
      type: "button",
      "data-role": "forget-all",
      onClick: () => {
        if (!sure) {
          sure = true;
          all.textContent = tr("forgetSure");
          return;
        }
        sure = false;
        all.textContent = tr("forgetAll");
        void forget({ all: true });
      },
    },
    tr("forgetAll"),
  );
  const kept = h(
    "div",
    { class: "settings-row", "data-setting": "eris-seen-kept" },
    h("div", { class: "settings-row-label" }, h("span", {}, tr("keptTitle")), meta),
    h("div", { class: "settings-declared-control" }, recent, all),
  );

  let shown = 0;
  async function show(): Promise<void> {
    const mine = ++shown;
    const status = commands.has(STATUS)
      ? ((await commands.run(STATUS).catch(() => null)) as SeenStatusResult | null)
      : null;
    if (mine !== shown) return;
    meta.textContent = keptText(lang, status);
  }
  void show();

  const off = settings.onChange((keys) => {
    if (keys.includes(SEEN_SETTING)) {
      toggle.checked = on();
      void show();
    }
    if (keys.includes(SEEN_SKIP)) skip.value = skipOf();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-seen" },
    h("h3", {}, tr("group")),
    h(
      "div",
      { class: "settings-group-rows" },
      row(SEEN_SETTING, "switch", "statement", toggle),
      row(SEEN_SKIP, "skip", "skipHint", skip),
      kept,
    ),
  );
  return { el, dispose: off };
}
