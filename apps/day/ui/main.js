// endue.day: the Today card (ADR 0813). The tested modules take the context from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { createDay } from "./card.js";
import { createView } from "./view.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, onChange, language } = ctx.messages;
    /** @type {ReturnType<typeof createDay> | undefined} */
    let card;
    const view = createView(
      document,
      {
        connect: (kind) => card?.connect(kind),
        all: () => card?.all(),
        morning: (on) => card?.morning(on),
        again: () => card?.again(),
      },
      t,
      language,
    );
    view.label();
    view.wire();
    card = createDay(/** @type {any} */ (ctx), view, { win: window });
    onChange(() => {
      view.label();
      card?.redraw();
    });
    await card.start();
  },
});
