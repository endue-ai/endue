// desk.palette: the command palette (M-x) and the place commands ask the person to pick one of many
// (completing-read). It lists and runs the core's command registry (cmd.list, cmd.invoke) under its
// cmd:invoke grant, exactly as any app could; its own commands come to it as cmd.invoked. Typing
// also asks the palette providers (desk.palette.providers), its own item search among them, whose
// results follow the commands in one group each. The first row is the selected one until the
// person moves the selection; the first list is what they used last, the apps, then the commands.
// A command that needs args asks for each in turn (args.js) before it runs. In the desk the talk
// line is where the person searches and picks (ADR 0732, ADR 0755): desk.palette.open and
// desk.palette.pick go there when the desk has one, and this window shows where the line cannot ask
// (under a dialog) and as the window of its own outside the desk.
import { CommandFailed, defineUiApp } from "@endue-ai/app-sdk";
import { answer, askingMode, back, start } from "./args.js";
import { element, reportFailure } from "./dom.js";
import { drawModeKeys, keyHint } from "./keys.js";
import { commandEntries, filter, OWN, rank, remember, runnable } from "./match.js";
import { actionOf, createAsker, grouped, rowIdentity, rows, searchItems } from "./providers.js";
import { createSearch, openSearchHit, searchEntry } from "./search.js";
import { label } from "./words.js";

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const KEYS = ["Enter", MAC ? "⌘Enter" : "Ctrl+Enter"];

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t } = ctx.messages;
    const $ = (id) => document.querySelector(`[data-testid=${id}]`);
    const input = $("query");
    const list = $("results");
    const title = $("title");
    const footer = $("actions");

    /** What the palette shows now: commands to run, or items a command asked to pick from. */
    let mode = null;
    let shown = [];
    let selected = 0;
    /** The person moved the selection with the arrows: it stays on its row as results arrive. */
    let moved = false;
    let lastInput = "";
    let history = [];
    let max = 50;
    /** What the two searches found, as the bridge gave it; the rows are worded when drawn. */
    let appHits = [];
    let systemHits = [];
    let choosing = false;
    const native = ctx.appId === "palette";
    const status = $("status");
    const search = createSearch(
      ctx.bridge,
      (source, hits) => {
        if (source === "apps") appHits = hits;
        else systemHits = hits;
        render();
      },
      (text) => {
        status.textContent = text;
      },
      () => {
        if (mode?.kind === "commands") render();
      },
      t,
    );
    if (native) document.body.classList.add("native");
    const asker = createAsker(
      (command, query) => ctx.commands.run(command, query),
      () => {
        if (mode?.kind === "commands") render();
      },
    );

    const loaded = await ctx.bridge.call("store.get", { key: "history" }).catch(() => ({}));
    if (Array.isArray(loaded?.value)) history = loaded.value;

    /** One row as an option: a command with its keys, or a provider's result with its detail. */
    const option = (row, index) => {
      const item = element("li", {
        id: `option-${index}`,
        role: "option",
        "aria-selected": String(index === selected),
      });
      const result = row.type === "result" ? row.result : null;
      const entry = row.type === "command" ? row.entry : null;
      item.dataset.id = result ? result.id : entry.id;
      if (result) {
        item.dataset.provider = row.provider;
        if (result.kind) item.dataset.kind = result.kind;
      }
      const keys = entry?.keys ?? [];
      const side = keys.length
        ? element("span", { class: "keys" })
        : element("span", { class: "detail" }, (result ?? entry).detail || "");
      // A sequence shows chord by chord: ⌘K ⌘S.
      side.append(...keyHint(keys, element));
      item.append(element("span", { class: "label" }, result ? result.title : entry.label), side);
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        selected = index;
        choose(event.metaKey || event.ctrlKey);
      });
      return item;
    };

    /** The selected result's actions, in order, under the list; nothing for a command. */
    const showActions = () => {
      const row = shown[selected];
      const actions = row?.type === "result" ? row.result.actions : [];
      footer.hidden = actions.length === 0;
      footer.replaceChildren(
        ...actions.map((action, i) => {
          const span = element("span", { class: "action" });
          if (KEYS[i]) span.append(element("kbd", { class: "desk-kbd" }, KEYS[i]), " ");
          span.append(action.title);
          return span;
        }),
      );
    };

    const identity = rowIdentity;

    const render = () => {
      const previous = identity(shown[selected]);
      const commands = mode?.kind === "commands";
      const found = (source, hits) => hits.map((hit) => ({ ...searchEntry(hit, t), source }));
      const entries = commands
        ? rank(input.value, mode.entries, found("apps", appHits), history)
        : filter(input.value, mode?.entries ?? []);
      // A pick that takes free text offers what was typed as its first answer.
      const typed = input.value.trim();
      if (mode?.free && typed && !entries.some((entry) => entry.id === typed)) {
        entries.unshift({ id: typed, label: t("use", { text: typed }), detail: t("typed") });
      }
      shown = rows(entries, commands ? asker.groups() : []);
      if (commands && typed) shown = [...shown, ...rows(found("system", systemHits), [])];
      // The first row is the selected one, whatever arrives ahead of it, until the person moves it.
      const kept = moved ? shown.findIndex((row) => identity(row) === previous) : -1;
      if (kept < 0) moved = false;
      selected = Math.max(0, kept);
      const children = grouped(shown, option, t, element);
      list.replaceChildren(...children);
      // A question that takes typed text has nothing to match before something is typed.
      if (shown.length === 0 && !(mode?.free && !typed)) {
        const pending = mode?.kind === "commands" && (search.pending() || asker.pending());
        list.append(
          element(
            "li",
            { class: "empty", role: "option", "aria-disabled": "true" },
            t(pending ? "searching" : "empty"),
          ),
        );
      }
      input.setAttribute("aria-activedescendant", shown.length ? `option-${selected}` : "");
      document.getElementById(`option-${selected}`)?.scrollIntoView?.({ block: "nearest" });
      showActions();
    };

    /** The mode's own words: its title, its hints and its example. */
    const words = () => {
      if (!mode) return;
      title.textContent = mode.titleId ? t(mode.titleId) : mode.title;
      drawModeKeys($("hints"), mode, element, t);
      input.placeholder = mode.placeholderId ? t(mode.placeholderId) : (mode.placeholder ?? "");
    };

    const show = (next) => {
      mode?.cancel?.();
      mode = next;
      asker.reset(next.providers ?? []);
      words();
      input.value = next.query ?? "";
      selected = 0;
      moved = false;
      shown = [];
      lastInput = input.value;
      appHits = [];
      systemHits = [];
      status.textContent = "";
      search.cancel();
      if (next.kind === "commands") {
        search.query(input.value);
        asker.ask(input.value);
      }
      render();
      ctx.surface.show();
      input.focus();
    };

    const close = () => {
      const was = mode;
      mode = null;
      asker.reset([]);
      search.cancel();
      ctx.surface.hide();
      return was;
    };

    const report = (what, error) => reportFailure(ctx.bridge, what, error, t);

    /** What was run or opened from here comes first in the next first list. */
    const keep = (/** @type {string} */ id) => {
      history = remember(history, id, max);
      void ctx.bridge.call("store.set", { key: "history", value: history }).catch(() => {});
    };

    /** Run a command, published document, OS hit, or provider action. */
    const choose = async (mod = false) => {
      const row = shown[selected];
      // A pick is answered even while the command that asked it runs (Copy as asks its format,
      // #504): it starts nothing, so it cannot run twice.
      if (row && mode?.kind === "pick") {
        close()?.resolve(row.entry.id);
        return;
      }
      // Enter on a question with nothing typed: the answer says what it needs.
      if (!row && mode?.kind === "args" && !choosing) return answered(input.value);
      if (!row || choosing || !mode) return;
      const entry = row.entry;
      if (mode.kind === "args") return answered(entry.id);
      // A command that needs args asks for them first; Escape on the first goes back here.
      if (row.type === "command" && !entry.hit && !runnable(entry))
        return ask(start(entry), { ...mode, query: input.value });
      const action = row.type === "result" ? actionOf(row.result, mod) : null;
      await run(row, action?.command ?? entry.id, action?.args ?? {}, action);
    };

    /** Show the question `asking` asks now; `from` is the list Escape on the first goes back to. */
    const ask = (asking, from) => show({ ...askingMode(asking), from });

    /** The answer to the question asked now: the next one, the command run, or why not. */
    const answered = async (/** @type {string} */ text) => {
      const step = answer(mode.asking, text, t);
      if (step.run !== undefined)
        await run({ type: "command", entry: mode.asking }, step.run, step.args);
      else if (step.invalid) status.textContent = step.invalid;
      else ask(step.asking, mode.from);
    };

    /** Escape while asking: the question before, or the list the command was chosen from. */
    const stepBack = () => {
      const before = back(mode.asking);
      if (before) ask(before, mode.from);
      else show(mode.from);
    };

    const run = async (row, command, args, action = null) => {
      const entry = row.entry;
      choosing = true;
      const was = mode;
      const label = action?.title ?? entry?.label ?? t("result");
      try {
        if (entry?.hit) {
          await openSearchHit(ctx, entry.hit, t);
          if (entry.hit.kind === "app") keep(entry.id);
          if (native && entry.hit.app)
            window.parent.postMessage({ type: "desk:palette-activated" }, "*");
          if (mode === was) close();
        } else {
          if (!native) close();
          else window.parent.postMessage({ type: "desk:palette-command" }, "*");
          await ctx.commands.run(command, args);
          if (native && mode === was) close();
          if (!action) keep(command);
        }
      } catch (error) {
        if (native || entry?.hit) {
          if (!mode) show(was);
          status.textContent = error instanceof Error ? error.message : String(error);
        } else report(label, error);
      } finally {
        choosing = false;
      }
    };

    const cancel = () => close()?.cancel?.();

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        search.cancel();
        asker.reset([]);
      } else if (mode?.kind === "commands") {
        asker.reset(mode.providers ?? []);
        search.query(input.value);
        asker.ask(input.value);
        render();
      }
    });
    input.addEventListener("input", () => {
      if (input.value !== lastInput) {
        selected = 0;
        moved = false;
        shown = [];
        lastInput = input.value;
      }
      if (mode?.kind === "commands") {
        search.query(input.value);
        asker.ask(input.value);
      }
      render();
    });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      const moves = { ArrowDown: 1, ArrowUp: -1 };
      if (event.key in moves && shown.length > 0) {
        selected = (selected + moves[event.key] + shown.length) % shown.length;
        moved = true;
        render();
      } else if (event.key === "Enter") {
        choose(event.metaKey || event.ctrlKey);
      } else if (event.key === "Escape") {
        if (mode?.kind === "args") stepBack();
        else cancel();
      } else {
        return;
      }
      // Handled here, so the desk's keymap does not see it too.
      event.preventDefault();
    });
    $("scrim").addEventListener("mousedown", cancel);
    // The surface becomes visible after show() reaches the desk, which then focuses this frame.
    window.addEventListener("focus", () => {
      if (mode) input.focus();
    });

    /** Whether the desk's talk line took the search: it does when the desk has one (ADR 0732). */
    const inTalkLine = async (args) => {
      const find = "desk.shell.find";
      try {
        const commands = await ctx.commands.list();
        if (!commands.some((command) => command.id === find)) return false;
        const query = typeof args?.query === "string" ? { query: args.query } : {};
        return (await ctx.commands.run(find, query)) === true;
      } catch {
        return false;
      }
    };

    ctx.commands.on("desk.palette.open", async (args) => {
      if (!native && !mode && (await inTalkLine(args))) return;
      // Its key again while the desk's palette is open closes it, as Escape does.
      if (!native && mode?.kind === "commands" && !document.hidden && args?.query === undefined)
        return cancel();
      const [listed, bindings, init, providers] = await Promise.all([
        // The registry itself, for each command's argsSchema: one that needs args asks for them.
        ctx.bridge.call("cmd.list", { scope: { permission: "cmd:invoke", ids: ["*"] } }),
        ctx.commands.run("desk.keys.list").catch(() => []),
        ctx.bridge.call("init.get", {}).catch(() => ({ settings: {} })),
        ctx.commands.run("desk.palette.providers").catch(() => []),
      ]);
      max = init.settings["desk.palette.history"] ?? max;
      const asked = Array.isArray(providers) ? providers : [];
      // A provider's command needs a query: the palette asks it, the person does not run it.
      const hidden = new Set([...OWN, ...asked.map((p) => p.command)]);
      show({
        kind: "commands",
        titleId: "search.title",
        placeholderId: "search.example",
        query: args?.query ?? "",
        providers: asked,
        entries: commandEntries(listed.commands, Array.isArray(bindings) ? bindings : [], hidden),
      });
    });

    /**
     * One of many, asked on the desk's talk line (ADR 0755): `{ id }` once picked; undefined where
     * the line cannot ask it (under a dialog, or no line), so this window asks instead.
     */
    const pickInTalkLine = async (args) => {
      const pick = "desk.shell.pick";
      if (native || mode) return undefined;
      const commands = await ctx.commands.list().catch(() => []);
      if (!commands.some((command) => command.id === pick)) return undefined;
      try {
        const answer = await ctx.commands.run(pick, args ?? {});
        return answer?.declined || answer?.id === undefined ? undefined : { id: String(answer.id) };
      } catch (error) {
        if (error?.code === "cancelled")
          throw new CommandFailed("desk.palette.pick", "cancelled", "nothing was picked");
        return undefined;
      }
    };

    ctx.commands.on("desk.palette.pick", async (args) => {
      const there = await pickInTalkLine(args);
      if (there) return there.id;
      return new Promise((resolve, reject) => {
        const items = Array.isArray(args?.items) ? args.items : [];
        show({
          kind: "pick",
          title: args?.title,
          titleId: args?.title ? undefined : "pick.title",
          placeholder: args?.placeholder ?? "",
          // The text the input starts with, as for desk.palette.open: a rename's old name.
          query: typeof args?.query === "string" ? args.query : "",
          free: args?.free === true,
          entries: items.map((item) => ({
            id: String(item.id),
            label: item.label ?? String(item.id),
            detail: item.detail,
          })),
          resolve,
          cancel: () =>
            reject(new CommandFailed("desk.palette.pick", "cancelled", "nothing was picked")),
        });
      });
    });

    ctx.commands.on("desk.palette.cancel", () => {
      cancel();
    });

    // The palette's own provider: items whose text matches, from the index (data:read).
    ctx.commands.on("desk.palette.items", (args) =>
      searchItems(args, (query) => ctx.data.query(query), t),
    );

    label(document, t);
    // The language changed: the fixed words, the title and hints, and the rows are worded again.
    ctx.messages.onChange(() => {
      label(document, t);
      words();
      render();
    });
  },
});
