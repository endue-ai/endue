/** Eris's tools for apps used together with friends (ADR 0964), over what the desk keeps of them. */
import { friendsText } from "../copy";
import { Lend } from "./lend";
import { Together, type TogetherDeps } from "./together";
import { SHARE, SHARE_TOOL, share, UNSHARE, UNSHARE_TOOL, unshare } from "./tool";

export function mountTogether(deps: TogetherDeps): { together: Together; dispose(): void } {
  const { commands } = deps.ctx.runtime;
  const lang = () => deps.ctx.store.get().lang;
  const together = new Together(deps);
  const lend = new Lend(together);
  const offs = [
    commands?.define(SHARE, {
      title: () => friendsText(lang(), "app.tool"),
      keywords: ["app", "share", "friend", "together", "앱", "공유", "같이", "친구"],
      owner: "desk",
      run: (args) => share(together, lend, args),
      agent: SHARE_TOOL,
      undo: UNSHARE,
    }),
    commands?.define(UNSHARE, {
      title: () => friendsText(lang(), "app.stopTool"),
      keywords: ["app", "stop sharing", "unshare", "공유 멈춰", "공유 멈추기", "공유"],
      owner: "desk",
      run: (args) => unshare(together, args),
      agent: UNSHARE_TOOL,
    }),
  ];
  return {
    together,
    dispose: () => {
      for (const off of offs) off?.();
      together.dispose();
    },
  };
}
