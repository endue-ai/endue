// Mounts the permissions app on the SDK's test host with a view that records what it was asked to
// show. The SDK is imported by its workspace path: app folders are not workspace packages yet.

import { type AppMessages, defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import type { AppInfo, CallerGrant, Permission } from "../../../packages/bridge/src/index";
import type { CardModel } from "../ui/approval.js";
import { createPermissions } from "../ui/controller.js";
import type { GrantList, PromptModel } from "../ui/model.js";
import type { RefusalItem } from "../ui/refusals.js";
import { JOIN_MS } from "../ui/together.js";
import { catalogs } from "./say";

export type Handlers = NonNullable<Parameters<typeof createTestHost>[0]["handlers"]>;

export interface RecordingView {
  lists: GrantList[];
  refused: RefusalItem[][];
  sheets: boolean[];
  prompts: Array<PromptModel | null>;
  approvals: Array<CardModel | null>;
  statuses: string[];
  /** The buttons the status line offered (Undo), newest last. */
  acts: Array<{ label: string; run(): void }>;
  grants(list: GrantList): void;
  refusals(items: RefusalItem[]): void;
  sheet(open: boolean): void;
  prompt(model: PromptModel | null): void;
  approval(model: CardModel | null): void;
  status(text: string, act?: { label: string; run(): void }): void;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    lists: [],
    refused: [],
    sheets: [],
    prompts: [],
    approvals: [],
    statuses: [],
    acts: [],
    grants: (list) => view.lists.push(list),
    refusals: (items) => view.refused.push(items),
    sheet: (open) => view.sheets.push(open),
    prompt: (model) => view.prompts.push(model),
    approval: (model) => view.approvals.push(model),
    status: (text, act) => {
      view.statuses.push(text);
      if (act) view.acts.push(act);
    },
  };
  return view;
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  app: ReturnType<typeof createPermissions>;
  /** The app's `ctx.messages`: its words, and the desk's language. */
  messages: AppMessages;
  /** The methods the app called, in order. */
  methods(): string[];
  /** The params of every call to one method. */
  params(method: string): unknown[];
  /** Wait until the app is quiet: calls answered and follow-up calls answered too. */
  settle(): Promise<void>;
}

/**
 * A clock on which every look is later than a sheet's first moment (together.js): requests then
 * come one after another and each is a card of its own, which is what the tests of a single card
 * and of the queue are about. `mount` runs on it unless a test brings its own clock.
 */
export function apart(): { now(): number } {
  let clock = 0;
  return { now: () => (clock += JOIN_MS) };
}

/**
 * Mount the app; `state` is what it kept before its page loaded again. `options` is the clock a
 * sheet's rows are fixed by: none given, requests come apart (`apart`); `{}` is the page's own
 * clock; `{ now }` a test's.
 */
export async function mount(
  handlers: Handlers,
  state?: unknown,
  language?: "en" | "ko" | "ja" | "zh" | "fr" | "de",
  options: { now?: () => number } = apart(),
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.permissions",
    handlers,
    state,
    ...(language ? { language } : {}),
    messages: { folder: "messages", catalogs },
  });
  const view = recordingView();
  let app: ReturnType<typeof createPermissions> | undefined;
  let messages: AppMessages | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        messages = ctx.messages;
        app = createPermissions(ctx, view, options);
        ctx.messages.onChange(() => app?.speak());
        await app.ready;
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  await settle();
  if (!app || !messages) throw new Error("the app did not mount");
  return {
    host,
    view,
    app,
    messages,
    methods: () => host.calls.map((call) => call.method),
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    settle,
  };
}

export const appInfo = (id: string, name: string, kind: "ui" | "logic" | "tool"): AppInfo => ({
  id,
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: { id, name, version: "0.1.0", kind, entry: "ui/index.html" },
});

export const grant = (
  caller: string,
  grantId: string,
  permission: Permission,
  duration: "once" | "session" | "always" = "session",
): CallerGrant => ({
  caller,
  grant: { grantId, permission, duration, grantedAt: "2026-10-29T09:00:00Z" },
});

export const MANAGE = { permission: "perm:manage" } as const;
