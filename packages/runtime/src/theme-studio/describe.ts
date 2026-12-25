/**
 * Describe in the theme studio (docs/ko/theme-requirements.md TS-06, TB-04, TB-05): a sentence goes to
 * the brain through brain.ask with propose_theme (prompt.ts). The proposal is cleaned (proposal.ts)
 * and previewed on the whole desk, where the gate fixes what fails, in the scheme it has. The builder
 * applies it (saved as their own theme with the sentences in origin.prompt), refines it with another
 * sentence over it, tunes it in the editor, or discards it. Offline or out of credits, Generate is
 * off and says why; the gallery and the editor keep working. Opened from Eris's
 * conversation, "Send to Eris instead" hands a sentence that was not about the desk's look back to her.
 */
import type { BrainTurnData, ThemePackage } from "@endue-ai/bridge";
import type { Status } from "@endue-ai/ui";
import { compileTheme } from "@endue-ai/ui/theme";
import { reported, showStatus } from "../failure";
import type { RuntimeThemes, ThemeIo } from "../policies/theme";
import { h, render } from "../shell/dom";
import { type StudioCopy, type StudioLang, studioWords } from "./copy";
import { type Scheme, saveTheme } from "./draft";
import { fixesList } from "./fields";
import { describePrompt, oneLine, PROPOSE_THEME } from "./prompt";
import { cleanProposal, type Proposal } from "./proposal";
import { trouble } from "./trouble";

export interface DescribeDeps {
  themes: RuntimeThemes;
  lang(): StudioLang;
  io(): ThemeIo | undefined;
  /** Schedule a recurring check; returns a function that cancels it. */
  every?(callback: () => void, ms: number): () => void;
  /** Show the panel in the studio (its entry, the Describe button, was pressed). */
  open(): void;
  /** Back to the gallery, the theme `id` selected (after Apply). */
  back(id?: string): void;
  /** Open the editor on the proposal, named `name`. */
  tune(theme: ThemePackage, name: string): void;
  /** Close the studio and say `text` to Eris after all, as the composer would have. */
  toEris(text: string): void;
}

export interface DescribePanel {
  /** The gallery's Describe button. */
  entry: HTMLElement;
  element: HTMLElement;
  /**
   * Draw the panel: `text` in the field (the last one kept otherwise), `colors` added to it, run it.
   * `from: "eris"` when Eris handed the sentence over: it can go back to her.
   */
  start(options?: {
    text?: string;
    colors?: readonly string[];
    run?: boolean;
    from?: "eris";
  }): void;
  /** Leave: an answer still coming is dropped and the preview ends. */
  stop(): void;
}

