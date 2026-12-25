// endue.agents: every agent as a card in one interface (ADR 0112). The person's endue AI agents
// through studio.* and the agent programs on this computer through agents.*, on the public SDK and
// bridge only, as a community app would. The tested modules take the bridge from here.
import { defineUiApp } from "@endue-ai/app-sdk";
import { confirmDialog, defineElements } from "@endue-ai/ui";
import { installAgentCommands } from "./agent-commands.js";
import { createApp } from "./app.js";
import { follow, t, useMessages } from "./say.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    useMessages(ctx.messages);
    /** @type {import("./app.js").App | undefined} */
    let app;
    const on = () => /** @type {import("./app.js").App} */ (app);
    /** The agent on screen's id in its source. */
    const shownId = () => on().route.key?.slice(on().route.key?.indexOf(":") + 1) ?? "";
    const view = createView(document, {
      home: (tab) => on().home(tab),
      create: () => on().create(),
      studio: (key, facet) => on().studio(key, facet),
      facet: (facet) => on().facet(facet),
      back: () => on().back(),
      refresh: () => void on().refresh(),
      openPair: () => void on().openPair(),
      signIn: () => void on().signIn(),
      filter: (change) => on().filter(change),
      boardAgent: (key) => on().boardAgent(key),
      openRow: (row) => void on().openRow(row),
      stopRun: (runId) => void on().stopRun(runId),
      save: (facet, values) => {
        const key = on().route.key ?? "";
        if (key.startsWith("local:")) on().local(shownId(), facet, values);
        else void on().studioActions.save(shownId(), facet, values);
      },
      act: (action) => {
        const key = on().route.key ?? "";
        if (key.startsWith("local:")) on().local(shownId(), action);
        else void on().studioActions.act(shownId(), action);
      },
      entry: (id) => {
        const key = on().route.key ?? "";
        if (key.startsWith("local:")) on().local(shownId(), "open", { id });
        else void on().studioActions.restore(shownId(), Number(id));
      },
      confirmDelete: (typed) => void on().studioActions.confirmDelete(shownId(), typed),
      cancelDelete: () => on().studioActions.cancelDelete(shownId()),
      chat: {
        send: (text) => on().chat(shownId()).send(text),
        stop: () => void on().chat(shownId()).stop(),
        access: (access) => on().chat(shownId()).setAccess(access),
        fresh: () => on().local(shownId(), "new-session"),
        open: (id) => on().local(shownId(), "open", { id }),
        older: () => on().chat(shownId()).older(),
        more: () => on().moreSessions(shownId()),
        preview: (id) => on().preview(shownId(), id),
        link: (href) => void on().studioActions.link(href),
      },
      flow: {
        mode: (mode) => on().flow.mode(mode),
        find: (query) => void on().flow.find(query),
        select: (slug) => on().flow.select(slug),
        use: (slug) => void on().flow.use(slug),
        build: (fields) => void on().flow.build(fields),
      },
      goal: {
        type: (goal) => on().goals.type(goal),
        start: (retry) => void on().goals.start(retry),
        cancel: () => void on().goals.cancel(),
        approve: () => void on().goals.approve(),
        undo: () => on().goals.undo(),
        manual: () => on().flow.mode("build"),
      },
      // The whole catalog, here: the query cleared and every published agent read again.
      catalogPage: () => {
        void on().flow.find("");
        void on().flow.browse();
      },
    });
    app = createApp(ctx, view, {
      confirm: confirmDialog,
      approve: ({ prompt, folder, agent }) => {
        const message = document.createElement("pre");
        message.className = "ask-detail desk-code is-wrap";
        message.textContent = prompt;
        return confirmDialog({
          title: t("approve.title"),
          body: [t("approve.text", { agent, folder: folder || t("approve.folder") }), message],
          action: t("approve.yes"),
        });
      },
    });
    // A change of the desk's language: the page's words and the model's, drawn again.
    follow(
      ctx.messages,
      () => view.words(),
      () => on().redraw(),
    );
    installAgentCommands(ctx, app);
    // Signing in happens in the desk's account menu: look again when the person comes back.
    window.addEventListener("focus", () => {
      if (on().sides.endue.state === "signed-out") void on().refreshEndue();
    });
    // The board follows endue AI as the web's does: every 30 seconds while Activity shows.
    setInterval(() => {
      const { page, tab } = on().route;
      if (!document.hidden && page === "home" && tab === "activity") void on().refreshEndue();
    }, 30_000);
    await app.ready;
  },
});
