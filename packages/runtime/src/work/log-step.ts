/**
 * One step of what she does in a folder (`log-view.ts`): a call of hers with what it found or did,
 * or a program with its command, the last lines it prints, how it ended and Stop while it runs. The
 * parts stay the same elements as news comes in, so a press on one lands.
 */
import { attr, h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { WorkKey } from "./copy";
import type { Entry, Program } from "./log";

/** Lines of what a program prints that show without opening it. */
const TAIL = 3;

const ICONS: Record<string, string> = {
  "desk.work.open": "folder",
  "desk.work.read": "file",
  "desk.work.search": "search",
  "desk.work.find": "search",
  "desk.work.edit": "pencil",
  "desk.work.patch": "pencil",
  "desk.work.write": "file-plus",
};

export type Words = (key: WorkKey, params?: Record<string, string | number>) => string;

export interface StepView {
  readonly el: HTMLElement;
  draw(entry: Entry): void;
}

/** How a program stands, in words; nothing for one that ended well. */
const standing = (tr: Words, program: Program): string => {
  if (program.running) return tr("log.running");
  if (program.stopped) return tr("log.stopped");
  if (program.code === 0) return "";
  return program.code === undefined ? tr("log.failed") : tr("log.code", { code: program.code });
};

/** A step that ran no program: one line, and why when it failed. */
export function callStep(tr: Words): StepView {
  const title = h("span", { class: "sr-only" });
  const what = h("span", { class: "work-step-what" });
  const how = h("span", { class: "work-step-how" });
  const why = h("p", { class: "work-step-note" });
  const line = h("div", { class: "work-step-line" });
  const el = h("li", { class: "work-step" }, line, why);
  return {
    el,
    draw(entry) {
      attr(el, "data-state", entry.state);
      const failed = entry.state === "failed";
      const said = failed ? undefined : entry.said;
      if (line.childElementCount === 0)
        line.append(icon(ICONS[entry.command] ?? "terminal", 14), title, what, how);
      // What was found or done says more than what kind of step it was, which stays for a listener.
      title.textContent = said ? `${entry.title}: ` : "";
      what.textContent = said ?? entry.title;
      attr(what, "title", said ?? null);
      how.textContent = failed ? tr("log.failed") : "";
      why.textContent = failed ? (entry.said ?? "") : "";
      why.title = why.textContent;
      why.hidden = why.textContent === "";
    },
  };
}

/** A program she runs; a press opens all that is kept of what it printed. */
export function programStep(tr: Words, stop: (runId: string) => void, grew: () => void): StepView {
  let entry: (Entry & { program: Program }) | undefined;
  let open = false;
  const what = h("code", { class: "work-step-what" });
  const how = h("span", { class: "work-step-how" });
  const line = h(
    "button",
    {
      class: "menu-item work-step-line",
      type: "button",
      onClick: () => {
        open = !open;
        if (entry) draw(entry);
        grew();
      },
    },
    icon("terminal", 14),
    what,
    how,
  );
  const end = h("button", {
    class: "btn btn-xs btn-outline",
    type: "button",
    onClick: () => entry && stop(entry.program.runId),
  });
  const kept = h("p", { class: "work-step-note" });
  const out = h("pre", { class: "desk-code is-wrap work-out", tabindex: "0" });
  const el = h("li", { class: "work-step" }, h("div", { class: "work-step-head" }, line, end));
  el.append(kept, out);

  /** The lines to show: the last few of one that runs or failed, all that are kept once opened. */
  const shown = (program: Program): readonly string[] => {
    const { lines } = program;
    const whole = lines.at(-1) === "" ? lines.slice(0, -1) : lines;
    if (open) return whole;
    const quiet = !program.running && (program.stopped || program.code === 0);
    return quiet ? [] : whole.filter((line) => line.trim() !== "").slice(-TAIL);
  };
  const draw = (now: Entry & { program: Program }) => {
    entry = now;
    const { program } = now;
    const failed = !program.running && !program.stopped && program.code !== 0;
    attr(el, "data-state", program.running ? "working" : failed ? "failed" : "done");
    if (what.textContent !== program.command) what.textContent = program.command;
    attr(what, "title", program.command);
    const stands = standing(tr, program);
    if (how.textContent !== stands) how.textContent = stands;
    attr(line, "aria-expanded", String(open));
    end.hidden = !program.running;
    end.textContent = tr("panel.stop");
    attr(end, "aria-label", tr("panel.stopRun", { command: program.command }));
    kept.textContent = program.kept.length ? tr("log.kept", { what: program.kept.join(", ") }) : "";
    kept.title = kept.textContent;
    kept.hidden = program.kept.length === 0;
    const text = shown(program).join("\n");
    // It follows what is printed until the person scrolls up in it.
    const foot = out.scrollHeight - out.scrollTop - out.clientHeight < 8;
    if (out.textContent !== text) out.textContent = text;
    out.hidden = text === "";
    out.classList.toggle("is-open", open);
    attr(out, "aria-label", program.command);
    if (foot) out.scrollTop = out.scrollHeight;
  };
  return {
    el,
    draw: (now) => {
      if (now.program) draw({ ...now, program: now.program });
    },
  };
}
