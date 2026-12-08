import type { LocalAgentId, LocalAgentSource } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { localMark } from "../../shell/marks";
import { localName } from "../../system/local-ids";
import { localText } from "./copy";
import { programLine, TABS, tabLabel } from "./model";

export function drawSessionHeader(
  ctx: ShellCtx,
  agent: LocalAgentId,
  head: HTMLElement,
  tabs: HTMLElement,
  source: LocalAgentSource,
  importing: "local" | "archive" | null,
  importFrom: (source: "local" | "archive") => Promise<void>,
  changeTab: (source: LocalAgentSource) => void,
): void {
  const tr = (key: Parameters<typeof localText>[1]) => localText(ctx.store.get().lang, key);
  const s = ctx.store.get();
  const info = s.localAgents.find((a) => a.id === agent);
  const button = (from: "local" | "archive") =>
    h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-key": `local-import-${from}`,
        "data-import": from,
        disabled: Boolean(importing) || !info,
        "aria-busy": String(importing === from),
        onClick: () => void importFrom(from),
      },
      tr(from === "local" ? "importSessions" : "importArchive"),
    );
  render(head, () => [
    h(
      "span",
      { class: "avatar agent-avatar local-badge", "aria-hidden": "true" },
      localMark(agent),
    ),
    h(
      "div",
      { class: "agent-who" },
      h("div", { class: "agent-name" }, localName(s.localAgents, agent)),
      h("div", { class: "agent-meta" }, info ? programLine(s.lang, info) : ""),
    ),
    h("div", { class: "local-actions" }, button("local"), button("archive")),
  ]);
  render(tabs, () =>
    TABS.map((tab) =>
      h(
        "button",
        {
          class: `segment${tab === source ? " is-selected" : ""}`,
          type: "button",
          role: "tab",
          "aria-selected": String(tab === source),
          "data-key": `local-tab-${tab}`,
          "data-tab": tab,
          onClick: () => changeTab(tab),
        },
        tabLabel(s.lang, info, tab),
      ),
    ),
  );
  tabs.setAttribute("aria-label", tr("tabs"));
}
