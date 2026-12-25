// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// The open tabs of Chrome or a browser that answers as it does (desk.browser.tabs), `bundle` and
// `name` saying which: each window's, the front window first, with title, URL and which tab is in
// front, all of them or those with some text in the title or the URL. A private window's tabs are
// counted, never named. Reads only: nothing runs in a page and no tab is switched.

const MOST_TITLE = 300;
const MOST_URL = 2000;

function main(params) {
  const browser = running(params.bundle, params.name);
  const most = count(params.limit, 50, 200);
  const wanted = plain(params.text);
  const tabs = [];
  let seen = 0;
  let kept = 0;
  browser.windows().forEach((window, w) => {
    const titles = each(window, "title");
    if (secret(window)) {
      kept += titles.length;
      return;
    }
    const urls = each(window, "url");
    const current = active(window);
    titles.forEach((_, t) => {
      const title = String(titles[t] || "");
      const url = String(urls[t] || "");
      if (!plain(title).includes(wanted) && !plain(url).includes(wanted)) return;
      seen += 1;
      if (tabs.length >= most) return;
      tabs.push({
        window: w + 1,
        tab: t + 1,
        title: clip(title, MOST_TITLE).text,
        url: clip(url, MOST_URL).text,
        current: t === current,
        front: w === 0 && t === current,
      });
    });
  });
  return { tabs, more: seen - tabs.length, private: kept };
}

/** `text` as two are compared: in one case, and accents and Hangul written one way. */
function plain(text) {
  return String(text ?? "")
    .normalize("NFC")
    .trim()
    .toLowerCase();
}

/** One property of every tab of `window`: at once, as one event, or tab by tab where one fails. */
function each(window, property) {
  const all = maybe(() => window.tabs[property](), null);
  if (Array.isArray(all)) return all;
  return maybe(() => window.tabs(), []).map((tab) => maybe(() => tab[property](), ""));
}

/** Whether `window` is a private one: Chrome names its mode, Arc says it is incognito. */
function secret(window) {
  const mode = maybe(() => window.mode(), "normal");
  return mode !== "normal" || maybe(() => window.incognito(), false) === true;
}

/** The place of `window`'s tab in front, from 0: Arc tells the tab and not its number. */
function active(window) {
  const number = maybe(() => window.activeTabIndex(), null);
  if (number) return number - 1;
  const id = maybe(() => window.activeTab.id(), null);
  return id === null ? -1 : each(window, "id").indexOf(id);
}
