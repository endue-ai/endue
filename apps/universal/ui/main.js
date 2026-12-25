// desk.universal: universal views (ADR 0087) on one overlay, with the public SDK only, as a
// community app would. desk.universal.open { view | id | file | url | data, type?, title?, params?,
// notice? } draws one, or a page of them (ADR 0103); desk.universal.drafting and desk.universal.preview are Eris's (ADR 0073, 0102): the
// drafting state at once, then the preview's choice; desk.universal.build opens the view builder;
// desk.universal.folder { path } answers a folder as universal data. The overlay covers the desk, so
// it always shows its way out: Close, Escape, a press beside the view (leave.js). The desk closes it
// `aside` when the person asks for an app's window: the builder and a preview that waits are kept.
import "@endue-ai/ui";
import { defineUiApp, madeFor, parseYaml } from "@endue-ai/app-sdk";
import { refuseAgentCommandSource } from "./agents.js";
import { createBuilder } from "./builder.js";
import { folderData } from "./folder.js";
import { createLeave } from "./leave.js";
import { isView, openedFor } from "./open.js";
import { createScreen } from "./screen.js";

const FS = /** @type {const} */ ("fs:read");

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t } = ctx.messages;
    const root = /** @type {HTMLElement} */ (document.getElementById("root"));
    const screen = createScreen(root, ctx);
    /** Whether the builder was put aside for a window: Build opens it as it was left. */
    let left = false;
    /** @param {boolean} building */
    const mode = (building) => {
      if (!building) builder.cancelLoad();
      root.toggleAttribute("data-building", building);
      builder.element.hidden = !building;
    };
    const builder = createBuilder(root, ctx, {
      saved(view) {
        left = false;
        mode(false);
        const where = `~/.desk/views/${view.id}.yaml`;
        const action = {
          title: () => t("notice.edit"),
          command: "desk.universal.build",
          args: { id: view.id },
        };
        const notice = { text: () => t("notice.saved", { where }), action };
        screen.open(view, { notice, viewFor: { id: view.id } });
      },
      cancelled: () => close(),
    });
    mode(false);
    /** @param {string} path @param {import("@endue-ai/bridge").ViewFor} view who it is read for */
    const read = async (path, view) => {
      const scope = { permission: FS, paths: [path] };
      const file = await ctx.bridge.call("fs.read", { path, encoding: "utf8", scope, view });
      return file.encoding === "base64"
        ? new TextDecoder().decode(Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)))
        : file.content;
    };
    const io = { parse: parseYaml, read, find: (/** @type {string} */ id) => ctx.views.find(id) };
    const close = () => {
      if (!builder.element.hidden) left = false;
      mode(false);
      screen.close();
      ctx.surface.hide();
      return {};
    };
    const leave = createLeave(
      root,
      {
        close,
        // Beside a drawn view only: not the builder's work, nor a preview that waits for an answer.
        beside: () =>
          screen.view !== undefined &&
          builder.element.hidden &&
          !screen.bar.waiting &&
          !root.hasAttribute("data-drafting"),
      },
      t,
    );
    const label = () => {
      root.setAttribute("aria-label", t("title"));
      document.title = t("title");
      leave.label();
      screen.label();
      builder.label();
    };
    label();
    ctx.messages.onChange(label);
    /** @param {unknown} args */
    const argsOf = (args) => /** @type {Record<string, any>} */ (args ?? {});

    /** The caller a view runs its commands for: whoever it was opened for, unless the desk. */
    const forWhom = (/** @type {import("@endue-ai/app-sdk").CommandFrom} */ from) =>
      madeFor(from, ctx.appId);
    /** Who handed a view inline (ADR 0948): the core checks an app that did against its grants. */
    const handedBy = (/** @type {import("@endue-ai/app-sdk").CommandFrom} */ from) =>
      from?.caller ?? "desk";

    ctx.commands.on("desk.universal.open", async (args, invocation) => {
      const given = argsOf(args);
      refuseAgentCommandSource(invocation, given.view);
      const made = forWhom(invocation);
      // Opened again under the id it is drawn with (Apply): keep what is drawn, read nothing.
      const kept = given.id !== undefined && screen.view?.id === given.id && !given.view;
      const { view, made: viewFor } =
        kept && screen.view && screen.viewFor
          ? { view: screen.view, made: screen.viewFor }
          : await openedFor(given, io, handedBy(invocation));
      mode(false);
      const params = given.params && typeof given.params === "object" ? given.params : undefined;
      screen.open(view, {
        ...(given.notice ? { notice: given.notice } : {}),
        ...(params ? { params } : {}),
        ...(made ? { onBehalfOf: made } : {}),
        viewFor,
      });
      ctx.surface.show();
      return {
        opened: true,
        ...("sections" in view ? { sections: view.sections.length } : { type: view.type }),
      };
    });
    ctx.commands.on("desk.universal.close", (args) => {
      const { id, aside } = argsOf(args);
      if (typeof id === "string" && screen.view?.id !== id) return { closed: false };
      const building = !builder.element.hidden;
      // The person asked for a window: the builder, or a preview that waits, is only hidden.
      if (aside === true && (building || screen.bar.waiting)) {
        left ||= building;
        ctx.surface.hide();
        return { closed: false, kept: true };
      }
      close();
      return { closed: true, kept: left };
    });
    ctx.commands.on("desk.universal.allow", () => screen.allow());
    ctx.commands.on("desk.universal.drafting", (args) => {
      mode(false);
      const { note } = argsOf(args);
      screen.drafting(note === undefined ? undefined : String(note));
      ctx.surface.show();
      return { shown: true };
    });
    ctx.commands.on("desk.universal.preview", async (args, invocation) => {
      const { view, note } = argsOf(args);
      // The preview that waits, put aside for a window.
      if (view === undefined && screen.bar.waiting) {
        ctx.surface.show();
        return { shown: true };
      }
      refuseAgentCommandSource(invocation, view);
      const made = forWhom(invocation);
      if (!isView(view))
        throw new Error("view: not a universal view (it needs a type and a source)");
      mode(false);
      ctx.surface.show();
      const answer = screen.preview(
        view,
        note === undefined ? () => t("bar.made") : String(note),
        made,
        { by: handedBy(invocation) },
      );
      const drawn = screen.view;
      const choice = await answer;
      // Discarded (the button): nothing stays drawn, unless something else was opened over it.
      if (choice.choice === "discard" && screen.view === drawn && !screen.bar.waiting) close();
      return choice;
    });
    ctx.commands.on("desk.universal.build", async (args, invocation) => {
      const given = argsOf(args);
      refuseAgentCommandSource(invocation, given.view);
      const again = given.id === undefined || given.id === builder.state.id;
      const resume = left && again && given.view === undefined;
      const by = handedBy(invocation);
      const view =
        !resume && (given.id !== undefined || given.view !== undefined)
          ? (await openedFor(given, io, by)).view
          : undefined;
      left = false;
      screen.close();
      mode(true);
      ctx.surface.show();
      // The builder's loads are its opener's: the person, or an agent's made for that agent.
      const made = forWhom(invocation);
      if (!resume)
        await builder.start(view, { view: { by }, ...(made ? { onBehalfOf: made } : {}) });
      return { building: true };
    });
    ctx.commands.on("desk.universal.folder", async (args, invocation) => {
      const path = String(argsOf(args).path ?? "");
      const scope = { permission: FS, paths: [path] };
      // Listed for whoever asked: an app's call reads only what it may (ADR 0948).
      const view = { by: handedBy(invocation) };
      const listed = await ctx.bridge.call("fs.list", { path, scope, view });
      return folderData(path, listed.entries);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (screen.view || screen.bar.waiting || !builder.element.hidden) close();
    });
  },
});
