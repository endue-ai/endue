import "./workspace.css";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { text } from "../endue/parts";
import { endueSpaceBody } from "../endue/space";
import { communityText } from "../space-community/messages";
import { communityPanel } from "../space-community/panel";
import { projectText } from "../space-projects/controls";
import { spaceProjects } from "../space-projects/panel";
import { workText } from "../space-work/controls";
import { spaceWork } from "../space-work/panel";
import type { Mounted } from "../views";
import { button, messages } from "./controls";
import { spaceDocuments } from "./documents";

interface Section {
  el: HTMLElement;
  draw(): void;
  leave(done: () => void): void;
  off(): void;
}

export function spaceWorkspace(ctx: ShellCtx, id: string): Mounted {
  const card = endueSpaceBody(ctx, id);
  const docs = ctx.bridge.studio?.documents,
    community = ctx.bridge.studio?.community,
    projects = ctx.bridge.studio?.projects,
    work = ctx.bridge.studio?.work;
  if (!docs && !community && !projects && !work) return card;
  const el = h("div", { class: "endue-view", "data-space-workspace": id });
  const nav = h("nav", { class: "endue-actions" });
  const panel = h("div", { class: "space-workspace-panel" });
  el.append(nav, panel);
  let section: Section | undefined;
  let signedOut = false;
  const lang = () => ctx.store.get().lang;
  const available = () => !signedOut && ctx.store.get().endue.spaces.some((s) => s.id === id);
  function close() {
    section?.off();
    section = undefined;
  }
  function open(mount: () => Section) {
    if (!available()) return;
    section = mount();
    draw();
  }
  function draw() {
    if (!available()) close();
    render(nav, () => {
      if (!available()) return [];
      if (section)
        return [
          button(text(ctx, "backToCard"), "overview", () =>
            section?.leave(() => {
              close();
              draw();
            }),
          ),
        ];
      return [
        work &&
          button(workText(lang(), "work"), "work", () =>
            open(() =>
              spaceWork(id, work, lang, () => {
                const detail = ctx.store.get().endue.details[id];
                return detail?.state === "ready" ? detail.value.rooms : [];
              }),
            ),
          ),
        projects &&
          button(projectText(lang(), "projects"), "projects", () =>
            open(() => spaceProjects(id, projects, lang)),
          ),
        community &&
          button(communityText(lang(), "lobby"), "lobby", () =>
            open(() => communityPanel(id, "lobby", community, lang)),
          ),
        docs &&
          button(messages(lang(), "title"), "documents", () =>
            open(() => spaceDocuments(id, docs, lang)),
          ),
        community &&
          button(communityText(lang(), "wall"), "wall", () =>
            open(() => communityPanel(id, "wall", community, lang)),
          ),
      ];
    });
    const content = section?.el ?? card.el;
    if (panel.firstChild !== content) panel.replaceChildren(content);
    else section?.draw();
  }
  const unwatch = ctx.store.watch((s) => [s.endue.state, s.endue.spaces, s.lang], draw);
  const account = ctx.bridge.account?.onChange((s) => {
    if (s.state === "signing-in") return;
    signedOut = s.state === "signed-out";
    close();
    draw();
  });
  draw();
  return {
    el,
    off: () => {
      unwatch();
      account?.();
      close();
      card.off?.();
    },
  };
}
