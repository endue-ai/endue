// endue.mac-windows: the Mac's windows as live cards on the desk; a press brings the real window in
// front of the desk, and the windows' places are kept and put back. A card kept on the desk opens
// another window of this app, which shows that one Mac window as a picture (`picture.js`). The
// tested modules take the context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { createLive, OPEN } from "./live.js";
import { claimFor, createPicture } from "./picture.js";
import { createPictureView } from "./picture-view.js";
import { createView, label } from "./view.js";

/** Live only while the page is seen: no pictures are taken for a hidden window. */
const whileSeen = (/** @type {{ start(): void, stop(): void }} */ live) => {
  const seen = () => (document.visibilityState === "hidden" ? live.stop() : live.start());
  document.addEventListener("visibilitychange", seen);
  seen();
};

/** A view that shows nothing: the commands of a picture window keep and put back unseen. */
const UNSEEN = {
  cards() {},
  shot() {},
  problem() {},
  os() {},
  loading() {},
  status() {},
};

/**
 * The palette's commands, answered by whichever window of this app is in use: the result comes
 * back as a notice, since the page may be hidden or a picture.
 * @param {any} ctx
 * @param {() => ReturnType<typeof createLive> | undefined} liveOf
 */
function answerCommands(ctx, liveOf) {
  const notice = (/** @type {string} */ body) =>
    ctx.bridge
      .call("ui.notify", {
        title: ctx.messages.t("title"),
        body,
        level: "info",
        scope: { permission: "ui:notify" },
      })
      .catch(() => {});
  ctx.commands.on("endue.mac-windows.keep", async () => {
    const kept = await liveOf()?.keep();
    if (kept) void notice(kept.text);
    return kept;
  });
  ctx.commands.on("endue.mac-windows.put-back", async () => {
    const back = await liveOf()?.putBack();
    if (back) void notice(back.text);
    return back;
  });
}

/** @param {any} ctx @param {import("./pictures.js").Picture} picture @param {boolean} took */
async function mountPicture(ctx, picture, took) {
  const { t, onChange } = ctx.messages;
  /** @type {ReturnType<typeof createPicture> | undefined} */
  let live;
  const view = createPictureView(
    document,
    {
      lift: () => void live?.lift(),
      list: () => void ctx.commands.run(OPEN, { app: ctx.appId }).catch(() => {}),
    },
    t,
  );
  label(document, t);
  live = createPicture(ctx, view, picture);
  /** @type {ReturnType<typeof createLive> | undefined} */
  let unseen;
  answerCommands(ctx, () => {
    unseen ??= createLive(ctx, UNSEEN);
    return unseen;
  });
  onChange(() => {
    label(document, t);
    view.relabel();
  });
  await live.load(took);
  whileSeen(live);
}

/** @param {any} ctx */
async function mountCards(ctx) {
  const { t, onChange } = ctx.messages;
  /** @type {ReturnType<typeof createLive> | undefined} */
  let live;
  const view = createView(
    document,
    {
      press: (id) => void live?.press(id),
      pin: (id) => void live?.pin(id),
      // What failed is on the status line by now.
      keep: () => void live?.keep().catch(() => {}),
      putBack: () => void live?.putBack().catch(() => {}),
      allow: () => void live?.allow(),
      askOs: (permission) => void live?.askOs(permission),
    },
    t,
  );
  label(document, t);
  live = createLive(ctx, view);
  onChange(() => {
    label(document, t);
    view.speak();
    view.cards(live?.groups() ?? [], live?.shots() ?? new Map());
  });
  answerCommands(ctx, () => live);
  await live.load();
  whileSeen(live);
}

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    /** @type {{ picture?: import("./pictures.js").Picture, took: boolean }} */
    let claimed = { took: false };
    try {
      claimed = await claimFor(ctx, Date.now());
    } catch {
      // The settings could not be read: the cards page, which needs none.
    }
    if (claimed.picture) await mountPicture(ctx, claimed.picture, claimed.took);
    else await mountCards(ctx);
  },
});
