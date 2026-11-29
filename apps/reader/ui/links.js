// The Reader's HTTP, HTTPS and mailto links use the shell:open grant from installation.
/** @type {import("@endue-ai/bridge").ShellOpenPermission} */
const scope = { permission: "shell:open", schemes: ["http", "https", "mailto"] };
/** @param {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} bridge */
export function createLinks(bridge) {
  return async (input) => {
    let url;
    try {
      url = new URL(input);
    } catch {
      return;
    }
    if (!["http:", "https:", "mailto:"].includes(url.protocol)) return;
    await bridge.call("shell.open", { target: url.href, scope });
  };
}
