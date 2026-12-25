import type { LocalAgentSessionSort, LocalAgentSortDirection } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { type LocalCopyKey, localText } from "./copy";

const KEY = "desk.agents.claude-session-layout";

export interface SessionLayout {
  groupBy: "folder" | "none";
  sortBy: LocalAgentSessionSort;
  direction: LocalAgentSortDirection;
}

export function mountSessionLayout(ctx: ShellCtx, changed: (sortChanged: boolean) => void) {
  const { settings, preferences } = ctx.runtime;
  const read = (): SessionLayout => {
    const saved = settings.get<Partial<SessionLayout> | undefined>(KEY);
    return {
      groupBy: saved?.groupBy === "none" ? "none" : "folder",
      sortBy: saved?.sortBy === "created" || saved?.sortBy === "title" ? saved.sortBy : "updated",
      direction: saved?.direction === "asc" ? "asc" : "desc",
    };
  };
  let current = read();
  const button = h("button", {
    class: "btn btn-xs",
    type: "button",
    "aria-expanded": "false",
  });
  const panel = h("div", { class: "local-layout-options", hidden: true });
  button.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });

  const tr = (key: LocalCopyKey) => localText(ctx.store.get().lang, key);
  function select<K extends keyof SessionLayout>(
    key: K,
    label: LocalCopyKey,
    choices: readonly (readonly [SessionLayout[K], LocalCopyKey])[],
  ) {
    const caption = tr(label);
    const field = h("select", {
      class: "input desk-select",
      "data-key": `local-${key}`,
      "aria-label": caption,
    });
    for (const [value, text] of choices) field.append(h("option", { value }, tr(text)));
    field.value = current[key];
    field.addEventListener("change", () => {
      const choice = choices.find(([value]) => value === field.value);
      if (choice) preferences.set(KEY, { ...current, [key]: choice[0] });
    });
    return h("label", {}, caption, field);
  }
  function draw() {
    button.textContent = tr("organize");
    render(panel, () => [
      select("groupBy", "groupBy", [
        ["folder", "byFolder"],
        ["none", "noGrouping"],
      ]),
      select("sortBy", "sortBy", [
        ["updated", "sortUpdated"],
        ["created", "sortCreated"],
        ["title", "sortTitle"],
      ]),
      select("direction", "sortDirection", [
        ["desc", "sortDescending"],
        ["asc", "sortAscending"],
      ]),
    ]);
  }

  const off = settings.onChange((keys) => {
    if (!keys.includes(KEY)) return;
    const next = read();
    const sortChanged = current.sortBy !== next.sortBy || current.direction !== next.direction;
    current = next;
    draw();
    changed(sortChanged);
  });
  draw();
  return { button, panel, draw, get: () => current, off };
}
