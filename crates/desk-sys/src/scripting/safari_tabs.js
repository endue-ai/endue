// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// Safari's open tabs (desk.safari.tabs): each window's tabs, the front window first, with title,
// URL and which tab is in front. Reads only; Safari stays as it is.

function main(params) {
  const safari = running("com.apple.Safari", "Safari");
  const most = count(params.limit, 50, 200);
  const tabs = [];
  let seen = 0;
  safari.windows().forEach((window, w) => {
    // A window without tabs, such as Settings, has none to list.
    const list = maybe(() => window.tabs(), []);
    const current = maybe(() => window.currentTab().index(), null);
    list.forEach((tab) => {
      seen += 1;
      if (tabs.length >= most) return;
      const index = tab.index();
      tabs.push({
        window: w + 1,
        tab: index,
        title: maybe(() => tab.name(), "") || "",
        url: maybe(() => tab.url(), "") || "",
        current: index === current,
        front: w === 0 && index === current,
      });
    });
  });
  return { tabs, more: seen - tabs.length };
}
