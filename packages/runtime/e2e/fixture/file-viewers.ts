// Real image fixtures in the real Images and Explorer frames, under the desk's content security policy for app surfaces.
import type { StubHandlers } from "@endue-ai/bridge";
import png from "../../../../apps/images/tests/fixtures/exif.png?inline";
import grey from "../../../../apps/images/tests/fixtures/grey.jpg?inline";
import jpeg from "../../../../apps/images/tests/fixtures/small.jpg?inline";
import type { BrowserCore } from "../../src/bridge/core";

/** The files on the fixture's disk, as data URLs: a test may change one (`__shell.files`). */
export const files: Record<string, string> = {
  "~/Documents/photo.jpg": jpeg,
  "~/Documents/picture.png": png,
  "~/Documents/grey.jpg": grey,
};
const bytesOf = (url: string) =>
  Uint8Array.from(atob(url.split(",")[1] ?? ""), (c) => c.charCodeAt(0));

export const fileHandlers: StubHandlers = {
  "fs.url": ({ path }) => {
    const url = files[path];
    if (!url) throw new Error(`No fixture ${path}`);
    return { url, type: url.slice(5, url.indexOf(";")), size: bytesOf(url).length };
  },
  "fs.read": ({ path, offset = 0, length, encoding = "utf8" }) => {
    const url = files[path];
    if (!url) throw new Error(`No fixture ${path}`);
    const bytes = bytesOf(url);
    const part = bytes.subarray(offset, length === undefined ? undefined : offset + length);
    return {
      content:
        encoding === "base64" ? btoa(String.fromCharCode(...part)) : new TextDecoder().decode(part),
      encoding,
      size: bytes.length,
    };
  },
  "fs.list": () => ({
    entries: Object.entries(files).map(([path, url]) => ({
      name: path.slice(path.lastIndexOf("/") + 1),
      kind: "file",
      size: bytesOf(url).length,
    })),
  }),
  "fs.watch": ({ path }) => ({ watchId: `watch:${path}` }),
};

/** Grant the file apps what their manifests ask for; `more` names other apps to grant too. */
export async function grantFileApps(core: BrowserCore, more: string[] = []): Promise<void> {
  const off = core.client.onEvent((event) => {
    if (event.event === "perm.prompt")
      void core.client.call("perm.answer", {
        promptId: event.data.promptId,
        granted: true,
        scope: { permission: "perm:manage" },
      });
  });
  for (const app of core.apps.filter((p) =>
    ["endue.explorer", "endue.images", ...more].includes(p.id),
  ))
    for (const permission of app.manifest?.permissions ?? [])
      await core.client.forward(
        {
          id: 1,
          method: "perm.request",
          params: { permission, reason: "Built-in file app fixture" },
        },
        app.id,
      );
  off();
}
