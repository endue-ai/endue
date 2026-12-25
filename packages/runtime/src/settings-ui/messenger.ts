/**
 * Settings › Connections › Messenger (ADR 0960): the person's own Telegram bot, so what they write to
 * it anywhere is done on this computer. Until one is connected the row says how to make a bot and
 * takes its token, which goes to the core and its keychain and is never shown again. Then a QR code
 * opens the bot on their phone and pairs the one chat that presses Start within five minutes. Paired,
 * it says with whom, and **Disconnect** forgets the bot at once. The code is drawn here only, on this
 * computer's screen. Only the runtime calls messenger.*.
 */
import { BridgeCallError, type BridgeClient, type MessengerStatus } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine, showError } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";
import { qrSvg } from "./phone-qr";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = KeyOf<Id, "messenger">;

/** Telegram's own bot, which makes the person's. */
const MAKER = "https://t.me/BotFather";

export interface MessengerSection {
  el: HTMLElement;
  /** The first status, drawn. */
  ready: Promise<void>;
  /** Every call queued until now, done and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

export function mountMessengerSettings(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
}): MessengerSection {
  const { bridge, language } = options;
  const tr = (key: Copy, vars?: Record<string, string>) =>
    text(language, `messenger.${key}` as Id, vars);
  const time = new Intl.DateTimeFormat(language, { timeStyle: "short" });
  const when = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const el = h("div", {
    class: "settings-panel-body settings-phone",
    "data-messenger-settings": "",
  });
  const alert = h("div", { hidden: true });
  const news = h("p", { class: "settings-phone-news", role: "status" });
  const token = h("input", {
    class: "input",
    type: "password",
    autocomplete: "off",
    spellcheck: "false",
    placeholder: tr("tokenHint"),
    "aria-label": tr("token"),
    "data-key": "messenger-token",
    onKeydown: (e: Event) => {
      const key = e as KeyboardEvent;
      if (key.key === "Enter" && !key.isComposing) connect();
    },
  });
  let status: MessengerStatus | undefined;
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;
  let ends: ReturnType<typeof setTimeout> | undefined;

  async function load() {
    if (disposed) return;
    try {
      status = (await bridge.call("messenger.status", {})).status;
    } catch (error) {
      status = undefined;
      showError(alert, refusal(error));
    }
    draw();
  }
  const queue = (work: () => Promise<unknown>) => {
    pending = pending.then(async () => {
      showError(alert, null);
      try {
        await work();
      } catch (error) {
        showError(alert, refusal(error));
      }
      await load();
    });
    return pending;
  };
  const refusal = (error: unknown): ErrorPanel => {
    const code = error instanceof BridgeCallError ? error.code : undefined;
    if (code === "invalid_value") return { text: tr("problem.token"), look: "compact" };
    if (code === "already_exists") return { text: tr("problem.taken"), look: "compact" };
    if (code === "offline") return { text: tr("problem.offline"), look: "compact" };
    if (code === "unsupported") return { text: tr("unsupported"), look: "compact" };
    return { error, look: "compact" };
  };
  const connect = () => {
    const said = token.value.trim();
    if (!said) return token.focus();
    news.textContent = "";
    // It leaves the page with the call, whatever comes of it.
    token.value = "";
    void queue(() => bridge.call("messenger.connect", { token: said }));
  };

  const button = (key: string, label: string, run: () => void) =>
    h(
      "button",
      { class: "btn btn-xs btn-outline", type: "button", "data-key": key, onClick: run },
      label,
    );
  const call = (method: "messenger.pair" | "messenger.disconnect") => () => {
    news.textContent = "";
    void queue(() => bridge.call(method, {}));
  };
  const row = (
    key: string,
    title: string,
    hint: (HTMLElement | null)[],
    controls: HTMLElement[],
    trouble: HTMLElement | null = null,
  ) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, title), ...hint),
      ...controls,
      trouble,
    );

  const setUp = () => [
    row(
      "messenger.bot",
      tr("make"),
      [h("p", {}, tr("makeHint"))],
      [
        button("messenger-maker", tr("makeButton"), () => {
          void queue(() =>
            bridge.call("shell.open", {
              target: MAKER,
              scope: { permission: "shell:open", schemes: ["https"] },
            }),
          );
        }),
      ],
    ),
    row(
      "messenger.token",
      tr("token"),
      [h("p", {}, tr("tokenNote"))],
      [token, button("messenger-connect", tr("connect"), connect)],
    ),
  ];

  const bot = (now: MessengerStatus) => {
    const { person, problem } = now;
    const name = now.bot ? `@${now.bot.username}` : tr("title");
    const told = person
      ? tr("on", { name: person.name, when: when.format(new Date(person.pairedAt)) })
      : tr("notPaired");
    return row(
      "messenger.bot",
      name,
      [h("p", { class: now.state === "on" ? "settings-phone-open" : "" }, told)],
      [
        ...(now.pairing
          ? []
          : [button("messenger-pair", tr(person ? "pairAgain" : "pair"), call("messenger.pair"))]),
        button("messenger-disconnect", tr("disconnect"), call("messenger.disconnect")),
      ],
      now.state === "failed" && problem ? failureLine({ title: tr(`problem.${problem}`) }) : null,
    );
  };
  const pairing = (now: MessengerStatus) => {
    const waiting = now.pairing;
    if (!waiting) return null;
    return h(
      "div",
      { class: "settings-phone-pairing", "data-key": "messenger-pairing" },
      qrSvg(waiting.qr, tr("qrLabel")),
      h("p", {}, tr("scan", { time: time.format(new Date(waiting.expiresAt)) })),
    );
  };

  function draw() {
    if (disposed) return;
    clearTimeout(ends);
    const now = status;
    // A pairing nobody opened ends by itself: the panel asks again then, and the code goes.
    if (now?.pairing) {
      const left = Date.parse(now.pairing.expiresAt) - Date.now();
      ends = setTimeout(() => void queue(async () => {}), Math.max(left, 0) + 250);
    }
    render(el, () => [
      h(
        "section",
        { class: "settings-group" },
        h("h3", {}, tr("title")),
        h(
          "div",
          { class: "settings-group-rows" },
          ...(now ? (now.bot ? [bot(now), pairing(now)] : setUp()) : []),
        ),
        news,
        alert,
        h("p", { class: "settings-phone-note" }, tr("note")),
      ),
    ]);
  }

  // The chat paired, or its reading failed or came back: it shows here at once.
  const off = bridge.onEvent((event) => {
    if (event.event !== "messenger.changed") return;
    const { paired } = event.data;
    void queue(async () => {}).then(() => {
      if (paired && status?.person) news.textContent = tr("paired", { name: status.person.name });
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
      clearTimeout(ends);
      off();
      el.remove();
    },
  };
}