export function createDescribe(deps: DescribeDeps): DescribePanel {
  const { themes } = deps;
  const tr = studioWords(deps.lang);
  let proposal: Proposal | undefined;
  /** The sentences the proposal answers, first to last: its origin.prompt. */
  let said: string[] = [];
  let scheme: Scheme = "dark";
  /** Why Generate is off (offline or no credits); empty while it is on. */
  let blocked = "";
  /** How the last thing went, and where it is said. */
  let line: Status = "";
  const status = h("div", { class: "theme-describe-status", role: "status" });
  let asking = 0;
  let hearing: (() => void) | undefined;
  let active = false;
  let checkVersion = 0;
  let checking: number | undefined;
  let stopChecking: (() => void) | undefined;
  const every =
    deps.every ??
    ((callback: () => void, ms: number) => {
      const timer = setInterval(callback, ms);
      return () => clearInterval(timer);
    });
  const setBlocked = (reason: string) => {
    blocked = reason;
    if (active && blocked && !stopChecking) stopChecking = every(() => void check(), 15_000);
    if (!blocked) {
      stopChecking?.();
      stopChecking = undefined;
    }
  };
  /** The sentence Eris handed over, while Describe can send it back to her. */
  let fromEris: string | undefined;

  const element = h("section", {
    class: "theme-describe",
    "aria-labelledby": "theme-describe-title",
  });
  const field = h("input", {
    type: "text",
    class: "theme-describe-input",
    spellcheck: "false",
    "data-key": "describe-sentence",
    onKeydown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      void ask(proposal !== undefined);
    },
  });

  const desk = (): Scheme => themes.resolve(themes.active()).scheme;
  const show = (next: Proposal, sentences: string[]) => {
    proposal = next;
    said = sentences;
    // A theme with one scheme is shown in it, and Apply switches the desk to it.
    scheme = next.theme[desk()] ? desk() : next.theme.light ? "light" : "dark";
    themes.previewDraft(next.theme, {}, scheme);
    line = "";
  };

  const hear = (id: number, sentences: string[]) => (turn: BrainTurnData) => {
    if (id !== asking) return;
    if (turn.kind === "started" || turn.kind === "online") {
      checkVersion++;
      setBlocked("");
      line = tr("asking");
    } else if (turn.kind === "offline") {
      checkVersion++;
      setBlocked(tr("offline"));
      line = blocked;
    } else if (turn.kind === "error") {
      checkVersion++;
      setBlocked("");
      line = turn.text ? reported(turn.text, tr("refused")) : tr("refused");
    } else if (turn.kind === "completed") {
      const next = cleanProposal(turn.structured);
      if (next) show(next, sentences);
      else line = tr("noTheme");
    }
    draw();
  };

  const ask = async (refine: boolean) => {
    const sentence = oneLine(field.value);
    if (!sentence || blocked) return;
    const id = ++asking;
    hearing?.();
    const base = refine ? proposal : undefined;
    const sentences = base ? [...said, sentence] : [sentence];
    const active = themes.active();
    const state = themes.resolve(active);
    const name = themes.installed().find((t) => t.id === active)?.name ?? "endue";
    const prompt = describePrompt({
      sentence,
      current: { name, scheme: state.scheme, tokens: state.tokens },
      ...(base ? { proposal: base } : {}),
    });
    line = tr("asking");
    draw();
    try {
      const stop = await themes.brain().ask(prompt, PROPOSE_THEME, hear(id, sentences));
      if (id === asking) hearing = stop;
      else stop();
    } catch (error) {
      if (id !== asking) return;
      line = trouble(tr("refused"), error);
      draw();
    }
  };

  const drop = () => {
    asking++;
    hearing?.();
    hearing = undefined;
    if (proposal) themes.previewDraft(undefined);
    proposal = undefined;
    said = [];
  };

  const apply = async (p: Proposal) => {
    const io = deps.io();
    if (!io) return;
    const theme = { ...p.theme, origin: { prompt: said.join(" → ").slice(0, 2000) } };
    try {
      const entry = { name: p.name || tr("newTheme"), description: p.description, theme };
      const id = await saveTheme(themes, io, entry, { scheme });
      drop();
      deps.back(id);
    } catch (error) {
      line = trouble(tr("notSaved"), error);
      draw();
    }
  };

  const button = (
    key: string,
    label: StudioCopy,
    onClick: () => void,
    { primary = false, disabled = false } = {},
  ) =>
    h(
      "button",
      {
        type: "button",
        class: `btn ${primary ? "btn-primary" : "btn-outline"}`,
        "data-key": key,
        disabled,
        onClick,
      },
      tr(label),
    );

  const card = (p: Proposal) =>
    h(
      "article",
      { class: "theme-proposal", "aria-label": p.name || tr("newTheme") },
      h("h4", { class: "theme-proposal-name" }, p.name || tr("newTheme")),
      p.description ? h("p", { class: "theme-note" }, p.description) : null,
      h("p", { class: "theme-note theme-proposal-said" }, `${tr("said")}: ${said.join(" → ")}`),
      h(
        "span",
        { class: "theme-swatches", title: tr(scheme) },
        compileTheme(p.theme, scheme).preview.map((color) =>
          h("span", { class: "theme-swatch", style: { "--swatch": color } }),
        ),
      ),
      scheme !== desk()
        ? h("p", { class: "theme-note" }, `${tr("schemeOnly")} (${tr(scheme)})`)
        : null,
      h(
        "section",
        { class: "theme-fixes", "aria-live": "polite" },
        fixesList(themes.state().fixes, tr),
      ),
      h(
        "div",
        { class: "theme-describe-actions" },
        button("describe-apply", "apply", () => void apply(p), {
          primary: true,
          disabled: !deps.io(),
        }),
        button("describe-tune", "tuneIt", () => deps.tune(p.theme, p.name || tr("newTheme"))),
        button("describe-discard", "discard", () => {
          drop();
          line = "";
          draw();
        }),
      ),
      deps.io() ? null : h("p", { class: "theme-note" }, tr("saveLater")),
    );

  const draw = () => {
    field.placeholder = tr("sentenceHint");
    field.setAttribute("aria-label", tr("sentence"));
    showStatus(status, line);
    render(element, () => [
      h("h3", { class: "theme-describe-title", id: "theme-describe-title" }, tr("describe")),
      h("p", { class: "theme-note" }, tr("describeHint")),
      field,
      h(
        "div",
        { class: "theme-describe-actions" },
        button("describe-back", "back", () => deps.back()),
        fromEris === undefined
          ? null
          : button("describe-to-eris", "toEris", () => {
              const text = fromEris as string;
              drop();
              fromEris = undefined;
              deps.toEris(text);
            }),
        button("describe-generate", "generate", () => void ask(false), {
          primary: proposal === undefined,
          disabled: blocked !== "",
        }),
        proposal
          ? button("describe-refine", "refine", () => void ask(true), {
              primary: true,
              disabled: blocked !== "",
            })
          : null,
      ),
      status,
      proposal ? card(proposal) : null,
    ]);
  };

  /** Whether the brain can answer now: offline or out of credits turns Generate off. */
  const check = async () => {
    if (!active || checking === checkVersion) return;
    const version = ++checkVersion;
    checking = version;
    const status = await themes
      .brain()
      .status()
      .finally(() => {
        if (checking === version) checking = undefined;
      });
    if (!active || version !== checkVersion || !status) return;
    const reason =
      status.mode === "offline"
        ? tr("offline")
        : status.mode === "cloud" && status.credits === 0
          ? tr("noCredits")
          : "";
    if (reason) line = reason;
    else if (blocked && line === blocked) line = "";
    setBlocked(reason);
    draw();
  };
  const onFocus = () => {
    if (blocked) void check();
  };

  return {
    entry: h(
      "button",
      {
        type: "button",
        class: "btn btn-outline",
        "data-key": "describe",
        onClick: () => deps.open(),
      },
      tr("describe"),
    ),
    element,
    start({ text, colors = [], run = false, from } = {}) {
      active = true;
      checkVersion++;
      setBlocked("");
      window.addEventListener("focus", onFocus);
      line = "";
      fromEris = from === "eris" ? text : undefined;
      if (text !== undefined) field.value = text;
      if (colors.length > 0)
        field.value = [field.value.trim(), `${tr("colorsWord")}: ${colors.join(" ")}`]
          .filter(Boolean)
          .join(" ");
      draw();
      field.focus();
      void check();
      if (run) void ask(false);
    },
    stop() {
      active = false;
      checkVersion++;
      setBlocked("");
      window.removeEventListener("focus", onFocus);
      drop();
      line = "";
    },
  };
}
