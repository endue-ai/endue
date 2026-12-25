/**
 * desk.customize (ADR 0398): every app's page takes the person's own style and script. The set
 * of the endue account signed in (this computer's while nobody is) is loaded at start, sent to each
 * app's windows after their init and on every change, and swapped when the account changes.
 * Safe mode and `desk.customize.enabled: false` send none, so a page the person broke opens as
 * its app draws it.
 */
import type { AppInfo } from "@endue-ai/bridge";
import { MANAGE_APPS } from "../apps-launch";
import type { DeskContext, Installed } from "./context";
import { customizeCommands } from "./customize-commands";
import { type Custom, CustomStore, ownerNow } from "./customize-store";
import { policyWords } from "./words";

export const ENABLED = "desk.customize.enabled";
const TYPE = "desk:custom";
/** What a page answers its outline to, in the SDK (`custom.ts`); the app's own never see it. */
const OUTLINE = "desk.customize.outline";
const OUTLINE_WAIT_MS = 3000;

export interface InstalledCustomize extends Installed {
  /** Resolves once the stored set is in force and sent. */
  loaded: Promise<void>;
}

export function installCustomize(ctx: DeskContext, safe = false): InstalledCustomize {
  const { bridge, hub } = ctx;
  const store = new CustomStore(bridge);
  /** The apps whose windows hold a change now, so a swap can take theirs away. */
  const sent = new Set<string>();
  const enabled = () => !safe && hub.settings.get<boolean>(ENABLED, true) !== false;
  const send = (app: string, entry: Custom | undefined) => {
    const custom = enabled() && entry ? { css: entry.css, js: entry.js } : undefined;
    if (custom) sent.add(app);
    else if (!sent.delete(app)) return;
    ctx.share({ type: TYPE, custom: custom ?? {} }, app, custom === undefined);
  };
  const sendAll = () => {
    const entries = store.entries();
    for (const app of [...sent]) if (!entries.has(app)) send(app, undefined);
    for (const [app, entry] of entries) send(app, entry);
  };
  let disposed = false;
  // One swap at a time, so a quick sign-out and sign-in land in the order they came.
  let following = Promise.resolve();
  const follow = () => {
    following = following.then(async () => {
      const owner = await ownerNow(bridge);
      if (disposed || owner === store.owner()) return;
      store.use(owner);
      sendAll();
    });
  };
  const loaded = store
    .load()
    .catch(() => {})
    .then(async () => {
      if (disposed) return;
      store.use(await ownerNow(bridge));
      sendAll();
    });
  const pages = async (app: string) => {
    const { apps } = await bridge.call("app.list", { scope: MANAGE_APPS });
    const info = apps.find((p: AppInfo) => p.id === app);
    const entry = info?.manifest?.entry;
    return entry && info?.manifest?.kind === "ui" ? { entry } : undefined;
  };
  const offCommands = customizeCommands(
    hub.commands,
    {
      owner: () => store.owner(),
      entries: () => store.entries(),
      get: (app) => store.get(app),
      put: async (app, change) => {
        await loaded;
        const entry = store.put(app, change);
        send(app, entry);
        if (!(await store.settled())) throw new Error(`Could not keep the change to ${app}`);
        return entry;
      },
      page: pages,
      outline: async (app) => {
        if (!ctx.mounted(app)) return undefined;
        const late = new Promise<undefined>((done) => setTimeout(done, OUTLINE_WAIT_MS));
        const outline = await Promise.race([ctx.request(app, OUTLINE).catch(() => {}), late]);
        return typeof outline === "string" ? outline : undefined;
      },
      enabled,
    },
    policyWords(ctx),
  );
  const offEvents = bridge.onEvent((event) => {
    if (event.event === "account.changed") follow();
  });
  const offSettings = hub.settings.onChange((keys) => {
    if (keys.includes(ENABLED)) sendAll();
  });
  return {
    loaded,
    dispose: () => {
      disposed = true;
      offCommands();
      offEvents();
      offSettings();
    },
  };
}
