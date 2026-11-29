// Every app surface has its own origin on the desk-app-surface scheme (#36), so an engine that isolates
// sites gives each window its own process. A surface's host is `<surface>.<app label>`, and the path
// keeps its shape, `/<app id>/<path>`, so file lookup does not change. Two labels make the whole
// host the site: the last label is never a known suffix, since an app label always holds a `-`.
// crates/desk-web/src/app_scheme/hosts.rs parses the same shape and refuses a path of another app.
import type { AppInfo, AppManifest, BridgeRequest } from "@endue-ai/bridge";
import type { AppHostOptions } from "./app-host-deps";
import { appOf, instanceNumber, instanceSurface } from "./instances";

/** The surface an app that declares none opens: its frame still gets a host of its own. */
export const DEFAULT_SURFACE = "main";

/** The host of the desk's own pages and of files the desk loads itself (theme fonts, images). */
export const SHARED_HOST = "localhost";

const APP_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const SURFACE_ID = /^[a-z][a-z0-9-]*$/;

/**
 * An app id as one host label: every `-` doubled, then every `.` one `-` (example.hello-ui is
 * example-hello--ui). Each part of an id starts with a letter, so in a run of hyphens half are the
 * id's own and an odd one out is a dot: no two ids share a label.
 */
export function appLabel(id: string): string {
  return id.replaceAll("-", "--").replaceAll(".", "-");
}

/**
 * The host of one surface of an app, `main.example-hello--ui`. Undefined for an id no host can
 * carry: one outside the manifest's patterns, or a label starting `xn--`, which URL parsers read as
 * punycode. Those surfaces keep the shared host.
 */
export function surfaceHost(id: string, surface: string = DEFAULT_SURFACE): string | undefined {
  if (!APP_ID.test(id) || !SURFACE_ID.test(surface)) return undefined;
  const host = `${surface}.${appLabel(id)}`;
  return /(^|\.)xn--/.test(host) ? undefined : host;
}

/** The surface a mounted app's frame opens: the first its manifest declares. */
export function surfaceOf(manifest: AppManifest | undefined): string {
  return manifest?.surfaces?.[0]?.id ?? DEFAULT_SURFACE;
}

/**
 * A mounted app's page at its revision, asked for with its surface (`AppHost`); its `n`-th
 * window's on that window's own host, `<surface>--<n>.<label>` (ADR 0212).
 */
export function surfaceUrl(options: AppHostOptions, info: AppInfo, n = 1): string {
  const { id, manifest, revision } = info;
  return options.url(id, manifest?.entry ?? "", revision, instanceSurface(surfaceOf(manifest), n));
}

/**
 * A call of window `key`'s as the core takes it: `web.open` names the host of the calling window's
 * surface (ADR 0216), which only the runtime knows, since every window calls as its app.
 * Whatever an app put there is replaced, so a window opens a web view in itself alone.
 */
export function named(
  key: string,
  request: BridgeRequest,
  mounted: ReadonlyMap<string, AppInfo>,
): BridgeRequest {
  if (request.method !== "web.open") return request;
  const app = appOf(key);
  const surface = instanceSurface(surfaceOf(mounted.get(app)?.manifest), instanceNumber(key));
  const { surface: _, ...params } = request.params;
  const host = surfaceHost(app, surface);
  return { ...request, params: host === undefined ? params : { ...params, surface: host } };
}

/**
 * The app's URL of an app file, with `?v=<revision>` so an update reloads it. With a surface it is
 * on that surface's host; without one, on the shared host. macOS and Linux reach the scheme as
 * `desk-app-surface://<host>`; Windows (WebView2) as `http://desk-app-surface.<host>.localhost`, which wry hands
 * the scheme as `desk-app-surface://<host>.localhost`.
 */
export function deskAppUrl(
  windows: boolean,
): (id: string, path: string, revision: number, surface?: string) => string {
  return (id, path, revision, surface) => {
    const own = surface === undefined ? undefined : surfaceHost(id, surface);
    const origin = windows
      ? `http://desk-app-surface.${own === undefined ? "" : `${own}.`}localhost`
      : `desk-app-surface://${own ?? SHARED_HOST}`;
    return `${origin}/${id}/${path}?v=${revision}`;
  };
}
