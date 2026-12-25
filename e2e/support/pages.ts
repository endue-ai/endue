// The pages the specs look into besides the desk's (ADR 0201): each window lies in a page of its own,
// a same-origin popup of the desk's page titled `desk-window:<window id>`, which chromedriver lists
// as a window of its own; each app's page is a browser of its own whose URL names the app
// (`desk-app-surface://<host>/<app>/…`). The compositor names each surface's host and app.
import { browser } from "@wdio/globals";
import { shellCommand } from "./compositor";

/** The title of window `id`'s own page (`packages/runtime/src/surface/window-pages.ts`). */
export const pageTitle = (id: string) => `desk-window:${id}`;

/** The handle where each page was last found, by the name it was looked for under. */
const seen = new Map<string, string>();

/**
 * Run `body` in each page chromedriver lists for which `is` holds (its URL, and its title for a
 * blank page: a window's own), until one returns something; the handle where page `name` was last
 * found first. Back on the desk's page after, whatever happened. With a page for every window
 * (ADR 0201) a look through them all, a URL and a title each, took seconds.
 */
async function inPages<T>(
  name: string,
  is: (url: string, title: string) => boolean,
  body: () => Promise<T | undefined>,
): Promise<T | undefined> {
  const shell = await browser.getWindowHandle();
  try {
    const handles = await browser.getWindowHandles();
    const last = seen.get(name);
    const order = last && handles.includes(last) ? [last, ...handles] : handles;
    for (const handle of new Set(order)) {
      if (handle === shell) continue;
      await browser.switchToWindow(handle);
      // A page that is still starting has no address yet: it is none of those looked for.
      const url = (await browser.getUrl()) ?? "";
      if (!is(url, url === "about:blank" ? await browser.getTitle() : "")) continue;
      seen.set(name, handle);
      const found = await body();
      if (found !== undefined) return found;
    }
    return undefined;
  } finally {
    await browser.switchToWindow(shell);
  }
}

/** Run `body` in window `id`'s own page; undefined while the window has none. */
export function inWindowPage<T>(id: string, body: () => Promise<T>): Promise<T | undefined> {
  return inPages(pageTitle(id), (_, title) => title === pageTitle(id), body);
}

/**
 * Whether `url` is a page of app `app` (`desk-app-surface://<surface>.<app label>/<app>/…`), in any
 * window. What the desk itself opens of an app's files is no window of it and is on the host they
 * share (`packages/runtime/src/app-origins.ts`): Eris's island, `endue.eris/ui/hud.html`, is there
 * from the start.
 */
function ofApp(url: string, app: string): boolean {
  if (!url.startsWith("desk-app-surface://")) return false;
  const { hostname, pathname } = new URL(url);
  return hostname !== "localhost" && pathname.startsWith(`/${app}/`);
}

/**
 * Whether `url` is the page of window `key`: an app's first window has the app's id, its n-th is
 * `<app>@<n>` and its page's host `<surface>--<n>.<app label>` (ADR 0212).
 */
export function appPage(url: string, key: string): boolean {
  const [app = "", n] = key.split("@");
  const nth = /^desk-app-surface:\/\/[^./]*--(\d+)\./.exec(url)?.[1];
  return ofApp(url, app) && nth === n;
}

/**
 * Run `body` in the page of window `key`. With `matches`, `key` is an app, and `body` runs in the
 * one of its windows' pages that `matches`.
 */
export async function inAppPage<T>(
  key: string,
  body: () => Promise<T>,
  matches?: () => Promise<boolean>,
): Promise<T> {
  const done: { value?: T } = {};
  await browser.waitUntil(
    async () => {
      const ran = await inPages(
        `app:${key}`,
        (url) => (matches ? ofApp(url, key) : appPage(url, key)),
        async () => {
          if (matches && !(await matches())) return undefined;
          done.value = await body();
          return true;
        },
      );
      return ran === true;
    },
    { timeout: 15_000, timeoutMsg: `${key} has no matching page` },
  );
  return done.value as T;
}

/** Eris's island over other apps: a page of her app's files the desk opens itself, in no window. */
export const isIsland = (url: string): boolean =>
  url.split(/[?#]/, 1)[0] === "desk-app-surface://localhost/endue.eris/ui/hud.html";

/** Run `body` in the page of Eris's island, there once the desk has started. */
export async function inIsland<T>(body: () => Promise<T>): Promise<T> {
  const done: { value?: T } = {};
  await browser.waitUntil(
    async () =>
      (await inPages("island", isIsland, async () => {
        done.value = await body();
        return true;
      })) === true,
    { timeout: 15_000, timeoutMsg: "Eris's island has no page" },
  );
  return done.value as T;
}

/** The surfaces the compositor drew, by host: the app each shows. */
type Surfaces = Record<string, { app?: string }>;

/** The host app `app`'s page is served from, as the compositor names its surface. */
export async function hostOf(app: string): Promise<string> {
  const { surfaces } = await shellCommand<{ surfaces: Surfaces }>("compositor_stats");
  return Object.entries(surfaces).find(([, s]) => s.app === app)?.[0] ?? "";
}
