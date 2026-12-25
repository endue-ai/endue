import { Coded, t } from "./words.js";

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_EXPORT = 64 * 1024 * 1024;
const filters = () => [{ name: t("filter.images"), extensions: ["png", "jpg", "jpeg", "webp"] }];
const png = () => [{ name: t("filter.png"), extensions: ["png"] }];

export const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

function exactPath(path) {
  if (
    typeof path !== "string" ||
    !/^(?:~|[a-z]:)?\//i.test(path) ||
    /[?*\\\0]/u.test(path) ||
    !nameOf(path)
  ) {
    throw new Coded("Use the exact path to an image file.", "error.exactPath");
  }
  return path;
}

/**
 * @param {Pick<import("@endue-ai/app-sdk").AppContext, "bridge">} ctx
 * @param {typeof import("@endue-ai/app-sdk").byteSource} byteSource
 */
export function createFiles(ctx, byteSource) {
  const { bridge } = ctx;
  return {
    async choose() {
      const answer = await bridge.call("dialog.open", {
        title: t("dialog.open"),
        filters: filters(),
      });
      return answer.cancelled ? undefined : answer.paths[0];
    },
    async read(path) {
      path = exactPath(path);
      const source = await byteSource(ctx, {
        path,
        scope: { permission: "fs:read", paths: [path] },
      });
      if (source.size > MAX_INPUT)
        throw new Coded("Choose an image file under 32 MiB.", "error.inputLarge");
      return source.read(0, source.size);
    },
    async destination(source) {
      const name = nameOf(source).replace(/\.[^.]+$/u, "");
      const answer = await bridge.call("dialog.save", {
        title: t("dialog.export"),
        suggestedName: `${name.slice(0, 130)}-edited.png`,
        filters: png(),
      });
      if (answer.cancelled || !answer.path) return undefined;
      const path = exactPath(answer.path);
      if (path === source || !/\.png$/iu.test(path)) {
        throw new Coded(
          "Choose a separate destination with a .png extension.",
          "error.destination",
        );
      }
      return path;
    },
    async save(path, bytes) {
      if (bytes.length > MAX_EXPORT)
        throw new Coded(
          "Resize the image before exporting a PNG over 64 MiB.",
          "error.exportLarge",
        );
      const content = bytes.toBase64?.() ?? base64(bytes);
      const { bytesWritten } = await bridge.call("fs.write", {
        path,
        content,
        encoding: "base64",
        scope: { permission: "fs:write", paths: [path] },
      });
      if (bytesWritten !== bytes.length)
        throw new Coded("The image was only partially saved.", "error.partial");
    },
  };
}

function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}
