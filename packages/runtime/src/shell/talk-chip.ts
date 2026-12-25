/**
 * The talk line's chip (ADR 0460, after ADR 0407): `[face] To <agent>` names the agent the next
 * line goes to, over the open line with what else goes with it (ADR 0729). It is hidden while the
 * line goes to Eris and while it is folded, where the line itself names the agent. Its press puts
 * the caret in the line; its close button sends the line to Eris again.
 */

import { chooseTalk, openTalk } from "./agent-floats";
import { agentFace, agentLabel, agentOfView } from "./agent-ref";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";
import { currentAddress, type TalkAddress } from "./talk-address";

/** What an address is called: the agent's name, or "Talk to Eris". */
export function addressName(ctx: ShellCtx, address: TalkAddress): string {
  if (address.kind === "eris") return ctx.tr("composerLabel");
  const ref = agentOfView(address.view);
  return ref ? agentLabel(ctx.store.get(), ref) : address.agent;
}

/** Mount the chip; `changed` runs after a clear. */
export function talkChip(ctx: ShellCtx, changed: () => void) {
  const text = h("span", { class: "talk-chip-text" });
  const face = h("span", { class: "talk-chip-face", "aria-hidden": "true" });
  const pin = h(
    "button",
    {
      class: "desk-chip talk-chip-pin",
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        openTalk(ctx);
      },
    },
    face,
    text,
  );
  const clear = h(
    "button",
    {
      class: "icon-button talk-chip-clear",
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        chooseTalk(ctx, null);
        changed();
      },
    },
    icon("close", 12),
  );
  const el = h("span", { class: "talk-chip" }, pin, clear);
  /** Draw it for the address now; `open` says the line is, where alone it shows. */
  const draw = (open = true) => {
    const s = ctx.store.get();
    const address = currentAddress(s);
    clear.setAttribute("aria-label", ctx.tr("talkClear"));
    el.hidden = address.kind === "eris" || !open;
    if (address.kind === "eris") {
      // Hidden, it still names itself: what a line goes to with no agent chosen.
      pin.setAttribute("aria-label", ctx.tr("composerLabel"));
      return address;
    }
    pin.removeAttribute("aria-label");
    const name = addressName(ctx, address);
    text.textContent = ctx.tr("talkTo", { x: name });
    pin.dataset.kind = address.local ? "local" : "agent";
    const ref = agentOfView(address.view);
    if (ref && face.dataset.view !== `${ref.view} ${name}`) {
      face.dataset.view = `${ref.view} ${name}`;
      face.replaceChildren(agentFace(s, ref, 12));
    }
    pin.title = name;
    return address;
  };
  return { el, draw };
}
