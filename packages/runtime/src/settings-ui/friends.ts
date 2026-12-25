/**
 * Settings › Connections › Friends (ADR 0963): the friends whose Erises may write to this one. Until
 * the person gives their Eris a name and a handle there is only that; the handle is theirs to give out
 * and cannot be changed, so the row says so before it is made. Then who asks to be a friend, whom this
 * Eris asked, and the friends, each with what their Eris is told and a way to end it. Only the runtime
 * calls friends.*.
 */
import {
  BridgeCallError,
  type BridgeClient,
  type Friend,
  type FriendAsked,
  type FriendsStatus,
  type FriendWaiting,
} from "@endue-ai/bridge";
import { type ErrorPanel, failureLine, showError } from "../failure";
import { who } from "../friends/link";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = KeyOf<Id, "friends">;

export interface FriendsSection {
  el: HTMLElement;
  /** The first status, drawn. */
  ready: Promise<void>;
  /** Every call queued until now, done and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

/** What a refused call says, by what was asked for. */
const REFUSED: Record<"on" | "add" | "other", Record<string, Copy>> = {
  on: {
    signed_out: "problem.signedOut",
    invalid_value: "badHandle",
    already_exists: "problem.taken",
    permission_denied: "problem.refused",
    offline: "problem.offline",
    unsupported: "unsupported",
  },
  add: {
    signed_out: "problem.signedOut",
    invalid_value: "badFriend",
    not_found: "noFriend",
    offline: "problem.offline",
  },
  other: {
    signed_out: "problem.signedOut",
    offline: "problem.offline",
    unsupported: "unsupported",
  },
};

/** Why it does not work now, as the host says it. */
const PROBLEM: Record<NonNullable<FriendsStatus["problem"]>, Copy> = {
  signed_out: "problem.signedOut",
  taken: "problem.taken",
  refused: "problem.refused",
  limit: "problem.limit",
  offline: "problem.offline",
};

export function mountFriendsSettings(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
}): FriendsSection {
  const { bridge, language } = options;
  const tr = (key: Copy, vars?: Record<string, string>) =>
    text(language, `friends.${key}` as Id, vars);
  const day = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  const el = h("div", { class: "settings-panel-body settings-phone", "data-friends-settings": "" });
  const alert = h("div", { hidden: true });
  const news = h("p", { class: "settings-phone-news", role: "status" });
  const field = (key: "name" | "handle" | "add", most: number, enter: () => void) =>
    h("input", {
      class: "input",
      type: "text",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      maxlength: String(most),
      placeholder: tr(`${key}Hint`),
      "aria-label": tr(key),
      "data-key": `friends-${key}`,
      onKeydown: (e: Event) => {
        const pressed = e as KeyboardEvent;
        if (pressed.key === "Enter" && !pressed.isComposing) enter();
      },
    });
  const name = field("name", 40, () => turnOn());
  const handle = field("handle", 33, () => turnOn());
  const friend = field("add", 33, () => add());
  let status: FriendsStatus | undefined;
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;

  async function load() {
    if (disposed) return;
    try {
      status = (await bridge.call("friends.status", {})).status;
    } catch (error) {
      status = undefined;
      showError(alert, refusal(error, "other"));
    }
    draw();
  }
  const refusal = (error: unknown, of: keyof typeof REFUSED): ErrorPanel => {
    const said = error instanceof BridgeCallError ? REFUSED[of][error.code] : undefined;
    return said ? { text: tr(said), look: "compact" } : { error, look: "compact" };
  };
  const queue = (work: () => Promise<unknown>, of: keyof typeof REFUSED = "other") => {
    news.textContent = "";
    pending = pending.then(async () => {
      showError(alert, null);
      try {
        await work();
      } catch (error) {
        showError(alert, refusal(error, of));
      }
      await load();
    });
    return pending;
  };
  /** A handle as it is typed or pasted: the @ is not part of it. */
  const typed = (input: HTMLInputElement) => input.value.trim().replace(/^@/u, "").toLowerCase();

  const turnOn = () => {
    const called = name.value.trim() || status?.me?.name || "";
    if (!called) return name.focus();
    const wanted = typed(handle);
    if (!wanted && !status?.me) return handle.focus();
    const params = { name: called, ...(status?.me ? {} : { handle: wanted }) };
    void queue(() => bridge.call("friends.turnOn", params), "on");
  };
  const add = () => {
    const wanted = typed(friend);
    if (!wanted) return friend.focus();
    void queue(async () => {
      await bridge.call("friends.add", { handle: wanted });
      friend.value = "";
    }, "add");
  };

  const button = (key: string, label: string, run: () => void, named = label) =>
    h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-key": key,
        "aria-label": named,
        onClick: run,
      },
      label,
    );
  const row = (
    key: string,
    title: string,
    hint: string,
    controls: (HTMLElement | null)[],
    trouble: HTMLElement | null = null,
  ) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, title), h("p", {}, hint)),
      ...controls,
      trouble,
    );

  const setUp = (now: FriendsStatus) =>
    now.me
      ? [
          row("friends.me", `@${now.me.handle}`, tr("offAs", { name: now.me.name }), [
            button("friends-on", tr("on"), turnOn),
          ]),
        ]
      : [
          row("friends.name", tr("name"), tr("nameNote"), [name]),
          row("friends.handle", tr("handle"), tr("handleNote"), [
            handle,
            button("friends-on", tr("on"), turnOn),
          ]),
        ];

  const waiting = (one: FriendWaiting) => {
    const answer = (accept: boolean) => () =>
      void queue(() => bridge.call("friends.answer", { id: one.id, accept }));
    const named = who(one);
    return row(`friends.waiting.${one.handle}`, named, tr("waits"), [
      button(
        `friends-accept-${one.handle}`,
        tr("accept"),
        answer(true),
        `${tr("accept")}: ${named}`,
      ),
      button(
        `friends-refuse-${one.handle}`,
        tr("refuse"),
        answer(false),
        `${tr("refuse")}: ${named}`,
      ),
    ]);
  };
  const asked = (one: FriendAsked) =>
    row(`friends.asked.${one.handle}`, `@${one.handle}`, tr(one.refused ? "saidNo" : "sent"), []);
  const known = (one: Friend) => {
    const { id } = one;
    const free = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr("freeLabel", { name: one.name }),
      "data-key": `friends-free-${one.handle}`,
      onChange: () => {
        const freeTimes = free.checked;
        void queue(() => bridge.call("friends.update", { id, freeTimes }));
      },
    });
    free.checked = one.freeTimes;
    const since = tr("since", { when: day.format(new Date(one.since)) });
    const told = tr(one.freeTimes ? "freeOn" : "freeOff");
    return row(`friends.friend.${one.handle}`, who(one), `${since} · ${told}`, [
      button(
        `friends-remove-${one.handle}`,
        tr("remove"),
        () => void queue(() => bridge.call("friends.remove", { id })),
        tr("removeLabel", { name: one.name }),
      ),
      free,
    ]);
  };
  const people = (now: FriendsStatus) => [
    row(
      "friends.me",
      `@${now.me?.handle ?? ""}`,
      tr("onAs", { name: now.me?.name ?? "" }),
      [
        button(
          "friends-off",
          tr("off"),
          () => void queue(() => bridge.call("friends.turnOff", {})),
        ),
      ],
      now.state === "failed" && now.problem
        ? failureLine({ title: tr(PROBLEM[now.problem]) })
        : null,
    ),
    row("friends.add", tr("add"), tr("addNote"), [friend, button("friends-send", tr("send"), add)]),
    ...now.waiting.map(waiting),
    ...now.asked.map(asked),
    ...now.friends.map(known),
  ];

  function draw() {
    if (disposed) return;
    const now = status;
    render(el, () => [
      h(
        "section",
        { class: "settings-group" },
        h("h3", {}, tr("title")),
        h(
          "div",
          { class: "settings-group-rows" },
          ...(now ? (now.state === "off" ? setUp(now) : people(now)) : []),
        ),
        news,
        alert,
        h("p", { class: "settings-phone-note" }, tr("note")),
      ),
    ]);
  }

  // Somebody asks, a friend answered, or the relay went or came back: it shows here at once.
  const off = bridge.onEvent((event) => {
    if (event.event !== "friends.changed") return;
    const { known: id } = event.data;
    void queue(async () => {}).then(() => {
      const one = id && status?.friends.find((f) => f.id === id);
      if (one) news.textContent = tr("known", { name: one.name });
    });
  });
  const ready = load();
  pending = ready;
  return {
    el,
    ready,
    idle: () => pending,
    dispose: () => {
      disposed = true;
      off();
      el.remove();
    },
  };
}
