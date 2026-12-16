// The desk's talk line, where the desk is searched and asks (ADR 0732, ADR 0755): Mod+K opens it,
// and one of many an app asks (desk.palette.pick) is asked there, headed by the question. It lies in
// the desk's own page, the window chromedriver starts in, so it is read there; the compositor gives
// that page's surface the keys while the line is open. The palette's overlay asks only where the
// line cannot: under a dialog, or in a desk without one.
import { browser } from "@wdio/globals";

/** The compositor's surface for the desk's own page: it has the keys while the line is open. */
export const DESK_PAGE = "desk";

export interface Talk {
  /** Whether the line is open for typing. */
  open: boolean;
  /** What its field holds. */
  text: string;
  /** What it asks, a pick's title; "" while it asks nothing. */
  asks: string;
  /** Its list's rows, top to bottom: the first is what Enter does. */
  rows: string[];
}

/** The talk line as the desk's page shows it. */
export const talk = (): Promise<Talk> =>
  browser.execute(() => ({
    open: document.querySelector<HTMLElement>(".talk-pill")?.dataset.state === "edit",
    text: document.querySelector<HTMLInputElement>("#composer-input")?.value ?? "",
    asks: document.querySelector(".composer-heading")?.textContent ?? "",
    rows: [...document.querySelectorAll(".composer-list .composer-label")].map(
      (row) => row.textContent ?? "",
    ),
  }));

/** Wait until the line asks `title` with rows to pick from: its rows. */
export async function talkAsks(title: string, timeout = 15_000): Promise<string[]> {
  let rows: string[] = [];
  await browser.waitUntil(
    async () => {
      const now = await talk();
      rows = now.asks === title ? now.rows : [];
      return rows.length > 0;
    },
    { timeout, interval: 200, timeoutMsg: `the talk line never asked "${title}"` },
  );
  return rows;
}
