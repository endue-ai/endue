/**
 * endue.ai's / palette in an agent's composer (ADR 0752): typing `/` at the start opens it with the
 * built-in `/rename` and the agent's skill commands, read once from endue AI; it narrows as the
 * person types, and arrows, Enter or Tab, a click and Escape work as in a menu. A line that starts
 * with a command's label names its tool, so the run calls it; `/rename <name>` renames the
 * conversation without a run.
 */
import type { StudioSkillCommand } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { h, render } from "../../../shell/dom";
import type { EndueKey } from "../copy";
import { text } from "../parts";

export interface Palette {
  /** The tool a line names, the longest label first; none for plain words. */
  toolFor(line: string): string | undefined;
  /** Run the line when it is a built-in command; whether it was. */
  run(line: string): boolean;
}

interface Entry {
  label: string;
  description?: string;
  tool?: string;
  builtin?: true;
  confirms?: boolean;
}

const RENAME = "/rename";

export function threadPalette(
  ctx: ShellCtx,
  composerEl: HTMLElement,
  agentId: string,
  /** The conversation shown, if there is one yet. */
  conversation: () => string | undefined,
  /** A conversation was renamed: the lists read it again. */
  renamed: () => void,
): Palette | undefined {
  const bridge = ctx.bridge.studio?.thread;
  const field = composerEl.querySelector<HTMLTextAreaElement>("[data-key=thread-field]");
  const zone = composerEl.querySelector<HTMLElement>(".thread-compose") ?? composerEl;
  if (!field || !bridge?.commands) return undefined;
  const commands = bridge.commands;
  const t = (key: EndueKey) => text(ctx, key);
  const el = h("div", {
    class: "thread-palette",
    role: "listbox",
    "aria-label": t("paletteLabel"),
    "data-palette": "",
    hidden: true,
  });
  const note = h("p", {
    class: "thread-blocked",
    role: "status",
    "data-palette-note": "",
    hidden: true,
  });
  zone.prepend(el, note);
  let skills: StudioSkillCommand[] | undefined;
  let reading = false;
  let shown: Entry[] = [];
  let at = 0;

  const entries = (): Entry[] => [
    { label: RENAME, description: t("paletteRename"), builtin: true },
    ...(skills ?? []).map((s) => ({
      label: s.label,
      ...(s.description ? { description: s.description } : {}),
      ...(s.tool ? { tool: s.tool } : {}),
      confirms: s.confirms,
    })),
  ];

  async function read() {
    if (skills || reading) return;
    reading = true;
    skills = await commands(agentId).catch(() => []);
    reading = false;
    update();
  }

  const say = (key: EndueKey | "") => {
    note.hidden = !key;
    note.textContent = key ? t(key) : "";
  };

  function update() {
    const v = field?.value ?? "";
    const typing = v.startsWith("/") && !v.includes("\n");
    // Past a whole label and a space, the person is writing the command's words: it closes.
    const past = entries().some((e) => v.toLowerCase().startsWith(`${e.label.toLowerCase()} `));
    if (!typing || past) return close();
    void read();
    const q = v.toLowerCase();
    shown = entries().filter((e) => e.label.toLowerCase().startsWith(q));
    if (!shown.length) shown = entries().filter((e) => e.label.toLowerCase().includes(q.slice(1)));
    at = Math.min(at, Math.max(shown.length - 1, 0));
    draw();
  }

  function close() {
    shown = [];
    at = 0;
    draw();
  }

  function pick(e: Entry | undefined) {
    if (!e || !field) return;
    field.value = `${e.label} `;
    field.dispatchEvent(new Event("input"));
    field.focus();
    close();
  }

  function draw() {
    el.hidden = !shown.length;
    field?.setAttribute("aria-expanded", shown.length ? "true" : "false");
    const group = (key: EndueKey, rows: Entry[]) =>
      rows.length
        ? [
            h("p", { class: "thread-palette-group" }, t(key)),
            ...rows.map((e) => {
              const i = shown.indexOf(e);
              return h(
                "button",
                {
                  class: "menu-item thread-palette-item",
                  type: "button",
                  role: "option",
                  "aria-selected": i === at ? "true" : "false",
                  "data-command": e.label,
                  onMousedown: (ev: MouseEvent) => ev.preventDefault(),
                  onClick: () => pick(e),
                },
                h("span", { class: "thread-palette-label" }, e.label),
                e.description ? h("span", { class: "thread-palette-sub" }, e.description) : null,
                e.confirms ? h("span", { class: "tag" }, t("paletteConfirms")) : null,
              );
            }),
          ]
        : [];
    render(el, () => [
      ...group(
        "paletteSystem",
        shown.filter((e) => e.builtin),
      ),
      ...group(
        "paletteAgent",
        shown.filter((e) => !e.builtin),
      ),
    ]);
  }

  field.addEventListener("input", () => {
    say("");
    update();
  });
  field.addEventListener("blur", () => close());
  field.addEventListener(
    "keydown",
    (e) => {
      if (!shown.length || e.isComposing) return;
      const keys: Record<string, () => void> = {
        ArrowDown: () => {
          at = (at + 1) % shown.length;
          draw();
        },
        ArrowUp: () => {
          at = (at - 1 + shown.length) % shown.length;
          draw();
        },
        Enter: () => pick(shown[at]),
        Tab: () => pick(shown[at]),
        Escape: close,
      };
      const act = e.shiftKey ? undefined : keys[e.key];
      if (!act) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      act();
    },
    { capture: true },
  );

  return {
    toolFor(line) {
      const v = line.trim();
      let best: StudioSkillCommand | undefined;
      for (const s of skills ?? []) {
        if (!s.tool || !(v === s.label || v.startsWith(`${s.label} `))) continue;
        if (!best || s.label.length > best.label.length) best = s;
      }
      return best?.tool;
    },
    run(line) {
      const v = line.trim();
      if (v !== RENAME && !v.startsWith(`${RENAME} `)) return false;
      const title = v.slice(RENAME.length).trim();
      const shown = conversation();
      if (!shown) {
        say("paletteNoConversation");
        return true;
      }
      if (!title) {
        say("paletteRenameNeeds");
        field.value = `${RENAME} `;
        field.focus();
        return true;
      }
      const update = ctx.bridge.studio?.side?.update;
      if (!update) return false;
      void update(shown, { title }).then(
        () => {
          say("paletteRenamed");
          renamed();
        },
        () => say("paletteRenameFailed"),
      );
      return true;
    },
  };
}
