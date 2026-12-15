// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// One Safari tab's page (desk.safari.read): the front tab, or the window and tab named, with its
// title, URL and the page's text up to 20 000 characters. Reads only: no tab is switched or
// reloaded, and Safari is not opened when it is closed.

const MOST_TEXT = 20000;

function main(params) {
  const safari = running("com.apple.Safari", "Safari");
  const windows = safari.windows();
  const w =
    params.window === undefined || params.window === null ? 1 : count(params.window, 1, 1000);
  if (w > windows.length) throw coded("not-found", `Safari has no window ${w}`);
  const window = windows[w - 1];
  const tab =
    params.tab === undefined || params.tab === null
      ? front(window)
      : numbered(window, count(params.tab, 1, 1000));
  if (!tab) throw coded("not-found", `Safari's window ${w} has no such tab`);
  const url = maybe(() => tab.url(), "") || "";
  const text = clip(
    maybe(() => tab.text(), ""),
    MOST_TEXT,
  );
  return {
    window: w,
    tab: maybe(() => tab.index(), null),
    title: maybe(() => tab.name(), "") || "",
    url,
    text: text.text,
    cut: text.cut,
    source: url ? `safari:${url}` : null,
  };
}

function front(window) {
  return maybe(() => window.currentTab(), null);
}

function numbered(window, index) {
  return (
    maybe(() => window.tabs(), []).find((tab) => maybe(() => tab.index(), null) === index) ?? null
  );
}
