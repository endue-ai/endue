/**
 * The work request at the bottom of a local agent's screen: what to hand over, continuing the
 * session on screen or in a new one in a folder, read-only unless the person allows changes. It is
 * built once, so what the person types survives every redraw around it; `update` follows the
 * selection and the language.
 */
import type { LocalAgentAccess, LocalAgentId, LocalAgentRun } from "@endue-ai/bridge";
import type { SessionRow } from "@endue-ai/ui/elements";
import type { LocalAsk } from "../../bridge/types";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { applyRunStep } from "../../system/local-agents";
import { mountCodexOptions } from "./codex-options";
import { localText } from "./copy";
import { mountDictation } from "./dictation";
import { why } from "./model";

export interface Composer {
  el: HTMLElement;
  /** Draw the labels again: the selection or the language changed. */
  update(following?: boolean): void;
  setFolder(path: string): void;
  retry(run: LocalAgentRun): (() => void) | undefined;
  off(): void;
}

export function mountComposer(
  ctx: ShellCtx,
  agent: LocalAgentId,
  selected: () => SessionRow | undefined,
  notice: (line: string) => void,
  /** Let go of the session on screen, so the next request starts a new one. */
  startNew: () => void,
  target: () => string,
  follow: (run: LocalAgentRun) => void,
): Composer {
  let access: LocalAgentAccess = "read-only";
  const drafts = new Map<
    string,
    { text: string; access: LocalAgentAccess; images: string[]; fork: boolean; folder: string }
  >();
  const requests = new Map<string, LocalAsk>();
  const pending = new Set<string>();
  const started = new Map<string, string>();
  const running = (key: string) =>
    ctx.store
      .get()
      .localRuns.find(
        (r) =>
          r.agent === agent &&
          r.state === "running" &&
          (r.runId === started.get(key) ||
            (selected()?.nativeId && r.sessionId === selected()?.nativeId)),
      );
  let active = target();
  const lang = () => ctx.store.get().lang;
  const runnable = () => Boolean(ctx.store.get().localAgents.find((a) => a.id === agent)?.program);
  const prompt = h("textarea", {
    class: "input local-prompt",
    rows: 2,
    "data-key": "local-prompt",
    "aria-label": localText(lang(), "promptNew"),
  });
  const codex = agent === "codex";
  const tr = (key: Parameters<typeof localText>[1], vars?: Record<string, string | number>) =>
    localText(lang(), key, vars);
  const options =
    codex && ctx.bridge.localAgents?.models
      ? mountCodexOptions(ctx, () => selected()?.model)
      : undefined;
  const dictation = codex ? mountDictation(ctx, prompt, notice) : undefined;
  let images: string[] = [],
    fork = false,
    picking = false;
  const attachments = h("div", { class: "local-attachments" });
  const folder = h("input", {
    class: "input local-folder",
    type: "text",
    value: "~",
    spellcheck: "false",
    "data-key": "local-folder",
  });
  const row = h("div", { class: "local-composer-row" });
  const hint = h("p", { class: "local-composer-hint pop-muted", role: "note" });
  const el = h(
    "form",
    { class: "local-composer", "data-local-composer": agent },
    attachments,
    prompt,
    row,
    hint,
  );

  const send = async () => {
    const text = prompt.value.trim();
    const local = ctx.bridge.localAgents;
    const key = target();
    const ongoing = running(key);
    if (ongoing && local) {
      try {
        await local.stop(ongoing.runId);
      } catch (err) {
        notice(why(lang(), err));
      }
      return;
    }
    if (images.length && options?.acceptsImages() === false) {
      notice(tr("textOnlyModel"));
      return;
    }
    if (!text || picking || pending.has(key) || !local || !runnable()) return;
    const session = selected();
    await submit(
      {
        agent,
        prompt: text,
        access,
        ...options?.values(),
        ...(images.length ? { images: [...images] } : {}),
        ...(fork && session?.nativeId ? { fork: true } : {}),
        ...(session?.nativeId ? { sessionId: session.nativeId } : {}),
        ...(!session?.nativeId && folder.value.trim() ? { cwd: folder.value.trim() } : {}),
      },
      key,
    );
  };
  async function submit(ask: LocalAsk, key: string, retryOf?: string) {
    const local = ctx.bridge.localAgents;
    if (!local || pending.has(key) || !runnable()) return;
    pending.add(key);
    update();
    try {
      const run = await local.ask(ask);
      if (retryOf) requests.delete(retryOf);
      if (codex && ask.sessionId && !ask.fork) {
        requests.set(run.runId, ask);
        const oldest = requests.keys().next().value;
        if (requests.size > 50 && oldest) requests.delete(oldest);
      }
      const openFork = ask.fork && target() === key;
      if (!retryOf && target() === key && prompt.value.trim() === ask.prompt) {
        prompt.value = "";
        images = [];
        fork = false;
      }
      const draft = drafts.get(key);
      if (!retryOf && draft?.text.trim() === ask.prompt) {
        draft.text = "";
        draft.images = [];
        draft.fork = false;
      }
      started.set(key, run.runId);
      if (!ctx.store.get().localRuns.some((r) => r.runId === run.runId))
        ctx.store.set((s) => ({
          localRuns: applyRunStep(s.localRuns, {
            runId: run.runId,
            agent: run.agent,
            kind: "started",
            run,
          }),
        }));
      if ((!ask.sessionId || openFork) && target() === key)
        follow(ctx.store.get().localRuns.find((r) => r.runId === run.runId) ?? run);
    } catch (error) {
      notice(localText(lang(), "askFailed", { why: why(lang(), error) }));
    } finally {
      pending.delete(key);
      update();
    }
  }

  el.addEventListener("submit", (event) => {
    event.preventDefault();
    void send();
  });
  prompt.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      void send();
    }
  });

  const segment = (value: LocalAgentAccess, label: string) =>
    h(
      "button",
      {
        class: `segment${access === value ? " is-selected" : ""}`,
        type: "button",
        role: "radio",
        "aria-checked": String(access === value),
        "data-key": `local-access-${value}`,
        "data-access": value,
        onClick: () => {
          access = value;
          update();
        },
      },
      label,
    );

  async function pickImages() {
    const local = ctx.bridge.localAgents;
    if (!local?.pickImages || picking) return;
    const key = target();
    picking = true;
    try {
      const paths = await local.pickImages();
      if (target() !== key) return;
      const all = [...new Set([...images, ...paths])];
      if (all.length > 8) notice(tr("imageLimit"));
      images = all.slice(0, 8);
    } catch (error) {
      notice(tr("imageError", { why: why(lang(), error) }));
    } finally {
      picking = false;
      update();
    }
  }

  function update(following = false): void {
    const key = target();
    if (key !== active) {
      if (following) drafts.delete(active);
      else drafts.set(active, { text: prompt.value, access, images, fork, folder: folder.value });
      active = key;
      if (!following) {
        const draft = drafts.get(key);
        prompt.value = draft?.text ?? "";
        access = draft?.access ?? "read-only";
        images = draft?.images ?? [];
        fork = draft?.fork ?? false;
        folder.value = draft?.folder ?? "~";
      }
    }
    const l = lang();
    const session = selected();
    prompt.setAttribute("aria-label", localText(l, session ? "promptContinue" : "promptNew"));
    prompt.placeholder = session
      ? localText(l, "continuing", { title: session.title })
      : localText(l, "promptNew");
    folder.setAttribute("aria-label", localText(l, "folder"));
    folder.title = localText(l, "folder");
    attachments.hidden = !images.length;
    render(attachments, () =>
      images.map((path) => {
        const name = path.split(/[\\/]/).at(-1) ?? path;
        return h(
          "button",
          {
            type: "button",
            class: "btn btn-xs",
            "aria-label": tr("removeImage", { name }),
            onClick: () => {
              images = images.filter((x) => x !== path);
              update();
            },
          },
          name,
          icon("close", 12),
        );
      }),
    );
    options?.draw();
    dictation?.draw();
    render(row, () => [
      codex && ctx.bridge.localAgents?.pickImages
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-xs btn-outline",
              "aria-label": tr("images"),
              disabled: picking || images.length >= 8,
              onClick: () => void pickImages(),
            },
            icon("plus", 16),
          )
        : null,
      options?.el,
      dictation?.button,
      codex && session?.nativeId
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-xs",
              "aria-pressed": String(fork),
              onClick: () => {
                fork = !fork;
                update();
              },
            },
            tr("forkChat"),
          )
        : null,
      h(
        "div",
        {
          class: "segmented local-access",
          role: "radiogroup",
          "aria-label": localText(l, "access"),
        },
        segment("read-only", localText(l, "readOnly")),
        segment("agent", localText(l, "mayChange")),
      ),
      session
        ? h(
            "button",
            {
              class: "btn btn-xs btn-outline local-new",
              type: "button",
              "data-key": "local-new",
              onClick: startNew,
            },
            localText(l, "newSession"),
          )
        : folder,
      h(
        "button",
        {
          class: "btn btn-primary local-send",
          type: "submit",
          "data-key": "local-send",
          // An agent the core found no program for is read here, never asked.
          disabled: pending.has(key) || !ctx.bridge.localAgents || !runnable(),
        },
        localText(l, running(key) ? "stop" : "send"),
      ),
    ]);
    const shortcut = ctx.platform === "mac" ? "⌘↩" : "Ctrl+Enter";
    hint.textContent =
      access === "agent"
        ? localText(l, "mayChangeHint")
        : localText(l, "sendHint", { key: shortcut });
  }

  update();
  return {
    el,
    update,
    retry(run) {
      const ask = requests.get(run.runId);
      if (!run.sessionBusy || !ask?.sessionId) return undefined;
      return () => {
        if (requests.has(run.runId))
          void submit(
            { ...ask, fork: true },
            selected()?.nativeId === ask.sessionId ? target() : run.runId,
            run.runId,
          );
      };
    },
    setFolder(path) {
      folder.value = path;
    },
    off() {
      dictation?.off();
    },
  };
}
