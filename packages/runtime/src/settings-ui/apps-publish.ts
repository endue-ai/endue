/**
 * Export… and Submit… on a made app's page in Settings › Apps (ADR 0967), for a developer: they
 * show only in a development build, and only while `desk.market.submit` names a market on this
 * computer. A person on a release could do nothing with the file, since no desk opens it. The
 * publishing id is asked as publisher and name, the name filled in from the app and the publisher
 * left empty. Export… runs `desk.apps.export`, shows what looks private and saves the bundle where
 * the person picks (dialog.save). Submit… runs `desk.apps.submit`, which sends nothing while
 * something looks private: the list shows, and Submit anyway sends it. Then the market's answer.
 */
import type { AppInfo, AppPrivateFinding, AppSubmitResult, BridgeClient } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../failure";
import { h } from "../shell/dom";
import { originOf, said } from "./apps-facts";
import type { SettingsLanguage } from "./copy";
import { say } from "./market-words";
import { isDevelopment, readRunning } from "./version";

const EXPORT = "desk.apps.export";
const SUBMIT = "desk.apps.submit";
export const SUBMIT_SETTING = "desk.market.submit";
const WORD = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type PublishKind = "export" | "submit";
type Exported = { id: string; bundle: string; sha256: string; private: AppPrivateFinding[] };

/** Where one app's export or submission is. */
export type PublishStep =
  | { step: "asking"; kind: PublishKind; publisher: string; name: string; wrong?: boolean }
  | { step: "busy"; kind: PublishKind }
  | { step: "looked"; exported: Exported }
  | { step: "held"; id: string; private: AppPrivateFinding[] }
  | { step: "saved"; path: string }
  | { step: "sent"; answer: AppSubmitResult }
  | { step: "failed"; trouble: ErrorPanel };

export interface PublishParts {
  market: string;
  now?: PublishStep;
  ask(kind: PublishKind): void;
  go(publisher: string, name: string): void;
  save(): void;
  anyway(): void;
  cancel(): void;
}

export interface PublishDeps {
  bridge: Pick<BridgeClient, "call" | "onEvent">;
  commands: { run(id: string, args?: unknown): Promise<unknown> };
  settings: { get<T = unknown>(key: string, fallback?: T): T };
  language: SettingsLanguage;
  draw(): void;
}

/** Whether `market` is an address on this computer by its name, ending in `/`; the core checks
 * the addresses it resolves to. */
