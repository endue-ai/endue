/**
 * The agent bar's New agent, at the end of the agents, and New space and Browse spaces, at the end
 * of the spaces, as endue.ai's own left bar has them. Folded, each is an icon button the bar's
 * tooltip names, as it names every control (issue 1017); unfolded (bar-unfold.ts), each is a row
 * of the list (bar-list.ts) with its dashed face and its name. New agent opens the Agents app on
 * its New agent page (`endue.agents.new`), or endue.ai's when the desk has no Agents; New space
 * opens the desk's space creation form.
 */
import { endueText } from "../surface/endue/copy";
import { NEW_SPACE_VIEW, SPACE_DIRECTORY_VIEW, WEB } from "../system/endue";
import { NEW_AGENT, runInAgents } from "../system/endue-studio";
import { showOnDesk } from "../system/endue-web";
import { withTip } from "./bar-tip";
import type { ShellCtx } from "./context";
import { type Lang, shellText } from "./copy";
import { h } from "./dom";
import { icon } from "./icons";
import { openView } from "./windows";

/** One of the bar's words in `lang`, `n` in place of `{n}` (the shell's catalog, `shell.bar.*`). */
export function barWord(lang: Lang, key: BarWord, n = 0): string {
  return shellText(lang, `bar.${key}`, { n });
}
type BarWord = "more" | "moreEndue" | "newAgent" | "newAgentLabel" | "newSpace" | "newSpaceLabel";

/** The Agents app, and its command that opens its New agent page. */
export { AGENTS, NEW_AGENT } from "../system/endue-studio";
/** The new agent page for a host without the native Agents app. */
export const NEW_AGENT_PAGE = `${WEB}/agents/new`;

/**
 * Folded, an icon button whose name is its tooltip; unfolded, a row of the list with a dashed face,
 * round for an agent and with a button's corners for a space, and its name beside it, a space's
 * lower.
 */
function newControl(
  kind: "agent" | "space",
  key: string,
  label: string,
  caption: string,
  unfolded: boolean,
  onClick: () => void,
  glyph: "plus" | "target" = "plus",
): HTMLButtonElement {
  if (unfolded) {
    const space = kind === "space" ? " bar-row-space" : "";
    return h(
      "button",
      {
        class: `menu-item bar-row${space} bar-new bar-new-${kind}`,
        type: "button",
        "data-key": key,
        "aria-label": label,
        onClick,
      },
      h("span", { class: "bar-face bar-new-face", "aria-hidden": "true" }, icon(glyph, 16)),
      h("span", { class: "bar-row-text" }, h("span", { class: "bar-row-name" }, caption)),
    );
  }
  const button = h(
    "button",
    {
      class: `icon-button bar-new bar-new-${kind}`,
      type: "button",
      "data-key": key,
      "aria-label": label,
      onClick,
    },
    icon(glyph, 18),
  );
  return withTip(button, () => [label]);
}

/**
 * Open the Agents app on its New agent page: its window first, then its command, asked again
 * while the app is still registering it. endue.ai's page when the desk has no Agents.
 */
export async function openNewAgent(ctx: ShellCtx): Promise<void> {
  try {
    await runInAgents(ctx, NEW_AGENT);
  } catch {
    await showOnDesk(ctx, NEW_AGENT_PAGE);
  }
}

/** New agent, last in the agents' group, in the bar's form (`unfolded`). */
export function newAgentControl(ctx: ShellCtx, lang: Lang, unfolded = false): HTMLButtonElement {
  return newControl(
    "agent",
    "agents-new",
    barWord(lang, "newAgentLabel"),
    barWord(lang, "newAgent"),
    unfolded,
    () => {
      ctx.store.set({ popover: null });
      void openNewAgent(ctx).catch(() => undefined);
    },
  );
}

/** New space, last in the spaces group, opens the native form. */
export function newSpaceControl(ctx: ShellCtx, lang: Lang, unfolded = false): HTMLButtonElement {
  return newControl(
    "space",
    "spaces-new",
    barWord(lang, "newSpaceLabel"),
    barWord(lang, "newSpace"),
    unfolded,
    () => {
      ctx.store.set({ popover: null });
      void openView(ctx, NEW_SPACE_VIEW);
    },
  );
}

export function browseSpacesControl(
  ctx: ShellCtx,
  lang: Lang,
  unfolded: boolean,
): HTMLButtonElement {
  const label = endueText(lang, "dirBrowse");
  return newControl(
    "space",
    "spaces-browse",
    label,
    label,
    unfolded,
    () => {
      ctx.store.set({ popover: null });
      void openView(ctx, SPACE_DIRECTORY_VIEW);
    },
    "target",
  );
}
