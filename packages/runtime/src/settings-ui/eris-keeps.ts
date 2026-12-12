/**
 * Settings › Eris voice › What Eris keeps (ADR 0667): every store she keeps about the person, with
 * its size, what it holds in plain words and when it was last written, read from
 * `desk.eris.keeps.read`. Open shows a store's own entries where it has a view; Erase asks once
 * more on the page, then erases that store. Erase all asks Eris, who shows a number: said, or
 * typed in the field here, it erases everything. A store held in memory until the desk restarts,
 * or one that stops Listening, says so once erased. Only the person erases.
 */
import type { Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { type KeepsKey, keepsText } from "../keeps/copy";
import { ASKING, ERASE, type KeepsRead, READ } from "../keeps/mount";
import type { KeepState } from "../keeps/read";
import { KEEPS, type Keep, type KeepId } from "../keeps/registry";
import { h } from "../shell/dom";

/** How often the page looks at Eris's question while it waits. */
const POLL_MS = 300;

/** A store's size as people read it. */
export function sizeText(lang: Language, state: KeepState): string {
  if (state.count !== undefined)
    return state.count
      ? keepsText(lang, `count.${state.id}` as KeepsKey, { count: state.count })
      : keepsText(lang, "empty");
  const bytes = state.bytes ?? 0;
  if (!bytes) return keepsText(lang, "empty");
  const n = (v: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
  return bytes < 1024
    ? keepsText(lang, "bytes", { n: n(bytes) })
    : keepsText(lang, "kilobytes", { n: n(bytes / 1024) });
}

const metaText = (lang: Language, state: KeepState | undefined): string => {
  if (!state) return "";
  if (state.failed) return keepsText(lang, "failed");
  const size = sizeText(lang, state);
  if (state.at === undefined) return size;
  const when = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(
    state.at,
  );
  return `${size} · ${keepsText(lang, "when", { when })}`;
};

export interface KeepsSettingsOptions {
  /** How often the page looks at Eris's question while it waits (tests shorten it). */
  pollMs?: number;
}

/** The group, and what stops it. */
export function mountKeepsSettings(
  commands: Pick<Commands, "has" | "run">,
  lang: Language,
  options: KeepsSettingsOptions = {},
): { el: HTMLElement; dispose(): void } {
  const tr = (key: KeepsKey, params?: Record<string, string | number>) =>
    keepsText(lang, key, params);
  /** Stores erased here that stop Listening until she learns her name again. */
  const relearn = new Set<KeepId>();
  let states: KeepState[] = [];
  let polling: ReturnType<typeof setInterval> | undefined;

  const said = h("p", { "data-role": "said" });
  const code = h("p", { "data-role": "code" });
  const answer = h("input", {
    type: "text",
    class: "input input-sm",
    inputmode: "numeric",
    "aria-label": tr("answerLabel"),
    "data-role": "answer",
    onKeydown: (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !answer.value.trim()) return;
      const line = answer.value.trim();
      answer.value = "";
      void commands.run(ERASE, { answer: line }).then(
        (back) => {
          said.textContent = (back as { said?: string } | undefined)?.said ?? "";
        },
        () => {},
      );
    },
  }) as HTMLInputElement;
  const asking = h(
    "div",
    { class: "settings-row", "data-role": "asking", hidden: true },
    h("div", { class: "settings-row-label" }, h("span", {}, tr("asking")), code, said),
    h("div", { class: "settings-declared-control" }, answer),
  );

  const stopPolling = () => {
    clearInterval(polling);
    polling = undefined;
  };
  const look = async () => {
    const now = (await commands.run(ASKING).catch(() => null)) as {
      waiting?: boolean;
      code?: number;
    } | null;
    if (!now?.waiting) {
      stopPolling();
      asking.hidden = true;
      said.textContent = "";
      void show();
      return;
    }
    asking.hidden = false;
    code.textContent = now.code ? tr("askCode", { code: now.code }) : "";
    answer.hidden = !now.code;
  };
  const eraseAll = h(
    "button",
    {
      class: "btn btn-xs btn-outline",
      type: "button",
      "data-key": "setting-eris-keeps",
      onClick: () => {
        if (!commands.has(ERASE)) return;
        void commands.run(ERASE, { all: true }).then(
          () => {
            stopPolling();
            polling = setInterval(() => void look(), options.pollMs ?? POLL_MS);
            void look();
          },
          () => {},
        );
      },
    },
    tr("eraseAll"),
  );
  const head = h(
    "div",
    { class: "settings-row" },
    h("div", { class: "settings-row-label" }, h("p", {}, tr("groupHint"))),
    h("div", { class: "settings-declared-control" }, eraseAll),
  );
  const box = h("div", { class: "settings-group-rows" }, head, asking);

  const rowOf = (keep: Keep) => {
    const state = states.find((s) => s.id === keep.id);
    const note = state?.restart ? tr("restart") : relearn.has(keep.id) ? tr("relearn") : "";
    let sure = false;
    const erase = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-role": "erase",
        onClick: () => {
          if (!sure) {
            sure = true;
            erase.textContent = tr("eraseSure");
            return;
          }
          void commands.run(ERASE, { store: keep.id }).then(
            () => {
              if (keep.after === "relearn") relearn.add(keep.id);
              return show();
            },
            () => {},
          );
        },
      },
      tr("erase"),
    );
    const open =
      keep.open && commands.has(keep.open.command)
        ? h(
            "button",
            {
              class: "btn btn-xs btn-ghost",
              type: "button",
              "data-role": "open",
              onClick: () => void commands.run(keep.open?.command ?? "", keep.open?.args),
            },
            tr("open"),
          )
        : null;
    return h(
      "div",
      { class: "settings-row", "data-keep": keep.id },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, tr(`store.${keep.id}` as KeepsKey)),
        h("p", {}, tr(`store.${keep.id}Hint` as KeepsKey)),
        h("p", { "data-role": "meta" }, metaText(lang, state)),
        ...(note ? [h("p", { "data-role": "note" }, note)] : []),
      ),
      h("div", { class: "settings-declared-control" }, ...(open ? [open] : []), erase),
    );
  };

  let shown = 0;
  async function show(): Promise<void> {
    const mine = ++shown;
    const read = commands.has(READ)
      ? ((await commands.run(READ).catch(() => null)) as KeepsRead | null)
      : null;
    if (mine !== shown) return;
    states = read?.stores ?? [];
    box.replaceChildren(head, asking, ...KEEPS.map(rowOf));
  }
  void show();
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-keeps" },
    h("h3", {}, tr("group")),
    box,
  );
  return { el, dispose: stopPolling };
}
