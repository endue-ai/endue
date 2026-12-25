import type { StudioSpaceRoom, StudioSpacesGetResult } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { h, render } from "../../../shell/dom";
import type { Read } from "../../../system/endue-ids";
import { endueLocale } from "../copy";
import { failed, readLine, text } from "../parts";
import { button, words } from "./words";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().trim();
export function roomsPanel(ctx: ShellCtx, back: () => void, refresh: () => void) {
  let query = "";
  let selected: string | undefined;
  const section = h("section", { class: "endue-view", "data-space-rooms": "" });
  function draw(read: Read<StudioSpacesGetResult> | undefined) {
    const rooms = read?.state === "ready" ? read.value.rooms : [];
    const problem = read?.state === "ready" && read.value.problems.find((p) => p.part === "rooms");
    const room = rooms.find((r) => r.id === selected);
    const refreshButton = () => button(text(ctx, "refresh"), "refresh-rooms", refresh);
    const title = h("h2", { class: "endue-name" }, room?.name ?? text(ctx, "roomsList"));
    const foot = button(words(ctx, "back"), "space-back", back);
    if (!read || read.state !== "ready" || problem) {
      render(section, () => [
        foot,
        title,
        problem ? failed(ctx, "readFailed", problem, refresh) : readLine(ctx, read, refresh),
        refreshButton(),
      ]);
      return;
    }
    if (room) {
      render(section, () => [
        button(words(ctx, "backRooms"), "rooms-back", () => {
          selected = undefined;
          draw(read);
        }),
        title,
        roomDetail(ctx, room),
        refreshButton(),
      ]);
      return;
    }
    selected = undefined;
    const list = h("ul", { class: "endue-lines" });
    const showRows = () => {
      const needle = normalized(query);
      const visible = rooms.filter(
        (r) => normalized(r.name).includes(needle) || normalized(r.topic ?? "").includes(needle),
      );
      render(list, () =>
        visible.length
          ? visible.map((r) =>
              h(
                "li",
                { class: "endue-line" },
                button(r.name, r.id, () => {
                  selected = r.id;
                  draw(read);
                }),
                r.topic && h("span", { class: "endue-line-meta" }, r.topic),
                r.unreadCount ? text(ctx, "unread", { n: r.unreadCount }) : null,
              ),
            )
          : [h("li", { role: "status" }, words(ctx, rooms.length ? "noMatch" : "empty"))],
      );
    };
    const field = h("input", {
      class: "desk-field",
      type: "search",
      "data-key": "room-search",
      "aria-label": words(ctx, "search"),
      placeholder: words(ctx, "search"),
      value: query,
      onInput: () => {
        query = field.value;
        showRows();
      },
    });
    showRows();
    render(section, () => [foot, title, field, list, refreshButton()]);
  }
  return { el: section, draw };
}

function roomDetail(ctx: ShellCtx, room: StudioSpaceRoom) {
  const row = (label: string, value: string | number) =>
    h("div", { class: "endue-fact" }, h("dt", {}, label), h("dd", {}, value));
  const time = room.lastMessageAt && new Date(room.lastMessageAt);
  return h(
    "div",
    {},
    room.topic && h("p", { class: "endue-desc" }, room.topic),
    room.discussing && h("p", {}, words(ctx, "live")),
    h(
      "dl",
      { class: "endue-facts" },
      row(words(ctx, "messages"), room.unreadCount),
      room.threads && [
        row(words(ctx, "active"), room.threads.active),
        row(words(ctx, "needs"), room.threads.needsYou),
        row(words(ctx, "unread"), room.threads.unread),
      ],
      time &&
        Number.isFinite(time.getTime()) &&
        row(words(ctx, "last"), time.toLocaleString(endueLocale(ctx.store.get().lang))),
    ),
  );
}
