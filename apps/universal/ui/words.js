// What went wrong reading a view's source, in a sentence a person reads: where the source is and
// what happened, never the bridge's "method: code: " text or the system's own error words.

/**
 * @typedef {import("../../../packages/bridge/src/index").UniversalSource} UniversalSource
 * @typedef {{ code?: string, name?: string, message?: string }} Failure
 */

/** @param {string} url */
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/**
 * The source as a person names it, and the messages that say how it failed.
 * @param {UniversalSource | undefined} source
 * @param {(id: string) => string} t
 */
function placeOf(source, t) {
  if (source && "file" in source)
    return { where: source.file, missing: "failure.noFile", failed: "failure.fileFailed" };
  if (source && "url" in source)
    return {
      where: hostOf(source.url),
      missing: "failure.urlMissing",
      failed: "failure.urlFailed",
    };
  if (source && "command" in source)
    return {
      where: t("failure.where.app"),
      missing: "failure.appMissing",
      failed: "failure.appFailed",
    };
  const where = t(source && "items" in source ? "failure.where.items" : "failure.where.data");
  return { where, missing: "failure.dataMissing", failed: "failure.dataFailed" };
}

/**
 * Why a source could not be read, for the person, in the desk's language.
 * @param {unknown} error what the load threw
 * @param {UniversalSource | undefined} source
 * @param {(id: string, params?: Record<string, string | number>) => string} t
 * @param {string} [app] the app the view comes from: a refusal is its, not the desk's (ADR 0948)
 */
export function failureText(error, source, t, app) {
  const failure = /** @type {Failure} */ (error ?? {});
  const { where, missing, failed } = placeOf(source, t);
  switch (failure.code) {
    case "permission_denied":
      return app ? t("failure.supplied", { app }) : t("failure.permission");
    case "not_found":
      return t(missing, { where });
    case "timeout":
      return t("failure.timeout", { where });
    case "offline":
      return t("failure.offline", { where });
    case "unsupported":
      return t("failure.unsupported");
    default:
      break;
  }
  if (failure.name !== "UniversalError") return t(failed, { where });
  const said = String(failure.message ?? "");
  const status = /^(\d{3}) /.exec(said);
  if (status) return t("failure.status", { where, status: status[1] ?? "" });
  if (said.startsWith("Not YAML")) return t("failure.notYaml", { where });
  if (said.includes("larger than")) return t("failure.tooLarge", { where });
  return t("failure.noEntries", { where });
}
