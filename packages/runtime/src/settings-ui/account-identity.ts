/**
 * The endue account in the settings sidebar (ADR 0130): who is signed in to endue (their picture, name
 * and email) or an invitation to sign in. It is the sidebar's one way to Settings, endue account
 * (#993): one button, the same through every change of who is signed in, and on a desk without an
 * endue ID too.
 */
import type { AccountStatus, BridgeClient } from "@endue-ai/bridge";
import { productText } from "@endue-ai/ui";
import { attr, h, render } from "../shell/dom";
import { accountText } from "./account-copy";
import { accountAvatar } from "./account-rows";
import type { SettingsLanguage } from "./copy";
import { settingsIcon } from "./icons";

const SCOPE = { permission: "account:manage" } as const;

export interface AccountIdentity {
  el: HTMLElement;
  /** Ask the core again (the window opens). */
  refresh(): Promise<void>;
  /** Whether the window shows the account's settings. */
  select(on: boolean): void;
  dispose(): void;
}

export function mountAccountIdentity(
  bridge: BridgeClient,
  language: SettingsLanguage,
  open: () => void,
): AccountIdentity {
  const button = h("button", {
    type: "button",
    class: "menu-item settings-identity-button",
    "data-key": "settings-identity",
    onClick: open,
  });
  const el = h("div", { class: "settings-identity" }, button);
  let status: AccountStatus | undefined;
  const draw = () => {
    const signedIn = status?.state === "signed-in";
    const profile = status?.state === "signed-in" ? status.profile : undefined;
    const title = accountText(language, "title");
    const name = profile?.displayName ?? profile?.email ?? title;
    button.dataset.account = status?.state ?? "unavailable";
    render(button, () => [
      signedIn
        ? accountAvatar(profile, name, 42)
        : h("span", { class: "settings-identity-icon" }, settingsIcon("account", 24)),
      h(
        "div",
        {},
        h("strong", {}, !status || signedIn ? name : productText(accountText(language, "signIn"))),
        h("small", {}, signedIn ? (profile?.email ?? title) : accountText(language, "sidebarHint")),
      ),
    ]);
  };
  const refresh = () =>
    bridge.call("account.status", { scope: SCOPE }).then(
      (now) => {
        status = now;
        draw();
      },
      // No endue ID on this desk: the way to the account's settings stays, and they say so.
      () => undefined,
    );
  const off = bridge.onEvent((event) => {
    if (event.event !== "account.changed") return;
    status = event.data;
    draw();
  });
  // The status is asked for when the window opens, not when the desk starts: no call at start.
  draw();
  const select = (on: boolean) => {
    button.classList.toggle("is-selected", on);
    attr(button, "aria-current", on ? "page" : null);
  };
  return { el, refresh, select, dispose: off };
}
