/**
 * Settings, endue account (ADR 0130): the signed-in account's own settings on endue, the ones
 * endue.ai's Account and General settings show — the profile, the display language and time zone,
 * and which notifications reach the person's endue.ai inbox — read with account.settings.get and
 * changed with account.settings.update, so endue.ai and the desk always show the same. Signed out,
 * it offers endue ID's sign-in and sign-up and shows the code while the browser waits; it follows
 * account.changed, so a sign-in finished in the browser fills it in. No token reaches the runtime:
 * the picture is account.status's data: URL.
 */
import {
  type AccountSettings,
  type AccountStatus,
  BridgeCallError,
  type BridgeClient,
} from "@endue-ai/bridge";
import { productText } from "@endue-ai/ui";
import { type ErrorPanel, failure, failureLine, showError } from "../failure";
import { type Child, h, render } from "../shell/dom";
import { problemText } from "../system/account-copy";
import { type AccountCopy, accountText } from "./account-copy";
import { type AccountChange, accountRows } from "./account-rows";
import type { SettingsLanguage } from "./copy";
import { settingsIcon } from "./icons";

const SCOPE = { permission: "account:manage" } as const;

export interface AccountPanel {
  el: HTMLElement;
  /** Resolves once the first status (and, signed in, the settings) is drawn. */
  ready: Promise<void>;
  /** Resolves once every call started so far has been answered and drawn. */
  idle(): Promise<void>;
  dispose(): void;
}

export interface AccountPanelOptions {
  bridge: BridgeClient;
  language: SettingsLanguage;
  /** When the time zones' offsets are taken (tests). */
  now?: Date;
}

