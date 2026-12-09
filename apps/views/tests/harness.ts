// Mounts desk.views on the SDK's test host, over the stub's fixture items, with a view that records
// what the engine asks it to draw. The SDK is imported by its workspace path, as apps/notes does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AppMessages,
  defineUiApp,
  entriesFromItems,
  universalItems,
  universalParams,
} from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  type AppManifest,
  FIXTURE_NOW,
  type Permission,
  type View,
} from "../../../packages/bridge/src/index";
import {
  type ComponentModel,
  createEngine,
  type Engine,
  type NodeModel,
  type Screen,
  type ViewModel,
} from "../ui/engine.js";
import { createPreview, type Preview } from "../ui/preview.js";
import { catalogs } from "./say";

type Options = Parameters<typeof createTestHost>[0];
const root = join(import.meta.dirname, "../../..");

export const VIEWS = { permission: "view:manage" } as const;
export const CONNECTORS = { permission: "connector:manage" } as const;
export const LINKS = { permission: "shell:open", schemes: ["http", "https", "mailto"] } as const;
export const manifest = () =>
  JSON.parse(readFileSync(join(root, "apps/views/app.json"), "utf8")) as AppManifest;

/** A valid view from specs/view/v0/vectors. */
export const vector = (name: string) =>
  (
    JSON.parse(readFileSync(join(root, "specs/view/v0/vectors/valid", `${name}.json`), "utf8")) as {
      instance: View;
    }
  ).instance;

export interface RecordingView {
  drawn: Array<ViewModel | null>;
  updated: ComponentModel[];
  /** Draws and updates in the order they came. */
  log: Array<{ draw: ViewModel | null } | { update: ComponentModel }>;
  notices: string[];
  toasts: string[];
  /** How many times the language changed under it. */
  spoke: number;
  speak(): void;
  draw(model: ViewModel | null): void;
  update(component: ComponentModel): void;
  notice(text: string): void;
  toast(text: string): void;
}

export function recordingView(): RecordingView {
  const view: RecordingView = {
    drawn: [],
    updated: [],
    log: [],
    notices: [],
    toasts: [],
    spoke: 0,
    speak: () => {
      view.spoke += 1;
    },
    draw: (model) => {
      view.drawn.push(structuredClone(model));
      view.log.push({ draw: structuredClone(model) });
    },
    update: (component) => {
      view.updated.push(structuredClone(component));
      view.log.push({ update: structuredClone(component) });
    },
    notice: (text) => view.notices.push(text),
    toast: (text) => view.toasts.push(text),
  };
  return view;
}

/** Every component of a model, depth first, as the view would draw them now. */
export function components(node: NodeModel | undefined): ComponentModel[] {
  if (!node) return [];
  if (node.kind === "component") return [node];
  return node.children.flatMap(components);
}

export interface Mounted {
  host: TestHost;
  view: RecordingView;
  engine: Engine;
  /** desk.views.preview's buttons: Apply, Try again with a correction, Discard. */
  preview: Preview;
  /** desk.views.open, as the desk runs it. */
  open(args: Record<string, unknown>): Promise<unknown>;
  /** The components as drawn last: the last draw, with every update since applied. */
  shown(): ComponentModel[];
  /** The params of every call to one bridge method. */
  params(method: string): unknown[];
  settle(): Promise<void>;
  /** The app's `ctx.messages`: its words, and the desk's language. */
  messages: AppMessages;
}

export async function mount(
  options: {
    grants?: Permission[];
    handlers?: Options["handlers"];
    commands?: Options["commands"];
    views?: View[];
    prompt?: Options["prompt"];
    /** The desk's language; the engine then speaks it, where it is not given a locale. */
    language?: "en" | "ko" | "ja" | "zh" | "fr" | "de";
    /** The screen the engine draws on, instead of the recording one (the real DOM, in jsdom). */
    screen?: (
      engine: () => Engine | undefined,
      preview: () => Preview | undefined,
      t: AppMessages["t"],
    ) => Screen;
  } = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "desk.views",
    ...(options.language ? { language: options.language } : {}),
    messages: { folder: "messages", catalogs },
    grants: options.grants ?? manifest().permissions ?? [],
    handlers: options.handlers ?? {},
    commands: options.commands ?? {},
    prompt: options.prompt,
    now: () => FIXTURE_NOW,
  });
  // The runtime registers what the manifest contributes, as desk.views, when it mounts.
  for (const { id, title } of manifest().contributes?.commands ?? [])
    await host.call("cmd.register", { id, title }, "desk.views");
  for (const view of options.views ?? []) await host.call("view.save", { view, scope: VIEWS });
  const view = recordingView();
  let engine: Engine | undefined;
  let preview: Preview | undefined;
  let messages: AppMessages | undefined;
  await defineUiApp(
    {
      mount(ctx) {
        messages = ctx.messages;
        engine = createEngine(
          ctx,
          options.screen?.(
            () => engine,
            () => preview,
            ctx.messages.t,
          ) ?? view,
          {
            now: () => Date.parse(FIXTURE_NOW),
            zone: "Asia/Seoul",
            ...(options.language ? {} : { locale: "en-US" }),
            readTools: { entriesFromItems, universalItems, universalParams },
          },
        );
        preview = createPreview(ctx, engine);
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 6; i++) await host.settle();
  };
  await settle();
  if (!engine || !preview || !messages) throw new Error("the app did not mount");
  const shown = () => {
    let drawn: ComponentModel[] = [];
    for (const entry of view.log) {
      if ("draw" in entry) drawn = components(entry.draw?.root);
      else drawn = drawn.map((c) => (c.path === entry.update.path ? entry.update : c));
    }
    return drawn;
  };
  return {
    host,
    view,
    engine,
    preview,
    open: async (args) => {
      const result = host.invoke("desk.views.open", args);
      await settle();
      return result;
    },
    shown,
    params: (method) => host.calls.filter((c) => c.method === method).map((c) => c.params),
    settle,
    messages,
  };
}
