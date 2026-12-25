/**
 * The window commands (desk.display.*): maximize and restore, the eight snaps (ADR 0128), and moving
 * and resizing the window in use by a step, for keys, the palette and agents. Each acts on the
 * focused window; nothing happens with none. The window manager (crates/desk-wm on the compositor,
 * ADR 0153) runs them, and they come back as its changes (#83: the runtime runs none itself).
 */

import type { CommandSpec } from "../commands";
import type { WindowOp } from "../wm/host";
import type { Fill } from "../wm/types";
import type { ShellCtx } from "./context";
import type { CopyKey } from "./copy";
import { focusedWindow } from "./windows";

/** How far one step moves or resizes a window: the cascade's step. */
export const STEP = 32;

/** A command: its id under desk.display, its title, its words and what it does. */
type Spec = [string, CopyKey, string[], WindowOp];

const snap = (fill: Fill): WindowOp => ({ op: "snap", fill });

/**
 * The eight snaps (ADR 0128): their ids, titles, words and the part each fills, in the order a
 * window's menu shows them as pictures (`desktops/window-places.ts`, issue 1016).
 */
export const SNAPS: [string, CopyKey, string[], Fill][] = [
  ["snap-left", "cmdSnapLeft", ["snap", "left", "half", "왼쪽", "절반"], "left"],
  ["snap-right", "cmdSnapRight", ["snap", "right", "half", "오른쪽", "절반"], "right"],
  ["snap-top", "cmdSnapTop", ["snap", "top", "half", "위쪽", "절반"], "top"],
  ["snap-bottom", "cmdSnapBottom", ["snap", "bottom", "half", "아래쪽", "절반"], "bottom"],
  ["snap-top-left", "cmdSnapTopLeft", ["snap", "quarter", "corner", "사분면"], "top-left"],
  ["snap-top-right", "cmdSnapTopRight", ["snap", "quarter", "corner", "사분면"], "top-right"],
  ["snap-bottom-left", "cmdSnapBottomLeft", ["snap", "quarter", "corner", "사분면"], "bottom-left"],
  [
    "snap-bottom-right",
    "cmdSnapBottomRight",
    ["snap", "quarter", "corner", "사분면"],
    "bottom-right",
  ],
];

export const WINDOW_COMMANDS: Spec[] = [
  [
    "maximize",
    "cmdMaximize",
    ["maximize", "restore", "fill", "최대화", "복원"],
    { op: "maximize" },
  ],
  ...SNAPS.map(([id, title, words, fill]): Spec => [id, title, words, snap(fill)]),
  ["move-left", "cmdMoveLeft", ["move", "left", "옮기기"], { op: "move", dx: -STEP, dy: 0 }],
  ["move-right", "cmdMoveRight", ["move", "right", "옮기기"], { op: "move", dx: STEP, dy: 0 }],
  ["move-up", "cmdMoveUp", ["move", "up", "옮기기"], { op: "move", dx: 0, dy: -STEP }],
  ["move-down", "cmdMoveDown", ["move", "down", "옮기기"], { op: "move", dx: 0, dy: STEP }],
  ["grow-width", "cmdGrowWidth", ["resize", "wider", "크기"], { op: "resize", dw: STEP, dh: 0 }],
  [
    "shrink-width",
    "cmdShrinkWidth",
    ["resize", "narrower", "크기"],
    { op: "resize", dw: -STEP, dh: 0 },
  ],
  ["grow-height", "cmdGrowHeight", ["resize", "taller", "크기"], { op: "resize", dw: 0, dh: STEP }],
  [
    "shrink-height",
    "cmdShrinkHeight",
    ["resize", "shorter", "크기"],
    { op: "resize", dw: 0, dh: -STEP },
  ],
];

/** Define the window commands through `display` (desk.display.<id>). */
export function defineWindowCommands(
  ctx: ShellCtx,
  display: (
    id: string,
    title: CommandSpec["title"],
    keywords: string[],
    run: () => unknown,
  ) => void,
): void {
  for (const [id, title, words, op] of WINDOW_COMMANDS) {
    display(
      id,
      () => ctx.tr(title),
      words,
      () => {
        const window = focusedWindow(ctx);
        if (window) ctx.wm.run(op, window);
      },
    );
  }
}