export function onThisComputer(market: unknown): market is string {
  if (typeof market !== "string" || !market.endsWith("/")) return false;
  let url: URL;
  try {
    url = new URL(market);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.search || url.hash || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  const v4 = host.split(".");
  const loop4 = v4.length === 4 && v4[0] === "127" && v4.every((n) => /^\d{1,3}$/.test(n));
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || loop4;
}

export function publishControl(deps: PublishDeps) {
  const { commands, bridge, language } = deps;
  let development = false;
  /** The app whose export or submission is open, and where it is. */
  let open: { app: string; now: PublishStep; id?: string } | undefined;
  const ready = readRunning({ bridge, commands, language }).then((running) => {
    development = running !== undefined && isDevelopment(running.version);
    deps.draw();
  });
  const set = (app: string, now: PublishStep, id?: string) => {
    open = { app, now, ...(id ? { id } : {}) };
    deps.draw();
  };
  const failed = (app: string, kind: PublishKind, name: string, error: unknown) => {
    const key = kind === "export" ? "publishExportFailed" : "publishSubmitFailed";
    set(app, { step: "failed", trouble: { title: said(language, key, { name }), error } });
  };
  const submit = async (app: string, id: string, name: string, yes: boolean) => {
    set(app, { step: "busy", kind: "submit" }, id);
    try {
      const args = { app, id, ...(yes ? { yes: true } : {}) };
      const answer = (await commands.run(SUBMIT, args)) as
        | ({ sent: true } & AppSubmitResult)
        | { sent: false; id: string; private: AppPrivateFinding[] };
      if (answer.sent) {
        const { sent: _, ...result } = answer;
        set(app, { step: "sent", answer: result }, id);
      } else set(app, { step: "held", id, private: answer.private }, id);
    } catch (error) {
      failed(app, "submit", name, error);
    }
  };
  const exportOf = async (app: string, id: string, name: string) => {
    set(app, { step: "busy", kind: "export" }, id);
    try {
      const exported = (await commands.run(EXPORT, { app, id })) as Exported;
      set(app, { step: "looked", exported }, id);
    } catch (error) {
      failed(app, "export", name, error);
    }
  };
  const save = async (app: string, exported: Exported, name: string) => {
    try {
      const title = said(language, "publishSaveTitle", { name });
      const picked = await bridge.call("dialog.save", {
        title,
        suggestedName: `${exported.id}.desk-app`,
      });
      if (picked.cancelled || !picked.path) return;
      const scope = { permission: "fs:write" as const, paths: [picked.path] };
      await bridge.call("fs.write", { path: picked.path, content: exported.bundle, scope });
      set(app, { step: "saved", path: picked.path });
    } catch (error) {
      failed(app, "export", name, error);
    }
  };

  /** The parts for `app`'s page, or none: not made here, not a development build, or no market
   * on this computer named. */
  const partsOf = (app: AppInfo, name: string): PublishParts | undefined => {
    const market = deps.settings.get<unknown>(SUBMIT_SETTING);
    if (originOf(app) !== "made" || !development || !onThisComputer(market)) return undefined;
    const now = open?.app === app.id ? open.now : undefined;
    const short = app.id.replace(/^local\./, "");
    return {
      market,
      ...(now ? { now } : {}),
      ask: (kind) => set(app.id, { step: "asking", kind, publisher: "", name: short }),
      go: (publisher, wanted) => {
        const kind = now?.step === "asking" ? now.kind : "export";
        const [p, n] = [publisher.trim(), wanted.trim()];
        if (!WORD.test(p) || !WORD.test(n))
          return set(app.id, { step: "asking", kind, publisher: p, name: n, wrong: true });
        const id = `${p}.${n}`;
        void (kind === "export" ? exportOf(app.id, id, name) : submit(app.id, id, name, false));
      },
      save: () => {
        if (now?.step === "looked") void save(app.id, now.exported, name);
      },
      anyway: () => {
        if (now?.step === "held") void submit(app.id, now.id, name, true);
      },
      cancel: () => {
        open = undefined;
        deps.draw();
      },
    };
  };
  return { ready, partsOf, reset: () => (open = undefined) };
}

/** What looks private, one line each. */
function privateList(found: AppPrivateFinding[], language: SettingsLanguage) {
  return h(
    "div",
    { class: "market-ask", role: "group", "aria-label": said(language, "publishPrivate") },
    h("p", {}, said(language, "publishPrivate")),
    h(
      "ul",
      {},
      found.map(({ file, line, text }) =>
        h("li", {}, said(language, "publishPrivateLine", { file, line: String(line), text })),
      ),
    ),
  );
}

const button = (label: string, onClick: () => void, key: string, primary = false) =>
  primary
    ? h(
        "button",
        { type: "button", class: "btn btn-xs btn-primary", "data-key": key, onClick },
        label,
      )
    : h(
        "button",
        { type: "button", class: "btn btn-xs btn-outline", "data-key": key, onClick },
        label,
      );

/** The publisher and name fields, and the button that runs the export or the submission. */
function asking(
  now: Extract<PublishStep, { step: "asking" }>,
  p: PublishParts,
  language: SettingsLanguage,
) {
  const field = (label: string, value: string, key: string) =>
    h("input", {
      type: "text",
      class: "desk-field",
      value,
      "aria-label": label,
      placeholder: key === "apps-publish-publisher" ? "acme" : "",
      "data-key": key,
      spellcheck: false,
      autocomplete: "off",
    }) as HTMLInputElement;
  const publisher = field(
    said(language, "publishPublisher"),
    now.publisher,
    "apps-publish-publisher",
  );
  const name = field(said(language, "publishName"), now.name, "apps-publish-name");
  const go = now.kind === "export" ? "publishGoExport" : "publishGoSubmit";
  return h(
    "form",
    {
      class: "apps-publish-id",
      onSubmit: (event: Event) => {
        event.preventDefault();
        p.go(publisher.value, name.value);
      },
    },
    h("p", {}, said(language, now.wrong ? "publishBadId" : "publishIdHint")),
    h("div", { class: "connection-actions" }, publisher, h("span", {}, "."), name),
    h(
      "div",
      { class: "connection-actions" },
      h("button", { type: "submit", class: "btn btn-xs btn-primary" }, said(language, go)),
      button(say(language, "cancel"), p.cancel, "apps-publish-cancel"),
    ),
  );
}

/** Where an export or a submission is, under the row's two buttons. */
function stepOf(now: PublishStep, p: PublishParts, language: SettingsLanguage) {
  const tr = (key: Parameters<typeof said>[1], vars?: Record<string, string>) =>
    said(language, key, vars);
  switch (now.step) {
    case "asking":
      return asking(now, p, language);
    case "busy":
      return h("p", { role: "status" }, tr("publishTrying"));
    case "failed":
      return failureLine(now.trouble);
    case "saved":
      return h("p", { role: "status" }, tr("publishSaved", { path: now.path }));
    case "looked": {
      const found = now.exported.private;
      return h(
        "div",
        {},
        found.length ? privateList(found, language) : null,
        h(
          "div",
          { class: "connection-actions" },
          button(tr("publishSave"), p.save, "apps-publish-save", true),
        ),
      );
    }
    case "held":
      return h(
        "div",
        {},
        privateList(now.private, language),
        h(
          "div",
          { class: "connection-actions" },
          button(tr("publishAnyway"), p.anyway, "apps-publish-anyway", true),
          button(say(language, "cancel"), p.cancel, "apps-publish-cancel"),
        ),
      );
    case "sent": {
      const { answer } = now;
      const vars = { market: p.market, id: answer.id, version: answer.version ?? "" };
      if (answer.state === "refused")
        return h(
          "div",
          { role: "status" },
          h("p", {}, tr("publishRefused", vars)),
          h(
            "ul",
            {},
            (answer.reasons ?? []).map((reason) => h("li", {}, reason)),
          ),
        );
      return h(
        "p",
        { role: "status" },
        tr(answer.state === "held" ? "publishHeld" : "publishListed", vars),
      );
    }
  }
}

/** The made app's row: Export… and Submit…, and where they are. */
export function publishRow(p: PublishParts, language: SettingsLanguage) {
  const busy = p.now?.step === "busy";
  const actions = h(
    "div",
    { class: "connection-actions" },
    button(said(language, "publishExport"), () => p.ask("export"), "apps-publish-export"),
    button(said(language, "publishSubmit"), () => p.ask("submit"), "apps-publish-submit"),
  );
  for (const b of actions.querySelectorAll("button")) (b as HTMLButtonElement).disabled = busy;
  return h(
    "div",
    { class: "settings-row", "data-row": "publish" },
    h(
      "div",
      { class: "settings-row-label" },
      h("p", {}, said(language, "publishHint", { market: p.market })),
      p.now ? stepOf(p.now, p, language) : null,
    ),
    actions,
  );
}
