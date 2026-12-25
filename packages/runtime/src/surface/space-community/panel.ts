import type { StudioLobbyPage, StudioWallNote, StudioWallPage } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../../failure";
import type { Lang } from "../../shell/copy";
import { type Child, h, render } from "../../shell/dom";
import { elsewhere, unchanged, unread } from "../endue/failures";
import { button, field } from "../space-documents/controls";
import { lobbyArticle, wallArticle } from "./rows";
import type { CommunityClient } from "./types";
import { communityText, type Words } from "./words";

export function communityPanel(
  space: string,
  section: "lobby" | "wall",
  api: CommunityClient,
  lang: () => Lang,
) {
  const el = h("section", { class: "endue-view", "data-space-community": section });
  const t: Words = (key, vars) => communityText(lang(), key, vars);
  let lobby: StudioLobbyPage | undefined, wall: StudioWallPage | undefined;
  let live = true,
    busy = false,
    saving = false,
    draft = "",
    key = "",
    trouble: ErrorPanel | undefined;
  let confirm: { message: string; label: string; action: () => void } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    clearTimeout(timer);
    if (
      live &&
      !confirm &&
      lobby?.items.some(
        (m) => m.reply_state === "pending" && Date.now() - Date.parse(m.created_at) < 300_000,
      )
    ) {
      timer = setTimeout(() => {
        if (draft || busy || document.hidden) schedule();
        else load(false, true);
      }, 4000);
    }
  }
  async function act<T>(
    fetch: () => Promise<T>,
    apply: (v: T) => void,
    write = false,
    quiet = false,
  ) {
    if (!live || busy) return;
    clearTimeout(timer);
    busy = true;
    saving = write;
    trouble = undefined;
    if (!quiet) draw();
    try {
      const value = await fetch();
      if (live) apply(value);
    } catch (e) {
      if (live) {
        const code = e && typeof e === "object" && "code" in e ? e.code : "";
        if (code === "forbidden" || code === "signed_out" || code === "not_found") {
          wall = undefined;
          lobby = undefined;
        }
        trouble =
          code === "already_exists" && section === "wall"
            ? { text: t("stale"), tone: "warning" }
            : code === "not_found"
              ? { text: t("unavailable") }
              : write
                ? unchanged(lang(), e)
                : unread(lang(), e, () => load());
      }
    } finally {
      busy = false;
      saving = false;
      if (live) {
        draw();
        if (!trouble) schedule();
      }
    }
  }
  function load(older = false, poll = false) {
    if (section === "wall") {
      void act(
        () => api.wallList(space),
        (page) => {
          wall = page;
        },
      );
      return;
    }
    const before = older ? lobby?.items[0]?.id : undefined;
    void act(
      () => api.lobbyView(space, before),
      (page) => {
        if (page.space_id !== space || page.items.some((m) => m.space_id !== space))
          throw elsewhere();
        const first = page.items[0]?.id;
        const overlap = poll && lobby ? lobby.items.findIndex((m) => m.id === first) : -1;
        if (older && lobby) {
          const loaded = new Set(lobby.items.map((m) => m.id));
          lobby = {
            ...lobby,
            items: [...page.items.filter((m) => !loaded.has(m.id)), ...lobby.items],
            has_more: page.has_more,
            can_post: page.can_post,
          };
        } else if (lobby && overlap >= 0) {
          lobby = {
            ...page,
            items: [...lobby.items.slice(0, overlap), ...page.items],
            has_more: overlap > 0 ? lobby.has_more : page.has_more,
          };
        } else lobby = page;
      },
      false,
      poll,
    );
  }
  function post() {
    const body = draft.trim();
    if (!body || busy) return;
    if (section === "lobby" && lobby?.can_post) {
      if (!key) key = crypto.randomUUID();
      void act(
        () => api.lobbyPost(space, body, key),
        ({ message }) => {
          if (!lobby || message.space_id !== space) throw elsewhere();
          if (!lobby.items.some((m) => m.id === message.id)) lobby.items.push(message);
          draft = "";
          key = "";
        },
        true,
      );
    } else if (section === "wall" && wall?.can_write) {
      void act(
        () => api.wallPost(space, body),
        (note) => {
          if (wall) wall.items = [note, ...wall.items.filter((n) => n.number !== note.number)];
          draft = "";
        },
        true,
      );
    }
  }
  function composer() {
    const isLobby = section === "lobby";
    return h(
      "form",
      {
        class: "endue-form",
        onSubmit: (event: Event) => {
          event.preventDefault();
          post();
        },
      },
      field(t(isLobby ? "message" : "note"), "body", draft, true, isLobby ? 4000 : 500, (v) => {
        if (v !== draft) key = "";
        draft = v;
      }),
      h(
        "button",
        { class: "btn btn-primary", type: "submit", disabled: busy },
        t(isLobby ? "send" : "post"),
      ),
    );
  }
  function markRead() {
    const id = lobby?.items.at(-1)?.id;
    if (id)
      void act(
        () => api.lobbyRead(space, id),
        (cursor) => {
          if (lobby && cursor.last_read_message_id === id) {
            lobby.unread_count = 0;
            lobby.last_read_message_id = id;
          }
        },
        true,
      );
  }
  function moderate(note: StudioWallNote, visible: boolean) {
    void act(
      () => api.wallModerate(space, note.number, visible ? "visible" : "hidden", note.revision),
      (updated) => {
        if (wall) wall.items = wall.items.map((n) => (n.number === updated.number ? updated : n));
      },
      true,
    );
  }
  function remove(note: StudioWallNote) {
    confirm = {
      message: t("deletePrompt"),
      label: t("confirmDelete"),
      action: () => {
        void act(
          () => api.wallRemove(space, note.number),
          (result) => {
            if (wall && result.deleted && result.number === note.number)
              wall.items = wall.items.filter((n) => n.number !== note.number);
          },
          true,
        );
      },
    };
    draw();
  }
  function content(): Child[] {
    if (lobby)
      return [
        lobby.moderator &&
          h("p", { class: "endue-line-meta" }, t("moderated", { name: lobby.moderator.agent_id })),
        lobby.unread_count > 0 &&
          h(
            "p",
            {},
            t("unread", { count: lobby.unread_count }),
            button(t("read"), "mark-read", markRead, busy),
          ),
        lobby.has_more && button(t("older"), "older", () => load(true), busy),
        lobby.items.length
          ? lobby.items.map((m) => lobbyArticle(m, lobby!.items, t))
          : h("p", {}, t("emptyLobby")),
        lobby.can_post ? composer() : h("p", {}, t("readOnly")),
      ];
    if (wall)
      return [
        wall.can_write ? composer() : h("p", {}, t("readOnly")),
        wall.items.length
          ? wall.items.map((n) =>
              wallArticle(
                n,
                wall!.can_moderate,
                t,
                (v) => moderate(n, v),
                () => remove(n),
              ),
            )
          : h("p", {}, t("emptyWall")),
      ];
    return [];
  }
  function draw() {
    if (!live) return;
    render(el, () => [
      h("h2", {}, t(section)),
      confirm
        ? h(
            "div",
            { role: "group" },
            h("p", {}, confirm.message),
            button(confirm.label, "confirm", () => {
              const fn = confirm!.action;
              confirm = undefined;
              fn();
            }),
            button(t("cancel"), "cancel", () => {
              confirm = undefined;
              draw();
              schedule();
            }),
          )
        : [
            h(
              "div",
              { class: "endue-actions" },
              button(t("refresh"), "refresh", () => load(), busy),
            ),
            trouble && failureLine(trouble),
            busy && h("p", { role: "status" }, t(saving ? "working" : "loading")),
            h("fieldset", { class: "desk-fieldset", disabled: busy }, ...content()),
          ],
    ]);
  }
  load();
  return {
    el,
    draw,
    leave(done: () => void) {
      if (saving) return;
      if (!draft.trim()) {
        done();
        return;
      }
      confirm = { message: t("leave"), label: t("discard"), action: done };
      draw();
    },
    off() {
      live = false;
      clearTimeout(timer);
      el.replaceChildren();
    },
  };
}
