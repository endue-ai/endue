import type { StudioSpace } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../../failure";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { loadEndue, openEndueSpace } from "../../system/endue";
import type { Mounted } from "../views";
import type { EndueKey } from "./copy";
import { unchanged, unread } from "./failures";
import { text } from "./parts";

const folded = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase();
export function directoryRows(
  rows: readonly StudioSpace[],
  query: string,
  filter: string,
  sort: string,
  pins: readonly string[],
  lang: string,
): StudioSpace[] {
  const needle = folded(query);
  const activity = (space: StudioSpace) => space.summary?.lastActivityAt ?? space.updatedAt;
  return rows
    .filter(
      (s) =>
        (s.status === "archived") === (filter === "archived") &&
        (filter !== "work" || !!s.summary?.activeWorkItems) &&
        (filter !== "attention" || !!s.summary?.openAttentionItems) &&
        [s.name, s.description, s.goal].some((field) => folded(field ?? "").includes(needle)),
    )
    .sort(
      (a, b) =>
        Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
        (sort === "created"
          ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
          : sort === "activity"
            ? Date.parse(activity(b)) - Date.parse(activity(a))
            : 0) ||
        a.name.localeCompare(b.name, lang) ||
        a.id.localeCompare(b.id),
    );
}

const pinKey = "endue.space-directory.pins";
function readPins(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(pinKey) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}
export function spaceDirectory(ctx: ShellCtx): Mounted {
  const root = h("div", { class: "endue-new-space space-directory", "data-space-directory": "" });
  const studio = ctx.bridge.studio;
  let pins = readPins();
  let live = true;
  let generation = 0;
  let busy = false;
  let trouble: ErrorPanel | undefined;
  let query = "",
    filter = "all",
    sort = "activity";
  let rows: StudioSpace[] = [];
  let detail: StudioSpace | undefined;
  let confirm = false;
  const word = (key: EndueKey) => text(ctx, key);
  const button = (label: string, click: () => void, disabled = false) =>
    h(
      "button",
      { class: "btn btn-outline", type: "button", disabled: busy || disabled, onClick: click },
      label,
    );
  const signedIn = () => ctx.store.get().endue.state === "ready";
  async function read() {
    const turn = ++generation;
    rows = [];
    detail = undefined;
    confirm = false;
    busy = true;
    trouble = undefined;
    draw();
    if (!studio || !signedIn()) return;
    try {
      const found = await studio.spaces(filter === "archived");
      if (live && turn === generation) rows = found;
    } catch (error) {
      if (live && turn === generation) trouble = unread(ctx.store.get().lang, error, again);
    } finally {
      if (live && turn === generation) {
        busy = false;
        draw();
      }
    }
  }
  const again = () => void read();
  async function act(operation: () => Promise<StudioSpace>, writing = false) {
    if (busy || !signedIn()) return;
    const turn = ++generation;
    busy = true;
    trouble = undefined;
    draw();
    try {
      const found = await operation();
      if (!live || turn !== generation) return;
      if (writing) {
        void loadEndue(ctx);
        await read();
      } else detail = found;
    } catch (error) {
      if (turn === generation && live) {
        const { lang } = ctx.store.get();
        trouble = writing ? unchanged(lang, error) : unread(lang, error, again);
        if (writing) detail = undefined;
      }
    } finally {
      if (turn === generation && live) {
        busy = false;
        draw();
      }
    }
  }
  function pin(id: string) {
    pins = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
    try {
      localStorage.setItem(pinKey, JSON.stringify(pins));
    } catch {
      /* Pins still work in this window. */
    }
    draw();
  }
  function select(
    label: EndueKey,
    value: string,
    items: Record<string, EndueKey>,
    change: (next: string) => void,
  ) {
    const control = h(
      "select",
      {
        class: "desk-field",
        "data-key": label,
        disabled: busy,
        onChange: () => change(control.value),
      },
      Object.entries(items).map(([key, caption]) =>
        h("option", { value: key, selected: value === key }, word(caption)),
      ),
    );
    return h("label", { class: "desk-form-field" }, word(label), control);
  }
  function editor(s: StudioSpace) {
    const name = h("input", { class: "desk-field", value: s.name, maxlength: 120, required: true });
    const goal = h("input", { class: "desk-field", value: s.goal ?? "", maxlength: 300 });
    const archived = s.status === "archived";
    const setArchived = studio?.setSpaceArchived;
    const update = studio?.updateSpace;
    const revision = s.revision;
    const changeStatus = () => {
      if (setArchived) void act(() => setArchived(s.id, !archived), true);
    };
    const close = () => {
      detail = undefined;
      confirm = false;
      draw();
    };
    return h(
      "section",
      { class: "endue-question" },
      h("h3", {}, s.name),
      s.canManage && revision !== undefined && update && !archived
        ? h(
            "form",
            {
              class: "endue-question",
              onSubmit: (event: Event) => {
                event.preventDefault();
                const draft = name.value.trim(),
                  purpose = goal.value.trim();
                if (draft) void act(() => update(s.id, revision, draft, purpose), true);
              },
            },
            h("label", { class: "desk-form-field" }, word("spaceName"), name),
            h("label", { class: "desk-form-field" }, word("spaceGoal"), goal),
            h(
              "button",
              { class: "btn btn-primary", type: "submit", disabled: busy },
              word("dirSave"),
            ),
          )
        : null,
      archived && s.canRestore ? button(word("dirRestore"), changeStatus) : null,
      !archived && s.canArchive
        ? confirm
          ? h(
              "div",
              {},
              h("p", {}, text(ctx, "dirConfirmText", { name: s.name })),
              button(word("dirConfirm"), changeStatus),
            )
          : button(word("dirArchive"), () => {
              confirm = true;
              draw();
            })
        : null,
      !s.canManage && !s.canArchive && !s.canRestore ? h("p", {}, word("dirReadOnly")) : null,
      button(word("dirCancel"), close),
    );
  }
  function draw() {
    render(root, () => {
      if (!signedIn())
        return [
          h(
            "p",
            { role: "status" },
            word(ctx.store.get().endue.state === "off" ? "signedOut" : "reading"),
          ),
        ];
      const search = h("input", {
        class: "desk-field",
        type: "search",
        "data-key": "search",
        value: query,
        onInput: () => {
          query = search.value;
          draw();
        },
      });
      const list = directoryRows(rows, query, filter, sort, pins, ctx.store.get().lang);
      return [
        h("label", { class: "desk-form-field" }, word("dirSearch"), search),
        h(
          "div",
          { class: "desk-form-row" },
          select(
            "dirFilter",
            filter,
            { all: "dirAll", work: "dirWork", attention: "dirAttention", archived: "dirArchived" },
            (next) => {
              const reload = (next === "archived") !== (filter === "archived");
              filter = next;
              if (reload) void read();
              else draw();
            },
          ),
          select(
            "dirSort",
            sort,
            { activity: "dirActivity", name: "dirName", created: "dirCreated" },
            (next) => {
              sort = next;
              draw();
            },
          ),
        ),
        trouble && failureLine(trouble),
        busy && h("p", { role: "status" }, word("reading")),
        detail
          ? editor(detail)
          : h(
              "div",
              { class: "space-directory-list" },
              !busy && !trouble && !list.length ? h("p", {}, word("dirEmpty")) : null,
              list.map((s) =>
                h(
                  "div",
                  { class: "space-directory-row" },
                  button(s.name, () => openEndueSpace(ctx, s.id)),
                  button(word(pins.includes(s.id) ? "dirUnpin" : "dirPin"), () => pin(s.id)),
                  button(word("dirManage"), () => {
                    if (studio) void act(async () => (await studio.space(s.id)).space);
                  }),
                ),
              ),
            ),
      ];
    });
  }
  const off = ctx.store.watch(
    (s) => s.endue.state,
    () => void read(),
  );
  const accountOff = ctx.bridge.account?.onChange(() => {
    void read();
  });
  void read();
  return {
    el: root,
    off: () => {
      live = false;
      ++generation;
      off();
      accountOff?.();
    },
  };
}