/** The page where the code is confirmed, as people read it. */
const pageOf = (uri: string) => uri.replace(/^https?:\/\//, "").replace(/\/$/, "");

export function mountAccount({ bridge, language, now }: AccountPanelOptions): AccountPanel {
  const tr = (key: AccountCopy) => accountText(language, key);
  const el = h("div", { class: "settings-panel-body settings-account", "data-account": "loading" });
  const status = h("p", {
    class: "settings-account-status",
    role: "status",
    "aria-live": "polite",
  });
  /** Under the status line: what the person asked for that did not go through. */
  const trouble = h("div", { hidden: true });
  let account: AccountStatus = { state: "signed-out" };
  let settings: AccountSettings | undefined;
  /** Why the settings or the account could not be read. */
  let problem: { error: unknown } | undefined;
  let unavailable = false;
  let disposed = false;
  let pending: Promise<unknown>[] = [];
  const track = <T>(work: Promise<T>): Promise<T> => {
    pending.push(work);
    return work;
  };

  /** A failure as the panel says it: endue.ai's own two reasons in words that name it. */
  const failed = (error: unknown): ErrorPanel => {
    const code = error instanceof BridgeCallError ? error.code : undefined;
    return code === "offline" || code === "forbidden" ? { error, cause: tr(code) } : { error };
  };
  const refused = (error: unknown) => showError(trouble, { ...failed(error), look: "compact" });

  const button = (key: string, label: AccountCopy, run: () => unknown, primary = false) =>
    h(
      "button",
      {
        type: "button",
        class: `btn btn-xs ${primary ? "btn-primary" : "btn-outline"}`,
        "data-key": key,
        onClick: () => void run(),
      },
      productText(tr(label)),
    );

  const signedOut = (): Child[] => {
    const code = account.state === "signing-in" ? account.signIn : undefined;
    const line = problemText(language, account);
    return [
      h(
        "div",
        { class: "settings-about settings-account-header" },
        h(
          "span",
          { class: "settings-app-icon", "aria-hidden": "true" },
          settingsIcon("account", 40),
        ),
        h("h2", {}, productText(tr("signedOutTitle"))),
        h("p", {}, tr("signedOutHint")),
      ),
      code
        ? h(
            "div",
            { class: "settings-account-code" },
            h("p", {}, productText(tr("confirmCode"))),
            h("strong", { "data-key": "account-code" }, code.userCode),
            h("small", {}, pageOf(code.verificationUri)),
          )
        : null,
      line ? failureLine({ text: line, ...(code && { tone: "warning" }) }) : null,
      h(
        "div",
        { class: "settings-account-buttons" },
        code
          ? [
              button(
                "account-open-again",
                "openAgain",
                () => start(code.screen ?? "sign-in"),
                true,
              ),
              button("account-cancel", "cancel", signOut),
            ]
          : [
              button("account-sign-in", "signIn", () => start("sign-in"), true),
              button("account-create", "createAccount", () => start("sign-up")),
            ],
      ),
      status,
      trouble,
    ];
  };

  function draw() {
    if (disposed) return;
    const signedIn = account.state === "signed-in";
    el.dataset.account = unavailable
      ? "unavailable"
      : !signedIn
        ? account.state
        : settings
          ? "ready"
          : problem
            ? "failed"
            : "loading";
    render(el, () => {
      if (unavailable) {
        const { error } = problem ?? {};
        const none = error instanceof BridgeCallError && error.code === "unsupported";
        return none
          ? [h("div", { class: "settings-empty" }, h("p", { role: "status" }, tr("none")))]
          : [failure({ ...failed(error), title: tr("unread"), look: "page" })];
      }
      if (!signedIn) return signedOut();
      if (settings)
        return [
          status,
          trouble,
          ...accountRows({
            language,
            settings,
            profile: account.profile,
            save,
            signOut,
            retry: load,
            now,
          }),
        ];
      if (problem)
        return [
          failure({ ...failed(problem.error), title: tr("unread"), look: "page", retry: load }),
        ];
      return [h("p", { class: "settings-footnote" }, tr("loading"))];
    });
  }

  function load(): Promise<void> {
    return track(
      (async () => {
        problem = undefined;
        draw();
        try {
          settings = await bridge.call("account.settings.get", { scope: SCOPE });
        } catch (error) {
          // The session ended between the status and the settings: show the sign-in.
          if (error instanceof BridgeCallError && error.code === "signed_out")
            account = { state: "signed-out" };
          else problem = { error };
        }
        draw();
      })(),
    );
  }

  function changed(next: AccountStatus) {
    const was = account.state;
    account = next;
    if (next.state === "signed-in") {
      if (was !== "signed-in" || (!settings && !problem)) void load();
      else draw();
      return;
    }
    settings = undefined;
    problem = undefined;
    draw();
  }

  async function save(change: AccountChange): Promise<boolean> {
    status.textContent = tr("saving");
    showError(trouble, null);
    return track(
      bridge.call("account.settings.update", { scope: SCOPE, ...change }).then(
        (now) => {
          settings = now;
          status.textContent = tr("saved");
          draw();
          return true;
        },
        (error: unknown) => {
          status.textContent = "";
          showError(trouble, { ...failed(error), title: tr("saveFailed"), look: "compact" });
          // A switch or a choice goes back to what endue keeps; a typed profile stays to fix.
          if (change.displayName === undefined && change.avatarUrl === undefined) draw();
          return false;
        },
      ),
    );
  }

  function start(screen: "sign-in" | "sign-up") {
    showError(trouble, null);
    return track(bridge.call("account.signIn", { scope: SCOPE, screen }).then(changed, refused));
  }

  function signOut() {
    showError(trouble, null);
    return track(bridge.call("account.signOut", { scope: SCOPE }).then(changed, refused));
  }

  const off = bridge.onEvent((event) => {
    if (event.event === "account.changed") changed(event.data);
  });
  const ready = track(
    bridge.call("account.status", { scope: SCOPE }).then(
      (now) => {
        account = now;
        if (now.state === "signed-in") return load();
        draw();
      },
      (error: unknown) => {
        unavailable = true;
        problem = { error };
        draw();
      },
    ),
  ).then(() => undefined);
  draw();

  return {
    el,
    ready,
    async idle() {
      while (pending.length) {
        const waiting = pending;
        pending = [];
        await Promise.allSettled(waiting);
      }
    },
    dispose() {
      disposed = true;
      off();
    },
  };
}
