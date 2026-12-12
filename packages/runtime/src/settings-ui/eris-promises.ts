/**
 * Settings › Eris voice › Promises and timers (ADR 0650): what Eris promised to say, each with when
 * it is due (or what it waits for), and a Cancel that takes it back. Read and cancelled through her
 * own commands (`desk.promise.list`, `desk.promise.cancel`), looked at again every few seconds while
 * Settings is open, so a timer that ended or a promise she just made shows here too.
 */
import type { Commands } from "../commands";
import { h } from "../shell/dom";
import { type SettingsLanguage, settingsText } from "./copy";

export const PROMISE_LIST = "desk.promise.list";
export const PROMISE_CANCEL = "desk.promise.cancel";
/** How often the list is read again while it shows. */
export const PROMISES_REFRESH_MS = 5000;

interface Listed {
  id: string;
  label: string;
  when: string;
}

const listedOf = (answer: unknown): Listed[] => {
  const promises = (answer as { promises?: unknown } | undefined)?.promises;
  return Array.isArray(promises)
    ? promises.filter(
        (p): p is Listed =>
          typeof p?.id === "string" && typeof p.label === "string" && typeof p.when === "string",
      )
    : [];
};

export interface PromiseSettingsOptions {
  /** Look again every `ms`; answers what stops it. */
  every?: (ms: number, run: () => void) => () => void;
}

/** The group, and what stops it reading the list. */
export function mountPromiseSettings(
  commands: Pick<Commands, "has" | "run">,
  language: SettingsLanguage,
  options: PromiseSettingsOptions = {},
): { el: HTMLElement; dispose(): void } {
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(language, key);
  const rows = h("div", { class: "settings-group-rows" });
  let shown = "";

  const draw = (list: Listed[]) => {
    const key = JSON.stringify(list);
    if (key === shown) return;
    shown = key;
    if (list.length === 0) {
      rows.replaceChildren(
        h(
          "div",
          { class: "settings-row", "data-key": "eris-promises-none" },
          h(
            "div",
            { class: "settings-row-label" },
            h("span", {}, tr("erisPromisesNone")),
            h("p", {}, tr("erisPromisesHint")),
          ),
        ),
      );
      return;
    }
    rows.replaceChildren(
      ...list.map((p) =>
        h(
          "div",
          { class: "settings-row", "data-promise": p.id },
          h("div", { class: "settings-row-label" }, h("span", {}, p.label), h("p", {}, p.when)),
          h(
            "button",
            {
              class: "btn btn-xs btn-outline",
              type: "button",
              "data-key": "eris-promise-cancel",
              onClick: () =>
                void commands
                  .run(PROMISE_CANCEL, { id: p.id })
                  .catch(() => {})
                  .then(look),
            },
            tr("erisPromiseCancel"),
          ),
        ),
      ),
    );
  };

  const look = async (): Promise<void> => {
    if (!commands.has(PROMISE_LIST)) return draw([]);
    const answer = await commands.run(PROMISE_LIST).catch(() => undefined);
    draw(listedOf(answer));
  };

  const every =
    options.every ??
    ((ms: number, run: () => void) => {
      const id = setInterval(run, ms);
      return () => clearInterval(id);
    });
  void look();
  const off = every(PROMISES_REFRESH_MS, () => void look());
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-promises" },
    h("h3", {}, tr("erisPromises")),
    rows,
  );
  return { el, dispose: off };
}
