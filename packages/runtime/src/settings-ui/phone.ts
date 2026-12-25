/**
 * Settings › Phone (ADR 0645): the page a paired phone opens on the local network to talk to Eris.
 * A switch turns it on or off (off until the person turns it on; nothing listens while off) and
 * shows where it listens or why it cannot; **Pair** shows a QR code that pairs one phone within five
 * minutes, until a phone scans it; the paired phones are listed with when each was last seen and
 * whether its page is open, each with **Remove**, which ends its page at once. Whoever scans the QR
 * code first pairs, so it is drawn here only, on this computer's screen. Only the runtime calls phone.*.
 */
import {
  BridgeCallError,
  type BridgeClient,
  type PhoneDevice,
  type PhoneStatus,
} from "@endue-ai/bridge";
import { type ErrorPanel, failureLine, showError } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import { h, render } from "../shell/dom";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";
import { qrSvg } from "./phone-qr";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
type Copy = KeyOf<Id, "phone">;

export interface PhoneSection {
  el: HTMLElement;
  /** The first status, drawn. */
  ready: Promise<void>;
  /** Every call queued until now, done and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

export function mountPhoneSettings(options: {
  bridge: BridgeClient;
  language: SettingsLanguage;
}): PhoneSection {
  const { bridge, language } = options;
  const tr = (key: Copy, vars?: Record<string, string>) =>
    text(language, `phone.${key}` as Id, vars);
  const time = new Intl.DateTimeFormat(language, { timeStyle: "short" });
  const when = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const el = h("div", { class: "settings-panel-body settings-phone", "data-phone-settings": "" });
  const alert = h("div", { hidden: true });
  const news = h("p", { class: "settings-phone-news", role: "status" });
  let status: PhoneStatus | undefined;
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;
  let ends: ReturnType<typeof setTimeout> | undefined;

  async function load() {
    if (disposed) return;
    try {
      status = (await bridge.call("phone.status", {})).status;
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
  /** What a refusal tells the person: the two the page itself can cause, in their words. */
  const refusal = (error: unknown): ErrorPanel => {
    const code = error instanceof BridgeCallError ? error.code : undefined;
    if (code === "already_exists") return { text: tr("full"), look: "compact" };
    if (code === "invalid_value") return { text: tr("switchFirst"), look: "compact" };
    if (code === "unsupported") return { text: tr("unsupported"), look: "compact" };
    return { error, look: "compact" };
  };

  const row = (
    key: string,
    title: Copy,
    hint: HTMLElement[],
    control: HTMLElement | null,
    trouble: HTMLElement | null = null,
  ) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), ...hint),
      control,
      trouble,
    );

  const pageRow = (now: PhoneStatus) => {
    const toggle = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr("page"),
      "data-key": "phone-on",
      onChange: () => {
        const enabled = toggle.checked;
        news.textContent = "";
        void queue(() => bridge.call("phone.setEnabled", { enabled }));
      },
    });
    toggle.checked = now.enabled;
    const where =
      now.state === "listening" && now.url
        ? h("code", { "data-key": "phone-url" }, tr("listening", { url: now.url }))
        : null;
    return row(
      "phone.enabled",
      "page",
      [h("p", {}, tr("pageHint")), ...(where ? [where] : [])],
      toggle,
      now.state === "failed" ? failureLine({ title: tr("failed"), error: now.problem }) : null,
    );
  };

  const pairRow = (now: PhoneStatus) => {
    const button = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-key": "phone-pair",
        disabled: now.state !== "listening" || now.pairing !== undefined,
        onClick: () => {
          news.textContent = "";
          void queue(() => bridge.call("phone.pair", {}));
        },
      },
      tr("pairButton"),
    );
    const hint = h("p", {}, tr(now.state === "listening" ? "pairHint" : "switchFirst"));
    return row("phone.pair", "pair", [hint], button);
  };

  const pairing = (now: PhoneStatus) => {
    const waiting = now.pairing;
    if (!waiting) return null;
    return h(
      "div",
      { class: "settings-phone-pairing", "data-key": "phone-pairing" },
      qrSvg(waiting.qr, tr("qrLabel")),
      h("p", {}, tr("scan", { time: time.format(new Date(waiting.expiresAt)) })),
    );
  };

  const device = (phone: PhoneDevice) => {
    const seen = [tr("pairedAt", { when: when.format(new Date(phone.pairedAt)) })];
    if (phone.seenAt) seen.push(tr("seenAt", { when: when.format(new Date(phone.seenAt)) }));
    const remove = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-key": `phone-remove-${phone.id}`,
        "aria-label": tr("removeLabel", { name: phone.name }),
        onClick: () => {
          news.textContent = "";
          void queue(() => bridge.call("phone.unpair", { deviceId: phone.id }));
        },
      },
      tr("remove"),
    );
    return h(
      "div",
      { class: "settings-row", "data-phone": phone.id },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, phone.name),
        h("p", {}, seen.join(" · ")),
        phone.open ? h("p", { class: "settings-phone-open" }, tr("open")) : null,
      ),
      remove,
    );
  };

  function draw() {
    if (disposed) return;
    clearTimeout(ends);
    const now = status;
    // A pairing nobody scanned ends by itself: the panel asks again then, and the code goes.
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
          ...(now ? [pageRow(now), pairRow(now), pairing(now)] : []),
        ),
        news,
        alert,
      ),
      h(
        "section",
        { class: "settings-group" },
        h("h3", {}, tr("devices")),
        h(
          "div",
          { class: "settings-group-rows", "data-key": "phone-devices" },
          now && now.devices.length > 0
            ? now.devices.map(device)
            : h("p", { class: "settings-phone-none" }, tr("none")),
        ),
        h("p", { class: "settings-phone-note" }, tr("note")),
      ),
    ]);
  }

  // A phone that pairs, opens or closes its page, or is removed elsewhere shows here at once.
  const off = bridge.onEvent((event) => {
    if (event.event !== "phone.changed") return;
    const paired = event.data.paired;
    void queue(async () => {}).then(() => {
      const name = status?.devices.find((phone) => phone.id === paired)?.name;
      if (paired && name) news.textContent = tr("paired", { name });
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
