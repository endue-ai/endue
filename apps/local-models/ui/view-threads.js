// The thread list beside the chat: a new chat, a search through titles and last messages, and the
// threads grouped by when they were last written to, pinned ones first. Right-click or the row's
// menu renames, pins or removes one.
import { fill, h, icon, iconButton, relabel } from "./dom.js";
import { openMenu } from "./menu.js";
import { t } from "./say.js";
import { groupThreads } from "./threads.js";

/** @typedef {import("./app.js").App} App */

/** @param {App} app */
export function threadsView(app) {
  const { S } = app;
  const list = h("div.lm-thread-list", { role: "list" });
  const search = /** @type {HTMLInputElement} */ (
    h("input.desk-field.lm-search", {
      type: "search",
      onInput: (/** @type {Event} */ e) =>
        S.set({ search: /** @type {HTMLInputElement} */ (e.target).value }),
    })
  );
  const heading = h("h2.lm-side-title");
  const fresh = iconButton("newChat", "", () => app.newChat(), { class: "lm-new-chat" });
  const el = h(
    "aside.lm-side",
    null,
    h("div.lm-side-head", null, heading, fresh),
    h("label.lm-search-wrap", null, icon("search"), search),
    list,
  );

  const words = () => {
    el.setAttribute("aria-label", t("threads.title"));
    heading.textContent = t("threads.title");
    relabel(fresh, t("threads.new"));
    search.placeholder = t("threads.search");
    search.setAttribute("aria-label", t("threads.search"));
  };
  words();
  S.on(["language"], words);

  /** @type {string | null} */
  let renaming = null;

  /** The title as a field, saved on Enter or leaving it. @param {import("./threads.js").ThreadEntry} th */
  function renameField(th) {
    const input = /** @type {HTMLInputElement} */ (
      h("input.desk-field.lm-rename", { value: th.title, "aria-label": t("threads.titleField") })
    );
    let done = false;
    const finish = (/** @type {boolean} */ save) => {
      if (done) return;
      done = true;
      renaming = null;
      const title = input.value.trim();
      if (save && title && title !== th.title) void app.updateThread(th.id, { title });
      else draw();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (e) => e.stopPropagation());
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
    return input;
  }

  /** @param {import("./threads.js").ThreadEntry} entry @param {MouseEvent} event */
  function menu(entry, event) {
    event.preventDefault();
    event.stopPropagation();
    openMenu(event, [
      {
        label: t("menu.rename"),
        icon: "edit",
        run: () => {
          renaming = entry.id;
          draw();
        },
      },
      {
        label: entry.pinned ? t("menu.unpin") : t("menu.pin"),
        icon: "pin",
        run: () => void app.updateThread(entry.id, { pinned: !entry.pinned }),
      },
      { separator: true },
      {
        label: t("menu.trash"),
        icon: "trash",
        danger: true,
        run: () => void app.deleteThread(entry.id),
      },
    ]);
  }

  function draw() {
    const { threads, thread, search: q, generating } = S.get();
    const needle = q.trim().toLowerCase();
    const shown = needle
      ? threads.filter(
          (x) =>
            x.title.toLowerCase().includes(needle) ||
            (x.preview ?? "").toLowerCase().includes(needle),
        )
      : threads;
    if (!shown.length) {
      fill(
        list,
        h(
          "div.lm-side-empty",
          null,
          needle ? t("threads.noMatch", { query: q.trim() }) : t("threads.empty"),
        ),
      );
      return;
    }
    fill(
      list,
      groupThreads(shown).map(([group, entries]) =>
        h(
          "section.lm-thread-group",
          null,
          h("h3.lm-group-title", null, group),
          entries.map((th) =>
            h(
              "div.desk-row.lm-thread",
              {
                role: "listitem",
                tabindex: "0",
                "aria-current": thread?.id === th.id ? "true" : undefined,
                dataset: { active: thread?.id === th.id ? "1" : undefined, id: th.id },
                onClick: () => void app.openThread(th.id),
                onKeydown: (/** @type {KeyboardEvent} */ e) => {
                  if (e.key === "Enter") void app.openThread(th.id);
                },
                onContextmenu: (/** @type {MouseEvent} */ e) => menu(th, e),
              },
              renaming === th.id
                ? renameField(th)
                : h(
                    "div.lm-thread-text",
                    null,
                    h(
                      "div.lm-thread-title",
                      null,
                      th.pinned ? icon("pin", "lm-thread-pin", 12) : null,
                      generating?.threadId === th.id
                        ? h("span.desk-star.is-small.lm-live-dot", {
                            title: t("threads.writing"),
                            dataset: { working: "true" },
                          })
                        : null,
                      h("span", null, th.title),
                    ),
                    th.preview ? h("div.lm-thread-preview", null, th.preview) : null,
                  ),
              iconButton("more", t("menu.more"), (e) => menu(thread, e), {
                class: "lm-thread-more",
              }),
            ),
          ),
        ),
      ),
    );
  }

  S.onSignal("rename", (/** @type {string} */ id) => {
    renaming = id;
    draw();
  });
  S.on(["threads", "thread", "search", "generating"], draw);
  draw();
  return { el, focusSearch: () => search.focus() };
}
