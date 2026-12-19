/**
 * desk.windows.body (ADR 0823): where a window's app is drawn on the desk's page, in CSS pixels
 * from the page's top left, with the page's own size, so an app can lay something of the OS
 * exactly over its window: Mac Windows puts the real Mac window where its picture is. With
 * `sight`, a window out of sight or a desk zoomed out is first brought in at 100%, the canvas
 * gliding there (`glide.ts`, ADR 0804), as a window brought into sight does. An app asks of its own
 * windows only; the person and the desk of any.
 */
import type { CommandCaller } from "../commands";
import { type Box, boxOf, windowBox } from "../eris/errand-targets";
import { appOf } from "../instances";
import { glide } from "../islands/glide";
import { screenOf } from "../islands/mount";
import { edit, windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import { IDLE } from "../shell/ticker";
import { outWindows } from "../surface/placed";
import { zoomOf } from "../sweep/group";
import type { Offset, Rect } from "../wm/types";
import { argsOf, drawnRect, failed, sayOf, WINDOW_ARG } from "./target";

export const BODY = "desk.windows.body";

export type BodyCtx = Pick<
  ShellCtx,
  "store" | "wm" | "runtime" | "ticker" | "reduced" | "pages" | "held"
>;

/** What desk.windows.body answers: the app's box on the page, the page's size, the zoom drawn at. */
export interface Body {
  window: string;
  x: number;
  y: number;
  w: number;
  h: number;
  page: { w: number; h: number };
  zoom: number;
}

const BODY_ARGS = {
  type: "object",
  properties: {
    window: WINDOW_ARG,
    sight: {
      type: "boolean",
      description: "Bring it into sight at 100% first, the canvas gliding there.",
    },
  },
  additionalProperties: false,
};

/** Whether `caller` may ask where window `id` is: the person, the desk, or the app it belongs to. */
export function mayAsk(caller: string | undefined, id: string): boolean {
  return caller === undefined || caller === "desk" || appOf(id) === caller;
}

/**
 * The pan that brings `rect` (on the canvas) wholly on a `screen` at 100%, moving the canvas as
 * little as it can: one too large for the screen shows its top left (desk-wm `reveal`).
 */
export function panToShow(rect: Rect, pan: Offset, screen: { w: number; h: number }): Offset {
  const fit = (at: number, length: number, room: number) =>
    length >= room || at < 0 ? -at : at + length > room ? room - at - length : 0;
  const x = rect.x + pan.x;
  const y = rect.y + pan.y;
  return { x: pan.x + fit(x, rect.w, screen.w), y: pan.y + fit(y, rect.h, screen.h) };
}

/** Resolve on the ticker's next frame, once what the last edit changed is drawn. */
function nextFrame(ctx: Pick<ShellCtx, "ticker">): Promise<void> {
  return new Promise((resolve) => {
    let first = true;
    const off = ctx.ticker.add(() => {
      if (first) {
        first = false;
        return undefined;
      }
      off();
      resolve();
      return IDLE;
    });
  });
}

const tidy = (n: number) => Math.round(n * 100) / 100;

/** A window's border and title bar, as desk-wm draws them (`host/tabs.rs`), at 100%. */
const BORDER = 1;
const TITLE = 36;

/**
 * Where window `id`'s app is drawn in `host`: its pane's body where its DOM lies, else the window
 * less its border and title bar, as large as the zoom draws them.
 */
function appBox(host: HTMLElement, ctx: BodyCtx, id: string, frame: Box, zoom: number): Box {
  const section =
    ctx.pages?.section(id, host) ??
    [...host.querySelectorAll<HTMLElement>(".surface[data-surface]")].find(
      (el) => el.dataset.surface === id,
    );
  const body = section?.querySelector(".pane-body");
  if (body && body.getClientRects().length > 0) return boxOf(body, host, ctx.pages);
  const [side, top] = [BORDER * zoom, (BORDER + TITLE) * zoom];
  return {
    x: frame.x + side,
    y: frame.y + top,
    w: Math.max(0, frame.w - 2 * side),
    h: Math.max(0, frame.h - top - side),
  };
}

/** Bring window `id` of the desktop in front into sight at 100%; whether anything moved. */
async function bringIn(ctx: BodyCtx, id: string): Promise<boolean> {
  const s = ctx.store.get();
  const p = windowsOf(s).find((w) => w.id === id);
  if (!p || p.floating) return false;
  let moved = false;
  if (zoomOf(s) !== 1) {
    await edit(ctx, { op: "zoom", to: 1 });
    moved = true;
  }
  const now = ctx.store.get();
  const pan = panOf(now);
  const to = panToShow(drawnRect(ctx, p), pan, screenOf(now));
  if (to.x !== pan.x || to.y !== pan.y) {
    await glide(ctx, to);
    // The desk's own rule (the rail, the canvas's extent) has the last word.
    await edit(ctx, { op: "reveal", id });
    moved = true;
  }
  return moved;
}

export function defineBodyCommand(root: HTMLElement, ctx: BodyCtx): () => void {
  const say = sayOf(ctx);
  return ctx.runtime.commands.define(BODY, {
    title: () => say("body"),
    keywords: ["window", "where", "screen", "body", "창", "위치"],
    owner: "desk",
    argsSchema: BODY_ARGS,
    run: async (args: unknown, from: CommandCaller): Promise<Body> => {
      const a = argsOf(args);
      const s = ctx.store.get();
      const given = a.window;
      if (given !== undefined && typeof given !== "string") throw failed("window is a window's id");
      const id = given ?? s.focused;
      if (!id) throw failed(say("noWindow"));
      if (!mayAsk(from.caller, id)) throw failed(say("notYours"));
      if (outWindows(s).some((p) => p.id === id)) throw failed(say("bodyOut"));
      if (!windowsOf(s).some((p) => p.id === id)) throw failed(say("notHere"));
      if (a.sight === true && (await bringIn(ctx, id))) await nextFrame(ctx);
      const doc = root.ownerDocument;
      const host = doc.documentElement;
      const frame = windowBox(host, id, ctx);
      if (!frame) throw failed(say("notHere"));
      const zoom = windowsOf(ctx.store.get()).find((p) => p.id === id)?.floating
        ? 1
        : zoomOf(ctx.store.get());
      const body = appBox(host, ctx, id, frame, zoom);
      const view = doc.defaultView;
      return {
        window: id,
        x: tidy(body.x),
        y: tidy(body.y),
        w: tidy(body.w),
        h: tidy(body.h),
        page: { w: view?.innerWidth ?? 0, h: view?.innerHeight ?? 0 },
        zoom,
      };
    },
  });
}
