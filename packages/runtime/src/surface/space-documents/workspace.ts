import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { text } from "../endue/parts";
import { endueSpaceBody } from "../endue/space";
import type { Mounted } from "../views";
import { button, messages } from "./controls";
import { spaceDocuments } from "./documents";

export function spaceWorkspace(ctx: ShellCtx, id: string): Mounted {
  const card = endueSpaceBody(ctx, id),
    api = ctx.bridge.studio?.documents;
  if (!api) return card;
  const el = h("div", { class: "endue-view", "data-space-workspace": id });
  const nav = h("nav", { class: "endue-actions" });
  const panel = h("div", { class: "space-workspace-panel" });
  el.append(nav, panel);
  let docs: ReturnType<typeof spaceDocuments> | undefined;
  let signedOut = false;
  const available = () => !signedOut && ctx.store.get().endue.spaces.some((s) => s.id === id);
  function close() {
    docs?.off();
    docs = undefined;
  }
  function draw() {
    if (!available()) close();
    const title = messages(ctx.store.get().lang, "title");
    render(nav, () =>
      available()
        ? [
            docs
              ? button(text(ctx, "backToCard"), "overview", () => {
                  docs?.leave(() => {
                    close();
                    draw();
                  });
                })
              : button(title, "documents", () => {
                  if (available()) {
                    docs = spaceDocuments(id, api!, () => ctx.store.get().lang);
                    draw();
                  }
                }),
          ]
        : [],
    );
    const content = docs?.el ?? card.el;
    if (panel.firstChild !== content) panel.replaceChildren(content);
    else docs?.draw();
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
